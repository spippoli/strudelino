// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device's knobs on the sliders of the code: how far a click goes, and what a turn leaves behind.
import type { Slider } from './sliders.ts';

export const KNOBS = 4;
/** Clicks, turned slowly, from one end of a slider to the other. */
export const SWEEP = 256;
/** Clicks a second of a slow, deliberate turn: faster than that, each click goes further, up to FASTEST times. */
const SLOW = 8;
const FASTEST = 4;

export type Range = Pick<Slider, 'min' | 'max' | 'step'>;

const clamp = (x: number, a: number, b: number) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), x));
/** Wide positive ranges, as frequencies, are turned by ratios. */
const byRatio = ({ min, max }: Range) => min > 0 && max >= 10 * min;
/** A click is a step of the slider, when that is more than a click goes. */
const byStep = ({ min, max, step }: Range) => !!step && step * SWEEP > Math.abs(max - min);

/** Where a value is in its slider, from 0 to 1. */
export function place(range: Range, value: number) {
  const { min, max } = range;
  return clamp(byRatio(range) ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min), 0, 1);
}

/** The value at a place from 0 to 1, with no more digits than a click needs. */
export function valueAt(range: Range, p: number) {
  const { min, max } = range;
  return tidy(range, byRatio(range) ? min * (max / min) ** p : min + p * (max - min));
}

function tidy(range: Range, x: number) {
  const { min, max, step } = range;
  let value: number;
  if (step) value = Number((min + Math.round((x - min) / step) * step).toFixed(6));
  else if (byRatio(range)) value = Number(x.toPrecision(3));
  else value = Number(x.toFixed(clamp(Math.ceil(Math.log10(SWEEP / Math.abs(max - min))), 0, 12)));
  return clamp(value, min, max) || 0; // (never -0)
}

/** How much further each click of a knob goes, from how fast they come. */
export class Speed {
  private at = -Infinity;
  private rate = 0;

  of(clicks: number, at: number) {
    const since = at - this.at;
    this.at = at;
    this.rate = since > 250 ? 0 : this.rate * 0.6 + (0.4 * 1000 * Math.abs(clicks)) / Math.max(since, 5);
    return 1 + Math.min(Math.max(0, this.rate - SLOW) * 0.06, FASTEST - 1);
  }
}

/** The sliders that the knobs turn: sliders.ts, or a stand-in in the tests. */
export interface Turned {
  all(): Slider[];
  set(slider: Slider, value: number): void;
  move(slider: Slider, value: number): void;
}

/** What a knob has done to its slider. */
interface Turn {
  /** Where the knob is, from 0 to 1, more finely than the value says. */
  place: number;
  value: number;
  /** When it last moved, on the page's clock in ms. */
  at: number;
  /** Every number that the knob found or wrote: undo brings the value back to these only, not to one typed by hand. */
  seen: Set<string>;
}

export class Knobs {
  private readonly sliders: Turned;
  private readonly speeds = Array.from({ length: KNOBS }, () => new Speed());
  private readonly turns: (Turn | undefined)[] = [];

  constructor(sliders: Turned) {
    this.sliders = sliders;
  }

  /** Knob `k`, from 0, has turned by `clicks`: its slider follows at once. */
  turned(k: number, clicks: number, at: number) {
    const further = this.speeds[k]!.of(clicks, at);
    const slider = this.sliders.all()[k];
    if (!slider || slider.min === slider.max) return;
    const turn = (this.turns[k] ??= { place: 0, value: NaN, at, seen: new Set() });
    // Where the slider is: where the knob left it, unless the mouse or an evaluation has moved it since. While an
    // evaluation runs, the code is ahead of the value.
    const { text } = slider;
    const from = text !== undefined && Number(text) === turn.value ? turn.value : slider.value;
    if (from !== turn.value) turn.place = place(slider, from);
    let value: number;
    if (byStep(slider)) {
      value = tidy(slider, from + clicks * slider.step! * Math.sign(slider.max - slider.min));
      turn.place = place(slider, value);
    } else {
      turn.place = clamp(turn.place + (clicks * further) / SWEEP, 0, 1);
      value = valueAt(slider, turn.place);
    }
    if (text !== undefined) turn.seen.add(text);
    turn.seen.add(String(value));
    Object.assign(turn, { value, at });
    if (value !== slider.value || value !== Number(text)) this.sliders.move(slider, value);
  }

  /** An evaluation that began at `started` is on. What the knobs did meanwhile is in the code, and not yet in the sound. */
  evaluated(started: number) {
    if (!this.turns.some((turn) => turn && turn.at >= started)) return;
    for (const slider of this.sliders.all()) this.agree(slider);
  }

  /** Undo or redo took back or repeated a turn: the values and the controls go along with the code. */
  undone() {
    this.sliders.all().forEach((slider, k) => {
      if (this.turns[k]?.seen.has(slider.text ?? '')) this.agree(slider);
    });
  }

  private agree(slider: Slider) {
    const value = Number(slider.text);
    if (slider.text !== undefined && value !== slider.value) this.sliders.set(slider, value);
  }
}
