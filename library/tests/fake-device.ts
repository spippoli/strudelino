// SPDX-License-Identifier: AGPL-3.0-or-later
// A minimal fake Device behind a fake Web MIDI, for what the firmware in the simulator cannot easily do: another
// protocol version, no answer, MIDI refused. The real firmware is the reference: tests/simulated.test.ts.
import { PORT_NAME } from '../src/device.ts';
import { compatible, CONTROLS, COUNTERS } from '../src/protocol.ts';

type Listener = (e: { data: Uint8Array; timeStamp: number }) => void;

const u14 = (v: number) => [(v >> 7) & 127, v & 127];
const u28 = (v: number) => [...u14(Math.floor(v / 16384)), ...u14(v % 16384)];

/** One of our frames towards the page, from its type and fields. */
export function frame(type: number, fields: number[]): Uint8Array {
  const body = [type, ...fields];
  const sum = body.reduce((s, b) => s + b, 0);
  return Uint8Array.from([0xf0, 0x7d, 0x55, ...body, (128 - (sum % 128)) % 128, 0xf7]);
}

/** Frames towards the page from their meaning, as protocol/examples.json gives it. */
export const write = {
  welcome: (m: { major: number; minor: number; session: number; firmware: number[]; question: number; time: number; encoders: number[] }) =>
    frame(0x41, [m.major, m.minor, ...u14(m.session), ...m.firmware, m.question, ...u28(m.time), ...m.encoders]),
  question: (m: { session: number; question: number; time: number; roundtrip: number | null; encoders: number[] }) =>
    frame(0x42, [...u14(m.session), m.question, ...u28(m.time), ...u14(m.roundtrip ?? 16383), ...m.encoders]),
  status: (m: { session: number; cores: number; counters: Record<string, number>; extra?: number[] }) => {
    const values = [...Object.values(m.counters), ...(m.extra ?? [])];
    return frame(0x43, [...u14(m.session), m.cores, values.length, ...values.flatMap(u14)]);
  },
  /** Who another firmware says that it is (other.ts): 00 59 11, the length, the text and the complement of its sum, their bits in groups of seven. */
  identity: (text: string) => {
    const said = Array.from({ length: 27 }, (_, k) => text.charCodeAt(k) || 0);
    const bytes = [0x00, 0x59, 0x11, said.length, 0, 0, ...said, ~said.reduce((a, b) => a + b, 0) & 0xff];
    const bits = bytes.map((b) => b.toString(2).padStart(8, '0').split('').reverse().join('')).join('');
    return Uint8Array.from([0xf0, ...(bits.match(/.{1,7}/g) ?? []).map((g) => parseInt(g.split('').reverse().join(''), 2)), 0xf7]);
  },
};

/** A bundle's notes, with the low 14 bits of their time and their controls. */
export interface BundleNote {
  part: number;
  time: number;
  sound: number;
  pitch: number;
  duration: number;
  controls: number[];
}

/** A bundle the page sent: its seq, its notes, and how many release records it holds. */
export function readBundle(d: ArrayLike<number>) {
  let releases = 0;
  const knobs: { binding: number; control: string; value: number }[] = [];
  const notes: BundleNote[] = [];
  let settings = 0;
  const ducks: { time: number; orbit: number; attack: number; depth: number }[] = [];
  for (let i = 7; i < d.length - 2;) {
    const length = (d[i + 1]! << 7) | d[i + 2]!;
    const p = Array.from({ length }, (_, k) => d[i + 3 + k]!);
    if (d[i] === 0x01) {
      notes.push({
        part: p[0]!, time: (p[1]! << 7) | p[2]!, sound: p[3]!, pitch: (p[4]! << 7) | p[5]!, duration: (p[6]! << 7) | p[7]!,
        controls: p.slice(8),
      });
    }
    if (d[i] === 0x02) ducks.push({ time: (p[0]! << 7) | p[1]!, orbit: p[2]!, attack: (p[3]! << 7) | p[4]!, depth: (p[5]! << 7) | p[6]! });
    if (d[i] === 0x03) settings++;
    if (d[i] === 0x04) knobs.push({ binding: p[0]!, control: Object.keys(CONTROLS)[p[1]! - 1]!, value: (p[2]! << 7) | p[3]! });
    if (d[i] === 0x05) releases++;
    i += 3 + length;
  }
  return { seq: d[6]!, size: d.length, notes, ducks, settings, knobs, releases };
}

export interface FakeOptions {
  /** the Device's protocol version */
  major?: number;
  minor?: number;
  firmware?: number[];
  /** false: a Device that does not answer a hello, until `answers` is set */
  answers?: boolean;
  cores?: number;
  /** the counts of its encoders */
  encoders?: number[];
}

/** A port of the fake Web MIDI: Chrome keeps its object in the maps, with state 'disconnected', while it is unplugged. */
interface FakePort {
  name: string;
  state: 'connected' | 'disconnected';
  listeners: Listener[];
}

/**
 * A Device on a fake Web MIDI. `sent` keeps every message the page sent it; `deliver` sends one to the page. `unplug`
 * and `plug` pull the cable and plug it in again, with the statechange events Chrome fires, one for each port.
 */
