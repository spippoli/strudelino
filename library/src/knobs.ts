// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device's knobs on the sliders of the code: how far a click goes, and what a turn leaves behind.
import { type Bindings, KNOBS } from './bindings.ts';
import type { Slider } from './sliders.ts';

/** How the knobs feel. bench/strudel.ts changes it while a song plays, to compare. */
export const FEEL = {
  /** Clicks, turned slowly, from one end of a slider to the other. */
  sweep: 256,
  /** Clicks a second of a slow, deliberate turn. Faster than that, each click goes further: by `faster` times more for each click a second, */
  slow: 8,
  faster: 0.06,
  /** up to so many times. */
  fastest: 4,
};

export type Range = Pick<Slider, 'min' | 'max' | 'step'>;

const clamp = (x: number, a: number, b: number) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), x));
/** Wide positive ranges, as frequencies, are turned by ratios. */
const byRatio = ({ min, max }: Range) => min > 0 && max >= 10 * min;
/** A click is a step of the slider, when that is more than a click goes. */
const byStep = ({ min, max, step }: Range) => !!step && step * FEEL.sweep > Math.abs(max - min);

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
  else value = Number(x.toFixed(clamp(Math.ceil(Math.log10(FEEL.sweep / Math.abs(max - min))), 0, 12)));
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
    return 1 + Math.min(Math.max(0, this.rate - FEEL.slow) * FEEL.faster, FEEL.fastest - 1);
  }
}

/** Moves sliders: sliders.ts, or a stand-in in the tests. */
export interface Mover {
  set(slider: Slider, value: number): void;
  move(slider: Slider, value: number): void;
}

export class Knobs {
  private readonly sliders: Mover;
  private readonly bindings: Bindings;
  private readonly speeds = Array.from({ length: KNOBS }, () => new Speed());

  constructor(sliders: Mover, bindings: Bindings) {
    this.sliders = sliders;
    this.bindings = bindings;
  }

  /** Knob `k`, from 0, has turned by `clicks`: its slider follows at once. */
  turned(k: number, clicks: number, at: number) {
    const further = this.speeds[k]!.of(clicks, at);
    const binding = this.bindings.of(k);
    const slider = binding?.slider;
    if (!slider || slider.min === slider.max) return;
    const turn = (binding.turn ??= { place: 0, value: NaN, at, seen: new Set() });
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
      turn.place = clamp(turn.place + (clicks * further) / FEEL.sweep, 0, 1);
      value = valueAt(slider, turn.place);
    }
    if (text !== undefined) turn.seen.add(text);
    turn.seen.add(String(value));
    Object.assign(turn, { value, at });
    if (value !== slider.value || value !== Number(text)) this.sliders.move(slider, value);
  }

  /** An evaluation that began at `started` is on. What the knobs did meanwhile is in the code, and not yet in the sound. */
  evaluated(started: number) {
    const all = this.bindings.all();
    if (all.some(({ turn }) => turn && turn.at >= started)) for (const { slider } of all) this.agree(slider!);
  }

  /** Undo or redo took back or repeated a turn: the values and the controls go along with the code. */
  undone() {
    for (const { slider, turn } of this.bindings.all()) if (turn?.seen.has(slider!.text ?? '')) this.agree(slider!);
  }

  private agree(slider: Slider) {
    const value = Number(slider.text);
    if (slider.text !== undefined && value !== slider.value) this.sliders.set(slider, value);
  }
}
