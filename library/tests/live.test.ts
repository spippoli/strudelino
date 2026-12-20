// SPDX-License-Identifier: AGPL-3.0-or-later
// The built Library on the live https://strudel.cc, in a muted Chrome with an empty profile. Needs the network.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';

const FILE = fileURLToPath(new URL('../dist/strudelino.js', import.meta.url));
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

async function strudel() {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(`${ADDRESS}**`, (route) =>
    route.fulfill({ path: FILE, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.addInitScript(listen);
  await page.goto('https://strudel.cc/');
  await page.waitForFunction(() => {
    const g = globalThis as any;
    return g.strudelMirror && g.Pattern && g.registerSound;
  });
  await page.click('.cm-content'); // Chrome allows sound only after a click

  const log = () => page.evaluate(() => (globalThis as any).test.log as string[]);
  return {
    page,
    errors,
    log,
    lino: async () => (await log()).filter((message) => message.startsWith('[lino]')),
    /** evaluates as the user does, then lets it play for a while */
    async evaluate(code: string) {
      const evaluations = async () => (await log()).filter((message) => message.startsWith('[eval]')).length;
      const earlier = await evaluations();
      await page.evaluate((c) => (globalThis as any).strudelMirror.setCode(c), code);
      await page.keyboard.press('Control+Enter');
      const deadline = Date.now() + 15_000;
      while ((await evaluations()) === earlier) {
        assert.ok(Date.now() < deadline, 'Strudel did not evaluate the code');
        await page.waitForTimeout(50);
      }
      await page.waitForTimeout(4000);
    },
    evalError: () => page.evaluate(() => (globalThis as any).strudelMirror.repl.state.evalError?.message as string | undefined),
    /** the loudest level at each frequency over the next two seconds, in dB */
    levels: () => page.evaluate((hz) => (globalThis as any).test.levels(hz) as Promise<number[]>, [LOW, HIGH]),
  };
}

/** Runs in the page before Strudel: keeps its log, and listens to what reaches the speakers. */
function listen() {
  const log: string[] = [];
  const analysers: AnalyserNode[] = [];
  document.addEventListener('strudel.log', (e) => log.push((e as CustomEvent).detail.message));

  const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown;
  const heard = new WeakMap<BaseAudioContext, AnalyserNode>();
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    if (args[0] instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      let analyser = heard.get(this.context);
      if (!analyser) {
        analyser = new AnalyserNode(this.context, { fftSize: 8192, smoothingTimeConstant: 0 });
        heard.set(this.context, analyser);
        analysers.push(analyser);
      }
      connect.call(this, analyser);
    }
    return connect.apply(this, args);
  } as typeof AudioNode.prototype.connect;

  (globalThis as any).test = {
    log,
    async levels(frequencies: number[]) {
      const loudest = frequencies.map(() => -200);
      for (let i = 0; i < 40; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        for (const analyser of analysers) {
          const bins = new Float32Array(analyser.frequencyBinCount);
          analyser.getFloatFrequencyData(bins);
          frequencies.forEach((hz, k) => {
            const bin = Math.round((hz * analyser.fftSize) / analyser.context.sampleRate);
            loudest[k] = Math.max(loudest[k]!, bins[bin]!);
          });
        }
      }
      return loudest;
    },
  };
}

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

for (const [what, named, change] of [
  ['a name already taken', /\.lino\(\)/, () => { (globalThis as any).Pattern.prototype.lino = () => {}; }],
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
