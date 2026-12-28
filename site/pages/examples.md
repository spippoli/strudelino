<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# Examples

Short patterns to play, change and take apart. They are [CC0](/examples/LICENSE.txt): use them as you like, without asking or naming anyone.

{{if library}}
{{if firmware}}

You need an FM-1 with [the firmware](/install/), and Chrome or Edge on a computer.

{{else}}

**The firmware is not published yet.** Without it the FM-1 stays silent, and you hear only what plays in the browser.

{{end}}

**Open in Strudel**, click in the code and press Ctrl+Enter. If Chrome asks whether strudel.cc may use your MIDI devices, allow it. Ctrl+. stops the music.

{{else}}

**There are no links to open them yet.** The line of code that connects Strudel to the FM-1 is not published, and without it these patterns do not play. When it is, each one will have the line and a link that opens it in Strudel. Until then, the code is here to read.

{{end}}

## Small ones

### First note

{{example first-note}}

Four chords, one note at a time, on the FM-1. Change a letter or a number and press Ctrl+Enter again: the music goes on with your change.

`.lino()` at the end is what sends a pattern to the FM-1.

### Four knobs

{{example knobs}}

The FM-1's knobs turn the four `slider()`s, from top to bottom. The number in the code moves, and the sound with it.

| Turn | It moves | You hear |
|---|---|---|
| KNOB 1 | `lpf` | the bass gets darker, or brighter |
| KNOB 2 | `lpq` | how much its filter rings |
| KNOB 3 | `distort` | how rough it is |
| KNOB 4 | `delay` | how loud its echoes are |

The FM-1's screen shows the same four names and numbers. Ctrl+Z in the code takes back a turn.

### Play the keys

{{example keys}}

Chords, bass and drums play by themselves. The FM-1's keys are yours: they play the sound of `lead`, because that line ends with `.keys()`. By itself it plays nothing.

The white keys all fit. Hold one, or a few together. OCT- and OCT+ move the keys by an octave.

### Together

{{example together}}

The FM-1 has no piano. Strudel has a recorded one, so that line has no `.lino()` and plays in the browser. Bass and drums play on the FM-1, in time with it.

The piano comes out of the computer and the rest out of the FM-1, so listen to both. The first chord can be missing, while the browser downloads the piano.
