// SPDX-License-Identifier: GPL-3.0-or-later
// A reference reader and writer of protocol.md, for the tests in this folder only. Neither the firmware nor the Library
// uses it: each side has its own code, and both are checked against examples.json.

const ID = [0x7d, 0x55];
/** F0, the id, the type, session·2 and seq: where a bundle's first record starts. */
export const BUNDLE_HEADER = 7;
export const MAX_FRAME = 240;
export const NONE = 16383; // roundtrip without a value
const hi = (v) => (v >> 7) & 127;
const lo = (v) => v & 127;
const u14Bytes = (v) => [hi(v), lo(v)];
const u28Bytes = (v) => [...u14Bytes(v >> 14), ...u14Bytes(v & 16383)];
const sum = (b) => b.reduce((s, x) => s + x, 0);
const check = (body) => (128 - (sum(body) % 128)) % 128;
const hex = (b) => b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
/** The bytes of examples.json's hex text, such as "F0 7D 55". */
export const unhex = (s) => (s ? s.split(' ').map((x) => parseInt(x, 16)) : []);

// --- section 3: units -------------------------------------------------------------------------------------------
const clamp = (v) => Math.min(16383, Math.max(0, v));
const linear = (scale, offset = 0) => ({ to: (x) => clamp(Math.round(scale * x) + offset), from: (v) => (v - offset) / scale });
export const KINDS = {
  freq: { to: (f) => clamp(Math.round((16383 * Math.log2(Math.max(f, 20) / 20)) / 10)), from: (v) => 20 * 2 ** ((10 * v) / 16383) },
  time: {
    to: (t) => (t <= 0 ? 0 : clamp(Math.max(1, Math.round(1024 * Math.log2(t / 0.0005)) + 1))),
    from: (v) => (v === 0 ? 0 : 0.0005 * 2 ** ((v - 1) / 1024)),
  },
  gain: linear(4096),
  level: linear(8191),
  pan: linear(16382),
  q: linear(256),
  octaves: linear(1024, 8192),
  semitones: linear(128, 8192),
  small: linear(128),
  int: { to: (x) => clamp(x), from: (v) => v },
};

// --- section 8: controls and sounds -----------------------------------------------------------------------------
export const CONTROLS = [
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
].map(([name, kind], i) => ({ id: i + 1, name, kind }));
const CONTROL_BY_ID = Object.fromEntries(CONTROLS.map((c) => [c.id, c]));
const CONTROL_BY_NAME = Object.fromEntries(CONTROLS.map((c) => [c.name, c]));
const FOLLOW = 0x7f;

export const SOUNDS = {
  sawtooth: 1, supersaw: 2, triangle: 3, square: 4, pulse: 5, sine: 6, white: 7, pink: 8, brown: 9, fm: 16,
  bd: 32, sd: 33, hh: 34, oh: 35, cp: 36, rim: 37, lt: 38, mt: 39, ht: 40, cr: 41, rd: 42,
};
const SOUND_BY_NUMBER = Object.fromEntries(Object.entries(SOUNDS).map(([n, v]) => [v, n]));

// --- section 9: to the page -------------------------------------------------------------------------------------
export const COUNTERS = ['damaged', 'lost', 'late', 'too late', 'full', 'refused', 'skipped', 'dropped voices', 'late blocks', 'queued'];
export const ENCODERS = ['KNOB 1', 'KNOB 2', 'KNOB 3', 'KNOB 4', 'SELECT', 'ALGORITHM', 'PRESETS'];
export const BUTTONS = ['PLAY', 'SAVE', 'HOME', 'FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO', 'OCT-', 'OCT+', 'ARP', 'SEQ', 'REC'];
const BLOCKS = ['none', 'sounds', 'muted'];

// --- reading helpers: each throws Damaged with the reason a frame is dropped -------------------------------------
/** Every reason a frame is dropped as damaged (section 10). */
export const DAMAGE = ['check', 'too long', 'interrupted', 'short', 'overrun', 'controls', 'text'];
class Damaged extends Error {}

