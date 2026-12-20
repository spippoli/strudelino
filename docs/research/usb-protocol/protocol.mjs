// Draft encoders and decoders for the candidates compared in ../usb-protocol.md (issue #11).
// Research code: it exists to count bytes and to prove that the layouts can be read back. Not the Library.
// SPDX-License-Identifier: GPL-3.0-or-later

// --- values: every control travels as 14 bits --------------------------------------------------------------------
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const linear = (scale, offset = 0) => ({
  to: (x) => clamp(Math.round(x * scale) + offset, 0, 16383),
  from: (v) => (v - offset) / scale,
});
export const KIND = {
  // 20 Hz to 20480 Hz, 1638 steps per octave (0.7 cent)
  freq: { to: (f) => clamp(Math.round((Math.log2(Math.max(f, 20) / 20) * 16383) / 10), 0, 16383), from: (v) => 20 * 2 ** ((v * 10) / 16383) },
  // 0, then 0.5 ms to 32 s, 1024 steps per doubling (0.07 %)
  time: { to: (t) => (t <= 0 ? 0 : clamp(Math.round(1024 * Math.log2(t / 0.0005)) + 1, 1, 16383)), from: (v) => (v ? 0.0005 * 2 ** ((v - 1) / 1024) : 0) },
  gain: linear(4096), // 0 to 4: Strudel does not clamp gain at 1
  level: linear(8191), // 0 to 2: sends go above 1
  pan: linear(16382), // 0.5 is exact
  dB: linear(256), // 0 to 64
  octaves: linear(1024, 8192), // -8 to +8
  semitones: linear(128, 8192), // -64 to +64
  small: linear(128), // 0 to 128
  int: linear(1),
};

// --- controls: id = position. Groups of 7 that are often used together. Draft: the Engines decide the final list. ---
export const CONTROLS = [
  ['gain', 'gain'], ['cutoff', 'freq'], ['resonance', 'dB'], ['hcutoff', 'freq'], ['pan', 'pan'], ['room', 'level'], ['delay', 'level'],
  ['attack', 'time'], ['decay', 'time'], ['sustain', 'level'], ['release', 'time'], ['delaytime', 'time'], ['delayfeedback', 'level'], ['roomsize', 'small'],
  ['lpenv', 'octaves'], ['lpattack', 'time'], ['lpdecay', 'time'], ['lpsustain', 'level'], ['lprelease', 'time'], ['ftype', 'int'], ['fanchor', 'level'],
  ['distort', 'small'], ['distortvol', 'level'], ['shape', 'level'], ['postgain', 'gain'], ['hresonance', 'dB'], ['bandf', 'freq'], ['bandq', 'dB'],
  ['vib', 'small'], ['vibmod', 'small'], ['penv', 'semitones'], ['pattack', 'time'], ['pdecay', 'time'], ['fmi', 'small'], ['fmh', 'small'],
  ['unison', 'int'], ['detune', 'small'], ['spread', 'level'], ['n', 'int'], ['orbit', 'int'], ['duckorbit', 'int'], ['duckattack', 'time'],
  ['dry', 'level'], ['phaserrate', 'small'], ['tremolo', 'small'], ['pw', 'level'], ['cut', 'int'], ['follow1', 'int'], ['follow2', 'int'],
].map(([name, kind], id) => ({ id, name, kind, ...KIND[kind] }));
export const BY_NAME = Object.fromEntries(CONTROLS.map((c) => [c.name, c]));

// --- what the Library works out before sending --------------------------------------------------------------------
// seconds: length of the event. Returns a Device note: numbers only, no Strudel rule left to apply.
export function resolve(value, seconds, { part = 0, sound = 0 } = {}) {
  const v = { ...value };
  const out = { part, sound, note: v.note ?? 0, length: seconds, controls: {} };
  const c = out.controls;
  const g = (v.gain ?? 0.8) * (v.velocity ?? 1);
  c.gain = g;
  // Setting one envelope control drops the defaults of the others (superdough getADSRValues), so all four travel.
  const env = (names, sus) => {
    const [a, d, s, r] = names.map((n) => v[n]);
    if ([a, d, s, r].every((x) => x == null)) return;
    const full = s ?? (d == null ? 1 : 0.001);
    [Math.max(a ?? 0, 0.001), Math.max(d ?? 0, 0.001), Math.min(full, 1), Math.max(r ?? 0, 0.01)].forEach((x, i) => (c[names[i]] = x));
  };
  env(['attack', 'decay', 'sustain', 'release']);
  env(['lpattack', 'lpdecay', 'lpsustain', 'lprelease']);
  for (const { name } of CONTROLS) if (typeof v[name] === 'number' && !(name in c)) c[name] = v[name];
  return out;
}
// What the Device gets back after the 14-bit steps: the round-trip tests compare against this.
export const quantise = (n) => ({
  part: n.part, sound: n.sound, note: KIND.small.from(KIND.small.to(n.note)), length: KIND.time.from(KIND.time.to(n.length)),
  controls: Object.fromEntries(CONTROLS.filter((c) => c.name in n.controls).map((c) => [c.name, c.from(c.to(n.controls[c.name]))])),
});

