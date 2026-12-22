// SPDX-License-Identifier: AGPL-3.0-or-later
// The check for a newer version of the Library, on made-up lists of published versions: nothing is asked to npm.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromJsDelivr, lookForNewer, newer } from '../src/newer.ts';

test('a stable version is offered the newest stable version above it', () => {
  assert.equal(newer('1.0.0', ['0.9.0', '1.0.0', '1.0.1', '1.2.0', '1.10.0', '1.9.3']), '1.10.0');
  assert.equal(newer('1.0.0', ['1.0.0', '2.0.0', '10.0.0']), '10.0.0');
});

test('the newest version, or an older one, is offered nothing', () => {
  assert.equal(newer('1.2.0', ['1.0.0', '1.1.9', '1.2.0']), undefined);
  assert.equal(newer('1.2.0', ['1.0.0']), undefined);
  assert.equal(newer('1.2.0', []), undefined);
});

test('a beta is never offered to a stable version, nor a trial to anyone', () => {
  assert.equal(newer('1.0.0', ['1.0.0', '1.1.0-beta.1', '2.0.0-beta.3', '1.0.1-trial.1']), undefined);
  assert.equal(newer('1.0.0', ['1.1.0-beta.1', '1.0.1']), '1.0.1');
  assert.equal(newer('1.0.0-beta.1', ['1.0.0-beta.1', '1.0.0-trial.2', '1.0.1-trial.1']), undefined);
});

test('a beta is offered the newest beta or stable version above it', () => {
  assert.equal(newer('1.0.0-beta.1', ['1.0.0-beta.1', '1.0.0-beta.2', '1.0.0-beta.10']), '1.0.0-beta.10');
  assert.equal(newer('1.0.0-beta.2', ['1.0.0-beta.3', '1.0.0']), '1.0.0');
  assert.equal(newer('1.0.0-beta.2', ['0.9.0', '1.0.0-beta.1']), undefined);
  assert.equal(newer('1.0.0-beta.2', ['1.1.0-beta.1', '1.0.0']), '1.1.0-beta.1');
});

test('a trial is offered a beta or a stable version, never another trial', () => {
  assert.equal(newer('0.0.1-trial.1', ['0.0.0-stage', '0.0.1-trial.1', '0.0.1-trial.2']), undefined);
  assert.equal(newer('0.0.1-trial.1', ['0.0.1-trial.2', '1.0.0-beta.1']), '1.0.0-beta.1');
  assert.equal(newer('0.0.1-trial.1', ['1.0.0-beta.1', '1.0.0']), '1.0.0');
});

test('names that are not versions are left out', () => {
  assert.equal(newer('1.0.0', ['2.0', 'v2.0.0', '2.0.0.0', ' 2.0.0', '2.0.0-rc.1', '2.0.0+build', 'latest']), undefined);
  assert.equal(newer('not a version', ['2.0.0']), undefined);
});

const IMPORT = (version: string) => `await import('https://cdn.jsdelivr.net/npm/strudelino@${version}')`;

test('a newer version is said in one line, with the import line to copy', async () => {
  const log: string[] = [];
  await lookForNewer('1.0.0', async () => ['1.0.0', '1.1.0', '1.2.0-beta.1'], (message) => log.push(message));
  assert.equal(log.length, 1);
  assert.match(log[0]!, /^\[lino\] Strudelino 1\.1\.0 is out/);
  assert.ok(log[0]!.endsWith(IMPORT('1.1.0')), log[0]);
  assert.ok(!log[0]!.includes('"') && !log[0]!.includes('`'), 'Strudel takes the import line with single quotes only');
  assert.ok(!log[0]!.includes('\n'));
});

test('the newest version says nothing', async () => {
  const log: string[] = [];
  await lookForNewer('1.1.0', async () => ['1.0.0', '1.1.0'], (message) => log.push(message));
  assert.deepEqual(log, []);
});

test('a check that fails says nothing', async () => {
  const log: string[] = [];
  const say = (message: string) => log.push(message);
  await lookForNewer('1.0.0', async () => { throw new TypeError('Failed to fetch'); }, say);
  await lookForNewer('1.0.0', () => { throw new Error('at once'); }, say);
  await lookForNewer('1.0.0', async () => 'garbage' as unknown as string[], say);
  await lookForNewer('1.0.0', async () => [2, null, {}] as unknown as string[], say);
  assert.deepEqual(log, []);
});

test('the check does not wait for the answer before returning', () => {
  const log: string[] = [];
  let asked = 0;
  const pending = lookForNewer('1.0.0', () => (asked++, new Promise<string[]>(() => {})), (message) => log.push(message));
  assert.ok(pending instanceof Promise);
  assert.equal(asked, 1);
  assert.deepEqual(log, []);
});

const answer = (body: unknown, status = 200) => async (url: string) => {
  assert.equal(url, 'https://data.jsdelivr.com/v1/packages/npm/strudelino');
  return new Response(JSON.stringify(body), { status });
};

test('jsDelivr lists the versions, whatever its labels say', async () => {
  // as on 2026-12-22: npm made the trial its "latest"
  const body = {
    type: 'npm', name: 'strudelino', tags: { latest: '0.0.1-trial.1', trial: '0.0.1-trial.1' },
    versions: [{ version: '0.0.1-trial.1', links: {} }, { version: '0.0.0-stage', links: {} }],
  };
  assert.deepEqual(await fromJsDelivr(answer(body)), ['0.0.1-trial.1', '0.0.0-stage']);
});

test('an unexpected answer from jsDelivr is a failure', async () => {
  await assert.rejects(fromJsDelivr(answer({ versions: [] }, 404)));
  await assert.rejects(fromJsDelivr(answer({ status: 'gone' })));
  await assert.rejects(fromJsDelivr(async () => new Response('<html>', { status: 200 })));
});
