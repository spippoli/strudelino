// SPDX-License-Identifier: GPL-3.0-or-later
// Checks that protocol.md, the reference in reference.mjs and examples.json say the same, and that the examples cover
// every message, record, control, sound and counter of the document.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BUTTONS, CONTROLS, COUNTERS, decode, ENCODERS, KINDS, SOUNDS, STOCK_CC } from './reference.mjs';

const doc = readFileSync(new URL('../protocol.md', import.meta.url), 'utf8');
const { examples } = JSON.parse(readFileSync(new URL('../examples.json', import.meta.url), 'utf8'));
const bytes = (hex) => hex.split(' ').map((b) => parseInt(b, 16));
const decoded = examples.map((ex) => ({ ...ex, b: bytes(ex.bytes), m: decode(bytes(ex.bytes), ex.direction) }));

/** The rows of the Markdown table under `heading`, as arrays of cells without backticks. */
function table(heading) {
  const at = doc.indexOf(`\n${heading}\n`);
  assert.ok(at >= 0, `no heading ${heading}`);
  const lines = doc.slice(at).split('\n');
  const start = lines.findIndex((l) => l.startsWith('|'));
  const rows = [];
  for (const l of lines.slice(start + 2)) {
    if (!l.startsWith('|')) break;
    rows.push(l.slice(1, -1).split('|').map((c) => c.trim().replaceAll('`', '')));
  }
  return rows;
}

test('the controls table lists the reference controls, with their ids and kinds', () => {
  const rows = table('### Controls').map(([id, name, kind]) => ({ id: +id, name, kind }));
  assert.deepEqual(rows, CONTROLS);
});

test('the units table lists the reference kinds', () => {
  assert.deepEqual(table('## 3. Units').map(([k]) => k), Object.keys(KINDS));
});

test('the sounds table lists the reference sounds', () => {
  assert.deepEqual(Object.fromEntries(table('### Sounds').map(([n, s]) => [s, +n])), SOUNDS);
});

test('the counters table lists the reference counters, in order', () => {
  assert.deepEqual(table('### Status').map(([c]) => c.replace(/^\d+ \*(.*)\*$/, '$1')), COUNTERS);
});

test('the encoders and buttons are listed in their order', () => {
  const [enc, btn] = table('### Encoders, buttons and keys');
  const listed = enc[2].split('.')[0].replace('KNOB 1 to 4', 'KNOB 1, KNOB 2, KNOB 3, KNOB 4');
  assert.equal(listed, ENCODERS.join(', '));
  assert.equal(btn[2], BUTTONS.join(', '));
});

test('the stock CCs are those of the document', () => {
  const ccs = table('### Control changes').map(([cc]) => cc).filter((cc) => !cc.includes(','));
  assert.deepEqual(ccs.map(Number), Object.keys(STOCK_CC).map(Number));
});

test('every message of a fixed size has that size in the examples', () => {
  const sizes = [...doc.matchAll(/^(?:to the \w+ +)?([0-9A-F]{2}) .*?(\d+) bytes$/gm)].map(([, t, n]) => [parseInt(t, 16), +n]);
  assert.equal(sizes.length, 5, 'hello, welcome, question, answer, goodbye');
  for (const [type, size] of sizes) {
    const ours = decoded.filter((e) => !e.m.damaged && e.b[0] === 0xf0 && e.b[3] === type);
    assert.ok(ours.length, `an example of ${type.toString(16)}`);
    for (const e of ours) assert.equal(e.b.length, size, e.name);
  }
});

test('every record has the payload size of the document', () => {
  const sizes = Object.fromEntries(
    [...doc.matchAll(/^(0[1-5]) length·2 .*payload (\d+)( \+ 3 per control)?$/gm)].map(([, k, n, per]) => [+k, [+n, Boolean(per)]]),
  );
  assert.deepEqual(Object.keys(sizes).map(Number), [1, 2, 3, 4, 5]);
  for (const e of decoded.filter((e) => e.m.type === 'bundle')) {
    let i = 7;
    for (const r of e.m.records) {
      const [kind, length] = [e.b[i], (e.b[i + 1] << 7) | e.b[i + 2]];
      i += 3 + length;
      if (r.record === 'unknown') continue;
      const [fixed, per] = sizes[kind];
      const n = Object.keys(r.controls ?? {}).length + (r.follow?.length ?? 0) + (r.skipped?.length ?? 0);
      assert.equal(length, fixed + (per ? 3 * n : 0), `${e.name}: ${r.record}`);
    }
  }
});

test('the examples cover every message, record, control, sound and counter', () => {
  const seen = (pick) => new Set(decoded.flatMap((e) => pick(e.m) ?? []));
  const types = seen((m) => m.type);
  for (const t of ['hello', 'goodbye', 'answer', 'bundle', 'slider', 'page', 'keys', 'welcome', 'question', 'status',
    'encoder', 'button', 'key', 'stock', 'unknown']) assert.ok(types.has(t), t);
  const records = seen((m) => m.records?.map((r) => r.record));
  for (const r of ['note', 'duck', 'settings', 'knob', 'release', 'unknown']) assert.ok(records.has(r), r);
  const notes = decoded.flatMap((e) => [...(e.m.records ?? []), e.m]);
  const controls = new Set(notes.flatMap((r) => Object.keys(r.controls ?? {})));
  for (const c of CONTROLS) assert.ok(controls.has(c.name), c.name);
  const sounds = new Set(notes.map((r) => r.sound));
  for (const s of Object.keys(SOUNDS)) assert.ok(sounds.has(s), s);
  for (const n of ENCODERS) assert.ok(seen((m) => m.encoder).has(n), n);
  for (const n of BUTTONS) assert.ok(seen((m) => m.button).has(n), n);
  const counted = decoded.filter((e) => e.m.type === 'status').flatMap((e) => Object.entries(e.m.counters));
  for (const n of COUNTERS) assert.ok(counted.some(([k, v]) => k === n && v > 0), n);
  const damaged = seen((m) => m.damaged);
  for (const d of ['check', 'too long', 'interrupted', 'short', 'overrun', 'controls', 'text']) assert.ok(damaged.has(d), d);
});
