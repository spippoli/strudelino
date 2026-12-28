// SPDX-License-Identifier: AGPL-3.0-or-later
// What the self-test sends for a minute: a dense song at volume zero. Four synth lines and drums at 134 beats a minute, with the controls that such lines have
// on the Reference page, so that the frames are as many and as long as those of a real song, and the Device renders them all. A gain of 0 is silence itself, and the
// keys do not take their sound from such notes (firmware/keys.c).
import type { Timed } from '../../library/src/device.ts';

/** A sixteenth, in ms. */
const STEP = 60_000 / 134 / 4;
type Line = Omit<Timed, 'at' | 'gain' | 'pitch'> & { on: readonly number[]; pitches: readonly number[] };

const every = (n: number, from = 0) => Array.from({ length: Math.ceil((16 - from) / n) }, (_, k) => from + k * n);
const drum = (sound: Timed['sound'], on: number[]): Line => ({ part: 0, sound, on, pitches: [0], duration: 0 });
const LINES: Line[] = [
  drum('bd', every(4)), drum('hh', every(1)), drum('oh', every(4, 2)), drum('cp', [4, 12]),
  { part: 1, sound: 'sawtooth', on: every(1), pitches: [33], duration: 0.07, controls: { attack: 0.001, decay: 0.3, sustain: 0.25, release: 0.03, lpf: 190, lpq: 14, lpenv: 2.6, lpattack: 0.001, lpdecay: 0.2, lpsustain: 0.001, lprelease: 0.01, fuzz: 1 } },
  { part: 2, sound: 'supersaw', on: [0, 2, 3, 6, 8, 10, 13, 14], pitches: [57, 60, 64, 67], duration: 0.18, controls: { attack: 0.001, decay: 0.5, sustain: 0.001, release: 0.15, lpf: 480, lpenv: 2, lpdecay: 0.29, hpf: 180, delay: 0.4, room: 0.3 } },
  { part: 3, sound: 'sawtooth', on: every(1), pitches: [45], duration: 0.1, controls: { decay: 0.4, sustain: 0.5, release: 0.012, lpf: 700, lpq: 26, lpenv: 2, lpdecay: 0.25, lpsustain: 0.4, ftype: 1, hpf: 400, delay: 0.25 } },
  { part: 4, sound: 'fm', on: every(1), pitches: [69], duration: 0.2, controls: { attack: 0.01, release: 0.1, fm: 3, fmh: 2, pan: 0.6, room: 0.3 } },
];

/** The notes from one moment to another, in ms since the song began. */
export function notes(from: number, to: number): Timed[] {
  const all: Timed[] = [];
  for (let step = Math.ceil(from / STEP); step * STEP < to; step++)
    for (const { on, pitches, ...line } of LINES)
      if (on.includes(step % 16)) for (const pitch of pitches) all.push({ ...line, pitch, at: step * STEP, gain: 0 });
  return all;
}

/** What the self-test plays to be heard: four notes of a chord, one on the other, soft and round. High enough for the FM-1's own small speaker. */
export const MELODY: Timed[] = [57, 64, 69, 73].map((pitch, k) => ({
  part: 1, sound: 'supersaw', pitch, at: k * 260, duration: 0.5, gain: 0.35, controls: { attack: 0.01, release: 0.9, lpf: 1800, room: 0.3 },
}));
