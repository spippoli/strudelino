// SPDX-License-Identifier: AGPL-3.0-or-later
// The steps of the self-test after the controls, on their ways that are not the good one: the sound, the delay, the cable and the questions about strudel.cc. The good one is in
// self-test.test.ts, and what the delay step finds is checked in delay.test.ts. Needs `make simulator` in firmware/.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Simulator } from '../../library/tests/simulator.ts';
import { read, type Status } from '../../library/src/protocol.ts';
import { buildSite, serve } from './site.ts';
import { browser, connect, type Options, site, skipOn, type Test, wait, withDevice } from './tester.ts';

/** Straight to the sound, on a browser whose own sound settles soon. */
const from = (run: (t: Test) => Promise<void>, options: Options & { set?: (device: Simulator) => unknown } = {}) => withDevice(async (t) => {
  await connect(t);
  await t.press('Skip the minute');
  await t.press('Skip the rest');
  await t.press('Skip it');
  await t.says(/four soft notes/);
  await run(t);
}, { settles: 2000, ...options });
const toDelay = async (t: Test) => {
  await t.press('Skip it');
  await t.says(/Is the FM-1 in time/);
};
const toCable = async (t: Test) => {
  await toDelay(t);
  await t.press('Skip it');
  await t.says(/pull its USB cable out/);
};

describe('the sound', { concurrency: 3 }, () => {
  test('not heard: what to look at, and heard after that', () => from(async (t) => {
    await t.press('Play the notes');
    await t.press('No');
    await t.says(/Turn MASTER up.*headphone jack/);
    assert.equal((await t.report()).sound, 'not heard');
    await t.press('Play them again');
    await t.press('I hear them now');
    await t.says(/Is the FM-1 in time/);
    assert.equal((await t.report()).sound, 'heard at the second try');
  }));

  test('never heard: it is in the report, and the test goes on and can be done again', () => from(async (t) => {
    await t.press('Play the notes');
    await t.press('No');
    await t.press('Still nothing');
    await t.says(/Is the FM-1 in time/);
    assert.match(await t.page.locator('#r-sound').innerText(), /^Not good/);
    await t.press('Skip it');
    await t.press('Skip it');
    await t.says(/free again/);
    assert.equal((await t.report()).sound, 'not heard');
    await t.press('Play the notes');
    await t.says(/four soft notes/);
    await t.press('Play the notes');
    await t.press('Yes');
    await t.says(/free again/); // (what was done or skipped is not asked for again)
    assert.equal((await t.report()).sound, 'heard');
  }));
});

