// SPDX-License-Identifier: AGPL-3.0-or-later
// The self-test page in Chrome, with the real firmware in the simulator on its Web MIDI (library/tests/simulator.ts): on a good FM-1, and on ways to a bad one.
// Needs `make simulator` in firmware/.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium, type Page } from 'playwright-core';
import { Simulator } from '../../library/tests/simulator.ts';
import type { Button, Encoder } from '../../library/src/front.ts';
import { QUERY } from '../../library/src/other.ts';
import { CONTROLS } from '../src/controls.ts';
import { FM1, type Start } from './fm1.ts';
import { asVersion, buildSite, serve } from './site.ts';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** The minute in the tests that need not all of it. The clock's drift needs more than 20 seconds. */
const SHORT = 26_000;

let browser: Browser, site: Awaited<ReturnType<typeof serve>>;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  site = await serve(buildSite('self-test'));
});
after(async () => {
  await browser.close();
  site.close();
});

type Options = Parameters<Browser['newContext']>[0] & { minute?: number; change?: [string, string]; script?: () => void };
/** The page, before its first button. `change`: words of its script that are others. */
async function open(options: Options = {}) {
  const { minute = SHORT, change, script, ...rest } = options;
  const context = await browser.newContext(rest), page = await context.newPage();
  const errors: string[] = [], asked: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => asked.push(r.url()));
  await page.route('**/self-test.js', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    for (const [from, to] of [['MINUTE_MS = 6e4', `MINUTE_MS = ${minute}`], ...(change ? [change] : [])] as const) {
      assert.ok(body.includes(from), `the page does not have ${from}`);
      body = body.replace(from, to);
    }
    await route.fulfill({ response, body });
  });
  if (script) await page.addInitScript(script);
  const status = page.locator('#status');
  const says = (text: RegExp, timeout = 15_000) => status.filter({ hasText: text }).waitFor({ timeout }).catch(async () => { throw new Error(`"${text.source}" did not come: "${await status.textContent()}", "${await page.locator('#alert').textContent()}"`); });
  return {
    page, says,
    go: () => page.goto(`${site.address}self-test/`),
    press: (name: string | RegExp) => page.getByRole('button', { name, exact: true }).click({ timeout: 15_000 }),
    complains: (text: RegExp, timeout = 15_000) => page.locator('#alert').filter({ hasText: text }).waitFor({ timeout }),
    /** The report, by its names. */
    report: async () => {
      const [title, ...lines] = (await page.locator('#report').inputValue()).split('\n');
      assert.equal(title, 'Strudelino self-test');
      return Object.fromEntries(lines.map((line) => [line.slice(0, line.indexOf(': ')), line.slice(line.indexOf(': ') + 2)]));
    },
    close: async () => {
      await context.close();
      assert.deepEqual(errors, []);
      assert.deepEqual(asked.filter((url) => !url.startsWith(site.address)), [], 'asked an outside host');
    },
  };
}
type Test = Awaited<ReturnType<typeof open>> & { device: Simulator };

