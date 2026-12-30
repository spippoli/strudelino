// SPDX-License-Identifier: AGPL-3.0-or-later
// The Library's side of the session with the Device (protocol/protocol.md, sections 5 to 7): it finds the Device's MIDI
// ports and follows them as they come and go, says hello, answers the Device's question every second and keeps the
// clock it shares with it, sends the notes of each scheduler pass in timed bundles, releases them all on stop, passes on
// what the hands do on it (front.ts), and says goodbye when the page goes.
import { Clock } from './clock.ts';
import type { Duck } from './ducks.ts';
import { Front, type Hands } from './front.ts';
import type { Why } from './notice.ts';
import { Others, UNIT } from './other.ts';
import * as protocol from './protocol.ts';
import { Silence } from './silence.ts';

/** The Device's MIDI ports are named so (fm1.toml's usb_product), with what the system adds after it. */
export const PORT_NAME = 'Strudelino FM-1';
const ours = (name?: string | null) => !!name?.replace(UNIT, '').startsWith(PORT_NAME);
const WELCOME_WAIT_MS = 500;
const HELLO_RETRIES = 3;
const TICKS_PER_MS = 4;
/**
 * Device time runs this much later than the page's sound would: without it the Device is heard about 3 ms early
 * (spippoli/strudelino#34).
 */
export const FIXED_LATENCY_MS = 3.5;
/** What lino.latencyMs() takes, in ms. Below -100 the notes would reach the Device too close to their time. */
export const LATENCY = { least: -100, most: 1000 };
/** Frames to the Device in any second, at most: on Linux, more than the Device reads are lost (section 10). */
export const FRAMES_A_SECOND = 100;
/** Slider rows in any second, at most: the notes and the knobs keep the rest. */
export const ROWS_A_SECOND = 40;
/** Frames in any second that what a knob moves leaves to the notes. */
export const KEPT_FOR_NOTES = 30;
/** A Device that has said nothing for this long has let the page go (section 5). */
const QUIET_MS = 5000;
const DEFAULT_GAIN = protocol.KINDS.gain(0.8);

/** What the log says when one of the Device's counts grows by n (protocol.md, section 10). */
const GROWN: Record<string, (n: number) => string> = {
  damaged: (n) => `${n === 1 ? '1 frame' : `${n} frames`} reached the Device damaged, and were left out.`,
  lost: (n) => `${n === 1 ? '1 bundle' : `${n} bundles`} of notes never reached the Device.`,
  late: (n) => `${n === 1 ? '1 note' : `${n} notes`} reached the Device late, and played late.`,
  'too late': (n) => `${n === 1 ? '1 note' : `${n} notes`} reached the Device too late to play.`,
  full: (n) => `${n === 1 ? '1 note was' : `${n} notes were`} left out: too many were waiting on the Device.`,
  'dropped voices': (n) =>
    `${n === 1 ? '1 note was' : `${n} notes were`} cut short: the Device had too much to render to be on time.`,
  'late blocks': (n) =>
    `The Device was late with its sound${n === 1 ? '' : ` ${n} times`}: you may have heard a crackle.`,
  queued: (n) =>
    `${n === 1 ? '1 frame' : `${n} frames`} reached the Device by the wrong path, and were left out: ` +
    'a fault of this firmware, please report it at https://github.com/spippoli/strudelino/issues',
};

export type State =
  | 'looking' // asking for MIDI, or waiting for a welcome
  | 'unsupported' // the browser has no Web MIDI
  | 'refused' // MIDI access was refused
  | 'failed' // MIDI access failed otherwise
  | 'absent' // no port of the Device: none yet, or the cable was pulled
  | 'silent' // the Device's ports, but no welcome
  | 'mismatch' // another protocol version: no notes
  | 'connected' // this page has the session
  | 'replaced'; // another page took the session: only a reload takes it back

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
  /** Told of the Device's encoders and buttons while this page is in control. */
  hands?: Hands;
  /**
   * A message for the log once per evaluation, under its key. The log when not given. Why no notes can go to the
   * Device has the key 'notice', as the evaluation gives it.
   */
  warn?: (key: string, message: string) => void;
  /** Called when `why()` may give something else. */
  changed?: () => void;
  /** Told of every frame of ours from the Device, with its arrival's time stamp, before it is acted on: for the self-test page (site/). */
  heard?: (frame: protocol.FromDevice, arrived: number) => void;
}

