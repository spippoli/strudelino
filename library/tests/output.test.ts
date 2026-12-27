// SPDX-License-Identifier: AGPL-3.0-or-later
// The time at which the browser's sound is heard, on clocks that behave as Chrome's did in spippoli/strudelino#80.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Output } from '../src/output.ts';

const PACE = 700; // the page's time minus currentTime, right after it moves
const BUFFER = 10; // ms that currentTime moves at a time

const still = (_: number): number => 0;

/** Runs from `from` to `to`, in ms, and returns how far off each answer is. `answer`: how wrong Chrome's delay is then. */
function run(output: Output, from: number, to: number, { delay = 53, answer = still, step = still, every = 50 } = {}) {
  const off: { t: number; off: number | undefined }[] = [];
  for (let t = from; t < to; t += every) {
    const now = PACE + t + (t * 0.6180339) % BUFFER;
    const current = Math.floor((now - PACE - step(t)) / BUFFER) * BUFFER;
    output.look({ now, current, heardAt: now, heard: now - PACE - step(t) - delay - answer(t) });
    const at = output.at(5, now);
    off.push({ t, off: at === undefined ? undefined : at - (5000 + PACE + step(t) + delay) });
  }
  return off;
}
const memory = (kept?: number) => ({ kept, read() { return this.kept; }, write(delay: number) { this.kept = delay; } });
const worst = (off: { off: number | undefined }[]) => Math.max(...off.map((o) => Math.abs(o.off ?? Infinity)));
/** as measured: 10 ms too much, then 14 too little, right after 30 s */
const wrong = (t: number) => (t < 3000 ? 10 : t < 10_000 ? -14 : t < 30_000 ? -6 : 0);

test('without a memory it gives nothing, and remembers the delay once settled', () => {
  const kept = memory();
  const off = run(new Output(kept), 0, 70_000, { answer: wrong });
  assert.ok(off.every((o) => o.off === undefined), "Strudel's conversion stays");
  assert.ok(Math.abs(kept.kept! - 53) < 1.5, `${kept.kept}`);
});

test("nothing is remembered from a page that did not play long enough", () => {
  const kept = memory();
  run(new Output(kept), 0, 40_000, { answer: wrong });
  assert.equal(kept.kept, undefined);
});

test("with a memory it is right from the first second, whatever Chrome answers", () => {
  assert.ok(worst(run(new Output(memory(53)), 0, 60_000, { answer: wrong }).filter((o) => o.t >= 1000)) < 1.5);
});

test('a memory of another sound card, far from the answers, is not used and is replaced', () => {
  const kept = memory(220);
  const off = run(new Output(kept), 0, 60_000);
  assert.ok(off.filter((o) => o.t < 40_000).every((o) => o.off === undefined));
  assert.ok(Math.abs(kept.kept! - 53) < 1.5);
});

test('a memory a little off comes right slowly, with no jump', () => {
  const off = run(new Output(memory(46)), 0, 90_000).filter((o) => o.t >= 1000);
  assert.ok(Math.abs(off[0]!.off! + 7) < 1.5);
  for (const [i, o] of off.entries()) if (i) assert.ok(Math.abs(o.off! - off[i - 1]!.off!) < 0.2, `${o.t}`);
  assert.ok(Math.abs(off.at(-1)!.off!) < 1.5);
});

test("when the browser's sound steps, the notes go with it within two seconds", () => {
  const step = (t: number) => (t < 20_000 ? 0 : 12);
  const off = run(new Output(memory(53)), 0, 40_000, { step });
  assert.ok(worst(off.filter((o) => o.t >= 22_000)) < 1.5);
});

test('a hidden page, that looks once a second, stays close', () => {
  const output = new Output(memory(53));
  run(output, 0, 20_000);
  assert.ok(worst(run(output, 20_000, 60_000, { every: 1013 })) < 4);
});

/** As measured after a sleep: for five seconds the page's clock gains 70 ms in each on the audio clock, and Chrome's answers swing for half a minute. */
const SLEPT = 3000;
const woken = (from: number) => ({
  step: (t: number) => (t < from ? 0 : SLEPT + 70 * Math.min(5, Math.max(0, (t - from) / 1000 - 2))),
  answer: (t: number) => (t < from + 3000 || t > from + 30_000 ? 0 : 400 * Math.abs(Math.sin((t - from) / 1500)) * (1 - (t - from) / 30_000)),
});

for (const [what, kept, from] of [['a memory', 53, 20_000], ['a memory of another sound card', 220, 26_000], ['no memory yet', undefined, 26_000], ['no memory at first', undefined, 60_000]] as const) {
  test(`a computer that slept, with ${what}: the notes keep to the audio clock while Chrome's answers swing`, () => {
    const output = new Output(memory(kept));
    run(output, 0, from);
    const off = run(output, from, from + 90_000, woken(from)).filter((o) => o.t > from + 1000);
    assert.ok(worst(off.filter((o) => o.t > from + 9000)) < 6, `${worst(off.filter((o) => o.t > from + 9000))}`);
    assert.ok(worst(off) < 90, 'also while the page\'s clock runs');
    assert.ok(worst(off.filter((o) => o.t > from + 60_000)) < 1.5);
  });
}

test('what is learned after a sleep is not one of the swings', () => {
  const kept = memory(53);
  const output = new Output(kept);
  run(output, 0, 50_000);
  run(output, 50_000, 140_000, woken(50_000));
  assert.ok(Math.abs(kept.kept! - 53) < 1.5, `${kept.kept}`);
});

test('another sound card while it plays: the notes stay until its answers have settled, then Strudel says when', () => {
  const output = new Output(memory(53));
  run(output, 0, 20_000);
  const off = run(output, 20_000, 40_000, { answer: () => 160 });
  assert.ok(off.filter((o) => o.t < 28_000).every((o) => Math.abs(o.off!) < 1.5));
  assert.ok(off.filter((o) => o.t > 32_000).every((o) => o.off === undefined));
});

test('a page that slept starts again, and does not break', () => {
  const output = new Output(memory(53));
  run(output, 0, 20_000);
  assert.ok(worst(run(output, 80_000, 90_000).filter((o) => o.t > 81_000)) < 1.5);
});
