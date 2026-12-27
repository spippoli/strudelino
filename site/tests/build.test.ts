// SPDX-License-Identifier: AGPL-3.0-or-later
// What the build refuses, and what it makes.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { anchorsOf } from '../markdown.ts';
import { ours } from '../src/packages.ts';
import { asVersion, buildSite } from './site.ts';

const metaIn = (folder: string) => JSON.parse(/id="package">(.*?)<\/script>/.exec(readFileSync(`${folder}/install/index.html`, 'utf8'))![1]!);

test('the page carries the package, its identity and its SHA-256', async () => {
  const { file, raw } = asVersion('FM-1_5466010203');
  const folder = buildSite('whole', file), meta = metaIn(folder);
  assert.equal(meta.product, 'FM-1_5466010203');
  const served = new Uint8Array(readFileSync(`${folder}/install/${meta.file}`));
  assert.deepEqual(served, raw);
  assert.equal((await ours(served, meta)).product, 'FM-1_5466010203');
});

test('a package that is not the one of the page is refused', async () => {
  const { file, raw } = asVersion('FM-1_5466010203');
  const meta = metaIn(buildSite('refuses', file));
  const changed = raw.slice();
  changed[300_000]! ^= 1;
  await assert.rejects(ours(changed, meta), /SHA-256/);
  await assert.rejects(ours(raw.subarray(0, -512), meta), /SHA-256/);
  await assert.rejects(ours(raw, { ...meta, product: 'FM-1_5466010204' }), /identity/);
});

test("another firmware's package does not become a page", () => {
  assert.throws(() => buildSite('other', asVersion('FM-1_600').file), /not Strudelino/);
});

test('without a package there is still a page', () => {
  assert.equal(metaIn(buildSite('empty')), null);
});

test('/update leads to the page, and /words has the file that the firmware names', () => {
  const folder = buildSite('whole');
  assert.ok(readFileSync(`${folder}/update/index.html`, 'utf8').includes('url=../install/"'));
  const header = readFileSync(new URL('../../firmware/build/gen/ann_words.h', import.meta.url), 'utf8');
  const [, address, file] = /"(https:\/\/spippoli\.github\.io\/strudelino\/words\/)(\w+\.json)"/.exec(header)!;
  assert.ok(address);
  assert.ok(JSON.parse(readFileSync(`${folder}/words/${file}`, 'utf8')));
});

test('a version of the Library that is not published does not become a page', () => {
  for (const version of ['0.0.1-trial.1', '0.0.0-stage', 'latest', '1.0']) assert.throws(() => buildSite('trial', undefined, version), /not a published version/, version);
});

test('the READMEs lead to pages, files and headings that exist', () => {
  const site = buildSite('linked'), root = new URL('../../', import.meta.url);
  for (const text of ['README.md', 'library/README.md']) {
    const at = new URL(text, root), links = [...readFileSync(at, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)].map(([, link]) => link!);
    assert.ok(links.length > 5, text);
    if (text.startsWith('library')) assert.deepEqual(links.filter((link) => !link.startsWith('https://')), [], 'npm shows it outside the repository');
    for (const link of links) {
      const page = /^https:\/\/spippoli\.github\.io\/strudelino\/([^#]*)(?:#(.+))?$/.exec(link);
      if (page) {
        const html = readFileSync(`${site}/${page[1]}index.html`, 'utf8');
        assert.ok(!page[2] || html.includes(` id="${page[2]}"`), `${text}: ${link}`);
      } else if (!/^[a-z]+:/.test(link)) {
        const to = new URL(link, at);
        assert.ok(existsSync(new URL(to.pathname, 'file:')), `${text}: ${link}`);
        assert.ok(!to.hash || anchorsOf(readFileSync(new URL(to.pathname, 'file:'), 'utf8')).has(to.hash.slice(1)), `${text}: ${link}`);
      }
    }
  }
});

test('the addresses in the Library and in the firmware, which stay in what is published, are pages with the place that they name', () => {
  const site = buildSite('linked'), root = new URL('../../', import.meta.url);
  for (const file of ['library/src/notice.ts', 'firmware/fm1.toml', 'firmware/tools/release.py']) {
    const found = [...readFileSync(new URL(file, root), 'utf8').matchAll(/https:\/\/spippoli\.github\.io\/strudelino\/([\w/-]*)(?:#([\w-]+))?/g)];
    assert.ok(found.length, file);
    for (const [address, path, place] of found) {
      const page = `${site}/${path}index.html`;
      assert.ok(existsSync(page) && (!place || readFileSync(page, 'utf8').includes(` id="${place}"`)), `${file}: ${address}`);
    }
  }
});
