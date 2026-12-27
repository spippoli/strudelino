// SPDX-License-Identifier: AGPL-3.0-or-later
// A note's value, as Strudel's patterns give it, into the sound the Device plays: Strudel's rules for pitch and level
// (superdough's getFrequencyFromValue, noteToMidi and its gain times velocity).
// Its other controls are in controls.ts.
import { type Curve, linear } from './controls.ts';
import type { SoundName } from './protocol.ts';

/** What the Device plays of a note: its sound, MIDI pitch with fractions, and level (gain times velocity, each after Strudel's gain curve). */
export interface Sound {
  sound: SoundName;
  pitch: number;
  gain: number;
}

/** A note the Device leaves out: a sound it lacks, or a value that is not a number or a note. */
export type Left = { missing: string } | { invalid: string };

/** The names of the sounds in Strudel, its short aliases too, and in protocol.ts. */
export const SOUNDS = new Map<string, SoundName>(Object.entries({
  sawtooth: 'sawtooth', saw: 'sawtooth', supersaw: 'supersaw', triangle: 'triangle', tri: 'triangle',
  square: 'square', sqr: 'square', sine: 'sine', sin: 'sine', pulse: 'pulse', white: 'white', pink: 'pink', brown: 'brown',
  bd: 'bd', sd: 'sd', hh: 'hh', oh: 'oh', cp: 'cp', rim: 'rim', lt: 'lt', mt: 'mt', ht: 'ht', cr: 'cr', rd: 'rd',
}));
/** The drums, which play on a Part of their own. */
const DRUMS = new Set<string>('bd sd hh oh cp rim lt mt ht cr rd'.split(' '));
export const isDrum = (sound: SoundName) => DRUMS.has(sound);
const NOISES = new Set<SoundName>(['white', 'pink', 'brown']); // without a pitch that fm could move, as in Strudel
const DEFAULT_SOUND = 'triangle'; // Strudel's, when a note has no s
const DEFAULT_NOTE = 36; // Strudel's synths, when a note has neither note nor freq
const HIGHEST = 127.99; // a pitch travels as a small: 0 to 127.99
const CHROMA: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const ACCIDENTAL: Record<string, number> = { '#': 1, s: 1, b: -1, f: -1 };

/** A note name, as Strudel's noteToMidi reads it: c4 is 60, and the octave is 3 when none is given. */
function midi(name: string): number | undefined {
  const [, letter, accidentals, octave] = name.match(/^([a-gA-G])([#bsf]*)(-?[0-9]*)$/) ?? [];
  if (!letter) return undefined;
  const shift = [...accidentals!].reduce((sum, a) => sum + ACCIDENTAL[a]!, 0);
  return (Number(octave || 3) + 1) * 12 + CHROMA[letter.toLowerCase()]! + shift;
}

const number = (v: unknown, otherwise: number) => (v === undefined ? otherwise : typeof v === 'number' ? v : NaN);

/** The two factors of a note's level, each after Strudel's gain curve. */
export function levels(value: Record<string, unknown>, curve: Curve = linear) {
  return { gain: Math.max(0, curve(number(value.gain, 0.8))), velocity: Math.max(0, curve(number(value.velocity, 1))) };
}

/** `fm`: a knob can turn fm up, also while it is at 0. */
export function sound(value: Record<string, unknown>, curve: Curve = linear, fm = false): Sound | Left {
  const s = String(value.s ?? DEFAULT_SOUND);
  const name = s.toLowerCase(); // Strudel finds a sound in capitals too
  let kind = SOUNDS.get(name);
  if (!kind) return { missing: s };
  const drum = isDrum(kind); // (without note, freq and octave: controls.ts says so)
  // (whatever its sound: controls.ts says so. At 0 a sine is the same as fm, and another sound stays what it is in Strudel)
  if ((Number(value.fmi) || (fm && kind === 'sine')) && !NOISES.has(kind) && !drum) kind = 'fm';
  let pitch: number | undefined;
  const { note, freq, octave } = drum ? { note: 0, freq: undefined, octave: 0 } : value;
  if (typeof note === 'string') pitch = midi(note);
  else if (typeof note === 'number') pitch = note;
  else if (typeof freq === 'number' && freq > 0) pitch = 69 + 12 * Math.log2(freq / 440);
  else if (note === undefined && freq === undefined) pitch = DEFAULT_NOTE;
  if (pitch === undefined || !Number.isFinite(pitch)) return { invalid: String(note ?? freq) };
  for (const v of [octave, value.gain, value.velocity]) {
    if (!Number.isFinite(number(v, 0))) return { invalid: String(v) };
  }
  const gain = curve(number(value.gain, 0.8)) * curve(number(value.velocity, 1));
  return { sound: kind, pitch: Math.min(HIGHEST, Math.max(0, pitch + 12 * number(octave, 0))), gain: Math.max(0, gain) };
}
