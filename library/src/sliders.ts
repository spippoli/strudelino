// SPDX-License-Identifier: AGPL-3.0-or-later
// The slider()s of the code, as Strudel's editor holds them: which there are now, what they give to the patterns, and
// moving one so that its number in the code, its control on the screen and its value agree (docs/adr/0001).
//
// For each slider() that an evaluation finds, Strudel puts a widget in the editor and keeps its value in `sliderValues`,
// under an id made from where the number was. The widgets follow the edits, the ids do not.
import { mark } from './held.ts';

/** A slider() of the code, until its place is deleted or an evaluation makes it anew. `at` holds until the next change. */
export interface Slider {
  /** The same for the same slider(), for as long as it lives. */
  readonly key: object;
  /** Strudel's name for it. An evaluation gives it another when it has moved in the code. */
  readonly id: string;
  /** Where its first argument is in the code now. */
  readonly at: number;
  readonly min: number;
  readonly max: number;
  /** Its fourth argument. */
  readonly step?: number;
  /** What it gives to the patterns. */
  readonly value: number;
  /** The number written in the code. undefined: a variable, an expression, or a number being typed. */
  readonly text?: string;
}

/** What Strudel's page and its editor must have for the sliders to move. */
export const SLIDER_NEEDS = [
  'sliderPlugin', 'sliderValues', 'sliderWithID', 'setSliderWidgets.of', 'strudelMirror.editor.plugin',
  'strudelMirror.editor.dispatch', 'strudelMirror.editor.state.update', 'strudelMirror.editor.state.sliceDoc',
  'strudelMirror.editor.state.doc', 'strudelMirror.editor.state.selection.main', 'strudelMirror.repl.state.activeCode',
];

export interface SliderPage {
  sliderPlugin: unknown;
  /** The value of each slider, by id: the patterns read it at each note. */
  sliderValues: Record<string, unknown>;
  /** What slider(value, min, max, step) becomes in the evaluated code. */
  sliderWithID(id: string, ...args: unknown[]): unknown;
  /** The editor's effect with the sliders that an evaluation found. */
  setSliderWidgets: { of(found: Found[]): object };
  strudelMirror: { editor: View; repl: { state: { activeCode?: string } } };
}

/** A slider as Strudel's transpiler found it, where it was in the evaluated code. */
interface Found {
  from: number;
  to: number;
  value?: string;
  min?: number;
  max?: number;
  step?: number;
}

/** Strudel's SliderWidget. */
interface Widget {
  /** Where the evaluation found it: its id. */
  originalFrom: number;
  /** Where it is, and what its number says, when its control is drawn again. */
  from: number;
  value?: string;
  min: number;
  max: number;
  step?: number;
  /** Its control, once drawn. It goes when it is out of view, and another comes. */
  slider?: { min: unknown; max: unknown; step: unknown; value: unknown; originalValue?: string; originalFrom: number };
}

// What is used of CodeMirror's public API
interface View {
  state: {
    doc: { length: number; toString(): string };
    selection: { ranges: readonly unknown[]; main: { anchor: number; head: number } };
    sliceDoc(from: number, to: number): string;
    update(spec: object): object;
  };
  plugin(plugin: unknown): { decorations: { iter(): { value: { widget: Widget } | null; from: number; next(): void } } } | null;
  dispatch(spec: object): void;
}
interface Changes {
  empty: boolean;
  mapPos(at: number, side?: number): number;
  compose(after: Changes): Changes;
}
interface Update {
  docChanged: boolean;
  changes: Changes;
  transactions: readonly { effects: readonly { is(type: unknown): boolean; value: unknown }[]; isUserEvent(event: string): boolean }[];
}

export interface Followed {
  /** The code has changed. `ours`: only the numbers that `move` wrote. */
  edited?(ours: boolean): void;
  /** An evaluation has put its sliders in the editor. `started`: when it began, on the page's clock in ms. */
  evaluated?(started: number): void;
  /** Undo or redo has changed the code. */
  undone?(): void;
}

/** The pattern that a slider is: each of its notes tells whose value it has. */
interface Marked {
  withHap(change: (hap: MarkedHap) => MarkedHap): object;
}
interface MarkedHap {
  value: unknown;
  context?: object;
  setContext(context: object): MarkedHap;
}

