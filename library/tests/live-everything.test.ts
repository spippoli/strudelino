// SPDX-License-Identifier: AGPL-3.0-or-later
// Everything at once on the live https://strudel.cc and the firmware in the simulator: knobs, mutes, keys, PLAY, undo and typing, at random
// over a dense song. Needs what live-device.test.ts needs. The same SEED does the same things:
//   MINUTES=5 SEED=7 node --test tests/live-everything.test.ts
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Browser, chromium } from 'playwright-core';
import type { Button, Encoder } from '../src/front.ts';
import { CONTROLS, KINDS, read, SOUNDS } from '../src/protocol.ts';
import { readBundle } from './fake-device.ts';
import { agree, LOAD, playing, ready, wait } from './hands.ts';
import * as recording from './recording.ts';

const MINUTES = Number(process.env.MINUTES ?? 1);
const SEED = Number(process.env.SEED ?? 132);

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

type Session = Awaited<ReturnType<typeof ready>>;

const MUTES: Button[] = ['FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO'];
/** The song: its Blocks with a button, in their order, each known by a sound of its own. The slider of each with a low-pass. */
const BLOCKS = [
  { label: 'drums', sound: 'bd' }, { label: 'bass', sound: 'sawtooth', cutoff: 0 }, { label: 'chords', sound: 'supersaw', cutoff: 3 },
  { label: 'bells', sound: 'fm' }, { label: 'stab', sound: 'pulse', cutoff: 6 }, { label: 'browser', sound: 'triangle' },
] as const;
const SONG = `setcpm(138/4)
drums: s("bd*4, [~ cp]*2, hh*8").bank("trance").room(.1).lino()
bass: note("<a1 f1 c2 g1>*8").s("sawtooth").lpf(slider(600, 100, 4000)).lpenv(2).gain(slider(.5)).fuzz(slider(.2)).lino()
chords: note("<[a3,c4,e4] [f3,a3,c4]>*2").s("supersaw").hpf(200).lpf(slider(2000, 200, 8000)).room(slider(.4)).delay(.3).roomsize(1).lino()
bells: note("a4 c5 e5 g5").s("sine").fm(slider(2, 0, 6)).lino()
stab: note("a2 ~ ~ a2 ~ ~ a2 ~").s("pulse").lpf(slider(900, 100, 5000)).lino()
browser: note("a3*2").s("triangle").gain(.1)
lead: s("supersaw").lpf(slider(1500, 200, 8000)).gain(.4).release(.3).keys()
// `;

/** Numbers from 0 to 1, the same for the same seed (mulberry32). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const ours = (data: number[], type: number) => data[0] === 0xf0 && data[3] === type;

/** What the Device plays from `since` on: each sound with the cutoffs of its notes. */
function notes(s: Session, since: number) {
  const id = CONTROLS.lpf!.id;
  const found = new Map<string, Set<number>>();
  for (const { from, at, data } of s.device.traffic) {
    if (from === 'device' || at < since || !ours(data, 0x10)) continue;
    for (const { sound, controls } of readBundle(data).notes) {
      const name = Object.entries(SOUNDS).find(([, n]) => n === sound)![0];
      const cutoffs = found.get(name) ?? new Set();
      found.set(name, cutoffs);
      for (let i = 0; i < controls.length; i += 3) if (controls[i] === id) cutoffs.add((controls[i + 1]! << 7) | controls[i + 2]!);
    }
  }
  return found;
}

/** The Device lost, refused or was late with nothing, as its counters have it. */
function complete(s: Session, since = 0) {
  const counters: Record<string, number> = {};
  for (const { from, at, data } of s.device.traffic) {
    if (from !== 'device' || at < since || !ours(data, 0x43)) continue;
    const status = read(Uint8Array.from(data));
    if (status && 'counters' in status) Object.assign(counters, status.counters);
  }
  const wrong = ['damaged', 'lost', 'late', 'too late', 'full', 'refused', 'late blocks'].filter((name) => counters[name]);
  assert.deepEqual(wrong.map((name) => `${name} ${counters[name]}`), []);
}

