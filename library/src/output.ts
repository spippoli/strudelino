// SPDX-License-Identifier: AGPL-3.0-or-later
// When the browser's sound is really heard, on the page's clock: for the Device's notes to be with it from the start.
//
// Strudel asks Chrome (getOutputTimestamp) and smooths the answer over ten seconds, from the first one on. But for about
// half a minute after its sound starts Chrome's answers are up to 20 ms off, and the notes follow them
// (spippoli/strudelino#80). Two things are steady from the first seconds: the pace of the audio clock, and how far behind
// it the sound comes out, which is nearly the same at every start on the same sound card. So that delay is remembered
// from one page to the next, once Chrome's answers have settled. Without a memory that agrees with them, as the first time
// or on another sound card, `at` gives nothing, and Strudel's own conversion is used.

/** One look at Chrome's clocks, in ms: the page's now, the context's currentTime, and getOutputTimestamp's two. */
export interface Look {
  now: number;
  current: number;
  heardAt: number;
  heard: number;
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
const SETTLED = 45_000; // from here on Chrome's answers are right,
const SETTLED_OVER = 15_000; // by their median over this long
const SLEW = 0.0005; // ms a ms
const JUMP = 5; // the pace steps by more than this only when the browser's own sound does: the notes go with it at once

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!;

export class Output {
  private started?: number;
  /** page time minus audio time when we looked, and minus the audio time heard then */
  private looks: { now: number; pace: number; heard: number }[] = [];
  private stepped = -Infinity;
  private delay?: number;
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
    if (this.looks.length && now - this.looks.at(-1)!.now > SETTLED_OVER) this.started = undefined; // (the page slept)
    if (this.started === undefined) {
      this.started = now;
      this.looks = [];
    }
    if (now - this.started < STARTING) return;
    this.looks.push({ now, pace: now - current, heard: heardAt - heard });
    while (this.looks[0]!.now < now - SETTLED_OVER) this.looks.shift();
    const last = this.looks.filter((l) => l.now > now - STEP_OVER);
    const pace = this.pace(now);
    if (last.length >= STEP_LOOKS && pace !== undefined && Math.min(...last.map((l) => l.pace)) > pace + STEP) this.stepped = last[0]!.now;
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
    return seconds * 1000 + smooth + this.delay;
  }

  private pace(now: number) {
    const from = Math.max(this.stepped, now - PACE_OVER);
    const looks = this.looks.filter((l) => l.now >= from);
    return looks.length < FEWEST ? undefined : Math.min(...looks.map((l) => l.pace));
  }

  /** Is the memory about this sound card? */
  private agrees(now: number, pace: number) {
    const last = this.looks.filter((l) => l.now > now - AGREE_OVER);
    return !last.length || Math.abs(median(last.map((l) => l.heard)) - pace - this.delay!) <= AGREE;
  }

  private learn(now: number) {
    if (now - this.started! < SETTLED || now - this.written < SETTLED_OVER) return;
    const pace = this.pace(now);
    if (pace === undefined || this.stepped > now - PACE_OVER) return;
    const settled = median(this.looks.map((l) => l.heard)) - pace;
    if (!(settled >= 0 && settled < 1000)) return;
    this.written = now;
    // the first time Strudel's conversion stays until the page is loaded again: no change while it plays
    this.settled = settled;
    this.memory.write(settled);
  }
}
