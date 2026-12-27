// SPDX-License-Identifier: AGPL-3.0-or-later
// The page stopped for a while on the live https://strudel.cc, by Chrome or by the computer, with the firmware in the simulator: the Device lets it go,
// and when the page is back it connects by itself, its notes are on time, and none of those that it missed is played. Needs what
// live-device.test.ts needs.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type Browser, type BrowserServer, chromium, type Page } from 'playwright-core';
import { readBundle } from './fake-device.ts';
import { ADDRESS, FILE, LOAD, wait } from './hands.ts';
import * as recording from './recording.ts';
import { Simulator } from './simulator.ts';
import { openStrudel } from './strudel-page.ts';

/** A note on the Device every 125 ms, and the page's own times of the same notes, in ms since 1970. */
const NOTES = '$: note("a2*16").s("sine").gain(.2).lino()\n' +
  '$: note("a2*16").onSchedule((hap, t) => (globalThis.planned ??= []).push([performance.now(), performance.timeOrigin + getClockBridge().getPerformanceTime(t)]), true)\n' +
  '$: note("a4").gain(.01)';
/** How far a note may be from the page's own time, in ms: the simulator follows the wall in steps (live-device.test.ts). */
const NEAR = 30;
const TICKS_PER_MS = 4;

let server: BrowserServer;
let browser: Browser;
before(async () => {
  server = await chromium.launchServer({ channel: 'chrome', args: ['--mute-audio'] });
  browser = await chromium.connect(server.wsEndpoint());
});
after(async () => {
  await browser?.close();
  await server?.close();
});

async function until(what: string, check: () => Promise<boolean>, ms = 9000) {
  for (const end = Date.now() + ms; !(await check()); await wait(50)) assert.ok(Date.now() < end, what);
}

async function playing(check: (s: Awaited<ReturnType<typeof open>>, device: Simulator) => Promise<void>, on = browser) {
  const device = new Simulator();
  try {
    await check(await open(on, device), device);
  } finally {
    await device.stop();
  }
}

async function open(on: Browser, device: Simulator) {
  let index = 0;
  const s = await openStrudel(on, { address: ADDRESS, file: FILE }, [], async (page) => {
    index = await device.attach(page);
  });
  await s.evaluate(LOAD + NOTES);
  const sessions = async () => (await s.lino()).filter((line) => line.startsWith('[lino] Connected')).length;
  assert.equal(await sessions(), 1);
  /** The notes that went to the Device since then: when they went and when they play, in ms since 1970. */
  const sent = (since: number) =>
    device.traffic.filter((t) => t.from === index && t.at >= since && t.data[0] === 0xf0 && t.data[3] === 0x10).flatMap((t) =>
      readBundle(t.data).notes.map((n) => {
        const now = t.at * TICKS_PER_MS;
        const ahead = (((n.time - now) % 16384) + 16384) % 16384;
        return { sentAt: device.began + t.at, at: device.began + t.at + (ahead > 8192 ? ahead - 16384 : ahead) / TICKS_PER_MS };
      }));
  return {
    ...s,
    index,
    sent,
    sessions,
    /** The Device alone: its screen says so, and it makes no sound. */
    async alone() {
      await until('the Device lets the page go', async () => (await device.rows())[1]!.includes('Part 1'), 7000);
      assert.deepEqual(await device.lights(), []);
      const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'alone.wav');
      await wait(500);
      await device.record(file);
      await wait(500);
      await device.stopRecording();
      assert.deepEqual(recording.notes(recording.read(file)), [], 'no note hangs');
    },
    /** Within a few seconds the page has the Device again, every note goes on time, and nothing missed was played late. `since`: on the Device's time. */
    async goesOn(since: number, times = 2) {
      await until('it connects again', async () => (await sessions()) >= times, 6000);
      await wait(3500);
      const from = device.time - 2000;
      await wait(500);
      const planned = (await s.page.evaluate(() => (globalThis as any).planned as [number, number][])).map(([, at]) => at).filter(Number.isFinite);
      const notes = sent(from);
      assert.ok(notes.length >= 14, `${notes.length} notes in two seconds`);
      for (const { at } of notes) {
        const off = Math.min(...planned.map((p) => Math.abs(at - 3.5 - p)));
        assert.ok(off < NEAR, `a note ${off.toFixed(1)} ms from its time`);
      }
      // a burst would be many notes at one time, or notes whose time is over
      const all = sent(since);
      for (const n of all) {
        assert.ok(n.at > n.sentAt - NEAR, `a note sent ${(n.sentAt - n.at).toFixed(0)} ms after its time`);
        assert.ok(all.filter(({ at }) => Math.abs(at - n.at) < 20).length === 1, 'two notes at once');
      }
      const problems = (await s.lino()).filter((line) => /late|never|too many|Too many|damaged/.test(line));
      assert.deepEqual(problems, []);
      assert.deepEqual(s.errors, []);
      assert.notEqual((await device.lights()).length, 0);
    },
  };
}