/** The most frames that reached the Device in any second. */
function busiest(s: Session) {
  const at = s.device.traffic.filter((t) => t.from !== 'device' && t.data[0] === 0xf0).map((t) => t.at);
  return Math.max(...at.map((from, i) => at.findIndex((t, j) => j > i && t >= from + 1000) - i));
}

/** Code, page, lights, screen, keys and sound say the same. The page plays, and what plays is the code. */
async function agrees(s: Session, { most = 100 } = {}) {
  await wait(700);
  const code = await s.code();
  const labels = BLOCKS.map(({ label }) => ({ label, muted: new RegExp(`^_${label}:`, 'm').test(code) }));
  for (const { label } of labels) assert.match(code, new RegExp(`^_?${label}:`, 'm'));

  // the page
  assert.deepEqual((await s.lino()).filter((line) => /has no sound|does not play|left out|not sent/.test(line)), []);
  const sliders = await s.sliders();
  assert.equal(sliders.length, 8);
  agree(sliders, [3.9, 0.001, 0.001, 7.8, 0.001, 0.006, 4.9, 7.8]);
  assert.equal(await s.started(), true);

  // the lights and the screen
  assert.deepEqual((await s.device.lights()).filter((name) => !name.startsWith('OCT')).sort(), // (that is the keys')
    ['PLAY-green', ...labels.map(({ muted }, k) => MUTES[k]! + (muted ? '-dim' : ''))].sort());
  const [group, ...rows] = await s.device.rows();
  const first = 4 * (Number(group!.split('/')[0]) - 1);
  assert.match(group!, /^[12]\/2$/);
  assert.deepEqual(rows.map((row) => row.split('|')[3]), sliders.slice(first, first + 4).map(({ text }) => text));
  assert.ok(rows.every((row) => row.startsWith('slider|')), 'and no knob turns');

  // the sound: of the Device, and of the browser
  const since = s.device.time + 400; // (the notes before had gone already)
  await wait(400 + 2 * 1740);
  const heard = notes(s, since);
  BLOCKS.forEach((block, k) => {
    if (block.sound === 'triangle') return;
    const { muted } = labels[k]!;
    assert.equal(heard.has(block.sound), !muted, `${block.label} is ${muted ? 'silent' : 'heard'}`);
    if (!muted && 'cutoff' in block) assert.deepEqual([...heard.get(block.sound)!], [KINDS.freq(sliders[block.cutoff]!.value)], block.label);
  });
  const inPage = await s.page.evaluate(() =>
    (globalThis as any).strudelMirror.repl.scheduler.pattern.queryArc(0, 1).some((hap: any) => hap.value.s === 'triangle') as boolean);
  assert.equal(inPage, !labels[5]!.muted);
  assert.ok(busiest(s) <= most, `${busiest(s)} frames in a second`);
}

/** All the keys and buttons up, the page plays, and has evaluated the code. */
async function settle(s: Session) {
  await s.device.hold();
  for (let k = 0; k < 27; k++) await s.device.key(k, 0);
  await wait(1200);
  if (!(await s.started())) await s.press(['PLAY']);
  await s.press(['SAVE']);
  await wait(500);
}

