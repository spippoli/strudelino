// SPDX-License-Identifier: AGPL-3.0-or-later
// The built Library on the live strudel.cc, in a Chrome window, playing the real FM-1 over Web MIDI: the checks of
// bench/README.md. Needs the network, `npm ci` and `npm run build` in library/, and the FM-1 on USB.
//
//   node bench/strudel.ts MODE OUT [--secs S] [--heavy] [--latency MS] [--tabs 2]
//
// MODE
//   play     a bass line, to listen to. Stays open until the window is closed
//   clicks   a short sawtooth every 125 ms, recorded from the FM-1's USB audio into OUT/clicks-*.wav
//   delay    a click in the browser on each beat and a short sawtooth on the Device a third of a second later,
//            recorded by the computer's default microphone into OUT/delay-*.wav
//   hang     notes 8 s long, until the window is closed: stop, close the tab or pull the cable, and listen
//   stops    the bass line, stopped and played again for S seconds, with stops of 1, 5 and 7 s and of random lengths
// --secs S   how long clicks and delay record, and stops goes on (default 60). --heavy adds a heavy pattern, quiet, with visuals.
// --latency  adds lino.latencyMs(MS) to the code.
// --tabs 2   with play or hang: a second tab plays the same code 15 s after the first, and takes the Device from it.
//            Each line of the log says which tab it comes from.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const library = new URL('../library/', import.meta.url);
const { chromium } = createRequire(new URL('package.json', library))('playwright-core') as typeof import('playwright-core');

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    secs: { type: 'string', default: '60' }, heavy: { type: 'boolean' }, latency: { type: 'string' }, tabs: { type: 'string', default: '1' },
  },
});
const [mode, out] = positionals;
const MODES = ['play', 'clicks', 'delay', 'hang', 'stops'];
if (!mode || !MODES.includes(mode) || !out) {
  console.error(`usage: node bench/strudel.ts ${MODES.join('|')} OUT [--secs S] [--heavy] [--latency MS] [--tabs 2]`);
  process.exit(2);
}
const secs = Number(values.secs);
if (!(secs > 0)) {
  console.error(`--secs takes a number of seconds above 0: ${values.secs} is not one`);
  process.exit(2);
}
const tabs = Number(values.tabs);
if (tabs !== 1 && !(tabs === 2 && (mode === 'play' || mode === 'hang'))) {
  console.error(`--tabs takes 1, or 2 with play or hang: ${values.tabs} is not one`);
  process.exit(2);
}
mkdirSync(out, { recursive: true });

const FILE = fileURLToPath(new URL('dist/strudelino.min.js', library));
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0'; // answered with FILE: nothing is asked to jsDelivr
/** what the browser plays, very quietly, with visuals: the "heavy page" of the prototype of issue 21 */
const HEAVY = `
$: note("<[c2 c3 c2 eb2] [g1 g2 bb1 c2]>*4").s('supersaw').unison(7).lpf(sine.range(300,4000).slow(8)).room(.5).delay(.4).gain(.0001)._scope()
$: note("<[c4,eb4,g4,bb4] [ab3,c4,eb4,g4]>*2").s('supersaw').lpf(1200).release(.8).room(.8).gain(.0001)._pianoroll()`;
const PATTERNS: Record<string, string> = {
  play: `$: note("<a1 a1 c2 g1>*2 [~ a2] e2 a1").s("sawtooth").lino()`,
  // a5 every 125 ms, 62.5 ms long: silence between them, so that each start is plain in the recording
  clicks: `setcps(1)\n$: note("a5*8").s("sawtooth").clip(.5).drift(0).lino()`,
  // one cycle a second: the browser's click on the beat, the Device's c7 a third later, both short and bright
  delay: `setcps(1)\n$: s("white ~ ~").attack(0).decay(.006).sustain(0).hpf(3000)\n$: note("~ c7 ~").s("sawtooth").clip(.05).drift(0).lino()`,
  hang: `$: note("<a2 e2>").slow(4).s("sawtooth").lino()`, // 8 s each: a release on stop is plain
};
PATTERNS.stops = PATTERNS.play!;
const code =
  `await import('${ADDRESS}')\n` +
  (values.latency !== undefined ? `lino.latencyMs(${Number(values.latency)})\n` : '') +
  PATTERNS[mode] +
  (values.heavy ? HEAVY : '');
