// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device's knobs on the sliders of the code, in an editor without a browser (editor.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Transaction } from '@codemirror/state';
import { Knobs, place, SWEEP, valueAt } from '../src/knobs.ts';
import { Sliders } from '../src/sliders.ts';
import { editorPage } from './editor.ts';

/** An editor with this code evaluated, and knobs on it. The time is the test's. */
function playing(code: string) {
  const e = editorPage();
  let now = 1000;
  const sliders: Sliders = new Sliders(e.page, { evaluated: (at) => knobs.evaluated(at), undone: () => knobs.undone() }, () => now);
  const knobs = new Knobs(sliders);
  e.view.dispatch({ changes: { from: 0, insert: code }, annotations: Transaction.addToHistory.of(false) });
  const evaluate = () => {
    now += 1000;
    sliders.evaluating(e.code());
    e.show(e.run());
  };
  evaluate();
  return {
    ...e, sliders, knobs, evaluate,
    begin: () => (sliders.evaluating(e.code()), e.code()),
    wait: (ms: number) => (now += ms),
    /** one click at a time, `every` ms apart */
    turn(k: number, clicks: number, every = 300) {
      for (let i = 0; i < Math.abs(clicks); i++) knobs.turned(k, Math.sign(clicks), (now += every));
    },
  };
}

test('256 slow clicks go from one end of a slider to the other, and no click is wasted', () => {
  for (const [min, max] of [[0, 1], [0, 2], [-100, 100], [0, 5000], [1, 5], [10, 0], [100, 8000], [20, 20000], [0, 0.01]] as const) {
    const p = playing(`x.lpf(slider(${min}, ${min}, ${max}))`);
    const seen = new Set([min as number]);
    for (let i = 0; i < SWEEP; i++) {
      p.turn(0, 1);
      seen.add(p.values()[0] as number);
      assert.equal(p.code(), `x.lpf(slider(${p.values()[0]}, ${min}, ${max}))`);
    }
    assert.equal(p.values()[0], max, `${min} to ${max}`);
    assert.equal(seen.size, SWEEP + 1, `${min} to ${max}: every click changes the number`);
    p.turn(0, 1);
    assert.equal(p.values()[0], max, 'and it stops there');
    p.turn(0, -SWEEP);
    assert.equal(p.values()[0], min);
  }
});

test('turned fast, a knob goes up to 4 times further', () => {
  const p = playing('x.gain(slider(0))');
  p.turn(0, 10, 200);
  assert.equal(p.values()[0], Number((10 / SWEEP).toFixed(3)), '5 clicks a second: no faster');
  p.turn(0, -10);
  p.turn(0, 60, 1000 / 140);
  const fast = p.values()[0] as number;
  assert.ok(fast > (3.7 * 60) / SWEEP && fast <= (4 * 60) / SWEEP, `60 clicks at 140 a second: ${fast}`);
});

test('a range above 0 whose end is at least 10 times its start is turned by ratios', () => {
  const p = playing('x.lpf(slider(100, 100, 6400)).hpf(slider(100, 100, 900))');
  p.turn(0, SWEEP / 2);
  p.turn(1, SWEEP / 2);
  assert.deepEqual(p.values(), [800, 500]);
  for (const range of [{ min: 100, max: 6400 }, { min: -5, max: 5 }, { min: 3, max: 1 }]) {
    for (const x of [0, 0.25, 1]) assert.ok(Math.abs(place(range, valueAt(range, x)) - x) < 0.01);
  }
});

test("a click is a step of the slider when that is larger, and values are always on the slider's steps", () => {
  const p = playing('x.s(slider(2, 0, 7, 1)).lpf(slider(100, 100, 8000, 500)).gain(slider(.42, 0, 1, .1)).pan(slider(.5, 0, 1, .001))');
  p.turn(0, 3, 5);
  p.turn(1, 1);
  p.turn(2, 1);
  p.turn(3, 1);
  assert.deepEqual(p.values(), [5, 600, 0.5, 0.504]);
  p.turn(0, 10);
  p.turn(1, 20);
  assert.deepEqual(p.values().slice(0, 2), [7, 8000]);
});

