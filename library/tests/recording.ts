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

/** Both channels of a recording. */
export function readStereo(file: string): { left: Recording; right: Recording } {
  const left = read(file);
  const data = readFileSync(file).subarray(46);
  return { left, right: { rate: left.rate, x: left.x.map((_, i) => data.readInt16LE(4 * i) / 32768) } };
}

/** The peak of 10 ms around the moment `ms` after `start`, which holds a whole cycle from 100 Hz up. */
export function peak({ x, rate }: Recording, start: number, ms: number) {
  const at = start + Math.round((ms * rate) / 1000);
  const half = Math.round(rate / 200);
  return x.subarray(at - half, at + half).reduce((most, v) => Math.max(most, Math.abs(v)), 0);
}

/**
 * Checks the sound of note("a2").s("sawtooth").attack(.1).release(.3).pan(.2) with notes of `heldMs`: a rise of 100 ms to
 * a level it keeps, 300 ms of release, and Web Audio's equal-power pan. Returns how many notes it checked.
 */
export function slowAndLeft(file: string, heldMs: number) {
  const { left, right } = readStereo(file);
  const ms = left.rate / 1000;
  const found = notes(left).filter((n) => n.start > 0 && n.end < left.x.length - 1);
  for (const n of found) {
    const length = (n.end - n.start) / ms;
    assert.ok(Math.abs(length - heldMs - 300) <= 3, `${length.toFixed(1)} ms long`);
    const full = peak(left, n.start, heldMs - 50);
    for (const [at, level] of [[50, 0.5], [150, 1], [heldMs + 150, 0.5]] as const) {
      const got = peak(left, n.start, at) / full;
      assert.ok(Math.abs(got - level) <= 0.07, `${got.toFixed(3)} of its level at ${at} ms, not ${level}`);
    }
    const held = [n.start + 150 * ms, n.start + (heldMs - 20) * ms] as const;
    const sides = rms(right.x.subarray(...held)) / rms(left.x.subarray(...held));
    assert.ok(Math.abs(sides - Math.tan((0.2 * Math.PI) / 2)) <= 0.005, `right at ${sides.toFixed(3)} of left`);
  }
  return found.length;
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
 * Checks what note("a1 a2").s("sawtooth").clip(.5).velocity("1 .5").drift(0) plays at 0.5 cycles a second: notes a second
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

/** How loud a recording is, in LUFS, with the gates of ITU-R BS.1770, and its highest sample, in dB of full scale. */
export function level(file: string): { loudness: number; peak: number } {
  const { left, right } = readStereo(file);
  const { rate } = left, step = Math.round(rate / 10);
  const steps = Array.from({ length: Math.floor(left.x.length / step) }, () => 0); // the energy of each 100 ms, both sides
  for (const { x } of [left, right]) {
    const heard = weighted(x, rate);
    for (let i = 0; i < step * steps.length; i++) steps[Math.floor(i / step)]! += heard[i]! ** 2 / step;
  }
  const lufs = (energy: number) => -0.691 + 10 * Math.log10(energy);
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const blocks = steps.slice(3).map((_, k) => mean(steps.slice(k, k + 4))).filter((energy) => lufs(energy) > -70);
  const gate = lufs(mean(blocks)) - 10;
  let peak = 0;
  for (const { x } of [left, right]) for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]!));
  return { loudness: lufs(mean(blocks.filter((energy) => lufs(energy) > gate))), peak: 20 * Math.log10(peak) };
}

/** A recording through the K-weighting of BS.1770: a shelf, then a high-pass. */
function weighted(x: Float64Array, rate: number) {
  const k = (f: number) => Math.tan((Math.PI * f) / rate);
  const [s, h] = [k(1681.974450955533), k(38.13547087602444)], [qs, qh] = [0.7071752369554196, 0.5003270373238773];
  const vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416;
  const shelf = [vh + (vb * s) / qs + s * s, 2 * (s * s - vh), vh - (vb * s) / qs + s * s, 2 * (s * s - 1), 1 - s / qs + s * s].map((c) => c / (1 + s / qs + s * s));
  const a = 1 + h / qh + h * h, high = [1, -2, 1, (2 * (h * h - 1)) / a, (1 - h / qh + h * h) / a];
  return [shelf, high].reduce((y, c) => filtered(y, c as [number, number, number, number, number]), x);
}

/** The energy in each octave from 22 Hz up: around 31 Hz, 62, 125 and so on to 8 kHz. */
export function octaves(x: Float64Array, rate: number): number[] {
  const size = 8192, all = Array.from({ length: 9 }, () => 0), window = Float64Array.from({ length: size }, (_, i) => Math.sin((Math.PI * i) / size) ** 2);
  const octave = Array.from({ length: size / 2 }, (_, k) => Math.round(Math.log2((k * rate) / size / 31.25)));
  for (let at = 0; at + size <= x.length; at += size) {
    const re = x.slice(at, at + size).map((v, i) => v * window[i]!), im = new Float64Array(size);
    fourier(re, im);
    for (let k = 1; k < size / 2; k++) {
      if (octave[k]! >= 0 && octave[k]! < all.length) all[octave[k]!]! += (re[k]! ** 2 + im[k]! ** 2) / x.length / size;
    }
  }
  return all;
}

/** The Fourier transform of some samples, a power of two of them, in their place. */
function fourier(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j], im[i], im[j]] = [re[j]!, re[i]!, im[j]!, im[i]!];
  }
  for (let half = 1; half < n; half *= 2) {
    for (let k = 0; k < half; k++) {
      const c = Math.cos((Math.PI * k) / half), s = -Math.sin((Math.PI * k) / half);
      for (let i = k; i < n; i += 2 * half) {
        const j = i + half, r = re[j]! * c - im[j]! * s, m = re[j]! * s + im[j]! * c;
        re[j] = re[i]! - r;
        im[j] = im[i]! - m;
        re[i]! += r;
        im[i]! += m;
      }
    }
  }
}

function filtered(x: Float64Array, [b0, b1, b2, a1, a2]: [number, number, number, number, number]) {
  const y = new Float64Array(x.length);
  for (let i = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0; i < x.length; i++) {
    const now = x[i]!, out = b0 * now + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1, x1 = now, y2 = y1, y1 = y[i] = out;
  }
  return y;
}
