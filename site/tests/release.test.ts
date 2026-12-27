// SPDX-License-Identifier: AGPL-3.0-or-later
// Which release the page installs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-ignore: a script without types
import { pick } from '../release.mjs';

const release = (tag_name: string, more = {}) => ({ tag_name, draft: false, prerelease: false, assets: [{ name: `strudelino-${tag_name.replace('firmware-v', '')}.fwsc` }], ...more });

test('the highest version, whatever the order', () => {
  assert.equal(pick([release('firmware-v0.9.0'), release('firmware-v0.10.0'), release('firmware-v0.9.12')]), 'firmware-v0.10.0');
});

test('not the drafts, the betas after 1.0, the Library, nor a release without its package', () => {
  const beta = release('firmware-v1.0.91', { prerelease: true, assets: [{ name: 'strudelino-1.0.91-beta.zip' }] });
  assert.equal(pick([release('firmware-v1.0.0'), beta, release('firmware-v2.0.0', { draft: true }), release('library-v3.0.0'), release('firmware-v1.1.0', { assets: [] })]), 'firmware-v1.0.0');
});

test('nothing published yet', () => {
  assert.equal(pick([]), undefined);
  assert.equal(pick([release('library-v1.0.0')]), undefined);
});