test('ranges with a negative bound work, and their controls are put right', () => {
  const p = playing('x.a(slider(-5, -10, 10)).b(slider(5, -10, 10))');
  assert.deepEqual(p.controls().map(({ min, max, value }) => [min, max, Number(value)]), [[-10, 10, -5], [-10, 10, 5]]);
  p.turn(0, 128);
  p.turn(1, -128);
  assert.equal(p.code(), 'x.a(slider(5, -10, 10)).b(slider(-5, -10, 10))');
  p.evaluate();
  assert.deepEqual(p.values(), [5, -5]);
  p.turn(0, -64);
  assert.equal(p.code(), 'x.a(slider(0, -10, 10)).b(slider(-5, -10, 10))');
});

test('number, value and control agree, also with two knobs at once and after an evaluation', () => {
  const p = playing('a: x.lpf(slider(800, 100, 5000))\nb: x.gain(slider(0.5)).pan(slider(0))');
  for (let i = 0; i < 40; i++) {
    p.turn(i % 2, i % 3 ? 1 : -1, 10);
    const [cut, gain] = p.values();
    assert.equal(p.code(), `a: x.lpf(slider(${cut}, 100, 5000))\nb: x.gain(slider(${gain})).pan(slider(0))`);
    assert.deepEqual(p.controls().map((c) => Number(c.value)), p.values());
    if (i === 25) p.evaluate();
  }
});

test('a turn goes on from where the mouse left the slider', () => {
  const p = playing('x.gain(slider(0))');
  p.turn(0, 10);
  p.drag(0, '0.75');
  p.turn(0, 32);
  assert.equal(p.code(), 'x.gain(slider(0.875))');
  p.drag(0, '0.25');
  assert.equal(p.code(), 'x.gain(slider(0.25))');
});

test('a slider with a variable or an expression moves the sound and the control, not the code', () => {
  const p = playing('x.lpf(slider(v, 0, 1000)).gain(slider(.25 * 2))');
  p.turn(0, 64);
  p.turn(1, 64);
  assert.equal(p.code(), 'x.lpf(slider(v, 0, 1000)).gain(slider(.25 * 2))');
  assert.deepEqual(p.values(), [950, 0.75]);
  assert.deepEqual(p.controls().map((c) => Number(c.value)), [950, 0.75]);
  p.evaluate();
  assert.deepEqual(p.values(), [700, 0.5], 'until the next evaluation');
});

