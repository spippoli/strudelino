// SPDX-License-Identifier: AGPL-3.0-or-later
// The session with the Device, on the fake Device of fake-device.ts: the cases that the firmware in the simulator
// cannot easily give. Each case that leaves the notes silent has its own message.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { connect, FIXED_LATENCY_MS, type Options } from '../src/device.ts';
import { COUNTERS, KINDS, settings } from '../src/protocol.ts';
import { FakeDevice, write } from './fake-device.ts';

const SESSION = 4660;
/** lets the Library's awaits (MIDI access, opening the port) run */
const settle = () => new Promise((resolve) => setImmediate(resolve));

async function start(t: TestContext, midi: Options['midi'], more: Partial<Options> = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const log: string[] = [];
  const device = connect({ midi, log: (m) => log.push(m), version: '1.2.3', session: SESSION, now: () => 10, ...more });
  await settle();
  return { device, log };
}

test('a Device that answers is connected, and the log gives the firmware and Library versions', async (t) => {
  const fake = new FakeDevice({ firmware: [1, 4, 2] });
  const { device, log } = await start(t, async () => fake.access());
  assert.equal(device.state, 'connected');
  assert.equal(device.notice(), undefined);
  assert.equal(log.length, 1, log.join('\n'));
  assert.match(log[0]!, /^\[lino\] Connected to the Device: .*firmware 1\.4\.2.*protocol 0\.1.*Library 1\.2\.3/);
  assert.equal(fake.frames(0x01).length, 1, 'one hello');
  assert.equal(fake.frames(0x03).length, 1, 'the welcome is answered');
});

test('a development firmware says so', async (t) => {
  const fake = new FakeDevice({ firmware: [0, 0, 0] });
  const { log } = await start(t, async () => fake.access());
  assert.match(log[0]!, /firmware a development build/);
});

test('each question is answered at once, with the time the page held it', async (t) => {
  const fake = new FakeDevice();
  await start(t, async () => fake.access(), { now: () => 1000 });
  fake.ask(SESSION, 997.5);
  const last = fake.frames(0x03).at(-1)!;
  assert.deepEqual([...last.subarray(4, 9)], [0x24, 0x34, fake.question, 0, 10], 'session, question, held 2.5 ms');
});

test("another page's hello takes the Device: this page is told, and stops answering", async (t) => {
  const fake = new FakeDevice();
  const { device, log } = await start(t, async () => fake.access());
  const answers = fake.frames(0x03).length;
  fake.ask(1111);
  fake.ask(1111);
  assert.equal(device.state, 'replaced');
  assert.equal(fake.frames(0x03).length, answers);
  assert.equal(log.length, 2);
  assert.match(log[1]!, /Another page has the Device/);
  assert.equal(device.notice(), log[1]!.replace('[lino] ', ''));
});

test("the welcome to another page's hello of another protocol is answered, and this page stays connected", async (t) => {
  const fake = new FakeDevice();
  const { device, log } = await start(t, async () => fake.access());
  const answers = fake.frames(0x03).length;
  // what the Device sends when the other page's hello has another protocol: its own version, this page's session
  fake.deliver(write.welcome({ major: 0, minor: 1, session: SESSION, firmware: [0, 1, 0], question: 8, time: 5000, encoders: [0, 0, 0, 0, 0, 0, 0] }));
  assert.equal(device.state, 'connected');
  assert.equal(log.length, 1, log.join('\n'));
  assert.equal(fake.frames(0x03).length, answers + 1);
});

test('a MIDI failure other than a refusal has its own message', async (t) => {
  const { device } = await start(t, async () => {
    throw new DOMException('The MIDI service is not available', 'AbortError');
  });
  assert.equal(device.state, 'failed');
  assert.match(device.notice()!, /^No Device is connected: MIDI could not be opened/);
});

test('a port that cannot be opened gives the same message as other MIDI failures', async (t) => {
  const access = new FakeDevice().access();
  const input = access.inputs.get('b')!;
  (input as { open: () => Promise<MIDIPort> }).open = async () => {
    throw new DOMException('The port is busy', 'InvalidAccessError');
  };
  const { device, log } = await start(t, async () => access);
  assert.equal(device.state, 'failed');
  assert.deepEqual(log, []);
  assert.match(device.notice()!, /^No Device is connected: MIDI could not be opened/);
});

