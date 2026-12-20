// SPDX-License-Identifier: GPL-3.0-or-later
// Checks examples.json against the layouts of protocol.md, through a reference decoder and encoder written from it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decode, encode, KINDS, kindOf, lostBundles, MAX_FRAME, unhex, whenDue } from './reference.mjs';

const { examples, timing, sequences } = JSON.parse(readFileSync(new URL('../examples.json', import.meta.url), 'utf8'));

/** Control values become their 14-bit numbers, other fractions are rounded: what both sides must agree on exactly. */
function comparable(m) {
  if (Array.isArray(m)) return m.map(comparable);
  if (typeof m === 'number') return Math.round(m * 1e9) / 1e9;
  if (!m || typeof m !== 'object') return m;
  const out = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, comparable(v)]));
  if (m.controls) out.controls = Object.fromEntries(Object.entries(m.controls).map(([k, v]) => [k, kindOf(k).to(v)]));
  if (m.record === 'knob' && m.control) out.value = kindOf(m.control).to(m.value);
  if (m.record === 'note') Object.assign(out, { pitch: KINDS.small.to(m.pitch), duration: KINDS.time.to(m.duration) });
  if (m.record === 'duck') Object.assign(out, { attack: KINDS.time.to(m.attack), depth: KINDS.level.to(m.depth) });
  return out;
}

for (const ex of examples) {
  test(`${ex.direction}: ${ex.name}`, () => {
    const b = unhex(ex.bytes);
    assert.deepEqual(comparable(decode(b, ex.direction)), comparable(ex.meaning), 'bytes to meaning');
    // a damaged frame, a skipped control or a stock message has no single form to write back
    const oneForm = !ex.meaning.damaged && ex.meaning.type !== 'stock' && !JSON.stringify(ex.meaning).includes('"skipped"');
    if (oneForm) {
      assert.deepEqual(encode(ex.meaning), b, 'meaning to bytes');
      assert.ok(b.length <= MAX_FRAME, 'fits in a frame');
    }
  });
}

for (const t of timing) test(`timing: ${t.name}`, () => assert.deepEqual(whenDue(t.now, t.time), t.result));
for (const s of sequences) test(`sequence: ${s.name}`, () => assert.equal(lostBundles(s.seq), s.lost));