/** A random thing with the hands on the Device or on the page. The keys of the page only once in a while: a person has two hands. */
function hands(s: Session, pick: () => number) {
  const whole = (from: number, to: number) => from + Math.floor(pick() * (to - from + 1));
  const down = new Set<number>();
  let steps = 0; // of undo, at least
  const press = async (button: Button) => {
    await s.device.hold(button);
    await wait(whole(15, 60));
    await s.device.hold();
  };
  const actions: [weight: number, what: () => Promise<unknown>][] = [
    [40, async () => { // a knob, slowly or fast, or two at once
      const knobs = ([1, 2, 3, 4] as const).filter(() => pick() < 0.4), sign = pick() < 0.5 ? 1 : -1, every = whole(4, 40);
      for (let i = whole(3, 40); i; i--) {
        for (const k of knobs) await s.device.turn(`KNOB ${k}` as Encoder, sign);
        await wait(every);
      }
    }],
    [25, async () => {
      const k = whole(0, 26);
      await s.device.key(k, down.has(k) ? 0 : 100);
      if (!down.delete(k)) down.add(k);
    }],
    [10, async () => { await press(MUTES[whole(0, 5)]!); steps++; }],
    [4, () => press('SAVE')],
    [4, async () => { await press('PLAY'); await wait(whole(20, 500)); if (!(await s.started())) await press('PLAY'); }],
    [6, () => s.device.turn('SELECT', pick() < 0.5 ? 1 : -1)],
    [3, () => press('HOME')],
    [5, () => s.device.turn('PRESETS', pick() < 0.5 ? 1 : -1)],
    [4, () => press(pick() < 0.5 ? 'OCT-' : 'OCT+')],
    [4, async () => { // undo, and mostly redo
      const n = Math.min(whole(1, 3), steps);
      steps -= n;
      if (n) await s.device.turn('ALGORITHM', -n);
      await wait(whole(50, 300));
      if (n && pick() < 0.8) await s.device.turn('ALGORITHM', n);
    }],
    [5, async () => { // at the end, in a comment
      await s.page.click('.cm-content');
      await s.page.keyboard.press('Control+End');
      await s.page.keyboard.type('la la '.slice(0, whole(1, 6)), { delay: whole(5, 60) });
      steps++;
    }],
  ];
  const all = actions.reduce((sum, [weight]) => sum + weight, 0);
  return async () => {
    let at = pick() * all;
    await actions.find(([weight]) => (at -= weight) < 0)![1]();
  };
}

test(`${MINUTES} minutes of everything at random leave code, page, lights, screen and sound in agreement (SEED=${SEED})`, () =>
  playing(browser, SONG, async (s) => {
    const pick = random(SEED);
    const act = hands(s, pick);
    let count = 0;
    for (const end = Date.now() + 60_000 * MINUTES; Date.now() < end; count++) {
      await act();
      await wait(pick() * 60);
    }
    console.log(`${count} things done, at most ${busiest(s)} frames in a second. The simulator was up to ${s.device.behind.toFixed(0)} ms behind: ${await s.device.fullest()}`);
    // Behind by more, it gets at once more frames than the Device can hold (16), which the page has sent well apart.
    assert.ok(s.device.behind < 100, `the computer is too busy for this test: the simulator was ${s.device.behind.toFixed(0)} ms behind`);
    await settle(s);
    await agrees(s);
    complete(s);

    // and no voice hangs
    await s.press(['PLAY']);
    await wait(4000);
    const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'after.wav');
    await s.device.record(file);
    await wait(500);
    await s.device.stopRecording();
    assert.ok(recording.rms(recording.read(file).x) < 1e-4, `${recording.rms(recording.read(file).x)}`);
  }));

test('a pulled cable, a restarted Device, another tab and a reload leave knobs, lights, screen and keys right after the new welcome', () =>
  playing(browser, SONG, async (s) => {
    const welcomes = () => s.device.traffic.filter((t) => t.from === 'device' && ours(t.data, 0x41)).length;
    const welcomed = async (before: number) => {
      for (const end = Date.now() + 8000; welcomes() === before;) {
        assert.ok(Date.now() < end, 'no new welcome');
        await wait(50);
      }
      await wait(1000);
    };
    /** things change, so that what the Device had is not right any more */
    const play = async (group: 1 | 2) => {
      await s.device.turn('SELECT', group === 1 ? -1 : 1);
      await wait(100);
      await s.turn(1, 9);
      await s.turn(3, -4);
      await s.press([MUTES[group]!]);
      await wait(300);
    };
    const right = async () => {
      await agrees(s);
      await s.device.turn('PRESETS', 9);
      await wait(50);
      assert.equal(await s.device.keysPlay(), 'lead');
      const before = (await s.sliders()).map(({ text }) => text);
      await s.turn(2, 3);
      assert.notDeepEqual((await s.sliders()).map(({ text }) => text), before, 'the knobs move sliders');
    };

    await play(2);
    let before = welcomes();
    await s.device.unplug();
    await s.device.key(3, 100); // (the keys go on without a page)
    await s.press(['ENV']); // (nobody hears it)
    const { page } = s;
    await page.click('.cm-content');
    await page.keyboard.press('Control+End');
    await page.keyboard.type('la');
    await page.keyboard.press('Control+Enter');
    await wait(5500); // (the Device ends the session)
    await s.device.key(3, 0);
    await s.device.plug();
    await welcomed(before);
    await right();

    await play(1);
    before = welcomes();
    await s.device.restart();
    await welcomed(before);
    await right();

    // another tab takes the Device, and this one has it back when it loads again
    const other = await ready(browser, s.device, 'mine: note("c3*4").s("square").lpf(slider(700, 100, 900)).lino()');
    assert.deepEqual([await s.device.lights(), (await s.device.rows()).slice(1, 3)], [['PLAY-green', 'FX'], ['slider|lpf|mine|700|12287', 'empty||||0']]);
    await s.turn(1, 3);
    assert.notEqual((await other.sliders())[0]!.value, 700, 'the knobs are its own');
    assert.equal((await s.lino()).filter((line) => line.startsWith('[lino] Another page has the Device')).length, 1);
    const code = await s.code();
    await s.press(['FX']);
    assert.equal(await s.code(), code);
    before = welcomes();
    await page.reload();
    await page.waitForFunction(() => (globalThis as any).strudelMirror && (globalThis as any).registerSound);
    await page.click('.cm-content');
    await s.evaluate(LOAD + code);
    await welcomed(before);
    await right();
    await other.page.close();
  }));

