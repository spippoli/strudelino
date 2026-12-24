// SPDX-License-Identifier: AGPL-3.0-or-later
// clocks.ts must put an error on the side it came from: here a log is made up with known errors.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bundle, note } from '../src/protocol.ts';
import { FIXED_LATENCY_MS } from '../src/device.ts';
import { type Log, separate } from './clocks.ts';
import { write } from './fake-device.ts';

/** A minute of a note every 125 ms, with `strudel(s)` ms of error in Strudel's conversion and `ours(s)` in the Library's. */
function made({ strudel = (_s: number) => 0, ours = (_s: number) => 0, audio = (_s: number) => 0 }) {
  const DELAY = 40; // of the browser's output, in ms
  const DEVICE = 5000; // Device time at the page's 0, in ms
  const log: Log = { audio: [], converted: [], received: [], sent: [], said: [] };
  const from = 1000;
  const heard = (ms: number) => from + ms + audio(ms / 1000) + DELAY; // when the audio time `ms` is heard
  for (let ms = 0; ms < 62_000; ms += 25) {
    log.audio.push([from + ms, heard(ms), ms || 1, ms - audio(ms / 1000), DELAY]);
  }
  for (let s = 0; s <= 62; s++) {
    log.received.push([from + s * 1000 + 1, [...write.question({
      session: 5, question: s & 127, time: (DEVICE + from + s * 1000) * 4, roundtrip: s ? 8 : null, encoders: [0, 0, 0, 0, 0, 0, 0],
    })]]);
  }
  for (let ms = 1000; ms < 60_000; ms += 125) {
    const s = ms / 1000;
    const at = heard(ms + 200) + strudel(s);
    log.converted.push([from + ms, ms + 200, at]);
    const time = Math.round((DEVICE + at + FIXED_LATENCY_MS + ours(s)) * 4);
    log.sent.push([from + ms, [...bundle(5, 0, [note({ part: 1, time, sound: 'sawtooth', pitch: 60, duration: 0.1 })])]]);
  }
  return separate(log, from);
}
const worst = (values: number[]) => Math.max(...values.map(Math.abs));

test("an error of Strudel's conversion is not taken for the Library's", () => {
  const notes = made({ strudel: (s) => -20 * Math.exp(-s / 10) });
  const early = notes.filter((n) => n.at < 10);
  for (const n of early) assert.ok(Math.abs(n.strudel + 20 * Math.exp(-n.at / 10)) < 0.5, `${n.at} s: ${n.strudel}`);
  assert.ok(worst(notes.map((n) => n.ours)) < 0.3);
});

test("an error of the Library's clock is not taken for Strudel's", () => {
  const notes = made({ ours: (s) => (s < 5 ? 12 : 0) });
  for (const n of notes) assert.ok(Math.abs(n.ours - (n.at < 5 ? 12 : 0)) < 0.3, `${n.at} s: ${n.ours}`);
  assert.ok(worst(notes.map((n) => n.strudel)) < 0.3);
});

test("a step of the browser's audio clock is neither's", () => {
  const notes = made({ audio: (s) => (s < 30 ? 10 : 0) });
  assert.ok(notes.filter((n) => n.at < 29).every((n) => Math.abs(n.audio - 10) < 0.5));
  for (const part of ['strudel', 'ours'] as const) {
    assert.ok(worst(notes.filter((n) => Math.abs(n.at - 30) > 1).map((n) => n[part])) < 0.5, part);
  }
});
