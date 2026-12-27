// SPDX-License-Identifier: AGPL-3.0-or-later
// The measures of the self-test on clocks and counts that are known: the Library's own clock, fed by a Device that runs fast, loses messages or steps.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Clock } from '../../library/src/clock.ts';
import { bundle, BUNDLE_EDGES, COUNTERS, MAX_FRAME, note, type Status } from '../../library/src/protocol.ts';
import { ERROR_MS, Minute } from '../src/minute.ts';
import { notes } from '../src/song.ts';
import { computer } from '../src/words.ts';

const status = (counters: Record<string, number> = {}): Status => ({ type: 'status', session: 5, cores: 2, counters: { ...Object.fromEntries(COUNTERS.map((name) => [name, 0])), ...counters } });
const WRAP = 2 ** 28;

interface How {
  /** the Device's clock, parts in a million fast */
  ppm?: number;
  /** ms from the Device to the page and back, for each question */
  way?: (k: number) => [number, number];
  /** ms that are added to the Device's time from a question on */
  step?: (k: number) => number;
  /** questions that never arrive, answers that never do */
  lost?: number[];
  unanswered?: number[];
  start?: number;
  before?: Record<string, number>;
  after?: Record<string, number>;
  held?: number;
}
/** A minute with 20 seconds before it, as fast as it goes. */
function minute({ ppm = 0, way = (k) => [0.6 + (k % 3) * 0.4, 0.8 + (k % 5) * 0.5], step = () => 0, lost = [], unanswered = [], start = 1e6, before, after, held = 0 }: How) {
  const clock = new Clock();
  const deviceMs = (at: number, k: number) => start + at * (1 + ppm / 1e6) + step(k);
  const ticks = (x: number) => Math.floor(x * 4);
  let measure: Minute | undefined, roundtrip: number | null = null, now = 0;
  const device = { bundles: 100, ticks: (at: number) => clock.ticks(at) };
  for (let k = 0; k < 81; k++) {
    const left = k * 1000 / (1 + ppm / 1e6), [there, back] = way(k), arrived = left + there;
    now = arrived;
    if (k === 20) {
      measure = new Minute(device, status(before), now);
      measure.holds(held);
    }
    const question = { type: 'question' as const, session: 5, question: k % 128, time: ticks(deviceMs(left, k)) % WRAP, roundtrip, encoders: [] };
    const arrives = !lost.includes(k);
    if (arrives) {
      measure?.heard(question, arrived);
      clock.question(question, arrived);
    }
    roundtrip = arrives && !unanswered.includes(k) ? ticks(deviceMs(arrived + back, k)) - ticks(deviceMs(left, k)) : null;
  }
  device.bundles = 800;
  measure!.heard(status(after), now);
  return measure!.result(now);
}

describe('the clock', () => {
  test('good: nothing is proven wrong, and the drift is the one there is', () => {
    for (const ppm of [0, 44, -120, 300]) {
      const r = minute({ ppm });
      assert.equal(r.clock, 'good', `${ppm}: ${r.clockWhy}`);
      assert.ok(Math.abs(r.drift! - ppm) < 15, `${r.drift} for ${ppm}`);
      assert.ok(r.error!.worst < 0.6, `${ppm}: ${r.error!.worst}`);
    }
  });

  test('a slow way there and back is not a bad clock, nor one that is slower on one side', () => {
    const r = minute({ way: (k) => [k % 4 ? 12 : 0.5, k % 7 ? 0.7 : 20] });
    assert.equal(r.clock, 'good', String(r.clockWhy));
    assert.ok(r.roundtrip!.most > 20 && r.roundtrip!.least < 2);
  });

  test('a clock that no crystal explains is bad, with how much', () => {
    for (const ppm of [800, -2000]) {
      const r = minute({ ppm });
      assert.equal(r.clock, 'bad');
      assert.match(r.clockWhy.join(), new RegExp(`run apart by ${ppm < 0 ? '-(19|20)' : '(7|8)'}\\d\\d? ?`));
    }
  });

  test('a clock that steps again and again is bad, though its drift is none', () => {
    const r = minute({ step: (k) => (k % 4 < 2 ? 0 : 6) });
    assert.equal(r.clock, 'bad', JSON.stringify(r));
    assert.ok(r.error!.most > ERROR_MS);
  });

  test('one reading that is off does not make it bad, and is the worst in the report', () => {
    const r = minute({ step: (k) => (k === 50 ? 7 : 0) });
    assert.equal(r.clock, 'good', String(r.clockWhy));
    assert.ok(r.error!.worst > 4, String(r.error!.worst));
  });

  test('where every way takes long, it is not measured', () => {
    const r = minute({ way: () => [6, 6] });
    assert.equal(r.clock, 'not measured');
    assert.match(r.clockWhy.join(), /more than 4 ms/);
  });

  test("the Device's time goes round without a trace", () => {
    const r = minute({ start: (WRAP / 4) - 45_000, ppm: 44 });
    assert.equal(r.clock, 'good', String(r.clockWhy));
    assert.ok(Math.abs(r.drift! - 44) < 15);
  });
});

