// SPDX-License-Identifier: AGPL-3.0-or-later
// The built Library in Chrome, talking to the real firmware in the simulator (simulator.ts). The page is a small
// stand-in for strudel.cc, so that this test needs no network: live.test.ts checks the real page.
// Needs `npm run build` here and `make setup simulator` in firmware/.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Browser, type Page, chromium } from 'playwright-core';
import * as recording from './recording.ts';
import { Simulator, type Traffic } from './simulator.ts';
import { published } from './strudel-page.ts';

const FILE = fileURLToPath(new URL('../dist/strudelino.min.js', import.meta.url));
const PAGE = 'https://strudel.test/';
const CONNECTED = /^\[lino\] Connected to the Device: Strudelino FM-1 firmware a development build, protocol 0\.1, Library \d+\.\d+\.\d+/;
const TICKS_PER_MS = 4;

/**
 * The parts of Strudel's page that the Library uses, and its log. Its audio clock is the page's in seconds.
 * `test.play(haps, cps)` plays a line with .lino() as Strudel's scheduler does: every 100 ms, the notes due in the
 * next 200 to 300 ms. Each hap is [begin in cycles, duration in cycles, value]; the first cycle starts in 500 ms.
 */
const STANDIN = `<!doctype html><script type="module">
  const lines = [];
  globalThis.Pattern = class Pattern {
    onSchedule(play) { lines.push(play); return this; }
    withHap() { return this; }
    withState() { return this; }
    queryArc() { return []; }
  };
  globalThis.Hap = class Hap { setContext() { return this; } };
  globalThis.test = {
    log: [],
    play(haps, cps, cycles) {
      const pattern = (globalThis.strudelMirror.repl.scheduler.pattern = {});
      const start = performance.now() / 1000 + 0.5;
      let done = 0;
      const tick = () => {
        const until = performance.now() / 1000 + 0.3;
        for (let cycle = Math.max(0, Math.floor((done - start) * cps)); cycle < cycles; cycle++) {
          for (const [begin, duration, value] of haps) {
            const t = start + (cycle + begin) / cps;
            if (t < done || t >= until) continue;
            for (const play of lines) play({ value, duration: { valueOf: () => duration } }, t, cps);
          }
        }
        done = until;
        if (done < start + cycles / cps) setTimeout(tick, 100);
      };
      tick();
      return start * 1000;
    },
  };
  globalThis.logger = (message) => test.log.push(message);
  globalThis.strudelMirror = { repl: { scheduler: { setPattern() {}, setStarted() {}, now: () => 0 }, state: {}, async evaluate() {} } };
  globalThis.applyGainCurve = (level) => level;
  globalThis.registerControl = () => ({});
  globalThis.getClockBridge = () => ({ getPerformanceTime: (seconds) => seconds * 1000 });
  await import('${PAGE}strudelino.min.js');
  new Pattern().lino();
</script>`;

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

async function open(device: Simulator) {
  const page = await (await browser.newContext()).newPage();
  await page.route(`${PAGE}**`, (route) =>
    route.request().url() === PAGE
      ? route.fulfill({ body: STANDIN, contentType: 'text/html' })
      : route.fulfill({ path: FILE, contentType: 'text/javascript' }),
  );
  await published(page, []);
  await device.attach(page);
  await page.goto(PAGE);
  return page;
}

const log = (page: Page) => page.evaluate(() => (globalThis as any).test.log as string[]);

