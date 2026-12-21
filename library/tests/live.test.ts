// SPDX-License-Identifier: AGPL-3.0-or-later
// The built Library on the live https://strudel.cc, in a muted Chrome with an empty profile. Needs the network.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import { openStrudel } from './strudel-page.ts';

const FILE = fileURLToPath(new URL('../dist/strudelino.min.js', import.meta.url));
// The addresses look like the users' ones, but the browser gets FILE: nothing is asked to jsDelivr.
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0';
const LOAD = `await import('${ADDRESS}')\n`;
const NO_DEVICE = /^\[lino\] No Device is connected/;

// two steady sines, far apart, so that the sound itself tells which line plays
const LOW = 440;
const HIGH = 3520;
const line = (hz: number) => `$: freq(${hz}).s("sine").sustain(1).gain(.5)`;

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  console.log(`Chrome ${browser.version()}`);
});
after(() => browser?.close());

const strudel = async () => {
  const s = await openStrudel(browser, { address: ADDRESS, file: FILE });
  return { ...s, levels: () => s.levels([LOW, HIGH]) };
};

test('a .lino() line is silent, the others play, and the log says once per evaluation that there is no Device', async () => {
  const s = await strudel();

  // without .lino() both lines are heard: the test can tell them apart
  await s.evaluate(`${LOAD}${line(LOW)}\n${line(HIGH)}`);
  assert.equal(await s.evalError(), undefined);
  const both = await s.levels();
  assert.ok(Math.min(...both) > -50, `both lines play: ${both} dB`);
  assert.deepEqual(await s.lino(), []);

  for (const evaluation of [1, 2]) {
    await s.evaluate(`${LOAD}${line(LOW)}\n${line(HIGH)}.fast(4).lino()\n${line(HIGH)}.lino()`);
    assert.equal(await s.evalError(), undefined);
    const [low, high] = (await s.levels()) as [number, number];
    assert.ok(low > -50, `the normal line plays: ${low} dB`);
    assert.ok(high < both[1]! - 40, `the .lino() lines are silent: ${high} dB, ${both[1]} dB without .lino()`);
    const messages = await s.lino();
    assert.equal(messages.length, evaluation, messages.join('\n'));
    assert.match(messages.at(-1)!, NO_DEVICE);
  }

  // another copy, as from another address
  await s.evaluate(`await import('${ADDRESS}?copy')\n${line(LOW)}\n${line(HIGH)}.lino()`);
  assert.equal(await s.evalError(), undefined);
  assert.equal((await s.lino()).length, 3);
  assert.ok((await s.levels())[0]! > -50, 'the normal line still plays');
  assert.deepEqual(s.errors, []);
});

test('a song with only .lino() lines evaluates and reports the missing Device', async () => {
  const s = await strudel();
  await s.evaluate(`${LOAD}note("a1 a2").s("sawtooth").lino()`);
  assert.equal(await s.evalError(), undefined);
  assert.equal((await s.lino()).length, 1);
  assert.deepEqual(s.errors, []);
});

test('all(lino) silences every $: Block, one that already ends with .lino() too, and reports the missing Device once', async () => {
  const s = await strudel();
  await s.evaluate(`${LOAD}${line(LOW)}\n${line(HIGH)}`);
  const both = await s.levels();
  assert.ok(Math.min(...both) > -50, `both lines play: ${both} dB`);

  await s.evaluate(`${LOAD}${line(LOW)}\n${line(HIGH)}.lino()\nall(lino)`);
  assert.equal(await s.evalError(), undefined);
  const [low, high] = (await s.levels()) as [number, number];
  assert.ok(low < both[0]! - 40 && high < both[1]! - 40, `both Blocks are silent: ${low} dB, ${high} dB`);
  const messages = await s.lino();
  assert.equal(messages.length, 1, messages.join('\n'));
  assert.match(messages[0]!, NO_DEVICE);
  assert.deepEqual(s.errors, []);
});

for (const [what, named, change] of [
  ['a name already taken', /\.lino\(\)/, () => { (globalThis as any).Pattern.prototype.lino = () => {}; }],
  ['the global name lino taken', /the name lino\b/, () => { (globalThis as any).lino = 'theirs'; }],
  ['a missing page internal', /strudelMirror\.repl\.scheduler/, () => {
    const { repl } = (globalThis as any).strudelMirror;
    (globalThis as any).strudelMirror.repl = { ...repl, scheduler: undefined };
  }],
] as [string, RegExp, () => void][]) {
  test(`${what} is named once in the log`, async () => {
    const s = await strudel();
    await s.page.evaluate(change);
    await s.evaluate(`${LOAD}${line(LOW)}.lino()`);
    const messages = (await s.log()).filter((message) => message.includes('[lino]'));
    assert.equal(messages.length, 1, messages.join('\n'));
    assert.match(messages[0]!, named);
  });
}
