// SPDX-License-Identifier: AGPL-3.0-or-later
// Measurements on what the Device played in the simulator: a 16-bit stereo WAV that the firmware wrote (its "record").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export interface Recording {
  /** the left channel, -1 to 1 */
  x: Float64Array;
  rate: number;
}

export function read(file: string): Recording {
  const b = readFileSync(file);
  const rate = b.readUInt32LE(24);
  const data = b.subarray(44);
  const x = new Float64Array(data.length / 4);
  for (let i = 0; i < x.length; i++) x[i] = data.readInt16LE(4 * i) / 32768;
  return { x, rate };
}

/** A sound between two silences of at least `quiet` samples: its first and its last sample, plus one. */
export interface Note {
  start: number;
  end: number;
}

export function notes({ x }: Recording, quiet = 200): Note[] {
  const found: Note[] = [];
  let last = -Infinity;
  for (let i = 0; i < x.length; i++) {
    if (!x[i]) continue;
    if (i - last > quiet) found.push({ start: i, end: i + 1 });
    found.at(-1)!.end = i + 1;
    last = i;
  }
  return found;
}

export function rms(x: Float64Array) {
  return Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
}

/** The amplitude of `freq` in x, Hann-windowed. */
export function tone(x: Float64Array, rate: number, freq: number) {
  let re = 0, im = 0, w = 0;
  for (let i = 0; i < x.length; i++) {
    const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / x.length);
    const a = (2 * Math.PI * freq * i) / rate;
    re += x[i]! * h * Math.cos(a);
    im -= x[i]! * h * Math.sin(a);
    w += h;
  }
  return (2 * Math.hypot(re, im)) / w;
}

/** The frequency near `near`: the one of the strongest tone within 3 % of it, to 0.1 Hz. */
export function pitch(x: Float64Array, rate: number, near: number) {
  let best = near, strongest = 0;
  for (let f = near * 0.97; f <= near * 1.03; f += 0.1) {
    const a = tone(x, rate, f);
    if (a > strongest) (strongest = a), (best = f);
  }
  return best;
}

/**
 * Checks what note("a1 a2").s("sawtooth").clip(.5).velocity("1 .5") plays at 0.5 cycles a second: notes a second
 * apart, a1 and a2 in turn, each 0.5 s and the release of 10 ms, a2 at half the level of a1. Notes cut by the start or
 * the end of the recording are left out: at least `count` remain. `gapMs`: how far a note may be from a second after
 * the one before. Messages reach the simulator in steps of a few ms, so the Library knows its clock within a few ms
 * there: the firmware's own tests check that a note starts at its sample.
 */
export function played(r: Recording, count: number, gapMs = 10) {
  const ms = r.rate / 1000;
  const found = notes(r).filter((n) => n.start > 0 && n.end < r.x.length - 1);
  assert.ok(found.length >= count, `${found.length} notes: ${found.map((n) => (n.start / ms).toFixed(1)).join(', ')} ms`);
  const levels: Record<string, number[]> = { a1: [], a2: [] };
  let before = '';
  found.forEach((n, k) => {
    const held = r.x.subarray(n.start + 100 * ms, n.start + 480 * ms);
    const [name, hz] = tone(held, r.rate, 110) > tone(held, r.rate, 55) ? ['a2', 110] : ['a1', 55];
    assert.notEqual(name, before, `note ${k} is ${name} again`);
    before = name;
    if (k) {
      const gap = (n.start - found[k - 1]!.start) / ms;
      assert.ok(Math.abs(gap - 1000) <= gapMs, `${name}, note ${k}: ${gap.toFixed(2)} ms after the one before`);
    }
    const length = (n.end - n.start) / ms;
    assert.ok(Math.abs(length - 510) <= 1, `${name}, note ${k}: ${length.toFixed(2)} ms long`);
    const cents = 1200 * Math.log2(pitch(held, r.rate, hz) / hz);
    assert.ok(Math.abs(cents) <= 5, `${name}, note ${k}: ${cents.toFixed(1)} cents off`);
    levels[name]!.push(rms(held));
  });
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  for (const v of Object.values(levels)) assert.ok(Math.max(...v) / Math.min(...v) < 1.01, 'each note at the same level');
  const ratio = mean(levels.a2!) / mean(levels.a1!);
  assert.ok(Math.abs(ratio - 0.5) <= 0.01, `a2 at ${ratio.toFixed(3)} of a1`);
}