for (const [what, fake, side] of [
  ['too old', new FakeDevice({ minor: 0, firmware: [0, 0, 9] }), /update the firmware/],
  ['too new', new FakeDevice({ minor: 2, firmware: [0, 3, 0] }), /update Strudelino/],
  ['of another major', new FakeDevice({ major: 1, minor: 0 }), /update Strudelino/],
] as [string, FakeDevice, RegExp][]) {
  test(`a firmware ${what} sends nothing more, and the message says which side to update`, async (t) => {
    const { device, log } = await start(t, async () => fake.access());
    fake.ask(0);
    assert.equal(device.state, 'mismatch');
    assert.equal(log.length, 1, log.join('\n'));
    assert.match(log[0]!, side);
    assert.equal(device.notice(), log[0]!.replace('[lino] ', ''));
    assert.deepEqual(fake.sent.map((d) => d[3]), [0x01], 'the hello only: no answer, no notes');
  });
}

test('a Device that does not answer gets the hello four times, then a message', async (t) => {
  const fake = new FakeDevice({ answers: false });
  const { device } = await start(t, async () => fake.access());
  for (let i = 0; i < 4; i++) {
    assert.equal(device.state, 'looking');
    assert.equal(device.notice(), undefined, 'nothing to say while it looks');
    t.mock.timers.tick(500);
  }
  assert.equal(fake.frames(0x01).length, 4);
  assert.equal(device.state, 'silent');
  assert.match(device.notice()!, /^No Device is connected: an FM-1 was found but did not answer/);
});

test('MIDI permission refused has its own message', async (t) => {
  const { device, log } = await start(t, async () => {
    throw new DOMException('Permission denied', 'NotAllowedError');
  });
  assert.equal(device.state, 'refused');
  assert.match(device.notice()!, /^No Device is connected: MIDI access was refused/);
  assert.deepEqual(log, []);
});

test('a browser without Web MIDI has its own message', async (t) => {
  const { device } = await start(t, () => {
    throw new TypeError('navigator.requestMIDIAccess is not a function');
  });
  assert.equal(device.state, 'unsupported');
  assert.match(device.notice()!, /^No Device is connected: this browser has no Web MIDI/);
});

test('without the Device, the message says what the Device is', async (t) => {
  const { device } = await start(t, async () => ({ inputs: new Map(), outputs: new Map() }) as unknown as MIDIAccess);
  assert.equal(device.state, 'absent');
  assert.match(device.notice()!, /^No Device is connected: .*FM-1 running Strudelino/);
});

test('the page says goodbye when it goes, only while it has the Device', async (t) => {
  const fake = new FakeDevice();
  const { device } = await start(t, async () => fake.access());
  device.goodbye();
  assert.deepEqual([...fake.frames(0x02).at(-1)!], [0xf0, 0x7d, 0x55, 0x02, 0x24, 0x34, 0x26, 0xf7]);
  fake.ask(1111);
  device.goodbye();
  assert.equal(fake.frames(0x02).length, 1);
});

// --- notes ----------------------------------------------------------------------------------------------------
// The fake Device's time is 1000 ticks (250 ms) at the page's 0. Its question after the welcome comes back in 2 ms,
// half of which the Library takes as the way there: for it, Device time in ms is the page's plus 251.

/** A connected Library whose clock knows the Device's time: its page clock is `page.now`. */
async function playing(t: TestContext, more: Partial<Options> = {}) {
  const fake = new FakeDevice();
  const page = { now: 0 };
  const warned: string[] = [];
  const { device, log } = await start(t, async () => fake.access(), {
    now: () => page.now, warn: (key, message) => warned.push(`${key}: ${message}`), ...more,
  });
  fake.ask(SESSION, 1, 8); // the question after the answer to the welcome, with its round trip of 2 ms
  return { fake, device, page, log, warned };
}

