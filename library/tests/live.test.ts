// SPDX-License-Identifier: AGPL-3.0-or-later
// The built Library on the live https://strudel.cc, in a muted Chrome with an empty profile. Needs the network.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import { read, sent } from './offline.ts';
import { blocks, names, section, table } from './reference.ts';
import { openStrudel, VERSIONS } from './strudel-page.ts';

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

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const NEWER = /^\[lino\] Strudelino (\S+) is out\. .*: await import\('https:\/\/cdn\.jsdelivr\.net\/npm\/strudelino@\1'\)$/;

const strudel = async (versions: readonly string[] | 'jsDelivr' = [version]) => {
  const s = await openStrudel(browser, { address: ADDRESS, file: FILE }, versions);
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

test('a newer version is said in one line, with the import line to copy, and the song still plays', async () => {
  const s = await strudel([version, '99.0.0-beta.1', '98.0.0', '0.0.1-trial.99']);
  await s.evaluate(`${LOAD}${line(LOW)}\n${line(HIGH)}.lino()`);
  assert.equal(await s.evalError(), undefined);
  const said = (await s.lino()).filter((message) => !NO_DEVICE.test(message));
  assert.equal(said.length, 1, said.join('\n'));
  assert.match(said[0]!, NEWER);
  assert.equal(NEWER.exec(said[0]!)![1], version.includes('-') ? '99.0.0-beta.1' : '98.0.0');
  assert.ok((await s.levels())[0]! > -50, 'the normal line plays');

  // evaluating again does not ask again: the Library is already there
  await s.evaluate(`${LOAD}${line(LOW)}`);
  assert.equal((await s.lino()).filter((message) => NEWER.test(message)).length, 1);
  assert.deepEqual(s.errors, []);
});

test('the real jsDelivr answers the page, and the check says at most one well-formed line', async () => {
  const s = await strudel('jsDelivr');
  const answered = s.page.waitForResponse(VERSIONS);
  await s.evaluate(`${LOAD}${line(LOW)}.lino()`);
  const response = await answered;
  assert.equal(response.status(), 200);
  assert.equal(response.headers()['access-control-allow-origin'], '*');
  assert.ok(Array.isArray((await response.json()).versions), 'jsDelivr lists the versions');
  const said = (await s.lino()).filter((message) => !NO_DEVICE.test(message));
  assert.ok(said.length <= 1 && said.every((message) => NEWER.test(message)), said.join('\n'));
  assert.deepEqual(s.errors, []);
});

test('a check that fails says nothing', async () => {
  const s = await strudel('jsDelivr');
  await s.page.route(VERSIONS, (route) => route.abort('internetdisconnected'));
  await s.evaluate(`${LOAD}${line(LOW)}.lino()`);
  assert.equal(await s.evalError(), undefined);
  assert.deepEqual((await s.lino()).filter((message) => !NO_DEVICE.test(message)), []);
  assert.deepEqual(s.errors, []);
});

test("Strudel has every control of the Reference by all its names, and what the Reference says that the Device does not play", async () => {
  const s = await strudel();
  await s.evaluate(`${LOAD}${line(LOW)}.lino()`); // (drift and fuzz are there too)
  /** Which controls of a note each of these sets, with 1 for its value. */
  const sets = (all: string[]) => s.page.evaluate((all) => all.map((name) => {
    const g = globalThis as any, value = g.pure({})[name]?.(1).queryArc(0, 1)[0].value;
    return value && Object.keys(value).join();
  }), all);
  for (const row of table(section('Every control'))) {
    const [name] = names(row.Control!) as [string], all = [name, ...names(row.Also!)];
    const found = await sets(all);
    assert.ok(found[0] && found.every((key) => key === found[0]), `${all}: ${found}`);
  }
  const missing = [...new Set(table(section('What the FM-1 does not play')).flatMap((row) => names(row['In your code']!)))].filter((name) => /^[a-z]\w*(\(\))?$/.test(name) && name !== 'gm_piano').map((name) => name.replace('()', ''));
  assert.ok(missing.length > 50, `${missing.length} names`);
  const found = await sets(missing);
  assert.deepEqual(missing.filter((name, k) => !found[k] && name !== 'scale' && name !== 'supersaw' && name !== 'sine'), []);
  assert.deepEqual(s.errors, []);
});

test("every pattern of the Reference has notes for the Device, and it plays all that they ask", async () => {
  const s = await strudel();
  // (a blank line divides the patterns, and Blocks with a label go together)
  const codes = blocks(section('Reference')).flatMap((block) => (/^\$?\w*: /m.test(block) ? [block] : block.split('\n\n')));
  assert.ok(codes.length > 90, `${codes.length} patterns`);
  let silent = 0;
  for (const code of codes) {
    const { haps, cps } = await read(s, LOAD + code, 2);
    const notes = sent(haps, cps); // (a message of the Library's stops it)
    assert.equal(notes.length, haps.length, code);
    assert.ok(notes.length || code.includes('.keys()'), `no notes: ${code}`);
    if (!notes.length) silent++;
  }
  assert.ok(silent <= 1, `${silent} without notes`);
  assert.deepEqual(s.errors, []);
});

test("Strudel's own words on the Problems page, for a line that does not load Strudelino, and the code there that tells early from late", async () => {
  const said = table(section('Strudel stops with an error', 'problems')).map((row) => names(row['Strudel says']!));
  const s = await strudel();
  await s.page.route('https://missing.invalid/**', (route) => route.fulfill({ status: 404 }));
  for (const [k, code] of [
    [0, 'note("a1").s("sawtooth").lino()'], [0, `$: note("a1").s("sawtooth")\nall(lino)`], [1, `await import("${ADDRESS}")\nnote("a1")`], [2, `await import('https://missing.invalid/strudelino')\nnote("a1")`],
  ] as const) {
    const before = (await s.log()).length;
    await s.evaluate(code);
    const error = (await s.log()).slice(before).find((message) => message.startsWith('[eval] error'))!;
    assert.ok(said[k]!.some((words) => error?.includes(words)), `"${error}" is not on the page, which has ${said[k]}`);
  }
  const before = (await s.log()).length;
  await s.evaluate(LOAD + blocks(section('It is early or late', 'problems'))[0]!);
  const log = (await s.log()).slice(before);
  assert.equal(await s.evalError(), undefined);
  assert.deepEqual(log.filter((message) => (message.startsWith('[lino]') && !NO_DEVICE.test(message)) || /not found|error/i.test(message)), []);
  assert.deepEqual(s.errors, []);
});
