// SPDX-License-Identifier: AGPL-3.0-or-later
// From the live https://strudel.cc to the Device: the built Library on the real page, in a muted Chrome, and the real
// firmware in the simulator as the Device on its Web MIDI (simulator.ts). What the Device plays is recorded, and what
// the page sends it is read from the traffic. Needs the network, a build, and `make setup simulator` in firmware/.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import { CONTROLS as CONTROL_IDS, KINDS, note, SOUNDS } from '../src/protocol.ts';
import { readBundle } from './fake-device.ts';
import { guideSounds, read, WHOLE, written } from './guide-sounds.ts';
import * as recording from './recording.ts';
import { Simulator } from './simulator.ts';
import { listen, published } from './strudel-page.ts';

const FILE = fileURLToPath(new URL('../dist/strudelino.min.js', import.meta.url));
// The address looks like the users' one, but the browser gets FILE: nothing is asked to jsDelivr.
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0';
const LOAD = `await import('${ADDRESS}')\n`;
/** notes a second apart at Strudel's 0.5 cycles a second, each 0.5 s long */
const PATTERN = 'note("a1 a2").s("sawtooth").clip(.5).velocity("1 .5").drift(0).lino()';
/** a note every 125 ms, each up to the next: the Device always sounds, and always has a note waiting */
const STREAM = 'note("a1*16").s("sawtooth").lino()';
const TICKS_PER_MS = 4;
/**
 * How far a note's time may jump in the simulator. Its time follows the wall in steps of up to 50 ms when the tests
 * are busy, so that the Device's clock really moves by a few ms against the page's, more rarely by 20.
 */
const JUMP_MS = 30;

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until<T>(what: string, check: () => Promise<T | undefined | false>, ms = 15_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const result = await check();
    if (result) return result;
    assert.ok(Date.now() < deadline, `waited ${ms} ms for ${what}`);
    await wait(100);
  }
}

/** strudel.cc with the Device on its Web MIDI. `downloadMs`: how long the Library takes to arrive. */
async function strudel(device: Simulator, downloadMs = 0) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(`${ADDRESS}**`, async (route) => {
    await wait(downloadMs);
    await route.fulfill({ path: FILE, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } });
  });
  await published(page, []);
  await page.addInitScript(() => {
    const log: string[] = ((globalThis as any).lino_log = []);
    document.addEventListener('strudel.log', (e) => log.push((e as CustomEvent).detail.message));
  });
  await page.addInitScript(listen);
  const index = await device.attach(page);
  await page.goto('https://strudel.cc/');
  await page.waitForFunction(() => (globalThis as any).strudelMirror && (globalThis as any).Pattern);
  await page.click('.cm-content'); // Chrome allows sound only after a click
  const log = () => page.evaluate(() => (globalThis as any).lino_log as string[]);
  return {
    page,
    index,
    errors,
    log,
    /** puts the code in the editor and presses Ctrl+Enter, `times` times, without waiting for the evaluations */
    async press(code: string, times = 1) {
      await page.evaluate((c) => (globalThis as any).strudelMirror.setCode(c), code);
      for (let i = 0; i < times; i++) {
        if (i) await wait(300);
        await page.keyboard.press('Control+Enter');
      }
    },
    /** evaluates as the user does, and waits for Strudel to end the evaluation */
    async evaluate(code: string) {
      await this.press(code);
      await until('the evaluation', () => page.evaluate(() => !(globalThis as any).strudelMirror.repl.state.pending));
    },
    stop: () => page.keyboard.press('Control+.'),
    evalError: () => page.evaluate(() => (globalThis as any).strudelMirror.repl.state.evalError?.message as string | undefined),
    connected: () => until('the connection', async () => (await log()).some((line) => line.startsWith('[lino] Connected'))),
    /** our messages that say something went wrong */
    problems: async () => (await log()).filter((line) => /^\[lino\].*(no sound|not a note|does not play|plays at most|supersaw only|takes a number|gain curve|setGainCurve|No Part|Too many|missing|Missing|never|late|damaged)/.test(line)),
  };
}

/** A note the page sent, with its whole Device time in ticks: the traffic's time of sending tells the wraps. */
interface Sent {
  sentAt: number;
  time: number;
  pitch: number;
  /** its number in the protocol */
  sound: number;
  part: number;
  duration: number;
  /** the bytes of its controls */
  controls: number[];
}

function sent(device: Simulator, from: number, since = 0): Sent[] {
  return device.traffic
    .filter((t) => t.from === from && t.at >= since && t.data[0] === 0xf0 && t.data[3] === 0x10)
    .flatMap((t) => readBundle(t.data).notes.map((n) => {
      const now = t.at * TICKS_PER_MS;
      return { sentAt: t.at, time: now + ((((n.time - now) % 16384) + 16384) % 16384), pitch: n.pitch / 128, sound: n.sound, part: n.part, duration: n.duration, controls: n.controls };
    }));
}

/** The duck records the page sent, each with its whole Device time, as `sent`. */
function ducked(device: Simulator, from: number, since = 0) {
  return device.traffic
    .filter((t) => t.from === from && t.at >= since && t.data[0] === 0xf0 && t.data[3] === 0x10)
    .flatMap((t) => readBundle(t.data).ducks.map((d) => {
      const now = t.at * TICKS_PER_MS;
      return { ...d, sentAt: t.at, time: now + ((((d.time - now) % 16384) + 16384) % 16384) };
    }));
}

/** The simulator's time of the first message of `type` from page `from`. */
const when = (device: Simulator, from: number, check: (data: number[]) => boolean) =>
  device.traffic.find((t) => t.from === from && check(t.data))?.at;
const release = (data: number[]) => data[0] === 0xf0 && data[3] === 0x10 && readBundle(data).releases > 0;

/** The Device's sound in the recording: the sounding stretches, in ms of the simulator's time. */
function sounding(file: string, from: number) {
  const r = recording.read(file);
  return recording.notes(r).map((n) => ({ start: from + (n.start * 1000) / r.rate, end: from + (n.end * 1000) / r.rate }));
}

function scratch() {
  return join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'played.wav');
}

test(`${PATTERN} on strudel.cc plays on the Device at its time, with its pitch, length and level`, async () => {
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(LOAD + PATTERN);
    await s.connected();
    await wait(2000); // (Strudel's own clock settles)
    await device.record(file);
    await wait(8000);
    await device.stopRecording();
    await s.stop();
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
    recording.played(recording.read(file), 6);
  } finally {
    await device.stop();
  }
});