const hi = (v) => (v >> 7) & 127, lo = (v) => v & 127, u14 = (h, l) => (h << 7) | l;

// === Candidate A: plain MIDI ======================================================================================
// CC121 (forget the last note's controls), program, CC pairs (MSB n, LSB n+32), NRPN past the 29th, note on; note off later.
export const A_CC = [7, 1, 2, 3, 10, 4, 5, 8, 9, 11, ...Array.from({ length: 20 }, (_, i) => 12 + i)]; // control id -> CC; 0 and 6 are taken
const A_FINE = 94, A_GAIN = 0; // single CC: fraction of a semitone
export function encodeA(n, st = {}, bits = 14) {
  const ch = n.part, on = [], cc = (a, b) => on.push([0xb0 | ch, a, b]);
  cc(121, 0);
  if (st[ch] !== n.sound) on.push([0xc0 | ch, n.sound]);
  st[ch] = n.sound;
  const p = KIND.small.to(n.note);
  if (lo(p)) cc(A_FINE, lo(p));
  const g = n.controls.gain, plain = g <= 1 && g > 0.5 / 127;
  for (const c of CONTROLS) {
    if (!(c.name in n.controls) || (c.id === A_GAIN && plain)) continue;
    const v = c.to(n.controls[c.name]);
    if (c.id < A_CC.length) { cc(A_CC[c.id], hi(v)); if (bits > 7 && A_CC[c.id] < 32) cc(A_CC[c.id] + 32, lo(v)); }
    else { cc(99, 0); cc(98, c.id); cc(6, hi(v)); if (bits > 7) cc(38, lo(v)); }
  }
  on.push([0x90 | ch, hi(p), plain ? Math.round(g * 127) : 127]);
  return { on, off: [[0x80 | ch, hi(p), 0]] };
}
export function decodeA(messages, st = {}) {
  const notes = [];
  for (const [s, a, b] of messages) {
    const ch = s & 15, q = (st[ch] ??= { sound: 0, raw: {}, fine: 0, nrpn: 0 });
    if (s >> 4 === 0xc) q.sound = a;
    else if (s >> 4 === 0xb) {
      const i = A_CC.indexOf(a), j = a >= 32 ? A_CC.indexOf(a - 32) : -1;
      if (a === 121) { q.raw = {}; q.fine = 0; }
      else if (a === A_FINE) q.fine = b;
      else if (a === 98) q.nrpn = b;
      else if (a === 6) q.raw[q.nrpn] = b << 7;
      else if (a === 38) q.raw[q.nrpn] |= b;
      else if (i >= 0) q.raw[i] = b << 7;
      else if (j >= 0) q.raw[j] |= b;
    } else if (s >> 4 === 9 && b) {
      const controls = Object.fromEntries(Object.entries(q.raw).map(([id, v]) => [CONTROLS[id].name, CONTROLS[id].from(v)]));
      if (!('gain' in controls)) controls.gain = b / 127;
      notes.push({ part: ch, sound: q.sound, note: a + q.fine / 128, controls });
    }
  }
  return notes;
}

// === The note body shared by B and C ==============================================================================
// sound, pitch (14), length (14), groups present (7 flags), one byte of 7 flags per group, then 14 bits per control.
function body(n) {
  const p = KIND.small.to(n.note), l = KIND.time.to(n.length), masks = [0, 0, 0, 0, 0, 0, 0], values = [];
  for (const c of CONTROLS) if (c.name in n.controls) {
    masks[(c.id / 7) | 0] |= 1 << c.id % 7;
    const v = c.to(n.controls[c.name]);
    values.push(hi(v), lo(v));
  }
  const groups = masks.reduce((g, m, i) => g | (m ? 1 << i : 0), 0);
  return [n.sound, hi(p), lo(p), hi(l), lo(l), groups, ...masks.filter(Boolean), ...values];
}
// known: how many controls this reader knows. Later ones are skipped: an older Device can read a newer note.
function readBody(b, i, known = CONTROLS.length) {
  const sound = b[i++], note = KIND.small.from(u14(b[i++], b[i++])), length = KIND.time.from(u14(b[i++], b[i++])), groups = b[i++];
  const ids = [], controls = {};
  for (let g = 0; g < 7; g++) if (groups & (1 << g)) { const m = b[i++]; for (let k = 0; k < 7; k++) if (m & (1 << k)) ids.push(g * 7 + k); }
  for (const id of ids) { const v = u14(b[i++], b[i++]); if (id < known) controls[CONTROLS[id].name] = CONTROLS[id].from(v); }
  if (!(i <= b.length)) throw new Error('record cut short');
  return [{ sound, note, length, controls }, i];
}

