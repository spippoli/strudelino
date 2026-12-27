// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device's encoders and buttons on the page, from the shared examples of protocol/examples.json.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { connect } from '../src/device.ts';
import { ENCODERS, Front } from '../src/front.ts';
import { FakeDevice, write } from './fake-device.ts';

const { examples } = JSON.parse(readFileSync(new URL('../../protocol/examples.json', import.meta.url), 'utf8')) as {
  examples: { name: string; bytes: string; meaning: { type?: string; encoder: string; count: number; button: string; pressed: boolean } }[];
};
const bytes = (hex: string) => Uint8Array.from(hex.split(' '), (x) => parseInt(x, 16));
const of = (type: string) => examples.filter((e) => e.meaning.type === type);
const NOWHERE = [0, 0, 0, 0, 0, 0, 0];

function hands() {
  const done: string[] = [];
  return {
    done,
    turned: (encoder: string, clicks: number) => done.push(`${encoder} ${clicks}`),
    pressed: (button: string, down: boolean) => done.push(`${button} ${down ? 'down' : 'up'}`),
  };
}

for (const e of of('encoder')) {
  test(`the Library reads: ${e.name}`, () => {
    const h = hands();
    const front = new Front(h);
    front.begins(NOWHERE);
    front.message(bytes(e.bytes), 0);
    const clicks = e.meaning.count >= 64 ? e.meaning.count - 128 : e.meaning.count;
    assert.deepEqual(h.done, clicks ? [`${e.meaning.encoder} ${clicks}`] : []);
  });
}

for (const e of [...of('button'), ...of('key')]) {
  test(`the Library reads: ${e.name}`, () => {
    const h = hands();
    const front = new Front(h);
    front.message(bytes(e.bytes), 0);
    assert.deepEqual(h.done, e.meaning.type === 'key' ? [] : [`${e.meaning.button} ${e.meaning.pressed ? 'down' : 'up'}`]);
  });
}

test('the examples hold every encoder and button', () => {
  assert.equal(of('encoder').length, 7);
  assert.equal(new Set(of('button').map((e) => e.meaning.button)).size, 14);
});

test('a count that goes round at 128 is a few clicks, either way', () => {
  const h = hands();
  const front = new Front(h);
  front.begins([126, 1, 0, 0, 0, 0, 0]);
  front.message([0xbf, 20, 2], 0);
  front.message([0xbf, 21, 126], 0);
  front.message([0xbf, 20, 125], 0);
  assert.deepEqual(h.done, ['KNOB 1 4', 'KNOB 2 -3', 'KNOB 1 -5']);
});

test('a question gives back the clicks of a lost message, once', () => {
  const h = hands();
  const front = new Front(h);
  front.begins([5, 0, 0, 0, 0, 0, 0]);
  front.repeated([8, 0, 0, 0, 127, 0, 0], 1000);
  front.repeated([8, 0, 0, 0, 127, 0, 0], 2000);
  assert.deepEqual(h.done, ['KNOB 1 3', 'SELECT -1']);
});

test('a question that left before the last click does not take it back', () => {
  const h = hands();
  const front = new Front(h);
  front.begins(NOWHERE);
  front.message([0xbf, 20, 6], 1000);
  front.repeated([5, 0, 0, 0, 0, 0, 0], 1003);
  front.message([0xbf, 20, 7], 1010);
  front.repeated([7, 0, 0, 0, 0, 0, 0], 2003);
  assert.deepEqual(h.done, ['KNOB 1 6', 'KNOB 1 1']);
});

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the welcome says where the encoders are: the first click is one click', async () => {
  const fake = new FakeDevice({ encoders: [100, 3, 0, 0, 0, 0, 127] });
  const h = hands();
  connect({ midi: async () => fake.access(), log: () => {}, version: '1', session: 4660, now: () => 10, hands: h });
  await settle();
  fake.deliver(Uint8Array.of(0xbf, 20, 101));
  fake.deliver(Uint8Array.of(0xbf, 26, 0));
  assert.deepEqual(h.done, ['KNOB 1 1', 'PRESETS 1']);
});

test('a page that is not in control does nothing, and takes the counts of the next welcome', async () => {
  const fake = new FakeDevice({ encoders: [...NOWHERE] });
  const h = hands();
  const device = connect({ midi: async () => fake.access(), log: () => {}, version: '1', session: 4660, now: () => 10, hands: h });
  await settle();
  fake.ask(1111); // another page's
  fake.deliver(Uint8Array.of(0xbf, 20, 1));
  fake.deliver(Uint8Array.of(0xbf, 102, 127));
  assert.equal(device.state, 'replaced');
  assert.deepEqual(h.done, []);
});

test('after the Device let the page go, what was turned meanwhile is not a jump', async () => {
  const fake = new FakeDevice({ encoders: [...NOWHERE] });
  const h = hands();
  connect({ midi: async () => fake.access(), log: () => {}, version: '1', session: 4660, now: () => 10, hands: h });
  await settle();
  fake.encoders[0] = 40;
  fake.ask(0); // (it gave up on this page, which says hello again)
  await settle();
  fake.deliver(Uint8Array.of(0xbf, 20, 41));
  assert.deepEqual(h.done, ['KNOB 1 1']);
});

test('another protocol version: nothing is done', async () => {
  const fake = new FakeDevice({ minor: 2 });
  const h = hands();
  connect({ midi: async () => fake.access(), log: () => {}, version: '1', session: 4660, now: () => 10, hands: h });
  await settle();
  fake.deliver(Uint8Array.of(0xbf, 102, 127));
  fake.deliver(write.question({ session: 4660, question: 3, time: 0, roundtrip: null, encoders: ENCODERS.map(() => 9) }));
  assert.deepEqual(h.done, []);
});

test('a page that slept takes what the hands did until the Device let it go, and nothing of what came after', async () => {
  const fake = new FakeDevice({ encoders: [...NOWHERE] });
  const h = hands();
  connect({ midi: async () => fake.access(), log: () => {}, version: '1', session: 4660, now: () => 9000, hands: h });
  await settle();
  fake.answers = false; // (its welcome comes after all that waited)
  fake.deliver(Uint8Array.of(0xbf, 20, 2));
  fake.encoders[0] = 2;
  fake.ask(0);
  fake.deliver(Uint8Array.of(0xbf, 20, 30));
  fake.deliver(Uint8Array.of(0xbf, 102, 127));
  fake.deliver(Uint8Array.of(0xbf, 102, 0));
  assert.deepEqual(h.done, ['KNOB 1 2']);
});

test('a key is told, with its note, to who asks for it', () => {
  const keys: string[] = [];
  const front = new Front({ key: (note, down) => keys.push(`${note} ${down ? 'down' : 'up'}`) });
  for (const e of of('key')) front.message(bytes(e.bytes), 0);
  front.message([0x9f, 53, 100], 0);
  front.message([0x8f, 53, 0], 0);
  front.message([0x90, 60, 100], 0); // (another channel)
  assert.equal(keys.length, of('key').length + 2);
  assert.deepEqual(keys.slice(-2), ['53 down', '53 up']);
});