const SLOW = 'note("a2 a2").s("sawtooth").clip(.4).attack(.1).release(.3).pan(.2).lino()';
test(`${SLOW} on strudel.cc sounds on the Device as written`, async () => {
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(LOAD + SLOW);
    await s.connected();
    await wait(2000);
    await device.record(file);
    await wait(5000);
    await device.stopRecording();
    await s.stop();
    assert.ok(recording.slowAndLeft(file, 400) >= 3);
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

/** The bytes of controls, in the order the Library sends them. */
const bytes = (controls: Record<string, number>) =>
  note({ part: 1, time: 0, sound: 'sawtooth', pitch: 0, duration: 0, controls }).slice(3 + 8);
const envelope = (attack: number, decay: number, sustain: number, release: number) => ({ attack, decay, sustain, release });
const filter = (lpenv: number, lpattack: number, lpdecay: number, lpsustain: number, lprelease: number) =>
  ({ lpenv, lpattack, lpdecay, lpsustain, lprelease });
const A2 = 'note("a2*8").s("sawtooth")';
// [the code after the import line, the controls that every note carries, the messages of one evaluation]
const CONTROLS: [string, Record<string, number>, string[]?][] = [
  [`${A2}.lino()`, {}],
  [`${A2}.release(.2).lino()`, envelope(0.001, 0.001, 1, 0.2)],
  [`${A2}.att(.02).dec(.1).sus(.3).rel(.2).lino()`, envelope(0.02, 0.1, 0.3, 0.2)],
  [`${A2}.adsr(".02:.1:.5:.2").lino()`, envelope(0.02, 0.1, 0.5, 0.2)],
  [`${A2}.adsr(".02:.1").lino()`, envelope(0.02, 0.1, 0.001, 0.01)],
  [`${A2}.ad(".02:.1").lino()`, envelope(0.02, 0.1, 0.001, 0.01)],
  [`${A2}.ds(".1:.3").lino()`, envelope(0.001, 0.1, 0.3, 0.01)],
  [`${A2}.ar(".02:.2").lino()`, envelope(0.02, 0.001, 1, 0.2)],
  [`${A2}.pan(.5).postgain(.5).gain(.6).velocity(.5).lino()`, { gain: 0.3, postgain: 0.5, pan: 0.5 }],
  [`setGainCurve(x => x * x)\n${A2}.gain(.5).velocity(.5).postgain(.5).lino()`, { gain: 0.0625, postgain: 0.25 }],
  [`setGainCurve(x => x)\n${A2}.gain(.5).velocity(.5).postgain(.5).lino()`, { gain: 0.25, postgain: 0.5 }],
  [`${A2}.pw(.3).drift(12).lino()`, { pw: 0.3, drift: 12 }],
  [`${A2}.set(drift("<0>")).lino()`, { drift: 0 }],
  [`note("a2*8").s("supersaw").lino()`, {}],
  [`note("a2*8").s("supersaw").unison(3).det(.4).spread(.2).lino()`, { unison: 3, detune: 0.4, spread: 0.2 }],
  [`note("a2*8").s("supersaw").unison(9).lino()`, { unison: 7 }, ['[lino] The Device plays at most 7 oscillators: notes with a higher unison play with 7.']],
  [`${A2}.unison(3).detune(.4).spread(.2).lino()`, {}, ['unison', 'detune', 'spread'].map(
    (name) => `[lino] The Device plays ${name} on supersaw only: the notes of other sounds play without it.`)],
  [`${A2}.lpf(800).lpq(8).lpenv(3).lino()`, { lpf: 800, lpq: 8, ...filter(3, 0.005, 0.14, 0, 0.1) }],
  [`${A2}.cutoff("500:8").lino()`, { lpf: 500, lpq: 8 }],
  [`${A2}.lp("500:8:-2").lino()`, { lpf: 500, lpq: 8, ...filter(-2, 0.005, 0.14, 0, 0.1) }],
  [`${A2}.ctf(500).resonance(4).lpe(2).lpa(.02).lpd(.1).lps(.3).lpr(.2).lino()`, { lpf: 500, lpq: 4, ...filter(2, 0.02, 0.1, 0.3, 0.2) }],
  [`${A2}.lpf(500).lpdecay(.1).lino()`, { lpf: 500, ...filter(1, 0.001, 0.1, 0.001, 0.01) }],
  [`${A2}.lpf(100).lpenv(9).lps(.2).lpd(.12).lpq(2).lino()`, { lpf: 100, lpq: 2, ...filter(8, 0.001, 0.12, 0.2, 0.01) }],
  [`${A2}.lpq(8).lpenv(3).lino()`, {}],
  [`${A2}.lpf(500).ftype("ladder").drive(2).lino()`, { lpf: 500, ftype: 1, drive: 2 }],
  [`${A2}.lpf("500:20:2").ftype('24db').lino()`, { lpf: 500, lpq: 20, ...filter(2, 0.005, 0.14, 0, 0.1), ftype: 1 }],
  [`${A2}.lpf(500).ftype("12db").drive(2).lino()`, { lpf: 500 }],
  [`${A2}.lpf(500).ftype("moog").lino()`, { lpf: 500 }, ['[lino] ftype takes 12db, ladder or 24db, not "moog": the notes play without it.']],
  [`${A2}.distort(2).lino()`, { distort: 2 }],
  [`${A2}.dist("3:.5").lino()`, { distortvol: 0.5, distort: 3 }],
  [`${A2}.distort(2).distvol(.4).lino()`, { distortvol: 0.4, distort: 2 }],
  [`${A2}.shape(.5).lino()`, { shape: 0.5 }],
  [`${A2}.shape(".5:.8").lino()`, { distortvol: 0.8, shape: 0.5 }],
  [`${A2}.shape(.3).distort(1).lino()`, { distort: 1, shape: 0.3 }],
  [`${A2}.distort("2:.5:scurve").lino()`, { distortvol: 0.5, distort: 2 }],
  [`${A2}.distort("2:.5:diode").lino()`, { distortvol: 0.5, distort: 2 }, ['[lino] The Device has one distort shape, its own: notes with the shape "diode" play with that one.']],
  [`${A2}.fold(2).lino()`, { distort: 2 }, ['[lino] The Device has one distort shape, its own: notes with the shape "fold" play with that one.']],
  [`setGainCurve(x => x * x)\n${A2}.distort("2:.5").lino()`, { gain: 0.64, distortvol: 0.25, distort: 2 }],
  [`setGainCurve(x => x)\n${A2}.distort("2:.5").lino()`, { distortvol: 0.5, distort: 2 }],
  [`${A2}.fuzz(.5).lino()`, { fuzz: 0.5 }],
  [`${A2}.fuzz(2).pan(.2).postgain(.5).lino()`, { postgain: 0.5, pan: 0.2, fuzz: 1 }],
  [`${A2}.set(fuzz("<0>")).lino()`, {}],
  [`${A2}.delay(.5).lino()`, { delay: 0.5, delaytime: 0.375 }],
  [`${A2}.delay(".5:.2:.7").lino()`, { delay: 0.5, delaytime: 0.2, delayfeedback: 0.7 }],
  [`${A2}.delay(.5).delaysync(1/8).delayfb(.3).lino()`, { delay: 0.5, delaytime: 0.25, delayfeedback: 0.3 }],
  [`${A2}.delay(.5).delayt(2).lino()`, { delay: 0.5, delaytime: 1 }, ["[lino] The Device's delay is at most 1 second long: a longer delaytime plays as 1."]],
  [`note("a2*8").s("sine").fm("4:2").lino()`, { fm: 4, fmh: 2 }],
  [`note("a2*8").s("sine").fm(4).fmenv("lin").fmdec(.1).fmsus(.5).lino()`, { fm: 4, fmenv: 1, fmattack: 0.001, fmdecay: 0.1, fmsustain: 0.5 }],
  [`${A2}.fmi(4).lino()`, { fm: 4 }, ['[lino] The Device plays fm with sines: notes with fm and another sound, as "sawtooth", play with a sine.']],
  [`${A2}.room(.5).lino()`, { room: 0.5 }],
  [`${A2}.room(".5:4").roomlp(900).lino()`, { room: 0.5, roomsize: 4 }, ['[lino] The Device does not play roomlp: the notes play without it.']],
  [`${A2}.room(.5).rsize(3).lino()`, { room: 0.5, roomsize: 3 }],
  [`${A2}.penv(12).lino()`, { penv: 12, pattack: 0.2, pdecay: 0 }],
  [`${A2}.penv(-7).pdec(.1).lino()`, { penv: -7, pattack: 0.001, pdecay: 0.1 }],
  [`${A2}.penv(12).patt(.1).pcurve(1).panchor(.5).lino()`, { penv: 12, pattack: 0.1, pdecay: 0 }, [
    '[lino] The Device does not play pcurve: the notes play without it.',
    '[lino] The Device does not play panchor: the notes play without it.',
  ]],
  [`${A2}.vib(4).lino()`, { vib: 4 }],
  [`${A2}.vib("4:.25").lino()`, { vib: 4, vibmod: 0.25 }],
  [`${A2}.vibmod(".25:4").lino()`, { vib: 4, vibmod: 0.25 }],
  [`${A2}.hpf("500:8").lino()`, { hpf: 500, hpq: 8 }],
  [`${A2}.hcutoff(500).hresonance(4).bandf(900).bandq(2).lino()`, { hpf: 500, hpq: 4, bpf: 900, bpq: 2 }],
  [`${A2}.hp(500).hpq(4).bp("900:2").lpf(3000).lino()`, { lpf: 3000, hpf: 500, hpq: 4, bpf: 900, bpq: 2 }],
  [`${A2}.hpf("500:8:2").bpf(900).bpenv(2).bpd(.1).lino()`, { hpf: 500, hpq: 8, bpf: 900 }, ['hpenv', 'bpenv', 'bpdecay'].map(
    (name) => `[lino] The Device does not play ${name}: the notes play without it.`)],
  [`${A2}.duckdepth(.5).vowel("a").orbit(2).color("red")._scope().lino()`, { orbit: 2 }, [
    '[lino] The Device does not play vowel: the notes play without it.',
  ]],
  [`n("0 2 4 7").scale("A1:minor").s("sawtooth").vowel("a").lino()`, {}, ['[lino] The Device does not play vowel: the notes play without it.']],
  [`${A2}.duck("2:3").duckons(.1).o(3).lino()`, { orbit: 3 }, ['[lino] The Device does not play duckonset: the notes that go down do so at once.']],
];

test("Strudel's names, aliases, colon forms, envelope rule and gain curve reach the Device, and the rest is named once", async () => {
  const device = new Simulator();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    await wait(1000);
    for (const [code, controls, messages = []] of CONTROLS) {
      const before = (await s.log()).length;
      await s.evaluate(LOAD + code);
      await wait(700); // (notes already sent before the evaluation)
      const from = device.time;
      await wait(1300);
      const notes = sent(device, s.index, from);
      assert.ok(notes.length >= 2, `${code}: ${notes.length} notes`);
      for (const n of notes) assert.deepEqual(n.controls, bytes(controls), code);
      const said = (await s.log()).slice(before).filter((line) => line.startsWith('[lino]'));
      assert.deepEqual(said.sort(), [...messages].sort(), code);
      assert.equal(await s.evalError(), undefined, code);
    }
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("Strudel's names and short aliases choose the sound, and a note without s is a triangle", async () => {
  const device = new Simulator();
  try {
    const s = await strudel(device);
    const heard = async (code: string) => {
      await s.evaluate(LOAD + code);
      await s.connected();
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await wait(2500);
      const names = new Map<number, string>(Object.entries(SOUNDS).map(([name, number]) => [number, name]));
      return [...new Set(sent(device, s.index, from).map((n) => names.get(n.sound)))].sort();
    };
    const all = ['brown', 'pink', 'pulse', 'sawtooth', 'sine', 'square', 'supersaw', 'triangle', 'white'];
    assert.deepEqual(await heard('bass: note("a2*9").s("sawtooth supersaw triangle square sine pulse white pink brown").lino()'), all);
    assert.deepEqual(await heard('bass: note("a2*8").s("saw tri sqr sin pulse").lino()'), ['pulse', 'sawtooth', 'sine', 'square', 'triangle']);
    assert.deepEqual(await heard('note("a2*8").lino()'), ['triangle']);
    const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
    const examples = [...guide.matchAll(/```js\n([^]*?)```/g)].map(([, code]) => code!);
    const example = examples.find((code) => code.includes('s("white*8")'));
    const played = await heard(example!);
    assert.ok(played.includes('white') && played.length > 1, `both lines of the guide's example play: ${played}`);
    const chords = examples.find((code) => code.includes('s("supersaw")'));
    assert.deepEqual(await heard(chords!), ['supersaw']);
    const pitches = new Set(sent(device, s.index, device.time - 2000).map((n) => n.pitch));
    assert.ok(pitches.has(57) && pitches.size > 3, `the chords and the lead of the guide's supersaws play: ${[...pitches]}`);
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's examples of the low-pass reach the Device with their filter", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### Low-pass filter')[1]!.split('\n### ')[0]!;
  // (acidenv needs its author's script, which has no licence: the values it gives are in CONTROLS)
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].flatMap(([, code]) => code!.trim().split('\n'))
    .filter((code) => !code.includes('acidenv'));
  assert.ok(examples.length >= 7, `${examples.length} examples`);
  const device = new Simulator();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const code of examples) {
      await s.evaluate(LOAD + code);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await wait(code.includes('.ftype("<') ? 4300 : 1300); // (one filter a cycle, of 2 s: both)
      const notes = sent(device, s.index, from);
      assert.ok(notes.length >= 2, `${code}: ${notes.length} notes`);
      for (const n of notes) assert.equal(n.controls[0], CONTROL_IDS.lpf!.id, code);
      // (three bytes a control, the id first)
      const sends = (name: string) => notes.some((n) => n.controls.some((b, i) => i % 3 === 0 && b === CONTROL_IDS[name]!.id));
      for (const name of ['ftype', 'drive']) assert.equal(sends(name), code.includes(`.${name}(`), `${name}: ${code}`);
      assert.equal(await s.evalError(), undefined, code);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's examples of the high-pass and the band-pass reach the Device with their filters", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### High-pass and band-pass filters')[1]!.split('\n### ')[0]!;
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].flatMap(([, code]) => code!.trim().split('\n'));
  assert.ok(examples.length >= 5, `${examples.length} examples`);
  const device = new Simulator();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const code of examples) {
      await s.evaluate(LOAD + code);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await wait(1300);
      const notes = sent(device, s.index, from);
      assert.ok(notes.length >= 2, `${code}: ${notes.length} notes`);
      // (three bytes a control, the id first)
      const sends = (name: string) => notes.every((n) => n.controls.some((b, i) => i % 3 === 0 && b === CONTROL_IDS[name]!.id));
      for (const name of ['lpf', 'hpf', 'bpf']) assert.equal(sends(name), code.includes(`.${name}(`), `${name}: ${code}`);
      assert.equal(await s.evalError(), undefined, code);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's examples of the pitch envelope and the vibrato reach the Device with them", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### Slides and vibrato')[1]!.split('\n### ')[0]!;
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].flatMap(([, code]) => code!.trim().split('\n'));
  assert.ok(examples.length >= 6, `${examples.length} examples`);
  const device = new Simulator();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const code of examples) {
      await s.evaluate(LOAD + code);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await wait(4300); // (two cycles, of 2 s: some have a note in each)
      const notes = sent(device, s.index, from);
      assert.ok(notes.length >= 2, `${code}: ${notes.length} notes`);
      // (three bytes a control, the id first)
      const ids = new Set(notes.flatMap((n) => n.controls.filter((_, i) => i % 3 === 0)));
      for (const [name, written] of [['penv', /\.penv\(/], ['vib', /\.vib\(/], ['vibmod', /\.vib(mod)?\("[^"]*:/]] as const) {
        assert.equal(ids.has(CONTROL_IDS[name]!.id), written.test(code), `${name}: ${code}`);
      }
      assert.equal(await s.evalError(), undefined, code);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's examples of the distortion reach the Device with it", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### Distortion')[1]!.split('\n### ')[0]!;
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].flatMap(([, code]) => code!.trim().split('\n'));
  assert.ok(examples.length >= 5, `${examples.length} examples`);
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const code of examples) {
      await s.evaluate(LOAD + code);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await device.record(file);
      await wait(2300); // (more than a cycle, of 2 s: one has a chord in each)
      await device.stopRecording();
      const notes = sent(device, s.index, from);
      assert.ok(notes.length >= 2, `${code}: ${notes.length} notes`);
      const control = CONTROL_IDS[code.includes('.shape(') ? 'shape' : 'distort']!.id;
      // (three bytes a control, the id first)
      for (const n of notes) assert.ok(n.controls.some((b, i) => i % 3 === 0 && b === control), code);
      assert.ok(recording.rms(recording.read(file).x) > 0.005, `${code}: it sounds`);
      assert.equal(await s.evalError(), undefined, code);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's examples of the fuzz reach the Device with it", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### Fuzz')[1]!.split('\n### ')[0]!;
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].flatMap(([, code]) => code!.trim().split('\n'));
  assert.ok(examples.length >= 5, `${examples.length} examples`);
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const code of examples) {
      await s.evaluate(LOAD + code);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await device.record(file);
      await wait(2300); // (more than a cycle, of 2 s)
      await device.stopRecording();
      const notes = sent(device, s.index, from);
      assert.ok(notes.length >= 2, `${code}: ${notes.length} notes`);
      // (three bytes a control, the id first)
      const fuzzed = notes.filter((n) => n.controls.some((b, i) => i % 3 === 0 && b === CONTROL_IDS.fuzz!.id));
      assert.ok(code.includes('fuzz("<0 ') ? fuzzed.length : fuzzed.length === notes.length, code); // (0 is not sent)
      assert.ok(recording.rms(recording.read(file).x) > 0.005, `${code}: it sounds`);
      assert.equal(await s.evalError(), undefined, code);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's examples of the delay reach the Device with it", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### Delay')[1]!.split('\n### ')[0]!;
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].flatMap(([, code]) => code!.trim().split('\n'));
  assert.ok(examples.length >= 3, `${examples.length} examples`);
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const code of examples) {
      await s.evaluate(LOAD + code);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await device.record(file);
      await wait(2300); // (more than a cycle, of 2 s)
      await device.stopRecording();
      const notes = sent(device, s.index, from);
      assert.ok(notes.length >= 1, `${code}: ${notes.length} notes`);
      const sends = notes.filter((n) => n.controls.some((b, i) => i % 3 === 0 && b === CONTROL_IDS.delay!.id));
      assert.equal(sends.length, notes.length, code);
      assert.ok(recording.rms(recording.read(file).x) > 0.003, `${code}: it sounds`);
      assert.equal(await s.evalError(), undefined, code);
    }
    // a new tempo reaches the delay, whose time comes from it, also when no note uses it any more
    await s.evaluate(`${LOAD}setcps(1)\n${A2}.lino()`);
    await wait(1000);
    const settings = device.traffic.filter((t) => t.from === s.index && t.data[3] === 0x10 && readBundle(t.data).settings > 0);
    assert.ok(settings.length >= 1, 'a settings record'); // (alone, or after a note in the same bundle)
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's examples of the reverb reach the Device with it", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### Reverb')[1]!.split('\n### ')[0]!;
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].flatMap(([, code]) => code!.trim().split('\n'));
  assert.ok(examples.length >= 2, `${examples.length} examples`);
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const code of examples) {
      await s.evaluate(LOAD + code);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await device.record(file);
      await wait(2300); // (more than a cycle, of 2 s)
      await device.stopRecording();
      const notes = sent(device, s.index, from);
      assert.ok(notes.length >= 1, `${code}: ${notes.length} notes`);
      const sends = notes.filter((n) => n.controls.some((b, i) => i % 3 === 0 && b === CONTROL_IDS.room!.id));
      assert.equal(sends.length, notes.length, code);
      assert.ok(recording.rms(recording.read(file).x) > 0.003, `${code}: it sounds`);
      assert.equal(await s.evalError(), undefined, code);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's examples of FM play on the FM Engine", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### FM')[1]!.split('\n### ')[0]!;
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].flatMap(([, code]) => code!.trim().split('\n'));
  assert.ok(examples.length >= 2, `${examples.length} examples`);
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const code of examples) {
      await s.evaluate(LOAD + code);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await device.record(file);
      await wait(2300); // (more than a cycle, of 2 s)
      await device.stopRecording();
      const notes = sent(device, s.index, from);
      assert.ok(notes.length >= 1, `${code}: ${notes.length} notes`);
      const fms = notes.filter((n) => n.controls.some((b, i) => i % 3 === 0 && b === CONTROL_IDS.fm!.id));
      assert.equal(fms.length, notes.length, code);
      assert.ok(recording.rms(recording.read(file).x) > 0.003, `${code}: it sounds`);
      assert.equal(await s.evalError(), undefined, code);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's drums reach the drum Part, and take no Part of the synths", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### Drums')[1]!.split('\n## ')[0]!;
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].flatMap(([, code]) => code!.trim().split('\n'));
  assert.ok(examples.length >= 4, `${examples.length} examples`);
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const code of examples) {
      await s.evaluate(`${LOAD}${code}\n$: note("a1*4").s("saw").gain(0).lino()`);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await device.record(file);
      await wait(2300); // (more than a cycle, of 2 s)
      await device.stopRecording();
      const notes = sent(device, s.index, from);
      const drums = notes.filter((n) => n.part === 0);
      assert.ok(drums.length >= 2, `${code}: ${drums.length} hits`);
      assert.deepEqual([...new Set(notes.filter((n) => n.part).map((n) => n.part))], [1], code);
      assert.equal(drums.every((n) => n.duration === 0), !code.includes('clip'), code);
      assert.ok(recording.rms(recording.read(file).x) > 0.003, `${code}: it sounds`);
      assert.equal(await s.evalError(), undefined, code);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's kicks turn the Device's notes down, also from the browser", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### Ducking')[1]!.split('\n### ')[0]!;
  const examples = [...section.matchAll(/```js\n([^]*?)```/g)].map(([, code]) => code!);
  assert.equal(examples.length, 2);
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${examples.join('')}`); // (all the sounds arrive)
    await s.connected();
    await wait(3000);
    for (const [code, want] of [[examples[0]!, [[2, 0.3, 1]]], [examples[1]!, [[2, 0.4, 1], [3, 0.2, 0.3]]]] as const) {
      await s.evaluate(LOAD + code.replace('s("bd*4")', 's("bd*4").gain(0)')); // (the kick would cover the others)
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await device.record(file);
      await wait(2300); // (more than a cycle, of 2 s)
      await device.stopRecording();
      const down = ducked(device, s.index, from);
      for (const [orbit, attack, depth] of want) {
        const these = down.filter((d) => d.orbit === orbit);
        assert.ok(these.length >= 4, `${code}: ${these.length} for orbit ${orbit}`);
        for (const d of these) {
          assert.deepEqual([d.attack, d.depth], [KINDS.time(attack), KINDS.level(depth)], code);
          // at a note of its Part, which has the same time in Strudel, and early enough to go down before it
          const near = Math.min(...sent(device, s.index).map((n) => Math.abs(n.time - d.time)));
          assert.ok(d.time - d.sentAt * TICKS_PER_MS >= 10 * TICKS_PER_MS, `${code}: ${d.time / TICKS_PER_MS - d.sentAt} ms before`);
          if (code === examples[1]) assert.ok(near <= 1.5 * TICKS_PER_MS, `${code}: ${near} ticks from a note`);
        }
      }
      if (code === examples[0]) { // (the chord, between a kick and the next)
        const { x, rate } = recording.read(file);
        for (const d of down.filter((d) => d.time / TICKS_PER_MS > from + 100 && d.time / TICKS_PER_MS < from + 1700)) {
          const at = (ms: number) => ((d.time / TICKS_PER_MS - from + ms) * rate) / 1000;
          const [before, after] = [recording.rms(x.subarray(at(-60), at(-25))), recording.rms(x.subarray(at(170), at(200)))];
          assert.ok(after < 0.6 * before, `${after.toFixed(4)} after ${before.toFixed(4)}`);
        }
      }
      assert.equal(await s.evalError(), undefined, code);
    }
    const missing = (await s.log()).filter((line) => line.includes('duck target orbit'));
    assert.ok(missing.length > 0, 'the guide says so');
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's whole sounds are those that the firmware's tests play and measure", async () => {
  const sounds = guideSounds();
  assert.equal(sounds.length, 17);
  assert.ok(written(await read(browser, sounds)) === readFileSync(WHOLE, 'utf8'), 'the guide changed: npm run guide-sounds, then the firmware tests');
});

/** A record's controls, three bytes each, as pairs of a control and its value in steps. */
const inSteps = (controls: number[]) =>
  controls.flatMap((id, i) => (i % 3 ? [] : [id * 1000, controls[i + 1]! * 128 + controls[i + 2]!])); // (another control is never a step away)

test("the guide's whole sounds reach the Device, each with all its notes", async () => {
  const whole = JSON.parse(readFileSync(WHOLE, 'utf8'));
  const device = new Simulator();
  try {
    const s = await strudel(device);
    await s.evaluate(`${LOAD}${A2}.lino()`);
    await s.connected();
    for (const { name, code } of guideSounds()) {
      await s.evaluate(LOAD + code);
      await wait(1000); // (notes already sent before the evaluation)
      const from = device.time;
      await wait(2300); // (more than a cycle: 1.4 to 1.8 s)
      // (which Part a Block gets depends on the ones before)
      const heard = sent(device, s.index, from).map((n) => [Number(n.part > 0), n.sound, n.pitch * 128, n.duration, ...inSteps(n.controls)]);
      const known = whole[name].notes.map(([, part, sound, pitch, duration, { gain, ...others }]: any) => {
        const controls = gain === 0.8 ? others : { gain, ...others }; // (the Library leaves out what the Device plays anyway)
        const record = readBundle([0xf0, 0x7d, 0x55, 0x10, 0, 0, 0, ...note({ part, time: 0, sound, pitch, duration, controls }), 0, 0xf7]).notes[0]!;
        return [Number(part > 0), record.sound, record.pitch, record.duration, ...inSteps(record.controls)];
      });
      assert.ok(heard.length >= 2, `${name}: ${heard.length} notes`);
      for (const n of heard) // (whole.json has five digits of each number: the last step can differ)
        assert.ok(known.some((k: number[]) => k.length === n.length && k.every((x, i) => Math.abs(x - n[i]!) <= 1)), `${name}: ${n} is not in whole.json`);
      assert.equal(await s.evalError(), undefined, name);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("the guide's gate by hand strikes the whole chord again at each open step, and the Device takes only its tails", async () => {
  const guide = readFileSync(new URL('../../docs/usage.md', import.meta.url), 'utf8');
  const section = guide.split('### How many notes at once')[1]!.split('\n## ')[0]!;
  // (trancegate needs its author's script, which has no licence)
  const code = [...section.matchAll(/```js\n([^]*?)```/g)].map(([, c]) => c!).find((c) => c.includes('.struct('))!;
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(LOAD + code);
    await s.connected();
    await wait(1000);
    const from = device.time;
    await device.taken(); // (those until now)
    await device.record(file);
    await wait(4300); // (both chords: a cycle is 2 s)
    await device.stopRecording();
    const taken = await device.taken();
    const notes = sent(device, s.index, from);
    assert.ok(notes.length >= 4 * 16, `${notes.length} notes`);
    assert.ok(taken.length > 20, `${taken.length} voices taken`);
    assert.deepEqual(taken.filter((t) => t !== 'released'), []);
    assert.ok(recording.rms(recording.read(file).x) > 0.005, 'it sounds');
    assert.equal(await s.evalError(), undefined);
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("each sound is as loud on the Device as in Strudel, against the sawtooth", async () => {
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    const levels: Record<string, [strudel: number, device: number]> = {};
    for (const name of ['sawtooth', 'supersaw', 'triangle', 'square', 'sine', 'pulse', 'white', 'pink', 'brown', 'fm']) {
      // (a supersaw with fast beats, or its level would depend on the moment, and in the centre, as the page is heard in mono)
      const own = name === 'supersaw' ? '.octave(2).detune(2).spread(0)' : '';
      const code = `note("a2 ~").s("${name === 'fm' ? 'sine' : name}")${name === 'fm' ? '.fm(3).fmh(2)' : own}.sustain(1).gain(.5)`;
      await s.evaluate(LOAD + code);
      await wait(1500); // (the sound before ends)
      const strudels = await s.page.evaluate(() => (globalThis as any).test.level() as Promise<number>);
      await s.evaluate(`${LOAD}${code}.drift(0).lino()`);
      await s.connected();
      await wait(1200);
      await device.record(file);
      await wait(3200);
      await device.stopRecording();
      const r = recording.read(file);
      const whole = recording.notes(r, 2000).find((n) => n.start > 0 && n.end < r.x.length - 1);
      assert.ok(whole, `a whole note of ${name}`);
      levels[name] = [strudels, recording.rms(r.x.subarray(whole.start + 4410, whole.end - 4410))];
    }
    const [strudels, devices] = levels.sawtooth!;
    for (const [name, [there, here]] of Object.entries(levels)) {
      const off = 20 * Math.log10(here / devices / (there / strudels));
      // Chrome may play a noise a part of a sample off, which softens the highs: up to 3 dB less for the white
      const [least, most] = name === 'white' ? [-1, 4] : ['pink', 'brown'].includes(name) ? [-1.5, 2.5] : [-0.5, 0.5];
      assert.ok(off >= least && off <= most, `${name}: ${off.toFixed(2)} dB from Strudel's level`);
    }
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test("pan is as loud as Strudel's own panner on each side, against the same sound without pan", async () => {
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    // what Strudel's superdough does with pan: a StereoPannerNode at 2 pan - 1, after a mono sound
    const strudels = await s.page.evaluate(async () => {
      const sides: number[][] = [];
      for (const pan of [undefined, 0.5, 0.2]) {
        const ctx = new OfflineAudioContext(2, 128, 44100);
        const source = new ConstantSourceNode(ctx);
        const stereo = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' });
        if (pan === undefined) source.connect(stereo);
        else source.connect(new StereoPannerNode(ctx, { pan: 2 * pan - 1 })).connect(stereo);
        stereo.connect(ctx.destination);
        source.start();
        const out = await ctx.startRendering();
        sides.push([out.getChannelData(0)[100]!, out.getChannelData(1)[100]!]);
      }
      return sides;
    });
    await s.evaluate(`${LOAD}note("a2").s("sawtooth").clip(.2).pan(.5).lino()`);
    await s.connected();
    await wait(2000);
    const levels: number[][] = [];
    for (const pan of ['', '.pan(.5)', '.pan(.2)']) {
      await s.evaluate(`${LOAD}note("a2*2").s("sawtooth").clip(.5)${pan}.lino()`);
      await wait(1200);
      await device.record(file);
      await wait(2200);
      await device.stopRecording();
      const { left, right } = recording.readStereo(file);
      const whole = recording.notes(left).find((n) => n.start > 0 && n.end < left.x.length - 1);
      assert.ok(whole, 'a whole note');
      const held = [whole.start + 4410, whole.start + 13230] as const;
      levels.push([recording.rms(left.x.subarray(...held)), recording.rms(right.x.subarray(...held))]);
    }
    const full = levels[0]![0]!;
    levels.forEach((sides, k) => sides.forEach((level, side) => {
      const want = strudels[k]![side]!;
      assert.ok(Math.abs(level / full - want) <= 0.005, `sound ${k}, side ${side}: ${(level / full).toFixed(4)}, not ${want.toFixed(4)}`);
    }));
  } finally {
    await device.stop();
  }
});

