// SPDX-License-Identifier: AGPL-3.0-or-later
// The minute of the self-test: what got lost between the page and the Device, and how well the clock that they share holds. It reads what the Library itself
// lives on: the Device's counts, and its question every second (protocol/protocol.md, sections 5, 6 and 10).
//
// What the clock's numbers mean. For each question the Device says how long the way there and back took. The question arrived somewhere in between: that gives
// Device time at that moment, sure to half of that way. The page compares it with what the Library's clock (library/src/clock.ts), which had not seen that question yet,
// would have given to a note. Only what half the way does not explain is counted as an error, so a slow connection is never taken for a bad clock. The Device
// counts in steps of 0.25 ms, Chrome rounds its times to 0.1 ms, and a system may stamp a message in whole milliseconds: less than about half a millisecond cannot be
// seen here, and one reading alone says little. So the clock is judged by four readings out of five, and the report has the worst one too.
import { DRIFT_MOST, drift, type Sample } from '../../library/src/clock.ts';
import type { Measured } from '../../library/src/device.ts';
import type { FromDevice, Question, Status, Welcome } from '../../library/src/protocol.ts';

/**
 * The most that the clock may be proven wrong in four readings out of five: the 0.5 ms that the spec asks of it (docs/spec/first-release.md), which were measured in a recording, and as much
 * again for what cannot be seen here. The Library corrects itself at once from there on (PROVEN_WRONG in clock.ts).
 */
export const ERROR_MS = 1;
const READINGS = 0.8;
/** Two crystals do not run apart faster than this: past it one of the clocks is not right. The user's FM-1 and computer: 44, and 71 a week later (spippoli/strudelino#218). */
export const DRIFT_PPM = DRIFT_MOST * 1e6;
/** If no question was sure within this, the clock cannot be judged. On that FM-1 the way there and back took 0.5 to 11.75 ms, 5.5 in the middle: it is the best that counts. */
export const UNSURE_MS = 2;
/** The Library's clock settles in the first seconds after a hello. */
const SETTLES_MS = 10_000;
/** The notes go this long before their time, as Strudel's. */
export const AHEAD_MS = 200;
/** A page that was held up for longer than this has itself made notes late. */
const HELD_MS = AHEAD_MS - 50;
const TICKS_PER_MS = 4;
const WRAP = 2 ** 28;

/** The counts that say that something went wrong between the page and the sound, with what they mean. 0 is the only good one, as in bench/frames.py. */
const FAULTS: Record<string, string> = {
  damaged: 'arrived damaged', lost: 'never arrived', full: 'found no room', queued: 'took the wrong path',
  late: 'came late', 'too late': 'came too late to play', 'late blocks': 'times the sound was late',
};
/** Those that a page which was held up explains. */
const FROM_A_BUSY_PAGE = ['late', 'too late'];

export type Verdict = 'good' | 'bad' | 'not measured';
export interface Result {
  frames: Verdict;
  clock: Verdict;
  /** what is wrong with each, or why it could not be measured */
  framesWhy: string[];
  clockWhy: string[];
  seconds: number;
  bundles: number;
  counters: Record<string, number>;
  questions: number;
  questionsLost: number;
  answersLost: number;
  /** ms there and back */
  roundtrip?: { least: number; middle: number; most: number };
  /** ms that the clock was proven wrong by: in four readings out of five not more than `most`, and in one `worst` */
  error?: { most: number; worst: number };
  /** parts in a million */
  drift?: number;
  /** ms that the page was held up, at most */
  held: number;
}

type Last = { question: number; time: number; arrived: number; given?: number };

export class Minute {
  private readonly device: Pick<Measured, 'ticks' | 'bundles'>;
  private readonly began: number;
  private readonly bundles: number;
  private readonly before: Status;
  private after: Status;
  private last?: Last;
  private first?: Last;
  private readonly samples: Sample[] = [];
  private readonly errors: number[] = [];
  private questions = 0;
  private questionsLost = 0;
  private answersLost = 0;
  private held = 0;

  /** `status`: the last one that the Device sent. */
  constructor(device: Pick<Measured, 'ticks' | 'bundles'>, status: Status, now: number) {
    this.device = device;
    this.bundles = device.bundles;
    this.before = this.after = status;
    this.began = now;
  }

