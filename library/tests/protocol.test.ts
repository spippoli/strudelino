// SPDX-License-Identifier: AGPL-3.0-or-later
// The Library's frames, and the fake Device's, against the shared examples of protocol/examples.json.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as protocol from '../src/protocol.ts';
import { write } from './fake-device.ts';

interface Example {
  name: string;
  direction: 'to device' | 'to page';
  bytes: string;
  meaning: Record<string, any>;
}

const { examples } = JSON.parse(readFileSync(new URL('../../protocol/examples.json', import.meta.url), 'utf8')) as {
  examples: Example[];
};
const bytes = (hex: string) => Uint8Array.from(hex.split(' '), (x) => parseInt(x, 16));
const kind = (e: Example) => e.meaning.type ?? ('damaged' in e.meaning ? 'damaged' : undefined);
const of = (direction: Example['direction'], ...kinds: string[]) =>
  examples.filter((e) => e.direction === direction && kinds.includes(kind(e)));

/** The bundles of the examples that hold only notes the Library writes: no unknown control. */
const noteBundles = () =>
  of('to device', 'bundle').filter((e) => e.meaning.records.every((r: any) => r.record === 'note' && !r.skipped));

test('the examples hold every frame the Library uses', () => {
  for (const type of ['hello', 'goodbye', 'answer', 'bundle', 'slider', 'page', 'keys']) assert.ok(of('to device', type).length, type);
  assert.ok(noteBundles().length >= 5, 'bundles of notes');
  for (const type of ['welcome', 'question', 'status', 'damaged']) assert.ok(of('to page', type).length, type);
});

for (const e of of('to device', 'hello', 'goodbye', 'answer')) {
  test(`the Library writes: ${e.name}`, () => {
    const { type, session, question, held } = e.meaning;
    const frame =
      type === 'hello' ? protocol.hello(session) : type === 'goodbye' ? protocol.goodbye(session) : protocol.answer(session, question, held);
    if (type === 'hello') assert.deepEqual([e.meaning.major, e.meaning.minor], [protocol.MAJOR, protocol.MINOR]);
    assert.deepEqual(frame, bytes(e.bytes));
  });
}

for (const e of noteBundles()) {
  test(`the Library writes: ${e.name}`, () => {
    const { session, seq, records } = e.meaning;
    const frame = protocol.bundle(session, seq, records.map((r: protocol.Note) => protocol.note(r)));
    assert.deepEqual(frame, bytes(e.bytes));
    assert.ok(frame.length <= protocol.MAX_FRAME);
    assert.equal(frame.length, protocol.BUNDLE_EDGES + records.reduce((n: number, r: protocol.Note) => n + protocol.note(r).length, 0));
  });
}

test('the Library writes the knob records of the examples', () => {
  const knobs = of('to device', 'bundle').filter((e) => e.meaning.records.every((r: any) => r.record === 'knob' && !r.skipped));
  assert.ok(knobs.length >= 2);
  for (const e of knobs) {
    const { session, seq, records } = e.meaning;
    assert.deepEqual(protocol.bundle(session, seq, records.map((r: protocol.Knob) => protocol.knob(r))), bytes(e.bytes), e.name);
  }
});

for (const e of of('to device', 'slider')) {
  test(`the Library writes: ${e.name}`, () => {
    const { type, session, ...row } = e.meaning;
    assert.deepEqual(protocol.row(session, row as protocol.Row), bytes(e.bytes));
  });
}

for (const e of of('to device', 'page')) {
  test(`the Library writes: ${e.name}`, () => {
    const { type, session, ...state } = e.meaning;
    assert.deepEqual(protocol.pageState(session, state as protocol.PageState), bytes(e.bytes));
  });
}

for (const e of of('to device', 'keys')) {
  test(`the Library writes: ${e.name}`, () => {
    const { session, total, slot, ...own } = e.meaning;
    const frames = protocol.keysSounds(session, total ? [own as protocol.KeysSound] : []);
    assert.deepEqual(frames, [bytes(e.bytes)]);
    assert.equal(slot ?? 0, 0);
  });
}