const name = `${mode}-${values.heavy ? 'heavy' : 'idle'}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ serviceWorkers: 'block', viewport: null });
await context.grantPermissions(['midi', 'midi-sysex'], { origin: 'https://strudel.cc' });
await context.route(`${ADDRESS}**`, (route) =>
  route.fulfill({ path: FILE, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }),
);
await context.exposeFunction('benchLog', (tab: number, line: string) =>
  console.log(`${new Date().toISOString().slice(11, 23)}${tabs > 1 ? ` [tab ${tab}]` : ''} ${line}`));

/** A tab of strudel.cc that plays the code, numbered from 1. */
async function open(tab: number) {
  const page = await context.newPage();
  await page.addInitScript((n) =>
    document.addEventListener('strudel.log', (e) => (globalThis as any).benchLog(n, (e as CustomEvent).detail.message)), tab);
  page.on('pageerror', (e) => console.log(`page error${tabs > 1 ? ` [tab ${tab}]` : ''}:`, e.message));
  await page.goto('https://strudel.cc/');
  await page.waitForFunction(() => (globalThis as any).strudelMirror && (globalThis as any).Pattern);
  await page.click('.cm-content'); // Chrome allows sound only after a click
  await page.evaluate((c) => (globalThis as any).strudelMirror.setCode(c), code);
  await page.keyboard.press('Control+Enter');
  return page;
}

const page = await open(1);
console.log(`${mode}: playing\n${code}`);

if (mode === 'play' || mode === 'hang') {
  if (tabs === 2) {
    await wait(15_000);
    await open(2);
    console.log('tab 2: playing, and has taken the Device');
  }
  console.log('Close the first tab or the window to end.');
  await new Promise((resolve) => (page.on('close', resolve), browser.on('disconnected', resolve)));
  await wait(1000); // what the page said on its way out reaches the log
  await browser.close();
  process.exit(0);
}

if (mode === 'stops') {
  const end = Date.now() + secs * 1000;
  let stops = 0;
  for (; Date.now() < end; stops++) {
    await wait(1000 + Math.random() * 1000); // (a stop at any point between two of the Device's questions)
    const ms = [1000, 5000, 7000, 200 + Math.random() * 10_000][stops % 4]!;
    console.log(`${new Date().toISOString().slice(11, 23)} stop ${stops + 1}, ${Math.round(ms)} ms`);
    await page.keyboard.press('Control+.');
    await wait(ms);
    await page.keyboard.press('Control+Enter');
  }
  await wait(2000);
  await browser.close();
  console.log(`done: ${stops} stops`);
  process.exit(0);
}

// Strudel's own estimate of Chrome's output delay takes 10 to 30 s to settle (issue 34): recording starts after it.
await wait(mode === 'delay' ? 30_000 : 5_000);
const file = join(out, `${name}.wav`);
const recorder =
  mode === 'clicks'
    ? spawn('arecord', ['-q', '-D', 'hw:CARD=FM1,DEV=0', '-f', 'S16_LE', '-r', '44100', '-c', '2', file], { stdio: 'inherit' })
    : spawn('parecord', ['--device=@DEFAULT_SOURCE@', '--rate=48000', '--channels=2', '--format=s16le', '--file-format=wav', file], {
        stdio: 'inherit',
      });
const ended = new Promise((resolve) => recorder.on('close', resolve));
recorder.on('error', async (e) => {
  console.error(`cannot record: ${e.message}`);
  await browser.close();
  process.exit(1);
});
console.log(`recording ${secs} s into ${file}`);
await wait(secs * 1000);
recorder.kill('SIGINT');
await ended; // the WAV is whole only when the recorder has ended
await page.keyboard.press('Control+.');
await wait(500);
await browser.close();
console.log(`done: ${file}`);