const pass = () => new Promise<void>((resolve) => queueMicrotask(resolve));
const ticks = (pageMs: number) => Math.round((pageMs + 251 + FIXED_LATENCY_MS) * 4) & 16383;

test('the notes of one scheduler pass go in one bundle, at Device time, counted from 0', async (t) => {
  const { fake, device } = await playing(t);
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  device.play({ at: 600.25, part: 1, sound: 'triangle', pitch: 57.5, duration: 1, gain: 0.5 });
  await pass();
  device.play({ at: 700, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  await pass();
  const [first, second] = fake.bundles();
  assert.deepEqual(fake.bundles().map((b) => b.seq), [0, 1]);
  assert.deepEqual(first!.notes.map((n) => [n.part, n.sound, n.time, n.pitch]), [[1, 1, ticks(500), 45 * 128], [1, 3, ticks(600.25), 57.5 * 128]]);
  assert.deepEqual(first!.notes.map((n) => n.controls), [[], [1, 16, 0]], 'gain only when not 0.8');
  assert.equal(second!.notes[0]!.time, ticks(700));
});

test("a note's controls go with it, by their ids and in their units", async (t) => {
  const { fake, device } = await playing(t);
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8, controls: { pan: 0.5, sustain: 1 } });
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.5, controls: { postgain: 2 } });
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8, controls: {} });
  await pass();
  assert.deepEqual(fake.bundles()[0]!.notes.map((n) => n.controls), [[3, 63, 127, 7, 63, 127], [1, 16, 0, 2, 64, 0], []]);
});

test('controls of the whole Device go with the notes, at their time', async (t) => {
  const { fake, device } = await playing(t);
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  device.settings(600, { delaytime: 0.25 });
  await pass();
  const [frame] = fake.frames(0x10);
  const record = settings(ticks(600), { delaytime: 0.25 });
  assert.deepEqual([...frame!.subarray(-2 - record.length, -2)], record);
});

test('what turns an orbit down goes with the notes, at its time, and a stop drops it with them', async (t) => {
  const { fake, device } = await playing(t);
  device.play({ at: 500, part: 0, sound: 'bd', pitch: 0, duration: 0, gain: 0.8 });
  device.duck(500, { orbit: 2, attack: 0.2, depth: 0.5 });
  await pass();
  const [frame] = fake.bundles();
  assert.deepEqual(frame!.ducks, [{ time: frame!.notes[0]!.time, orbit: 2, attack: KINDS.time(0.2), depth: KINDS.level(0.5) }]);
  device.duck(900, { orbit: 2, attack: 0.2, depth: 0.5 });
  device.release();
  await pass();
  assert.deepEqual(fake.bundles().slice(1).map((b) => [b.ducks.length, b.releases]), [[0, 1]]);
});

const ROW = { row: 0, empty: false, soundOnly: false, group: 0, groups: 1, position: 0, name: 'lpf', block: 'bass', value: '1' };

test('rows go at most 40 a second in all, and leave the notes their room', async (t) => {
  const { fake, device, page, warned } = await playing(t);
  const went = () => Array.from({ length: 100 }, () => device.row(ROW)).filter(Boolean).length;
  assert.equal(went(), 40);
  assert.equal(fake.frames(0x20).length, 40);
  for (let i = 0; i < 55; i++) {
    device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
    await pass();
  }
  assert.equal(fake.bundles().length, 55);
  page.now += 500;
  assert.equal(went(), 0);
  page.now += 500;
  assert.equal(went(), 40, 'a second later');
  assert.deepEqual(warned, []);
});

test('a turn of a knob goes at once, in a bundle of its own, and leaves room for the notes', async (t) => {
  const { fake, device, page } = await playing(t);
  const knob = (value: number) => device.knob([{ binding: 3, control: 'lpf', value }]);
  assert.equal(knob(500), true);
  assert.deepEqual(fake.bundles().map(({ knobs }) => knobs), [[{ binding: 3, control: 'lpf', value: KINDS.freq(500) }]], 'without waiting for a pass');
  assert.equal(Array.from({ length: 100 }, (_, k) => knob(k)).filter(Boolean).length, 69);
  for (let i = 0; i < 30; i++) {
    device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
    await pass();
  }
  assert.equal(fake.bundles().length, 100);
  page.now += 1000;
  assert.equal(knob(1), true);
});

