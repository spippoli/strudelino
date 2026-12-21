// SPDX-License-Identifier: AGPL-3.0-or-later
// A minimal fake Device behind a fake Web MIDI, for what the firmware in the simulator cannot easily do: another
// protocol version, no answer, MIDI refused. The real firmware is the reference: tests/simulated.test.ts.
import { PORT_NAME } from '../src/device.ts';
import { compatible, COUNTERS } from '../src/protocol.ts';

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
  const notes: BundleNote[] = [];
  for (let i = 7; i < d.length - 2;) {
    const length = (d[i + 1]! << 7) | d[i + 2]!;
    const p = Array.from({ length }, (_, k) => d[i + 3 + k]!);
    if (d[i] === 0x01) {
      notes.push({
        part: p[0]!, time: (p[1]! << 7) | p[2]!, sound: p[3]!, pitch: (p[4]! << 7) | p[5]!, duration: (p[6]! << 7) | p[7]!,
        controls: p.slice(8),
      });
    }
    if (d[i] === 0x05) releases++;
    i += 3 + length;
  }
  return { seq: d[6]!, size: d.length, notes, releases };
}

export interface FakeOptions {
  /** the Device's protocol version */
  major?: number;
  minor?: number;
  firmware?: number[];
  /** false: a Device that never answers a hello */
  answers?: boolean;
  cores?: number;
}

/** A Device on a fake Web MIDI. `sent` keeps every message the page sent it; `deliver` sends one to the page. */
export class FakeDevice {
  sent: Uint8Array[] = [];
  /** the session in control, 0 for none */
  session = 0;
  question = 0;
  clock = 1000;
  private listeners: Listener[] = [];
  private readonly options: Required<FakeOptions>;

  constructor(options: FakeOptions = {}) {
    this.options = { major: 0, minor: 1, firmware: [0, 1, 0], answers: true, cores: 2, ...options };
  }

  /** What navigator.requestMIDIAccess gives a page with this Device plugged in. */
  access(): MIDIAccess {
    const input = {
      name: `${PORT_NAME} MIDI 1`,
      addEventListener: (_type: string, listener: Listener) => this.listeners.push(listener),
      open: async () => input,
    };
    const output = { name: `${PORT_NAME} MIDI 1`, send: (data: Uint8Array) => this.receive(Uint8Array.from(data)) };
    const other = { name: 'Midi Through Port-0' };
    return {
      inputs: new Map<string, unknown>([['a', other], ['b', input]]),
      outputs: new Map<string, unknown>([['a', other], ['b', output]]),
    } as unknown as MIDIAccess;
  }

  /** The frames the page sent, by type: 1 hello, 2 goodbye, 3 answer. */
  frames(type: number) {
    return this.sent.filter((d) => d[0] === 0xf0 && d[3] === type);
  }

  deliver(data: Uint8Array, timeStamp = 0) {
    for (const listener of this.listeners) listener({ data, timeStamp });
  }

  /** A question every second, as the Device asks it, arriving at `timeStamp`. Device time is `clock` at time stamp 0. */
  ask(session = this.session, timeStamp = 0, roundtrip: number | null = null) {
    this.question = (this.question + 1) & 127;
    const time = this.clock + Math.round(timeStamp * 4);
    this.deliver(write.question({ session, question: this.question, time, roundtrip, encoders: [0, 0, 0, 0, 0, 0, 0] }), timeStamp);
  }

  /** The bundles the page sent: see readBundle. */
  bundles() {
    return this.frames(0x10).map(readBundle);
  }

  private receive(data: Uint8Array) {
    this.sent.push(data);
    if (data[0] !== 0xf0 || data[3] !== 0x01 || !this.options.answers) return;
    const { major, minor, firmware, cores } = this.options;
    const session = (data[6]! << 7) | data[7]!;
    if (compatible({ major: data[4]!, minor: data[5]! }, { major, minor })) this.session = session;
    this.question = (this.question + 1) & 127;
    this.deliver(write.welcome({ major, minor, session: this.session, firmware, question: this.question, time: this.clock, encoders: [0, 0, 0, 0, 0, 0, 0] }));
    const counters = Object.fromEntries(COUNTERS.map((n) => [n, 0]));
    this.deliver(write.status({ session: this.session, cores, counters }));
  }
}
