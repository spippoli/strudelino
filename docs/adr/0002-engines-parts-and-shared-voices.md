# Three Engines and five Parts share one voice budget, counted by cost

The first release has three Engines: Synth, Drums and FM. There are five Parts: one for drums and four for synths, where
a synth Part plays the Synth or the FM Engine. All Parts draw voices from one budget of processor time instead of a
fixed number each, because a voice costs from 1.3 to 17.5 % of a core. In a simulation on published patterns with
the costs measured on the FM-1, this cut far fewer held notes than fixed voices per Part, without overloading the
Device.

Supersaws are stereo on units with two working cores and mono on the others. A sound the Device does not have is
silent, and the Library says so once per name at each evaluation.

## Considered Options

- **Fixed voices per Part**: easier to predict, but on one core 15 % of notes were cut while held, against 0.7 % with the
  shared budget (published synth patterns).
- **A shared pool with a fixed count**: either too small for saws or overloaded by supersaws.
- **FM as a control of the Synth Engine**: less work, and FM is rare in published patterns. The user wants it as an
  Engine of its own.
- **Six synth Parts**: four already cover about 90 % of the published patterns.
- **A similar sound in place of `gm_*` and piano, or playing them in the browser**: more patterns would sound complete,
  but not as written, or not from the Device.

## Consequences

- When the budget runs out, a new note still plays. It takes the quietest released voice, then the oldest voice of the
  Part that uses most. The voice taken fades out in the 3 ms before the new note, not under it, so that the budget holds
  meanwhile too. A note that comes too late for that starts up to 3 ms later, or a few ms more
  in the rare case that all 48 voices sound or fade.
- Each drum sound has one voice: a new hit cuts the previous one, and `hh` always cuts `oh`, even without Strudel's `cut`.
- More than half of the published patterns use `gm_*` or piano and will play only in part. Documentation must say so.
- The same pattern sounds narrower on a unit without a usable second core. On one core, dense patterns lose notes.
- With two cores a voice belongs to one of them, the one with more room when it starts. The fuzzes are shared out when all the
  voices are ready, and both cores are charged for the one that runs more of them, as they wait for each other.
- When the second core fails, the first renders its share again: that block is whole, but on a very busy Device it can end late.
- The ceiling is what the budget plans. When the work takes longer, each core drops its weakest voice before 90 % of the block has
  gone, by the same rule as for a new note.
- The load ceiling is 75 % of a core. On the FM-1, on 2026-12-25, blocks were late with it, as the table of costs was partly
  estimated and too low. With the measured costs, the same day, no block was late in the same songs, with the guard of late
  blocks or without.
