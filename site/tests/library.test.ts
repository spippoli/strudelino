// SPDX-License-Identifier: AGPL-3.0-or-later
// Which version of the Library the pages show.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
// @ts-ignore: a script without types
import { pick } from '../library.mjs';

test('the highest stable version, over any beta', () => {
  assert.equal(pick(['1.0.0', '1.2.0-beta.1', '1.10.0', '1.9.0', '2.0.0-beta.3']), '1.10.0');
});

test('before the first stable one, the highest beta', () => {
  assert.equal(pick(['0.0.1-trial.1', '1.0.0-beta.2', '1.0.0-beta.10', '2.0.0-trial.1']), '1.0.0-beta.10');
});

test("trials and npm's placeholder are not published versions", () => {
  assert.equal(pick(['0.0.0-stage', '0.0.1-trial.1']), undefined);
  assert.equal(pick([]), undefined);
});

const run = (answer: string) => spawnSync('node', [fileURLToPath(new URL('../library.mjs', import.meta.url))], { input: answer, encoding: 'utf8' });

test("npm's answer gives the version, or an empty line", () => {
  const answer = (...versions: string[]) => JSON.stringify({ name: 'strudelino', 'dist-tags': { latest: '0.0.1-trial.1' }, versions: Object.fromEntries(versions.map((v) => [v, {}])) });
  assert.deepEqual([run(answer('0.0.1-trial.1', '1.0.0')).stdout, run(answer('0.0.0-stage', '0.0.1-trial.1')).stdout], ['1.0.0\n', '\n']);
});

test('an answer that does not say is an error, not "none"', () => {
  for (const answer of ['', '<html>', '{}', '{"error":"Not found"}', '{"name":"strudelino"}']) {
    const { status, stdout } = run(answer);
    assert.notEqual(status, 0, answer);
    assert.equal(stdout, '');
  }
});
