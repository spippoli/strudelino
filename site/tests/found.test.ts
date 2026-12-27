// SPDX-License-Identifier: AGPL-3.0-or-later
// What the page says of each firmware, and what its button does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IS_MVAVE_LOADER } from '../../firmware/fm1-base/web/fm1ota.js';
import { compare, type Found, offer, takesOfficial, versionOf, whatRuns } from '../src/found.ts';

const found = (text: string, port = 'FM-1', open = false) => whatRuns({ text, model: text.split('_')[0]!, open }, port, IS_MVAVE_LOADER);

test('versions in our identities', () => {
  assert.equal(versionOf('FM-1_5466010000'), '1.0.0');
  assert.equal(versionOf('FM-1_5466000912'), '0.9.12');
  for (const id of ['FM-1_546600', 'FM-1_546', 'FM-1_016', 'FM-1_54660100001']) assert.equal(versionOf(id), undefined, id);
  assert.equal(compare('0.9.12', '1.0.0'), -1);
  assert.equal(compare('1.10.0', '1.9.0'), 1);
  assert.equal(compare('1.0.0', '1.0.0'), 0);
});

test('each firmware is told from the others', () => {
  const kinds: [string, Found['kind']][] = [
    ['FM-1_5466010000', 'ours'], ['FM-1_546600', 'ours'], ['FM-1_546', 'ours'],
    ['FM-1_015', 'official'], ['FM-1_016', 'official'],
    ['FM-1_099', 'other'], ['FM-1_600', 'other'], ['FM-1_5460001', 'other'], ['FM-1_547', 'other'],
    ['ota-FM-1_900', 'stopped'], ['ota-FM-1_016', 'foreign'], ['ota-SMK-37_900', 'device'], ['SMK-37_016', 'device'],
  ];
  for (const [id, kind] of kinds) assert.equal(found(id).kind, kind, id);
  assert.equal(found('FM-1_016', 'FM-1', true).kind, 'open');
});

test('the button installs, updates, repeats, goes back or goes on', () => {
  const button = (id: string, ours?: string) => offer(found(id), ours).button;
  assert.equal(button('FM-1_016', '1.0.0'), 'Install Strudelino 1.0.0');
  assert.equal(button('FM-1_5466000900', '1.0.0'), 'Update to 1.0.0');
  assert.equal(button('FM-1_5466010000', '1.0.0'), 'Install it again');
  assert.equal(button('FM-1_5466010100', '1.0.0'), 'Go back to 1.0.0');
  assert.equal(button('ota-FM-1_900', '1.0.0'), 'Go on with Strudelino 1.0.0');
  assert.equal(button('FM-1_016'), 'Install Strudelino (development build)');
});

test('only another firmware asks about a backup, and only an FM-1 that can take the package has a button', () => {
  for (const [id, asks] of [['FM-1_016', true], ['FM-1_600', true], ['FM-1_5466000900', undefined], ['ota-FM-1_900', undefined]] as const)
    assert.equal(offer(found(id), '1.0.0').asks, asks, id);
  for (const kind of ['foreign', 'several', 'taken', 'none'] as const) assert.equal(offer({ kind }, '1.0.0').button, undefined, kind);
  assert.equal(offer(found('SMK-37_016'), '1.0.0').button, undefined);
  assert.equal(offer(found('FM-1_016', 'FM-1', true), '1.0.0').button, undefined);
});

test('the official firmware goes over any firmware, and in the loader of its own, but never in ours', () => {
  assert.ok(!takesOfficial(found('ota-FM-1_900')));
  for (const id of ['FM-1_016', 'FM-1_600', 'FM-1_5466010000', 'ota-FM-1_016']) assert.ok(takesOfficial(found(id)), id);
  assert.ok(takesOfficial(found('FM-1_016', 'FM-1', true)));
  assert.ok(!takesOfficial(found('SMK-37_016')));
  for (const kind of ['several', 'taken', 'none'] as const) assert.ok(!takesOfficial({ kind }), kind);
});