describe('what gets lost', () => {
  test('nothing: good, whatever the counts were before', () => {
    const r = minute({ before: { lost: 7, late: 2 }, after: { lost: 7, late: 2 } });
    assert.deepEqual([r.frames, r.framesWhy, r.bundles], ['good', [], 700]);
    assert.ok(Object.values(r.counters).every((n) => n === 0));
  });

  test('each count that grows makes it bad, also where it goes round, and those that say nothing of the way do not', () => {
    for (const name of ['damaged', 'lost', 'late', 'too late', 'full', 'late blocks', 'queued']) {
      const r = minute({ before: { [name]: 16382 }, after: { [name]: 1 } });
      assert.deepEqual([r.frames, r.counters[name]], ['bad', 3], name);
      assert.match(r.framesWhy.join(), /^3 /);
    }
    assert.equal(minute({ after: { 'dropped voices': 4, refused: 2, skipped: 1 } }).frames, 'good');
  });

  test('questions and answers that never arrive are counted', () => {
    const r = minute({ lost: [30, 31, 60], unanswered: [40] });
    assert.deepEqual([r.frames, r.questionsLost, r.answersLost], ['bad', 3, 1]);
  });

  test('notes that are late because this computer was busy are not blamed on the FM-1, but a lost one is', () => {
    const late = minute({ after: { late: 4 }, held: 320 });
    assert.deepEqual([late.frames, late.framesWhy.join()], ['not measured', 'this computer was busy for 320 ms, and the notes left late']);
    assert.equal(minute({ after: { late: 4 }, held: 40 }).frames, 'bad');
    assert.equal(minute({ after: { late: 4, lost: 1 }, held: 320 }).frames, 'bad');
  });
});

test('the song: silent, no gaps where one pass meets the next, and in frames as full as those of a song', () => {
  const all = notes(0, 60_000);
  assert.ok(all.every(({ gain }) => gain === 0));
  const passes: typeof all = [];
  for (let at = 0; at < 60_000; at += 100) passes.push(...notes(at, at + 100));
  assert.deepEqual(passes, all);
  const bytes = all.reduce((sum, n) => sum + note({ ...n, time: 0 }).length, 0);
  // the densest line of the Reference page has 42 notes and 1700 bytes a second (firmware/tests/whole.json)
  assert.ok(all.length / 60 > 42 && bytes / 60 > 1700, `${all.length / 60} notes, ${bytes / 60} bytes a second`);
  assert.ok(Math.max(...all.map((n) => bundle(5, 0, [note({ ...n, time: 0 })]).length)) <= MAX_FRAME - BUNDLE_EDGES);
});

test('the system and the browser, as they tell themselves', async () => {
  const brands = [{ brand: 'Not)A;Brand', version: '8' }, { brand: 'Chromium', version: '159' }, { brand: 'Microsoft Edge', version: '159' }];
  const told = (platform: string, platformVersion: string) => computer({ userAgent: '', userAgentData: { platform, brands, getHighEntropyValues: async () => ({ platformVersion }) } });
  assert.deepEqual(await told('Windows', '15.0.0'), { system: 'Windows 11 (15.0.0)', browser: 'Microsoft Edge 159' });
  assert.equal((await told('Windows', '10.0.0')).system, 'Windows 10 (10.0.0)');
  assert.equal((await told('macOS', '15.2.0')).system, 'macOS 15.2.0');
  assert.equal((await told('Linux', '')).system, 'Linux');
  assert.deepEqual(await computer({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0' }), { system: 'X11; Linux x86_64; rv:140.0', browser: 'Gecko/20100101 Firefox/140.0' });
});
