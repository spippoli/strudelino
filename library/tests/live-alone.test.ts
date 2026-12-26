// SPDX-License-Identifier: AGPL-3.0-or-later
// The simulated Device without its page, and what the live https://strudel.cc finds when it is back (docs/adr/0008). Needs what live-device.test.ts needs.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import { LOAD, playing, wait } from './hands.ts';

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

const SONG = 'bass: note("a1*8").s("sawtooth").lpf(slider(800, 100, 5000)).room(slider(.25)).lino()\n' +
  'drums: s("bd*2, hh*4").decay(.2).room(.5).lino()\nlead: s("supersaw").lpf(slider(2000, 100, 8000)).keys()';
const SLIDERS = ['lpf|bass|800', 'room|bass|.25', 'lpf|lead|2000', '||'];

type Hands = Parameters<Parameters<typeof playing>[2]>[0];
/** the control, the Block or Part, and the number of each row */
const rows = async (s: Hands) => (await s.device.rows()).slice(-4).map((row) => row.split('|').slice(1, 4).join('|'));

/** its second knob has a control of its own */
const alone = (s: Hands) => until('the Device alone', async () => /^(lpq|distort)\|/.test((await rows(s))[1]!));

async function until(what: string, check: () => Promise<boolean>, ms = 9000) {
  for (const end = Date.now() + ms; !(await check()); await wait(50)) assert.ok(Date.now() < end, what);
}

/** Turns what the page has left on the Device: the sounds of the keys, of the Part and of the drums, from the code's values. */
async function change(s: Hands) {
  const lpf = async () => (await rows(s))[0]!;
  await s.device.turn('PRESETS', 9);
  await wait(60);
  for (const [name, code] of [['lead', 'lpf|lead|2000'], ['Drums', 'decay|Drums|0.2'], ['Part 1', 'lpf|Part 1|800']] as const) {
    assert.equal(await lpf(), code, `${name}: the code's value`);
    await s.device.turn('KNOB 1', -30);
    await wait(60);
    assert.notEqual(await lpf(), code);
    await s.device.turn('PRESETS', -1);
    await wait(60);
  }
}

type Way = { leave: (s: Hands) => Promise<unknown>; back: (s: Hands) => Promise<unknown> };
const WAYS: Record<string, Way> = {
  'a pulled cable': { leave: (s) => s.device.unplug(), back: (s) => s.device.plug() },
  'five seconds of silence': { leave: async (s) => s.device.silent('lost'), back: async (s) => s.device.silent() },
  'a reload': {
    leave: (s) => s.page.reload(),
    back: async (s) => {
      await s.page.waitForFunction(() => (globalThis as any).strudelMirror && (globalThis as any).registerSound);
      await s.page.click('.cm-content');
      await s.evaluate(LOAD + SONG);
    },
  },
};

describe('the Device alone, and its page back', { concurrency: 4 }, () => {
  for (const [name, { leave, back }] of Object.entries(WAYS)) {
    test(`${name}: the knobs move the sounds that are there, and the code wins when it is back, unchanged`, () => playing(browser, SONG, async (s) => {
      const code = await s.code();
      assert.deepEqual(await rows(s), SLIDERS);
      await leave(s);
      await alone(s);
      await change(s);
      assert.deepEqual(await s.device.lights(), []);
      await back(s);
      await until("the page's sliders", async () => (await rows(s)).join() === SLIDERS.join());
      assert.equal(await s.code(), code, 'nothing is written into the code');
      if (name !== 'a reload') await s.evaluate(code); // (what the keys alone play comes with an evaluation)
      await wait(1500);
      await s.turn(1, 1);
      assert.notEqual((await s.sliders())[0]!.text, '800', 'the knobs are its own');
      await s.turn(1, -1);
      await wait(500);

      // without it again: every sound is the code's
      await s.device.unplug();
      await alone(s);
      assert.equal(await s.device.keysPlay(), 'Part 1, sawtooth', 'the choice stays');
      await change(s);
      await s.device.plug();
      await wait(1000);
    }));
  }

  test('a restarted Device plays the code again, and its knobs are the page\'s', () => playing(browser, SONG, async (s) => {
    await s.device.unplug();
    await alone(s);
    await change(s);
    await s.device.plug();
    await s.device.restart();
    await until("the page's sliders", async () => (await rows(s)).join() === SLIDERS.join());
    await wait(1500);
    assert.equal(await s.device.keysPlay(), 'lead');
    await s.device.unplug();
    await alone(s);
    await change(s);
    await s.device.plug();
    await wait(1000);
  }));
});
