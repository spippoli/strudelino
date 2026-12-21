// SPDX-License-Identifier: AGPL-3.0-or-later
// The frames of protocol/protocol.md that the Library uses so far: hello, goodbye and answer to the Device; welcome,
// question and status from it. The tests check them against protocol/examples.json.

export const MAJOR = 0;
export const MINOR = 1;
/** A 14-bit field without a value. */
export const NONE = 16383;
/** A protocol version, as hello and welcome carry it. */
export interface Version {
  major: number;
  minor: number;
}

/** Whether two sides speak to each other: the same major, and before 1.0 the same minor too. */
export const compatible = (a: Version, b: Version = { major: MAJOR, minor: MINOR }) =>
  a.major === b.major && (a.major > 0 || a.minor === b.minor);

/** Whether version a comes before version b. */
export const older = (a: Version, b: Version = { major: MAJOR, minor: MINOR }) =>
  a.major < b.major || (a.major === b.major && a.minor < b.minor);

export const COUNTERS = ['damaged', 'lost', 'late', 'too late', 'full', 'refused', 'skipped', 'dropped voices', 'late blocks'];

const ID = [0xf0, 0x7d, 0x55];
const HELLO = 0x01;
const GOODBYE = 0x02;
const ANSWER = 0x03;
const WELCOME = 0x41;
const QUESTION = 0x42;
const STATUS = 0x43;

export interface Welcome {
  type: 'welcome';
  major: number;
  minor: number;
  session: number;
  firmware: number[];
  question: number;
  time: number;
  encoders: number[];
}

export interface Question {
  type: 'question';
  session: number;
  question: number;
  time: number;
  /** null: none, as the field's 16383 */
  roundtrip: number | null;
  encoders: number[];
}

export interface Status {
  type: 'status';
  session: number;
  cores: number;
  counters: Record<string, number>;
  /** counters of a newer Device, after the ones this version knows */
  extra?: number[];
}

/** Why a frame is dropped (section 10). */
export interface Damaged {
  damaged: 'check' | 'short';
}

export type FromDevice = Welcome | Question | Status;

const u14 = (v: number) => [(v >> 7) & 127, v & 127];

function frame(type: number, fields: number[]): Uint8Array {
  const body = [type, ...fields];
  const sum = body.reduce((s, b) => s + b, 0);
  return Uint8Array.from([...ID, ...body, (128 - (sum % 128)) % 128, 0xf7]);
}

export const hello = (session: number) => frame(HELLO, [MAJOR, MINOR, ...u14(session)]);
export const goodbye = (session: number) => frame(GOODBYE, u14(session));
export const answer = (session: number, question: number, held: number) =>
  frame(ANSWER, [...u14(session), question & 127, ...u14(Math.min(NONE, Math.max(0, Math.round(held))))]);

/** Whether a message is one of our frames: F0 7D 55 .. F7. */
export const ours = (data: Uint8Array) =>
  data.length >= 6 && data[0] === ID[0] && data[1] === ID[1] && data[2] === ID[2] && data[data.length - 1] === 0xf7;

/** The fields each type needs at least, after the type. */
const LEAST: Record<number, number> = { [WELCOME]: 19, [QUESTION]: 16, [STATUS]: 4 };

/** The meaning of one of our frames from the Device. undefined: a type this version does not know, to be skipped. */
export function read(data: Uint8Array): FromDevice | Damaged | undefined {
  let sum = 0;
  for (let i = 3; i < data.length - 1; i++) sum += data[i]!;
  if (sum % 128) return { damaged: 'check' };
  const type = data[3]!;
  const f = data.subarray(4, data.length - 2); // the fields
  const n7 = (i: number) => f[i]!;
  const n14 = (i: number) => (n7(i) << 7) | n7(i + 1);
  const n28 = (i: number) => n14(i) * 16384 + n14(i + 2);
  const list = (from: number, count: number) => Array.from(f.subarray(from, from + count));
  if (!(type in LEAST)) return undefined;
  if (f.length < LEAST[type]! || (type === STATUS && f.length < 4 + 2 * n7(3))) return { damaged: 'short' };
  if (type === WELCOME) {
    return {
      type: 'welcome', major: n7(0), minor: n7(1), session: n14(2), firmware: list(4, 3), question: n7(7), time: n28(8),
      encoders: list(12, 7),
    };
  }
  if (type === QUESTION) {
    const roundtrip = n14(7);
    return {
      type: 'question', session: n14(0), question: n7(2), time: n28(3), roundtrip: roundtrip === NONE ? null : roundtrip,
      encoders: list(9, 7),
    };
  }
  const values = Array.from({ length: n7(3) }, (_, k) => n14(4 + 2 * k));
  const status: Status = {
    type: 'status', session: n14(0), cores: n7(2),
    counters: Object.fromEntries(COUNTERS.map((name, k) => [name, values[k] ?? 0])),
  };
  if (values.length > COUNTERS.length) status.extra = values.slice(COUNTERS.length);
  return status;
}
