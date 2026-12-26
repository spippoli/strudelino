// SPDX-License-Identifier: AGPL-3.0-or-later
// A note's value, as Strudel's patterns give it, into what the Device plays: Strudel's rules for pitch and level.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sound } from '../src/notes.ts';
import { SOUNDS } from '../src/protocol.ts';

test('a sawtooth note: its pitch from a note name or number, its level from gain and velocity', () => {
  assert.deepEqual(sound({ note: 'a2', s: 'sawtooth' }), { sound: 'sawtooth', pitch: 45, gain: 0.8 });
  assert.deepEqual(sound({ note: 45.5, s: 'saw', gain: 0.5 }), { sound: 'sawtooth', pitch: 45.5, gain: 0.5 });
  assert.deepEqual(sound({ note: 'c4', s: 'sawtooth', gain: 0.5, velocity: 0.5 }), { sound: 'sawtooth', pitch: 60, gain: 0.25 });
  assert.deepEqual(sound({ note: 60, s: 'sawtooth', velocity: 0.5 }), { sound: 'sawtooth', pitch: 60, gain: 0.4 });
});

test('note names follow Strudel: sharps and flats in any number, octave 3 when none is given', () => {
  const pitch = (note: string) => (sound({ note, s: 'sawtooth' }) as { pitch: number }).pitch;
  assert.equal(pitch('c'), 48);
  assert.equal(pitch('C#4'), 61);
  assert.equal(pitch('eb3'), 51);
  assert.equal(pitch('fs2'), 42);
  assert.equal(pitch('bf1'), 34);
  assert.equal(pitch('c##-1'), 2);
});

test('without note: freq, else note 36, as Strudel synths; octave adds octaves', () => {
  const pitch = (value: Record<string, unknown>) => (sound({ s: 'sawtooth', ...value }) as { pitch: number }).pitch;
  assert.equal(pitch({ freq: 440 }), 69);
  assert.ok(Math.abs(pitch({ freq: 110 * 2 ** (1 / 24) }) - 45.5) < 1e-9);
  assert.equal(pitch({}), 36);
  assert.equal(pitch({ note: 'a2', octave: 1 }), 57);
  assert.equal(pitch({ note: 45, octave: -2 }), 21);
});

test('a pitch the Device cannot play is clamped, a level below 0 is 0', () => {
  assert.equal((sound({ s: 'sawtooth', note: 140 }) as { pitch: number }).pitch, 127.99);
  assert.equal((sound({ s: 'sawtooth', note: -3 }) as { pitch: number }).pitch, 0);
  assert.equal((sound({ s: 'sawtooth', gain: -1 }) as { gain: number }).gain, 0);
});

test("Strudel's gain curve acts on gain and velocity before they are multiplied, defaults included", () => {
  const gain = (value: Record<string, unknown>, curve: (x: number) => number) =>
    (sound({ note: 'a2', s: 'sawtooth', ...value }, curve) as { gain: number }).gain;
  assert.equal(gain({ gain: 0.5, velocity: 0.5 }, (x) => x * x), 0.0625);
  assert.ok(Math.abs(gain({}, (x) => x * x) - 0.64) < 1e-12);
  assert.equal(gain({ gain: 0.5, velocity: 0.5 }, (x) => x + 1), 2.25);
});

test("the Synth's sounds, with Strudel's short aliases, and triangle without s", () => {
  const kind = (value: Record<string, unknown>) => (sound({ note: 'a2', ...value }) as { sound: string }).sound;
  for (const name of ['sawtooth', 'supersaw', 'triangle', 'square', 'pulse', 'sine', 'white', 'pink', 'brown']) {
    assert.equal(kind({ s: name }), name);
    assert.ok(name in SOUNDS, 'the protocol has it');
  }
  assert.deepEqual(['saw', 'tri', 'sqr', 'sin'].map((s) => kind({ s })), ['sawtooth', 'triangle', 'square', 'sine']);
  assert.deepEqual(['Sawtooth', 'TRI'].map((s) => kind({ s })), ['sawtooth', 'triangle'], 'in capitals too, as in Strudel');
  assert.equal(kind({}), 'triangle');
  assert.deepEqual(sound({ s: 'white' }), { sound: 'white', pitch: 36, gain: 0.8 }, 'a noise needs no note');
});

test('the drums, whose note, freq and octave count for nothing', () => {
  for (const s of ['bd', 'sd', 'hh', 'oh', 'cp', 'rim', 'lt', 'mt', 'ht', 'cr', 'rd']) assert.deepEqual(sound({ s, gain: 0.5 }), { sound: s, pitch: 0, gain: 0.5 });
  assert.deepEqual(sound({ s: 'BD', note: 'not one', octave: 'x', fmi: 3 }), { sound: 'bd', pitch: 0, gain: 0.8 });
});

test('any other sound is left out and named as it was written', () => {
  for (const s of ['gm_piano', 'crackle', 'constructor', 'Perc']) assert.deepEqual(sound({ note: 'a2', s }), { missing: s });
});

test('a note that is not one is left out and named', () => {
  assert.deepEqual(sound({ note: 'h2', s: 'sawtooth' }), { invalid: 'h2' });
  assert.deepEqual(sound({ note: 'a2', s: 'sawtooth', gain: 'loud' }), { invalid: 'loud' });
});
