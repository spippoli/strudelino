// SPDX-License-Identifier: AGPL-3.0-or-later
// The session with the Device, on the fake Device of fake-device.ts: the cases that the firmware in the simulator
// cannot easily give. Each case that leaves the notes silent has its own message.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { connect, type Options } from '../src/device.ts';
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

test('a question without a session after a connection means that the Device ended it', async (t) => {
  const fake = new FakeDevice();
  const { device } = await start(t, async () => fake.access());
  fake.ask(0);
  assert.equal(device.state, 'ended');
  assert.match(device.notice()!, /ended the connection/);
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

test('plain MIDI from the Device reaches the Library', async (t) => {
  const fake = new FakeDevice();
  const plain: number[][] = [];
  await start(t, async () => fake.access(), { plain: (data) => plain.push([...data]) });
  fake.deliver(Uint8Array.from([0x9f, 57, 64]));
  assert.deepEqual(plain, [[0x9f, 57, 64]]);
});
