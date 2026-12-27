// SPDX-License-Identifier: AGPL-3.0-or-later
// The built site on a local address, in Chrome, with a simulated FM-1 on its Web MIDI. The packages are the firmware's own, with the versions that
// the tests need.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright-core';
import { FM1, type Start } from './fm1.ts';
export { serve } from '../serve.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const FIRMWARE = here('../../firmware/');
const DIR = mkdtempSync(join(tmpdir(), 'strudelino-site-'));
process.on('exit', () => rmSync(DIR, { recursive: true, force: true }));

/**
 * The package that `make package` built, as if it were another version. Only its identity changes, and with `changed` some of its firmware, as between two
 * versions. The rest is what an FM-1 gets.
 */
export function asVersion(product: string, changed = 0): { file: string; raw: Uint8Array } {
  const file = join(DIR, `${product}.fwsc`);
  execFileSync(`${FIRMWARE}fm1-base/.venv/bin/python`, [here('make_package.py'), `${FIRMWARE}build/strudelino.fwsc`, product, String(changed), file]);
  return { file, raw: new Uint8Array(readFileSync(file)) };
}

/** Builds the site with this package, or without. Gives its folder. */
export function buildSite(name: string, file?: string): string {
  const out = join(DIR, name);
  execFileSync('node', [here('../build.mjs'), '--out', out, ...(file ? ['--package', file] : [])], { stdio: 'pipe' });
  return out;
}

export const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

/** The install page with an FM-1 plugged in. fm1-base writes in another, slower way on Linux, so the page thinks that it is on Windows. */
export async function open(browser: Browser, address: string, start: Start, packages: Uint8Array[], { linux = false, allowed = false, plugged = true } = {}) {
  const context = await browser.newContext(linux ? {} : { userAgent: WINDOWS });
  const page = await context.newPage();
  const errors: string[] = [], asked: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('request', (r) => asked.push(r.url()));
  const fm1 = new FM1(start, packages);
  await page.addInitScript((yes) => ((globalThis as any).fm1allowed = yes), allowed);
  await fm1.connect(page);
  await page.goto(`${address}install/`);
  if (plugged) await fm1.plug();
  return { page, fm1, errors, asked, ...reader(page), close: async () => { await fm1.unplug(); await context.close(); } };
}

export function reader(page: Page) {
  const status = () => page.locator('#status').textContent();
  const wait = (id: string, text: RegExp, timeout: number) =>
    page.waitForFunction(([at, source]) => new RegExp(source!).test(document.getElementById(at!)!.textContent!), [id, text.source], { timeout, polling: 50 })
      .catch(async () => { throw new Error(`"${text.source}" did not come. The page says "${await status()}" and "${await page.locator('#alert').textContent()}"\n${await page.locator('#log').textContent()}`); });
  return {
    status,
    alert: () => page.locator('#alert').textContent(),
    says: (text: RegExp, timeout = 15_000) => wait('status', text, timeout),
    complains: (text: RegExp, timeout = 15_000) => wait('alert', text, timeout),
    button: page.locator('#go'),
    /** Presses the button when it says this. */
    press: (name: RegExp) => page.getByRole('button', { name, disabled: false }).click({ timeout: 15_000 }),
    tick: () => page.getByLabel('I have a backup, or nothing to keep').check(),
  };
}
