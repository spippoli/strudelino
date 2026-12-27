// SPDX-License-Identifier: AGPL-3.0-or-later
// What the self-test makes of the knobs, buttons and keys that it hears.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUTTONS, ENCODERS } from '../../library/src/front.ts';
import { Controls, CONTROLS, named } from '../src/controls.ts';

const press = (c: Controls, note: number) => (c.key(note, true), c.key(note, false));
const keys = (c: Controls) => c.with('answered').filter((id) => id.startsWith('key ')).map((id) => Number(id.slice(4)));
/** All but the keys is out of the way. */
function atTheKeys() {
  const c = new Controls();
  while (c.asked && c.asked.kind !== 'key') c.skip();
  return c;
}

test('it asks for every encoder and button of the protocol and 27 keys, once, and says where each knob and button is', () => {
  assert.deepEqual(CONTROLS.map(({ id }) => id).sort(), [...ENCODERS, ...BUTTONS, ...Array.from({ length: 27 }, (_, k) => `key ${k + 1}`)].sort());
  assert.ok(CONTROLS.every(({ kind, where }) => (kind === 'key') === !where && !where.includes('undefined')));
});

test('a knob needs both ways, a button and a key both down and up, in any order', () => {
  const c = new Controls();
  assert.equal(c.asked!.id, 'KNOB 1');
  c.turned('KNOB 1', 3);
  assert.deepEqual([c.asked!.id, c.half('KNOB 1')], ['KNOB 1', 'right']);
  c.pressed('REC', true);
  c.pressed('REC', false);
  assert.equal(c.state('REC'), 'answered');
  c.turned('KNOB 1', -1);
  assert.equal(c.asked!.id, 'KNOB 2');
  c.noAnswer();
  c.skip();
  assert.deepEqual([c.state('KNOB 2'), c.state('KNOB 3'), c.asked!.id], ['no answer', 'skipped', 'KNOB 4']);
  c.turned('KNOB 2', 1);
  c.turned('KNOB 2', -1);
  assert.equal(c.state('KNOB 2'), 'answered', 'it answered after all');
  c.skipAll();
  assert.equal(c.asked, undefined);
  c.again();
  assert.equal(c.asked!.id, 'KNOB 3');
});

test('the keys, wherever the octave was before the test, if the first one comes first', () => {
  for (const octave of [-4, -1, 0, 1, 4]) {
    const c = atTheKeys();
    for (let k = 0; k < 27; k++) press(c, 53 + 12 * octave + k);
    assert.equal(keys(c).length, 27, `octave ${octave}`);
    assert.equal(c.asked, undefined);
  }
});

test('in another order they are put right as soon as a key shows the octave', () => {
  const c = atTheKeys();
  press(c, 53 + 12 + 3); // key 4, an octave up: it could be key 16
  press(c, 53 + 12 + 26); // the last one: only that octave has it
  assert.deepEqual(keys(c), [4, 27]);
  const down = atTheKeys();
  press(down, 53 - 12 + 14);
  press(down, 53 - 12);
  assert.deepEqual(keys(down), [1, 15]);
});

test('OCT- and OCT+ move them as on the FM-1, and both together bring them back', () => {
  const c = new Controls();
  c.pressed('OCT-', true);
  c.pressed('OCT-', false);
  press(c, 53 - 12 + 5);
  c.pressed('OCT+', true);
  c.pressed('OCT-', true);
  c.pressed('OCT-', false);
  c.pressed('OCT+', false);
  press(c, 53 + 7);
  assert.deepEqual(keys(c), [6, 8]);
});

test('names for the report', () => {
  assert.equal(named([]), 'none');
  assert.equal(named(['KNOB 1', 'key 1', 'key 2', 'key 4', 'key 5', 'key 6', 'key 27'], (id) => (id === 'KNOB 1' ? 'right' : undefined)), 'KNOB 1 (right only), key 1, key 2, key 4 to 6, key 27');
});