test('a page that is slow delays a knob, and never a note that it has sent', () =>
  playing(browser, 'blips: note("a4*16").s("sine").attack(.001).release(.005).clip(.3).lpf(slider(5000, 100, 9000)).lino()', async (s) => {
    const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'slow.wav');
    await s.device.record(file);
    const from = s.device.time;
    const heavy = s.page.evaluate(async () => { // (as a page that draws for longer than Strudel looks ahead)
      const start = performance.now();
      while (performance.now() - start < 4000) {
        for (const end = performance.now() + 350; performance.now() < end;);
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    });
    await wait(500);
    const before = s.device.time;
    for (let i = 0; i < 20; i++) {
      await s.device.turn('KNOB 1', 1);
      await wait(100);
    }
    await heavy;
    await wait(700);
    await s.device.stopRecording();
    const turned = s.device.traffic.filter((t) => t.at > before && ours(t.data, 0x10)).flatMap((t) => readBundle(t.data).knobs.map(() => t.at - before));
    assert.ok(turned.length > 3 && turned[0]! < 600, `the knob arrives, late: ${turned[0]} ms`);
    const { value, text } = (await s.sliders())[0]!;
    assert.ok(value > 5500 && String(value) === text);

    // Strudel itself skips notes, as it does without a Device. Each one that has gone, against where the others say that it belongs:
    // time is in quarters of a ms, modulo 16384
    const sound = recording.read(file);
    const starts = recording.notes(sound).map(({ start }) => (start * 1000) / sound.rate);
    const sent = s.device.traffic.filter((t) => t.at > from + 100 && ours(t.data, 0x10)).flatMap((t) => readBundle(t.data).notes.map(({ time }) => ({ at: t.at, time })));
    const all = sent.map(({ time }) => starts.map((start) => (((start * 4 - time) % 16384) + 16384) % 16384));
    const offset = mode(all.flat().map(Math.round));
    const length = (sound.x.length * 1000) / sound.rate;
    const off = all.flatMap((o, k) => {
      const plays = ((((sent[k]!.time + offset) / 4 - (sent[k]!.at - s.device.recordedFrom)) % 4096) + 4096) % 4096; // (after it came)
      if (sent[k]!.at - s.device.recordedFrom + plays > length - 50) return []; // (the recording ends before)
      return [Math.min(...o.map((x) => Math.abs(x - offset))) / 4];
    });
    assert.ok(off.length > 10, `${off.length} notes`);
    assert.ok(Math.max(...off) < 1, `a note is off by ${Math.max(...off)} ms`);
    complete(s);
  }));

/** The commonest of these, within 2. */
function mode(all: number[]) {
  const near = (x: number) => all.filter((y) => Math.abs(x - y) <= 2).length;
  return all.reduce((best, x) => (near(x) > near(best) ? x : best));
}