  /** When the Device last asked, on the page's clock. */
  get lastHeard() {
    return this.last?.arrived ?? this.began;
  }

  /** Every frame from the Device, before the Library acts on it. */
  heard(frame: FromDevice, arrived: number) {
    if (frame.type === 'status') this.after = frame;
    else if (frame.type === 'question') this.asked(frame, arrived);
  }

  /** The page was held up for so many ms. */
  holds(ms: number) {
    this.held = Math.max(this.held, ms);
  }

  private asked(q: Question | Welcome, arrived: number) {
    const last = this.last;
    this.last = { question: q.question, time: q.time, arrived, given: this.device.ticks(arrived) };
    this.first ??= this.last;
    this.questions++;
    if (!last) return;
    const missing = (((q.question - last.question - 1) % 128) + 128) % 128;
    this.questionsLost += missing;
    if (missing || q.type !== 'question') return;
    if (q.roundtrip === null) return void this.answersLost++;
    const doubt = q.roundtrip / 2 / TICKS_PER_MS;
    const since = (((last.time - this.first.time) % WRAP) + WRAP) % WRAP;
    this.samples.push({ offset: since / TICKS_PER_MS + doubt - (last.arrived - this.first.arrived), at: last.arrived, doubt });
    if (last.given === undefined || last.arrived - this.began < SETTLES_MS) return;
    const apart = (((last.given - last.time) % WRAP) + WRAP * 1.5) % WRAP - WRAP / 2; // (the page's ticks go on where the Device's go round)
    this.errors.push(Math.max(0, Math.abs(apart / TICKS_PER_MS - doubt) - doubt));
  }

  result(now: number): Result {
    const counters = Object.fromEntries(Object.entries(this.after.counters).map(([name, n]) => [name, (n - this.before.counters[name]! + 16384) % 16384]));
    const wrong = [...this.errors].sort((a, b) => a - b);
    const ways = this.samples.map(({ doubt }) => 2 * doubt).sort((a, b) => a - b);
    const result: Result = {
      frames: 'good', clock: 'good', framesWhy: [], clockWhy: [],
      seconds: Math.round((now - this.began) / 1000), bundles: this.device.bundles - this.bundles, counters,
      questions: this.questions, questionsLost: this.questionsLost, answersLost: this.answersLost,
      roundtrip: ways.length ? { least: ways[0]!, middle: ways[ways.length >> 1]!, most: ways.at(-1)! } : undefined,
      error: wrong.length ? { most: wrong[Math.floor((wrong.length - 1) * READINGS)]!, worst: wrong.at(-1)! } : undefined,
      drift: this.samples.length > 1 ? drift(this.samples) * 1e6 : undefined,
      held: Math.round(this.held),
    };
    const busy = this.held > HELD_MS;
    const faults = Object.entries(FAULTS).filter(([name]) => counters[name] && !(busy && FROM_A_BUSY_PAGE.includes(name)));
    result.framesWhy = faults.map(([name, what]) => `${counters[name]} ${what}`);
    if (this.questionsLost) result.framesWhy.push(`${this.questionsLost} of the FM-1's questions never arrived`);
    if (this.answersLost) result.framesWhy.push(`${this.answersLost} answers never reached it`);
    if (result.framesWhy.length) result.frames = 'bad';
    else if (busy && FROM_A_BUSY_PAGE.some((name) => counters[name])) {
      result.frames = 'not measured';
      result.framesWhy = [`this computer was busy for ${result.held} ms, and the notes left late`];
    }
    const { error, drift: apart, roundtrip } = result;
    if (apart !== undefined && Math.abs(apart) > DRIFT_PPM) result.clockWhy.push(`the clocks run apart by ${Math.round(apart)} parts in a million`);
    if (error && error.most > ERROR_MS) result.clockWhy.push(`what the browser takes for the time of the FM-1 is wrong by ${error.most.toFixed(1)} ms and more`);
    if (result.clockWhy.length) result.clock = 'bad';
    else if (!error || !roundtrip || roundtrip.least / 2 > UNSURE_MS) {
      result.clock = 'not measured';
      result.clockWhy = [roundtrip ? `the way to the FM-1 and back always took more than ${2 * UNSURE_MS} ms` : 'too few questions were answered'];
    }
    return result;
  }
}
