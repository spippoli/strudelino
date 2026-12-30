// SPDX-License-Identifier: AGPL-3.0-or-later
// An FM-1 with another firmware, told apart by its answer (other.ts). The answers come from fm1-base's own code (identity.c), as each kind of
// firmware gives them, or from stand-ins. Needs a C compiler and the submodule in firmware/, as the simulator does.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { connect } from '../src/device.ts';
import { text, type Why } from '../src/notice.ts';
import { identity, QUERY, told } from '../src/other.ts';
import { FakeDevice, write } from './fake-device.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** fm1-base's code with this identity: what it answers to a frame. */
function firmware(t: TestContext, id: string, loader = false) {
  const program = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'identity');
  execFileSync('cc', ['-std=c11', '-w', `-DFELUCCA_ID="${id}"`, ...(loader ? ['-DFELUCCA_LOADER=1'] : []), '-I', here('../../firmware/fm1-base/bsp/chip'),
    here('identity.c'), '-o', program]);
  const running = spawn(program);
  t.after(() => running.kill());
  let answered = (_: Uint8Array) => {};
  running.stdout.on('data', (d: Buffer) => {
    for (const line of d.toString().trim().split('\n')) answered(Uint8Array.from(Buffer.from(line, 'hex')));
  });
  return (data: number[], answer: (data: Uint8Array) => void) => {
    answered = answer;
    running.stdin.write(`${Buffer.from(data).toString('hex')}\n`);
  };
}

type Answers = (data: number[], answer: (data: Uint8Array) => void) => void;

/** A pair of ports with whatever answers there. */
class Port {
  sent: number[][] = [];
  state = 'connected';
  closed = 0;
  listeners = new Set<(e: { data: Uint8Array }) => void>();
  readonly input: object;
  readonly output: object;
  readonly name: string;
  constructor(name: string, answers: Answers = () => {}, opens = true) {
    this.name = name;
    const port = this;
    const common = { get name() { return name; }, get state() { return port.state; }, async close() { port.closed++; } };
    this.input = Object.defineProperties({
      open: async () => { if (!opens) throw new DOMException('taken', 'InvalidAccessError'); },
      addEventListener: (_: string, l: (e: { data: Uint8Array }) => void) => this.listeners.add(l),
      removeEventListener: (_: string, l: (e: { data: Uint8Array }) => void) => this.listeners.delete(l),
    }, Object.getOwnPropertyDescriptors(common));
    this.output = Object.defineProperties({
      open: async () => {},
      send: (data: Iterable<number>) => {
        this.sent.push([...data]);
        answers([...data], (answer) => this.listeners.forEach((l) => l({ data: answer })));
      },
    }, Object.getOwnPropertyDescriptors(common));
  }
}

async function page(ports: Port[], fake?: FakeDevice) {
  const inputs = new Map<string, object>(), outputs = new Map<string, object>();
  let look = () => {};
  const plug = (port: Port) => (inputs.set(port.name, port.input), outputs.set(port.name, port.output));
  ports.forEach(plug);
  const access = fake?.access() ?? { inputs, outputs, addEventListener: (_: string, listener: () => void) => (look = listener) };
  if (fake) for (const [k, map] of [['inputs', inputs], ['outputs', outputs]] as const) for (const [id, port] of map) (access as any)[k].set(id, port);
  const log: string[] = [];
  let changes = 0;
  const device = connect({ midi: async () => access as unknown as MIDIAccess, log: (m) => log.push(m), version: '1.2.3', changed: () => void changes++ });
  await wait(5);
  return { device, log, look: () => look(), plug, changes: () => changes, says: () => text(device.why() as Why).text };
}