test('each sound for the keys has a frame, which says how many there are', () => {
  const own = { part: 1, sound: 'sine' as const, controls: {} };
  const frames = protocol.keysSounds(1, [{ ...own, name: 'one' }, { ...own, name: 'a very long name' }]);
  assert.deepEqual(frames.map((f) => [f[6], f[7]]), [[2, 0], [2, 1]]);
  assert.equal(String.fromCharCode(...frames[1]!.slice(9, -3)), 'a very long \0');
});

test("a row's texts are cut to their places, and odd characters become ?", () => {
  const row = { row: 0, empty: false, soundOnly: false, group: 0, groups: 1, position: 16383, name: 'è\u{1F941}delayfeedback', block: '', value: '123456789' };
  const text = String.fromCharCode(...protocol.row(1, row).slice(12, -2));
  assert.equal(text, '??delayfeedb\0\0' + '12345678\0');
});

test('the Library writes: the delay time without a note, after a change of tempo', () => {
  const e = examples.find((x) => kind(x) === 'bundle' && x.meaning.records[0].record === 'settings');
  assert.ok(e, 'the examples hold a settings record');
  const { session, seq, records } = e.meaning;
  assert.deepEqual(protocol.bundle(session, seq, records.map((r: any) => protocol.settings(r.time, r.controls))), bytes(e.bytes));
});

test('the Library writes: a kick ducks orbits 2 and 3', () => {
  const e = examples.find((x) => x.name === 'a kick ducks orbits 2 and 3');
  assert.ok(e, 'the example exists');
  const { session, seq, records: [kick, ...down] } = e.meaning;
  const records = [protocol.note(kick), ...down.map((r: any) => protocol.duck(r.time, r.orbit, r.attack, r.depth))];
  assert.deepEqual(protocol.bundle(session, seq, records), bytes(e.bytes));
});

test('the Library writes: the release on stop', () => {
  const e = examples.find((x) => kind(x) === 'bundle' && x.meaning.records.length === 1 && x.meaning.records[0].record === 'release');
  assert.ok(e, 'the examples hold a bundle with only a release');
  assert.deepEqual(protocol.bundle(e.meaning.session, e.meaning.seq, [protocol.release()]), bytes(e.bytes));
});

for (const e of of('to page', 'welcome', 'question', 'status', 'damaged')) {
  test(`the Library reads: ${e.name}`, () => {
    const data = bytes(e.bytes);
    assert.ok(protocol.ours(data));
    assert.deepEqual(protocol.read(data), e.meaning);
  });
}

for (const e of of('to page', 'welcome', 'question', 'status')) {
  test(`the fake Device writes: ${e.name}`, () => {
    assert.deepEqual(write[e.meaning.type as keyof typeof write](e.meaning as any), bytes(e.bytes));
  });
}

test('a frame cut short is damaged, and a type of a newer Device is skipped', () => {
  const welcome = bytes(of('to page', 'welcome')[0]!.bytes);
  const short = [...welcome.subarray(0, 10)];
  const sum = short.slice(3).reduce((s, b) => s + b, 0);
  assert.deepEqual(protocol.read(Uint8Array.from([...short, (128 - (sum % 128)) % 128, 0xf7])), { damaged: 'short' });
  assert.equal(protocol.read(Uint8Array.from([0xf0, 0x7d, 0x55, 0x50, 0x30, 0xf7])), undefined);
});

test('before 1.0 every minor version is its own protocol, from 1.0 the minor ones add only', () => {
  assert.ok(protocol.compatible({ major: 0, minor: 1 }, { major: 0, minor: 1 }));
  assert.ok(!protocol.compatible({ major: 0, minor: 2 }, { major: 0, minor: 1 }));
  assert.ok(protocol.compatible({ major: 1, minor: 3 }, { major: 1, minor: 0 }));
  assert.ok(!protocol.compatible({ major: 2, minor: 0 }, { major: 1, minor: 0 }));
  assert.ok(protocol.older({ major: 0, minor: 1 }, { major: 0, minor: 2 }));
  assert.ok(protocol.older({ major: 0, minor: 9 }, { major: 1, minor: 0 }));
  assert.ok(!protocol.older({ major: 1, minor: 0 }, { major: 0, minor: 9 }));
});