class Reader {
  constructor(b, end = b.length) {
    this.b = b;
    this.i = 0;
    this.end = end;
  }
  get left() { return this.end - this.i; }
  byte() {
    if (this.i >= this.end) throw new Damaged('short');
    return this.b[this.i++];
  }
  u14() { return (this.byte() << 7) | this.byte(); }
  u28() { return (this.u14() << 14) | this.u14(); }
  bytes(n) { return Array.from({ length: n }, () => this.byte()); }
  text(max) {
    let s = '';
    for (;;) {
      if (this.i >= this.end) throw new Damaged('text');
      const c = this.b[this.i++];
      if (c === 0) return s;
      if (s.length === max) throw new Damaged('text');
      s += c >= 0x20 && c <= 0x7e ? String.fromCharCode(c) : '?';
    }
  }
  sub(n) {
    if (n > this.left) throw new Damaged('overrun');
    const r = new Reader(this.b, this.i + n);
    r.i = this.i;
    this.i += n;
    return r;
  }
}

/** Controls to the end of a record: { controls, follow, skipped }, each left out when empty. */
function readControls(r) {
  if (r.left % 3) throw new Damaged('controls');
  const out = { controls: {}, follow: [], skipped: [] };
  while (r.left) {
    const [id, a, b] = r.bytes(3);
    if (id === FOLLOW && CONTROL_BY_ID[a]) out.follow.push({ control: CONTROL_BY_ID[a].name, binding: b });
    else if (CONTROL_BY_ID[id]) {
      const c = CONTROL_BY_ID[id];
      out.controls[c.name] = KINDS[c.kind].from((a << 7) | b);
    } else out.skipped.push(id);
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => (Array.isArray(v) ? v.length : Object.keys(v).length)));
}

function writeControls(m) {
  const out = [];
  for (const [name, value] of Object.entries(m.controls ?? {})) {
    const c = CONTROL_BY_NAME[name];
    out.push(c.id, ...u14Bytes(KINDS[c.kind].to(value)));
  }
  for (const f of m.follow ?? []) out.push(FOLLOW, CONTROL_BY_NAME[f.control].id, f.binding);
  return out;
}

const sound = (n) => SOUND_BY_NUMBER[n] ?? n;

// --- records of a bundle (section 7) ----------------------------------------------------------------------------
const RECORDS = {
  1: {
    record: 'note',
    read: (r) => ({
      part: r.byte(),
      time: r.u14(),
      sound: sound(r.byte()),
      pitch: KINDS.small.from(r.u14()),
      duration: KINDS.time.from(r.u14()),
      ...readControls(r),
    }),
    write: (m) => [
      m.part, ...u14Bytes(m.time), SOUNDS[m.sound], ...u14Bytes(KINDS.small.to(m.pitch)), ...u14Bytes(KINDS.time.to(m.duration)),
      ...writeControls(m),
    ],
  },
  2: {
    record: 'duck',
    read: (r) => ({ time: r.u14(), orbit: r.byte(), attack: KINDS.time.from(r.u14()), depth: KINDS.level.from(r.u14()) }),
    write: (m) => [...u14Bytes(m.time), m.orbit, ...u14Bytes(KINDS.time.to(m.attack)), ...u14Bytes(KINDS.level.to(m.depth))],
  },
  3: {
    record: 'settings',
    read: (r) => ({ time: r.u14(), ...readControls(r) }),
    write: (m) => [...u14Bytes(m.time), ...writeControls(m)],
  },
  4: {
    record: 'knob',
    read: (r) => {
      const binding = r.byte(), id = r.byte(), value = r.u14(), c = CONTROL_BY_ID[id];
      return c ? { binding, control: c.name, value: KINDS[c.kind].from(value) } : { binding, skipped: [id] };
    },
    write: (m) => {
      const c = CONTROL_BY_NAME[m.control];
      return [m.binding, c.id, ...u14Bytes(KINDS[c.kind].to(m.value))];
    },
  },
  5: { record: 'release', read: () => ({}), write: () => [] },
};
/** The names of the records a bundle can hold. */
export const RECORD_NAMES = Object.values(RECORDS).map((t) => t.record);
const RECORD_BY_NAME = Object.fromEntries(Object.entries(RECORDS).map(([k, t]) => [t.record, { kind: +k, ...t }]));

