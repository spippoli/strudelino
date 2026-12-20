# Knobs drive Strudel's own sliders, and a Binding follows its slider

KNOB 1-4 move the standard `slider()` of the unmodified strudel.cc, and the number in the code follows live. The
Library edits that number through the page's own editor and updates the control and the value in the same call. This
relies on Strudel internals that may change, but a shared pattern then contains the sound that was heard, and its
sliders are Strudel's own for everyone. Lines sent to the Device are silent without one (ADR 0008). A prototype on the
live site confirmed that it works and feels right.

A Binding belongs to a slider, not to a place in the order: editing or evaluating the code does not move a knob to
another slider. New sliders take the first free knob.

## Considered Options

- **A function of the Library's own**, such as `knob('cut', 500)`: survives any edit, but the number in the code stays
  behind the sound. Kept as the fallback if Strudel's internals change.
- **An `input` event on the on-screen control**: needs fewer internals, but fills the undo history and can corrupt a
  number typed by hand.
- **Binding by order**: easier to predict from the code alone, but adding a slider above the others moves every knob.

## Consequences

- Slider ids change at every evaluation, so a Binding must be tracked through the editor's current positions.
- Each turn of a knob is one Ctrl+Z step, and undoing it also restores the value and the control.
- The Library must check for the internals it needs at load and say clearly when they are missing.