/** With the firmware in the simulator. */
async function withDevice(run: (t: Test) => Promise<void>, options: Options & { set?: (device: Simulator) => unknown } = {}) {
  const { set, ...rest } = options, device = new Simulator(), t = await open(rest);
  device.exact = true;
  try {
    await set?.(device);
    await device.attach(t.page);
    await t.go();
    await run({ ...t, device });
    // Whatever happened, it was sent nothing but frames of our protocol: those for the flash have others (protocol.md, section 2).
    const sent = device.traffic.filter(({ from }) => from !== 'device');
    assert.ok(sent.length);
    for (const { data } of sent) assert.deepEqual([data.slice(0, 3), [0x01, 0x02, 0x03, 0x10, 0x20, 0x22].includes(data[3]!), data.at(-1)], [[0xf0, 0x7d, 0x55], true, 0xf7], String(data));
    await t.close();
  } finally {
    await device.stop();
    await t.page.context().close();
  }
}
const connect = async (t: Test) => {
  await t.press('Connect the FM-1');
  await t.says(/The FM-1 is connected/);
};
const minute = async (t: Test) => {
  await t.press(/^(Start the minute|Do the minute again)$/);
  await t.says(/^Measuring/);
  await t.says(/^(Good:|The minute)/, 75_000);
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** A hand on the control that the page asks for. */
async function touch({ device, page }: Test, id: string) {
  const { kind } = CONTROLS.find((c) => c.id === id)!;
  if (kind === 'knob') {
    await device.turn(id as Encoder, 2);
    await wait(30);
    await device.turn(id as Encoder, -2);
  } else if (kind === 'button') {
    await device.hold(id as Button);
    await wait(30);
    await device.hold();
  } else {
    await device.key(Number(id.slice(4)) - 1, 100);
    await wait(30);
    await device.key(Number(id.slice(4)) - 1, 0);
  }
  await page.locator(`[data-control="${id}"].answered`).waitFor({ timeout: 5000 });
}
const lastFrame = (device: Simulator) => device.traffic.filter(({ from }) => from !== 'device').at(-1)!.data;

test('a good FM-1, from the first button to the report', async () => {
  const folder = mkdtempSync(join(tmpdir(), 's-'));
  try {
    await withDevice(async (t) => {
      const { page, device } = t;
      assert.equal((await t.report()).connection, 'not done');
      await connect(t);
      await device.record(join(folder, 'a.wav'), true);
      await minute(t);
      await device.stopRecording();
      await t.says(/^Good/);
      const wav = readFileSync(join(folder, 'a.wav')).subarray(44);
      assert.ok(wav.length > 44_100 * 4 * 55, 'a minute was recorded');
      assert.ok(wav.every((b) => b === 0), 'the minute is not silent');

      await t.press('Go on to the knobs');
      for (const { id, kind } of CONTROLS) {
        const says = (await page.locator('#status').textContent())!;
        assert.match(says, kind === 'key' ? new RegExp(`${id},`, 'i') : new RegExp(`(Turn|Press) ${id.replace('+', '\\+')}( |\\.)`));
        assert.equal(await page.locator('#drawing .asked[data-control]').getAttribute('data-control'), id);
        await touch(t, id);
      }
      await t.says(/MASTER/);
      await t.press('Yes');
      await t.says(/The FM-1 is free again/);
      assert.equal(lastFrame(device)[3], 0x02, 'it says goodbye');
      await wait(1500);
      assert.equal(lastFrame(device)[3], 0x02, 'and nothing after it');

      await page.getByLabel('Memory chip').selectOption('0xB36014');
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await t.press('Copy the report');
      await page.getByText('Copied.').waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await page.locator('#report').inputValue());
      const r = await t.report();
      assert.deepEqual([r.connection, r.cores, r.frames, r.clock, r.controls], ['good', '2', 'good', 'good', 'good']);
      assert.match(r.bundles!, /^[6-9]\d\d sent in 6[01] s, 0 lost$|^1\d\d\d sent in 6[01] s, 0 lost$/);
      assert.deepEqual([r['controls answered'], r['controls without an answer'], r['controls not tried'], r.MASTER], ['48 of 48', 'none', 'none', 'works, by ear']);
      assert.equal(r['memory chip'], '0xB36014, told by the tester');
      assert.equal(r.firmware, 'a development build');
    }, { minute: 60_000 });
  } finally {
    rmSync(folder, { recursive: true });
  }
});

