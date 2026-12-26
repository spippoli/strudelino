// SPDX-License-Identifier: AGPL-3.0-or-later
// Leaving the live https://strudel.cc and coming back, at random, with the firmware in the simulator: pages that load again, are left, stop or fight
// for the Device, the cable, a restart, and meanwhile hands and plain MIDI on the Device alone. In the end it is as if nothing had happened.
// Needs what live-device.test.ts needs. The same SEED does the same things:
//   STEPS=20 SEED=7 node --test tests/live-leaving.test.ts
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import type { Encoder } from '../src/front.ts';
import { read } from '../src/protocol.ts';
import { LOAD, playing, ready, wait } from './hands.ts';

const STEPS = Number(process.env.STEPS ?? 7);
const SEED = Number(process.env.SEED ?? 174);

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

type Session = Awaited<ReturnType<typeof ready>>;

const SONG = `setcpm(138/4)
drums: s("bd*4, [~ cp]*2, hh*8").bank("trance").decay(.2).room(.1).lino()
bass: note("<a1 f1 c2 g1>*8").s("sawtooth").lpf(slider(600, 100, 4000)).lpenv(2).gain(slider(.5)).lino()
chords: note("<[a3,c4,e4] [f3,a3,c4]>*2").s("supersaw").lpf(slider(2000, 200, 8000)).room(slider(.4)).delay(.3).lino()
bells: note("a4 c5 e5 g5").s("sine").fm(2).release(.2).lino()
lead: s("supersaw").lpf(1500).gain(.4).release(.3).keys()
`;
const SLIDERS = ['600', '.5', '2000', '.4'];

/** Numbers from 0 to 1, the same for the same seed (mulberry32). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const rows = async (s: Session) => (await s.device.rows()).slice(1).map((row) => row.split('|'));

async function until(what: string, check: () => Promise<boolean>, ms = 9000) {
  for (const end = Date.now() + ms; !(await check()); await wait(50)) assert.ok(Date.now() < end, what);
}
/** The four rows are those of the Device alone, and only the keys' lights are on. */
const alone = (s: Session) => until('the Device alone', async () =>
  (await rows(s)).every((row) => /^(Part \d|Drums|lead)$/.test(row[2]!)) && (await s.device.lights()).every((name) => name.startsWith('OCT')));
/** The page has the Device: its sliders are there, with the numbers of the code. */
const back = (s: Session) => until("the page's sliders", async () => (await rows(s)).map((row) => row[3]).join() === SLIDERS.join());

/** What a person and another program do while no page has the Device. In the end nothing is down. */
async function hands(s: Session, pick: () => number) {
  const { device } = s;
  const whole = (from: number, to: number) => from + Math.floor(pick() * (to - from + 1));
  const keys = new Set<number>(), notes = new Set<number>();
  for (let n = whole(12, 20); n; n--) {
    const what = pick();
    if (what < 0.4) await device.turn(`KNOB ${whole(1, 4)}` as Encoder, whole(5, 30) * (pick() < 0.5 ? 1 : -1));
    else if (what < 0.55) await device.turn('PRESETS', whole(-2, 2));
    else if (what < 0.65) await device.turn('SELECT', pick() < 0.5 ? 1 : -1);
    else if (what < 0.8) {
      const k = whole(0, 26);
      await device.key(k, 100);
      keys.add(k);
    } else if (what < 0.9) {
      const pitch = whole(40, 80);
      await device.plain(0x90 | (pitch & 3), pitch, 100);
      notes.add(pitch);
    } else await device.plain(0xb0 | [0, 1, 2, 9][whole(0, 3)]!, [7, 10, 72, 74, 75, 91][whole(0, 5)]!, whole(0, 127));
    await wait(whole(5, 80));
  }
  for (const k of keys) await device.key(k, 0);
  for (const pitch of notes) await device.plain(0x80 | (pitch & 3), pitch);
}

/** The Library again on a page that has loaded again. */
async function loads(s: Session, code: string) {
  await s.page.waitForFunction(() => (globalThis as any).strudelMirror && (globalThis as any).registerSound);
  await s.page.click('.cm-content');
  await s.evaluate(LOAD + code);
}

