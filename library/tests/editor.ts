// SPDX-License-Identifier: AGPL-3.0-or-later
// strudel.cc's editor without a browser: CodeMirror's own text, history and changes, and a stand-in for what Strudel
// adds to them for slider(). What the real page does is checked by live-knobs.test.ts.
import { history, redo, undo } from '@codemirror/commands';
import { EditorState, StateEffect, Transaction, type TransactionSpec } from '@codemirror/state';
import { EditorView, type ViewUpdate } from '@codemirror/view';

interface Found {
  from: number;
  to: number;
  value?: string;
  min: number;
  max: number;
  step?: number;
}

/** The editor's setting and its messages, with no page: what sliders.ts uses of EditorView. */
class View {
  static updateListener = EditorView.updateListener;
  state: EditorState;
  placed: { widget: any; from: number }[] = [];
  /** the browser's Undo and Redo, as CodeMirror's history takes them */
  contentDOM = { dispatchEvent: ({ type, inputType }: InputEvent) => {
    if (type === 'beforeinput') (({ historyUndo: undo, historyRedo: redo }) as Record<string, typeof undo>)[inputType]?.(this as never);
    return true;
  } };
  private readonly effect;

  constructor(effect: ReturnType<typeof StateEffect.define<Found[]>>) {
    this.effect = effect;
    this.state = EditorState.create({ extensions: [history()] });
  }
  plugin() {
    let i = 0;
    const { placed } = this;
    return { decorations: { iter: () => ({
      get value() { return placed[i] ? { widget: placed[i]!.widget } : null; },
      get from() { return placed[i]!.from; },
      next: () => void i++,
    }) } };
  }
  dispatch = (spec: TransactionSpec | Transaction) => {
    const tr = spec instanceof Transaction ? spec : this.state.update(spec);
    const startState = this.state;
    this.state = tr.state;
    if (tr.docChanged) {
      // as Decoration.widget maps with side 0: it goes when the text on both its sides does
      this.placed = this.placed.flatMap(({ widget, from }) => {
        let gone = false;
        tr.changes.iterChangedRanges((a, b) => (gone ||= a < from && b > from));
        const now = tr.changes.mapPos(from, -1);
        if (gone) return [];
        widget.slider.from = now;
        return [{ widget, from: now }];
      });
    }
    for (const e of tr.effects) if (e.is(this.effect)) this.placed = e.value.map((f) => ({ widget: widget(f), from: f.from }));
    const update = { docChanged: tr.docChanged, changes: tr.changes, transactions: [tr], startState, state: this.state } as unknown as ViewUpdate;
    for (const listener of this.state.facet(EditorView.updateListener)) listener(update);
  };
}

/** As Strudel's SliderWidget, with its control already drawn. */
const widget = ({ value, min, max, from, to, step }: Found) => ({
  value, min, max, from, to, step, originalFrom: from,
  slider: { min, max, step: step ?? (max - min) / 1000, value: value as unknown, originalValue: value, from, originalFrom: from },
});

interface Hap {
  value: unknown;
  context: object;
  setContext(context: object): Hap;
}
const hap = (value: unknown, context: object): Hap => ({ value, context, setContext: (c) => hap(value, c) });

/** The pattern that a slider is: `hap()` is the note that it gives now. */
export class Slid {
  private readonly value: () => unknown;
  private readonly change: (hap: Hap) => Hap;
  constructor(value: () => unknown, change: (hap: Hap) => Hap = (h) => h) {
    this.value = value;
    this.change = change;
  }
  withHap(change: (hap: Hap) => Hap) {
    return new Slid(this.value, (h) => change(this.change(h)));
  }
  hap = () => this.change(hap(this.value(), { locations: [] }));
}

class InputEvent {
  readonly type: string;
  declare inputType: string;
  constructor(type: string, init: object) {
    this.type = type;
    Object.assign(this, init);
  }
}

/** What of the page the sliders need, and what the user does there. */
export function editorPage() {
  const setSliderWidgets = StateEffect.define<Found[]>();
  const sliderValues: Record<string, unknown> = {};
  const view = new View(setSliderWidgets);
  const state = { activeCode: undefined as string | undefined };
  const page = {
    sliderPlugin: {}, sliderValues, setSliderWidgets, InputEvent,
    sliderWithID: (id: string, value: unknown) => {
      sliderValues[id] = value;
      return new Slid(() => sliderValues[id]);
    },
    strudelMirror: { editor: view, repl: { state } },
  };
  const code = () => view.state.doc.toString();
  let slid: Slid[] = [];
  return {
    page: page as typeof page & Record<string, any>,
    view,
    code,
    /** replaces the code between two places as if typed */
    type: (from: number, to: number, insert: string) => view.dispatch({ changes: { from, to, insert }, userEvent: 'input.type' }),
    undo: () => undo(view as never),
    redo: () => redo(view as never),
    /** the code runs, and gives its sliders their values: the first half of an evaluation */
    run(text = code()) {
      slid = parse(text).map(([f, args]) => page.sliderWithID(`slider_${f.from}`, ...(args as [unknown])));
      return text;
    },
    /** what Strudel attaches to a note that is made with all the sliders of the code that ran */
    context: () => Object.assign({}, ...slid.map((pattern) => pattern.hap().context)) as object,
    /** the editor gets the sliders of the code that ran: the second half */
    show(text: string) {
      state.activeCode = text;
      view.dispatch({ effects: setSliderWidgets.of(parse(text).map(([f]) => f)) });
    },
    /** the mouse moves a slider's control */
    drag(k: number, value: string) {
      const { slider, originalFrom } = view.placed[k]!.widget;
      const to = slider.from + slider.originalValue.length;
      slider.originalValue = slider.value = value;
      view.dispatch({ changes: { from: slider.from, to, insert: value } });
      sliderValues[`slider_${originalFrom}`] = Number(value);
    },
    /** what the patterns get from each slider in the editor */
    values: () => view.placed.map(({ widget }) => sliderValues[`slider_${widget.originalFrom}`]),
    controls: () => view.placed.map(({ widget }) => widget.slider),
  };
}

/** The sliders of a code as Strudel's transpiler finds them, and the arguments that slider() gets. `v` is 700. */
function parse(text: string): [Found, unknown[]][] {
  const code = text.replace(/\/\/.*/g, (comment) => ' '.repeat(comment.length));
  return [...code.matchAll(/\bslider\s*\(([^()]*)\)/g)].map((m) => {
    const raw = m[1]!.split(',');
    const from = m.index + m[0].indexOf('(') + 1 + (raw[0]!.length - raw[0]!.trimStart().length);
    const args = raw.map((a) => Function('v', `return (${a.trim() || 'undefined'})`)(700));
    const plain = raw.map((a) => (/^(\d+\.?\d*|\.\d+)$/.test(a.trim()) ? a.trim() : undefined));
    const number = (i: number) => (plain[i] === undefined ? undefined : Number(plain[i]));
    return [{ from, to: from + raw[0]!.trim().length, value: plain[0], min: number(1) ?? 0, max: number(2) ?? 1, step: number(3) }, args];
  });
}
