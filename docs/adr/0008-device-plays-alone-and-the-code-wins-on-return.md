# The Device stays playable without Strudel, and the code wins when it returns

Without Strudel, the knobs control the last sound of the Part chosen with PRESETS, through a fixed set of controls, and
the keys keep playing it. When the page returns and the code is evaluated, the code's values replace whatever was changed
on the Device. Nothing is written back into the code and nothing is saved to flash, so there is never a second version of
a sound to reconcile.

The Device treats the page as gone at once when the cable is pulled or the page says goodbye, and otherwise after
5 seconds without a sign of life. This changes what the controls do, never the sound.

The Library connects by itself at the first evaluation and after every interruption. The pattern never waits for the
Device: lines that play on it stay silent until it is ready, then join in time.

## Considered Options

- **Knobs keep the last sliders seen**: familiar, but the Device does not know what a slider does to the sound.
- **Saving the last sounds**: they would survive power-off, but a save briefly silences the audio and acts like a stored
  preset, which is out of scope.
- **Waiting for the MIDI permission before playing**: nothing is missed, but a shared pattern would not start for someone
  without an FM-1.
- **Playing in the browser while the Device is away**: no silence, but a different sound, and ADR 0002 already chose
  silence over a substitute.

## Consequences

- At power-on every synth Part is a `sawtooth` with the default filter. Changes last while the Device is on, also on
  battery with the cable pulled.
- After a page reload, PLAY and SAVE do nothing in the page until the code is evaluated there, because the code is what
  loads the Library.
- Parts the code does not use keep their changed sound. The octave and the chosen Part stay too.
- Notes missed while the Device was away are not played later.
- Strudel's log is easy to miss, so whatever leaves the Device silent also shows a small notice in the page.
- Browsers slow the timers of hidden tabs, so the sign of life does not use them: the Device asks every second and the
  page answers at once. In Chrome on Linux a hidden tab was never silent for more than 1.1 s, against about a minute
  with a page timer. A page blocked for 4 s was silent for about 4.5 s, so a limit much below 5 s would be too short.
- A crashed page cannot say goodbye, so only the 5 seconds notice it.
- After a pulled cable or a restart the page finds the Device again without a reload. The Library must then synchronise
  the shared clock anew, because a restarted Device counts from zero.
