// SPDX-License-Identifier: AGPL-3.0-or-later
// The built site on a local address, in Chrome, with a simulated FM-1 on its Web MIDI. The packages are the firmware's own, with the versions that
// the tests need.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright-core';
import { STOCK_FILES } from '../../firmware/fm1-base/web/fm1pkg.js';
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

/**
 * A file that passes for M-VAVE's V16: our package under its name. `pin` makes a page take it, as it takes the real one by its size and SHA-256. With
 * STOCK=~/Downloads/FM-1.fwsc the tests use the real file, on the page as it is.
 */
export const official: { raw: Uint8Array; pin: (page: Page) => Promise<void> } = process.env.STOCK
  ? { raw: new Uint8Array(readFileSync(process.env.STOCK)), pin: async () => {} }
  : pretend();
function pretend() {
  const { raw } = asVersion('FM-1_016', 5);
  const { size, sha256 } = STOCK_FILES['FM-1_016'], ours = createHash('sha256').update(raw).digest('hex');
  return {
    raw,
    pin: async (page: Page) => void (await page.route('**/install.js', async (route) => {
      const response = await route.fetch(), body = await response.text();
      if (!body.includes(sha256) || !body.includes(String(size))) throw new Error('the page does not have the SHA-256 of V16');
      await route.fulfill({ response, body: body.replace(sha256, ours).replace(String(size), String(raw.length)) });
    })),
  };
}

/** Builds the site with this package and this version of the Library, or without, from the root as site-deploy.yml does. Gives its folder. */
export function buildSite(name: string, file?: string, library?: string): string {
  const out = join(DIR, name);
  execFileSync('node', [here('../build.mjs'), '--out', out, ...(file ? ['--package', file] : []), ...(library ? ['--library', library] : [])], { stdio: 'pipe', cwd: here('../..') });
  return out;
}

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
/** In light and dark, on a computer and on a phone. 320 pixels are also what is left of 1280 at a zoom of 400 %. */
export const LOOKS = (['light', 'dark'] as const).flatMap((colorScheme) => ([['a computer', { width: 1280, height: 800 }], ['a phone', { width: 320, height: 640 }]] as const)
  .map(([device, viewport]) => [`${colorScheme}, on ${device}`, { colorScheme, viewport }] as const));
/** What a page is as it stands now: it fits, its headings go down a step at a time, and axe finds nothing. What a script draws is another page: look again. */
export async function look(page: Page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'wider than the screen');
  const levels = await page.locator('h1, h2, h3, h4').evaluateAll((all) => all.filter((h) => h.checkVisibility()).map((h) => Number(h.localName[1])));
  assert.ok(levels[0] === 1 && levels.every((level, k) => !k || (level > 1 && level <= levels[k - 1]! + 1)), `headings: ${levels}`);
  await page.evaluate(AXE);
  const { violations } = await page.evaluate(() => (globalThis as any).axe.run(document, { resultTypes: ['violations'], rules: { 'target-size': { enabled: true } } }));
  assert.deepEqual(violations.map((v: any) => `${v.id}: ${v.nodes.map((n: any) => n.target).join(', ')}`), []);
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
  await official.pin(page);
  await page.goto(`${address}install/`);
  if (plugged) await fm1.plug();
  return { page, fm1, errors, asked, ...reader(page, fm1), close: async () => { await fm1.unplug(); await context.close(); } };
}

export function reader(page: Page, fm1?: FM1) {
  const status = () => page.locator('#status').textContent();
  const wait = (id: string, text: RegExp, timeout: number) =>
    page.waitForFunction(([at, source]) => new RegExp(source!).test(document.getElementById(at!)!.textContent!), [id, text.source], { timeout, polling: 50 })
      .catch(async () => { throw new Error(`"${text.source}" did not come. The page says "${await status()}" and "${await page.locator('#alert').textContent()}"\n${await page.locator('#log').textContent()}\n${fm1?.log ?? ''}`); });
  return {
    status,
    alert: () => page.locator('#alert').textContent(),
    says: (text: RegExp, timeout = 15_000) => wait('status', text, timeout),
    complains: (text: RegExp, timeout = 15_000) => wait('alert', text, timeout),
    button: page.locator('#go'),
    /** Presses the button when it says this. */
    press: (name: RegExp) => page.getByRole('button', { name, disabled: false }).click({ timeout: 15_000 }),
    tick: () => page.getByLabel('I have a backup, or nothing to keep').check(),
    choose: (raw: Uint8Array) => page.getByLabel('Choose the file you downloaded').setInputFiles({ name: 'FM-1.fwsc', mimeType: 'application/octet-stream', buffer: Buffer.from(raw) }),
    file: page.locator('#official-status'),
  };
}
