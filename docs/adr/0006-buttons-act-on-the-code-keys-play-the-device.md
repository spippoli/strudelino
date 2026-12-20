# Buttons act on the Strudel code, while keys play the Device directly

While Strudel is connected, the Device's buttons work on the code in the page and its keys play the Device itself. The
top six buttons mute the first six Blocks by writing `_` before their labels, so what is heard stays visible in the
code. PLAY plays and stops, SAVE evaluates, and ALGORITHM undoes and redoes. Keys sound at once on one Part, chosen
with PRESETS, and no pattern receives them.

The screen always shows the same four rows, one for each knob: name, Block and value. It is the cheapest layout to draw
and the only proposal without small text.

This ignores most of the names printed on the panel. FX, SEL, ENV, LFO, EDIT and GLO describe a synth edited through
menus, which this is not. Muting was judged the more useful gesture when playing live.

## Considered Options

- **A mixer screen**: shows every Block's state, but uses smaller text and costs more to draw. The button lights already
  show it.
- **Buttons defined in the code**: more flexible, but every pattern would work differently. It can be added later.
- **Muting on the Device only**: would not evaluate the code, but the code would no longer say what is heard, and Blocks
  that play in the browser could not be muted.
- **Refusing to mute while edits are waiting**: safer for unfinished code, but a button that does nothing is worse live.

## Consequences

- Muting evaluates the code, including unfinished edits. If they contain a mistake, the Library takes the `_` back and
  the music goes on unchanged.
- Mute buttons follow the order of the code, so adding a Block above the others shifts them. Knobs do not shift
  (ADR 0001).
- Undo also takes back typing, not only knob turns.
- PLAY needs one mouse click on the page first, because Strudel starts its audio that way.
- Every stop releases all notes, including those hanging from stock `.midi()`. Without the Library, that is all PLAY does.
- MASTER changes the Device's output, not the USB recording.
- These actions rely on page internals, like the sliders in ADR 0001, and need the same check at load.