test('stop silences the Device at once, and play after it starts with no note from before', async () => {
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(LOAD + STREAM);
    await s.connected();
    await wait(1500);
    await device.record(file);
    await wait(1000);
    await s.stop();
    await wait(1500);
    const stopped = when(device, s.index, release);
    assert.ok(stopped !== undefined, 'the page sent a release on stop');
    await s.evaluate(LOAD + STREAM);
    await wait(2500);
    await device.stopRecording();
    const [before, again, ...more] = sounding(file, device.recordedFrom);
    assert.ok(before && again, 'the Device sounded before the stop and after play');
    assert.deepEqual(more, [], 'one stretch of sound before the stop, one after play');
    const silenced = before.end - stopped;
    assert.ok(silenced >= 0 && silenced <= 25, `the sound ended ${silenced.toFixed(1)} ms after the release reached the Device`);
    assert.ok(again.start - before.end > 1000, 'nothing played between the stop and play');
    assert.ok(again.end - again.start > 1500, 'it plays again');
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test('the page keeps the Device through a stop longer than five seconds, and play after it sounds', async () => {
  const device = new Simulator();
  try {
    const s = await strudel(device);
    await s.evaluate(LOAD + STREAM);
    await s.connected();
    await wait(1500);
    await s.stop();
    await wait(8000); // longer than the 5 s without an answer that end the session
    const from = device.time;
    await s.evaluate(LOAD + STREAM);
    await wait(2000);
    assert.ok(sent(device, s.index, from).length > 0, 'notes go after play');
    const connections = (await s.log()).filter((line) => line.startsWith('[lino] Connected'));
    assert.equal(connections.length, 1, 'the session went on, with no new hello');
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test('after a stop, and ten seconds in which nothing reaches the page, play sounds on the Device without a reload', async () => {
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(LOAD + STREAM);
    await s.connected();
    await wait(1500);
    await s.stop();
    await device.silent('lost');
    await wait(10_000);
    await device.silent();
    await until('the second connection', async () =>
      (await s.log()).filter((line) => line.startsWith('[lino] Connected')).length === 2);
    await device.record(file);
    await s.evaluate(LOAD + STREAM);
    await wait(3000);
    await device.stopRecording();
    const sounds = sounding(file, device.recordedFrom).reduce((sum, n) => sum + n.end - n.start, 0);
    assert.ok(sounds > 1500, `the Device sounded for ${Math.round(sounds)} ms after play`);
    const lost = (await s.log()).filter((line) => line.startsWith('[lino] The Device let this page go'));
    assert.equal(lost.length, 1, lost.join('\n'));
    assert.match(lost[0]!, /its messages of \d+ seconds were lost on the way here/);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test('evaluating several times while the Library downloads plays each $: Block once', async () => {
  const device = new Simulator();
  try {
    const s = await strudel(device, 2000);
    const code = `${LOAD}$: note("a1 a2").s("sawtooth").clip(.5).lino()\n$: note("<e3 g3>").s("sawtooth").clip(.25).lino()`;
    await s.press(code, 3);
    await s.connected();
    await wait(1000);
    const from = device.time;
    await wait(4000);
    const notes = sent(device, s.index, from);
    const seen = new Set<string>();
    for (const n of notes) {
      const key = `${Math.round(n.time / 40)} ${n.pitch}`; // (within 10 ms, the same pitch)
      assert.ok(!seen.has(key), `the note ${n.pitch} at ${n.time} ticks went twice`);
      seen.add(key);
    }
    assert.deepEqual([...new Set(notes.map((n) => n.pitch))].sort(), [33, 45, 52, 55], 'both Blocks play');
    assert.equal(await s.evalError(), undefined);
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test('all(lino) plays every $: Block on the Device, and one that already ends with .lino() once', async () => {
  const device = new Simulator();
  try {
    const s = await strudel(device);
    const code = `${LOAD}$: note("a1 a2").s("sawtooth").clip(.5)\n$: note("<e3 g3>").s("sawtooth").clip(.25).lino()\nall(lino)`;
    await s.evaluate(code);
    await s.connected();
    await wait(1000);
    const from = device.time;
    await wait(4000);
    const notes = sent(device, s.index, from);
    const seen = new Set<string>();
    for (const n of notes) {
      const key = `${Math.round(n.time / 40)} ${n.pitch}`; // (within 10 ms, the same pitch)
      assert.ok(!seen.has(key), `the note ${n.pitch} at ${n.time} ticks went twice`);
      seen.add(key);
    }
    assert.deepEqual([...new Set(notes.map((n) => n.pitch))].sort(), [33, 45, 52, 55], 'both Blocks play');
    assert.equal(await s.evalError(), undefined);
    assert.deepEqual(await s.problems(), []);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
});

test('evaluating again while playing neither repeats nor loses notes already sent', async () => {
  const device = new Simulator();
  try {
    const s = await strudel(device);
    await s.evaluate(LOAD + STREAM);
    await s.connected();
    await wait(1500);
    const from = device.time;
    for (const gain of [0.7, 0.8, 0.7, 0.8, 0.7]) {
      await s.evaluate(`${LOAD}${STREAM.replace('.lino()', `.gain(${gain}).lino()`)}`);
      await wait(600);
    }
    await wait(1000);
    const times = sent(device, s.index, from).map((n) => n.time);
    assert.ok(times.length > 30, `${times.length} notes`);
    // (a note repeated would come 0 ms after the one before, a note lost 250 ms)
    times.slice(1).forEach((t, i) => {
      const gap = (t - times[i]!) / TICKS_PER_MS;
      assert.ok(Math.abs(gap - 125) <= JUMP_MS, `note ${i + 1}: ${gap} ms after the one before`);
    });
    assert.deepEqual(await s.problems(), []);
  } finally {
    await device.stop();
  }
});

test('lino.latencyMs() shifts the whole song while playing, refuses a value out of range, and goes away with its line', async () => {
  const device = new Simulator();
  try {
    const s = await strudel(device);
    const stages: [string, number | undefined][] = [
      ['', 0], ['lino.latencyMs(30)\n', 30], ['lino.latencyMs(-100)\n', -100], ['lino.latencyMs(-200)\n', undefined], ['', 0],
    ];
    const from: number[] = []; // when each stage's notes start to come
    const pressed: number[] = []; // when each evaluation starts
    for (const [k, [line, ms]] of stages.entries()) {
      pressed.push(device.time);
      await s.evaluate(LOAD + line + PATTERN);
      if (!k) await s.connected();
      if (!k) await wait(12_000); // (the clock settles, and most of how late Chrome says that its sound is heard: src/output.ts)
      if (ms === undefined) {
        assert.match((await s.evalError()) ?? '', /lino\.latencyMs\(\) takes a number of milliseconds from -100 to 1000/);
      } else {
        assert.equal(await s.evalError(), undefined);
      }
      await wait(600); // (notes already sent before the evaluation)
      from.push(device.time);
      await wait(3500);
    }
    // each note's place on the grid of the first note, a second apart, then each stage's against the first stage
    const all = sent(device, s.index, from[0]);
    const place = (n: Sent) => ((((n.time - all[0]!.time) % 4000) + 6000) % 4000 - 2000) / TICKS_PER_MS;
    const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;
    const placed = from.map((at, k) => all.filter((n) => n.sentAt >= at && n.sentAt < (pressed[k + 1] ?? Infinity)).map(place));
    const base = median(placed[0]!);
    const expected = [0, 30, -100, -100, 0]; // (the refused value keeps the one before)
    for (const [k, places] of placed.entries()) {
      assert.ok(places.length >= 3, `stage ${k}: ${places.length} notes`);
      const shift = median(places) - base;
      // (the shifts differ by 30 ms at least. For half a minute Chrome's answers still move by some ms, and the notes follow them)
      assert.ok(Math.abs(shift - expected[k]!) < 15, `stage ${k}: the notes ${shift} ms later, not ${expected[k]}`);
      for (const p of places) assert.ok(Math.abs(p - base - expected[k]!) <= JUMP_MS, `stage ${k}: a note ${p - base} ms later`);
    }
    assert.deepEqual(await s.problems(), []);
  } finally {
    await device.stop();
  }
});

test('a page that reloads says goodbye, and the notes already sent play to their end', async () => {
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(LOAD + STREAM);
    await s.connected();
    await wait(1500);
    await device.record(file);
    await wait(1000);
    const session = device.traffic.find((t) => t.from === s.index && t.data[3] === 0x01)!.data.slice(6, 8);
    const reloaded = device.time;
    await s.page.reload();
    // (the page goes, then loads again: only then does what it sent while going reach the Device, see simulator.ts)
    await until('a question with no page in control', async () =>
      device.traffic.some((t) => t.from === 'device' && t.at > reloaded && t.data[3] === 0x42 && t.data[4] === 0 && t.data[5] === 0), 4000);
    const goodbye = device.traffic.find((t) => t.from === s.index && t.at > reloaded && t.data[3] === 0x02);
    assert.deepEqual(goodbye?.data.slice(4, 6), session, 'the page said goodbye with its session');
    await wait(1500);
    await device.stopRecording();
    const [played, ...more] = sounding(file, device.recordedFrom);
    assert.deepEqual(more, [], 'nothing after');
    // The last note that the page sent, against its own time: how long before it was sent is Strudel's business, and varies
    const { at, data } = device.traffic.filter((t) => t.from === s.index && t.data[3] === 0x10 && readBundle(t.data).notes.length).at(-1)!;
    const starts = at + ((((readBundle(data).notes.at(-1)!.time - at * 4) % 16384) + 16384) % 16384) / 4; // (Device time is 4 ticks a ms)
    const off = played!.end - (starts + 125);
    assert.ok(off > 0 && off < 20, `the sound ended ${off.toFixed(0)} ms after its last note's own end`); // (and its short release)
  } finally {
    await device.stop();
  }
});

test('a page that goes without its goodbye reaching the Device leaves no note hanging', async () => {
  const device = new Simulator();
  const file = scratch();
  try {
    const s = await strudel(device);
    await s.evaluate(LOAD + PATTERN);
    await s.connected();
    await wait(1500);
    await device.record(file);
    await wait(2500);
    const gone = device.time;
    device.lose(s.index);
    await s.page.close();
    await until('the Device ending the session by itself', async () =>
      device.traffic.some((t) => t.from === 'device' && t.at > gone && t.data[3] === 0x42 && t.data[4] === 0 && t.data[5] === 0), 7000);
    const answered = device.traffic.findLast((t) => t.from === s.index && t.data[3] === 0x03)!.at; // (up to a second before it went)
    const ended = device.traffic.find((t) => t.from === 'device' && t.at > gone && t.data[3] === 0x42 && t.data[4] === 0 && t.data[5] === 0)!.at;
    assert.ok(Math.abs(ended - answered - 5000) <= 100, `${ended - answered} ms after its last answer`);
    await device.stopRecording();
    const notes = sounding(file, device.recordedFrom).filter((n) => n.start > device.recordedFrom);
    assert.ok(notes.length >= 2, `${notes.length} notes`);
    for (const n of notes) assert.ok(Math.abs(n.end - n.start - 510) <= 1, `a note ${(n.end - n.start).toFixed(1)} ms long`);
    assert.ok(notes.at(-1)!.end - gone < 1500, 'the last note was one already sent');
  } finally {
    await device.stop();
  }
});
