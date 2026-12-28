// SPDX-License-Identifier: AGPL-3.0-or-later
// The self-test page in Chrome with the firmware in the simulator on its Web MIDI, for the tests of the page. Needs `make simulator` in firmware/.
import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import { Simulator } from '../../library/tests/simulator.ts';
import type { Button, Encoder } from '../../library/src/front.ts';
import { CONTROLS } from '../src/controls.ts';
import { buildSite, serve } from './site.ts';

/** The minute in the tests that need not all of it. The clock's drift needs more than 20 seconds. */
const SHORT = 26_000;

export let browser: Browser, site: Awaited<ReturnType<typeof serve>>;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  site = await serve(buildSite('self-test'));
});
after(async () => {
  await browser.close();
  site.close();
});

export type Options = Parameters<Browser['newContext']>[0] & { minute?: number; settles?: number; steady?: boolean; change?: [string, string]; script?: { run: (x: any) => void; with?: unknown } };
/** The page, before its first button. `settles`: how long the browser's sound takes, 45 s for real. `steady`: a clock of its sound that jumps does not matter, unless it takes as long as for real.
 *  Without a sound server Chrome's jumps all the time, and on GitHub's computers now and then: the page rightly waits, and what follows could not be tested. `change`: words of its script that are others. */
export async function open(options: Options = {}) {
  const { minute = SHORT, settles = 45_000, steady = settles < 45_000, change, script, ...rest } = options;
  const context = await browser.newContext(rest), page = await context.newPage();
  const errors: string[] = [], asked: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => asked.push(r.url()));
  await page.route('**/self-test.js', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    for (const [from, to] of [['MINUTE_MS = 6e4', `MINUTE_MS = ${minute}`], ['SETTLED = 45e3', `SETTLED = ${settles}`], ...(steady ? [['STEP = 2;', 'STEP = 1e9;']] : []), ...(change ? [change] : [])] as const) {
      assert.ok(body.includes(from), `the page does not have ${from}`);
      body = body.replace(from, to);
    }
    await route.fulfill({ response, body });
  });
  if (script) await page.addInitScript(script.run, script.with);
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
      await page.unrouteAll({ behavior: 'wait' }); // (a page that has just opened may still be getting its script)
      await context.close();
      assert.deepEqual(errors, []);
      assert.deepEqual(asked.filter((url) => !url.startsWith(site.address) && !url.startsWith('blob:')), [], 'asked an outside host');
    },
  };
}
export type Test = Awaited<ReturnType<typeof open>> & { device: Simulator };

/** With the firmware in the simulator. */
export async function withDevice(run: (t: Test) => Promise<void>, options: Options & { set?: (device: Simulator) => unknown } = {}) {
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
export const connect = async (t: Test) => {
  await t.press('Connect the FM-1');
  await t.says(/The FM-1 is connected/);
};
export const minute = async (t: Test) => {
  await t.press(/^(Start the minute|Do the minute again)$/);
  await t.says(/^Measuring/);
  await t.says(/^(Good:|The minute)/, 75_000);
};
export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** A hand on the control that the page asks for. */
export async function touch({ device, page }: Test, id: string) {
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
export const lastFrame = (device: Simulator) => device.traffic.filter(({ from }) => from !== 'device').at(-1)!.data;
/** Past the sound, the delay and the cable. */
export async function skipOn(t: Test) {
  for (const step of [/four soft notes/, /Is the FM-1 in time/, /pull its USB cable/]) {
    await t.says(step);
    await t.press('Skip it');
  }
}