describe('the delay', { concurrency: 3 }, () => {
  const ask = async (t: Test) => {
    const output = t.page.getByLabel('The sound of the computer comes out of');
    if (!await output.inputValue()) await output.selectOption("the computer's speakers");
    await t.press('Start the clicks');
  };
  const start = async (t: Test) => {
    await ask(t);
    await t.says(/^Two clicks/);
  };

  test('the slider, with the mouse, the keyboard and the buttons, moves the clicks of the FM-1, and the line can be copied', () => from(async (t) => {
    await toDelay(t);
    await start(t);
    const slider = t.page.getByLabel('The FM-1 plays');
    const says = async () => [await slider.inputValue(), await t.page.locator('#shifted').textContent(), await slider.getAttribute('aria-valuetext')];
    assert.deepEqual(await says(), ['0', 'as it is', 'as it is']);
    assert.deepEqual([await slider.getAttribute('min'), await slider.getAttribute('max')], ['-100', '1000']);
    await slider.focus();
    await t.page.keyboard.press('ArrowRight');
    assert.deepEqual(await says(), ['1', '1 ms later', '1 ms later']);
    await t.press('10 ms later');
    await t.press('1 ms later');
    assert.equal((await says())[0], '12');
    for (let i = 0; i < 3; i++) await t.press('10 ms earlier');
    await t.press('1 ms earlier');
    assert.deepEqual(await says(), ['-19', '19 ms earlier', '19 ms earlier']);
    await slider.fill('-100');
    await t.press('1 ms earlier');
    assert.equal((await says())[0], '-100', 'no further than lino.latencyMs() goes');
    await wait(3000); // (so early, its clicks still reach the FM-1 in time)
    assert.equal(await t.page.locator('#line').isVisible(), false);
    await t.press('They are one');
    await t.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await t.press('Copy the line');
    await t.page.locator('#line-copied', { hasText: 'Copied.' }).waitFor();
    assert.equal(await t.page.evaluate(() => navigator.clipboard.readText()), 'lino.latencyMs(-100)');
    assert.match(await t.page.locator('#line').innerText(), /remove it before you share a pattern/);
    const status = t.device.traffic.filter(({ from, data }) => from === 'device' && data[3] === 0x43).at(-1)!, { counters } = read(Uint8Array.from(status.data)) as Status;
    assert.deepEqual([counters.lost, counters.late, counters['too late']], [0, 0, 0]);
  }));

  test('done again for another output, both stay in the report, and what was said of the first is not said of the second', () => from(async (t) => {
    await toDelay(t);
    const output = t.page.getByLabel('The sound of the computer comes out of');
    await output.selectOption('the FM-1 itself');
    assert.match(await t.page.locator('#through').innerText(), /the computer plays through the FM-1.*choose them in its sound settings/);
    await start(t);
    await t.page.locator('#shift').fill('31');
    await t.press('They are one');
    await t.says(/31 ms later/);
    await t.press('Do it again with another output');
    await t.says(/Is the FM-1 in time/);
    assert.equal(await output.inputValue(), '');
    assert.ok(await t.page.locator('#through').isHidden());
    await output.selectOption('Bluetooth');
    await t.press('Start the clicks');
    await t.says(/Wait a little/); // (what was learned of the first does not hold)
    await t.says(/^Two clicks/);
    assert.equal(await t.page.locator('#shift').inputValue(), '0');
    await t.page.locator('#shift').fill('9');
    await t.press('They are one');
    await t.says(/there is nothing to set/);
    const r = await t.report();
    assert.deepEqual([r.delay, r['audio output'], r.delays], ['9 ms, by ear', 'Bluetooth', '1 31 ms, the FM-1 itself; 2 9 ms, Bluetooth']);
  }));

  test('the clicks wait until it is said which output it is, and not to know is an answer', () => from(async (t) => {
    await toDelay(t);
    const output = t.page.getByLabel('The sound of the computer comes out of');
    assert.equal(await output.locator('option').first().textContent(), 'Choose one');
    await t.press('Start the clicks');
    await t.complains(/Choose an answer below.*"I do not know" is one too/);
    assert.equal(await t.page.evaluate(() => document.activeElement!.id), 'output', 'the keyboard is where the answer goes');
    await output.selectOption('I do not know');
    assert.equal(await t.page.locator('#alert').textContent(), '');
    assert.equal((await t.report())['audio output'], 'the tester does not know');
    await start(t);
    assert.ok(await output.isHidden());
    await t.press('They are one');
    assert.equal((await t.report()).delays, '1 0 ms, the tester does not know');
  }));

  test('not both heard: what to do, and the report says so when it is skipped', () => from(async (t) => {
    await toDelay(t);
    await start(t);
    await t.press('I do not hear both');
    await t.complains(/Turn up the volume/);
    await t.press('Skip it');
    await t.says(/pull its USB cable out/);
    assert.equal((await t.report()).delay, 'not measured, the tester did not hear both clicks');
  }));

  test('the wait says how long it is, and can be skipped', () => from(async (t) => {
    await toDelay(t);
    await ask(t);
    await t.says(/Wait a little/);
    const left = parseInt((await t.page.locator('#note').textContent())!);
    assert.ok(left > 5 && left <= 45, `${left} seconds`);
    assert.ok(await t.page.getByRole('progressbar').isVisible());
    assert.ok(await t.page.locator('#aligning').isHidden(), 'the slider is there before the clicks');
    await t.press('Skip it');
    await t.says(/pull its USB cable out/);
    assert.equal((await t.report()).delay, 'not measured, skipped');
  }, { settles: 45_000 }));

  test('a browser that does not say when its sound is heard: not measured, and it is not the fault of the FM-1', () => from(async (t) => {
    await toDelay(t);
    await ask(t);
    await t.says(/does not say when its sound is heard/, 25_000);
    await t.press('Go on');
    assert.match((await t.report()).delay!, /^not measured, the browser does not say/);
  }, { script: { run: () => (AudioContext.prototype.getOutputTimestamp = () => ({ contextTime: 0, performanceTime: 0 })) } }));

  test('a sound whose clock never holds still: the page says so, and the clicks come once it does', () => from(async (t) => {
    await toDelay(t);
    await ask(t);
    await t.page.locator('#note', { hasText: 'A moment more' }).waitFor();
    await t.says(/does not settle/, 30_000);
    assert.match(await t.page.locator('#note').innerText(), /another sound output/);
    await t.press('Try again');
    await t.says(/Is the FM-1 in time/);
    const r = await t.report();
    assert.deepEqual([r.delay, r.delays], ['not measured, the sound of the browser did not settle', '1 not measured']);
    await t.page.evaluate(() => ((window as any).calm = true));
    await ask(t);
    await t.says(/^Two clicks/, 20_000);
  }, { steady: false, script: { run: () => {
    // Chrome's audio clock as it was on Linux without a sound server: 5 ms a second slow, and every three seconds it jumps back to where it should be.
    let behind = 0;
    const seconds = () => {
      const now = performance.now();
      if (!(window as any).calm) behind = (now % 3000) / 200;
      return Math.max(0, now - behind) / 1000;
    };
    Object.defineProperty(BaseAudioContext.prototype, 'currentTime', { get: seconds });
    AudioContext.prototype.getOutputTimestamp = () => ({ contextTime: Math.max(0, seconds() - 0.03), performanceTime: performance.now() });
  } } }));

  test('the cable comes out in the middle: the test waits for it, and learns the browser\'s sound again', () => from(async (t) => {
    await toDelay(t);
    await start(t);
    await t.device.unplug();
    await t.complains(/Plug it in again/);
    assert.ok(await t.page.locator('#delay').isHidden());
    await t.device.plug(true);
    await t.says(/Wait a little/);
    await t.says(/^Two clicks/);
    assert.equal((await t.report())['connection lost'], '1');
  }));
});