for (const [name, id, port, says, loader] of [
  ['the official firmware', 'FM-1_015', 'FM-1', /^The FM-1 runs the official firmware \(V15\), not Strudelino/],
  ['an app of fm1-base with its own name', 'FM-1_6010000', 'J6 FM-1 MIDI 1', /^The FM-1 runs "J6", not Strudelino/],
  ['an app of fm1-base with a common name', 'FM-1_1400', 'FM-1', /^The FM-1 runs another firmware, not Strudelino/],
  ['FM1 Open', 'FM1_COMMUNITY_2', 'FM1 Community', /^The FM-1 runs FM1 Open/],
  ['the update loader', 'ota-FM-1_900', 'ota-FM-1_900', /an update of its firmware did not end/, true],
] as const) {
  test(`${name} is told by its answer`, async (t) => {
    // (FM1 Open is not made with fm1-base, whose code would cut its identity short)
    const answers: Answers = name === 'FM1 Open' ? (_, answer) => answer(write.identity(id)) : firmware(t, id, loader);
    const other = new Port(port, answers);
    const { log, says: said, changes } = await page([other]);
    const deadline = Date.now() + 2000;
    while (!says.test(said()) && Date.now() < deadline) await wait(20);
    assert.match(said(), says);
    assert.equal(changes(), 2, 'the notice is told, first that there is none');
    assert.deepEqual(other.sent, [QUERY], 'asked once, and nothing else is ever sent');
    assert.equal(log.length, 1);
    await wait(30);
    assert.equal(other.closed, 2, 'the ports are free again');
    assert.equal(other.listeners.size, 0);
  });
}

test("fm1-base's code starts no update for the question", async (t) => {
  const answers = firmware(t, 'FM-1_1400');
  const got: string[] = [];
  answers(QUERY, (data) => got.push(identity(data) ?? 'something else'));
  await wait(200);
  assert.deepEqual(got, ['FM-1_140']);
});

test('other gear and Bluetooth are never asked', async () => {
  const others = ['Midi Through Port-0', 'Digitakt', 'Minota', 'Arturia KeyStep', 'FM-100', 'FM-1 Bluetooth'].map((name) => new Port(name));
  const { says } = await page(others);
  assert.deepEqual(others.flatMap(({ sent }) => sent), []);
  assert.match(says(), /^No FM-1 with Strudelino is connected/);
});

test('one that does not answer, answers something else, or is taken leaves the plain notice', async () => {
  const mute = new Port('FM-1');
  const echo = new Port('USB-MIDI', (data, answer) => answer(Uint8Array.from(data)));
  const taken = new Port('Felucca', undefined, false);
  const { says, log } = await page([mute, echo, taken]);
  assert.match(says(), /^No FM-1 with Strudelino is connected/);
  await wait(1100);
  assert.match(says(), /^No FM-1 with Strudelino is connected/);
  assert.deepEqual([mute.sent.length, echo.sent.length, taken.sent.length], [1, 1, 0]);
  assert.deepEqual(log, []);
});

test('each is asked once while it is plugged in, and again after', async (t) => {
  const other = new Port('J6 FM-1', firmware(t, 'FM-1_6010000'));
  const { look, says } = await page([other]);
  await wait(200);
  look(), look();
  assert.equal(other.sent.length, 1);
  other.state = 'disconnected';
  look();
  assert.match(says(), /^No FM-1 with Strudelino is connected/);
  other.state = 'connected';
  look();
  await wait(100);
  assert.equal(other.sent.length, 2);
  assert.match(says(), /"J6"/);
});

test('with a Strudelino FM-1 nobody else is asked', async () => {
  const other = new Port('J6 FM-1');
  const { device } = await page([other], new FakeDevice());
  assert.equal(device.state, 'connected');
  assert.deepEqual(other.sent, []);
});

test('an identity of ours, a damaged answer and text that is not one say nothing', () => {
  assert.equal(told('FM-1_546', 'FM-1'), undefined);
  assert.equal(told('FM-1_099', 'FM-1')?.firmware, 'another firmware', "m-bootloader's installer");
  assert.equal(told('KEYS_12', 'usb-midi'), undefined);
  assert.equal(told('FM-1_123', '2- J6 FM-1')?.firmware, '"J6"', "without Windows's number of the unit");
  for (const data of [QUERY, [0xf0, 0xf7], [0xf0, 1, 2, 3], [0x90, 60, 100], []]) assert.equal(identity(Uint8Array.from(data)), undefined);
});
