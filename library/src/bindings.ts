// SPDX-License-Identifier: AGPL-3.0-or-later
// Which slider each knob holds (docs/adr/0001). A Binding belongs to its slider, not to a place in the order: it keeps it
// through edits and evaluations, and a new slider takes the first free knob. The knobs reach four at a time.
import { type Around, read } from './code.ts';
import type { Slider } from './sliders.ts';

export const KNOBS = 4;
/** A Binding's number goes in 7 bits, and 127 is none (protocol/protocol.md, section 8). */
const MOST = 127;

/** What a knob has done to its slider. */
export interface Turn {
  /** Where the knob is, from 0 to 1, more finely than the value says. */
  place: number;
  value: number;
  /** When it last moved, on the page's clock in ms. */
  at: number;
  /** Every number that the knob found or wrote: undo brings the value back to these only, not to one typed by hand. */
  seen: Set<string>;
}

export interface Binding {
  /** From 0 to 126, the same for as long as its slider is there. */
  readonly number: number;
  /** undefined: its place in the code was deleted. Its knob is free, and it comes back with the same line of code. */
  slider?: Slider;
  /** What is around its slider in the code. */
  around: Around;
  turn?: Turn;
}

/** The sliders of the code: sliders.ts, or a stand-in in the tests. */
export interface Bound {
  all(): Slider[];
  code(): string;
}

/**
 * How a slider() is known again after its line was cut and pasted, or deleted and restored: by its Block and its line,
 * whatever the numbers say, also commented out or muted meanwhile.
 */
function mark({ block, line, nth }: Around) {
  const heard = (label: string) => label.replace(/^_+|_+$/g, '');
  const plain = line.replace(/^\s*(?:\/\/\s*)*/, '').replace(/^[\w$]+(?=\s*:)/, heard).replace(/-?(?:\d+\.?\d*|\.\d+)/g, '#').trimEnd();
  return `${heard(block?.label ?? '')}\n${nth}\n${plain}`;
}

export class Bindings {
  private readonly sliders: Bound;
  /** By knob: 0 to 3 are the first group. */
  private places: (Binding | undefined)[] = [];
  private lastNumber = -1;
  private at = 0;

  constructor(sliders: Bound) {
    this.sliders = sliders;
  }

  /** The Binding of knob `k`, from 0, in the group that the knobs are on. */
  of(k: number): Binding | undefined {
    const binding = this.places[this.at * KNOBS + k];
    return binding?.slider && binding;
  }

  all(): Binding[] {
    return this.places.filter((b): b is Binding => !!b?.slider);
  }

  /** The group that the knobs are on, from 0, and how many there are. */
  get group() {
    return this.at;
  }
  get groups() {
    return Math.max(1, Math.ceil((this.places.findLastIndex((b) => b?.slider) + 1) / KNOBS));
  }

  /** Goes to another group: `by` clicks of SELECT, up to the first or the last. */
  select(by: number) {
    this.at = Math.min(this.groups - 1, Math.max(0, this.at + by));
  }

  /** The code has changed. `numbers`: only the numbers of the sliders have. */
  edited(numbers = false) {
    const now = new Map(this.sliders.all().map((slider) => [slider.key, slider]));
    const around = numbers ? undefined : read(this.sliders.code()).sliders;
    for (const binding of this.places) {
      if (!binding?.slider) continue;
      binding.slider = now.get(binding.slider.key);
      binding.around = (binding.slider && around?.get(binding.slider.at)) ?? binding.around;
    }
  }

  /** An evaluation has made all the sliders anew: each knob finds its own again. */
  evaluated() {
    const arounds = read(this.sliders.code()).sliders;
    const fresh = new Map(this.sliders.all().map((slider) => [slider, arounds.get(slider.at)]));
    const places: (Binding | undefined)[] = [];
    const keep = (place: number, slider: Slider, binding: Binding) => {
      places[place] = { ...binding, slider, around: fresh.get(slider) ?? binding.around };
      fresh.delete(slider);
    };
    const gone: [number, Binding][] = [];
    this.places.forEach((binding, place) => {
      const slider = [...fresh.keys()].find(({ at }) => at === binding?.slider?.at);
      if (binding && slider) keep(place, slider, binding);
      else if (binding) gone.push([place, binding]);
    });
    for (const [place, binding] of gone) {
      const again = [...fresh].find(([, around]) => around && mark(around) === mark(binding.around));
      if (again) keep(place, again[0], binding);
      else places[place] = { ...binding, slider: undefined };
    }
    for (const [slider, around] of fresh) {
      const number = this.free(places);
      if (number === undefined) break;
      let place = 0;
      while (places[place]?.slider) place++;
      places[place] = { number, slider, around: around ?? { alone: false, line: '', nth: 0 } };
    }
    this.places = places;
    this.select(0);
  }

  /**
   * A number that no slider has, and no slider had for as long as possible: notes that still sound may follow the
   * Binding of a slider that has gone.
   */
  private free(places: (Binding | undefined)[]) {
    const taken = new Set(places.map((b) => b?.slider && b.number));
    for (let i = 1; i <= MOST; i++) {
      const number = (this.lastNumber + i) % MOST;
      if (!taken.has(number)) return (this.lastNumber = number);
    }
    return undefined;
  }
}