describe('the minute', { concurrency: 3 }, () => {
  test('frames that are lost on purpose are counted, and a good minute after it does not hide them', () => withDevice(async (t) => {
    let bundles = 0, lost = 0;
    t.device.loses = (data) => data[3] === 0x10 && ++bundles % 40 === 0 && ++lost > 0;
    await connect(t);
    await minute(t);
    await t.says(/not all is well/);
    const r = await t.report();
    assert.ok(lost > 3);
    assert.match(r.frames!, new RegExp(`^bad, ${lost} never arrived`));
    assert.match(await t.page.locator('#r-frames').innerText(), /Not good: .*Try another cable/);
    t.device.loses = () => false;
    await minute(t);
    assert.match((await t.report()).minutes!, /^1 frames bad, clock \w+; 2 frames good, clock/);
  }));

  test('answers that are lost on purpose too', () => withDevice(async (t) => {
    let answers = 0;
    t.device.loses = (data) => data[3] === 0x03 && ++answers % 6 === 0;
    await connect(t);
    await minute(t);
    assert.match((await t.report()).frames!, /^bad, [2-6] answers never reached it$/);
  }));

  for (const [pace, verdict, least, most] of [[1.0003, 'good', 200, 400], [1.002, 'bad', 1800, 2200], [0.998, 'bad', -2200, -1800]] as const)
    test(`a clock that drifts by ${Math.round((pace - 1) * 1e6)} parts in a million: ${verdict}`, () => withDevice(async (t) => {
      await connect(t);
      await minute(t);
      const r = await t.report(), drift = parseInt(r['clock drift']!);
      assert.ok(r.clock!.startsWith(verdict), `${r.clock}, ${r['clock error']}`);
      assert.ok(drift > least && drift < most, r['clock drift']);
    }, { set: (device) => (device.pace = pace) }));

  test('one core is said, on the page and in the report', () => withDevice(async (t) => {
    await connect(t);
    await t.says(/one core only/);
    assert.equal((await t.report()).cores, '1');
    assert.match(await t.page.locator('#r-connection').innerText(), /one of the two cores of the FM-1 does not work/);
    await minute(t);
    assert.equal((await t.report()).frames, 'good', 'the song fits on one core too');
  }, { set: (device) => device.cores(1) }));

  /** Something happens in the middle of a minute: it is not measured, nothing is blamed on the FM-1, and it can be done again. */
  const cutShort = (name: string, happens: (t: Test) => Promise<unknown>, why: RegExp, then?: (t: Test) => Promise<unknown>) => test(`${name}: not measured`, () => withDevice(async (t) => {
    await connect(t);
    await t.press('Start the minute');
    await t.says(/^Measuring/);
    await wait(2500);
    await happens(t);
    await t.page.locator('#r-frames', { hasText: 'Could not be measured' }).waitFor({ timeout: 12_000 });
    const r = await t.report();
    for (const what of [r.frames!, r.clock!]) {
      assert.match(what, /^not measured, /);
      assert.match(what, why);
    }
    assert.equal(r.minutes, '1 not measured');
    await then?.(t);
  }));
  const again = (t: Test) => t.page.getByRole('button', { name: 'Do the minute again' }).waitFor({ timeout: 15_000 });

  cutShort('a tab that is hidden', (t) => t.page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }), /the tab was not in front/, again);
  cutShort('a page that is frozen for a while', (t) => t.page.evaluate(() => {
    for (const until = performance.now() + 1500; performance.now() < until;);
  }), /the page did not run for a while/, again);
  cutShort('a computer that sleeps', (t) => t.page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 60_000;
  }), /the computer slept/, again);
  cutShort('stopped by the tester', (t) => t.press('Stop'), /stopped by the tester/, again);
  cutShort('the cable comes out', (t) => t.device.unplug(), /the cable came out/, async (t) => {
    await t.complains(/no longer connected/);
    assert.equal((await t.report())['connection lost'], '1');
    await t.device.plug(true);
    await again(t);
  });
  cutShort('nothing comes from the FM-1', (t) => t.device.silent('lost'), /nothing came from the FM-1/);
  cutShort('another tab takes it', async (t) => {
    const other = await t.page.context().newPage();
    await t.device.attach(other);
    await other.goto(`${site.address}self-test/`);
    await other.getByRole('button', { name: 'Connect the FM-1' }).click();
  }, /another tab took the FM-1/, async (t) => {
    await t.complains(/Another tab has taken the FM-1/);
    await t.press('Try again');
    await again(t);
  });
});

