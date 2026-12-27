// SPDX-License-Identifier: AGPL-3.0-or-later
// Which tags publish the Library.
import assert from 'node:assert/strict';
import { test } from 'node:test';
// @ts-expect-error: a script without types
import { check } from '../release.mjs';

const pkg = (version: string, tag?: string) => ({ version, publishConfig: { tag } });

test('a stable version goes under latest, a beta under next', () => {
  assert.deepEqual(check('library-v1.0.0', pkg('1.0.0', 'latest')), { version: '1.0.0', label: 'latest' });
  assert.deepEqual(check('library-v1.1.0-beta.2', pkg('1.1.0-beta.2', 'next')), { version: '1.1.0-beta.2', label: 'next' });
});

test('a tag that does not agree with package.json stops', () => {
  assert.throws(() => check('library-v1.0.0', pkg('1.0.1', 'latest')), /package\.json says 1\.0\.1/);
  assert.throws(() => check('library-v1.0.0', pkg('1.0.0', 'next')), /goes under "latest"/);
  assert.throws(() => check('library-v1.1.0-beta.1', pkg('1.1.0-beta.1', 'latest')), /goes under "next"/);
  assert.throws(() => check('library-v1.0.0', { version: '1.0.0' }), /goes under "latest"/);
});

test('trials and malformed tags stop', () => {
  assert.throws(() => check('library-v0.0.1-trial.1', pkg('0.0.1-trial.1', 'trial')), /only stable versions and betas/);
  for (const tag of ['', 'v1.0.0', 'firmware-v1.0.0', 'library-v1.0', 'library-v01.0.0', 'library-v1.0.0-beta', 'library-v1.0.0;id'])
    assert.throws(() => check(tag, pkg('1.0.0', 'latest')), /a Library tag is/, tag);
});
