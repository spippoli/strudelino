# Patterns reach the Device through an output, `.lino()`

The Library is called Strudelino, like the firmware. A pattern plays on the Device by ending with `.lino()`, the way
Strudel's `.midi()` works, so Device and browser sounds can be mixed line by line. `all(lino)` sends a whole song with
one line. Everything else uses Strudel's own controls, and our few extras are plain names such as `.fuzz(.7)`.

The Library chooses the Part, from the line's label or else from its sound. `.lino(2)` picks one of the four synth Parts
by hand, and drums always use their own.

## Considered Options

- **The Device as a sound bank**, `.bank('lino')`: looks like any Strudel sound, but takes over `.bank()`, which we need
  to choose a Kit.
- **Only `all(lino)`**: the shortest, but no line can stay in the browser, and labels do not reach the Library.
- **Prefixed extras**, `.lino_fuzz(.7)` or `.lino({ fuzz: .7 })`: no clash if Strudel adds the same name, but longer. The
  Library checks for clashes at load instead.
- **Keys as a pattern**, like Strudel's `midikeys()`: every key press would go through the browser, with its delay.
- **A sound name of our own for FM**: existing patterns that use `fm` would not reach the FM Engine.

## Consequences

- A control the Device does not have is ignored with one message per name at each evaluation, and the note still plays.
- `.keys()` makes a line a sound for the Device's keys only: the line itself is silent. Without it the keys still play a
  Part already in use.
- Any note with `fm` goes to the FM Engine. Its carrier is a sine, so `s("sawtooth").fm(2)` sounds different from
  Strudel, and the Library says so.
- `.bank()` chooses a Kit: `techno` (the default), `trance`, `garage` or `punk`. Other bank names are ignored.
- Two `$:` lines with the same sound share a Part until one gets a label or a Part number.
- The address that loads the Library carries an exact version, so a shared pattern keeps working as written but never
  receives fixes.
