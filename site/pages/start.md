<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# Play the FM-1 from Strudel

Strudelino is a firmware for the M-VAVE FM-1 and one line for strudel.cc. Your patterns play on the FM-1, and its knobs move the sliders in your code.

![The screen of the FM-1, with a row for each of its four knobs: lpf of the bass at 1240, lpq of the bass at 4.5, gain of the lead at 0.8, room of the hh at 0.25.](/screens/four_sliders.png)

1. [I use Strudel](#i-use-strudel)
   {{if library}}
   {{if firmware}}
   From here to the first sound
   {{else}}
   What is still missing, and what is there
   {{end}}
   {{else}}
   What is still missing, and what is there
   {{end}}
2. [I have an FM-1](#i-have-an-fm-1)
   What Strudel is, and where to begin

## I use Strudel

{{if nothing}}

**Nothing is published yet**: there is no firmware to install, and no line to paste. When there is, this page will have both, and the first sound will take three steps: install the firmware, paste the line, press play.

Until then:

- [Play](/play/) says what the knobs, keys and buttons do, [the Reference](/reference/) has every sound and every control that already works, with code to read, and [Problems](/problems/) the limits. It was checked on one FM-1, and some details only in a simulator.
- To know when a version comes out, watch the releases of [the repository](https://github.com/spippoli/strudelino). It has the source of everything, for anyone who wants to build it.

{{else}}

You need the FM-1, a USB data cable, and Chrome or Edge on a computer.

{{if firmware}}

1. **[Install the firmware](/install/)** on your FM-1, once. It takes the place of the one that is there, and what is saved on the FM-1 may be lost. Charge it first. The same page puts the official firmware back.

{{else}}

1. **The firmware is not published yet**, so there is nothing to install. The line below needs it: without it, the FM-1 stays silent.

{{end}}
{{if library}}

2. **Open this in Strudel** with the button, or paste it there in place of the code that you find. Click in the code and press Ctrl+Enter. If Chrome asks whether strudel.cc may use your MIDI devices, allow it.

   ```strudel
   await import('https://cdn.jsdelivr.net/npm/strudelino@{{LIBRARY}}')

   note("c2 eb2 g2 bb2")
     .s("sawtooth")
     .lpf(slider(800, 100, 8000))
     .lino()
   ```

3. **The FM-1 plays four notes, round and round.** Turn KNOB 1: the slider moves in your code, and the sound with it. Ctrl+. stops the music.

In a pattern of yours, put the first line at the top and `.lino()` at the end. If the FM-1 is silent, turn MASTER up, and look for a bar above the code: it says why, and [Problems](/problems/) what to do.

[The examples](/examples/) are the next thing to open: the four knobs, the keys, and the FM-1 together with the browser's own sounds.

{{else}}

2. **The line for Strudel is not published yet**, so Strudel cannot reach the FM-1 as it will. Until then the FM-1 plays [without Strudel](/play/#without-strudel), and over [plain MIDI](/play/#plain-midi).

{{end}}

[Play](/play/) says what every knob, key and button does. [The Reference](/reference/) has every sound and every control.

{{end}}

## I have an FM-1

[Strudel](https://strudel.cc) is a free web page where you write music as short lines of code. The code plays round and round while you change it, so you hear each change at once.

With Strudelino, the FM-1 becomes its instrument. The notes, the drums and the effects are made in the FM-1, and its knobs change the numbers in the code. It is a whole new firmware, not an addition: while it is on the FM-1, M-VAVE's own is not.

1. **Learn a little Strudel**, with [its own tutorial](https://strudel.cc/workshop/getting-started/). It starts from the first sound, and needs no FM-1.
{{if nothing}}
2. **Then the FM-1**, when Strudelino is published. [What is missing today](#i-use-strudel).
{{else}}
2. **Then the FM-1**: [from the firmware to the first sound](#i-use-strudel).
{{end}}
{{if library}}
3. **Go on with the tutorial**: copy one of its patterns to strudel.cc, with the line that loads Strudelino at the top and `.lino()` at the end. A sound that the FM-1 does not have is silent, and Strudel's log, its `console` tab, names it.
{{end}}
