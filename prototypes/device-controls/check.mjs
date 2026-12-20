// Opens index.html from disk in a headless browser, runs every scenario in every proposal, works every control by mouse and
// keyboard, and takes screenshots.   node check.mjs [screenshot directory]     needs playwright-core
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const page = await (await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })).newPage({ viewport: { width: 1560, height: 1500 } });
const shots = process.argv[2], bad = [];
if (shots) mkdirSync(shots, { recursive: true });
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) bad.push(m.text()); });
page.on('pageerror', (e) => bad.push(e.message));
page.on('request', (r) => { if (!r.url().startsWith('file:')) bad.push(`network: ${r.url()}`); });
let passed = 0;
const is = (what, ok) => { if (ok) passed++; else bad.push(`FAILED ${what}`); };
const shot = async (name) => { if (shots) await page.locator('#big').screenshot({ path: `${shots}/${name}.png` }); };
const S = (f) => page.evaluate(`(() => { const S = mock.S; return ${f}; })()`);

await page.goto(`file://${resolve(process.env.MOCK ?? 'index.html')}`);
for (const p of ['A', 'B', 'C', 'R']) {
  await page.evaluate((p) => mock.choose(p), p);
  await page.waitForTimeout(200);
  if (shots) await page.screenshot({ path: `${shots}/${p}-page.png` });
  for (const n of await page.evaluate(() => Object.keys(mock.SCEN))) {
    await page.evaluate((p) => mock.choose(p), p);
    await page.locator('#scen button', { hasText: n }).click();
    for (let i = 1; ; i++) {
      await page.waitForFunction(() => !document.getElementById('next').disabled || document.getElementById('step').textContent.startsWith('End'), null, { timeout: 15000 });
      await page.waitForTimeout(60);
      if ((await page.locator('#step').textContent()).startsWith('End')) { is(`${p} ${n}`, i > 3); break; }
      await shot(`${p}-${n.replace(/\W+/g, '-')}-${i}`);
      await page.locator('#next').click();
    }
  }
  // every control, with the mouse and with the keyboard
  await page.evaluate((p) => mock.choose(p), p);
  for (const b of await page.locator('#device .btn').all()) {
    const name = await b.getAttribute('aria-label');
    for (const how of ['mouse', 'keyboard']) {
      if (how === 'mouse') { await b.hover(); await page.mouse.down(); } else { await b.focus(); await page.keyboard.down('Enter'); }
      is(`${p} ${name} ${how} down`, await S(`S.btns.has('${name}')`));
      await (how === 'mouse' ? page.mouse.up() : page.keyboard.up('Enter'));
      is(`${p} ${name} ${how} up`, !(await S(`S.btns.has('${name}')`)));
    }
  }
  await page.evaluate((p) => mock.choose(p), p);
  const angle = (k) => k.locator('i').evaluate((e) => e.style.transform);
  for (const k of await page.locator('#device .knob').all()) {
    for (const how of ['wheel', 'arrow', 'drag']) {
      await page.waitForTimeout(40);
      const before = await angle(k);
      if (how === 'wheel') { await k.hover(); await page.mouse.wheel(0, 100); }
      if (how === 'arrow') { await k.focus(); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); }
      if (how === 'drag') { await k.hover(); await page.mouse.down(); await page.mouse.move(300, 600); await page.mouse.up(); }
      await page.waitForTimeout(60);
      is(`${p} ${await k.getAttribute('aria-label')} ${how}`, before !== (await angle(k)));
    }
  }
  const keys = await page.locator('#device .key').all();
  is('27 keys', keys.length === 27);
  for (const [i, k] of keys.entries()) {
    await k.hover(); await page.mouse.down(); is(`${p} key ${i} mouse`, await S(`S.held.has(${i})`)); await page.mouse.up();
    const c = await k.locator('span').textContent();
    await page.keyboard.down(c); is(`${p} key ${i} letter ${c}`, await S(`S.held.has(${i})`)); await page.keyboard.up(c);
    is(`${p} key ${i} up`, !(await S(`S.held.has(${i})`)));
  }
}
console.log(`${passed} checks passed, ${bad.length} problems`);
console.log(bad.slice(0, 20).join('\n'));
await page.context().browser().close();
process.exit(bad.length ? 1 : 0);
