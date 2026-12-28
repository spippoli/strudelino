// SPDX-License-Identifier: AGPL-3.0-or-later
// Installs that are cut at random, several times in a row, on installs, updates and returns to the official firmware. After each cut someone plugs in
// again and presses the button that the page offers, and in the end the right firmware must be there, byte for byte.
//
// RUNS=40 SEED=7 npm run test:wrong for more. Each run says its seed, and SEED=N RUNS=1 plays that one again, as far as the times allow.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium } from 'playwright-core';
import type { Start } from './fm1.ts';
import { asVersion, buildSite, official, open, serve } from './site.ts';

const RUNS = Number(process.env.RUNS ?? 8), SEED = Number(process.env.SEED ?? 1);
const old = asVersion('FM-1_5466000100', 60), now = asVersion('FM-1_5466000200');
const all = [old.raw, now.raw, official.raw];
const STARTS: Start[] = [
  { id: 'FM-1_016', port: 'FM-1', plain: true },
  { id: 'FM-1_600', port: 'Felucca FM-1' },
  { id: 'FM-1_5466000100', port: 'Strudelino FM-1' },
];

let browser: Browser, site: Awaited<ReturnType<typeof serve>>;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome' });
  site = await serve(buildSite('wrong', now.file));
});
after(async () => {
  await browser.close();
  site.close();
});

/** Numbers from 0 to 1, the same for the same seed (mulberry32). */
function dice(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type When = { ms: number } | { mode: 'running' | 'loader'; read: number };
/** Half of the cuts come at any time, and many of those fall in a pause. The others come at a read of the package, most while the loader writes. */
const when = (roll: () => number): When =>
  roll() < 0.5 ? { ms: Math.round(roll() * 13_000) } : roll() < 0.2 ? { mode: 'running', read: 1 + Math.floor(roll() * 30) } : { mode: 'loader', read: 1 + Math.floor(roll() * 140) };
const tell = (w: When) => ('ms' in w ? `${w.ms} ms` : `read ${w.read} of the ${w.mode === 'loader' ? 'loader' : 'firmware'}`);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('cut at random', { concurrency: 8 }, () => {
  for (let seed = SEED; seed < SEED + RUNS; seed++) {
    const roll = dice(seed), pick = <T>(list: readonly T[]) => list[Math.floor(roll() * list.length)]!;
    const start = pick(STARTS), leaves = seed % 4 === 0; // (the way back takes longer)
    const cuts = Array.from({ length: 1 + Math.floor(roll() * 3) }, () => ({ how: pick(['cable', 'cable', 'reload', 'off'] as const), when: when(roll), away: Math.round(300 + roll() * 2500) }));
    const story: string[] = [`seed ${seed}: from ${start.id} to ${leaves ? 'the official firmware' : 'Strudelino'}`];

    test(`${story[0]}, ${cuts.map((c) => `${c.how} at ${tell(c.when)}`).join(', ')}`, async () => {
      const target = leaves ? official.raw : now.raw;
      const t = await open(browser, site.address, start, all);
      t.page.on('dialog', (d) => void d.accept());
      const { page, fm1 } = t;
      const shown = () => page.evaluate(() => {
        const at = (id: string) => document.getElementById(id) as HTMLButtonElement;
        return { status: at('status').textContent!, go: at('go').textContent!, enabled: !at('go').disabled, asks: !at('consent').hidden, officialEnabled: !at('official-go').disabled, writing: !at('bar').hidden, looking: /^Looking/.test(at('status').textContent!) };
      });
      const done = () => fm1.has(target) && !fm1.waits;

      /** One thing that a person does when the page waits for them. True when it started to write. */
      const act = async (): Promise<boolean> => {
        const now = await shown();
        if (now.writing || now.looking) return false;
        if (now.status.startsWith('Done')) assert.ok(fm1.has(now.status.includes('official') ? official.raw : all[1]!), `it says "${now.status}" and it is not`);
        const line = `the page: "${now.status}", ${now.go}`;
        if (story.at(-1) !== line) story.push(line);
        if (leaves && now.officialEnabled) {
          await page.locator('#official-go').click();
          return true;
        }
        const first = /^(Install Strudelino|Update|Install it again|Go on)/.test(now.go);
        if (leaves && ((first && !now.go.startsWith('Go on')) || /M-VAVE's own firmware/.test(now.status))) {
          // The file is asked for again in a page that was loaded again, and the question of the backup by each firmware that is not ours.
          if (!/^This is/.test((await t.file.textContent())!)) await t.choose(official.raw);
          else if (await page.locator('#official-kept').isVisible()) await page.locator('#official-kept').check();
          return false;
        }
        if (now.asks) await page.locator('#kept').check();
        if (await page.locator('#go').isDisabled()) return false;
        await page.locator('#go').click();
        return first;
      };

      try {
        for (const cut of [...cuts, undefined]) {
          for (let started = false, tries = 0; !started && !done(); tries++) {
            assert.ok(tries < 400, `the page is stuck: ${JSON.stringify(await shown())}`);
            started = await act();
            await wait(100);
          }
          if (!cut) break;
          const at = cut.when;
          if ('ms' in at) await wait(at.ms);
          else {
            await new Promise<void>((resolve) => {
              const late = setTimeout(() => {
                fm1.onRequest = undefined; // (or it would pull the cable later on, with nobody to plug it in again)
                resolve();
              }, 20_000); // (an update may need fewer reads than that)
              fm1.onRequest = (mode, count) => {
                if (mode !== at.mode || count < at.read) return;
                fm1.onRequest = undefined;
                clearTimeout(late);
                if (cut.how !== 'reload') void (cut.how === 'off' ? fm1.unplug() : fm1.pull()); // at once, not when this program gets to it
                resolve();
              };
            });
          }
          story.push(`${cut.how} at ${tell(at)}, with "${(await shown()).status}"`);
          if (cut.how === 'reload') await page.reload();
          else {
            await (cut.how === 'off' ? fm1.unplug() : fm1.pull());
            await wait(cut.away);
            await fm1.plug();
          }
          if (fm1.dark) {
            // Only a board on its USB lines helps now. The page must not say that it is done, nor that it will go on.
            await t.says(/^No FM-1 found/, 60_000);
            assert.ok(!(await shown()).officialEnabled);
            return;
          }
        }
        for (let until = Date.now() + 150_000; ; await wait(100)) {
          const { status, writing } = await shown();
          if (done() && !writing && /runs (Strudelino 0\.2\.0|the official firmware)/.test(status)) break;
          assert.ok(Date.now() < until, `it does not end: ${JSON.stringify(await shown())}`);
          await act();
        }
        assert.ok(fm1.has(target));
        assert.ok((await shown()).enabled || (await shown()).asks, 'the button is dead');
        assert.ok(!t.errors.length, t.errors.join());
      } catch (e) {
        throw new Error(`${(e as Error).message}\n${story.join('\n')}\n${fm1.starts}\n${fm1.log}\n${await page.locator('#log').textContent().catch(() => '')}\nalert: ${await t.alert().catch(() => '')}`);
      } finally {
        await t.close();
      }
    });
  }
});