async function until<T>(what: string, check: () => Promise<T | undefined | false>, ms = 5000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const result = await check();
    if (result) return result;
    assert.ok(Date.now() < deadline, `waited ${ms} ms for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const connected = (page: Page) => until('the connection', async () => (await log(page)).find((line) => CONNECTED.test(line)));

/** A frame's type and its session: [type, session]. A hello has its version first. */
const head = (t: Traffic) => {
  const at = t.data[3] === 0x01 ? 6 : 4;
  return [t.data[3], (t.data[at]! << 7) | t.data[at + 1]!];
};
const frames = (device: Simulator, type: number, from: Traffic['from']) =>
  device.traffic.filter((t) => t.from === from && t.data[0] === 0xf0 && t.data[3] === type);

test('the Library finds the Device, says hello, and the log gives both versions', async () => {
  const device = new Simulator();
  try {
    const page = await open(device);
    await connected(page);
    assert.equal(frames(device, 0x01, 0).length, 1, 'one hello was enough');
    assert.equal(frames(device, 0x41, 'device').length, 1, 'one welcome');
  } finally {
    await device.stop();
  }
});

test('the Device asks every second, and the Library answers each question at once', async () => {
  const device = new Simulator();
  try {
    const page = await open(device);
    await connected(page);
    const session = head(frames(device, 0x01, 0)[0]!)[1];
    await new Promise((resolve) => setTimeout(resolve, 3500));
    const questions = frames(device, 0x42, 'device').filter((t) => head(t)[1] === session);
    const answers = frames(device, 0x03, 0).map((t) => t.data[6]);
    assert.ok(questions.length >= 3, `${questions.length} questions`);
    for (const q of questions.slice(0, -1)) assert.ok(answers.includes(q.data[6]), `question ${q.data[6]} answered`);
    const time = (q: Traffic) => ((q.data[7]! << 21) | (q.data[8]! << 14) | (q.data[9]! << 7) | q.data[10]!);
    const roundtrip = (q: Traffic) => (q.data[11]! << 7) | q.data[12]!;
    for (const [a, b] of questions.slice(1).map((q, i) => [questions[i]!, q])) {
      assert.ok(Math.abs(time(b!) - time(a!) - 1000 * TICKS_PER_MS) <= TICKS_PER_MS, 'a second apart');
      assert.notEqual(roundtrip(b!), 16383, 'with the round trip of the one before');
    }
  } finally {
    await device.stop();
  }
});

test('with two pages, the last hello wins and the other page is told', async () => {
  const device = new Simulator();
  try {
    const first = await open(device);
    await connected(first);
    const second = await open(device);
    await connected(second);
    const told = await until('the first page told', async () =>
      (await log(first)).find((line) => line.startsWith('[lino] Another page has the Device')));
    assert.ok(told);
    const theirs = head(frames(device, 0x01, 1)[0]!)[1];
    await until('a question for the second page', async () =>
      frames(device, 0x42, 'device').some((t) => head(t)[1] === theirs));
    assert.ok(!(await log(second)).some((line) => line.includes('Another page')));
  } finally {
    await device.stop();
  }
});

test('keys, encoders and buttons of the Device reach the Library', async () => {
  const device = new Simulator();
  try {
    const page = await open(device);
    await connected(page);
    await device.key(4, 100);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await device.key(4, 0);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await device.turn('KNOB 1', 3);
    await device.hold('PLAY', 'SAVE');
    const delivered = await until('their messages', async () => {
      const all = await page.evaluate(() => (globalThis as any).strudelinoDelivered as { data: number[]; listeners: number }[]);
      const keys = all.filter((m) => m.data[0] !== 0xf0);
      return keys.length >= 5 && keys;
    });
    assert.deepEqual(delivered.map((m) => m.data), [[0x9f, 57, 100], [0x8f, 57, 0], [0xbf, 20, 3], [0xbf, 102, 127], [0xbf, 103, 127]]);
    assert.ok(delivered.every((m) => m.listeners === 1), "the Library's listener had them");
  } finally {
    await device.stop();
  }
});

test('a page that goes says goodbye, and the Device ends its session', async () => {
  const device = new Simulator();
  try {
    const page = await open(device);
    await connected(page);
    const session = head(frames(device, 0x01, 0)[0]!)[1];
    const after = device.traffic.length;
    // (reloaded without the Library: what the page sent as it went reaches the Device then, see simulator.ts)
    await page.route(PAGE, (route) => route.fulfill({ body: '<!doctype html>', contentType: 'text/html' }));
    await page.reload();
    await until('the goodbye', async () => frames(device, 0x02, 0).length > 0);
    assert.deepEqual(head(frames(device, 0x02, 0)[0]!), [0x02, session]);
    await until('a question with no page in control', async () =>
      device.traffic.slice(after).some((t) => t.from === 'device' && t.data[3] === 0x42 && head(t)[1] === 0), 2500);
  } finally {
    await device.stop();
  }
});

test('a pattern plays on the Device: each note at its time, with its pitch, length and level', async () => {
  const device = new Simulator();
  const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'played.wav');
  try {
    const page = await open(device);
    await connected(page);
    await new Promise((resolve) => setTimeout(resolve, 300)); // (the question after the welcome, and its round trip)
    await device.record(file);
    // note("a1 a2").s("sawtooth").clip(.5).velocity("1 .5").drift(0), at 0.5 cycles a second, for three cycles
    const haps = [[0, 0.25, { note: 'a1', s: 'sawtooth', velocity: 1, drift: 0 }], [0.5, 0.25, { note: 'a2', s: 'sawtooth', velocity: 0.5, drift: 0 }]];
    await page.evaluate((h) => (globalThis as any).test.play(h, 0.5, 3), haps);
    await new Promise((resolve) => setTimeout(resolve, 7000));
    await device.stopRecording();
    assert.deepEqual((await log(page)).filter((line) => /no sound|not a note|Too many/.test(line)), [], 'no note left out');
    recording.played(recording.read(file), 6);
  } finally {
    await device.stop();
  }
});

test("a note's envelope and pan reach the Device's voice, and a control it does not play is named once", async () => {
  const device = new Simulator();
  const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'played.wav');
  try {
    const page = await open(device);
    await connected(page);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await device.record(file);
    // note("a2").s("sawtooth").clip(.4).attack(.1).release(.3).pan(.2).lpf(500).vowel("a"), at a cycle a second, for three cycles
    const haps = [[0, 0.4, { note: 'a2', s: 'sawtooth', attack: 0.1, release: 0.3, pan: 0.2, cutoff: 500, vowel: 'a' }]];
    await page.evaluate((h) => (globalThis as any).test.play(h, 1, 3), haps);
    await new Promise((resolve) => setTimeout(resolve, 4500));
    await device.stopRecording();
    assert.equal(recording.slowAndLeft(file, 400), 3);
    assert.deepEqual((await log(page)).filter((line) => /does not play/.test(line)), [
      '[lino] The Device does not play vowel: the notes play without it.',
    ]);
  } finally {
    await device.stop();
  }
});

for (const fresh of [false, true]) {
  test(`with the cable pulled and plugged back${fresh ? ' as new ports' : ''}, the page finds the Device and plays on it again`, async () => {
    const device = new Simulator();
    const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'played.wav');
    try {
      const page = await open(device);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await connected(page);
      const haps = [[0, 0.25, { note: 'a1', s: 'sawtooth', velocity: 1, drift: 0 }], [0.5, 0.25, { note: 'a2', s: 'sawtooth', velocity: 0.5, drift: 0 }]];
      await page.evaluate((h) => (globalThis as any).test.play(h, 1, 3), haps);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await device.unplug(); // while notes go
      await until('the notice', async () =>
        (await log(page)).filter((line) => line.startsWith('[lino] No Device is connected')).length === 1);
      // (the rest of the pattern, to a port that is gone, and the Device ends the session)
      await new Promise((resolve) => setTimeout(resolve, 5500));
      const hellos = frames(device, 0x01, 0).length;
      await device.plug(fresh);
      await until('the second connection', async () => (await log(page)).filter((line) => CONNECTED.test(line)).length === 2);
      assert.equal(frames(device, 0x01, 0).length, hellos + 1, 'one hello, by itself');
      await new Promise((resolve) => setTimeout(resolve, 300)); // (the question after the welcome, and its round trip)
      await device.record(file);
      await page.evaluate((h) => (globalThis as any).test.play(h, 0.5, 3), haps);
      await new Promise((resolve) => setTimeout(resolve, 7000));
      await device.stopRecording();
      recording.played(recording.read(file), 6);
      assert.equal((await log(page)).filter((line) => line.startsWith('[lino] No Device is connected')).length, 1);
      assert.deepEqual(errors, []);
    } finally {
      await device.stop();
    }
  });
}

for (const [how, why] of [
  ['lost', /^\[lino\] The Device let this page go: its messages of \d+ seconds were lost on the way here\. Connecting again\.$/],
  ['held', /^\[lino\] The Device let this page go: its messages were held up for \d+ seconds on the way here\. Connecting again\.$/],
] as ['lost' | 'held', RegExp][]) {
  test(`after a stop, and ten seconds in which nothing reaches the page (${how}), it connects again by itself and plays`, async () => {
    const device = new Simulator();
    const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'played.wav');
    try {
      const page = await open(device);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await connected(page);
      const haps = [[0, 0.25, { note: 'a1', s: 'sawtooth', velocity: 1, drift: 0 }], [0.5, 0.25, { note: 'a2', s: 'sawtooth', velocity: 0.5, drift: 0 }]];
      await page.evaluate((h) => (globalThis as any).test.play(h, 1, 1), haps);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await page.evaluate(() => (globalThis as any).strudelMirror.repl.scheduler.setStarted(false));
      await device.silent(how);
      await new Promise((resolve) => setTimeout(resolve, 10_000)); // (the Device ends the session after five)
      assert.equal((await log(page)).filter((line) => CONNECTED.test(line)).length, 1, 'the page cannot know yet');
      await device.silent();
      await until('the second connection', async () => (await log(page)).filter((line) => CONNECTED.test(line)).length === 2);
      assert.equal((await log(page)).filter((line) => why.test(line)).length, 1, (await log(page)).join('\n'));
      assert.equal(frames(device, 0x01, 0).length, 2, 'one hello, by itself');
      await new Promise((resolve) => setTimeout(resolve, 300)); // (the question after the welcome, and its round trip)
      await device.record(file);
      await page.evaluate((h) => (globalThis as any).test.play(h, 0.5, 3), haps);
      await new Promise((resolve) => setTimeout(resolve, 7000));
      await device.stopRecording();
      recording.played(recording.read(file), 6);
      assert.equal((await log(page)).filter((line) => line.startsWith('[lino] The Device let this page go')).length, 1);
      assert.deepEqual(errors, []);
    } finally {
      await device.stop();
    }
  });
}

test('after the cable is pulled and plugged back, the page in control reconnects and the page it replaced does not', async () => {
  const device = new Simulator();
  try {
    const first = await open(device);
    await connected(first);
    const second = await open(device);
    await connected(second);
    await until('the first page told', async () =>
      (await log(first)).some((line) => line.startsWith('[lino] Another page has the Device')));
    await device.unplug();
    await new Promise((resolve) => setTimeout(resolve, 5500)); // (the Device ends the session: its questions carry 0)
    await device.plug();
    await until('the second page connected again', async () =>
      (await log(second)).filter((line) => CONNECTED.test(line)).length === 2);
    await new Promise((resolve) => setTimeout(resolve, 2500)); // (questions for the second page)
    assert.equal(frames(device, 0x01, 0).length, 1, 'the first page sent no new hello');
    assert.equal(frames(device, 0x01, 1).length, 2);
    assert.equal((await log(first)).filter((line) => CONNECTED.test(line)).length, 1);
    assert.ok(!(await log(second)).some((line) => line.includes('Another page')));
  } finally {
    await device.stop();
  }
});
