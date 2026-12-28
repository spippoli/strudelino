// SPDX-License-Identifier: AGPL-3.0-or-later
// For the check of stage 7: the whole site as it will be with the firmware and the Library published, in a Chrome window. Its links open the live strudel.cc, which gets the
// Library built here in place of the published one. It writes nothing to an FM-1. The install page does, when its button is pressed.
//   node bench/site.mjs [--library X.Y.Z] [--package FILE.fwsc] [--sim]
// --library  the version that the pages and the code show (1.0.0-beta.1)
// --package  the firmware of the install page. Without it the page says that there is none
// --sim      the simulator in place of the FM-1, and Chrome without its window, to try this script: it opens an example by its link, and plays it
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { serve } from '../site/serve.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), OUT = mkdtempSync(join(tmpdir(), 'strudelino-site-'));
const { chromium } = createRequire(`${ROOT}library/package.json`)('playwright-core');
const { values } = parseArgs({ options: { library: { type: 'string', default: '1.0.0-beta.1' }, package: { type: 'string' }, sim: { type: 'boolean' } } });

execFileSync('node', [`${ROOT}site/build.mjs`, '--out', OUT, '--library', values.library, ...(values.package ? ['--package', values.package] : [])], { stdio: 'inherit' });
const site = await serve(OUT);
const browser = await chromium.launch({ channel: 'chrome', headless: !!values.sim, args: values.sim ? ['--mute-audio'] : [] });
const context = await browser.newContext({ viewport: null, serviceWorkers: 'block' });
await context.grantPermissions(['midi', 'midi-sysex'], { origin: 'https://strudel.cc' });
await context.route(`https://cdn.jsdelivr.net/npm/strudelino@${values.library}**`, (route) => route.fulfill({
  path: `${ROOT}library/dist/strudelino.min.js`, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }));
const said = [];
context.on('page', (page) => {
  page.on('console', (message) => {
    if (!/\[lino\]/.test(message.text())) return;
    said.push(message.text());
    console.log(new Date().toISOString().slice(11, 19), message.text().replace(/%c|background.*$/g, ''));
  });
  page.on('pageerror', (e) => console.log('page error:', e.message));
});
const page = await context.newPage();

if (values.sim) {
  const device = new (await import('../library/tests/simulator.ts')).Simulator();
  await device.attach(page);
  await page.goto(`${site.address}examples/`);
  await page.goto(await page.locator('a', { hasText: 'Open in Strudel: Four knobs' }).getAttribute('href'));
  await page.waitForFunction(() => globalThis.strudelMirror && globalThis.Pattern);
  await page.click('.cm-content');
  await page.keyboard.press('Control+Enter');
  for (let i = 0; i < 100 && !said.some((line) => /Connected to the Device/.test(line)); i++) await page.waitForTimeout(100);
  await browser.close();
  await device.stop();
  if (!said.some((line) => /Connected to the Device/.test(line))) throw new Error('the example did not reach the Device');
} else {
  await page.goto(site.address);
  console.log(`${site.address}\nClose the window to end.`);
  await new Promise((resolve) => browser.on('disconnected', resolve));
}
site.close();
rmSync(OUT, { recursive: true });
