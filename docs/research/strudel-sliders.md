# How a library can move a slider on strudel.cc

Research for [issue #3](https://github.com/spippoli/strudelino/issues/3). Checked on 2026-12-19.

## Summary

**Yes, very likely: external code can change a `slider()` so that its value, the on-screen control and the number in the code agree.** The logic worked in Node with Strudel's own modules. It has not been tried in a browser yet.

- The main REPL puts its editor on `window.strudelMirror`, and Strudel copies `sliderPlugin` and `sliderValues` to `globalThis`. Together they give every slider in the running code, in order, with its current position.
- **Recommended route:** for each knob step, make one editor change to the number, kept out of the undo history, and update the control and `sliderValues` in the same call.
- **Fallback 1:** set the value of the on-screen `<input>` and dispatch an `input` event. Strudel's own handler then updates everything. It is the simplest route and depends on the fewest internals, but it fills the undo history and has bugs (section 3).
- **Fallback 2:** a function of the Library's own, such as `knob('cut', 500, 100, 2000)`. It needs no editor access and survives any edit, but the number in the code does not follow the knob.
- The `cm-slider` message alone is not enough: it changes only the value, and the next evaluation undoes it.

| Route | Value | Control | Number in code | Survives re-evaluation | Undo history | Slider scrolled out of view | Risk of breaking |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Own editor change** (recommended) | yes | yes | yes | yes | untouched | works | medium: 3 globals, 2 widget fields |
| **`input` event on the control** (fallback 1) | yes | yes | yes | yes | filled quickly | may have no control to act on | low to medium: 1 CSS class |
| `cm-slider` message | yes | no | no | no | untouched | works | medium: id format |
| Write to `sliderValues[id]` | yes | no | no | no | untouched | works | medium: id format |
| `updateSliderWidgets()` | no | redrawn | no | no | untouched | works | medium, and it breaks ids after an edit |
| **Library's own function** (fallback 2) | yes | only if the Library draws one | no | yes | untouched | works | low: `ref` only |

Two limits apply to every route:

- The new value is heard from the next events that Strudel queries. Notes already queued or sounding do not change.
- Sliders with a negative minimum are broken in Strudel itself (section 1).

## Evidence and labels

- **[read]**: read in source or official documentation, not executed.
- **[run]**: executed in Node 24 with Strudel's transpiler, `repl()`, `slider.mjs`, CodeMirror state and undo history. The editor view and the DOM were small stubs, so layout, rendering and browser rounding were not covered.
- **[live]**: read in the bundles served by <https://strudel.cc>. They were not executed.
- **[to test in a browser]**: not established.

Strudel references are to commit [`226316f`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e) (`main` on 2026-12-19), with CodeMirror view 6.44.2. The live bundles are dated 2026-12-16. The slider widget, its message handler, the slider transpiler plugin, the list of `@strudel/codemirror` exports and `window.strudelMirror` match that source. [live]

Loading external code is covered by [earlier research](https://github.com/spippoli/fm-strudel/blob/research/extending-strudel-cc/docs/research/extending-strudel-cc.md).

## 1. How sliders work

**Ids.** The transpiler turns `slider(500,100,2000)` into `sliderWithID('slider_19', 500, 100, 2000)`. The number is the position of the first argument in the code at evaluation time (`packages/transpiler/plugin-widgets.mjs:36-80`). [run]

- **Editing without evaluating**: the id does not change. The position of the control follows the edit, so moving it still writes to the right place. [run]
- **Evaluating again**: ids are recalculated. When `500` became `1500`, the next slider went from `slider_47` to `slider_48`. Old ids stay in `sliderValues`. [run]
- **Consequence**: an id is valid only until the next evaluation. Never store one in a Binding.

**Value.** `sliderWithID` copies the number from the code into `sliderValues[id]` at every evaluation, and the pattern reads that object when it is queried (`packages/codemirror/slider.mjs:133-136`). Changing the number in the code is therefore what makes a value survive. [run]

**Control.** After each evaluation, all slider controls are discarded and recreated (`packages/codemirror/codemirror.mjs:215-221`, `slider.mjs:103-106`). [read] Stored DOM elements go stale too.

**Ranges.** The transpiler reads the range only from plain number literals (`plugin-widgets.mjs:44-50`). [run]

| Code | What the control gets |
| --- | --- |
| `slider(500,100,2000,1)` | correct |
| `slider(5,-10,10)` | minimum 0 instead of -10 |
| `slider(-5,-10,10)` | minimum 0 and no initial value; Strudel's handler throws when it is moved |
| `slider(x,0,1+1)` | maximum 1 instead of 2, no initial value |

The running code still receives the right arguments. The Library can get them by wrapping `globalThis.sliderWithID`, which is called with `(id, value, min, max, step)`. [run] The wrapper must be in place before the first `slider()` runs, so the import line has to come first.

## 2. Reaching the editor and listing sliders

- `window.strudelMirror` is the page's `StrudelMirror`, and `.editor` is its CodeMirror view (`website/src/repl/useReplContext.jsx:142`). [read] [live] It is set only in the main REPL, not in the small editors in the documentation pages. [read]
- `@strudel/codemirror` is one of the packages copied to `globalThis` (`website/src/repl/util.mjs:92`, `:115`). `globalThis.sliderValues` is the same object Strudel uses, not a copy. [run] [live]
- CodeMirror's own classes are not global, but they can be reached: `view.state.update({}).constructor` is `Transaction`. [run]

| Source of the list | Order | Position | Range | After an edit |
| --- | --- | --- | --- | --- |
| `editor.plugin(sliderPlugin).decorations` | code order | current | as the control got it | kept up to date |
| `strudelMirror.repl.state.sliders` | code order | at evaluation | as the control got it | out of date |
| `document.querySelectorAll('.cm-slider input')` | code order | `el.from` | `el.min`, `el.max`, `el.step` | only rendered sliders |

The first is the best source. [run] Its details:

- It includes sliders in muted patterns (`_$:`), because the transpiler does not look at muting. [read]
- It is empty before the first evaluation, and after the whole text is replaced (for example, when another pattern is opened) until the next one. [run]
- A slider whose code is deleted leaves the list. [run]

**Which control a slider feeds.** Strudel does not record it. Walking back from the slider through the unclosed brackets gives the enclosing calls: `lpf` for `.lpf(slider(500))`, and `range` then `lpf` for `.lpf(sine.range(100, slider(500)))`. [run] It finds nothing useful for `const cut = slider(500)`, and brackets inside strings or comments would confuse this simple version. It is good enough for a label on the Device, not as a key that must be right.

**Knowing when the code was evaluated.** There is no public event. Reading the list again on each knob step avoids the need for one. To refresh the Device's screen, `strudelMirror.widgets` is replaced by a new array on every evaluation (`codemirror.mjs:218`). [read] The `strudel.log` event with `[eval] code updated` is sent *before* the controls are updated (`packages/core/repl.mjs:311`). [read]

## 3. The routes

### `cm-slider` message

`postMessage({type: 'cm-slider', id, value})` set the value to 900 while the code and the control stayed at 500. Evaluating again restored 500. [run] Writing `sliderValues[id] = value` does the same without the message.

### `input` event on the control

```js
el.value = '1500';
el.dispatchEvent(new Event('input'));
```

Strudel's handler changes the code and posts the message (`slider.mjs:43-54`). Value, control and code agreed, also after evaluating again. [run] The browser clamps and rounds `el.value` to the control's range and step ([HTML specification](https://html.spec.whatwg.org/multipage/input.html#range-state-(type=range))). [read]

Problems, all of which also affect a user dragging with the mouse:

- **Undo.** See section 4.
- **Hand-typed numbers.** The handler replaces as many characters as the previous value had. After typing `12345` over `500` without evaluating, moving the slider to 700 produced `70045`. [run]
- **Rebuilt controls.** CodeMirror renders only the visible part of the document plus a margin ([guide](https://codemirror.net/docs/guide/#viewport)). When a control was built again from the same widget, it showed the value from the last evaluation, and the next move wrote `16000` instead of `1600`; with text typed earlier in the code it wrote inside the word `slider`. [run] That scrolling away and back triggers this is inferred from CodeMirror's source. [to test in a browser]
- **Negative initial values** throw. [run]

### Own editor change (recommended)

The Library finds the number itself, replaces it, and updates the control and the value. This avoids the four problems above. [run]

```js
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?=\s*[,)])/i;

// Live list of sliders in code order. Read it again for every knob step.
export function sliders() {
  const view = globalThis.strudelMirror?.editor;
  const plugin = globalThis.sliderPlugin && view?.plugin(globalThis.sliderPlugin);
  const found = [];
  for (const it = plugin?.decorations.iter(); it?.value; it.next()) {
    found.push({ view, from: it.from, widget: it.value.widget });
  }
  return found;
}

// Returns false if the code at the slider is no longer a plain number.
export function setSlider({ view, from, widget }, value) {
  const id = `slider_${widget.originalFrom}`;
  const old = NUMBER.exec(view.state.sliceDoc(from, from + 40));
  if (!old || !(id in globalThis.sliderValues)) return false;

  const text = String(Number(value.toFixed(6))); // the caller clamps and rounds to the step
  widget.value = text; // used if CodeMirror rebuilds the control
  if (widget.slider) {
    widget.slider.value = text;
    widget.slider.originalValue = text; // Strudel's own drag handler uses its length
  }
  const { addToHistory } = view.state.update({}).constructor; // Transaction
  view.dispatch({
    changes: { from, to: from + old[0].length, insert: text },
    annotations: addToHistory.of(false),
  });
  for (const s of sliders()) s.widget.from = s.from;
  globalThis.sliderValues[id] = Number(text);
  return true;
}

// KNOB 2, one step clockwise:
// const s = sliders()[1];
// setSlider(s, clamp(current + step, s.widget.min, s.widget.max));
```

This exact code ran 300 changes alternating between two sliders. Value, control and number agreed, the undo history stayed empty, and mouse moves still worked afterwards, including on a rebuilt control. It refused `slider(x, …)` and `slider(2*3, …)`. [run]

- **Read the current value from `sliderValues[id]`**, and keep fractional knob movement in the Library, because the stored value is rounded.
- **Negative ranges**: the number and the value work. [run] The control keeps its wrong range unless the Library corrects `widget.slider.min` and `max` from the arguments seen by a wrapped `sliderWithID`. [to test in a browser]
- **Variables and expressions**: there is no number to rewrite. Either refuse them, or change only the value and accept that evaluation resets it.

## 4. Side effects of rapid changes

- **Undo history.** CodeMirror joins adjacent changes less than 500 ms apart into one undo step. Fifty quick moves of *one* slider took one step. With *two* sliders moved alternately, 300 changes filled the history (111 steps kept) and the user's earlier typing could no longer be undone. [run] Two hands on two knobs would do this. `addToHistory: false` avoids it.
- **Undo does not move the slider back.** After undoing a move made with `input`, the code said 500 while the control and the value stayed at 649, until the next evaluation. [run]
- **Cursor.** It moves along with the text. If it is inside or right next to the number being rewritten, it shifts within it. [run]
- **Evaluation.** None of the routes evaluates the code. The REPL does mark it as changed, and the address bar keeps the old number until the next evaluation (`useReplContext.jsx:106-119`). [read]
- **Rendering cost.** Each change updates the editor and the REPL's React state (`codemirror.mjs:243-248`, `useReplContext.jsx:97-99`). [read] The cost was not measured. Combine knob steps and write at most once per animation frame; if that is still heavy, write to `sliderValues` at once and to the code less often.
- **Delay.** The scheduler runs every 0.1 s and looks ahead by at least as much (`packages/core/zyklus.mjs:21-37`). [read] A value moved by a knob reaches the sound with that delay, and only at the next event. For a knob to change a *held* note, the Device has to apply it itself.

## 5. What a function of the Library could do

```js
const values = {};
globalThis.knob = (name, value) => {
  values[name] ??= value;
  return ref(() => values[name]);
};
// s('bd').lpf(knob('cut', 500))
```

The value follows `values.cut` and survives evaluation, because the key is a name and not a position. [run] Names also make Bindings independent of code order. The cost is that the number in the code becomes only a starting value, so a shared pattern does not contain the sound heard. Names need single quotes; double quotes become mini-notation.

Ways to show something in the editor:

- **Widget block**: `registerWidget('_name', fn)` and `setWidget(id, element)` are global. They add a method such as `._name()` that shows any DOM element below the code (`packages/codemirror/widget.mjs:83-92`). A method registered after page load was recognised by the transpiler. [run] How it looks is [to test in a browser].
- **Strudel's slider control**: passing a slider description to `updateSliderWidgets()` attached a working control to the number inside `knob('cut',500,…)`, and moving it changed that number. [run] However, each evaluation removes it, the call replaces *all* sliders, and the Library must find the position itself. Not recommended.
- A display on the Device needs none of this.

## 6. How likely each route is to break

None of these names is a documented, stable interface.

- **The slider code has already changed once.** From 2026-01-25 (`70be560a`) to 2026-10-15 (`d3325a2f`), `main` had "block-based evaluation", in which slider ids were `from:to` (for example `19:22`) instead of `slider_19`. It was then reverted. [read] The change could return.
- During that period the `input` route needed no change: class, element and handler stayed the same. The plugin list also still existed. The sketch above would have failed its id check and returned `false`. [read]
- Apart from the block-based change, commits to `slider.mjs` since 2024 concern documentation and moved or renamed code, judging by their titles. [read]

What the Library should do:

1. At load, check `strudelMirror.editor`, `sliderPlugin` and `sliderValues`.
2. Try the recommended route. If an id is unknown, use the `input` event.
3. If there is no control either, say so clearly and suggest the Library's own function.
4. Test against [hot.strudel.cc](https://hot.strudel.cc/), which is rebuilt on every merge into `main` (`CONTRIBUTING.md:144`).

## To test in a browser (for issue #5)

1. The sketch on the live site: value, control and number agree in Chrome and Edge.
2. Feel and smoothness while a pattern plays, with one and two knobs, and with a long pattern. Check for audio dropouts.
3. Sliders scrolled out of view and back, both with the sketch and with a plain mouse move.
4. Turning a knob while typing, with text selected, during an evaluation, and while dragging the same slider.
5. Negative ranges: what the control shows, and whether it can be corrected.
6. Rounding: the text produced by the `input` route for steps such as 0.01, compared with the sketch.
7. How it feels that code changed by a knob cannot be undone.
8. Vim and Emacs key bindings, where undo may behave differently.
9. The look of a `registerWidget` block, if the Library's own function is chosen.

## Not established

- Anything that depends on a real browser: the list above.
- The real cost of a knob step, and the total delay from knob to sound.
- The date when `window.strudelMirror` was introduced. A Strudel [release note](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/website/src/content/blog/release-1.1.0-bananensplit.mdx) for 1.1.0 lists access to it as a feature, which suggests it is intentional, but it is not documented as stable.
- Whether the block-based evaluation will come back.
