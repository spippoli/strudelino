// SPDX-License-Identifier: AGPL-3.0-or-later
// The way back to the official firmware, m-bootloader, and what the recovery table promises.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import type { Start } from './fm1.ts';
import { asVersion, buildSite, official, open, serve } from './site.ts';

const now = asVersion('FM-1_5466000200');
const all = [now.raw, official.raw];
const OURS: Start = { id: 'FM-1_5466000200', port: 'Strudelino FM-1' };
const OTHER: Start = { id: 'FM-1_600', port: 'Felucca FM-1' };

let browser: Browser, site: Awaited<ReturnType<typeof serve>>;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome' });
  site = await serve(buildSite('leave', now.file));
});
after(async () => {
  await browser.close();
  site.close();
});

describe('leaving', { concurrency: 4 }, () => {
  test('from Strudelino to the official firmware, and back', async () => {
    const t = await open(browser, site.address, OURS, all);
    try {
      await t.press(/^Find my FM-1$/);
      await t.says(/runs Strudelino 0\.2\.0/);
      assert.ok(await t.page.locator('#official-go').isDisabled(), 'without a file');
      assert.ok(await t.page.getByLabel('I have a backup of what the FM-1 holds').isHidden(), 'Strudelino saves nothing');
      await t.choose(official.raw);
      await t.press(/^Install the official firmware \(V16\)$/);
      await t.says(/^Done\. Your FM-1 runs the official firmware \(V16\)\.$/, 120_000);
      assert.ok(t.fm1.has(official.raw));
      assert.deepEqual(t.fm1.starts, [OURS.id, 'ota-FM-1_016', 'FM-1_016']);
      await t.tick();
      await t.press(/^Install Strudelino 0\.2\.0$/);
      await t.says(/^Done\. Your FM-1 runs Strudelino 0\.2\.0\.$/, 60_000);
      assert.ok(t.fm1.has(now.raw));
      assert.deepEqual(t.errors, []);
    } finally {
      await t.close();
    }
  });

  test("the return is cut: only M-VAVE's file goes on, then Strudelino can be installed", async () => {
    const t = await open(browser, site.address, OURS, all);
    try {
      await t.press(/^Find my FM-1$/);
      await t.says(/runs Strudelino/);
      await t.choose(official.raw);
      const cut = new Promise<void>((resolve) => {
        t.fm1.onRequest = (mode, count) => {
          if (mode !== 'loader' || count !== 100) return;
          t.fm1.onRequest = undefined;
          void t.fm1.unplug().then(resolve);
        };
      });
      await t.press(/^Install the official firmware/);
      await cut;
      await t.complains(/connection was lost/, 60_000);
      await t.fm1.plug();
      await t.says(/in the middle of an update of M-VAVE's own firmware/);
      assert.equal(await t.button.textContent(), 'Look again', 'Strudelino is offered over it');
      await t.press(/^Install the official firmware/);
      await t.says(/^Done\. Your FM-1 runs the official firmware/, 120_000);
      assert.ok(t.fm1.has(official.raw));
      assert.equal(await t.button.textContent(), 'Install Strudelino 0.2.0');
    } finally {
      await t.close();
    }
  });

  // Our loader writes up to 0x93000, and M-VAVE's V16 is longer: it would be left without its end.
  test('an install of ours that was cut never takes the official firmware', async () => {
    const t = await open(browser, site.address, { id: 'FM-1_5466000100', port: 'Strudelino FM-1' }, all);
    try {
      await t.choose(official.raw);
      await t.press(/^Find my FM-1$/);
      await t.says(/runs Strudelino 0\.1\.0/);
      const cut = new Promise<void>((resolve) => {
        t.fm1.onRequest = (mode, count) => {
          if (mode !== 'loader' || count !== 40) return;
          t.fm1.onRequest = undefined;
          void t.fm1.unplug().then(resolve);
        };
      });
      await t.press(/^Update to/);
      await cut;
      await t.complains(/goes on from there/, 60_000);
      await t.fm1.plug();
      await t.says(/did not end/);
      assert.ok(await t.page.locator('#official-go').isDisabled());
      await t.page.getByText('Finish it first').waitFor();
      await t.press(/^Go on with/);
      await t.says(/^Done\. Your FM-1 runs Strudelino 0\.2\.0\.$/, 60_000);
      assert.ok(await t.page.locator('#official-go').isEnabled());
      assert.ok(await t.page.getByText('Finish it first').isHidden());
    } finally {
      await t.close();
    }
  });

  test('from another firmware it asks about a backup first', async () => {
    const t = await open(browser, site.address, OTHER, all);
    try {
      await t.press(/^Find my FM-1$/);
      await t.says(/Your FM-1 runs/);
      await t.choose(official.raw);
      await t.file.getByText(/unchanged/).waitFor();
      assert.ok(await t.page.locator('#official-go').isDisabled());
      await t.page.getByLabel('I have a backup of what the FM-1 holds').check();
      assert.ok(await t.page.locator('#official-go').isEnabled());
    } finally {
      await t.close();
    }
  });

  test("files that are not M-VAVE's are refused, and nothing is sent", async () => {
    const t = await open(browser, site.address, OURS, all);
    try {
      await t.press(/^Find my FM-1$/);
      await t.says(/runs Strudelino/);
      const damaged = official.raw.slice();
      damaged[400_000]! ^= 1;
      const cases: [Uint8Array, RegExp][] = [
        [damaged, /damaged or changed/],
        [official.raw.subarray(0, 300_000), /damaged or changed/],
        [asVersion('FM-1_015', 1).raw, /V15, but it is damaged or changed/],
        [asVersion('FM-1_017', 1).raw, /knows only V15 and V16/],
        [now.raw, /not M-VAVE's firmware/],
        [new TextEncoder().encode('hello'), /not M-VAVE's firmware/],
        [new Uint8Array(0), /not M-VAVE's firmware/],
      ];
      for (const [raw, says] of cases) {
        await t.choose(raw);
        await t.file.getByText(says).waitFor({ timeout: 5000 });
        assert.ok(await t.page.locator('#official-go').isDisabled(), String(says));
      }
      await t.choose(official.raw);
      await t.file.getByText(/M-VAVE's V16, unchanged/).waitFor();
      assert.ok(await t.page.locator('#official-go').isEnabled());
      assert.ok(!t.fm1.sent.some((m) => m.length === 6 && m[4] === 0x7f));
    } finally {
      await t.close();
    }
  });

  test('m-bootloader is off, and written after Strudelino when it is asked for', async () => {
    const t = await open(browser, site.address, { id: 'FM-1_5466000100', port: 'Strudelino FM-1' }, all);
    try {
      await t.press(/^Find my FM-1$/);
      await t.says(/runs Strudelino 0\.1\.0/);
      await t.press(/^Update to/);
      await t.says(/^Done\./, 60_000);
      assert.ok(!t.fm1.bootloader, 'it was written without asking');
      await t.page.getByText('Also install m-bootloader').click();
      assert.match((await t.page.locator('#boot-option').textContent())!, /may not start again/);
      await t.page.getByLabel('Install m-bootloader after Strudelino').check();
      await t.press(/^Install it again$/);
      await t.says(/Writing m-bootloader/, 60_000);
      await t.says(/^Done\. Your FM-1 runs Strudelino 0\.2\.0\.$/, 60_000);
      assert.ok(t.fm1.bootloader);
      assert.ok(t.fm1.has(now.raw));
      assert.ok(!(await t.page.getByLabel('Install m-bootloader after Strudelino').isChecked()));
    } finally {
      await t.close();
    }
  });

  test("a changed m-bootloader is not offered", async () => {
    const t = await open(browser, site.address, OURS, all, { plugged: false });
    try {
      await t.page.route('**/m-bootloader/*.fwsc', (route) => route.fulfill({ body: Buffer.alloc(18676) }));
      await t.page.reload();
      await t.fm1.plug();
      await t.press(/^Find my FM-1$/);
      await t.says(/runs Strudelino/);
      assert.ok(await t.page.locator('#boot-option').isHidden());
      assert.equal(await t.button.textContent(), 'Install it again');
    } finally {
      await t.close();
    }
  });

  test('before the first release the page installs nothing, and still goes back to the official firmware', async () => {
    const empty = await serve(buildSite('unpublished'));
    const t = await open(browser, empty.address, { id: 'FM-1_600', port: 'Felucca FM-1' }, all);
    try {
      await t.page.getByText('No version of Strudelino is published yet').waitFor();
      await t.press(/^Find my FM-1$/);
      await t.says(/Your FM-1 runs/);
      assert.equal(await t.button.textContent(), 'Look again');
      assert.ok(await t.page.locator('#consent').isHidden());
      await t.choose(official.raw);
      await t.page.getByLabel('I have a backup of what the FM-1 holds').check();
      assert.ok(await t.page.locator('#official-go').isEnabled());
      assert.deepEqual(t.errors, []);
    } finally {
      await t.close();
      empty.close();
    }
  });
});