/** A note for the Device: when it starts on the page's clock, in ms, as the page's own sound would. */
export interface Timed {
  at: number;
  /** the Part that plays it: 0 the drums, 1 to 4 the synths */
  part: number;
  sound: protocol.SoundName;
  /** MIDI note, with fractions */
  pitch: number;
  /** seconds from the start to the release. 0: a drum hit plays to its end */
  duration: number;
  gain: number;
  /** the other controls that are not at their defaults, by name, in the units of protocol.md, section 8 */
  controls?: Record<string, number>;
  /** those of its controls that a knob moves while it sounds */
  follow?: protocol.Follow[];
}

export interface Device {
  readonly state: State;
  /** What the log says at each evaluation that has Blocks with .lino() while no notes can go to the Device. */
  notice(): string | undefined;
  /** Why the Device is silent, for the notice in the page. undefined: it is not. 'looking': not known yet. */
  why(): Why | 'looking' | undefined;
  /** Tells the Device that this page is going. */
  goodbye(): void;
  /** A note to play. The notes of one scheduler pass, given one after the other, travel together. */
  play(note: Timed): void;
  /** Controls of the whole Device, from `at` on: they travel with the notes. */
  settings(at: number, controls: Record<string, number>): void;
  /** Turns an orbit down on the Device at `at`: it travels with the notes. */
  duck(at: number, duck: Duck): void;
  /** New values for the notes that follow a Binding, at once. false: too many frames went in the last second, and it is to be tried again. */
  knob(knobs: protocol.Knob[]): boolean;
  /** One of the screen's rows. false: too many frames went in the last second, and it is to be tried again. */
  row(row: protocol.Row): boolean;
  /** How the page is, for the lights. false: as for a row. */
  page(how: protocol.PageState): boolean;
  /** All the sounds for the keys. false: as for a row, and it is to be tried again with them all. */
  keys(sounds: protocol.KeysSound[]): boolean;
  /** On stop: the Device forgets its waiting notes and releases the others, at once. Notes not yet sent are dropped. */
  release(): void;
}

/** What only a page that measures the connection needs: the self-test (site/). */
export interface Measured extends Device {
  /** How many bundles went to the Device. */
  readonly bundles: number;
  /** Device time in ticks at `at`, on the page's clock in ms, as the notes get it. undefined: not known, or no session. */
  ticks(at: number): number | undefined;
  /** Says goodbye and leaves the ports, for good. On Windows an open port keeps every other program out. */
  close(): void;
}

const NOTICES: Partial<Record<State, string>> = {
  unsupported: 'No Device is connected: this browser has no Web MIDI, so patterns with .lino() are silent. Use Chrome or Edge.',
  refused:
    'No Device is connected: MIDI access was refused, so patterns with .lino() are silent. ' +
    "Allow MIDI devices for this site in the browser's site settings, then reload the page.",
  failed:
    'No Device is connected: MIDI could not be opened, so patterns with .lino() are silent. ' +
    'Plug the Device in again, or reload the page, to try again.',
  absent: 'No Device is connected: patterns with .lino() are silent. The Device is an FM-1 running Strudelino, on USB.',
  silent:
    'No Device is connected: an FM-1 was found but did not answer, so patterns with .lino() are silent. ' +
    'Is it running Strudelino?',
  replaced: 'Another page has the Device: patterns with .lino() are silent here. Reload this page to take the Device back.',
};

const version = (numbers: number[]) => numbers.join('.');