export class FakeDevice {
  sent: Uint8Array[] = [];
  /** the session in control, 0 for none */
  session = 0;
  question = 0;
  clock = 1000;
  /** whether it answers a hello */
  answers: boolean;
  /** the counts of its encoders, which welcomes and questions carry */
  encoders: number[];
  private readonly options: Required<FakeOptions>;
  private ports?: { input: FakePort & Record<string, unknown>; output: FakePort & Record<string, unknown> };
  private readonly maps = { inputs: new Map<string, unknown>(), outputs: new Map<string, unknown>() };
  private readonly changes: ((e: { port: unknown }) => void)[] = [];

  constructor(options: FakeOptions = {}) {
    this.options = { major: 0, minor: 1, firmware: [0, 1, 0], answers: true, cores: 2, encoders: [0, 0, 0, 0, 0, 0, 0], ...options };
    this.encoders = this.options.encoders;
    this.answers = this.options.answers;
  }

  /** What navigator.requestMIDIAccess gives a page, with this Device plugged in unless `plugged` is false. */
  access(plugged = true): MIDIAccess {
    const other = { name: 'Midi Through Port-0', state: 'connected' };
    this.maps.inputs.set('a', other);
    this.maps.outputs.set('a', other);
    if (plugged) this.attach();
    return {
      inputs: this.maps.inputs,
      outputs: this.maps.outputs,
      addEventListener: (type: string, listener: (e: { port: unknown }) => void) => type === 'statechange' && this.changes.push(listener),
    } as unknown as MIDIAccess;
  }

  /** The cable out: the ports are disconnected, sending to them throws, and the Device's session ends. */
  unplug() {
    if (!this.ports) return;
    this.session = 0;
    for (const port of [this.ports.input, this.ports.output]) {
      port.state = 'disconnected';
      this.change(port);
    }
  }

  /** The cable in again: the same port objects, or new ones (`fresh`), as Chrome may give either. */
  plug(fresh = false) {
    if (fresh || !this.ports) {
      this.attach();
      for (const port of [this.ports!.input, this.ports!.output]) this.change(port);
      return;
    }
    for (const port of [this.ports.input, this.ports.output]) {
      port.state = 'connected';
      this.change(port);
    }
  }

  /** The ports' objects, as the page sees them. */
  input() {
    return this.ports?.input;
  }

  output() {
    return this.ports?.output;
  }

  private attach() {
    const name = `${PORT_NAME} MIDI 1`;
    const input: FakePort & Record<string, unknown> = {
      name, state: 'connected', listeners: [],
      addEventListener: (type: string, listener: Listener) => type === 'midimessage' && input.listeners.push(listener),
      removeEventListener: (_type: string, listener: Listener) => (input.listeners = input.listeners.filter((l) => l !== listener)),
      open: async () => input,
      close: async () => input,
    };
    const output: FakePort & Record<string, unknown> = {
      name, state: 'connected', listeners: [],
      close: async () => output,
      send: (data: Uint8Array) => {
        if (output.state !== 'connected') throw new DOMException('Port is not connected.', 'InvalidStateError');
        if (this.ports?.output === output) this.receive(Uint8Array.from(data));
      },
    };
    this.ports = { input, output };
    this.maps.inputs.set('b', input);
    this.maps.outputs.set('b', output);
  }

  private change(port: unknown) {
    for (const listener of this.changes) listener({ port });
  }

  /** The frames the page sent, by type: 1 hello, 2 goodbye, 3 answer. */
  frames(type: number) {
    return this.sent.filter((d) => d[0] === 0xf0 && d[3] === type);
  }

  /** A message to the page, through the input port while it is connected. */
  deliver(data: Uint8Array, timeStamp = 0) {
    const input = this.ports?.input;
    if (input?.state !== 'connected') return;
    for (const listener of [...input.listeners]) listener({ data, timeStamp });
  }

  /** A question every second, as the Device asks it, arriving at `timeStamp`. Device time is `clock` at time stamp 0. */
  ask(session = this.session, timeStamp = 0, roundtrip: number | null = null) {
    this.question = (this.question + 1) & 127;
    const time = this.clock + Math.round(timeStamp * 4);
    this.deliver(write.question({ session, question: this.question, time, roundtrip, encoders: this.encoders }), timeStamp);
  }

  /** The bundles the page sent: see readBundle. */
  bundles() {
    return this.frames(0x10).map(readBundle);
  }

  private receive(data: Uint8Array) {
    this.sent.push(data);
    if (data[0] !== 0xf0 || data[3] !== 0x01 || !this.answers) return;
    const { major, minor, firmware, cores } = this.options;
    const session = (data[6]! << 7) | data[7]!;
    if (compatible({ major: data[4]!, minor: data[5]! }, { major, minor })) this.session = session;
    this.question = (this.question + 1) & 127;
    this.deliver(write.welcome({ major, minor, session: this.session, firmware, question: this.question, time: this.clock, encoders: this.encoders }));
    const counters = Object.fromEntries(COUNTERS.map((n) => [n, 0]));
    this.deliver(write.status({ session: this.session, cores, counters }));
  }
}
