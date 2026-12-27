// SPDX-License-Identifier: AGPL-3.0-or-later
// The Library's estimate of Device time (protocol/protocol.md, section 6), against a simulated Device whose clock runs
// at its own rate and whose questions take their own time on the way. On the user's FM-1 the two clocks drifted 44 ppm
// apart, and a message took 1 to 2 ms each way, up to 30 ms with the Device busy (spippoli/strudelino#21).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Clock } from '../src/clock.ts';

const WRAP = 2 ** 28;

/**
 * A Device and a page. Device time in ms is `start + (page ms) * (1 + ppm / 1e6)` plus any `jump`. Each way takes
 * `delays` ms, except one message in five, which takes up to 30 ms more.
 */
function link({ ppm = 0, start = 1000, seed = 1, delays = [0.5, 2] as [number, number], spikes = true } = {}) {
  let random = seed;
  const next = () => ((random = (random * 16807) % 2147483647) / 2147483647);
  const between = ([a, b]: [number, number]) => a + (b - a) * next() + (spikes && next() < 0.2 ? 30 * next() : 0);
  const clock = new Clock();
  let jump = 0;
  let question = 0;
  let roundtrip: number | null = null;
  const device = (page: number) => start + jump + page * (1 + ppm / 1e6);
  return {
    clock,
    /** the Device's time in ms at a moment of the page's clock */
    device,
    jump(ms: number) { jump += ms; },
    /** the Device asks at page time `page`; the answer comes back; returns the moment the question arrived */
    ask(page: number) {
      const sent = device(page);
      const there = between(delays);
      const held = 2 * next();
      const back = between(delays);
      const arrived = page + there;
      question = (question + 1) & 127;
      clock.question({ question, time: Math.round(sent * 4) % WRAP, roundtrip }, arrived);
      // what the Device measures: from sending to the answer's arrival, minus what the page held, in ticks
      roundtrip = Math.round((device(arrived + held + back) - sent - held) * 4);
      return arrived;
    },
    /** the error of the estimate, in ms, at a moment of the page's clock */
    error(page: number) {
      const ticks = clock.ticks(page);
      assert.ok(ticks !== undefined, 'an estimate');
      const diff = (((ticks - device(page) * 4) % WRAP) + WRAP + WRAP / 2) % WRAP - WRAP / 2;
      return diff / 4;
    },
  };
}

test('no estimate before the first round trip, then one at once', () => {
  const l = link({ delays: [2, 2], spikes: false });
  l.ask(0);
  assert.equal(l.clock.ticks(10), undefined, 'a question alone has no round trip');
  l.ask(10);
  assert.ok(Math.abs(l.error(20)) < 0.3, `${l.error(20)} ms`);
});

test('clocks that drift apart stay within 1 ms over ten simulated minutes, once settled', () => {
  // settled: the drift is known after 20 s, and a first sample that took long is corrected at 1 ms a second
  for (const ppm of [100, -100, 44]) {
    const l = link({ ppm, seed: 1000 + ppm });
    let worst = 0;
    let when = 0;
    for (let s = 0; s <= 600; s++) {
      l.ask(s * 1000);
      if (s < 2) continue;
      for (const at of [0, 250, 500, 750]) {
        const e = Math.abs(l.error(s * 1000 + at));
        if (s >= 30 && e > worst) (worst = e), (when = s);
      }
    }
    assert.ok(worst <= 1, `${ppm} ppm: ${worst.toFixed(3)} ms at worst, second ${when}`);
  }
});

test('in the first 40 seconds after a welcome, from the first round trip on, the estimate stays within 1.5 ms', () => {
  // As on an FM-1 with nothing else to do: 0.5 to 2 ms each way (spippoli/strudelino#21). Errors of 10 ms and more in
  // this time came from Strudel's conversion, not from here (spippoli/strudelino#81).
  for (let seed = 1; seed <= 200; seed++) {
    const l = link({ ppm: 45, seed: seed * 7919, spikes: false });
    const answered = l.ask(0) + 4;
    let asked = answered; // the question after a welcome's answer comes at once, then one a second
    for (let s = 0; s < 40; s++, asked += 1000) {
      const from = l.ask(asked);
      for (let at = from; at < from + 1000; at += 125) {
        assert.ok(Math.abs(l.error(at)) <= 1.5, `seed ${seed}, ${((at - answered) / 1000).toFixed(3)} s: ${l.error(at).toFixed(2)} ms`);
      }
    }
  }
});

test('corrections are gradual: the estimate moves at most 1 ms a second besides the drift', () => {
  for (const ppm of [100, -44]) {
    const l = link({ ppm, seed: 3 });
    for (let s = 0; s < 10; s++) l.ask(s * 1000);
    let before = l.clock.ticks(10_000)! / 4 - l.device(10_000);
    for (let s = 10; s < 600; s++) {
      l.ask(s * 1000);
      for (const at of [250, 500, 750, 1000]) {
        const now = l.clock.ticks(s * 1000 + at)! / 4 - l.device(s * 1000 + at);
        // (besides the drift, which the estimate follows once it knows it: 100 ppm of 250 ms before)
        assert.ok(Math.abs(now - before) <= 0.25 + 0.025 + 1e-6, `${ppm} ppm, second ${s}: ${(now - before).toFixed(3)} ms in 250 ms`);
        before = now;
      }
    }
  }
});