describe('the cable', { concurrency: 3 }, () => {
  for (const fresh of [true, false])
    test(`it comes back by itself, with ${fresh ? 'ports that are new to the browser' : 'the same ports'}`, () => from(async (t) => {
      await toCable(t);
      await t.device.unplug();
      await t.says(/Do not switch the FM-1 off/);
      await wait(500);
      const hellos = () => t.device.traffic.filter(({ from, data }) => from !== 'device' && data[3] === 0x01).length, before = hellos();
      await t.device.plug(fresh);
      await t.says(/free again/);
      assert.ok(hellos() > before, 'without a new session');
      const r = await t.report();
      assert.deepEqual([r.cable, r['FM-1 without the cable'], r['connection lost']], ['good, it came back by itself', 'stayed on', '0']);
    }));

  test('an FM-1 that went off without the cable is told from one that stayed on', () => from(async (t) => {
    await toCable(t);
    await wait(1200);
    await t.device.restart();
    await t.says(/free again/);
    const r = await t.report();
    assert.deepEqual([r.cable, r['FM-1 without the cable'], r.cables], ['good, it came back by itself', 'went off', '1 good, went off']);
    assert.match(await t.page.locator('#r-cable').innerText(), /battery is empty or not well/);
  }));

  test('it does not come back, and then it does: both are in the report', () => from(async (t) => {
    await toCable(t);
    await t.device.unplug();
    await t.says(/Plug the cable in again/);
    await t.press('It does not come back');
    await t.says(/That is all/);
    assert.equal((await t.report()).cable, 'bad, the FM-1 did not come back');
    await t.device.plug(true);
    await t.press('The cable again');
    await t.says(/pull its USB cable out/);
    await t.device.unplug();
    await t.says(/Plug the cable in again/);
    await t.device.plug(true);
    await t.says(/free again/);
    assert.equal((await t.report()).cables, '1 bad; 2 good');
  }));

  test('the port comes back, but the FM-1 does not answer: that is not "back"', () => from(async (t) => {
    await toCable(t);
    await t.device.unplug();
    await t.says(/Plug the cable in again/);
    await t.device.silent('lost');
    await t.device.plug(true);
    await t.complains(/it does not answer/);
    assert.equal((await t.report()).cable, 'not done');
    await t.press('It does not come back');
    assert.match((await t.report()).cable!, /^bad/);
  }));

  test('a cable that is out and the browser does not see it', () => from(async (t) => {
    await toCable(t);
    await t.press('It is out, and nothing happens');
    await t.says(/That is all/);
    assert.equal((await t.report()).cable, 'bad, the browser did not see it go');
  }));
});

test('with a published Library, two questions about the example on strudel.cc, and a link to it. Without one, that it cannot be tried yet', async () => {
  const published = await serve(buildSite('self-test-library', undefined, '1.0.0-beta.2')), page = await browser.newPage();
  try {
    await page.goto(`${published.address}self-test/`);
    await page.getByLabel('On the FM-1, it').selectOption('played');
    await page.getByLabel('The knobs moved the numbers in the code').selectOption('not all');
    assert.match(await page.locator('#report').inputValue(), /^example on strudel\.cc: played\nknobs on strudel\.cc: not all$/m);
    await page.goto(await page.getByRole('link', { name: 'the example Four knobs' }).evaluate((a) => (a as HTMLAnchorElement).href));
    assert.ok(await page.locator(':target + .strudel a', { hasText: 'Open in Strudel: Four knobs' }).isVisible());

    await page.goto(`${site.address}self-test/`);
    assert.match(await page.locator('main').innerText(), /cannot be tried yet/);
    assert.equal(await page.locator('#played, #moved, main a[href*="examples"]').count(), 0);
    assert.match(await page.locator('#report').inputValue(), /^example on strudel\.cc: not tried$/m);
  } finally {
    await page.close();
    published.close();
  }
});

test('the report has always the same names, in the same order, and none of what else is connected', () => withDevice(async (t) => {
  const names = async () => Object.keys(await t.report());
  const before = await names();
  await connect(t);
  await t.press('Skip the minute');
  await t.press('Skip the rest');
  await t.press('Skip it');
  await skipOn(t);
  await t.says(/free again/);
  assert.deepEqual(await names(), before);
  assert.doesNotMatch(await t.page.locator('#report').inputValue(), /strudelino fm-1|device-(in|out)|MIDI/i, 'the name of a port');
}));
