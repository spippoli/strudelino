// SPDX-License-Identifier: AGPL-3.0-or-later
// The frames of protocol/protocol.md that the Library uses so far: hello, goodbye, answer and bundles of notes and
// releases and slider rows to the Device; welcome, question and status from it. The tests check them against protocol/examples.json.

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

export const COUNTERS = ['damaged', 'lost', 'late', 'too late', 'full', 'refused', 'skipped', 'dropped voices', 'late blocks', 'queued'];

const ID = [0xf0, 0x7d, 0x55];
const HELLO = 0x01;
const GOODBYE = 0x02;
const ANSWER = 0x03;
const BUNDLE = 0x10;
const SLIDER_ROW = 0x20;
const PAGE_STATE = 0x21;
const KEYS_SOUND = 0x22;
const NOTE = 0x01;
const DUCK = 0x02;
const SETTINGS = 0x03;
const KNOB = 0x04;
const RELEASE = 0x05;
const FOLLOW = 0x7f;
/** The most bytes of a frame, F0 to F7. */
export const MAX_FRAME = 240;
/** F0 7D 55, type, session·2, seq ... check, F7: the bytes of a bundle besides its records. */
export const BUNDLE_EDGES = 9;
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

// --- section 3: units, each to its 14-bit number ---------------------------------------------------------------
const clamp = (v: number) => Math.min(16383, Math.max(0, v));
const linear = (scale: number, offset = 0) => (x: number) => clamp(Math.round(scale * x) + offset);
export const KINDS = {
  freq: (f: number) => clamp(Math.round((16383 * Math.log2(Math.max(f, 20) / 20)) / 10)),
  time: (t: number) => (t <= 0 ? 0 : clamp(Math.max(1, Math.round(1024 * Math.log2(t / 0.0005)) + 1))),
  gain: linear(4096),
  level: linear(8191),
  pan: linear(16382),
  q: linear(256),
  octaves: linear(1024, 8192),
  semitones: linear(128, 8192),
  small: linear(128),
  int: (x: number) => clamp(Math.round(x)),
};
type Kind = keyof typeof KINDS;

// --- section 8: controls, in the order of their ids, and sounds --------------------------------------------------
const CONTROL_LIST: [string, Kind][] = [
  ['gain', 'gain'], ['postgain', 'gain'], ['pan', 'pan'], ['orbit', 'int'],
  ['attack', 'time'], ['decay', 'time'], ['sustain', 'level'], ['release', 'time'],
  ['lpf', 'freq'], ['lpq', 'q'], ['lpenv', 'octaves'], ['lpattack', 'time'], ['lpdecay', 'time'], ['lpsustain', 'level'],
  ['lprelease', 'time'], ['ftype', 'int'], ['drive', 'small'],
  ['hpf', 'freq'], ['hpq', 'q'], ['bpf', 'freq'], ['bpq', 'q'],
  ['penv', 'semitones'], ['pattack', 'time'], ['pdecay', 'time'], ['vib', 'small'], ['vibmod', 'small'],
  ['unison', 'int'], ['detune', 'small'], ['spread', 'level'], ['pw', 'level'], ['drift', 'small'],
  ['fm', 'small'], ['fmh', 'small'], ['fmenv', 'int'], ['fmattack', 'time'], ['fmdecay', 'time'], ['fmsustain', 'level'],
  ['distort', 'small'], ['distortvol', 'level'], ['shape', 'level'], ['fuzz', 'level'],
  ['delay', 'level'], ['room', 'level'],
  ['delaytime', 'time'], ['delayfeedback', 'level'], ['roomsize', 'time'],
  ['kit', 'int'], ['velocity', 'gain'],
];
export const CONTROLS: Record<string, { id: number; kind: Kind }> = Object.fromEntries(
  CONTROL_LIST.map(([name, kind], i) => [name, { id: i + 1, kind }]),
);

export const SOUNDS = {
  sawtooth: 1, supersaw: 2, triangle: 3, square: 4, pulse: 5, sine: 6, white: 7, pink: 8, brown: 9, fm: 16,
  bd: 32, sd: 33, hh: 34, oh: 35, cp: 36, rim: 37, lt: 38, mt: 39, ht: 40, cr: 41, rd: 42,
} as const;
/** The name of a sound of the Device. */
export type SoundName = keyof typeof SOUNDS;

/** A timed note (section 7), in the units of section 8. */
export interface Note {
  /** 0 the drum Part, 1 to 4 the synth Parts */
  part: number;
  /** Device time at which it starts, in ticks: only the low 14 bits are sent */
  time: number;
  sound: SoundName;
  /** MIDI note, with fractions */
  pitch: number;
  /** seconds from the start to the release */
  duration: number;
  /** controls by name: those absent take their defaults */
  controls?: Record<string, number>;
  follow?: Follow[];
}

/** A control of a note that follows a Binding, from 0 to 126. */
export interface Follow {
  control: string;
  binding: number;
}

/** A new value for the notes that follow a Binding with this control. */
export interface Knob extends Follow {
  value: number;
}

/** Controls by name, as a record ends with them. */
const entries = (controls: Record<string, number>) => Object.entries(controls).flatMap(([name, value]) => {
  const c = CONTROLS[name]!;
  return [c.id, ...u14(KINDS[c.kind](value))];
});

const follows = (all: Follow[] = []) => all.flatMap((f) => [FOLLOW, CONTROLS[f.control]!.id, f.binding]);