test('a first sample that took long is put right by the next better one at once', () => {
  // Device time is the page's plus 1000 ms; every question takes 1 ms to arrive
  const clock = new Clock();
  clock.question({ question: 1, time: 4000, roundtrip: null }, 1);
  // the answer to question 1 took 40 ms to reach the Device: the first sample is 19.5 ms off
  clock.question({ question: 2, time: 8000, roundtrip: 4 * 41 }, 1001);
  const first = clock.ticks(1100)! / 4 - 1100 - 1000;
  clock.question({ question: 3, time: 12000, roundtrip: 8 }, 2001);
  const second = clock.ticks(2100)! / 4 - 2100 - 1000;
  assert.ok(Math.abs(first) > 15, `the first was off: ${first} ms`);
  // (its bounds: 1 ms, and 0.2 ms more as it is a second old)
  assert.ok(Math.abs(second) <= 1 + 0.2 + 1, `within a millisecond of the second's bounds: ${second} ms`);
});

test("a page's clock that a time service puts right is followed, and is no drift", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    for (const [from, rate] of [[5_000, 0.07], [90_000, 0.08], [40_000, -0.05]] as const) {
      const l = link({ ppm: 44, seed });
      const lasts = 5_000; // ms, in which the Device falls behind the page by `rate`
      let lost = 0;
      for (let t = 0; t < from + 90_000; t += 1000) {
        const now = rate * Math.min(lasts, Math.max(0, t - from));
        l.jump(lost - now);
        lost = now;
        l.ask(t);
        if (t > from + lasts + 3000) for (const at of [100, 500, 900]) assert.ok(Math.abs(l.error(t + at)) < 2.5, `${seed}, ${rate}, ${t - from}: ${l.error(t + at)}`);
      }
    }
  }
});

test('one sample far from the others does not move the estimate', () => {
  // a stall in the middle of the stamping, or a simulator that runs in steps: its bounds do not hold
  for (const seed of [1, 2, 3, 4, 5]) for (const at of [4, 12, 50]) for (const wrong of [20, -20]) {
    const l = link({ ppm: 44, seed });
    for (let s = 0; s < 70; s++) {
      l.jump(s === at ? wrong : s === at + 1 ? -wrong : 0);
      l.ask(s * 1000);
      if (s > at) assert.ok(Math.abs(l.error(s * 1000 + 500)) < 2.5, `${seed}, ${at}, ${wrong}, second ${s}: ${l.error(s * 1000 + 500)} ms`);
    }
  }
});

test('one true step is followed from the second sample after it', () => {
  for (const seed of [1, 2, 3, 4, 5]) for (const step of [60, -60]) {
    const l = link({ ppm: 44, seed });
    for (let s = 0; s < 80; s++) {
      if (s === 40) l.jump(step);
      l.ask(s * 1000);
      if (s >= 43) assert.ok(Math.abs(l.error(s * 1000 + 500)) < 2.5 + (s < 60 ? 13 : 0), `${seed}, ${step}, second ${s}: ${l.error(s * 1000 + 500)} ms`);
    }
  }
});

test('the 28-bit wrap-around of Device time does not move the estimate', () => {
  const start = (WRAP - 5 * 4000) / 4;            // wraps 5 s in, in ms
  const l = link({ start, spikes: false });
  let last = -Infinity;
  for (let s = 0; s < 10; s++) {
    l.ask(s * 1000);
    if (s < 1) continue;
    assert.ok(Math.abs(l.error(s * 1000 + 500)) < 1, `second ${s}`);
    const ticks = l.clock.ticks(s * 1000 + 500)!;
    assert.ok(ticks > last, 'Device time only grows');
    last = ticks;
  }
});

test('a Device that restarted is followed at once', () => {
  const l = link({ start: 500_000, delays: [2, 2], spikes: false });
  for (let s = 0; s < 5; s++) l.ask(s * 1000);
  l.jump(-499_000);                               // its time starts again from about 1 s
  l.ask(5000);
  l.ask(6000);
  assert.ok(Math.abs(l.error(6500)) < 0.3, `${l.error(6500)} ms`);
});

test('after reset, the next round trip gives the estimate at once', () => {
  const l = link({ delays: [2, 2], spikes: false });
  for (let s = 0; s < 5; s++) l.ask(s * 1000);
  l.clock.reset();
  assert.equal(l.clock.ticks(5000), undefined);
  l.jump(50);
  l.ask(5000);
  l.ask(5010);
  assert.ok(Math.abs(l.error(5100)) < 0.3, 'no slow correction after a reset');
});

test('only the round trip of the question just before makes a sample', () => {
  const clock = new Clock();
  clock.question({ question: 1, time: 4000, roundtrip: null }, 0);
  clock.question({ question: 3, time: 12000, roundtrip: 8 }, 2000);  // question 2 never arrived
  assert.equal(clock.ticks(2000), undefined);
});
