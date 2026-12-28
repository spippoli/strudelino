// SPDX-License-Identifier: AGPL-3.0-or-later
// The delay step of the self-test against a delay that was put in on purpose: the browser's sound is heard later, or earlier, than Chrome says. A robot lines the two clicks
// up as an ear does, by when each is really heard, and reads the line that the page gives. Then the Library itself, on a stand-in for Strudel's page with the same delay, plays with that
// line, and its notes must be with the browser's. The Device's sound is recorded in the simulator, and the browser's is caught on its way to the speakers.
// Needs `make simulator` in firmware/.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { Page } from 'playwright-core';
import { read } from '../../library/tests/recording.ts';
import { Simulator } from '../../library/tests/simulator.ts';
import { FIXED_LATENCY_MS } from '../../library/src/device.ts';
import { EVERY_MS } from '../src/clicks.ts';
import { browser, connect, type Test, wait, withDevice } from './tester.ts';

/** Where the page says that there is nothing to set. In four runs the two were 6 ms apart at most: the simulator's time goes in steps, and Chrome's answers move. */
const CLOSE_MS = 10;

/**
 * Runs in the page before its own scripts. Every sound for the speakers takes `hidden` ms more on its way, and Chrome does not know. Below 0, Chrome says that its sound is
 * heard later than it is. `heard()` gives when each click was, on the wall's clock in ms.
 */
function delayed(hidden: number) {
  const told = AudioContext.prototype.getOutputTimestamp, ways = new WeakMap<BaseAudioContext, AudioNode>();
  const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode) => AudioNode;
  const onsets: { seconds: number; context: AudioContext }[] = [], offsets = new Map<AudioContext, { at: number; ms: number }[]>();
  AudioContext.prototype.getOutputTimestamp = function () {
    const { contextTime, performanceTime } = told.call(this);
    return { contextTime, performanceTime: performanceTime && performanceTime + Math.max(0, -hidden) };
  };
  const LISTENER = `registerProcessor('listener', class extends AudioWorkletProcessor {
    last = -1;
    process([[samples = []] = []]) {
      for (let i = 0; i < samples.length; i++) {
        const at = (currentFrame + i) / sampleRate;
        if (Math.abs(samples[i]) < 0.1) continue;
        if (at - this.last > 0.1) this.port.postMessage(at);
        this.last = at;
      }
      return true;
    }
  });`;
  AudioNode.prototype.connect = function (this: AudioNode, ...args: any[]) {
    if (!(args[0] instanceof AudioDestinationNode)) return connect.apply(this, args as [AudioNode]);
    const context = this.context as AudioContext;
    let way = ways.get(context);
    if (!way) {
      const late = (way = new DelayNode(context, { delayTime: Math.max(0, hidden) / 1000, maxDelayTime: 1 }));
      ways.set(context, way);
      connect.call(late, context.destination);
      void context.audioWorklet.addModule(URL.createObjectURL(new Blob([LISTENER], { type: 'text/javascript' }))).then(() => {
        const listener = new AudioWorkletNode(context, 'listener');
        connect.call(late, listener);
        connect.call(listener, context.destination);
        listener.port.onmessage = ({ data }) => onsets.push({ seconds: data, context });
      });
      const seen: { at: number; ms: number }[] = [];
      offsets.set(context, seen);
      setInterval(() => {
        const { contextTime, performanceTime } = told.call(context);
        if (contextTime) seen.push({ at: performance.now(), ms: performanceTime! - contextTime * 1000 });
      }, 50);
    }
    return connect.call(this, way);
  } as typeof AudioNode.prototype.connect;
  (globalThis as any).heard = () => onsets.flatMap(({ seconds, context }) => {
    // (as the Library: by the median of what Chrome has said for some seconds)
    const lately = offsets.get(context)!.filter(({ at }) => at > performance.now() - 15_000).map(({ ms }) => ms).sort((a, b) => a - b);
    return lately.length ? [performance.timeOrigin + seconds * 1000 + lately[lately.length >> 1]!] : [];
  });
}
const heard = (page: Page): Promise<number[]> => page.evaluate(() => (globalThis as any).heard());

