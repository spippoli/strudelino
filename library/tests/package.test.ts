// SPDX-License-Identifier: AGPL-3.0-or-later
// What `npm pack` would publish: only the built file, its source map, the licence, the README and package.json, with
// a version and an npm label that agree. A published version can never be withdrawn. Builds the Library first.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const DIR = new URL('..', import.meta.url);
const npm = (...args: string[]) => execFileSync('npm', args, { cwd: DIR, encoding: 'utf8' });
const pkg = JSON.parse(readFileSync(new URL('package.json', DIR), 'utf8'));
const README = readFileSync(new URL('README.md', DIR), 'utf8');

/** The npm label for each kind of version: trials and betas never become the one npm and jsDelivr give by default. */
const LABELS: Record<string, string> = { '': 'latest', trial: 'trial', beta: 'next' };

test('the package contains the built file, its source map, the licence, the README and package.json', () => {
  npm('run', 'build', '--silent');
  const [packed] = JSON.parse(npm('pack', '--dry-run', '--json', '--ignore-scripts'));
  assert.deepEqual(packed.files.map((file: { path: string }) => file.path).sort(), [
    'LICENSE',
    'README.md',
    'dist/strudelino.min.js',
    'dist/strudelino.min.js.map',
    'package.json',
  ]);
});

test('the address without a file path gives the built file as it is', () => {
  // jsDelivr minifies the default file itself, unless it already ends in .min.js
  for (const field of ['main', 'exports', 'browser', 'jsdelivr', 'unpkg']) {
    assert.equal(pkg[field], './dist/strudelino.min.js', field);
  }
  assert.equal(pkg.private, undefined);
});

test('the version and its npm label agree, and the README gives the line for that version', () => {
  const kind = /^\d+\.\d+\.\d+(?:-([a-z]+)\.\d+)?$/.exec(pkg.version)?.[1] ?? '';
  assert.ok(kind in LABELS, `a version such as 1.0.0, 1.0.0-beta.1 or 0.0.1-trial.1: ${pkg.version}`);
  assert.equal(pkg.publishConfig?.tag, LABELS[kind]);
  assert.ok(README.includes(`await import('https://cdn.jsdelivr.net/npm/strudelino@${pkg.version}')`), 'the line');
  if (kind === 'trial') assert.match(README, /trial version/i);
});
