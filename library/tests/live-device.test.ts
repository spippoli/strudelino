// SPDX-License-Identifier: AGPL-3.0-or-later
// From the live https://strudel.cc to a recording of the Device: the built Library on the real page, in a muted Chrome,
// and the real firmware in the simulator as the Device on its Web MIDI (simulator.ts). Needs the network, a build, and
// `make setup simulator` in firmware/.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import * as recording from './recording.ts';
import { Simulator } from './simulator.ts';

const FILE = fileURLToPath(new URL('../dist/strudelino.js', import.meta.url));
// The address looks like the users' one, but the browser gets FILE: nothing is asked to jsDelivr.
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0';
const PATTERN = 'note("a1 a2").s("sawtooth").clip(.5).velocity("1 .5").lino()';

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

async function until<T>(what: string, check: () => Promise<T | undefined | false>, ms = 15_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const result = await check();
    if (result) return result;
    assert.ok(Date.now() < deadline, `waited ${ms} ms for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

test(`${PATTERN} on strudel.cc plays on the Device at its time, with its pitch, length and level`, async () => {
  const device = new Simulator();
  const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'played.wav');
  try {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(`${ADDRESS}**`, (route) =>
      route.fulfill({ path: FILE, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }),
    );
    await page.addInitScript(() => {
      const log: string[] = ((globalThis as any).lino = []);
      document.addEventListener('strudel.log', (e) => log.push((e as CustomEvent).detail.message));
    });
    await device.attach(page);
    await page.goto('https://strudel.cc/');
    await page.waitForFunction(() => (globalThis as any).strudelMirror && (globalThis as any).Pattern);
    await page.click('.cm-content'); // Chrome allows sound only after a click
    await page.evaluate((code) => (globalThis as any).strudelMirror.setCode(code), `await import('${ADDRESS}')\n${PATTERN}`);
    await page.keyboard.press('Control+Enter');
    const log = () => page.evaluate(() => (globalThis as any).lino as string[]);
    await until('the connection', async () => (await log()).some((line) => line.startsWith('[lino] Connected')));
    await new Promise((resolve) => setTimeout(resolve, 2000)); // (Strudel's own clock settles)
    await device.record(file);
    await new Promise((resolve) => setTimeout(resolve, 8000));
    await device.stopRecording();
    await page.keyboard.press('Control+.');
    assert.deepEqual((await log()).filter((line) => /\[lino\].*(no sound|not a note|Too many|missing|Missing)/.test(line)), []);
    assert.deepEqual(errors, []);
    recording.played(recording.read(file), 6);
  } finally {
    await device.stop();
  }
});
