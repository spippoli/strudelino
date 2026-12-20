// node --test protocol.test.mjs   (STRUDEL=<checkout> adds every event of the 31 tunes)
// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import * as p from './protocol.mjs';
import { tunes } from './corpus.mjs';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
function same(got, want, { gain7 = false } = {}) {
  assert.equal(got.part, want.part); assert.equal(got.sound, want.sound);
  close(got.note, want.note);
  if ('length' in got) close(got.length, want.length);
  assert.deepEqual(Object.keys(got.controls).sort(), Object.keys(want.controls).sort());
  for (const k in want.controls) close(got.controls[k], want.controls[k], gain7 && k === 'gain' ? 0.5 / 127 + 1e-3 : 1e-9);
}
let seed = 1;
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const RANGE = { freq: [20, 20000], time: [0, 30], gain: [0, 3.9], level: [0, 1.9], pan: [0, 1], dB: [0, 60], octaves: [-7, 7], semitones: [-60, 60], small: [0, 120], int: [0, 127] };
function random() {
  const controls = { gain: rnd() * 2 };
  for (const c of p.CONTROLS) if (rnd() < 0.3) { const [a, b] = RANGE[c.kind]; controls[c.name] = c.kind === 'int' ? Math.floor(rnd() * b) : a + rnd() * (b - a); }
  return { part: Math.floor(rnd() * 16), sound: Math.floor(rnd() * 128), note: rnd() * 127, length: rnd() * 20, controls };
}
const corpus = process.env.STRUDEL ? tunes(process.env.STRUDEL).flatMap((t) => t.events.map((e) => p.resolve(e.value, e.seconds, { sound: e.sound, part: e.sound % 8 }))) : [];
const cases = [...Array.from({ length: 5000 }, random), ...corpus];

test(`A, B and C return every note (${cases.length})`, () => {
  const a = {}, da = {}, sc = { seq: 0 }, dc = {};
  for (const n of cases) {
    const want = p.quantise(n);
    const { on } = p.encodeA(n, a), got = p.decodeA(on, da);
    assert.equal(got.length, 1); same(got[0], want, { gain7: true });
    same(p.decodeB(p.encodeB(n)), want);
    const [f] = p.bundle([p.note(n, 1.25)], sc), c = p.decodeC(f, dc);
    assert.equal(c.lost, 0); same(c.records[0], want); close(c.records[0].time, 1.25);
    for (const m of [...on, p.encodeB(n), f]) {
      const inner = m[0] === 0xf0 ? m.slice(1, -1) : m.slice(1);
      assert.ok(inner.every((x) => Number.isInteger(x) && x >= 0 && x < 128));
    }
  }
});
test('the steps are finer than the sliders', () => {
  close(p.BY_NAME.cutoff.from(p.BY_NAME.cutoff.to(1000)), 1000, 5e-4);
  close(p.BY_NAME.release.from(p.BY_NAME.release.to(0.2)), 0.2, 5e-4);
  assert.equal(p.BY_NAME.pan.from(p.BY_NAME.pan.to(0.5)), 0.5);
});
test('bundles split under the limit, keep order, and mix records', () => {
  const ns = cases.slice(0, 40), st = { seq: 120 }, d = {};
  const recs = [p.flush(), ...ns.map((n, i) => p.note(n, i / 100)), p.live(2, 'cutoff', 700)], frames = p.bundle(recs, st);
  assert.ok(frames.length > 1 && frames.every((f) => f.length <= p.MAX_FRAME));
  const got = frames.flatMap((f) => { const r = p.decodeC(f, d); assert.equal(r.lost, 0); return r.records; });
  assert.equal(got.length, recs.length); assert.equal(got[0].type, 'flush');
  ns.forEach((n, i) => same(got[i + 1], p.quantise(n)));
  assert.equal(got.at(-1).slot, 2); close(got.at(-1).value, 700, 1e-3);
});
test('a lost bundle is counted; one wrong byte is refused', () => {
  const st = { seq: 0 }, d = {}, f = cases.slice(0, 4).map((n) => p.bundle([p.note(n, 0)], st)[0]);
  p.decodeC(f[0], d); assert.equal(p.decodeC(f[3], d).lost, 2);
  for (let i = 3; i < f[1].length - 1; i++) { const bad = [...f[1]]; bad[i] = (bad[i] + 1) & 127; assert.throws(() => p.decodeC(bad)); }
  for (let i = 4; i < f[1].length - 1; i++) assert.throws(() => p.decodeC([...f[1].slice(0, i), 0xf7]), `cut at ${i}`);
});
test('an older Device skips controls it does not know', () => {
  const n = { part: 1, sound: 2, note: 60, length: 1, controls: { gain: 1, cutoff: 500, pw: 0.5, unison: 7 } };
  const [f] = p.bundle([p.note(n, 0), p.note(n, 0.1)]);
  const r = p.decodeC(f, {}, 20).records;
  assert.equal(r.length, 2); assert.deepEqual(Object.keys(r[1].controls), ['gain', 'cutoff']);
});
test('encoder counts survive lost messages and the wrap', () => {
  let count = 0, sum = 0, last = 0;
  for (let i = 0; i < 20000; i++) {
    const step = Math.floor(rnd() * 9) - 4; count += step;
    if (rnd() < 0.2) { const c = p.encoder(3, count)[2]; sum += p.clicks(last, c); last = c; }
  }
  const c = p.encoder(3, count)[2]; sum += p.clicks(last, c);
  assert.equal(sum, count);
});
test('text messages stay 7-bit and bounded', () => {
  const m = p.slider(3, 9000, 'cutoff però lungo', '1234.5678');
  assert.ok(m.slice(1, -1).every((x) => x < 128)); assert.ok(m.length <= 3 + 1 + 2 + 12 + 1 + 8 + 1);
});
