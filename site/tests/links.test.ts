// SPDX-License-Identifier: AGPL-3.0-or-later
// The links of ours that lead nowhere stop the build.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { dead } from '../links.ts';

const GITHUB = 'https://github.com/spippoli/strudelino';

/** What is wrong with a site whose front page has these links. */
function wrong(...links: string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'strudelino-links-')), site = join(dir, 'site'), source = join(dir, 'source');
  try {
    for (const folder of [`${site}/play`, `${source}/docs`]) mkdirSync(folder, { recursive: true });
    writeFileSync(`${source}/docs/usage.md`, '# Using\n## A `part`\n');
    writeFileSync(`${site}/play/index.html`, '<h1 id="knobs">Knobs</h1>');
    writeFileSync(`${site}/style.css`, '');
    writeFileSync(`${site}/index.html`, `<h1 id="top">Top</h1>${links.map((l) => `<a href="${l}">x</a>`).join('')}`);
    return dead(site, source);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test('links that lead somewhere', () => {
  assert.deepEqual(wrong('./', '#top', 'play/', 'play/#knobs', 'play/index.html', 'style.css', 'https://strudel.cc/#nothing', 'https://spippoli.github.io/strudelino/play/#knobs',
    GITHUB, `${GITHUB}/issues`, `${GITHUB}/tree/main/docs`, `${GITHUB}/blob/main/docs/usage.md`, `${GITHUB}/blob/main/docs/usage.md#a-part`), []);
});

for (const [link, why] of [
  ['plai/', /no page/], ['play', /no page/], ['#botom', /no such anchor/], ['play/#keys', /no such anchor/], ['https://spippoli.github.io/strudelino/plai/', /no page/],
  ['/install/', /leaves the site/], ['../', /leaves the site/], [`${GITHUB}/blob/main/docs/use.md`, /no such file/], [`${GITHUB}/blob/main/docs/usage.md#b`, /no such heading/],
] as const)
  test(`${link} does not`, () => {
    const found = wrong(link);
    assert.equal(found.length, 1);
    assert.match(found[0]!, why);
  });

test('an anchor that is there twice', () => {
  assert.match(wrong('"></a><p id="top"></p><a href="#top')[0]!, /two places have the anchor #top/);
});