test('the page learns when it has the Device, once for each session, and then its rows arrive', async (t) => {
  let connected = 0;
  let row: (() => boolean) | undefined;
  const { fake, device } = await playing(t, { hands: { connected: () => (connected++, row?.()) } });
  row = () => device.row(ROW);
  assert.equal(connected, 1);
  fake.ask(0, 1);
  await settle();
  assert.equal(connected, 2);
  assert.equal(fake.frames(0x20).length, 1);
});

test('notes that do not fit in one frame go in several, each at most 240 bytes', async (t) => {
  const { fake, device } = await playing(t);
  for (let i = 0; i < 40; i++) device.play({ at: 500 + i, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.5 });
  await pass();
  const bundles = fake.bundles();
  assert.equal(bundles.reduce((n, b) => n + b.notes.length, 0), 40);
  assert.equal(bundles.length, 3, '17 notes of 14 bytes in each');
  assert.ok(bundles.every((b) => b.size <= 240));
});

test('at most 100 frames go in any second, and the log says that notes were left out', async (t) => {
  const { fake, device, page, warned } = await playing(t);
  // a dense pattern: 200 notes in each pass, 12 frames, ten passes a second, for two seconds
  for (let k = 0; k < 20; k++) {
    page.now = 10 + k * 100;
    for (let i = 0; i < 200; i++) device.play({ at: page.now + 200, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.05, gain: 0.5 });
    await pass();
  }
  const times = fake.bundles().length;
  assert.ok(times <= 200 && times >= 150, `${times} frames in two seconds`);
  assert.ok(warned.length >= 1 && warned.every((w) => w.startsWith('frames: ')), warned.join('\n'));
});

test('no notes go before the first round trip, nor when this page has lost the Device', async (t) => {
  const fake = new FakeDevice();
  const { device } = await start(t, async () => fake.access(), { now: () => 0 });
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  await pass();
  assert.equal(fake.frames(0x10).length, 0, 'only the welcome so far: no round trip');
  fake.ask(SESSION, 1, 8);
  fake.ask(1111, 2);
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  await pass();
  assert.equal(fake.frames(0x10).length, 0);
});

test("the Device's counts that grow are told in the log, from the status after the welcome on", async (t) => {
  const { fake, warned } = await playing(t); // (the fake Device's status after the welcome counts nothing)
  const zero = Object.fromEntries(COUNTERS.map((name) => [name, 0]));
  const status = (counters: Record<string, number>) => fake.deliver(write.status({ session: SESSION, cores: 2, counters: { ...zero, ...counters } }));
  status({ damaged: 1, lost: 2, 'too late': 1, full: 5, late: 16383 });
  status({ damaged: 1, lost: 2, 'too late': 1, full: 5, late: 16383 });
  status({ damaged: 1, lost: 2, 'too late': 1, full: 5, late: 1 });
  assert.deepEqual(warned.map((w) => w.split(':')[0]), ['damaged', 'lost', 'late', 'too late', 'full', 'late']);
  assert.match(warned[0]!, /1 frame reached the Device damaged/);
  assert.match(warned[1]!, /2 bundles of notes never reached the Device/);
  assert.match(warned[5]!, /2 notes reached the Device late/, 'counts wrap at 16384');
});

test('notes dropped to be on time and late sound are told, each under its name', async (t) => {
  const { fake, warned } = await playing(t);
  const zero = Object.fromEntries(COUNTERS.map((name) => [name, 0]));
  const status = (dropped: number, late: number) =>
    fake.deliver(write.status({ session: SESSION, cores: 2, counters: { ...zero, 'dropped voices': dropped, 'late blocks': late } }));
  status(1, 0);
  status(1, 1);
  status(1, 1);
  status(9, 4);
  // (load.ts says each of these names once at an evaluation)
  assert.deepEqual(warned.map((w) => w.split(':')[0]), ['dropped voices', 'late blocks', 'dropped voices', 'late blocks']);
  assert.match(warned[0]!, /1 note was cut short/);
  assert.match(warned[1]!, /late with its sound: /);
  assert.match(warned[2]!, /8 notes were cut short/);
  assert.match(warned[3]!, /late with its sound 3 times/);
});

