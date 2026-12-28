// SPDX-License-Identifier: AGPL-3.0-or-later
// When the browser's sound is really heard, on the page's clock: for the Device's notes to be with it from the start.
//
// Strudel asks Chrome (getOutputTimestamp) and smooths the answer over ten seconds, from the first one on. But for about
// half a minute after its sound starts Chrome's answers are up to 20 ms off, and the notes follow them
// (spippoli/strudelino#80). Two things are steady from the first seconds: the pace of the audio clock, and how far behind
// it the sound comes out, which is nearly the same at every start on the same sound card. So that delay is remembered
// from one page to the next, once Chrome's answers have settled. Without a memory that agrees with them, as the first time
// or on another sound card, `at` gives nothing, and Strudel's own conversion is used.
//
// After a sleep a computer's time service may run the page's clock up to a tenth too fast for some seconds. The audio clock does not go along,
// and Chrome's answers swing for half a minute, up to 400 ms off, and so does Strudel's conversion (spippoli/strudelino#176). So the delay
// from before stays until the answers have settled on another.

/** One look at Chrome's clocks, in ms: the page's now, the context's currentTime, and getOutputTimestamp's two. */
export interface Look {
  now: number;
  current: number;
  heardAt: number;
  heard: number;
}

/** How often to look, in ms. */
export const LOOK_EVERY = 50;

/** What Chrome says now of the page's sound. */
export function looked(context: AudioContext): Look {
  const current = context.currentTime * 1000;
  const { performanceTime, contextTime } = context.getOutputTimestamp();
  return { now: performance.now(), current, heardAt: performanceTime ?? 0, heard: (contextTime ?? 0) * 1000 };
}

/** What is kept from one page to the next: the delay in ms. */
export interface Memory {
  read(): number | undefined;
  write(delay: number): void;
}

const STARTING = 300; // the first answers after the sound starts mean nothing
const PACE_OVER = 10_000; // currentTime moves a buffer at a time: right after a move, the most in this long, it is right
const STEP_OVER = 1000; // unless all of the last second says that the clock has stepped
const STEP = 2;
const STEP_LOOKS = 15;
const FEWEST = 5; // fewer looks, as in a hidden page, do not tell the pace
const AGREE_OVER = 2000; // Chrome's answers of this long, by their median,
const AGREE = 30; // must be this close to the memory: further off, it is another sound card
export const SETTLED = 45_000; // from here on Chrome's answers are right,
const SETTLED_OVER = 15_000; // by their median over this long
const SLEW = 0.0005; // ms a ms
const SLEPT = 1000; // the audio clock stood still for this long between two looks: the computer slept
const JUMP = 5; // the pace steps by more than this only when the browser's own sound does: the notes go with it at once

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;

export class Output {
  private started?: number;
  /** page time minus audio time when we looked, and minus the audio time heard then */
  private looks: { now: number; pace: number; heard: number }[] = [];
  private stepped = -Infinity;
  private delay?: number;
  /** the delay was right for this sound card: answers that swing do not change that */
  private held = false;
  /** where the delay goes, slowly */
  private settled?: number;
  private written = -Infinity;
  private given?: { now: number; pace: number };

  private readonly memory: Memory;

  constructor(memory: Memory) {
    this.memory = memory;
    this.delay = memory.read();
  }

  look({ now, current, heardAt, heard }: Look) {
    if (!(current > 0) || !(heard > 0)) return;
    const last = this.looks.at(-1);
    if (last && (now - current - last.pace > SLEPT || now - last.now > SETTLED_OVER)) { // (or only the page did)
      if (!this.held) this.delay = this.settled ?? this.answered(last.now); // (no memory yet, or not of this sound card: what Chrome said by then)
      this.held = this.delay !== undefined;
      this.started = undefined; // (what is learned waits again)
      this.looks = [];
      this.stepped = -Infinity;
    }
    if (this.started === undefined) this.started = now;
    if (now - this.started < STARTING) return;
    this.looks.push({ now, pace: now - current, heard: heardAt - heard });
    while (this.looks[0]!.now < now - SETTLED_OVER) this.looks.shift();
    const lately = this.looks.filter((l) => l.now > now - STEP_OVER);
    const pace = this.pace(now);
    if (lately.length >= STEP_LOOKS && pace !== undefined && Math.min(...lately.map((l) => l.pace)) > pace + STEP) this.stepped = lately[0]!.now;
    this.learn(now);
  }

  /** The page's time in ms at which the audio clock's `seconds` is heard. undefined: not known better than Strudel does. */
  at(seconds: number, now: number): number | undefined {
    const pace = this.pace(now);
    if (pace === undefined || this.delay === undefined || !this.agrees(now, pace)) return (this.given = undefined);
    const most = this.given ? Math.max(0, now - this.given.now) * SLEW : 0;
    const towards = (from: number, to: number) => from + Math.min(most, Math.max(-most, to - from));
    if (this.settled !== undefined) this.delay = towards(this.delay, this.settled);
    const smooth = this.given && Math.abs(pace - this.given.pace) <= JUMP ? towards(this.given.pace, pace) : pace;
    this.given = { now, pace: smooth };
    this.held = true;
    return seconds * 1000 + smooth + this.delay;
  }

  /** In how many ms Chrome's answers will have settled. For the self-test page (site/), which waits for that. */
  settles(now: number) {
    return this.started === undefined ? SETTLED : Math.max(0, this.started + SETTLED - now);
  }

  private pace(now: number) {
    const from = Math.max(this.stepped, now - PACE_OVER);
    const looks = this.looks.filter((l) => l.now >= from);
    return looks.length < FEWEST ? undefined : Math.min(...looks.map((l) => l.pace));
  }

  /** The delay that Chrome's answers give, by their median since they began, or over the last while. */
  private answered(now: number) {
    const pace = this.pace(now);
    const delay = pace === undefined ? -1 : median(this.looks.map((l) => l.heard)) - pace;
    return delay >= 0 && delay < 1000 ? delay : undefined;
  }

  /** Is the memory about this sound card? Once it was, only answers that have settled on another delay say that it is not. */
  private agrees(now: number, pace: number) {
    const last = this.looks.filter((l) => l.now > now - AGREE_OVER);
    if (!last.length || Math.abs(median(last.map((l) => l.heard)) - pace - this.delay!) <= AGREE) return true;
    if (!this.held) return false;
    const long = this.looks.filter((l) => l.now > now - PACE_OVER).map((l) => l.heard);
    const settled = this.looks[0]!.now <= now - PACE_OVER && Math.max(...long) - Math.min(...long) <= AGREE;
    if (settled) this.held = false;
    return !settled;
  }

  private learn(now: number) {
    if (now - this.started! < SETTLED || now - this.written < SETTLED_OVER) return;
    if (this.stepped > now - PACE_OVER) return;
    const settled = this.answered(now);
    if (settled === undefined) return;
    this.written = now;
    // the first time Strudel's conversion stays until the page is loaded again: no change while it plays
    this.settled = settled;
    this.memory.write(settled);
  }
}
