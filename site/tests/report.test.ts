// SPDX-License-Identifier: AGPL-3.0-or-later
// The crash report on the install page. The simulated FM-1 answers with the lines that fm1-base's readout has (device/main_fm1.c), which cannot run here. That
// they are still so is checked in its source.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import { READOUT, type Start } from './fm1.ts';
import { asVersion, buildSite, open, serve } from './site.ts';

const now = asVersion('FM-1_5466000200');
const OURS: Start = { id: 'FM-1_5466000200', port: 'Strudelino FM-1' };
const CRASH = ['crash n 00000001 vec 00000003 pc 02011000', 'rets 02010FC0 sp 01C79FFC ms 00013A5C ', 'emu 00000000 dbg 00000000 psr 00000000 '];
const NONE = 'no crash recorded', HUNG = "last watchdog reset in the app's loop";
const REST = ['battery raw 0591', 'voices taken 0 dropped 0', 'late 0 cores 2 why 0 stack 812'];

let browser: Browser, site: Awaited<ReturnType<typeof serve>>;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome' });
  site = await serve(buildSite('report', now.file));
});
after(async () => {
  await browser.close();
  site.close();
});

describe('the crash report', { concurrency: 4 }, () => {
  async function read(start: Start, readout: string[] | undefined, says: RegExp, shown?: string[]) {
    const t = await open(browser, site.address, start, [now.raw]);
    try {
      t.fm1.readout = readout;
      const flash = t.fm1.bytes;
      await t.press(/^Read the crash report$/);
      await t.page.locator('#report-status', { hasText: says }).waitFor({ timeout: 20_000 });
      const report = t.page.getByLabel('Crash report');
      if (shown) assert.equal(await report.inputValue(), [start.id, ...shown].join('\n'));
      else assert.ok(await report.isHidden());
      assert.ok(flash.equals(t.fm1.bytes), 'something was written');
      const questions = t.fm1.sent.filter((m) => m.join() !== READOUT.join() && !(m[2] === 0x32 && m[3] === 0x45)); // (who are you?)
      assert.deepEqual(questions, [], 'it sent something that is not a question');
      assert.deepEqual(t.errors, []);
      return t;
    } catch (e) {
      await t.close();
      throw e;
    }
  }

  test('after a crash: what the FM-1 remembers, to copy', async () => {
    const t = await read(OURS, [...CRASH, ...REST, 'end'], /It remembers a crash/, [...CRASH, ...REST]);
    try {
      await t.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await t.press(/^Copy$/);
      await t.page.locator('#report-status', { hasText: 'Copied.' }).waitFor();
      assert.equal(await t.page.evaluate(() => navigator.clipboard.readText()), [OURS.id, ...CRASH, ...REST].join('\n'));
      await t.press(/^(Find my FM-1|Look again)$/);
      await t.says(/runs Strudelino 0\.2\.0/); // (the rest of the page goes on)
    } finally {
      await t.close();
    }
  });

  for (const [name, start, readout, says, shown] of [
    ['without a crash', OURS, [NONE, ...REST, 'end'], /It remembers no crash/, [NONE, ...REST]],
    ['after it froze', OURS, [NONE, HUNG, ...REST, 'end'], /started again by itself/, [NONE, HUNG, ...REST]],
    ['half an answer is not a report', OURS, CRASH, /No answer/, undefined],
    ['another firmware is not asked', { id: 'FM-1_600', port: 'Felucca FM-1' }, [...CRASH, 'end'], /No answer/, undefined],
    ["M-VAVE's neither", { id: 'FM-1_016', port: 'FM-1', plain: true }, undefined, /No answer/, undefined],
  ] as [string, Start, string[] | undefined, RegExp, string[] | undefined][])
    test(name, async () => {
      const t = await read(start, readout, says, shown);
      assert.equal(t.fm1.sent.some((m) => m.join() === READOUT.join()), start === OURS);
      await t.close();
    });
});

test("the firmware's readout still has these lines, and what the pages say of a crash", () => {
  const source = readFileSync(new URL('../../firmware/fm1-base/device/main_fm1.c', import.meta.url), 'utf8');
  for (const text of ['if (n < 3u || p[0] != 0x7Du || p[1] != 0x4Cu || p[2] != 0x47u)', '"crash n ", " vec ", " pc "', `"${NONE}"`, '"last watchdog reset in "', 'log_line_send("end")',
    '" CRASH"', '"RESTARTED AFTER A CRASH"', '" SAFE MODE"', '< 4000u * 1000u']) assert.ok(source.includes(text), text);
  const firmware = readFileSync(new URL('../../firmware/fm1.toml', import.meta.url), 'utf8');
  assert.doesNotMatch(firmware, /^crash_history/m, 'the pages say that a power-off forgets the crash');
});
