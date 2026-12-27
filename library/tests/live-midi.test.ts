// SPDX-License-Identifier: AGPL-3.0-or-later
// Strudel's own .midi() on the live https://strudel.cc, playing the firmware in the simulator without the Library (protocol/protocol.md, section 11). Needs
// the network and `make setup simulator` in firmware/.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import { PORT_NAME } from '../src/device.ts';
import { wait } from './hands.ts';
import * as recording from './recording.ts';
import { Simulator } from './simulator.ts';
import { openStrudel } from './strudel-page.ts';

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

type Page = Awaited<ReturnType<typeof openStrudel>>;

async function playing(code: string, check: (s: Page, device: Simulator) => Promise<void>) {
  const device = new Simulator();
  try {
    const s = await openStrudel(browser, undefined, [], (page) => device.attach(page));
    await s.evaluate(code);
    await check(s, device);
    assert.equal(await s.evalError(), undefined);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
}

/** What the Device plays in so many ms. */
async function heard(device: Simulator, ms: number) {
  const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'midi.wav');
  await device.record(file);
  await wait(ms);
  await device.stopRecording();
  return recording.read(file);
}

describe("Strudel's own .midi()", { concurrency: 3 }, () => {
  test('plays the notes of a channel for their length, as loud as their velocity', () =>
    playing(`note("a2 e3").s("sawtooth").clip(.5).velocity("1 .5").midi('${PORT_NAME}')`, async (_, device) => {
      const r = await heard(device, 4500);
      const found = recording.notes(r).filter((n) => n.start > 0 && n.end < r.x.length - 1);
      assert.ok(found.length >= 3, `${found.length} notes`);
      const peaks: Record<string, number> = {};
      for (const n of found) {
        const x = r.x.subarray(n.start + 2000, n.start + 8000);
        const name = recording.tone(x, r.rate, 110) > recording.tone(x, r.rate, 164.81) ? 'a2' : 'e3';
        peaks[name] = recording.rms(x);
        const ms = ((n.end - n.start) * 1000) / r.rate;
        assert.ok(Math.abs(ms - 510) < 25, `${name}: ${ms.toFixed(0)} ms, half of a second and 10 ms of release`);
      }
      assert.ok(Math.abs(peaks.a2! / peaks.e3! - 2) < 0.1, JSON.stringify(peaks));
      assert.equal(await device.keysPlay(), 'Part 1, sawtooth');
    }));

  test('plays the drums on channel 10, and a pattern of drum names says nothing', () =>
    playing(`$: note("36*4").midichan(10).midi('${PORT_NAME}')\n$: s("sd*4").midichan(10).midi('${PORT_NAME}')`, async (_, device) => {
      assert.ok(recording.rms((await heard(device, 1500)).x) > 0.01);
      assert.equal(await device.keysPlay(), 'Drums');
      const drums = device.traffic.filter((t) => t.from === 0 && (t.data[0]! & 0xf0) === 0x90).map((t) => t.data.slice(0, 2).join());
      assert.deepEqual([...new Set(drums)], ['153,36']);
    }));

  test('leaves no note hanging after a stop, and PLAY releases one whose end got lost', () =>
    playing(`note("a2").s("sawtooth").clip(8).midi('${PORT_NAME}')`, async (s, device) => {
      await wait(500);
      assert.ok(recording.rms((await heard(device, 300)).x) > 0.01, 'a long note');
      device.lose(0); // (the note off that would come)
      await s.page.keyboard.press('Control+.');
      await wait(500);
      assert.ok(recording.rms((await heard(device, 300)).x) > 0.01, 'it hangs');
      await device.hold('PLAY');
      await wait(100);
      await device.hold();
      assert.equal(recording.rms((await heard(device, 300)).x), 0);
    }));
});
