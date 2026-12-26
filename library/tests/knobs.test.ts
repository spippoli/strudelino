// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device's knobs on the sliders of the code, in an editor without a browser (editor.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Transaction } from '@codemirror/state';
import { Bindings } from '../src/bindings.ts';
import { FEEL, Knobs, place, valueAt } from '../src/knobs.ts';
import { Sliders } from '../src/sliders.ts';
import { editorPage } from './editor.ts';

/** An editor with this code evaluated, and knobs on it. The time is the test's. */
function playing(code: string) {
  const e = editorPage();
  let now = 1000;
  const sliders: Sliders = new Sliders(e.page, {
    evaluated: (at) => (bindings.evaluated(), knobs.evaluated(at)), edited: (ours) => bindings.edited(ours), undone: () => knobs.undone(),
  }, () => now);
  const bindings = new Bindings(sliders);
  const knobs = new Knobs(sliders, bindings);
  e.view.dispatch({ changes: { from: 0, insert: code }, annotations: Transaction.addToHistory.of(false) });
  const evaluate = () => {
    now += 1000;
    sliders.evaluating(e.code());
    e.show(e.run());
  };
  evaluate();
  return {
    ...e, sliders, bindings, knobs, evaluate,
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
    for (let i = 0; i < FEEL.sweep; i++) {
      p.turn(0, 1);
      seen.add(p.values()[0] as number);
      assert.equal(p.code(), `x.lpf(slider(${p.values()[0]}, ${min}, ${max}))`);
    }
    assert.equal(p.values()[0], max, `${min} to ${max}`);
    assert.equal(seen.size, FEEL.sweep + 1, `${min} to ${max}: every click changes the number`);
    p.turn(0, 1);
    assert.equal(p.values()[0], max, 'and it stops there');
    p.turn(0, -FEEL.sweep);
    assert.equal(p.values()[0], min);
  }
});

test('turned fast, a knob goes up to 4 times further', () => {
  const p = playing('x.gain(slider(0))');
  p.turn(0, 10, 200);
  assert.equal(p.values()[0], Number((10 / FEEL.sweep).toFixed(3)), '5 clicks a second: no faster');
  p.turn(0, -10);
  p.turn(0, 60, 1000 / 140);
  const fast = p.values()[0] as number;
  assert.ok(fast > (3.7 * 60) / FEEL.sweep && fast <= (4 * 60) / FEEL.sweep, `60 clicks at 140 a second: ${fast}`);
});