describe('the controls', { concurrency: 3 }, () => {
  test('one that does not answer, some that are skipped, and a report from the middle of it', () => withDevice(async (t) => {
    await connect(t);
    await t.press('Skip the minute');
    await touch(t, 'key 9'); // (not the one that is asked for)
    await touch(t, 'KNOB 1');
    await t.says(/KNOB 2/);
    await t.device.turn('KNOB 2', 1);
    await t.says(/KNOB 2 turned right. Now turn it to the left/);
    await t.press('It does nothing');
    await t.says(/KNOB 3/);
    await t.press('Skip it');
    await t.says(/KNOB 4/);
    const r = await t.report();
    assert.deepEqual([r.frames, r.controls, r['controls answered'], r['controls without an answer']], ['not done', 'bad', '2 of 48', 'KNOB 2 (right only)']);
    assert.match(r['controls not tried']!, /^KNOB 3, KNOB 4, SELECT.*key 1 to 8, key 10 to 27$/);
    await t.press('Skip the rest');
    await t.press('No');
    await t.says(/free again/);
    assert.equal((await t.report()).MASTER, 'does nothing, by ear');
    await t.press('Ask again for the 46 left');
    await t.says(/KNOB 2/);
    await touch(t, 'KNOB 2');
    assert.equal((await t.report()).controls, 'not finished');
  }));

  test('the keys play a soft sound of their own meanwhile, and the screen names the knobs. Then what was there comes back', () => withDevice(async (t) => {
    const before = await t.device.keysPlay();
    await connect(t);
    await t.press('Skip the minute');
    await wait(200);
    assert.equal(await t.device.keysPlay(), 'self-test');
    assert.match((await t.device.rows())[1]!, /KNOB 1\|self-test/);
    await t.press('Skip the rest');
    await t.press('Skip it');
    await wait(200);
    assert.equal(await t.device.keysPlay(), before);
  }));

  test('the cable comes out in the middle, and the test goes on from there', () => withDevice(async (t) => {
    await connect(t);
    await t.press('Skip the minute');
    await touch(t, 'KNOB 1');
    await t.device.unplug();
    await t.complains(/Plug it in again/);
    await t.device.plug(true);
    await t.says(/KNOB 2/);
    await touch(t, 'KNOB 2');
    assert.equal((await t.report())['controls answered'], '2 of 48');
  }));

  test('with the keyboard: the focus stays on a button that is there', () => withDevice(async (t) => {
    const focused = () => t.page.evaluate(() => document.activeElement!.textContent);
    await t.page.locator('#go').focus();
    await t.page.keyboard.press('Enter');
    await t.says(/The FM-1 is connected/);
    assert.equal(await focused(), 'Start the minute');
    await t.page.keyboard.press('Tab');
    await t.page.keyboard.press('Enter');
    assert.equal(await focused(), 'It does nothing');
    await t.page.keyboard.press('Tab');
    await t.page.keyboard.press('Enter');
    assert.equal(await focused(), 'Skip it');
    await t.page.keyboard.press('Enter');
    await t.says(/free again/);
    assert.match((await focused())!, /^Ask again/);
  }));
});