/** The ways to leave: how, and how it comes back. Between them the Device is alone. */
const WAYS: Record<string, { leave(s: Session): Promise<unknown>; back(s: Session, code: string): Promise<unknown> }> = {
  'a reload': { leave: (s) => s.page.reload(), back: loads },
  'another page': {
    leave: (s) => s.page.goto('https://strudel.cc/embed'),
    back: async (s, code) => {
      await s.page.goto('https://strudel.cc/');
      await loads(s, code);
    },
  },
  'a crash': { // (without a goodbye)
    leave: async (s) => {
      s.device.lose(0);
      await s.page.reload();
    },
    back: async (s, code) => {
      s.device.lose(0, false);
      await loads(s, code);
    },
  },
  'a frozen page': {
    leave: async (s) => {
      await s.device.silent('queued');
      await lifecycle(s, 'frozen');
    },
    back: async (s) => {
      await lifecycle(s, 'active');
      await s.device.silent();
    },
  },
  'a pulled cable': { leave: (s) => s.device.unplug(), back: (s) => s.device.plug(true) },
  'a restart': { // (it comes back at once)
    leave: async (s) => {
      await s.device.unplug();
      await wait(100);
    },
    back: async (s) => {
      await s.device.plug();
      await s.device.restart();
    },
  },
  'another tab': { // (which goes, and leaves the Device alone: this page does not take it back by itself)
    leave: async (s) => {
      const other = await ready(browser, s.device, 'mine: note("c3*8").s("square").lpf(slider(700, 100, 900)).room(.3).lino()');
      await wait(700);
      assert.equal((await rows(s))[0]![2], 'mine');
      await other.page.close();
    },
    back: async (s, code) => {
      await s.page.reload();
      await loads(s, code);
    },
  },
};

async function lifecycle(s: Session, state: 'frozen' | 'active') {
  const cdp = await s.page.context().newCDPSession(s.page);
  await cdp.send('Page.setWebLifecycleState', { state });
  await cdp.detach();
}

/** What the Device's screen says of every sound when the page has gone, by its name and control. */
async function says(s: Session) {
  const found: Record<string, string> = {};
  await s.device.unplug();
  await alone(s);
  await s.device.turn('PRESETS', -9);
  for (let k = 0; k < 7; k++, await s.device.turn('PRESETS', 1)) {
    for (const clicks of [-1, 1]) {
      await s.device.turn('SELECT', clicks);
      await wait(60);
      for (const [, control, whose, value] of await rows(s)) found[`${whose} ${control}`] = value!;
    }
  }
  return found;
}

const wrong = ['damaged', 'lost', 'late', 'too late', 'full', 'dropped voices', 'late blocks'];

test(`${STEPS} times away and back at random leave everything as if nothing had happened (SEED=${SEED})`, async () => {
  let undisturbed: Record<string, string> | undefined;
  await Promise.all([playing(browser, SONG, async (s) => {
    await wait(2000);
    undisturbed = await says(s);
  }), playing(browser, SONG, async (s) => {
    const pick = random(SEED), code = await s.code(), told: string[] = [];
    let order: string[] = [];
    try {
      for (let step = 0; step < STEPS; step++) {
        if (!order.length) order = Object.keys(WAYS).map((way) => [pick(), way] as const).sort(([a], [b]) => a - b).map(([, way]) => way);
        const way = order.pop()!;
        told.push(way);
        await back(s);
        await WAYS[way]!.leave(s);
        await alone(s);
        await hands(s, pick);
        await WAYS[way]!.back(s, code);
        await back(s);
        await wait(300 + 900 * pick());
      }
      assert.equal(await s.code(), code, 'nothing is written into the code');
      const counters: Record<string, number> = {};
      for (const { from, data } of s.device.traffic) {
        const status = from === 'device' && data[3] === 0x43 ? read(Uint8Array.from(data)) : undefined;
        if (status && 'counters' in status) for (const name of wrong) counters[name] = Math.max(counters[name] ?? 0, status.counters[name as 'late'] ?? 0);
      }
      assert.deepEqual(Object.entries(counters).filter(([, n]) => n), []);
      await wait(2000); // (each sound of the code has played)
      const said = await says(s); // (and Part 4, which plain MIDI has played and the code does not have)
      assert.deepEqual(Object.fromEntries(Object.entries(said).filter(([name]) => !name.startsWith('Part 4'))), undisturbed);
    } catch (e) {
      console.log(`after ${told.join(', ')}`);
      throw e;
    }
  })]);
});
