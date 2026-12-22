// SPDX-License-Identifier: AGPL-3.0-or-later
// Which Part each Block plays on, from the live https://strudel.cc to the real firmware in the simulator. A Block is
// told by its pitch in the bundles that the page sends. Needs what live-device.test.ts needs.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import { readBundle } from './fake-device.ts';
import * as recording from './recording.ts';
import { Simulator } from './simulator.ts';
import { openStrudel } from './strudel-page.ts';

const FILE = fileURLToPath(new URL('../dist/strudelino.min.js', import.meta.url));
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0'; // (the browser gets FILE)
const LOAD = `await import('${ADDRESS}')\n`;

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

/** A Block that plays one note on every beat, the first at the very start of the song. */
const block = (label: string, note: number | string, end = '.lino()') => `${label}: note("${note}*4").s("sawtooth").clip(.5)${end}`;

/** strudel.cc with the Library loaded, a connected Device and nothing playing. */
async function withDevice(check: (s: Awaited<ReturnType<typeof ready>>) => Promise<void>) {
  const device = new Simulator();
  try {
    const s = await ready(device);
    await check(s);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
}

async function ready(device: Simulator) {
  let index = 0;
  const s = await openStrudel(browser, { address: ADDRESS, file: FILE }, [], async (page) => {
    index = await device.attach(page);
  });
  await s.evaluate(`${LOAD}silence`);
  assert.ok((await s.lino()).some((line) => line.startsWith('[lino] Connected')), 'the Device is connected');
  const stop = () => s.page.keyboard.press('Control+.');
  await stop();
  return {
    ...s,
    device,
    stop,
    /** Evaluates the Blocks and plays them for 4 s: the Parts of each pitch, over every note sent since the start. */
    async parts(...blocks: string[]) {
      const from = device.time;
      await s.evaluate(LOAD + blocks.join('\n'));
      const parts: Record<number, number[]> = {};
      for (const t of device.traffic) {
        if (t.from !== index || t.at < from || t.data[0] !== 0xf0 || t.data[3] !== 0x10) continue;
        for (const n of readBundle(t.data).notes) {
          const of = (parts[n.pitch / 128] ??= []);
          if (!of.includes(n.part)) of.push(n.part);
        }
      }
      return parts;
    },
    /** our messages about Parts */
    shared: async () => (await s.lino()).filter((line) => line.includes('No Part is left')),
  };
}

test('labels with the same sound play on different Parts from the first note, and $: Blocks share one', () =>
  withDevice(async (s) => {
    const song = [block('bass', 33), block('lead', '<72 57!999>'), block('$', 60), block('$', 64)];
    const expected = { 33: [1], 57: [2], 60: [3], 64: [3], 72: [2] }; // (72 is lead's very first note)
    assert.deepEqual(await s.parts(...song), expected);
    await s.stop();
    assert.deepEqual(await s.parts(...song), expected, 'also after stop and play');
    assert.equal(await s.evalError(), undefined);
    assert.deepEqual(await s.shared(), []);
  }));

test('a Block keeps its Part when others are added, moved, muted or played alone, while playing', () =>
  withDevice(async (s) => {
    const bass = block('bass', 33), lead = block('lead', 57), pad = block('pad', 60);
    assert.deepEqual(await s.parts(bass, lead), { 33: [1], 57: [2] });
    assert.deepEqual(await s.parts(pad, lead, bass), { 33: [1], 57: [2], 60: [3] });
    await s.parts(`_${bass}`, pad, lead, block('keys', 64)); // (bass muted, and a new Block)
    assert.deepEqual(await s.parts(block('keys', 64), pad, lead, bass), { 33: [1], 57: [2], 60: [3], 64: [4] });
    await s.parts(`S${lead}`, bass);
    assert.deepEqual(await s.parts(bass, lead), { 33: [1], 57: [2] });
  }));

test('.lino(2) plays on Part 2, on the Device too, and a Part that is not one stops the evaluation', () =>
  withDevice(async (s) => {
    const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'played.wav');
    await s.device.record(file);
    assert.deepEqual(await s.parts(block('$', 33, '.lino(2)')), { 33: [2] });
    await s.device.stopRecording();
    assert.ok(recording.notes(recording.read(file)).length >= 4, 'the Device sounds');
    assert.deepEqual(await s.parts(block('bass', 57), block('$', 33, '.lino(2)')), { 33: [2], 57: [1] });
    for (const [wrong, named] of [['5', '5'], ['0', '0'], ['"<1 2>"', 'a pattern or an object']]) {
      assert.deepEqual(await s.parts(block('bass', 40, `.lino(${wrong})`)), { 33: [2], 57: [1] }, 'what played goes on');
      assert.equal(await s.evalError(), `[lino] .lino() takes a Part from 1 to 4, such as .lino(2), or nothing: ${named} is not one.`);
    }
  }));

test('a fifth line shares a Part, and the log names both once per evaluation', () =>
  withDevice(async (s) => {
    const song = ['bass', 'lead', 'keys', 'arp', 'pad'].map((label, k) => block(label, 40 + k));
    for (const evaluation of [1, 2]) {
      assert.deepEqual(await s.parts(...song), { 40: [1], 41: [2], 42: [3], 43: [4], 44: [1] });
      assert.deepEqual(await s.shared(), Array(evaluation).fill(
        '[lino] No Part is left for "pad": the Device has 4 synth Parts. It shares Part 1.'));
    }
  }));

test('all(lino) follows the labels, the sounds and the Parts chosen by hand', () =>
  withDevice(async (s) => {
    const song = [block('bass', 33, ''), block('lead', 57, '.lino(4)'), block('$', 60, ''), block('$', 64, ''), 'all(lino)'];
    assert.deepEqual(await s.parts(...song), { 33: [1], 57: [4], 60: [2], 64: [2] });
    assert.deepEqual(await s.parts(...song.slice(0, -1), 'all(x => x.fast(2).lino())'), { 33: [1], 57: [4], 60: [2], 64: [2] });
    assert.equal(await s.evalError(), undefined);
  }));