const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?=\s*[,)])/i;
const SLIDER = /\bslider\s*\(\s*$/;
/** Changes of one number less than this apart are one step of undo: CodeMirror's own time for typing. */
const ONE_STEP_MS = 500;
/** Evaluations under way whose code is kept, to put their sliders where the code has moved since. */
const RUNS = 8;

/** The name of a slider's value in `sliderValues`. */
const idOf = (widget: Widget) => `slider_${widget.originalFrom}`;

class OneSlider implements Slider {
  readonly widget: Widget;
  readonly at: number;
  private readonly sliders: Sliders;

  constructor(sliders: Sliders, widget: Widget, at: number) {
    this.sliders = sliders;
    this.widget = widget;
    this.at = at;
  }
  private get args() {
    return this.sliders.args.get(this.id);
  }
  get key() {
    return this.widget;
  }
  get id() {
    return idOf(this.widget);
  }
  get min() {
    return this.args?.min ?? this.widget.min;
  }
  get max() {
    return this.args?.max ?? this.widget.max;
  }
  get step() {
    return this.args ? this.args.step : this.widget.step;
  }
  get value() {
    return Number(this.sliders.page.sliderValues[this.id]);
  }
  get text() {
    return this.sliders.numberAt(this.at);
  }
}

export class Sliders {
  readonly page: SliderPage;
  /**
   * The range of each slider by id, as the code that ran gave it: Strudel's widget has 0 and 1 for a bound that is not a
   * plain number, such as -100.
   */
  readonly args = new Map<string, { min: number; max: number; step?: number }>();
  private readonly on: Followed;
  private readonly now: () => number;
  /** Evaluations under way: their code, when they began, and what has changed in the editor since. */
  private runs: { code: string; started: number; since?: Changes }[] = [];
  /** The step of undo that our changes go on with: the widgets it moved, and when. Anybody else's change ends it. */
  private going?: { widgets: Set<Widget>; at: number };
  private writing = false;
  private placing = false;
  private readonly userEvent: (event: unknown) => object;

  /** Throws if the editor lacks something that SLIDER_NEEDS cannot name. */
  constructor(page: SliderPage, on: Followed, now: () => number) {
    this.page = page;
    this.on = on;
    this.now = now;
    const statics = [
      [this.view.constructor, 'updateListener'], [page.setSliderWidgets.of([]).constructor, 'appendConfig'],
      [this.view.state.update({}).constructor, 'userEvent'],
    ] as const;
    const [listener, append, userEvent] = statics.map(([from, name]) => {
      const found = (from as unknown as Record<string, { of?(value: unknown): object }>)[name];
      if (typeof found?.of !== 'function') throw new Error(name);
      return (value: unknown) => found.of!(value);
    });
    this.userEvent = userEvent!;
    this.view.dispatch({ effects: append!(listener!((update: Update) => this.updated(update))) });
    const inner = page.sliderWithID;
    page.sliderWithID = (id, value, ...range) => {
      const [min = 0, max = 1, step] = range.map((x) => (x === undefined ? undefined : Number(x)));
      if (Number.isFinite(min) && Number.isFinite(max)) this.args.set(id, { min, max, step: step && Number.isFinite(step) ? step : undefined });
      else this.args.delete(id);
      const pattern = inner(id, value, ...range) as Partial<Marked>;
      return pattern?.withHap?.((hap) => hap.setContext({ ...hap.context, ...mark(id, hap.value) })) ?? pattern;
    };
  }

  private get view() {
    return this.page.strudelMirror.editor;
  }

  /** The sliders in the editor that patterns can read, in the order of the code. */
  all(): Slider[] {
    return this.widgets().map(({ widget, at }) => new OneSlider(this, widget, at)).filter((s) => Number.isFinite(s.value));
  }

  code() {
    return this.view.state.doc.toString();
  }

  /** Whether Strudel gives the sliders ids that we can tell: if not, none can move. */
  known() {
    const all = this.widgets();
    return !all.length || !this.args.size || all.some(({ widget }) => this.args.has(idOf(widget)));
  }

  /** An evaluation of `code` begins. */
  evaluating(code: string) {
    this.runs = [...this.runs.slice(1 - RUNS), { code, started: this.now() }];
  }

  /** Gives a slider a value: to the patterns and to its control. The number in the code stays. */
  set(slider: Slider, value: number) {
    const { widget, id, min, max } = slider as OneSlider;
    this.page.sliderValues[id] = value;
    const control = widget.slider;
    if (!control) return;
    control.min = Math.min(min, max);
    control.max = Math.max(min, max);
    control.value = String(value);
  }

  /**
   * Gives a slider a value, everywhere: also in the code, if that has a number. Changes that follow each other are one
   * step of undo, also those of two sliders moved at once.
   */
  move(slider: Slider, value: number) {
    const { widget, at, text } = slider as OneSlider;
    this.set(slider, value);
    const insert = String(value);
    if (text === undefined || text === insert) return;
    // In the undo history, always: a number changed behind its back would spoil the code when an older step is undone.
    // CodeMirror joins a change to the last step if it has no event of its own, comes soon, and touches what that changed.
    const now = Date.now();
    let step = this.going && now - this.going.at < ONE_STEP_MS ? this.going : undefined;
    const changes = [{ from: at, to: at + text.length, insert }];
    if (step && !step.widgets.has(widget)) {
      const other = this.widgets().find((w) => step!.widgets.has(w.widget));
      const same = other && this.numberAt(other.at);
      if (same) changes.push({ from: other.at, to: other.at + same.length, insert: same });
      else step = undefined;
    }
    this.going = { widgets: (step?.widgets ?? new Set()).add(widget), at: now };
    this.told(widget, insert);
    this.writing = true;
    try {
      this.view.dispatch({
        changes, annotations: step ? [] : [this.userEvent('knob')], ...this.cursorIn(at, text.length, insert.length),
      });
    } finally {
      this.writing = false;
    }
  }

  /** The number written at `at`, if the code still has a slider() there. */
  numberAt(at: number) {
    const { state } = this.view;
    if (!SLIDER.test(state.sliceDoc(Math.max(0, at - 40), at))) return undefined;
    return NUMBER.exec(state.sliceDoc(at, at + 60))?.[0];
  }

  /** Tells a widget what its number says now, as its own control does when the mouse moves it. */
  private told(widget: Widget, text: string) {
    widget.value = text;
    if (widget.slider) widget.slider.originalValue = text;
  }

  /** A cursor inside the number that is replaced stays inside it, instead of jumping to its start. */
  private cursorIn(from: number, length: number, becomes: number) {
    const { ranges, main } = this.view.state.selection;
    const inside = (at: number) => at > from && at < from + length;
    if (ranges.length > 1 || !(inside(main.anchor) || inside(main.head))) return {};
    const moved = (at: number) => (inside(at) ? Math.min(at, from + becomes) : at <= from ? at : at + becomes - length);
    return { selection: { anchor: moved(main.anchor), head: moved(main.head) } };
  }

  private widgets() {
    const found: { widget: Widget; at: number }[] = [];
    const all = this.view.plugin(this.page.sliderPlugin)?.decorations.iter();
    for (; all?.value; all.next()) found.push({ widget: all.value.widget, at: all.from });
    return found;
  }

  private updated({ docChanged, changes, transactions }: Update) {
    if (docChanged) {
      if (!this.writing) this.going = undefined;
      for (const run of this.runs) run.since = run.since?.compose(changes) ?? changes;
    }
    if (this.placing) return;
    const found = transactions.flatMap((t) => t.effects).findLast((e) => e.is(this.page.setSliderWidgets))?.value as Found[] | undefined;
    if (found) this.found(found);
    else if (docChanged) {
      for (const { widget, at } of this.widgets()) widget.from = at; // (Strudel leaves it behind)
      this.on.edited?.(this.writing);
    }
    if (docChanged && transactions.some((t) => t.isUserEvent('undo') || t.isUserEvent('redo'))) this.on.undone?.();
  }

  /** An evaluation has put new widgets in the editor. */
  private found(found: Found[]) {
    this.going = undefined;
    const code = this.page.strudelMirror.repl.state.activeCode;
    const last = this.runs.findLastIndex((run) => run.code === code);
    const run = this.runs[last];
    this.runs = this.runs.slice(last + 1);
    if (run?.since && !run.since.empty) this.place(found, run.since);
    for (const slider of this.all() as OneSlider[]) this.mend(slider);
    this.on.evaluated?.(run?.started ?? this.now());
  }

  /** The code has changed since the evaluation began, and its widgets are where the sliders were: puts them where they are. */
  private place(found: Found[], since: Changes) {
    const moved = found
      .map((f) => ({ was: f.from, f: { ...f, from: since.mapPos(f.from, -1), to: since.mapPos(f.to, 1) } }))
      .filter(({ f }) => SLIDER.test(this.view.state.sliceDoc(Math.max(0, f.from - 40), f.from)));
    this.placing = true;
    try {
      this.view.dispatch({ effects: this.page.setSliderWidgets.of(moved.map(({ f }) => f)) });
    } finally {
      this.placing = false;
    }
    this.widgets().forEach(({ widget, at }) => {
      const origin = moved.find(({ f }) => f.from === at);
      if (!origin) return;
      widget.originalFrom = origin.was;
      if (widget.slider) widget.slider.originalFrom = origin.was;
      const text = this.numberAt(at);
      if (text) this.told(widget, text);
    });
  }

  /** Strudel's control of a slider with a negative number has the wrong range, and no value. */
  private mend(slider: OneSlider) {
    const { widget, min, max, step, text } = slider;
    if (widget.min === min && widget.max === max && widget.value !== undefined) return;
    Object.assign(widget, { min, max });
    if (widget.slider) widget.slider.step = step ?? Math.abs(max - min) / 1000;
    if (text) this.told(widget, text);
    this.set(slider, slider.value);
  }
}