function readRecord(r) {
  const kind = r.byte();
  const body = r.sub(r.u14());
  const t = RECORDS[kind];
  if (!t) return { record: 'unknown', kind, payload: hex(body.bytes(body.left)) };
  return { record: t.record, ...t.read(body) }; // bytes left after the fields of a fixed record: from a newer minor
}

function writeRecord(m) {
  const payload = m.record === 'unknown' ? unhex(m.payload) : RECORD_BY_NAME[m.record].write(m);
  return [m.record === 'unknown' ? m.kind : RECORD_BY_NAME[m.record].kind, ...u14Bytes(payload.length), ...payload];
}

// --- frames (sections 5, 7, 9) ----------------------------------------------------------------------------------
const flag = (bits, n) => Boolean(bits & (1 << n));

const FRAMES = {
  0x01: {
    type: 'hello',
    read: (r) => ({ major: r.byte(), minor: r.byte(), session: r.u14() }),
    write: (m) => [m.major, m.minor, ...u14Bytes(m.session)],
  },
  0x02: { type: 'goodbye', read: (r) => ({ session: r.u14() }), write: (m) => u14Bytes(m.session) },
  0x03: {
    type: 'answer',
    read: (r) => ({ session: r.u14(), question: r.byte(), held: r.u14() }),
    write: (m) => [...u14Bytes(m.session), m.question, ...u14Bytes(m.held)],
  },
  0x10: {
    type: 'bundle',
    read: (r) => {
      const m = { session: r.u14(), seq: r.byte(), records: [] };
      while (r.left) m.records.push(readRecord(r));
      return m;
    },
    write: (m) => [...u14Bytes(m.session), m.seq, ...m.records.flatMap(writeRecord)],
  },
  0x20: {
    type: 'slider',
    read: (r) => {
      const session = r.u14(), row = r.byte(), flags = r.byte();
      return {
        session, row, empty: flag(flags, 0), soundOnly: flag(flags, 1), group: r.byte(), groups: r.byte(),
        position: r.u14(), name: r.text(12), block: r.text(12), value: r.text(8),
      };
    },
    write: (m) => [
      ...u14Bytes(m.session), m.row, (m.empty ? 1 : 0) | (m.soundOnly ? 2 : 0), m.group, m.groups, ...u14Bytes(m.position),
      ...text(m.name), ...text(m.block), ...text(m.value),
    ],
  },
  0x21: {
    type: 'page',
    read: (r) => {
      const session = r.u14(), playing = r.byte() === 1, flags = r.byte();
      return { session, playing, edited: flag(flags, 0), mistake: flag(flags, 1), blocks: r.bytes(6).map((b) => BLOCKS[b]) };
    },
    write: (m) => [...u14Bytes(m.session), m.playing ? 1 : 0, (m.edited ? 1 : 0) | (m.mistake ? 2 : 0), ...m.blocks.map((b) => BLOCKS.indexOf(b))],
  },
  0x22: {
    type: 'keys',
    read: (r) => {
      const m = { session: r.u14(), total: r.byte() };
      if (m.total) Object.assign(m, { slot: r.byte(), part: r.byte(), name: r.text(12), sound: sound(r.byte()), ...readControls(r) });
      return m;
    },
    write: (m) => [
      ...u14Bytes(m.session), m.total,
      ...(m.total ? [m.slot, m.part, ...text(m.name), SOUNDS[m.sound], ...writeControls(m)] : []),
    ],
  },
  0x41: {
    type: 'welcome',
    read: (r) => ({
      major: r.byte(), minor: r.byte(), session: r.u14(), firmware: r.bytes(3), question: r.byte(), time: r.u28(),
      encoders: r.bytes(7),
    }),
    write: (m) => [m.major, m.minor, ...u14Bytes(m.session), ...m.firmware, m.question, ...u28Bytes(m.time), ...m.encoders],
  },
  0x42: {
    type: 'question',
    read: (r) => {
      const m = { session: r.u14(), question: r.byte(), time: r.u28(), roundtrip: r.u14(), encoders: r.bytes(7) };
      if (m.roundtrip === NONE) m.roundtrip = null;
      return m;
    },
    write: (m) => [...u14Bytes(m.session), m.question, ...u28Bytes(m.time), ...u14Bytes(m.roundtrip ?? NONE), ...m.encoders],
  },
  0x43: {
    type: 'status',
    read: (r) => {
      const session = r.u14(), cores = r.byte(), values = Array.from({ length: r.byte() }, () => r.u14());
      const m = { session, cores, counters: Object.fromEntries(COUNTERS.map((n, i) => [n, values[i]])) };
      if (values.length > COUNTERS.length) m.extra = values.slice(COUNTERS.length);
      return m;
    },
    write: (m) => {
      const values = [...COUNTERS.map((n) => m.counters[n]), ...(m.extra ?? [])];
      return [...u14Bytes(m.session), m.cores, values.length, ...values.flatMap(u14Bytes)];
    },
  },
};
/** The names of the frames, both directions. */
export const FRAME_TYPES = Object.values(FRAMES).map((t) => t.type);
const FRAME_BY_TYPE = Object.fromEntries(Object.entries(FRAMES).map(([k, t]) => [t.type, { code: +k, ...t }]));