export function connect(options: Options): Measured {
  const now = options.now ?? (() => performance.now());
  const session = options.session ?? 1 + Math.floor(Math.random() * 16383);
  const log = (message: string) => options.log(`[lino] ${message}`);
  let state: State = 'looking';
  let lost = false; // it was there, and has gone
  let unheard = false; // connected, but silent for long, while notes go to it
  let update: Why['update'];
  let mismatch = '';
  let input: MIDIInput | undefined;
  let output: MIDIOutput | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let devices = 0; // how many are plugged in
  let opening = 0; // counts the ports' openings: only the last one says hello
  let saidCores = false;
  let counted: Record<string, number> | undefined; // the Device's counts in the last status
  const clock = new Clock();
  const silence = new Silence();
  const others = new Others(() => {
    const { found } = others;
    if (found) log(found.firmware ? `An FM-1 is connected, but it runs ${found.firmware}, not Strudelino.` : 'An FM-1 is connected, but an update of its firmware did not end.');
    options.changed?.();
  });
  const front = new Front(options.hands ?? {});
  let heard = 0; // when the last message from the Device came
  let quiet: number | undefined; // when a note first found it silent
  let seq = 0;
  let bundles = 0; // since the start, whatever the session
  let closed = false; // for good
  let pending: (Timed | { at: number; settings: Record<string, number> } | { at: number; duck: Duck })[] = [];
  const sentAt: number[] = []; // when the frames of the last second went
  const rowsAt: number[] = []; // and which of them were slider rows
  const warn = options.warn ?? ((_key: string, message: string) => log(message));

  const become = (next: State) => {
    if (next === 'connected') lost = false;
    if (next === state) return;
    state = next;
    options.changed?.();
  };

  /** A port that has gone may throw before Chrome says so: what was sent is lost, and statechange follows. */
  const send = (data: Uint8Array) => {
    try {
      output?.send(data);
    } catch {}
  };
  const sendBundle = (records: number[][]) => {
    bundles++;
    send(protocol.bundle(session, seq++ & 127, records));
  };
  /** at once, with the ticks the page held the question since it arrived */
  const reply = (question: number, arrived: number) => send(protocol.answer(session, question, (now() - arrived) * TICKS_PER_MS));

  function sayHello(tries: number) {
    become('looking');
    clearTimeout(retry);
    retry = setTimeout(() => {
      if (state !== 'looking') return;
      if (tries < HELLO_RETRIES) sayHello(tries + 1);
      else become('silent');
    }, WELCOME_WAIT_MS);
    send(protocol.hello(session));
  }

  function welcome(w: protocol.Welcome, arrived: number) {
    silence.asked(w, arrived, now());
    clearTimeout(retry);
    const firmware = w.firmware.every((n) => n === 0) ? 'a development build' : version(w.firmware);
    const theirs = version([w.major, w.minor]);
    if (!protocol.compatible(w)) {
      update = protocol.older(w) ? 'firmware' : 'Library';
      const older = update === 'firmware' ? 'the firmware' : 'Strudelino';
      become('mismatch');
      mismatch =
        `The Device speaks protocol ${theirs} (firmware ${firmware}) and Strudelino ${options.version} speaks ` +
        `${version([protocol.MAJOR, protocol.MINOR])}: update ${older}. Patterns with .lino() are silent until then.`;
      log(mismatch);
      return;
    }
    let begins = false;
    if (w.session !== session) return; // (a compatible hello always takes the session: not ours, a stale welcome)
    if (state !== 'connected') {
      become('connected');
      log(`Connected to the Device: Strudelino FM-1 firmware ${firmware}, protocol ${theirs}, Library ${options.version}.`);
      clock.reset(); // the clock starts again, and so does the count of bundles
      seq = 0;
      counted = undefined;
      front.begins(w.encoders);
      begins = true;
    }
    clock.question({ ...w, roundtrip: null }, arrived);
    reply(w.question, arrived); // (also the welcome to another page's hello of another protocol: this page keeps the session)
    if (begins) options.hands?.connected?.();
  }

  function question(q: protocol.Question, arrived: number) {
    silence.asked(q, arrived, now());
    if (q.session === session) {
      if (state !== 'connected') return;
      reply(q.question, arrived);
      clock.question(q, arrived);
      front.repeated(q.encoders, arrived);
      return;
    }
    if (q.session === 0) {
      // The Device restarted, or gave up on this page (a frozen tab, a sleeping computer), or has just started: the
      // page that had it, or never lost it to another, takes it again.
      if (state === 'connected') log(`The Device let this page go: ${silence.why()}. Connecting again.`);
      if (state === 'connected' || state === 'silent') sayHello(0);
      return;
    }
    if (state !== 'connected') return;
    become('replaced');
    warn('notice', NOTICES[state]!);
  }

  function status(s: protocol.Status) {
    if (s.session !== session || state !== 'connected') return;
    for (const [name, message] of Object.entries(GROWN)) {
      const grown = counted ? (s.counters[name]! - counted[name]! + 16384) % 16384 : 0;
      if (grown) warn(name, message(grown));
    }
    counted = s.counters;
    if (s.cores === 1 && !saidCores) {
      saidCores = true;
      log('The Device renders sound on one core: a reduced mode, with fewer notes at once and supersaws in mono.');
    }
  }

  function receive(e: MIDIMessageEvent) {
    const { data } = e;
    if (!data?.length) return;
    heard = now();
    quiet = undefined;
    if (unheard) {
      unheard = false;
      options.changed?.();
    }
    if (data[0] !== 0xf0) {
      if (state === 'connected') front.message(data, e.timeStamp);
      return;
    }
    if (!protocol.ours(data)) return;
    const frame = protocol.read(data);
    if (!frame || !('type' in frame)) return; // unknown, or damaged: dropped
    options.heard?.(frame, e.timeStamp);
    if (frame.type === 'welcome') welcome(frame, e.timeStamp);
    else if (frame.type === 'question') question(frame, e.timeStamp);
    else status(frame);
  }

  /**
   * Looks at the Device's ports again, at the start and at each statechange: a pair of ports that appears, or comes
   * back as new objects, gets a hello; ports that go leave the page without a Device until they come back.
   */
  function follow(access: MIDIAccess) {
    if (closed) return; // (closing a port is a change too)
    const all = <T extends MIDIPort>(ports: ReadonlyMap<string, T>) =>
      [...ports.values()].filter((port) => ours(port.name) && (port.state ?? 'connected') === 'connected');
    const inputs = all(access.inputs), outputs = all(access.outputs);
    others.look(access, !inputs.length && !outputs.length);
    // (the one in use stays, whatever else is plugged in. The two lists can have two Devices in a different order: the output is the input's)
    const from = inputs.find((port) => port === input) ?? inputs[0];
    const found = {
      input: from,
      output: outputs.find((port) => port === output) ?? outputs.find((port) => port.name === from?.name) ?? outputs[0],
    };
    const many = Math.min(inputs.length, outputs.length);
    if (many > 1 && many > devices) log(`${many} Devices are connected: only the first one plays.`);
    devices = many;
    if (found.input === input && found.output === output) {
      if (!input && state === 'looking') become('absent'); // (none at the start)
      return; // (also a port opened: no change)
    }
    input?.removeEventListener('midimessage', receive);
    clearTimeout(retry);
    const had = input && output;
    input = found.input;
    output = found.output;
    if (!input || !output) {
      input = output = undefined;
      if (state === 'replaced') return;
      become('absent');
      if (had) {
        lost = true;
        warn('notice', NOTICES.absent!);
      }
      return;
    }
    input.addEventListener('midimessage', receive);
    if (state === 'replaced') return; // (it listens, so as to answer nothing)
    become('looking');
    const mine = ++opening;
    input.open().then(() => {
      if (mine === opening && state === 'looking') sayHello(0);
    }, () => {
      if (mine === opening) become('failed'); // the Device's port could not be opened
    });
  }

  async function start() {
    let access: MIDIAccess;
    try {
      access = await options.midi();
    } catch (e) {
      if (closed) return;
      const name = (e as { name?: string })?.name;
      become(name === 'NotAllowedError' || name === 'SecurityError' ? 'refused' : name === 'TypeError' ? 'unsupported' : 'failed');
      return;
    }
    access.addEventListener?.('statechange', () => follow(access));
    follow(access);
  }

  /**
   * Says that the Device is silent, while it is. A page that wakes up may play before it reads the messages that
   * waited for it: the Device has a second more to be heard.
   */
  function listen() {
    const t = now();
    if (t - heard < QUIET_MS) return;
    quiet ??= t;
    if (t - quiet < 1000) return;
    if (!unheard) {
      unheard = true;
      options.changed?.();
    }
    warn('quiet', 'Nothing comes from the Device: patterns with .lino() may be silent until it is heard again.');
  }

  /** Whether a frame may go now: at most `most` in any second, those of all kinds together. */
  function room(most = FRAMES_A_SECOND) {
    const t = now();
    while (sentAt.length && t - sentAt[0]! >= 1000) sentAt.shift();
    if (sentAt.length >= most) return false;
    sentAt.push(t);
    return true;
  }

  function wait(record: (typeof pending)[number]) {
    if (!pending.length) queueMicrotask(flush);
    pending.push(record);
  }

  /** The notes of one scheduler pass, in as few bundles as fit. */
  function flush() {
    const notes = pending;
    pending = [];
    if (state !== 'connected') return;
    const records: number[][] = [];
    for (const n of notes) {
      const time = clock.ticks(n.at + FIXED_LATENCY_MS);
      if (time === undefined) continue; // (only just after a welcome, before the first round trip)
      if ('settings' in n) {
        records.push(protocol.settings(time, n.settings));
        continue;
      }
      if ('duck' in n) {
        records.push(protocol.duck(time, n.duck.orbit, n.duck.attack, n.duck.depth));
        continue;
      }
      records.push(protocol.note({
        part: n.part, time, sound: n.sound, pitch: n.pitch, duration: n.duration,
        controls: { ...(protocol.KINDS.gain(n.gain) !== DEFAULT_GAIN && { gain: n.gain }), ...n.controls }, follow: n.follow,
      }));
    }
    let size = protocol.BUNDLE_EDGES;
    let group: number[][] = [];
    const go = () => {
      if (!group.length) return;
      if (room()) sendBundle(group);
      else warn('frames', 'Too many notes at once for the Device: some are left out.');
      group = [];
      size = protocol.BUNDLE_EDGES;
    };
    for (const r of records) {
      if (size + r.length > protocol.MAX_FRAME) go();
      group.push(r);
      size += r.length;
    }
    go();
  }

  start().catch(() => {
    become('failed'); // (the Device's ports could not be looked at)
  });

  return {
    get state() {
      return state;
    },
    notice: () => (state === 'mismatch' ? mismatch : NOTICES[state]),
    why: () =>
      state === 'looking' ? state
      : state === 'connected' ? (unheard ? { cause: 'quiet' } : undefined)
      : state === 'mismatch' ? { cause: state, update }
      : state === 'absent' && others.found ? { cause: 'other', ...others.found }
      : { cause: state === 'absent' && lost ? 'lost' : state },
    goodbye() {
      if (state === 'connected') send(protocol.goodbye(session));
    },
    get bundles() {
      return bundles;
    },
    ticks: (at) => (state === 'connected' ? clock.ticks(at) : undefined),
    close() {
      if (state === 'connected') send(protocol.goodbye(session));
      closed = true;
      opening++;
      clearTimeout(retry);
      pending = [];
      input?.removeEventListener('midimessage', receive);
      void Promise.allSettled([input?.close(), output?.close()]);
      input = output = undefined;
      become('absent');
    },
    play(note) {
      if (state !== 'connected') return;
      listen();
      wait(note);
    },
    settings(at, controls) {
      if (state === 'connected') wait({ at, settings: controls });
    },
    duck(at, duck) {
      if (state === 'connected') wait({ at, duck });
    },
    knob(knobs) {
      if (state !== 'connected') return true; // (nothing sounds there)
      if (!room(FRAMES_A_SECOND - KEPT_FOR_NOTES)) return false;
      sendBundle(knobs.map(protocol.knob));
      return true;
    },
    row(row) {
      if (state !== 'connected') return true; // (the next welcome asks for them all)
      const t = now();
      while (rowsAt.length && t - rowsAt[0]! >= 1000) rowsAt.shift();
      if (rowsAt.length >= ROWS_A_SECOND || !room()) return false;
      rowsAt.push(t);
      send(protocol.row(session, row));
      return true;
    },
    page(how) {
      if (state !== 'connected') return true; // (as for a row)
      if (!room()) return false;
      send(protocol.pageState(session, how));
      return true;
    },
    keys(sounds) {
      if (state !== 'connected') return true; // (as for a row)
      for (const data of protocol.keysSounds(session, sounds)) {
        if (!room()) return false;
        send(data);
      }
      return true;
    },
    release() {
      pending = [];
      if (state !== 'connected') return;
      room(Infinity); // (a stop must reach the Device, even past the limit)
      sendBundle([protocol.release()]);
    },
  };
}
