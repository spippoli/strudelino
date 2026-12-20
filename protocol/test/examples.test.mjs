// SPDX-License-Identifier: GPL-3.0-or-later
// Checks examples.json against the layouts of protocol.md, through a reference decoder and encoder written from it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decode, due, encode, kindOf, lost, MAX_FRAME } from './reference.mjs';

const { examples, timing, sequences } = JSON.parse(readFileSync(new URL('../examples.json', import.meta.url), 'utf8'));
const bytes = (hex) => hex.split(' ').map((b) => parseInt(b, 16));

/** Control values become their 14-bit numbers, other fractions are rounded: what both sides must agree on exactly. */
function exact(m) {
  if (Array.isArray(m)) return m.map(exact);
  if (typeof m === 'number') return Math.round(m * 1e9) / 1e9;
  if (!m || typeof m !== 'object') return m;
  const out = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, exact(v)]));
  if (m.controls) out.controls = Object.fromEntries(Object.entries(m.controls).map(([k, v]) => [k, kindOf(k).to(v)]));
  if (m.record === 'knob') out.value = kindOf(m.control).to(m.value);
  if (m.record === 'note') Object.assign(out, { pitch: kindOf('vib').to(m.pitch), duration: kindOf('attack').to(m.duration) });
  if (m.record === 'duck') Object.assign(out, { attack: kindOf('attack').to(m.attack), depth: kindOf('sustain').to(m.depth) });
  return out;
}

for (const ex of examples) {
  test(`${ex.direction}: ${ex.name}`, () => {
    const b = bytes(ex.bytes);
    assert.deepEqual(exact(decode(b, ex.direction)), exact(ex.meaning), 'bytes to meaning');
    // a damaged frame, a skipped control or a stock message has no single form to write back
    const oneForm = !ex.meaning.damaged && ex.meaning.type !== 'stock' && !JSON.stringify(ex.meaning).includes('"skipped"');
    if (oneForm) {
      assert.deepEqual(encode(ex.meaning), b, 'meaning to bytes');
      assert.ok(b.length <= MAX_FRAME, 'fits in a frame');
    }
  });
}

for (const t of timing) test(`timing: ${t.name}`, () => assert.deepEqual(due(t.now, t.time), t.result));
for (const s of sequences) test(`sequence: ${s.name}`, () => assert.equal(lost(s.seq), s.lost));
