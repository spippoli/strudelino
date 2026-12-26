// SPDX-License-Identifier: AGPL-3.0-or-later
// What the Device's panel reads in the code.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { muted, read, toggled } from '../src/code.ts';

const blocks = (code: string) => read(code).blocks.map(({ label, at }) => (assert.ok(code.startsWith(label, at)), label));
const sliders = (code: string) => [...read(code).sliders].map(([at, { block, call, alone, variable }]) =>
  [code.slice(at).match(/^[^,)\s]*/)![0], block?.label, call, alone, variable]);

test('Blocks are found by their labels, and nothing else is one', () => {
  assert.deepEqual(blocks(`await import('https://x.y/z')
setcpm(120/4)
bass: note("a1:b2").s("saw")
  .lpf(500)
$: s("bd") // not: this
_hh: s("hh*8"); lead : note("c3")
$_: stack(
  s("a"), { x: 1, y: 2 }.x,
  x ? y : z)
/* no: s("x") */
const t = x ? y : z
S$:
  s("bd")
// off: s("bd")
all(x => x)`), ['bass', '$', '_hh', 'lead', '$_', 'S$']);
  assert.deepEqual(blocks(''), []);
  assert.deepEqual(blocks('note("a'), []);
  assert.deepEqual(blocks("a: s('b)\n$: s('c')"), ['a', '$'], 'half typed: as far as it goes');
});

test('each slider is read with its Block, the call it is in and the variable it gives its value to', () => {
  assert.deepEqual(sliders(`const cut = slider(1, 100)
let a = 2, b = slider(3)
bass: note("a1 slider(0)").lpf(slider( 4 , 100, 5000)).hpf( slider(5) )
  .gain(slider(6).mul(2)).pan(sine.range(slider(7), 1)).delay(2, slider(8))
  // .lpq(slider(9))
$: stack(s("bd").gain(slider(10)), note("c").foo.slider(11), slider(12))
all(x => x.room(slider(13)))
lpf(slider(14)).p("x")
x: note(slider(15) + 1).lpf(slider(slider(16)))`), [
    ['1', undefined, undefined, false, 'cut'],
    ['3', undefined, undefined, false, 'b'],
    ['4', 'bass', 'lpf', true, undefined],
    ['5', 'bass', 'hpf', true, undefined],
    ['6', 'bass', 'gain', false, undefined],
    ['7', 'bass', 'range', false, undefined],
    ['8', 'bass', 'delay', false, undefined],
    ['10', '$', 'gain', true, undefined],
    ['12', '$', 'stack', false, undefined],
    ['13', undefined, 'room', true, undefined],
    ['14', undefined, 'lpf', true, undefined],
    ['15', 'x', 'note', false, undefined],
    ['slider(16', 'x', 'lpf', true, undefined],
    ['16', 'x', 'slider', true, undefined],
  ]);
});

test('the first sound that a Block names is known, and without one it is the triangle', () => {
  assert.deepEqual(read(`$: s("<[~ bd*4] sd>").s("hh")
$: note("c3 e3").lpf(slider(500)).sound( 'sawtooth' )
$: note("c3")
$: note("c3").s(which).bank("x").s("sd")
$: stack(s("- cp"), s("hh"))`).blocks.map(({ sound }) => sound), ['bd', 'sawtooth', 'triangle', 'sd', 'cp']);
});

test('sliders are counted on their line', () => {
  const code = 'a: x(slider(1)).y(slider(2))\nb: x(slider(3))';
  assert.deepEqual([...read(code).sliders.values()].map(({ line, nth }) => [line, nth]), [
    ['a: x(slider(1)).y(slider(2))', 0], ['a: x(slider(1)).y(slider(2))', 1], ['b: x(slider(3))', 0],
  ]);
});

test('a bracket not yet closed hides no Block after it', () => {
  assert.deepEqual(blocks("a: s('bd').lpf(\n  slider(5)\nb: s('x', { c: 1 })\n_$: stack(\n"), ['a', 'b', '_$']);
  assert.deepEqual(blocks('a: s({\nb: 1 })'), ['a'], 'a closed one does');
  assert.deepEqual(sliders('a: x(\nb: y(slider(5))'), [['5', 'b', 'y', true, undefined]]);
});

test('a label is muted by a _ at either end, and comes back without any', () => {
  const labels = ['bass', '$', '_bass', 'bass_', '__hh_', '_$', '_', 'S$', '_Synth', 'a_b'];
  assert.deepEqual(labels.map((label) => [muted({ label }), toggled({ label })]), [
    [false, '_bass'], [false, '_$'], [true, 'bass'], [true, 'bass'], [true, 'hh'], [true, '$'], [true, '$'], [false, '_S$'], [true, 'Synth'], [false, '_a_b'],
  ]);
});

test('a Block with .keys() is told from the others', () => {
  const code = `a: note("c").s("saw").keys()
b: note("c").s("keys").lpf(keys(1)) // .keys()
_c: s("supersaw")
  .keys( ).lpf(500)
d: stack(x.keys(), y)
keys: s("a")
e: x.keys`;
  assert.deepEqual(read(code).blocks.map(({ keys }) => !!keys), [true, false, true, false, false, false]);
});