/** How much later than the browser's clicks the Device's are heard, in ms: the median over some seconds. */
async function apart(page: Page, device: Simulator, every: number) {
  const folder = mkdtempSync(join(tmpdir(), 'd-')), file = join(folder, 'd.wav');
  try {
    await device.record(file, true);
    const began = device.began;
    await wait(7000);
    await device.stopRecording();
    const { x, rate } = read(file), onsets: number[] = [];
    let last = -Infinity;
    x.forEach((v, i) => {
      if (Math.abs(v) < 0.02) return;
      if (i - last > rate / 5) onsets.push(began + device.recordedFrom + (1000 * i) / rate);
      last = i;
    });
    const clicks = await heard(page);
    const all = onsets.map((at) => {
      // On the FM-1 what is heard comes FIXED_LATENCY_MS before what its clock says (spippoli/strudelino#34). In the simulator it does not.
      const own = at - FIXED_LATENCY_MS, away = clicks.map((click) => own - click).sort((a, b) => Math.abs(a) - Math.abs(b))[0]!;
      return away;
    }).filter((away) => Math.abs(away) < every / 2).sort((a, b) => a - b);
    assert.ok(all.length >= 3, `${onsets.length} of the Device, ${clicks.length} of the browser`);
    if (process.env.SAY) console.log(every, all.map((x) => x.toFixed(1)).join(' '));
    return all[all.length >> 1]!;
  } finally {
    rmSync(folder, { recursive: true });
  }
}

const skipToDelay = async (t: Test) => {
  await connect(t);
  await t.press('Skip the minute');
  await t.press('Skip the rest');
  await t.press('Skip it'); // MASTER
  await t.press('Skip it'); // the sound
  await t.says(/Is the FM-1 in time/);
};

/** What the Library needs of strudel.cc, with a real audio clock: a click each second, by both, as Strudel's scheduler hands them out. Nothing is remembered from an earlier visit. */
const STRUDEL = `<!doctype html><button>play</button><script type="module">
  const context = new AudioContext();
  const lines = [];
  globalThis.Pattern = class Pattern {
    onSchedule(play) { lines.push(play); return this; }
    withHap() { return this; }
    withState() { return this; }
    queryArc() { return []; }
  };
  globalThis.Hap = class Hap { setContext() { return this; } };
  globalThis.logger = () => {};
  globalThis.getAudioContext = () => context;
  let offset, asked;
  globalThis.getClockBridge = () => ({ getPerformanceTime(seconds) { // (as Strudel's: it follows Chrome's answers over ten seconds, and jumps where they are far off)
    const { contextTime, performanceTime } = context.getOutputTimestamp();
    const now = performanceTime - contextTime * 1000;
    offset = offset === undefined || Math.abs(now - offset) > 20 ? now : now + (offset - now) * Math.exp((asked - performanceTime) / 10000);
    asked = performanceTime;
    return seconds * 1000 + offset;
  } });
  globalThis.applyGainCurve = (level) => level;
  globalThis.registerControl = () => ({});
  globalThis.strudelMirror = { repl: {
    scheduler: { setPattern() {}, setStarted() {}, now: () => 0, cps: 1 }, state: {},
    async evaluate(code) { (0, eval)(code); this.scheduler.setPattern(this.scheduler.pattern = {}); },
  } };
  await import('/strudelino.js');
  new Pattern().lino();
  const click = context.createBuffer(1, 960, context.sampleRate);
  click.getChannelData(0).forEach((_, i, x) => (x[i] = 0.5 * Math.sin(i / 3) * Math.exp(-i / 200)));
  let next = 1;
  document.querySelector('button').onclick = async () => {
    await context.resume();
    await strudelMirror.repl.evaluate('');
    setInterval(() => {
      for (; next < context.currentTime + 0.3; next += 1) {
        if (next < context.currentTime + 0.1) continue;
        const source = new AudioBufferSourceNode(context, { buffer: click });
        source.connect(context.destination);
        source.start(next);
        for (const play of lines) play({ value: { s: 'rim' }, duration: 0.5 }, next, 1);
      }
    }, 100);
  };
</script>`;

