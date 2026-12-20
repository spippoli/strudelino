// SPDX-License-Identifier: AGPL-3.0-or-later
// The Library's side of the session with the Device (protocol/protocol.md, section 5): it finds the Device's MIDI
// ports, says hello, answers the Device's question every second, and says goodbye when the page goes.
import * as protocol from './protocol.ts';

/** The Device's MIDI ports are named so (fm1.toml's usb_product), with what the system adds after it. */
export const PORT_NAME = 'Strudelino FM-1';
const WELCOME_WAIT_MS = 500;
const HELLO_RETRIES = 3;
const TICKS_PER_MS = 4;

export type State =
  | 'looking' // asking for MIDI, or waiting for a welcome
  | 'unsupported' // the browser has no Web MIDI
  | 'refused' // MIDI access was refused
  | 'failed' // MIDI access failed otherwise
  | 'absent' // no port of the Device
  | 'silent' // the Device's ports, but no welcome
  | 'mismatch' // another protocol version: no notes
  | 'connected' // this page has the session
  | 'replaced' // another page took the session
  | 'ended'; // the Device ended the session

export interface Options {
  /** Asks for MIDI with SysEx, as navigator.requestMIDIAccess. */
  midi: () => Promise<MIDIAccess>;
  log: (message: string) => void;
  /** The Library's version. */
  version: string;
  /** The page's clock, the one of MIDIMessageEvent.timeStamp. */
  now?: () => number;
  /** 1 to 16383: picked at random when not given. */
  session?: number;
  /** Plain MIDI from the Device: encoders, buttons and keys. */
  plain?: (data: Uint8Array) => void;
}

export interface Device {
  readonly state: State;
  /** What the log says at each evaluation that has .lino() lines while no notes can go to the Device. */
  notice(): string | undefined;
  /** Tells the Device that this page is going. */
  goodbye(): void;
}

const NOTICES: Partial<Record<State, string>> = {
  unsupported: 'No Device is connected: this browser has no Web MIDI, so patterns with .lino() are silent. Use Chrome or Edge.',
  refused:
    'No Device is connected: MIDI access was refused, so patterns with .lino() are silent. ' +
    "Allow MIDI devices for this site in the browser's site settings, then reload the page.",
  failed: 'No Device is connected: MIDI could not be opened, so patterns with .lino() are silent. Reload the page to try again.',
  absent: 'No Device is connected: patterns with .lino() are silent. The Device is an FM-1 running Strudelino, on USB.',
  silent:
    'No Device is connected: an FM-1 was found but did not answer, so patterns with .lino() are silent. ' +
    'Is it running Strudelino?',
  replaced: 'Another page has the Device: patterns with .lino() are silent here. Reload this page to take the Device back.',
  ended: 'The Device ended the connection: patterns with .lino() are silent. Reload the page to connect again.',
};

const version = (numbers: number[]) => numbers.join('.');

export function connect(options: Options): Device {
  const now = options.now ?? (() => performance.now());
  const session = options.session ?? 1 + Math.floor(Math.random() * 16383);
  const log = (message: string) => options.log(`[lino] ${message}`);
  let state: State = 'looking';
  let mismatch = '';
  let output: MIDIOutput | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let saidCores = false;

  const send = (data: Uint8Array) => output?.send(data);
  /** at once, with the ticks the page held the question since it arrived */
  const reply = (question: number, arrived: number) => send(protocol.answer(session, question, (now() - arrived) * TICKS_PER_MS));

  function sayHello(tries: number) {
    retry = setTimeout(() => {
      if (state !== 'looking') return;
      if (tries < HELLO_RETRIES) sayHello(tries + 1);
      else state = 'silent';
    }, WELCOME_WAIT_MS);
    send(protocol.hello(session));
  }

  function welcome(w: protocol.Welcome, arrived: number) {
    clearTimeout(retry);
    const firmware = w.firmware.every((n) => n === 0) ? 'a development build' : version(w.firmware);
    const theirs = version([w.major, w.minor]);
    const compatible = w.major === protocol.MAJOR && (protocol.MAJOR > 0 || w.minor === protocol.MINOR);
    if (!compatible) {
      const older = w.major * 128 + w.minor < protocol.MAJOR * 128 + protocol.MINOR ? 'the firmware' : 'Strudelino';
      state = 'mismatch';
      mismatch =
        `The Device speaks protocol ${theirs} (firmware ${firmware}) and Strudelino ${options.version} speaks ` +
        `${version([protocol.MAJOR, protocol.MINOR])}: update ${older}. Patterns with .lino() are silent until then.`;
      log(mismatch);
      return;
    }
    if (w.session !== session) return; // (a compatible hello always takes the session: not ours, a stale welcome)
    if (state !== 'connected') {
      state = 'connected';
      log(`Connected to the Device: Strudelino FM-1 firmware ${firmware}, protocol ${theirs}, Library ${options.version}.`);
    }
    reply(w.question, arrived); // (also the welcome to another page's hello of another protocol: this page keeps the session)
  }

  function question(q: protocol.Question, arrived: number) {
    if (q.session === session) {
      if (state === 'connected') reply(q.question, arrived);
      return;
    }
    if (state !== 'connected') return;
    state = q.session === 0 ? 'ended' : 'replaced';
    log(NOTICES[state]!);
  }

  function status(s: protocol.Status) {
    if (s.session !== session || state !== 'connected') return;
    if (s.cores === 1 && !saidCores) {
      saidCores = true;
      log('The Device renders sound on one core: a reduced mode, with fewer voices.');
    }
  }

  function receive(e: MIDIMessageEvent) {
    const { data } = e;
    if (!data?.length) return;
    if (data[0] !== 0xf0) {
      options.plain?.(data);
      return;
    }
    if (!protocol.ours(data)) return;
    const frame = protocol.read(data);
    if (!frame || !('type' in frame)) return; // unknown, or damaged: dropped
    if (frame.type === 'welcome') welcome(frame, e.timeStamp);
    else if (frame.type === 'question') question(frame, e.timeStamp);
    else status(frame);
  }

  async function start() {
    let access: MIDIAccess;
    try {
      access = await options.midi();
    } catch (e) {
      const name = (e as { name?: string })?.name;
      state = name === 'NotAllowedError' || name === 'SecurityError' ? 'refused' : name === 'TypeError' ? 'unsupported' : 'failed';
      return;
    }
    const find = <T extends MIDIPort>(ports: ReadonlyMap<string, T>) =>
      [...ports.values()].find((port) => port.name?.startsWith(PORT_NAME));
    const input = find(access.inputs);
    output = find(access.outputs);
    if (!input || !output) {
      state = 'absent';
      return;
    }
    input.addEventListener('midimessage', receive);
    await input.open();
    sayHello(0);
  }

  start().catch((e: unknown) => {
    state = 'absent';
    log(`Cannot reach the Device: ${(e as Error)?.message ?? e}`);
  });

  return {
    get state() {
      return state;
    },
    notice: () => (state === 'mismatch' ? mismatch : NOTICES[state]),
    goodbye() {
      if (state === 'connected') send(protocol.goodbye(session));
    },
  };
}