test('undo takes back a whole turn with the value and the control, and redo makes it again', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e6 });
  const p = playing('x.lpf(slider(500, 0, 1000)).gain(slider(.5))');
  const turn = (k: number, clicks: number) => {
    for (let i = 0; i < clicks; i++) {
      t.mock.timers.tick(100);
      p.turn(k, 1);
    }
  };
  t.mock.timers.tick(1000);
  p.type(13, 14, '7'); // 500 -> 700 by hand, not evaluated: Strudel applies it at the next evaluation
  assert.equal(p.code(), 'x.lpf(slider(500, 0, 1000)).gain(slider(.5))'.replace('500', '700'));
  turn(0, 10);
  t.mock.timers.tick(1000);
  turn(0, 10);
  t.mock.timers.tick(1000);
  for (let i = 0; i < 10; i++) turn(i % 2, 1); // two hands
  const last = p.values();
  const all = [p.code()];
  const back = () => (p.undo(), all.push(p.code()), p.values());
  assert.deepEqual(back(), [578, 0.5]);
  assert.deepEqual(back(), [539, 0.5]);
  assert.match(p.code(), /slider\(539,/);
  back();
  assert.match(p.code(), /slider\(700,/);
  assert.deepEqual(p.controls().map((c) => Number(c.value)), p.values());
  back();
  assert.match(p.code(), /slider\(500,/, 'the number typed by hand comes after, and the code is whole');
  for (const code of all.slice(0, -1).reverse()) {
    p.redo();
    assert.equal(p.code(), code);
  }
  assert.deepEqual(p.values(), last);
});

test('a cursor inside the number stays there', () => {
  const p = playing('x.lpf(slider(500, 0, 1000))');
  for (const [at, after] of [[13, 13], [14, 14], [15, 15], [16, 16], [20, 20]] as const) {
    p.view.dispatch({ selection: { anchor: at } });
    p.turn(0, 1);
    assert.equal(p.view.state.selection.main.head, after);
  }
  p.view.dispatch({ selection: { anchor: 16 } });
  p.turn(0, 1);
  p.type(p.view.state.selection.main.head, p.view.state.selection.main.head, '5');
  assert.match(p.code(), /^x\.lpf\(slider\(\d{3}5, 0, 1000\)\)$/, 'what is typed lands where the cursor was');
});

test('a knob turned while an evaluation runs is not lost, and the sliders are put where they are', () => {
  const p = playing('x.lpf(slider(990, 0, 1100)).gain(slider(.5))');
  const code = p.begin();
  p.turn(0, 5); // before the code runs: 990 -> 1010, a digit more
  p.run(code);
  p.turn(0, 5); // after
  p.show(code);
  assert.equal(p.code(), 'x.lpf(slider(1033, 0, 1100)).gain(slider(.5))');
  assert.deepEqual(p.values(), [1033, 0.5]);
  p.turn(1, 64);
  p.drag(1, '0.9');
  p.drag(0, '7');
  assert.equal(p.code(), 'x.lpf(slider(7, 0, 1100)).gain(slider(0.9))');
  assert.deepEqual(p.values(), [7, 0.9]);
});

/** mulberry32 */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

test('knobs, typing, the mouse, undo, redo and evaluations in any order never spoil the code', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e6 });
  // every number of the code can change, and nothing else: what is typed is whole numbers and marks of its own
  const shape = (code: string) => code.replace(/-?\d+(\.\d+)?/g, '0').replaceAll('+', '');
  for (let seed = 1; seed <= 150; seed++) {
    const r = random(seed);
    const pick = (n: number) => Math.floor(r() * n);
    const p = playing('a: x.lpf(slider(800, 100, 5000)).gain(slider(5, 0, 10))\nb: x.pan(slider(-3, -9, 9))\n');
    const whole = shape(p.code());
    let begun: string | undefined, ran: string | undefined;
    const did: string[] = [];
    for (let i = 0; i < 120; i++) {
      t.mock.timers.tick(pick(4) ? pick(200) : 900);
      const k = pick(3);
      const what = pick(13);
      if (what < 5) p.turn(k, pick(2) ? 1 : -1, 5 + pick(100));
      else if (what === 5) {
        const numbers = [...p.code().matchAll(/(?<=slider\()-?\d+(\.\d+)?/g)];
        const m = numbers[k]!;
        p.type(m.index, m.index + m[0].length, String(pick(9000)));
      } else if (what === 6) {
        const line = p.code().split('\n')[pick(2)]!;
        const at = p.code().indexOf(line) + pick(2) * line.length;
        p.type(at, at, '+');
      } else if (what === 7) p.undo();
      else if (what === 8) p.redo();
      else if (what === 9 && !begun) begun = p.begin();
      else if (what === 10 && begun && !ran) ran = p.run(begun);
      else if (what === 11 && ran) {
        p.show(ran);
        begun = ran = undefined;
      }
      else if (what === 12) {
        const control = p.controls()[k];
        const shown = p.code().slice(control?.from, control?.from + control?.originalValue?.length);
        if (control && shown === control.originalValue) p.drag(k, String(pick(90) / 10)); // (else Strudel's own control spoils it)
      }
      did.push(`${what}/${k}: ${p.code()}`);
      assert.equal(shape(p.code()), whole, `seed ${seed}\n${did.slice(-6).join('\n')}`);
    }
    if (begun) p.show(p.run(begun));
    p.evaluate();
    for (const k of [0, 1, 2]) p.turn(k, 1);
    const numbers = [...p.code().matchAll(/(?<=slider\()[^,]*/g)].map((m) => Number(m[0]));
    assert.deepEqual(p.values(), numbers, `seed ${seed}`);
  }
});
