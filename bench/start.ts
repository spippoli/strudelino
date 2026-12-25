// SPDX-License-Identifier: AGPL-3.0-or-later
// The first seconds after play on the real FM-1 (issue 81): the built Library on the live strudel.cc, in a Chrome
// window, with every clock logged. Needs what strudel.ts needs. It plays through the computer's speakers and the FM-1,
// and installs nothing.
//
//   node bench/start.ts OUT [--runs N] [--secs S] [--heavy] [--silent] [--wait S]
//
// Each run is a fresh Chrome, which keeps from the run before what the page remembers: the first run has no output delay to
// start from (library/src/output.ts), the others do. In each, a click in the browser on each beat and a short sawtooth on
// the Device a third of a second later, recorded by the computer's default microphone from before play into OUT/start-*.wav, with the clocks
// in OUT/start-*.json. It prints the worst error of each part by seconds after play: library/tests/clocks.ts.
//
// --runs N   how many runs (default 3). --secs S: how long each plays (default 90, at least 60)
// --heavy    adds a heavy pattern, quiet, with visuals
// --silent   nothing plays in the browser: Chrome changes its audio clock after 30 s of silence. Nothing is recorded
// --wait S   plays S seconds after the click that starts Chrome's audio (default 0)
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PORT_NAME } from '../library/src/device.ts';
import { type Log, separate, table, watch } from '../library/tests/clocks.ts';

const library = new URL('../library/', import.meta.url);
const { chromium } = createRequire(new URL('package.json', library))('playwright-core') as typeof import('playwright-core');

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: 'string', default: '3' }, secs: { type: 'string', default: '90' }, wait: { type: 'string', default: '0' },
    heavy: { type: 'boolean' }, silent: { type: 'boolean' },
  },
});
const [out] = positionals;
const runs = Number(values.runs), secs = Number(values.secs), before = Number(values.wait);
if (!out || !(Number.isInteger(runs) && runs > 0) || !(secs >= 60) || !(before >= 0) || (values.heavy && values.silent)) {
  console.error('usage: node bench/start.ts OUT [--runs N] [--secs S, at least 60] [--heavy | --silent] [--wait S]');
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const FILE = fileURLToPath(new URL('dist/strudelino.min.js', library));
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0'; // answered with FILE: nothing is asked to jsDelivr
// as in strudel.ts: its delay and clicks patterns, and its heavy page
const CLICK = '$: s("white ~ ~").attack(0).decay(.006).sustain(0).hpf(3000)\n$: note("~ c7 ~").s("sawtooth").clip(.05).drift(0).lino()';
const SILENT = '$: note("a5*8").s("sawtooth").clip(.5).drift(0).lino()';
const HEAVY = `
$: note("<[c2 c3 c2 eb2] [g1 g2 bb1 c2]>*4").s('supersaw').unison(7).lpf(sine.range(300,4000).slow(8)).room(.5).delay(.4).gain(.0001)._scope()
$: note("<[c4,eb4,g4,bb4] [ab3,c4,eb4,g4]>*2").s('supersaw').lpf(1200).release(.8).room(.8).gain(.0001)._pianoroll()`;
const code = `await import('${ADDRESS}')\nsetcps(1)\n${values.silent ? SILENT : CLICK}${values.heavy ? HEAVY : ''}`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let kept: Awaited<ReturnType<import('playwright-core').BrowserContext['storageState']>> | undefined; // what the page keeps in the browser
for (let run = 1; run <= runs; run++) {
  const kind = values.heavy ? 'heavy' : values.silent ? 'silent' : 'idle';
  const name = join(out, `start-${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  try {
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: null, storageState: kept });
    await context.grantPermissions(['midi', 'midi-sysex'], { origin: 'https://strudel.cc' });
    await context.route(`${ADDRESS}**`, (route) =>
      route.fulfill({ path: FILE, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }),
    );
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log('page error:', e.message));
    await page.goto('https://strudel.cc/');
    await page.waitForFunction(() => (globalThis as any).strudelMirror && (globalThis as any).Pattern);
    await page.evaluate(watch, PORT_NAME);
    await page.evaluate((c) => (globalThis as any).strudelMirror.setCode(c), code);
    const recorder = values.silent ? undefined : spawn(
      'parecord', ['--device=@DEFAULT_SOURCE@', '--rate=48000', '--channels=2', '--format=s16le', '--file-format=wav', `${name}.wav`],
      { stdio: 'inherit' },
    );
    recorder?.on('error', (e) => console.error(`cannot record: ${e.message}`));
    const ended = recorder && new Promise((resolve) => recorder.on('close', resolve));
    await page.click('.cm-content'); // Chrome's audio starts with a click
    await wait(before * 1000);
    const from = await page.evaluate(() => performance.now());
    await page.keyboard.press('Control+Enter');
    console.log(`run ${run} of ${runs}: playing for ${secs} s`);
    await wait(secs * 1000);
    recorder?.kill('SIGINT');
    await ended; // the WAV is whole only when the recorder has ended
    const log = await page.evaluate(() => (globalThis as any).strudelinoClocks as Log);
    await page.keyboard.press('Control+.');
    kept = await context.storageState();
    await wait(500);
    writeFileSync(`${name}.json`, JSON.stringify({ from, code, ...log }));
    console.log(`${name}.json`);
    for (const [at, line] of log.said) if (/ClockBridge|\[lino\]/.test(line)) console.log(`  ${((at - from) / 1000).toFixed(1)} s ${line}`);
    try {
      console.log(table(separate(log, from)));
    } catch (e) {
      console.log(`nothing to separate: ${(e as Error).message}. Is the FM-1 connected, and does it run Strudelino?`);
    }
  } finally {
    await browser.close();
  }
}