function text(s) {
  return [...s].map((c) => c.charCodeAt(0)).concat(0);
}

function readFrame(b) {
  const end = b.indexOf(0xf7);
  if (end < 0 || b.slice(1, end).some((x) => x > 127)) return { damaged: 'interrupted' };
  if (b.length > MAX_FRAME) return { damaged: 'too long' };
  const body = b.slice(3, -1); // from type to check
  if (sum(body) % 128 !== 0) return { damaged: 'check' };
  const r = new Reader(body, body.length - 1);
  const code = r.byte();
  const t = FRAMES[code];
  if (!t) return { type: 'unknown', code, fields: hex(r.bytes(r.left)) };
  try {
    return { type: t.type, ...t.read(r) };
  } catch (e) {
    if (e instanceof Damaged) return { damaged: e.message };
    throw e;
  }
}

// --- plain MIDI (sections 9 and 11) -----------------------------------------------------------------------------
const GM_DRUMS = {
  35: 'bd', 36: 'bd', 37: 'rim', 38: 'sd', 40: 'sd', 39: 'cp', 42: 'hh', 44: 'hh', 46: 'oh', 41: 'lt', 43: 'lt',
  45: 'mt', 47: 'mt', 48: 'ht', 50: 'ht', 49: 'cr', 52: 'cr', 55: 'cr', 57: 'cr', 51: 'rd', 53: 'rd', 59: 'rd',
};
const CHANNEL_PART = { 0: 1, 1: 2, 2: 3, 3: 4, 9: 0 };
export const STOCK_CC = {
  7: ['volume', (x) => x],
  10: ['pan', (_, v) => (v <= 64 ? v / 128 : 0.5 + (v - 64) / 126)],
  71: ['lpq', (x) => 50 * x],
  72: ['release', (x) => 8 * x ** 2],
  73: ['attack', (x) => 8 * x ** 2],
  74: ['lpf', (x) => Math.max(20, 20000 * x ** 4)],
  75: ['decay', (x) => 8 * x ** 2],
  91: ['room', (x) => x],
};

