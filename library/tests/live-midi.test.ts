// SPDX-License-Identifier: AGPL-3.0-or-later
// Strudel's own .midi() on the live https://strudel.cc, playing the firmware in the simulator without the Library (protocol/protocol.md, section 11). Needs
// the network and `make setup simulator` in firmware/.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import { PORT_NAME } from '../src/device.ts';
import { wait } from './hands.ts';
import * as recording from './recording.ts';
import { blocks, section } from './reference.ts';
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

test('the code of the Play page: notes and drums, then a pattern with its controls', async () => {
  const [notes] = blocks(section('Plain MIDI', 'play')), [map, mapped] = blocks(section('Control changes', 'play'));
  await playing(notes!, async (_, device) => {
    await wait(2500);
    const sent = new Set(device.traffic.filter((t) => t.from === 0 && (t.data[0]! & 0xf0) === 0x90 && t.data[2]).map((t) => `${t.data[0]! & 15} ${t.data[1]}`));
    assert.deepEqual([...sent].sort(), ['0 45', '0 48', '0 52', '9 36', '9 38', '9 42']);
    assert.ok(recording.rms((await heard(device, 1000)).x) > 0.01);
    assert.equal(await device.keysPlay(), 'Part 1, sawtooth');
  });
  await playing(map! + mapped!, async (_, device) => {
    await wait(2500);
    const [, lpf, lpq] = await device.rows();
    const [cutoff, resonance] = [lpf, lpq].map((row) => Number(row!.split('|')[3]));
    assert.ok(cutoff! > 280 && cutoff! < 3150 && Math.abs(resonance! / 8 - 1) < 0.04, `${lpf} ${lpq}`);
  });
});

/** The first number on MIDI's scale that gives each value, by the curves of protocol.md, section 11. */
const SENT: Record<number, number> = {
  10: 32, 91: 32, // pan 0.25, room 0.25
  71: Math.round((127 * 12) / 50), // lpq
  72: Math.round(127 * Math.sqrt(0.5 / 8)), 73: Math.round(127 * Math.sqrt(0.02 / 8)), 75: Math.round(127 * Math.sqrt(0.2 / 8)),
  74: Math.round(127 * (900 / 20000) ** 0.25),
};

test('the midimaps line of the protocol sends the units of Strudel, and they change the sound', () => {
  const document = readFileSync(new URL('../../protocol/protocol.md', import.meta.url), 'utf8');
  const map = /```js\n(midimaps\([\s\S]*?)```/.exec(document)![1]!;
  assert.ok(section('Control changes', 'play').includes(map.trim()), 'the Play page has the same line');
  const line = `note("a2*2").pan(.25).room(.25).lpf(900).lpq(12).attack(.02).decay(.2).release(.5).midimap('lino').midi('${PORT_NAME}')`;
  return playing(`${map}\n${line}`, async (_, device) => {
    const sent = device.traffic.filter((t) => t.from === 0 && t.data[0] === 0xb0);
    assert.ok(sent.length > 14, `${sent.length} CCs`);
    const values = new Map(sent.map((t) => [t.data[1]!, t.data[2]!]));
    assert.deepEqual(Object.fromEntries(values), SENT);
    const [, ...rows] = await device.rows();
    const shown = rows.map((r) => Number(r.split('|')[3]));
    const near = [900, 12, 0.5, 0.25];
    shown.forEach((value, k) => assert.ok(Math.abs(value / near[k]! - 1) < 0.04, `${value}, not ${near[k]}`));
  });
});