/** A note record: kind, length·2, payload. */
export function note(n: Note): number[] {
  const controls = entries(n.controls ?? {});
  const payload = [
    n.part, ...u14(Math.round(n.time) & 16383), SOUNDS[n.sound], ...u14(KINDS.small(n.pitch)), ...u14(KINDS.time(n.duration)),
    ...controls, ...follows(n.follow),
  ];
  return [NOTE, ...u14(payload.length), ...payload];
}

/** A settings record (section 7): controls of the whole Device, without a note. time: as a note's. */
export function settings(time: number, controls: Record<string, number>): number[] {
  const payload = [...u14(Math.round(time) & 16383), ...entries(controls)];
  return [SETTINGS, ...u14(payload.length), ...payload];
}

/** A duck record (section 7): the notes of `orbit` go down by `depth`, 0 to 1, and come back over `attack` seconds. time: as a note's. */
export function duck(time: number, orbit: number, attack: number, depth: number): number[] {
  const payload = [...u14(Math.round(time) & 16383), orbit, ...u14(KINDS.time(attack)), ...u14(KINDS.level(depth))];
  return [DUCK, ...u14(payload.length), ...payload];
}

/** A knob record (section 7): it holds at once. */
export function knob({ binding, control, value }: Knob): number[] {
  const { id, kind } = CONTROLS[control]!;
  return [KNOB, 0, 4, binding, id, ...u14(KINDS[kind](value))];
}

/** A release record: the Device forgets its waiting notes and releases the others. */
export const release = (): number[] => [RELEASE, 0, 0];

/** A bundle of records. Its size is BUNDLE_EDGES plus the records': at most MAX_FRAME. */
export const bundle = (session: number, seq: number, records: number[][]) =>
  frame(BUNDLE, [...u14(session), seq & 127, ...records.flat()]);

function frame(type: number, fields: number[]): Uint8Array {
  const body = [type, ...fields];
  const sum = body.reduce((s, b) => s + b, 0);
  return Uint8Array.from([...ID, ...body, (128 - (sum % 128)) % 128, 0xf7]);
}

export const hello = (session: number) => frame(HELLO, [MAJOR, MINOR, ...u14(session)]);
export const goodbye = (session: number) => frame(GOODBYE, u14(session));
export const answer = (session: number, question: number, held: number) =>
  frame(ANSWER, [...u14(session), question & 127, ...u14(Math.min(NONE, Math.max(0, Math.round(held))))]);

/** One of the screen's four rows (section 7): the slider of a knob, as the code shows it. */
export interface Row {
  /** From 0, as its knob. */
  row: number;
  /** Its knob has no slider: the texts are empty, and the position is 0. */
  empty: boolean;
  /** The knob changes the sound, and leaves the code as it is. */
  soundOnly: boolean;
  /** The group of four that the knobs are on, from 0. */
  group: number;
  /** 0: the code has no slider. */
  groups: number;
  /** From 0, the slider's start, to 16383, its end. */
  position: number;
  name: string;
  block: string;
  value: string;
}

/** The most characters of a row's name and Block, and of its value. */
export const ROW_TEXT = 12;
export const ROW_VALUE = 8;

const text = (s: string, most: number) => [...[...s].slice(0, most).map((c) => (/[ -~]/.test(c) ? c.charCodeAt(0) : 0x3f)), 0];

export const row = (session: number, r: Row) =>
  frame(SLIDER_ROW, [
    ...u14(session), r.row, Number(r.empty) + 2 * Number(r.soundOnly), r.group, r.groups, ...u14(r.position),
    ...text(r.name, ROW_TEXT), ...text(r.block, ROW_TEXT), ...text(r.value, ROW_VALUE),
  ]);

/** A sound for the Device's keys (section 7). */
export interface KeysSound {
  /** The Part that plays it, 0 for the drums. */
  part: number;
  /** Shown on the screen, at most ROW_TEXT characters. */
  name: string;
  sound: SoundName;
  controls: Record<string, number>;
  /** The controls that a slider's Binding moves. */
  follow?: Follow[];
}

/** One frame for each of the sounds, in their order, or one that says that there is none. */
export const keysSounds = (session: number, all: KeysSound[]) =>
  all.length ? all.map((s, slot) => frame(KEYS_SOUND, [
    ...u14(session), all.length, slot, s.part, ...text(s.name, ROW_TEXT), SOUNDS[s.sound], ...entries(s.controls), ...follows(s.follow),
  ])) : [frame(KEYS_SOUND, [...u14(session), 0])];

/** How the page is (section 7), for the Device's lights. */
export interface PageState {
  playing: boolean;
  /** There are edits that do not play. */
  edited: boolean;
  /** The last evaluation had a mistake. */
  mistake: boolean;
  /** The first six Blocks, in the order of the code: those that are not there are 'none'. */
  blocks: BlockState[];
}
const BLOCK_STATES = ['none', 'sounds', 'muted'] as const;
export type BlockState = (typeof BLOCK_STATES)[number];
/** How many Blocks have a button. */
export const BLOCKS = 6;

export const pageState = (session: number, { playing, edited, mistake, blocks }: PageState) =>
  frame(PAGE_STATE, [
    ...u14(session), Number(playing), Number(edited) + 2 * Number(mistake),
    ...Array.from({ length: BLOCKS }, (_, k) => BLOCK_STATES.indexOf(blocks[k] ?? 'none')),
  ]);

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
