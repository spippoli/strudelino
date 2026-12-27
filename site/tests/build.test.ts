// SPDX-License-Identifier: AGPL-3.0-or-later
// What the build refuses, and what it makes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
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
