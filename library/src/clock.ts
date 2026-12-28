// SPDX-License-Identifier: AGPL-3.0-or-later
// Device time at a moment of the page's clock (performance.now(), the clock of Web MIDI time stamps), from the
// Device's question every second (protocol/protocol.md, section 6).
//
// Each answered question gives a sample: the offset between the two clocks, within half its round trip. The estimate
// follows the best sample, at most 1 ms a second so that an even hi-hat stays even, and the drift between the clocks
// that the last minute of samples shows. The best is the surest of the last eight, and once the drift is known, of the
// last minute, each carried to now by the drift. Until a sample sure within 2 ms arrives, the estimate takes
// the best sample as it is. After, an estimate that a sample proves wrong by more than a millisecond comes back that
// close at once.
//
// The page's clock itself can run up to a tenth too fast or too slow for some seconds: so a computer's time service puts it right after
// a sleep (spippoli/strudelino#176). A sample that no drift explains waits for the next: if that one is not where those before were either,
// they say nothing any more, and are forgotten. If it is, only the one that waited was wrong. While the clock runs, each step is taken at once.

const WRAP = 2 ** 28; // Device time wraps after 28 bits of ticks
const TICKS_PER_MS = 4;
const BEST_OF = 8;
const HISTORY = 64; // samples for the drift: about a minute
const DRIFT_AFTER_MS = 20_000; // the history must span this long before it gives a drift
const SLEW = 0.001; // ms a ms: 1 ms a second
/** How much the clocks may drift apart, as a rate: an old sample is that much less sure. Before the drift is known,
 * more than the 44 ppm measured on the FM-1 (spippoli/strudelino#21); after, what may be left of it. */
const AGEING = 200e-6;
const AGEING_KNOWN = 20e-6;
/** An estimate this far outside a sample's bounds is wrong for sure, and moves at once. */
const PROVEN_WRONG = 1;
/** No two crystals drift apart faster than this, as a rate: more is a clock that is being put right. */
export const DRIFT_MOST = 500e-6;
/** Until a sample this sure arrives, or eight samples, the estimate takes the best sample as it is. */
const SETTLED_DOUBT = 2;
/** A question this far from where the last one and the time since put it: the Device restarted. */
const RESTART_TICKS = 500 * TICKS_PER_MS;

/** What the Clock needs of a question, or of a welcome, which is one too. */
export interface Asked {
  question: number;
  /** Device time when it left, 28 bits */
  time: number;
  /** ticks of the question before, from sending to its answer, minus what the page held: null for none */
  roundtrip: number | null;
}

export interface Sample {
  /** Device time in ms minus the page's, when the question arrived `at` */
  offset: number;
  at: number;
  /** half the round trip in ms: the true offset is at most this far */
  doubt: number;
}

export class Clock {
  private last?: { question: number; time: number; arrived: number };
  private wraps = 0;
  private history: Sample[] = [];
  /** the last sample, if no drift explains how far it is from the history */
  private odd?: Sample;
  /** the last sample was a step, after another: the page's clock is being put right */
  private runs = false;
  /** ms of drift a ms */
  private rate = 0;
  /** the estimate is `from` at `since`, then follows `rate`, and moves towards `target` (at `since`) by SLEW */
  private from = 0;
  private since = 0;
  private target?: number;
  private settled = false;

  /** Forgets everything: after a welcome, or a Device that restarted. */
  reset() {
    this.last = undefined;
    this.wraps = 0;
    this.history = [];
    this.odd = undefined;
    this.runs = false;
    this.rate = 0;
    this.target = undefined;
    this.settled = false;
  }

  /** A question arrived at `arrived`, on the page's clock in ms. */
  question(q: Asked, arrived: number) {
    const last = this.last;
    if (last) {
      if (restarted(last, q, arrived)) {
        this.reset();
        this.question(q, arrived);
        return;
      }
      const wrapped = q.time < last.time;
      if (q.roundtrip !== null && last.question === ((q.question - 1) & 127)) {
        const sent = last.time + this.wraps * WRAP;
        this.add({ offset: sent / TICKS_PER_MS + q.roundtrip / 8 - last.arrived, at: last.arrived, doubt: q.roundtrip / 8 }, arrived);
      }
      if (wrapped) this.wraps++;
    }
    this.last = { question: q.question, time: q.time, arrived };
  }

  /** Device time in ticks at `at`, on the page's clock in ms: it grows past the 28-bit wrap. undefined: no estimate. */
  ticks(at: number): number | undefined {
    if (this.target === undefined) return undefined;
    return (at + this.offset(at)) * TICKS_PER_MS;
  }

  private offset(at: number) {
    const most = Math.max(0, at - this.since) * SLEW;
    return this.from + this.rate * (at - this.since) + Math.min(most, Math.max(-most, this.target! - this.from));
  }

  private add(sample: Sample, now: number) {
    const before = this.target === undefined ? undefined : this.offset(now);
    const odd = this.odd;
    this.odd = undefined;
    if (!this.history.slice(-BEST_OF).some((s) => stepped(s, sample))) this.runs = false;
    else if (!odd && !this.runs) {
      this.odd = sample;
      return;
    } else {
      this.runs = !odd || stepped(odd, sample);
      this.history = this.runs ? [] : [odd!];
    }
    this.history = [...this.history.slice(1 - HISTORY), sample];
    this.rate = drift(this.history);
    // the best of the last few, each carried to now by the drift and less sure for its age
    const carried = this.history.slice(this.rate ? 0 : -BEST_OF).map((s) => ({
      offset: s.offset + this.rate * (now - s.at),
      doubt: s.doubt + (now - s.at) * (this.rate ? AGEING_KNOWN : AGEING),
    }));
    const best = carried.reduce((a, b) => (b.doubt < a.doubt ? b : a));
    const bound = best.doubt + PROVEN_WRONG;
    this.from = !this.settled || before === undefined ? best.offset : Math.min(best.offset + bound, Math.max(best.offset - bound, before));
    this.settled ||= best.doubt <= SETTLED_DOUBT || this.history.length >= BEST_OF;
    this.since = now;
    this.target = best.offset;
  }
}

/** Whether a question is not where the last one and the time since put it: the Device was off meanwhile, and its clock began again. */
export function restarted(last: { time: number; arrived: number }, { time }: { time: number }, arrived: number) {
  const moved = (((time - last.time) % WRAP) + WRAP) % WRAP;
  return Math.abs(moved - (arrived - last.arrived) * TICKS_PER_MS) > RESTART_TICKS;
}

/** Whether no drift explains how far apart two samples are. */
function stepped(a: Sample, b: Sample) {
  return Math.abs(b.offset - a.offset) - a.doubt - b.doubt - PROVEN_WRONG > (b.at - a.at) * DRIFT_MOST;
}

/** The drift between the clocks, in ms a ms: the slope of the offsets, each weighed by how sure it is. */
export function drift(samples: Sample[]) {
  const first = samples[0]!;
  if (samples.at(-1)!.at - first.at < DRIFT_AFTER_MS) return 0;
  let w = 0, t = 0, o = 0, tt = 0, to = 0;
  for (const s of samples) {
    const weight = 1 / (s.doubt * s.doubt + 0.01);
    const x = s.at - first.at;
    w += weight, t += weight * x, o += weight * s.offset, tt += weight * x * x, to += weight * x * s.offset;
  }
  const spread = tt - (t * t) / w;
  return spread > 0 ? (to - (t * o) / w) / spread : 0;
}
