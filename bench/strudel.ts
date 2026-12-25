// SPDX-License-Identifier: AGPL-3.0-or-later
// The built Library on the live strudel.cc, in a Chrome window, playing the real FM-1 over Web MIDI: the checks of
// bench/README.md. Needs the network, `npm ci` and `npm run build` in library/, and the FM-1 on USB.
//
//   node bench/strudel.ts MODE OUT [--secs S] [--heavy] [--dense] [--latency MS] [--tabs 2]
//
// MODE
//   play     a bass line, to listen to. Stays open until the window is closed
//   clicks   a short sawtooth every 125 ms, recorded from the FM-1's USB audio into OUT/clicks-*.wav
//   delay    a click in the browser on each beat and a short sawtooth on the Device a third of a second later,
//            recorded by the computer's default microphone into OUT/delay-*.wav
//   hang     notes 8 s long, until the window is closed: stop, close the tab or pull the cable, and listen
//   acid     an acid line with acidenv, and
//   gate     a supersaw chord with trancegate: to listen to, one cycle in the browser and one on the Device. Both controls are of
//            Switch Angel's prebake, which each run downloads from its own page
//   song     a dense song on four Parts and drums, with everything on and more than the Device has room for: to listen to while bench/tell.py moves a switch
//   levels   acid, then gate, in the browser and on the Device together, S seconds each: the FM-1's USB audio goes into
//            OUT/levels-*-device.wav and what the computer plays into OUT/levels-*-browser.wav
//   stops    the bass line, stopped and played again for S seconds, with stops of 1, 5 and 7 s and of random lengths
// --secs S   how long clicks and delay record, and stops goes on (default 60). --heavy adds a heavy pattern, quiet, with visuals.
// --dense    with clicks: the dense song under them, on the right side only and very quiet, so that the left one has only the clicks.
//            Without its lead: with a Part of their own, the clicks never make way for its notes.
// --block     with acid and gate: another Block, without .lino(), to hear in the same way.
// --latency  adds lino.latencyMs(MS) to the code.
// --tabs 2   with play or hang: a second tab plays the same code 15 s after the first, and takes the Device from it.
//            Each line of the log says which tab it comes from.
// --sim      with play, song and clicks: the simulator instead of the FM-1 (`make simulator` in firmware/), and Chrome without its window,
//            to try this script. What the Device plays goes into OUT, and play and song end after S seconds.
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';