/** Frozen or not. The tests' own calls run in a frozen page too, so that the Device's messages are kept aside, as Chrome does with those of Web MIDI. */
const lifecycle = async (page: Page, device: Simulator, state: 'frozen' | 'active') => {
  if (state === 'frozen') await device.silent('queued');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.setWebLifecycleState', { state });
  await cdp.detach();
  if (state === 'active') await device.silent();
};

describe('a page that stops and is back', { concurrency: 2 }, () => {
  test('a tab that Chrome freezes, for longer than the Device waits', () => playing(async (s, device) => {
    await lifecycle(s.page, device, 'frozen');
    await s.alone();
    await wait(4000);
    const since = device.time;
    await lifecycle(s.page, device, 'active');
    await s.goesOn(since);
  }));

  test('a tab that Chrome freezes for two seconds keeps the Device', () => playing(async (s, device) => {
    await lifecycle(s.page, device, 'frozen');
    await wait(2000);
    const since = device.time;
    await lifecycle(s.page, device, 'active');
    await s.goesOn(since, 1);
    assert.equal(await s.sessions(), 1);
  }));

  for (const ms of [2000, 60_000]) {
    test(`a computer that sleeps for ${ms / 1000} seconds, while the FM-1 goes on by its battery`, () => playing(async (s, device) => {
      const since = device.time + ms;
      await device.jump(ms);
      await s.goesOn(since, ms > 5000 ? 2 : 1);
    }));
  }

  test('a computer that sleeps and takes the power from USB', () => playing(async (s, device) => {
    await device.unplug();
    await device.jump(30_000);
    await s.alone();
    const since = device.time;
    await device.plug(true);
    await s.goesOn(since);
  }));

  // Chrome does not discard a tab that a program drives, as here. What was seen by hand, in a Chrome of its own: the page ends without a goodbye, and it is
  // loaded again at its address when the tab is shown, with the code of the last evaluation, stopped.
  test('a tab that Chrome discards is a new page, with the code of its last play, and plays after another', () => playing(async (s, device) => {
    const code = await s.page.evaluate(() => (globalThis as any).strudelMirror.code as string);
    await s.page.evaluate((c) => (globalThis as any).strudelMirror.setCode(c), `${code} // typed after play`);
    device.lose(s.index);
    await s.page.reload();
    device.lose(s.index, false);
    await s.alone();
    await s.page.waitForFunction(() => (globalThis as any).strudelMirror?.code);
    assert.equal(await s.page.evaluate(() => (globalThis as any).strudelMirror.code), code);
    assert.equal(await s.sessions(), 0, 'nothing connects before a play');
    const since = device.time;
    await s.page.click('.cm-content');
    await s.evaluate(code);
    await s.goesOn(since, 1);
  }));

  // (why the page cannot come back as it was, playing: Chrome keeps no page that asked for Web MIDI)
  test('a page that is left lets the Device go at once', () => playing(async (s, device) => {
    const left = device.time;
    await s.page.goto('https://strudel.cc/embed');
    await s.alone();
    assert.ok(device.time - left < 4000, `${device.time - left} ms`);
  }));
});

test('the whole browser stops for ten seconds', async () => {
  const own = await chromium.launchServer({ channel: 'chrome', args: ['--mute-audio'] });
  const pid = own.process().pid!; // (it leads a group of its own)
  try {
    await playing(async (s, device) => {
      process.kill(-pid, 'SIGSTOP');
      try {
        await s.alone();
        await wait(4000);
      } finally {
        process.kill(-pid, 'SIGCONT');
      }
      await s.goesOn(device.time);
    }, await chromium.connect(own.wsEndpoint()));
  } finally {
    await own.close();
  }
});
