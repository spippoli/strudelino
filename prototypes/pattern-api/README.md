# PROTOTYPE: what you write to play the Device from a pattern

Throwaway code for [Shape the pattern API and name the Library](https://github.com/spippoli/strudelino/issues/10).
Question: which of three ways of writing feels right?

    python3 prototypes/pattern-api/serve.py

Open <http://localhost:8124/>. It shows six patterns in three variants, side by side. Each link opens strudel.cc with
the pattern: press play, and allow local network access if Chrome asks.

The Device is fake. A panel shows what each Part would receive, and the browser plays instead so that there is
something to hear. No MIDI is opened and no FM-1 is needed. The sound is Strudel's, not ours.

"lino" is a placeholder name. So are the 4 Parts, the list of sounds and controls, `fuzz` and `drift`.

| | A | B | C |
|---|---|---|---|
| Reaching the Device | `.lino()` on a pattern | `all(lino)` once | `.bank("lino")` or `s("lino_sawtooth")` |
| Part | `.lino(2)`, or chosen by the Library from the label or sound | chosen by the Library from the sound | `.part(2)`, or chosen from the sound |
| Control without a Strudel name | `.lino({ fuzz: .7 })` | `.fuzz(.7)` | `.lino_fuzz(.7)` |
| Sound the Device does not have | silent, one message | plays in the browser | Strudel's own "not found" error |
| Control the Device does not have | ignored, one message | ignored, one message | the note stops, with an error |
| Device keys | `linokeys()`, like `midikeys()` | `.keys()`: the keys play this pattern's sound on the Device | `held()`: the held chord, as a pattern |

The rows are independent: the final API can take each from a different column.

## Files

- `lino.js`: the module strudel.cc loads, with all three variants and the fake Device.
- `patterns.mjs`: the patterns, shared by the page and the tests.
- `test-node.mjs`: runs them with Strudel's own packages in Node, with stubs for clock and audio.
- `test-live.mjs`: runs them on the live strudel.cc in a separate, muted, headless Chrome.

To run the tests, get Strudel's source and `playwright-core` outside this folder, and keep `serve.py` running:

    node test-node.mjs <path to a strudel checkout with dependencies installed>
    node test-live.mjs <path to node_modules/playwright-core>

## Known limits

- Pressing Ctrl+Enter again while `lino.js` is still downloading doubles the `$:` blocks until the next evaluation.
  Strudel does this with any `await` in the code.
- Right after play, the first events can land on the wrong Part: Strudel exposes the new pattern slightly after it
  starts. The real Library must find another way.
- Parts are planned by looking 8 cycles ahead, so a sound that appears later goes to Part 1.
- A key press in C is heard only at the next step of the arpeggio.
- Values are shown as written. Nothing is converted to Device units.