// === Candidate B: one SysEx per note, sent when due ===============================================================
export const ID = [0x7d, 0x55]; // non-commercial id, then ours: fm1-base uses 7D 53 and 7D 4C
export const encodeB = (n) => [0xf0, ...ID, 0x10 | n.part, ...body(n), 0xf7];
export function decodeB(f) {
  if (f[0] !== 0xf0 || f[1] !== ID[0] || f[2] !== ID[1] || f[3] >> 4 !== 1 || f.at(-1) !== 0xf7) throw new Error('not a note');
  const [n, end] = readBody(f.slice(0, -1), 4);
  if (end !== f.length - 1) throw new Error('length');
  return { part: f[3] & 15, ...n };
}

// === Candidate C: timed bundles ===================================================================================
// F0 7D 55 20 seq {record}* check F7. Record: type/part, then NOTE: time (14 bits of 0.25 ms) + body | LIVE: value | FLUSH: nothing
export const TICK = 0.00025, WRAP = 16384;
export const MAX_FRAME = 240; // under Chrome's 256-byte ALSA chunk and under fm1-base's 646
const check = (b) => (128 - (b.reduce((s, x) => s + x, 0) & 127)) & 127;
export const note = (n, time) => { const t = Math.round(time / TICK) % WRAP; return [n.part, hi(t), lo(t), ...body(n)]; };
export const live = (slot, control, value) => { const v = BY_NAME[control].to(value); return [0x10 | slot, BY_NAME[control].id, hi(v), lo(v)]; };
export const flush = () => [0x20];
export function bundle(records, st = { seq: 0 }) {
  const frames = [];
  for (let i = 0; i < records.length; ) {
    const f = [0xf0, ...ID, 0x20, st.seq];
    st.seq = (st.seq + 1) & 127;
    do f.push(...records[i++]); while (i < records.length && f.length + records[i].length + 2 <= MAX_FRAME);
    f.push(check(f.slice(3)), 0xf7);
    frames.push(f);
  }
  return frames;
}
export function decodeC(f, st = {}, known) {
  if (f[0] !== 0xf0 || f[1] !== ID[0] || f[2] !== ID[1] || f[3] !== 0x20 || f.at(-1) !== 0xf7) throw new Error('not a bundle');
  if ((f.slice(3, -1).reduce((s, x) => s + x, 0) & 127) !== 0) throw new Error('check');
  const lost = st.seq === undefined ? 0 : (f[4] - st.seq) & 127, out = [];
  st.seq = (f[4] + 1) & 127;
  const b = f.slice(0, -2);
  for (let i = 5; i < b.length; ) {
    const h = b[i++];
    if (h >> 4 === 0) { const time = u14(b[i++], b[i++]) * TICK, [n, e] = readBody(b, i, known); i = e; out.push({ type: 'note', time, part: h & 15, ...n }); }
    else if (h >> 4 === 1) { const c = CONTROLS[b[i++]]; out.push({ type: 'live', slot: h & 15, control: c.name, value: c.from(u14(b[i++], b[i++])) }); }
    else if (h === 0x20) out.push({ type: 'flush' });
    else throw new Error('record type');
  }
  return { lost, records: out };
}

// === Messages that are the same for B and C =======================================================================
const ascii = (s, max) => [...s].slice(0, max).map((ch) => (ch >= ' ' && ch <= '~' ? ch.charCodeAt(0) : 63));
export const hello = (major, minor, session) => [0xf0, ...ID, 0x01, major, minor, session, 0xf7];
export const helloReply = (d) => [0xf0, ...ID, 0x02, d.major, d.minor, d.session, ...d.firmware, d.parts, d.voices, ...d.counters, ...ascii(d.name, 16), 0xf7];
// slot, position 0..16383 for a bar, label, value as text (the Library formats it, so screen and code show the same)
export const slider = (slot, pos, label, text) => [0xf0, ...ID, 0x30 | slot, hi(pos), lo(pos), ...ascii(label, 12), 0, ...ascii(text, 8), 0xf7];
export const error = (code, count, arg = 0) => [0xf0, ...ID, 0x04, code, Math.min(count, 127), hi(arg), lo(arg), 0xf7];
// Device -> computer, immediate: channel messages on channel 16. Encoder e (0-6): CC 20+e = running count of clicks, mod 128.
export const encoder = (e, count) => [0xbf, 20 + e, count & 127];
export const clicks = (before, now) => ((now - before + 64) & 127) - 64; // -64..63 since the last one that arrived

// --- USB-MIDI: 4-byte events -------------------------------------------------------------------------------------
export function usbEvents(m) {
  if (m[0] !== 0xf0) return [[m[0] >> 4, m[0], m[1] ?? 0, m[2] ?? 0]];
  const out = [];
  for (let i = 0; i < m.length; i += 3) {
    const k = Math.min(3, m.length - i), end = i + 3 >= m.length;
    out.push([end ? 4 + k : 4, m[i], m[i + 1] ?? 0, m[i + 2] ?? 0]);
  }
  return out;
}