test('a range above 0 whose end is at least 10 times its start is turned by ratios', () => {
  const p = playing('x.lpf(slider(100, 100, 6400)).hpf(slider(100, 100, 900))');
  p.turn(0, FEEL.sweep / 2);
  p.turn(1, FEEL.sweep / 2);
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

/** The start of the line that each knob's slider is on, for every knob: '-' without one. */
function held({ bindings, code }: ReturnType<typeof playing>) {
  const held: string[] = [];
  const group = bindings.group;
  bindings.select(-Infinity);
  for (let g = 0; g < bindings.groups; g++) {
    for (let k = 0; k < 4; k++) {
      const at = bindings.of(k)?.slider?.at;
      held.push(at === undefined ? '-' : code().slice(code().lastIndexOf('\n', at) + 1).match(/^[ _/]*(\w+)/)![1]!);
    }
    bindings.select(1);
  }
  bindings.select(-Infinity);
  bindings.select(group);
  return held.join(' ').replace(/( -)+$/, '');
}
const lines = (...names: string[]) => names.map((name) => `${name}: x.lpf(slider(500, 0, 1000))\n`).join('');

test('a knob keeps its slider through edits and evaluations, and a new slider takes the first free knob', () => {
  const p = playing(lines('a', 'b', 'c'));
  const numbers = () => p.bindings.all().map(({ number }) => number);
  const before = numbers();
  assert.deepEqual(before, [0, 1, 2]);
  const steps: [string, () => void, string, string][] = [
    ['a line above', () => p.type(0, 0, lines('d')), 'a b c', 'a b c d'],
    ['a line below', () => p.type(p.code().length, p.code().length, lines('e')), 'a b c d', 'a b c d e'],
    ['inside the line', () => p.type(p.code().indexOf('b: x') + 4, p.code().indexOf('b: x') + 4, '.gain(slider(.5)).pan(1)'), 'a b c d e', 'a b c d e b'],
    ['a muted Block', () => p.type(p.code().indexOf('b: x'), p.code().indexOf('b: x'), '_'), 'a b c d e b', 'a b c d e b'],
  ];
  for (const [what, edit, edited, evaluated] of steps) {
    edit();
    assert.equal(held(p).replaceAll('_', ''), edited, what);
    p.evaluate();
    assert.equal(held(p).replaceAll('_', ''), evaluated, `${what}, evaluated`);
    assert.deepEqual(numbers().slice(0, 3), before);
  }
  // knob 2 is still on the lpf of b, not on the gain that comes before it
  p.turn(1, 1);
  assert.match(p.code(), /_b: x\.gain\(slider\(\.5\)\)\.pan\(1\)\.lpf\(slider\(504, 0, 1000\)\)/);
});

test('a line cut and pasted elsewhere, deleted, commented out or restored comes back to its knob', () => {
  for (const [what, away, back] of [
    ['cut and paste', (p) => p.type(p.code().indexOf('b:'), p.code().indexOf('c:'), ''), (p) => p.type(p.code().length, p.code().length, lines('b'))],
    ['delete and undo', (p) => p.type(p.code().indexOf('b:'), p.code().indexOf('c:'), ''), (p) => p.undo()],
    ['comment out', (p) => p.type(p.code().indexOf('b:'), p.code().indexOf('b:'), '// '), (p) => p.type(p.code().indexOf('// b'), p.code().indexOf('b:'), '')],
  ] as [string, (p: ReturnType<typeof playing>) => void, (p: ReturnType<typeof playing>) => void][]) {
    for (const between of [false, true]) {
      const p = playing(lines('a', 'b', 'c'));
      const { number } = p.bindings.of(1)!;
      p.wait(1000);
      away(p);
      if (what !== 'comment out') assert.equal(held(p), 'a - c', what);
      const code = p.code();
      if (what !== 'comment out') p.turn(1, 5);
      assert.equal(p.code(), code, 'the knob without a slider does nothing');
      if (between) {
        p.evaluate();
        assert.equal(held(p), 'a - c', `${what}, evaluated`);
      }
      back(p);
      p.evaluate();
      assert.equal(held(p), 'a b c', `${what} and back${between ? ', evaluated between' : ''}`);
      assert.equal(p.bindings.of(1)!.number, number);
    }
  }
});

test('a new slider takes the knob of one that has gone, with a number that no slider had lately', () => {
  const p = playing(lines('a', 'b', 'c'));
  p.type(p.code().indexOf('b:'), p.code().indexOf('c:'), '');
  p.type(0, 0, lines('d'));
  p.evaluate();
  assert.equal(held(p), 'a d c');
  assert.equal(p.bindings.of(1)!.number, 3);
  p.type(0, 0, lines('b'));
  p.evaluate();
  assert.equal(held(p), 'a d c b', 'the knob it had is taken');
  for (let i = 0; i < 300; i++) {
    p.type(0, p.code().length, lines(`x${i}`));
    p.evaluate();
    const [binding, ...others] = p.bindings.all();
    assert.equal(others.length, 0);
    assert.equal(binding!.number, (5 + i) % 127);
  }
});

test('two lines that change places keep their knobs', () => {
  const p = playing(lines('a', 'b', 'c'));
  // as Alt+Down does: the line below is deleted, and put above
  const b = p.code().indexOf('b:'), c = p.code().indexOf('c:');
  p.view.dispatch({ changes: [{ from: b, insert: p.code().slice(c) }, { from: c, to: p.code().length }] });
  p.evaluate();
  assert.match(p.code(), /^a[^]*c:[^]*b:/);
  assert.equal(held(p), 'a b c');
});

test('SELECT reaches the sliders beyond the fourth and stops at the ends, and an evaluation keeps the group if it can', () => {
  const p = playing(lines(...'abcdefghi'));
  const { bindings } = p;
  assert.deepEqual([bindings.group, bindings.groups], [0, 3]);
  bindings.select(-1);
  assert.equal(bindings.group, 0);
  bindings.select(1);
  p.turn(1, 1);
  assert.match(p.code(), /f: x\.lpf\(slider\(504,/);
  bindings.select(5);
  assert.equal(bindings.group, 2);
  p.turn(3, 1);
  p.evaluate();
  assert.equal(bindings.group, 2);
  p.type(p.code().indexOf('i:'), p.code().length, '');
  p.evaluate();
  assert.deepEqual([bindings.group, bindings.groups], [1, 2]);
  bindings.select(-Infinity);
  assert.equal(bindings.group, 0);
  const none = playing('x.lpf(500)');
  none.bindings.select(1);
  assert.deepEqual([none.bindings.group, none.bindings.groups, none.bindings.of(0)], [0, 1, undefined]);
});

test('edits at random never leave two knobs on one slider, nor a slider without a knob', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const r = random(seed);
    const pick = (n: number) => Math.floor(r() * n);
    let names = 0;
    const p = playing(lines(...Array.from({ length: 6 }, () => `n${names++}`)));
    let cut = '';
    const did: string[] = [];
    const last = new Map<string, number>(); // the number that each line's slider had, while it was there
    for (let i = 0; i < 40; i++) {
      const starts = [...p.code().matchAll(/^.*\n/gm)].map((m) => [m.index, m.index + m[0].length] as const);
      const [from, to] = starts[pick(starts.length)] ?? [0, 0];
      const what = pick(7);
      if (what === 0) p.type(from, from, lines(`n${names++}`));
      else if (what === 1) (cut = p.code().slice(from, to)), p.type(from, to, '');
      else if (what === 2) p.type(from, from, cut), (cut = '');
      else if (what === 3) p.undo();
      else if (what === 4) p.redo();
      else if (what === 5) p.turn(pick(4), pick(9) - 4);
      else p.evaluate();
      did.push(`${what}: ${held(p)} | ${p.code().replaceAll('\n', ' ').replace(/: x.lpf\(slider\(\d+, 0, 1000\)\)/g, '')}`);
      const all = p.bindings.all();
      assert.equal(new Set(all.map(({ slider }) => slider!.at)).size, all.length, `seed ${seed}`);
      assert.equal(new Set(all.map(({ number }) => number)).size, all.length, `seed ${seed}`);
      if (what !== 6) continue;
      assert.equal(all.length, p.values().length, `seed ${seed}: each slider has a knob`);
      const now = new Map(all.map(({ slider, number }) => [p.code().slice(p.code().lastIndexOf('\n', slider!.at) + 1).match(/^\w+/)![0], number]));
      if (now.size === all.length) {
        for (const [name, number] of now) if (last.has(name)) assert.equal(number, last.get(name), `seed ${seed}: ${name} keeps its Binding\n${did.slice(-12).join('\n')}`);
        last.clear();
        for (const [name, number] of now) last.set(name, number);
      } else last.clear(); // (undo and paste can make the same line twice)
    }
  }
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
