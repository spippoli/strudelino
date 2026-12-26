// SPDX-License-Identifier: AGPL-3.0-or-later
// The notes that already sound or wait on the Device go along with the slider()s that feed them (protocol/protocol.md, the
// knob record). A slider feeds a control when it is all that the control gets, as in `.lpf(slider(500))`: with arithmetic, a
// variable or a pattern around it, only the next notes have its new value.
import type { Binding } from './bindings.ts';
import { MOVED, RENAMED } from './controls.ts';
import type { Follow, Knob } from './protocol.ts';

/** What Strudel attaches to every note made with a slider: this and the slider's id, with the value that it gave. */
const MARK = 'strudelino.';
export const mark = (id: string, value: unknown) => ({ [MARK + id]: value });

/** How long a value waits when too many frames went to the Device, in ms. */
const AGAIN_MS = 10;

/** A control of the Device that a slider feeds, and what it becomes when the slider is at another value. undefined: nothing to say. */
export interface Fed {
  /** The control's name in Strudel's notes. */
  key: string;
  control: string;
  binding: number;
  at(value: number): number | undefined;
}

const WRITTEN = new Map([...RENAMED].map(([key, name]) => [name, key]));

export class Held {
  private readonly bindings: { all(): Binding[] };
  private readonly send: (knobs: Knob[]) => boolean;
  private readonly keyOf: (name: string) => string;
  private readonly guarded: (what: () => void) => void;
  /** By Binding: what the notes on the Device have of it, and the slider's value that the Device knows. */
  private readonly fed = new Map<number, { value: number; controls: Map<string, Fed> }>();
  private timer?: ReturnType<typeof setTimeout>;

  /**
   * `send`: gives new values to the Device, at once. false: they have to wait. `keyOf`: Strudel's name for a control that is written
   * with one of its other names. `guarded` runs what looks at the page later, when nobody is there to catch what it throws.
   */
  constructor(bindings: Held['bindings'], send: Held['send'], keyOf?: Held['keyOf'], guarded: Held['guarded'] = (what) => what()) {
    this.bindings = bindings;
    this.send = send;
    this.keyOf = keyOf ?? ((name) => WRITTEN.get(name) ?? name);
    this.guarded = guarded;
  }

  /** The control that a Binding's slider feeds by itself, by its name in Strudel's notes. */
  private key({ around: { alone, call } }: Binding) {
    const key = alone && call ? this.keyOf(call) : undefined;
    return key && MOVED[key] ? key : undefined;
  }

  /** The Bindings that feed a note of the pattern, by the name of the control in its value. */
  feeding(value: Record<string, unknown>, context: object | undefined): Map<string, Binding> {
    const found = new Map<string, Binding>();
    for (const binding of this.bindings.all()) {
      const marked = (context as Record<string, unknown> | undefined)?.[MARK + binding.slider!.id];
      if (marked === undefined) continue;
      const key = this.key(binding);
      if (!key || Number(value[key]) !== Number(marked)) continue;
      const other = found.get(key);
      if (!other || other.slider!.at < binding.slider!.at) found.set(key, binding); // (the last one written decides)
    }
    return found;
  }

  /** A note goes to the Device with these. */
  follow(all: Fed[]): Follow[] {
    for (const fed of all) {
      const value = this.value(fed.binding);
      const known = this.fed.get(fed.binding) ?? { value, controls: new Map() };
      this.fed.set(fed.binding, known);
      if (known.value !== value) this.look(); // (the notes before it go along first)
      known.controls.set(fed.control, fed);
    }
    return all.map(({ control, binding }) => ({ control, binding }));
  }

  /** An evaluation has made the sliders anew: a Binding whose slider now feeds something else does not move what it fed. */
  evaluated() {
    this.look();
    const keys = new Map(this.bindings.all().map((binding) => [binding.number, this.key(binding)]));
    for (const [number, { controls }] of this.fed) {
      for (const [control, { key }] of controls) if (keys.get(number) !== key) controls.delete(control);
      if (!controls.size) this.fed.delete(number);
    }
  }

  /** Sliders may have moved, whoever moved them: what follows them on the Device goes along, at once. */
  look() {
    clearTimeout(this.timer);
    const moved = [...this.fed].map(([binding, known]) => ({ binding, known, value: this.value(binding) }))
      .filter(({ known, value }) => Number.isFinite(value) && value !== known.value);
    if (!moved.length) return;
    const knobs = moved.flatMap(({ binding, known, value }) => [...known.controls.values()].flatMap(({ control, at }) => {
      const becomes = at(value);
      return becomes === undefined ? [] : [{ binding, control, value: becomes }];
    }));
    if (!knobs.length || this.send(knobs)) for (const { known, value } of moved) known.value = value;
    else this.timer = setTimeout(() => this.guarded(() => this.look()), AGAIN_MS);
  }

  stop() {
    clearTimeout(this.timer);
    this.fed.clear();
  }

  private value(number: number) {
    return this.bindings.all().find((binding) => binding.number === number)?.slider?.value ?? NaN;
  }
}