const library = new URL('../library/', import.meta.url);
const { chromium } = createRequire(new URL('package.json', library))('playwright-core') as typeof import('playwright-core');

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    secs: { type: 'string', default: '60' }, heavy: { type: 'boolean' }, dense: { type: 'boolean' }, latency: { type: 'string' }, block: { type: 'string' }, tabs: { type: 'string', default: '1' }, sim: { type: 'boolean' },
  },
});
const [mode, out] = positionals;
const MODES = ['play', 'clicks', 'delay', 'hang', 'stops', 'acid', 'gate', 'song', 'levels'];
if (!mode || !MODES.includes(mode) || !out) {
  console.error(`usage: node bench/strudel.ts ${MODES.join('|')} OUT [--secs S] [--heavy] [--dense] [--latency MS] [--tabs 2]`);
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
if (values.sim && (!['play', 'song', 'clicks'].includes(mode) || tabs === 2)) {
  console.error('--sim takes play, song or clicks, with one tab');
  process.exit(2);
}
mkdirSync(out, { recursive: true });
/** the firmware in the simulator, in place of the FM-1 */
const simulated = values.sim ? new (await import('../library/tests/simulator.ts')).Simulator() : undefined;

const FILE = fileURLToPath(new URL('dist/strudelino.min.js', library));
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0'; // answered with FILE: nothing is asked to jsDelivr
/** what the browser plays, very quietly, with visuals: the "heavy page" of the prototype of issue 21 */
const HEAVY = `
$: note("<[c2 c3 c2 eb2] [g1 g2 bb1 c2]>*4").s('supersaw').unison(7).lpf(sine.range(300,4000).slow(8)).room(.5).delay(.4).gain(.0001)._scope()
$: note("<[c4,eb4,g4,bb4] [ab3,c4,eb4,g4]>*2").s('supersaw').lpf(1200).release(.8).room(.8).gain(.0001)._pianoroll()`;
const PATTERNS: Record<string, string> = {
  play: `$: note("<a1 a1 c2 g1>*2 [~ a2] e2 a1").s("sawtooth").lino()`,
  // a5 every 125 ms, 62.5 ms long: silence between them, so that each start is plain in the recording. Hardly heard, as it goes on
  // for minutes: the USB recording has no noise, and analyse.py needs little of it
  clicks: `setcps(1)\nclicks: note("a5*8").s("sawtooth").clip(.5).drift(0).postgain(.05).lino()`,
  // one cycle a second: the browser's click on the beat, the Device's c7 a third later, both short and bright
  delay: `setcps(1)\n$: s("white ~ ~").attack(0).decay(.006).sustain(0).hpf(3000)\n$: note("~ c7 ~").s("sawtooth").clip(.05).drift(0).lino()`,
  hang: `$: note("<a2 e2>").slow(4).s("sawtooth").lino()`, // 8 s each: a release on stop is plain
};
PATTERNS.stops = PATTERNS.play!;
/** four Parts and drums, with FM, both effects, fuzz and ducking, and more notes than fit: the released ones make way all the time.
 * to: more controls for each */
const dense = (to = '') => `
chords: note("<[a2,c3,e3,g3] [f2,a2,c3,e3]>*4").s("supersaw").lpf(1800).release(.4).gain(.3).orbit(2).delay(.3).room(.4)${to}.lino()
bass: note("a1*8 a2*8").s("sawtooth").lpf(sine.range(300,2500).slow(4)).lpq(6).release(.2).gain(.5).fuzz(.6)${to}.lino()
bells: note("<[a3,e4] [f3,c4]>*8").s("sine").fm(2).fmh(3.5).hpf(400).release(.6).gain(.2).delay(.4).room(.3)${to}.lino()
lead: note("a4 c5 e5 g4 a5 e5 c5 e4".fast(2)).s("supersaw").lpf(4000).release(.8).gain(.25).distort(.5)${to}.lino()
drums: s("bd*4, [~ cp]*2, hh*8, [~ oh]*4").room(.1).duckorbit(2).duckattack(.2).duckdepth(.8)${to}.lino()`;
PATTERNS.song = dense().trim();
if (values.dense) PATTERNS.clicks = PATTERNS.clicks!.replace('.lino()', '.pan(0).lino()') + dense('.pan(1).postgain(.003)').replace(/\nlead: .*/, ''); // (silent: it costs the same)
/** with the controls of the prebake. MASTER at its top: the Device's level is then the one of its USB audio */
const PREBAKED = {
  acid: `n("<0 0 7 0 3 0 0 10>*16").scale("a1:minor").s("sawtooth").acidenv(sine.range(.2, .8).slow(8))`,
  gate: `note("<[a2,c3,e3,g3] [f2,a2,c3,e3]>").s("supersaw").lpf(1800).release(.2).gain(.4).trancegate(1.5, 45, 1)`,
};
for (const [name, own] of Object.entries(PREBAKED)) {
  const block = values.block ?? own;
  PATTERNS[name] = `$: ${block}.mask("<1 0>")\n$: ${block}.mask("<0 1>").lino()`;
}
PATTERNS.levels = `$: ${PREBAKED.acid}\n$: ${PREBAKED.acid}.lino()`;
const PREBAKE = 'https://raw.githubusercontent.com/switchangel/strudel-scripts/main/prebake.strudel'; // (it has no licence: never keep it here)
let prebake = '';
if (mode in PREBAKED || mode === 'levels') {
  const response = await fetch(PREBAKE);
  if (!response.ok) throw new Error(`${PREBAKE}: ${response.status}`);
  prebake = await response.text();
}
const code =
  `await import('${ADDRESS}')\n` +
  (values.latency !== undefined ? `lino.latencyMs(${Number(values.latency)})\n` : '') +
  PATTERNS[mode] +
  (values.heavy ? HEAVY : '');
const name = `${mode}-${values.heavy ? 'heavy' : 'idle'}${values.dense ? '-dense' : ''}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await chromium.launch({ channel: 'chrome', headless: !!simulated, args: ['--autoplay-policy=no-user-gesture-required', ...(simulated ? ['--mute-audio'] : [])] });
const context = await browser.newContext({ serviceWorkers: 'block', viewport: null });
await context.grantPermissions(['midi', 'midi-sysex'], { origin: 'https://strudel.cc' });
await context.route(`${ADDRESS}**`, (route) =>
  route.fulfill({ path: FILE, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }),
);
await context.exposeFunction('benchLog', (tab: number, line: string) =>
  console.log(`${new Date().toISOString().slice(11, 23)}${tabs > 1 ? ` [tab ${tab}]` : ''} ${line}`));

async function play(page: Page, text: string) {
  await page.evaluate((c) => (globalThis as any).strudelMirror.setCode(c), text);
  await page.keyboard.press('Control+Enter');
}

/** A tab of strudel.cc that plays the code, numbered from 1. */
async function open(tab: number) {
  const page = await context.newPage();
  await simulated?.attach(page);
  await page.addInitScript((n) =>
    document.addEventListener('strudel.log', (e) => (globalThis as any).benchLog(n, (e as CustomEvent).detail.message)), tab);
  page.on('pageerror', (e) => console.log(`page error${tabs > 1 ? ` [tab ${tab}]` : ''}:`, e.message));
  await page.goto('https://strudel.cc/');
  await page.waitForFunction(() => (globalThis as any).strudelMirror && (globalThis as any).Pattern);
  await page.click('.cm-content'); // Chrome allows sound only after a click
  if (prebake) {
    // as its page says: loaded in the editor. What it registers stays until the page is closed
    const missing = await page.evaluate(async (c) => {
      const { repl } = (globalThis as any).strudelMirror;
      await repl.evaluate(`${c}\nsilence`, false);
      return repl.state.evalError?.message ?? ['acidenv', 'trancegate'].filter((n) => !(n in (globalThis as any).Pattern.prototype)).join();
    }, prebake);
    if (missing) throw new Error(`the prebake did not load: ${missing}`);
  }
  await play(page, code);
  return page;
}

const page = await open(1);
console.log(`${mode}: playing\n${code}`);

if (simulated) {
  await wait(5000);
  const [file, short] = [join(out, `${name}.wav`), join(mkdtempSync(join(tmpdir(), 'bench-')), 'a.wav')]; // (it takes 63 letters)
  await simulated.record(short);
  await wait(secs * 1000);
  await simulated.stopRecording();
  await page.keyboard.press('Control+.');
  await wait(500);
  await browser.close();
  await simulated.stop();
  copyFileSync(short, file);
  rmSync(dirname(short), { recursive: true });
  console.log(`done: ${file}`);
  process.exit(0);
}

if (['play', 'hang', 'song', 'acid', 'gate'].includes(mode)) {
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

const fromDevice = (to: string) =>
  spawn('arecord', ['-q', '-D', 'hw:CARD=FM1,DEV=0', '-f', 'S16_LE', '-r', '44100', '-c', '2', to], { stdio: 'inherit' });
const fromComputer = (source: string, to: string) =>
  spawn('parecord', [`--device=${source}`, '--rate=48000', '--channels=2', '--format=s16le', '--file-format=wav', to], { stdio: 'inherit' });

if (mode === 'levels') {
  for (const [of, block] of Object.entries(PREBAKED)) {
    await play(page, code.replaceAll(PREBAKED.acid, block));
    await wait(8000);
    const recorders = [fromDevice(join(out, `levels-${of}-device.wav`)), fromComputer('@DEFAULT_MONITOR@', join(out, `levels-${of}-browser.wav`))];
    const closed = recorders.map((r) => new Promise((resolve, reject) => (r.on('close', resolve), r.on('error', reject))));
    console.log(`${of}: recording ${secs} s`);
    await wait(secs * 1000);
    for (const r of recorders) r.kill('SIGINT');
    await Promise.all(closed);
  }
  await page.keyboard.press('Control+.');
  await wait(500);
  await browser.close();
  console.log(`done: python bench/analyse.py levels ${out}`);
  process.exit(0);
}

// Strudel's own estimate of Chrome's output delay takes 10 to 30 s to settle (issue 34): recording starts after it.
await wait(mode === 'delay' ? 30_000 : 5_000);
const file = join(out, `${name}.wav`);
const recorder = mode === 'clicks' ? fromDevice(file) : fromComputer('@DEFAULT_SOURCE@', file);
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