describe('no FM-1', { concurrency: 4 }, () => {
  async function fails(options: Options, says: RegExp, short: RegExp, install = false, prepare?: (t: Awaited<ReturnType<typeof open>>) => Promise<unknown>) {
    const t = await open(options);
    try {
      await prepare?.(t);
      await t.go();
      await t.press('Connect the FM-1');
      await t.complains(says);
      assert.match((await t.report()).connection!, short);
      assert.equal(await t.page.getByRole('link', { name: 'Install or update Strudelino' }).isVisible(), install);
      await t.press('Copy the report'); // (it can be copied here too)
      await t.close();
    } finally {
      await t.page.context().close();
    }
  }
  const midi = (answer: string) => new Function(`Object.defineProperty(navigator, 'requestMIDIAccess', { value: ${answer} })`) as () => void;
  const none = '({ inputs: new Map(), outputs: new Map(), addEventListener() {} })';
  const port = (more: string) => `{ name: 'Strudelino FM-1', state: 'connected', addEventListener() {}, removeEventListener() {}, close: async () => {}, send() {}, ${more} }`;
  const one = (more: string) => `(() => { const p = ${port(more)}; return { inputs: new Map([['a', p]]), outputs: new Map([['b', p]]), addEventListener() {} }; })()`;

  test('a browser without Web MIDI', () => fails({ script: midi('undefined') }, /Open this page in Chrome or Edge/, /^bad, unsupported$/));
  test('no permission', () => fails({ script: midi("async () => { throw new DOMException('no', 'NotAllowedError'); }") }, /allow MIDI devices/, /^bad, refused$/));
  test('nothing plugged in', () => fails({ script: midi(`async () => ${none}`) }, /Switch it on, and plug it in/, /^bad, absent$/, true));
  test('another program has it', () => fails({ script: midi(`async () => ${one("open: async () => { throw new DOMException('taken', 'InvalidAccessError'); }")}`) }, /Another program holds the FM-1/, /^bad, failed$/));
  test('it does not answer', () => fails({ script: midi(`async () => ${one('open: async () => {}')}`) }, /it does not answer/, /^bad, silent$/));

  for (const [name, minor, says, short, install] of [['an older firmware', 2, /too old for this test/, /^bad, firmware too old$/, true], ['an older page', 0, /This page is older/, /^bad, page too old$/, false]] as const)
    test(name, async () => {
      const device = new Simulator();
      try {
        await fails({ change: ['MINOR = 1', `MINOR = ${minor}`] }, says, short, install, (t) => device.attach(t.page));
      } finally {
        await device.stop();
      }
    });

  for (const [name, start, says, short] of [
    ["M-VAVE's firmware", { id: 'FM-1_016', port: 'FM-1', plain: true }, /runs the official firmware \(V16\), not Strudelino/, /other firmware: the official firmware \(V16\)/],
    ["another's", { id: 'FM-1_600', port: 'Felucca FM-1' }, /runs "Felucca", not Strudelino/, /other firmware: "Felucca"/],
  ] as [string, Start, RegExp, RegExp][])
    test(`${name}: it is named, asked who it is, and nothing is written`, async () => {
      const fm1 = new FM1(start, [asVersion('FM-1_5466000200').raw]), flash = fm1.bytes;
      try {
        await fails({}, says, short, true, async (t) => {
          await fm1.connect(t.page);
          t.page.once('load', () => void fm1.plug());
        });
        assert.deepEqual(fm1.sent, [QUERY]);
        assert.ok(flash.equals(fm1.bytes), 'something was written');
      } finally {
        await fm1.unplug();
      }
    });
});

describe('how it looks', { concurrency: 4 }, () => {
  async function look(page: Page) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'wider than the screen');
    await page.evaluate(AXE);
    const { violations } = await page.evaluate(() => (globalThis as any).axe.run(document, { resultTypes: ['violations'] }));
    assert.deepEqual(violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target).join(', ')}`), []);
  }
  for (const colorScheme of ['light', 'dark'] as const)
    for (const [device, viewport] of [['a computer', { width: 1280, height: 800 }], ['a phone', { width: 320, height: 640 }]] as const)
      test(`${colorScheme}, on ${device}`, () => withDevice(async (t) => {
        await look(t.page);
        await connect(t);
        await t.press('Skip the minute');
        await touch(t, 'EDIT');
        await touch(t, 'KNOB 1');
        await t.press('It does nothing');
        await look(t.page);
      }, { colorScheme, viewport }));

  test('it is not in the navigation, which leads to the six pages, and Problems and the install page lead here', async () => {
    const t = await open();
    try {
      await t.go();
      assert.deepEqual(await t.page.getByRole('navigation').getByRole('link').allTextContents(), ['Start', 'Install', 'Play', 'Reference', 'Examples', 'Problems']);
      assert.equal(await t.page.locator('nav [aria-current]').count(), 0);
      await t.page.getByRole('link', { name: 'report how it went' }).click();
      assert.ok(t.page.url().endsWith('/problems/#report-a-problem'));
      await t.page.getByRole('link', { name: 'test your FM-1' }).nth(1).click();
      assert.ok(t.page.url().endsWith('/self-test/'));
      await t.close();
    } finally {
      await t.page.context().close();
    }
  });
});