test('a frame of ours in the platform\'s queue is told as a firmware fault to report', async (t) => {
  const { fake, warned } = await playing(t);
  const zero = Object.fromEntries(COUNTERS.map((name) => [name, 0]));
  fake.deliver(write.status({ session: SESSION, cores: 2, counters: { ...zero, queued: 3 } }));
  assert.deepEqual(warned.map((w) => w.split(':')[0]), ['queued']);
  assert.match(warned[0]!, /3 frames .* firmware.* report/);
});

test('a release goes at once in a bundle of its own, after the notes already sent, and drops those not yet sent', async (t) => {
  const { fake, device } = await playing(t);
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  await pass();
  device.play({ at: 600, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  device.release();
  await pass();
  assert.deepEqual(fake.bundles().map((b) => [b.seq, b.notes.length, b.releases]), [[0, 1, 0], [1, 0, 1]]);
  device.play({ at: 700, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  await pass();
  assert.deepEqual(fake.bundles().at(-1)!.notes.map((n) => n.time), [ticks(700)], 'notes after it go as usual');
});

test('a release goes even when the frames of the last second are used up', async (t) => {
  const { fake, device, page } = await playing(t);
  page.now = 10;
  for (let i = 0; i < 2000; i++) device.play({ at: 300, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.05, gain: 0.5 });
  await pass();
  device.release();
  assert.equal(fake.bundles().at(-1)!.releases, 1);
});

test('no release goes while this page does not have the Device', async (t) => {
  const fake = new FakeDevice({ answers: false });
  const { device } = await start(t, async () => fake.access());
  device.release();
  assert.equal(fake.frames(0x10).length, 0);
});

// --- finding the Device again -----------------------------------------------------------------------------------

const NO_DEVICE = /^No Device is connected: patterns with \.lino\(\) are silent/;
const CONNECTED = /^\[lino\] Connected to the Device/;

test('with the cable pulled, the log says once that no Device is connected, and notes are dropped without a throw', async (t) => {
  const { fake, device, warned } = await playing(t);
  fake.unplug();
  assert.equal(device.state, 'absent');
  assert.deepEqual(warned, [`notice: ${device.notice()}`], 'under the key of the notice at each evaluation');
  assert.match(device.notice()!, NO_DEVICE);
  const before = fake.sent.length;
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  device.release();
  device.goodbye();
  await pass();
  assert.equal(fake.sent.length, before, 'nothing goes to a port that is gone');
});

test('a port that throws on send before Chrome says it is gone does not reach the pattern', async (t) => {
  const { fake, device } = await playing(t);
  fake.output()!.send = () => {
    throw new DOMException('Port is not connected.', 'InvalidStateError');
  };
  device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
  await pass();
  device.release();
  fake.ask(SESSION, 2);
  device.goodbye();
});

for (const fresh of [false, true]) {
  test(`with the cable back${fresh ? ', as new port objects,' : ''} the Library says hello by itself and plays again`, async (t) => {
    const { fake, device, log } = await playing(t);
    device.play({ at: 500, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
    await pass();
    fake.unplug();
    fake.plug(fresh);
    await settle();
    assert.equal(device.state, 'connected');
    assert.equal(fake.frames(0x01).length, 2, 'a second hello');
    assert.equal(log.filter((line) => CONNECTED.test(line)).length, 2, log.join('\n'));
    fake.ask(SESSION, 1, 8);
    device.play({ at: 700, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
    await pass();
    assert.deepEqual(fake.bundles().map((b) => b.seq), [0, 0], 'the count of bundles starts again');
    assert.equal(fake.input()!.listeners.length, 1, 'one listener: no message is read twice');
  });
}

test('ports that go and come back while the first opening is under way get one hello', async (t) => {
  const fake = new FakeDevice({ answers: false });
  const access = fake.access();
  const opened: (() => void)[] = [];
  fake.input()!.open = () => new Promise((resolve) => opened.push(() => resolve(fake.input())));
  const { device } = await start(t, async () => access);
  fake.unplug();
  fake.plug();
  for (const open of opened) open();
  await settle();
  assert.equal(opened.length, 2);
  assert.equal(device.state, 'looking');
  assert.equal(fake.frames(0x01).length, 1);
});

test('a port that changes without going away sends no new hello', async (t) => {
  const { fake, device, log } = await playing(t);
  fake.plug(); // (the events Chrome fires when a port is opened)
  await settle();
  assert.equal(device.state, 'connected');
  assert.equal(fake.frames(0x01).length, 1);
  assert.equal(log.length, 1, log.join('\n'));
});

test('a question without a session leads the page in control to a new hello and a new connection', async (t) => {
  const { fake, device, log } = await playing(t);
  fake.session = 0; // the Device restarted, or gave up after 5 seconds without an answer
  fake.ask(0);
  assert.equal(device.state, 'connected');
  assert.equal(fake.frames(0x01).length, 2);
  assert.equal(log.filter((line) => CONNECTED.test(line)).length, 2, log.join('\n'));
  assert.equal(device.notice(), undefined);
});

const GO = '[lino] The Device let this page go: ';
for (const [what, why, silence] of [
  ['lost on the way', 'its messages of 10 seconds were lost on the way here', (fake, page) => {
    fake.question += 9;
    page.now = 10_001;
    fake.ask(0, 10_001);
  }],
  ['held up on the way, then all at once', 'its messages were held up for 10 seconds on the way here', (fake, page) => {
    page.now = 10_001;
    // what left the Device a second apart arrives together: five questions for this page, five for none
    for (let k = 1; k <= 10; k++) {
      fake.clock = 1000 + (k * 1000 - 10_000) * 4;
      fake.ask(k <= 5 ? SESSION : 0, 10_001);
    }
  }],
  ['never sent', 'it sent nothing for 10 seconds', (fake, page) => {
    page.now = 10_001;
    fake.ask(0, 10_001);
  }],
  ['read late by a page that did not run', 'this page did not run for 9 seconds', (fake, page) => {
    page.now = 10_001;
    for (let k = 1; k <= 10; k++) fake.ask(k <= 5 ? SESSION : 0, 1 + k * 1000);
  }],
  ['of a Device that restarted', 'it restarted', (fake, page) => {
    page.now = 1001;
    fake.question = 0;
    fake.clock = -4000;
    fake.ask(0, 1001);
  }],
  ['that all came', 'its messages came through, but no answer reached it', (fake, page) => {
    for (let k = 1; k <= 6; k++) {
      page.now = 1 + k * 1000;
      fake.ask(k <= 5 ? SESSION : 0, page.now);
    }
  }],
] as [string, string, (fake: FakeDevice, page: { now: number }) => void][]) {
  test(`when the Device lets the page go, the log says once where the messages stopped: ${what}`, async (t) => {
    const { fake, device, page, log } = await playing(t);
    fake.session = 0;
    fake.answers = false; // (its welcome comes after the questions that were waiting)
    silence(fake, page);
    assert.equal(device.state, 'looking');
    fake.answers = true;
    t.mock.timers.tick(500);
    assert.equal(device.state, 'connected');
    assert.deepEqual(log.filter((line) => !CONNECTED.test(line)), [`${GO}${why}. Connecting again.`]);
    assert.equal(log.filter((line) => CONNECTED.test(line)).length, 2, log.join('\n'));
  });
}

test('notes played while nothing comes from the Device say so, and still go', async (t) => {
  const { fake, device, page, warned } = await playing(t);
  const play = async (now: number) => {
    page.now = now;
    device.play({ at: now + 200, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.25, gain: 0.8 });
    await pass();
  };
  await play(4000);
  await play(9000); // (a page that wakes up may play before it reads what waited for it)
  assert.deepEqual(warned, []);
  fake.ask(SESSION, 9000);
  await play(15_000);
  await play(16_000);
  assert.deepEqual(warned, ['quiet: Nothing comes from the Device: patterns with .lino() may be silent until it is heard again.']);
  assert.equal(fake.bundles().length, 4);
});

test('a page without a Device at load connects when the Device is plugged in', async (t) => {
  const fake = new FakeDevice();
  const { device, log } = await start(t, async () => fake.access(false));
  assert.equal(device.state, 'absent');
  assert.deepEqual(log, [], 'the notice is for the evaluation to give');
  fake.plug();
  await settle();
  assert.equal(device.state, 'connected');
  assert.match(log[0]!, CONNECTED);
});

test('a page whose Device did not answer connects when its questions begin', async (t) => {
  const fake = new FakeDevice({ answers: false });
  const { device } = await start(t, async () => fake.access());
  for (let i = 0; i < 4; i++) t.mock.timers.tick(500);
  assert.equal(device.state, 'silent');
  fake.answers = true; // (it was starting)
  fake.ask(0);
  assert.equal(device.state, 'connected');
  assert.equal(fake.frames(0x01).length, 5);
});

test('a Device that does not answer after the cable is back gets the hello four times, then a message', async (t) => {
  const { fake, device } = await playing(t);
  fake.unplug();
  fake.answers = false;
  fake.plug();
  await settle();
  for (let i = 0; i < 4; i++) t.mock.timers.tick(500);
  assert.equal(fake.frames(0x01).length, 5);
  assert.equal(device.state, 'silent');
});

test('a page that lost the Device to another page does not take it back by itself', async (t) => {
  const { fake, device, log, warned } = await playing(t);
  fake.session = 1111;
  fake.ask(1111);
  assert.equal(device.state, 'replaced');
  fake.unplug();
  fake.plug();
  await settle();
  fake.ask(0);
  fake.ask(0);
  assert.equal(device.state, 'replaced');
  assert.equal(fake.frames(0x01).length, 1, 'no new hello');
  assert.equal(log.length, 1, log.join('\n'));
  assert.match(device.notice()!, /Another page has the Device/);
  assert.deepEqual(warned, [`notice: ${device.notice()}`], 'said once');
});

test('each state gives its reason for the notice in the page, and says when it may be another', async (t) => {
  let changes = 0;
  const changed = () => void changes++;
  const fake = new FakeDevice();
  const { device } = await start(t, async () => fake.access(), { changed });
  assert.equal(device.why(), undefined);
  let before = changes;
  fake.unplug();
  assert.deepEqual(device.why(), { cause: 'lost' });
  assert.ok(changes > before);
  fake.answers = false;
  fake.plug();
  await settle();
  assert.equal(device.why(), 'looking', 'not known yet');
  for (let k = 0; k < 4; k++) t.mock.timers.tick(500);
  assert.deepEqual(device.why(), { cause: 'silent' });
  before = changes;
  fake.answers = true;
  fake.ask(0);
  assert.equal(device.why(), undefined);
  assert.ok(changes > before);
  fake.ask(1111);
  assert.deepEqual(device.why(), { cause: 'replaced' });
});

test('versions that do not match give the side to update', async (t) => {
  const newer = await start(t, async () => new FakeDevice({ major: 9 }).access());
  assert.deepEqual(newer.device.why(), { cause: 'mismatch', update: 'Library' });
});

test('a Device that is never there is not one that has gone', async (t) => {
  const { device } = await start(t, async () => new FakeDevice().access(false));
  assert.deepEqual(device.why(), { cause: 'absent' });
});

test('with two Devices the first is used and the log says so, and the one in use stays as the other comes and goes', async (t) => {
  const port = (name: string) => ({
    name: 'Strudelino FM-1 ' + name, state: 'connected', sent: 0, addEventListener() {}, removeEventListener() {}, open: async () => {}, send() { this.sent++; },
  });
  const [a, b, c] = ['a', 'b', 'c'].map((name) => ({ input: port(name), output: port(name) }));
  const inputs = new Map<string, object>(), outputs = new Map<string, object>();
  const plug = (name: string, { input, output }: NonNullable<typeof a>) => (inputs.set(name, input), outputs.set(name, output));
  plug('b', b!), plug('c', c!);
  let look = () => {};
  const midi = async () => ({ inputs, outputs, addEventListener: (_: string, listener: () => void) => (look = listener) }) as unknown as MIDIAccess;
  const { log } = await start(t, midi);
  assert.deepEqual(log, ['[lino] 2 Devices are connected: only the first one plays.']);
  assert.ok(b!.output.sent && !c!.output.sent);
  const all = [...inputs], out = [...outputs];
  inputs.clear(), outputs.clear();
  plug('a', a!); // (Chrome may put it before)
  for (const [k, v] of all) inputs.set(k, v);
  for (const [k, v] of out) outputs.set(k, v);
  look();
  await settle();
  assert.equal(a!.output.sent, 0);
  assert.equal(log.length, 2);
  b!.input.state = b!.output.state = 'disconnected';
  look();
  await settle();
  assert.ok(a!.output.sent > 0 && !c!.output.sent, 'then the first of the others');
});

/** Ports with these names, and how many messages each output was sent. */
function named(ins: string[], outs: string[]) {
  const port = (name: string) => ({
    name, state: 'connected', sent: 0, addEventListener() {}, removeEventListener() {}, open: async () => {}, send() { this.sent++; },
  });
  const map = (names: string[]) => new Map(names.map((name, k) => [String(k), port(name)]));
  const inputs = map(ins), outputs = map(outs);
  return {
    midi: async () => ({ inputs, outputs }) as unknown as MIDIAccess,
    sent: () => [...outputs.values()].filter((output) => output.sent).map(({ name }) => name),
  };
}

test('a Device is found under the names that Windows gives to more units of a model, and other gear is not', async (t) => {
  for (const name of ['2- Strudelino FM-1', '2 - Strudelino FM-1', '12- Strudelino FM-1', 'Strudelino FM-1']) {
    await t.test(name, async (t) => {
      const ports = named([name], [name]);
      const { device } = await start(t, ports.midi);
      assert.equal(device.state, 'looking');
      assert.deepEqual(ports.sent(), [name]);
    });
  }
  for (const name of ['2- J6', 'My Strudelino FM-1', '- Strudelino FM-1', '2 Strudelino FM-1']) {
    await t.test(`not ${name}`, async (t) => {
      const { device } = await start(t, named([name], [name]).midi);
      assert.equal(device.state, 'absent');
    });
  }
});

test('the output is that of the same Device as the input, in whatever order the ports come', async (t) => {
  const names = ['2- Strudelino FM-1', 'Strudelino FM-1'];
  const ports = named(names, names.toReversed());
  const { log } = await start(t, ports.midi);
  assert.deepEqual(ports.sent(), ['2- Strudelino FM-1']);
  assert.deepEqual(log, ['[lino] 2 Devices are connected: only the first one plays.']);
});

test('a page that measures is told of every frame before it is acted on, counts the bundles, and reads the clock', async (t) => {
  const fake = new FakeDevice();
  const heard: string[] = [];
  const { device } = await start(t, async () => fake.access(), { heard: ({ type }) => heard.push(`${type}, ${fake.frames(0x03).length} answers`) });
  assert.equal(heard[0], 'welcome, 0 answers');
  const answers = fake.frames(0x03).length;
  fake.ask(SESSION, 0, 8);
  assert.equal(heard.at(-1), `question, ${answers} answers`);
  assert.equal(fake.frames(0x03).length, answers + 1);
  assert.equal(typeof device.ticks(10), 'number');
  assert.equal(device.bundles, 0);
  device.release();
  assert.equal(device.bundles, 1);
});

test('closed for good: a goodbye, and no hello whatever comes after', async (t) => {
  const fake = new FakeDevice();
  const { device } = await start(t, async () => fake.access());
  device.close();
  assert.equal(fake.frames(0x02).length, 1, 'one goodbye');
  assert.equal(device.ticks(10), undefined);
  const hellos = fake.frames(0x01).length;
  fake.ask(0);
  fake.unplug();
  fake.plug();
  await settle();
  t.mock.timers.tick(3000);
  assert.equal(fake.frames(0x01).length, hellos);
  assert.equal(device.state, 'absent');
});