/** The Library on that page, with the firmware in another simulator. */
async function strudel(hidden: number, run: (page: Page, device: Simulator) => Promise<void>) {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../../library/src/index.ts', import.meta.url))], bundle: true, write: false, format: 'esm', target: 'es2022', define: { LIBRARY_VERSION: '"0.0.0"' },
  });
  const device = new Simulator(), context = await browser.newContext(), page = await context.newPage();
  device.exact = true;
  try {
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url === 'https://strudel.test/') return route.fulfill({ body: STRUDEL, contentType: 'text/html' });
      return url.endsWith('/strudelino.js') ? route.fulfill({ body: outputFiles[0]!.text, contentType: 'text/javascript' }) : route.abort();
    });
    await page.addInitScript(delayed, hidden);
    await device.attach(page);
    await page.goto('https://strudel.test/');
    await page.waitForFunction(() => 'lino' in globalThis);
    await page.click('button');
    await run(page, device);
  } finally {
    await device.stop();
    await context.close();
  }
}

describe('a delay that was put in on purpose', { concurrency: 2 }, () => {
  for (const hidden of [180, -60]) {
    test(`${Math.abs(hidden)} ms ${hidden > 0 ? 'late' : 'early'}: a robot finds it, and with the line that the page gives the Library is in time`, async () => {
      let line = '', found = () => {};
      const lineIsThere = new Promise<void>((resolve) => (found = resolve));
      const page = withDevice(async (t) => {
        await skipToDelay(t);
        await t.page.getByLabel('The sound of the computer comes out of').selectOption('Bluetooth');
        await t.press('Start the clicks');
        await t.says(/^Two clicks/, 80_000);
        await wait(1500);
        const before = await apart(t.page, t.device, EVERY_MS);
        assert.ok(Math.abs(before + hidden) < CLOSE_MS, `${before} ms apart before, for ${hidden}`);
        const slider = t.page.getByLabel('The FM-1 plays');
        await slider.fill(String(Math.round(-before)));
        await wait(2500);
        const after = await apart(t.page, t.device, EVERY_MS);
        assert.ok(Math.abs(after) < CLOSE_MS, `${after} ms apart after`);
        await t.press('They are one');
        await t.says(hidden > 0 ? /has to play 1[789]\d ms later/ : /has to play [4-7]\d ms earlier/);
        line = (await t.page.locator('#code').textContent())!;
        assert.match(line, /^lino\.latencyMs\(-?\d+\)$/);
        const r = await t.report();
        assert.equal(`lino.latencyMs(${parseInt(r.delay!)})`, line);
        assert.equal(r['audio output'], 'Bluetooth');
        assert.match(r['browser sound']!, /^\d+ Hz, base latency [\d.]+ ms, output latency [\d.]+ ms$/);
      }, { script: { run: delayed, with: hidden }, bypassCSP: true });
      void page.finally(found).catch(() => {});
      const library = strudel(hidden, async (own, device) => {
        await lineIsThere;
        if (!line) return; // (the page failed, and says why)
        const before = await apart(own, device, 1000);
        assert.ok(Math.abs(before + hidden) < CLOSE_MS, `without the line: ${before} ms apart, for ${hidden}`);
        await own.evaluate((code) => (globalThis as any).strudelMirror.repl.evaluate(code), line);
        await wait(2500);
        const after = await apart(own, device, 1000);
        assert.ok(Math.abs(after) < CLOSE_MS, `with ${line}: ${after} ms apart`);
      });
      await Promise.all([page, library]);
    });
  }
});
