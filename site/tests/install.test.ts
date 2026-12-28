// SPDX-License-Identifier: AGPL-3.0-or-later
// The built page in Chrome, installing on a simulated FM-1 that runs fm1-base's own update code and loader (fm1.ts).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import type { Start } from './fm1.ts';
import { asVersion, buildSite, look, LOOKS, open, reader, serve, WINDOWS } from './site.ts';

const V16: Start = { id: 'FM-1_016', port: 'FM-1', plain: true };
const OTHER: Start = { id: 'FM-1_600', port: 'Felucca FM-1' };
const old = asVersion('FM-1_5466000100', 3), now = asVersion('FM-1_5466000200');
const all = [old.raw, now.raw];

let browser: Browser, site: Awaited<ReturnType<typeof serve>>;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome' });
  site = await serve(buildSite('install', now.file));
});
after(async () => {
  await browser.close();
  site.close();
});

/** The upgrade command, which starts an install. */
const started = (sent: number[][]) => sent.some((m) => m.length === 6 && m[4] === 0x7f);

// They mostly wait for the FM-1, so several run at once.
describe('the page', { concurrency: 4 }, () => {
  for (const [name, start, says] of [['the official firmware', V16, /official firmware \(V16\)/], ['another firmware', OTHER, /Your FM-1 runs/]] as const)
    test(`from ${name}: only once the backup is ticked`, async () => {
      const t = await open(browser, site.address, start, all);
      try {
        await t.press(/^Find my FM-1$/);
        await t.says(says);
        assert.equal(await t.button.textContent(), 'Install Strudelino 0.2.0');
        assert.ok(await t.button.isDisabled(), 'the button works before the tick');
        assert.match((await t.page.locator('#consent').textContent())!, /may be lost.*M-Flasher/s);
        assert.ok(!started(t.fm1.sent), 'something was installed by looking');
        const test = t.page.getByRole('link', { name: 'a test of your FM-1' });
        assert.ok(await test.isHidden(), 'nothing to test yet');
        await t.tick();
        await t.press(/^Install Strudelino 0\.2\.0$/);
        await t.says(/^Done\. Your FM-1 runs Strudelino 0\.2\.0\.$/, 60_000);
        assert.ok((await test.getAttribute('href'))!.endsWith('/self-test/') && await test.isVisible());
        assert.ok(t.fm1.has(now.raw));
        assert.ok(!t.fm1.waits);
        assert.deepEqual(t.fm1.starts, [start.id, 'ota-FM-1_900', 'FM-1_5466000200']);
        assert.deepEqual(t.errors, []);
        assert.ok(t.asked.every((url) => url.startsWith(site.address)), `asked an outside host: ${t.asked}`);
      } finally {
        await t.close();
      }
    });

  test('an update, and the same version again, do not ask', async () => {
    const t = await open(browser, site.address, { id: 'FM-1_5466000100', port: 'Strudelino FM-1' }, all);
    try {
      await t.press(/^Find my FM-1$/);
      await t.says(/runs Strudelino 0\.1\.0/);
      assert.ok(await t.page.locator('#consent').isHidden());
      await t.press(/^Update to 0\.2\.0$/);
      await t.says(/^Done\. Your FM-1 runs Strudelino 0\.2\.0\.$/, 60_000);
      await t.press(/^Install it again$/);
      await t.says(/checks the package|gets ready|Writing/);
      await t.says(/^Done\./, 60_000);
      assert.ok(t.fm1.has(now.raw));
    } finally {
      await t.close();
    }
  });

  test('on Linux, which writes in the slower way', async () => {
    const t = await open(browser, site.address, OTHER, all, { linux: true });
    try {
      await t.press(/^Find my FM-1$/);
      await t.says(/Your FM-1 runs/);
      await t.tick();
      await t.press(/^Install Strudelino/);
      await t.says(/^Done\./, 120_000);
      assert.ok(t.fm1.has(now.raw));
    } finally {
      await t.close();
    }
  });

  for (const [mode, at] of [['running', 8], ['loader', 5], ['loader', 60]] as const)
    test(`the cable comes out while the ${mode === 'running' ? 'firmware checks the package' : 'loader writes'}, at read ${at}`, async () => {
      const t = await open(browser, site.address, OTHER, all);
      try {
        await t.press(/^Find my FM-1$/);
        await t.says(/Your FM-1 runs/);
        await t.tick();
        const cut = new Promise<void>((resolve) => {
          t.fm1.onRequest = (m, count) => {
            if (m !== mode || count !== at) return;
            t.fm1.onRequest = undefined;
            void (mode === 'running' ? t.fm1.unplug() : t.fm1.pull()).then(resolve);
          };
        });
        await t.press(/^Install Strudelino/);
        await cut;
        await t.complains(mode === 'running' ? /Nothing was written/ : /goes on from there/, 60_000);
        assert.equal(t.fm1.waits, mode === 'loader');
        await t.fm1.plug();
        if (mode === 'loader') {
          await t.says(/did not end/);
          await t.press(/^Go on with Strudelino 0\.2\.0$/);
        } else {
          await t.says(/Your FM-1 runs/);
          await t.tick();
          await t.press(/^Install Strudelino/);
        }
        await t.says(/^Done\. Your FM-1 runs Strudelino 0\.2\.0\.$/, 60_000);
        assert.ok(t.fm1.has(now.raw));
        assert.equal(await t.alert(), '');
      } finally {
        await t.close();
      }
    });

  test('the page is closed during an install: the next one goes on', async () => {
    const t = await open(browser, site.address, OTHER, all);
    try {
      await t.press(/^Find my FM-1$/);
      await t.says(/Your FM-1 runs/);
      await t.tick();
      const reached = new Promise<void>((resolve) => (t.fm1.onRequest = (m, count) => m === 'loader' && count === 20 && resolve()));
      await t.press(/^Install Strudelino/);
      await reached;
      t.page.on('dialog', (d) => void d.accept());
      await t.page.reload();
      await t.press(/^Find my FM-1$/);
      await t.says(/did not end/);
      await t.press(/^Go on with/);
      await t.says(/^Done\./, 60_000);
      assert.ok(t.fm1.has(now.raw));
    } finally {
      await t.close();
    }
  });

  // M-VAVE's bootloader does not go on with an update after the FM-1 was off.
  test('switched off while the loader writes: the page never says that it is done, or that it waits', async () => {
    const t = await open(browser, site.address, OTHER, all);
    try {
      await t.press(/^Find my FM-1$/);
      await t.says(/Your FM-1 runs/);
      await t.page.getByText('Charge the FM-1 first').waitFor();
      await t.tick();
      const cut = new Promise<void>((resolve) => {
        t.fm1.onRequest = (mode, count) => {
          if (mode !== 'loader' || count !== 60) return;
          t.fm1.onRequest = undefined;
          void t.fm1.unplug().then(resolve);
        };
      });
      await t.press(/^Install Strudelino/);
      await cut;
      await t.complains(/If it went off, read "If something goes wrong"/, 60_000);
      await t.fm1.plug();
      assert.ok(t.fm1.dark);
      await t.says(/^No FM-1 found/);
      assert.ok(await t.page.getByText('the installation cannot go on after that').isVisible());
    } finally {
      await t.close();
    }
  });

  test('a browser that already allows MIDI finds the FM-1 by itself', async () => {
    const t = await open(browser, site.address, V16, all, { allowed: true });
    try {
      await t.says(/official firmware/);
      await t.fm1.unplug();
      await t.says(/No FM-1 found/);
      await t.fm1.plug();
      await t.says(/official firmware/);
    } finally {
      await t.close();
    }
  });

  test('what it cannot install on: another device, nothing, a refused permission', async () => {
    const other = await open(browser, site.address, { id: 'SMK-37_016', port: 'FM-1' }, all);
    try {
      await other.press(/^Find my FM-1$/);
      await other.says(/not an FM-1.*SMK-37_016/);
      assert.equal(await other.button.textContent(), 'Look again');
      assert.ok(!started(other.fm1.sent));
    } finally {
      await other.close();
    }
    const none = await open(browser, site.address, V16, all, { plugged: false });
    try {
      await none.page.evaluate(() => ((globalThis as any).fm1.refuse = true));
      await none.press(/^Find my FM-1$/);
      await none.complains(/does not let this page use MIDI/);
      await none.page.evaluate(() => ((globalThis as any).fm1.refuse = false));
      await none.page.evaluate(() => (globalThis as any).fm1.add('Launchpad'));
      await none.press(/^Find my FM-1$/);
      await none.says(/No FM-1 found/, 30_000);
      assert.equal(await none.alert(), '');
      await none.page.getByRole('button', { name: 'Try Launchpad' }).click();
      await none.page.getByText('Launchpad is not an FM-1, or it does not answer.').waitFor({ timeout: 20_000 });
    } finally {
      await none.close();
    }
  });

  test('a port that another program has', async () => {
    const t = await open(browser, site.address, V16, all);
    try {
      await t.page.evaluate(() => ((globalThis as any).fm1.taken = true));
      await t.press(/^Find my FM-1$/);
      await t.says(/Another program is using the FM-1/);
      await t.page.evaluate(() => ((globalThis as any).fm1.taken = false));
      await t.press(/^Look again$/);
      await t.says(/official firmware/);
    } finally {
      await t.close();
    }
  });

  test('a package that changed on the way is never sent', async () => {
    const context = await browser.newContext({ userAgent: WINDOWS }), page = await context.newPage();
    try {
      await page.route('**/*.fwsc', (route) => {
        const body = Buffer.from(now.raw);
        body[200_000]! ^= 1;
        return route.fulfill({ body });
      });
      await page.goto(`${site.address}install/`);
      await reader(page).complains(/could not be loaded: its SHA-256/);
    } finally {
      await context.close();
    }
  });

  test('a browser without MIDI says where to go', async () => {
    const context = await browser.newContext(), page = await context.newPage();
    try {
      await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'requestMIDIAccess', { value: undefined }));
      await page.goto(`${site.address}install/`);
      const t = reader(page);
      await t.says(/Chrome or Edge/);
      assert.ok(await t.button.isDisabled());
    } finally {
      await context.close();
    }
  });

  test('with the keyboard alone, and with names for a screen reader', async () => {
    const t = await open(browser, site.address, V16, all);
    try {
      await t.button.focus();
      await t.page.keyboard.press('Enter');
      await t.says(/official firmware/);
      await t.page.getByLabel('I have a backup, or nothing to keep').focus();
      await t.page.keyboard.press('Space');
      await t.page.keyboard.press('Tab');
      assert.equal(await t.page.evaluate(() => document.activeElement?.id), 'go');
      await t.page.keyboard.press('Enter');
      await t.page.getByRole('progressbar', { name: 'Installation' }).waitFor();
      assert.ok(await t.page.getByRole('status').first().isVisible());
      await t.says(/^Done\./, 60_000);
    } finally {
      await t.close();
    }
  });

  for (const [how, { colorScheme, viewport }] of LOOKS)
    test(`how it looks at each step: ${how}`, async () => {
      const t = await open(browser, site.address, V16, all);
      try {
        t.fm1.readout = ['no crash recorded', 'end'];
        await t.page.emulateMedia({ colorScheme });
        await t.page.setViewportSize(viewport);
        await t.press(/^Find my FM-1$/);
        await t.says(/official firmware/);
        for (const more of await t.page.locator('details').all()) await more.evaluate((e: HTMLDetailsElement) => (e.open = true));
        await t.choose(all[0]!); // (not M-VAVE's)
        await t.file.filter({ hasText: /./ }).waitFor();
        await look(t.page);
        await t.tick();
        await t.press(/^Install Strudelino 0\.2\.0$/);
        await t.says(/^Writing/);
        await look(t.page);
        await t.says(/^Done\./, 60_000);
        await t.page.getByRole('button', { name: 'Read the crash report' }).click();
        await t.page.locator('#report').waitFor();
        await look(t.page);
        await t.fm1.unplug();
        await t.says(/^No FM-1 found/);
        await look(t.page);
        assert.deepEqual(t.errors, []);
      } finally {
        await t.close();
      }
    });
});
