<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# Examples

Short patterns to play, change and take apart. They are [CC0](/examples/LICENSE.txt): use them as you like, without asking or naming anyone. What each word in them does is in [the Reference](/reference/), and what the knobs, keys and buttons do in [Play](/play/).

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

The keys of the lower row all fit. Hold one, or a few together. OCT- and OCT+ move the keys by an octave.

### Together

{{example together}}

The FM-1 has no piano. Strudel has a recorded one, so that line has no `.lino()` and plays in the browser. It is the [Salamander Grand Piano](https://archive.org/details/SalamanderGrandPianoV3) by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Bass and drums play on the FM-1, in time with it.

The piano comes out of the computer and the rest out of the FM-1, so listen to both. The first chord can be missing, while the browser downloads the piano.

## Four short songs

One for each of the FM-1's four drum kits. Each lasts 32 bars, about a minute, changes on the way, and goes round again.

The buttons FX, SEL, ENV, LFO, EDIT and GLO [mute](/play/#mutes) the Blocks of a song, such as `bass:`, in the order of the code. Take one away for a few bars, then bring it back. The knobs turn the `slider()`s.

### Techno

{{example techno}}

One chord with long echoes, over a bass that never plays on the beat. From bar 9 an acid line comes in and opens a little more each time. FX takes the kick away.

| Turn | It moves | You hear |
|---|---|---|
| KNOB 1 | `lpf` | the bass, from a rumble to a growl |
| KNOB 2 | `lpf` | the chord, from far away to in your face |
| KNOB 3 | `delay` | how loud the chord's echoes are |
| KNOB 4 | `lpf` | how much the acid line screams |

### Trance

{{example trance}}

Eight chords, first only as an arpeggio, then cut into a rhythm. In the middle the drums stop and the melody comes in, and then all of it plays together.

| Turn | It moves | You hear |
|---|---|---|
| KNOB 1 | `lpf` | the bass gets darker, or brighter |
| KNOB 2 | `fm` | the arpeggio, from water to glass |
| KNOB 3 | `lpf` | the chords open |
| KNOB 4 | `delay` | how loud the melody's echoes are |

### Garage

{{example garage}}

The kick leaves out half of its beats, and `swingBy` makes everything limp a little. The bass answers the organ. The last four bars have a kick on every beat.

| Turn | It moves | You hear |
|---|---|---|
| KNOB 1 | `lpf` | the bass, from a hum to a growl |
| KNOB 2 | `fm` | the organ, from a flute to a bell |
| KNOB 3 | `bpf` | the lead changes its vowel |
| KNOB 4 | `delay` | how loud the lead's echoes are |

### Synth punk

{{example punk}}

Fast and rude: a riff, a verse, a chorus, a break, and the chorus again. `song` says how many bars each one lasts.

| Turn | It moves | You hear |
|---|---|---|
| KNOB 1 | `fuzz` | how angry the bass is |
| KNOB 2 | `fm` | the lead, from hollow to metal |
| KNOB 3 | `delay` | how loud the lead's echoes are |
