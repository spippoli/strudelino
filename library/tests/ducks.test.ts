// SPDX-License-Identifier: AGPL-3.0-or-later
// What a note turns down, by Strudel's rules (SuperdoughAudioController.duck in superdough's superdoughoutput.mjs).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ducks } from '../src/ducks.ts';

const down = (value: Record<string, unknown>) => ducks(value).ducks.map((d) => [d.orbit, d.attack, d.depth]);
const said = (value: Record<string, unknown>) => ducks(value).messages.map((m) => m.message);

test("an orbit goes down by Strudel's defaults, and without duckorbit nothing does", () => {
  assert.deepEqual(down({ duckorbit: 2 }), [[2, 0.1, 1]]);
  assert.deepEqual(ducks({ s: 'bd', duckattack: 0.2, duckdepth: 0.5, duckonset: 1 }), { ducks: [], messages: [] });
});

test('each orbit has its own value, or the first one', () => {
  assert.deepEqual(down({ duckorbit: [2, 3], duckattack: 0.2 }), [[2, 0.2, 1], [3, 0.2, 1]]);
  assert.deepEqual(down({ duckorbit: [2, 3, 4], duckattack: [0.2, 0.4], duckdepth: [1, 0.5, 0.3] }), [[2, 0.2, 1], [3, 0.4, 0.5], [4, 0.2, 0.3]]);
});

test('values stay within what Strudel takes, and the text of a number is a number', () => {
  assert.deepEqual(down({ duckorbit: '2', duckattack: '0', duckdepth: 3 }), [[2, 0.002, 1]]);
  assert.deepEqual(down({ duckorbit: 0, duckdepth: -1 }), [[0, 0.1, 0]]);
});

test('orbits that no note of the Device can have are left out', () => {
  assert.deepEqual(down({ duckorbit: [128, -1, 1.5, 127] }), [[127, 0.1, 1]]);
});

test('what is not a number is named, and so is a duckonset', () => {
  assert.deepEqual(down({ duckorbit: ['bass', 2], duckattack: 'slow' }), [[2, 0.1, 1]]);
  assert.deepEqual(said({ duckorbit: ['bass', 2], duckattack: 'slow' }), [
    'duckattack takes a number, not "slow": the notes play without it.',
    'duckorbit takes a number, not "bass": the notes play without it.',
  ]);
  assert.deepEqual(said({ duckorbit: 2, duckonset: 0 }), []);
  assert.deepEqual(said({ duckorbit: 2, duckonset: [0, 0.1] }), ['The Device does not play duckonset: the notes that go down do so at once.']);
});
