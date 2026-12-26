// SPDX-License-Identifier: AGPL-3.0-or-later
// The rows of the Device's screen, from an editor without a browser (editor.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bindings } from '../src/bindings.ts';
import { Knobs } from '../src/knobs.ts';
import type { Row } from '../src/protocol.ts';
import { EVERY_MS, Rows } from '../src/rows.ts';
import { Sliders } from '../src/sliders.ts';
import { editorPage } from './editor.ts';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** An editor with this code evaluated, and a Device that keeps the rows. `full`: it has no room for them. */
async function shown(code: string, connected = true) {
  const e = editorPage();
  const sent: (Row & { at: number })[] = [];
  const link = { full: false };
  const sliders: Sliders = new Sliders(e.page, {
    evaluated: () => (bindings.evaluated(), rows.evaluated()), edited: (ours) => (bindings.edited(ours), rows.changed()),
  }, () => performance.now());
  const bindings = new Bindings(sliders);
  const knobs = new Knobs(sliders, bindings);
  const rows = new Rows(bindings, (row) => !link.full && !!sent.push({ ...row, at: performance.now() }));
  const evaluate = () => (sliders.evaluating(e.code()), e.show(e.run()));
  e.view.dispatch({ changes: { from: 0, insert: code } });
  if (connected) rows.connected();
  assert.equal(sent.length, 0, 'nothing before the first evaluation');
  evaluate();
  await wait(0);
  /** what the Device shows: the newest of each row */
  const screen = () => [0, 1, 2, 3].map((k) => sent.findLast(({ row }) => row === k)!);
  return {
    ...e, sent, link, bindings, rows, evaluate, screen,
    texts: () => screen().map(({ empty, name, block, value, soundOnly }) => (empty ? '' : `${name} ${block} ${value}${soundOnly ? ' SOUND ONLY' : ''}`)),
    turn: (k: number, clicks: number) => (knobs.turned(k, clicks, performance.now()), rows.changed()),
  };
}

test('each row has the name, the Block and the value of its slider, as the code shows them', async () => {
  const s = await shown(`const cut = slider(500, 0, 1000)
bass: note("a1").lpf(slider(.80, 0, 1)).gain(slider(0.5).mul(2))
_$: s("~ bd*4").room(slider(1))
$: note("c3").lpf(slider(v, 0, 1000)).pan(slider(0.123456789))
Slead: s("hh").hpf(slider(20000.12345, 20, 20000))
all(x => x.lpq(slider(-1234.5678, -2000, 0)))`);
  assert.deepEqual(s.texts(), ['cut  500', 'lpf bass .80', 'gain bass 0.5', 'room bd 1']);
  assert.deepEqual(s.screen().map(({ group, groups, position }) => [group, groups, position]), [[0, 2, 8192], [0, 2, 13106], [0, 2, 8192], [0, 2, 16383]]);
  s.bindings.select(1);
  s.rows.changed();
  await wait(EVERY_MS + 20);
  assert.deepEqual(s.texts(), ['lpf triangle 700 SOUND ONLY', 'pan triangle 0.123457', 'hpf lead 20000.12', 'lpq  -1234.57']);
  assert.deepEqual(s.screen().map(({ group, position }) => [group, position]), [[1, 11468], [1, 2023], [1, 16383], [1, 6270]]);
});

test('knobs without a slider have empty rows, and a code without sliders says so', async () => {
  const s = await shown('a: x.lpf(slider(1))');
  assert.deepEqual(s.texts(), ['lpf a 1', '', '', '']);
  s.type(0, s.code().length, 'a: x');
  s.evaluate();
  await wait(EVERY_MS + 20);
  assert.deepEqual(s.screen().map(({ empty, groups, name }) => [empty, groups, name]), Array(4).fill([true, 0, '']));
});

test('only the rows that change go again, and a new connection gets them all', async () => {
  const s = await shown('a: x.lpf(slider(1)).hpf(slider(2)).gain(slider(.5))');
  assert.equal(s.sent.length, 4);
  s.evaluate();
  s.rows.changed();
  await wait(EVERY_MS + 20);
  assert.equal(s.sent.length, 4, 'nothing changed');
  s.turn(2, -5);
  s.type(0, 1, 'lead');
  await wait(EVERY_MS + 20);
  assert.deepEqual(s.sent.slice(4).map(({ row, block }) => [row, block]).sort(), [[0, 'lead'], [1, 'lead'], [2, 'lead']]);
  s.rows.connected();
  await wait(EVERY_MS + 20);
  assert.equal(s.sent.length, 11);
});

test('a turning knob sends its row at most 20 times a second, and the last is where it stopped', async () => {
  const s = await shown('a: x.gain(slider(.5))');
  const from = s.sent.length;
  for (let i = 0; i < 40; i++) {
    s.turn(0, i % 3 ? 1 : -1);
    await wait(10);
  }
  s.turn(0, 1);
  await wait(EVERY_MS + 20);
  const went = s.sent.slice(from);
  assert.ok(went.every(({ row }) => row === 0));
  assert.ok(went.length >= 6 && went.length <= 11, `${went.length} in half a second`);
  went.slice(1).forEach(({ at }, i) => assert.ok(at - went[i]!.at >= EVERY_MS - 5, `${at - went[i]!.at} ms`));
  assert.ok(s.texts()[0]!.includes(String(s.values()[0])), s.texts()[0]);
});

test('without room the rows wait, and go as they are then', async () => {
  const s = await shown('a: x.gain(slider(.5))');
  s.link.full = true;
  s.turn(0, 10);
  await wait(EVERY_MS * 2);
  s.turn(0, 10);
  assert.equal(s.sent.length, 4);
  s.link.full = false;
  await wait(EVERY_MS * 2 + 20);
  assert.equal(s.sent.length, 5);
  assert.ok(s.texts()[0]!.includes(String(s.values()[0])));
});