function readStock([status, a, b]) {
  const ignored = { type: 'stock', action: 'ignored' };
  if (status === 0xfc) return { type: 'stock', action: 'release all' };
  if (status >= 0xf0) return ignored;
  const kind = status >> 4, part = CHANNEL_PART[status & 15];
  if (part === undefined) return ignored;
  const off = kind === 8 || (kind === 9 && b === 0);
  if (kind === 9 && !off) {
    if (part !== 0) return { type: 'stock', action: 'note on', part, note: a, gain: b / 127 };
    return GM_DRUMS[a] ? { type: 'stock', action: 'note on', part, sound: GM_DRUMS[a], gain: b / 127 } : ignored;
  }
  if (off) return part === 0 ? ignored : { type: 'stock', action: 'note off', part, note: a };
  if (kind === 0xb) {
    if (a === 120 || a === 123) return { type: 'stock', action: 'release channel', part };
    const cc = STOCK_CC[a];
    if (cc) return { type: 'stock', action: 'control', part, control: cc[0], value: cc[1](b / 127, b) };
  }
  return ignored;
}

/** The CCs on channel 16 the Device sends to the page, from the first number of each range. */
const PAGE_CCS = [
  { type: 'encoder', first: 20, names: ENCODERS, read: (v) => ({ count: v }), write: (m) => m.count },
  { type: 'button', first: 102, names: BUTTONS, read: (v) => ({ pressed: v === 127 }), write: (m) => (m.pressed ? 127 : 0) },
];

function readToPage([status, a, b]) {
  for (const r of PAGE_CCS) {
    if (status === 0xbf && a >= r.first && a < r.first + r.names.length) return { type: r.type, [r.type]: r.names[a - r.first], ...r.read(b) };
  }
  if (status === 0x9f || status === 0x8f) return { type: 'key', note: a, pressed: status === 0x9f && b > 0 };
  return { type: 'ignored' };
}

function writeToPage(m) {
  const r = PAGE_CCS.find((r) => r.type === m.type);
  if (r) return [0xbf, r.first + r.names.indexOf(m[r.type]), r.write(m)];
  return m.pressed ? [0x9f, m.note, 100] : [0x8f, m.note, 0];
}

/** The plain MIDI messages to the page. */
export const PAGE_TYPES = [...PAGE_CCS.map((r) => r.type), 'key'];

// --- the interface the tests use --------------------------------------------------------------------------------

/** What a reader gets from one whole message going in `direction` ('to device' or 'to page'). */
export function decode(b, direction) {
  if (b[0] === 0xf0 && b[1] === ID[0] && b[2] === ID[1]) return readFrame(b);
  return direction === 'to device' ? readStock(b) : readToPage(b);
}

/** The bytes of a message from its meaning. Stock messages and damaged frames have no single form. */
export function encode(m) {
  if (m.type === 'unknown') return frameOf([m.code, ...unhex(m.fields)]);
  const t = FRAME_BY_TYPE[m.type];
  if (t) return frameOf([t.code, ...t.write(m)]);
  return writeToPage(m);
}

const frameOf = (body) => [0xf0, ...ID, ...body, check(body), 0xf7];

/** The kind of a control, by name, so that tests can compare values within one step. */
export const kindOf = (name) => KINDS[CONTROL_BY_NAME[name].kind];

/** Section 6, wrap-around: what the Device does with a timed record at `time` (14 bits) when its clock is `now` (28 bits). */
export function whenDue(now, time) {
  const d = (time - (now % 16384) + 16384) % 16384;
  if (d < 8192) return { ahead: d };
  const late = 16384 - d;
  return { late, action: late <= 400 ? 'play' : 'drop' };
}

/** Section 10: how many bundles are counted as lost, for `seq` numbers in order of arrival. */
export function lostBundles(seqs) {
  let n = 0;
  for (let i = 1; i < seqs.length; i++) n += (seqs[i] - seqs[i - 1] - 1 + 128) % 128;
  return n;
}
