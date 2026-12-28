<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# Play with your hands

What every knob, button and key of the FM-1 does, with Strudel and without, and what its lights and its screen say.

{{if nothing}}

**Nothing is published yet**: there is no firmware to install, and no line that connects Strudel to the FM-1. Until there is, this page is only to read. What it says was checked on one FM-1, and some details only in a simulator.

{{else}}
{{if firmware}}
{{else}}

**The firmware is not published yet.** Without it the FM-1 stays silent.

{{end}}
{{if library}}
{{else}}

**The line that connects Strudel to the FM-1 is not published yet.** Until it is, the FM-1 plays [without Strudel](#without-strudel), or with [plain MIDI](#plain-midi).

{{end}}
{{end}}

![The panel of the FM-1. On the left, from the top: the knobs MASTER and SELECT, under them PRESETS and ALGORITHM, and under those the buttons OCT- and OCT+. In the middle, the screen. On the right, from the top: KNOB 1 to KNOB 4 in a row, then the buttons FX, SEL, ENV, LFO, EDIT and GLO, and under them HOME, SAVE, ARP, SEQ, PLAY and REC. Along the bottom, 27 keys in two rows, as those of a piano from F to G: 16 in the lower row and 11 above them. What each does is in the table "Every control".](/panel)

- [Start here](#start-here), with a pattern
- [Every control](#every-control), in a table
- [Knobs](#knobs), [screen](#the-screen), [PLAY and SAVE](#play-and-save), [mutes](#mutes), [undo](#undo), [keys](#keys), [lights](#the-lights)
- [Without Strudel](#without-strudel): the FM-1 by itself
- [Plain MIDI](#plain-midi): Strudel's `.midi()`, a DAW, a keyboard

## Start here

{{if library}}

**Open this in Strudel** with the button under it, which adds [the line that loads Strudelino](/#i-use-strudel). Click in the code and press Ctrl+Enter.

{{else}}

With a pattern such as this one:

{{end}}

```js open Hands on
bass: note("<a1 c2 g1 e2>*8").s("sawtooth").clip(.8)
  .lpf(slider(800, 100, 5000)).lpq(slider(4, 0, 20)).gain(slider(.8)).lino()

drums: s("bd*4, ~ cp, hh*8").room(slider(.1)).lino()

lead: s("supersaw").release(.4).gain(.5).keys()
```

A line that begins with a name, such as `bass:`, or with `$:`, is a **Block**. Here there are three.

1. **Turn KNOB 1.** The bass opens and closes, and the number of its `lpf` moves in the code. KNOB 2 and 3 are its `lpq` and its `gain`, KNOB 4 the `room` of the drums.
2. **Press FX.** The bass is silent, and the code says `_bass:`. Press it again and it is back. SEL does it to the drums.
3. **Play the keys.** They have the sound of `lead`, over the pattern. OCT+ moves them up.
4. **Turn ALGORITHM to the left.** It takes back what you did, a step at a time.
5. **Press PLAY.** The music stops. Press it again and it plays.

## Every control

From the top left of the FM-1 to its keys. Without Strudel means with no page connected.

| Control | With Strudel | Without Strudel |
|---|---|---|
| MASTER | the volume, but not that of the USB recording | the same |
| SELECT | goes to [the next four sliders](#more-than-four-sliders), or back | goes to the other four controls, or back |
| PRESETS | chooses [the sound of the keys](#keys) | the same |
| ALGORITHM | left: [undo](#undo). Right: redo | nothing |
| OCT-, OCT+ | move the keys down or up by an octave. Both together: back to the centre | the same |
| KNOB 1, KNOB 2, KNOB 3, KNOB 4 | each turns [a `slider()`](#knobs) of your code | each turns [a control](#without-strudel) of the sound of the keys |
| FX, SEL, ENV, LFO, EDIT, GLO | [mute](#mutes) Blocks 1 to 6 of your code, or bring them back | nothing |
| HOME | goes to the first four sliders | goes to the first four controls |
| SAVE | [evaluates](#play-and-save) the code, as Ctrl+Enter does | nothing |
| ARP, SEQ, REC | nothing | nothing |
| PLAY | [plays or stops](#play-and-save) | releases every note, also [one that hangs](#plain-midi) |
| Keys | play [their sound](#keys) at once, over the pattern | the same |

REC does something only when you hold it while you switch the FM-1 on: it is for [an installation that went wrong](/install/#wrong-title).

## Knobs

KNOB 1 to 4 turn the first four `slider()`s of the code, from top to bottom. The number in the code, the slider on the page and the sound move together, without an evaluation. Sliders of Blocks that play in the browser move too.

- **From `min` to `max`** of `slider(value, min, max, step)` there are 256 slow clicks. A fast turn goes up to 4 times further. Without `min` and `max` a slider goes from 0 to 1.
- **With a large `step`**, each click is one step.
- **Wide ranges feel even**: when `min` is above 0 and `max` is at least 10 times as much, as in `slider(800, 100, 5000)`, an octave takes as many clicks low as high.
- **A knob keeps its slider** when you edit the code and evaluate, also if you move or mute its line. A new slider takes the first knob that is free.
- **A slider with a name or a sum for its number**, as `slider(cut, 100, 5000)`, has no number to change in the code. The knob moves the sound until you evaluate again.

### Notes that already sound

A long chord opens under your hand when the slider is all that the control gets, as in `.lpf(slider(800))`. With anything around it, as in `.lpf(slider(800).mul(2))`, or with the slider in a variable, you hear the turn from the next note.

- Some controls always wait for the next note, such as `attack` and `release`. Which ones is in [the table of the Reference](/reference/#every-control), under "With a knob".
- A drum that was struck plays to its end as it was.
- **A slider at 0 counts as turned on.** With `.fuzz(slider(0))` or `.room(slider(0))` the note [takes as much room](/reference/#how-many-notes-at-once) as with the effect, so that turning it up takes no notes away.
- The mouse on a slider and undo move the held notes too.

### More than four sliders

SELECT goes on to the next four, a click at a time, and stops at the last. HOME goes back to the first four. The screen says where you are: `1/3` is the first four of three groups. An evaluation leaves you there.

## The screen

![The screen of the FM-1 with the second group of sliders, 2/3. Row 1: cut, SOUND ONLY, 0.42. Row 2: lpf of the bass, 1240. Row 3 is empty. Row 4: room of the hh, 0.25.](/screens/second_group.png)

A row for each knob, in the same order and colour: the control, its Block, the number, and a bar from `min` to `max`. The row of the knob that you turn lights up.

| It shows | What it means |
|---|---|
| `lpf` over `bass` | the slider is in `.lpf(…)`, in the Block `bass:`. A Block with `$:` goes by its first sound. A slider in a variable has the variable's name |
| `2/3` | the knobs are on the second four sliders of three groups |
| `SOUND ONLY` | the slider has no number in the code: its knob [moves only the sound](#knobs) |
| `Part 2, supersaw` | for two seconds: [what the keys play](#keys) now |
| `add slider() to your code` | the code has no `slider()` for the knobs |
| `STRUDELINO`, and a version | a page is connected, and its code was not evaluated yet |
| `NO STRUDEL` | no page is connected: the knobs are [those of the FM-1 itself](#without-strudel) |
| `UPDATE THE FM-1` | the code loads a Strudelino that is newer than the firmware. The keys still play |
| `UPDATE THE CODE` | the line that loads Strudelino is older than the firmware. The keys still play |

Names are cut at 12 characters, numbers at 8.

## PLAY and SAVE

**PLAY** plays the code that is in the editor, or stops it. **SAVE** evaluates it, as Ctrl+Enter does: the music goes on with your changes, or starts if it was stopped.

- **Click once on the page first.** Browsers let a page sound only after a click. Without it the two buttons do nothing, and Strudel's log says so.
- **After a reload of the page** press Ctrl+Enter once: it is the code that connects the page to the FM-1.
- **A stop**, from the FM-1 or from the page, silences the patterns at once: what was waiting is dropped, and what sounds ends with its own `release`. A key that you hold goes on.
- **Evaluating while it plays** neither repeats nor loses notes.
- **While an evaluation runs**, PLAY stops at once and SAVE waits for its end. Many presses count as one.
- **Closing or reloading the page** lets the notes that were already sent play to their end.

## Mutes

FX, SEL, ENV, LFO, EDIT and GLO are the first six Blocks, in the order of the code, also those that play in the browser. A press writes `_` before the label, as in `_bass:` or `_$:`, and evaluates. The next press takes it away.

- A Block that ends with `.keys()` has no button. From the seventh on, write the `_` yourself.
- A new Block above the others moves them all on by one button.
- **They evaluate your unfinished edits too.** If those have a mistake, the `_` goes away again and the music goes on as it was.
- While nothing plays, a mute does not start it.
- Strudel plays only the Blocks whose name begins with `S`, such as `Synth:`, when there are any. The lights do not show that.

## Undo

ALGORITHM goes back through the changes of the code, one step a click to the left, and forward again to the right. It is the undo of the editor, so it takes back what you typed too.

- A whole turn of a knob is one step, and the sound goes back with it.
- A mute is one step. It changes only the code: press SAVE to hear it, as for what you typed.

## Keys

The keys play the FM-1 directly, many together, for as long as you hold them. No pattern receives them, and they never change your code.

**Their sound** is the last one that a Part has played, with its filters, effects and level. Change the code or turn a knob, and the keys change too. For a sound that no pattern plays, end a Block with [`.keys()`](/reference/#keys): the keys take it as soon as you evaluate.

**PRESETS** chooses, and the screen says what for two seconds. In this order:

1. Parts 1 to 4, those that something has played since you switched the FM-1 on
2. the drums, if they have played
3. the sounds of `.keys()`, by their labels

Until you choose, the keys play the first in this list. A new sound of `.keys()` takes over by itself. Otherwise your choice stays when you evaluate again. Before anything has played, the keys are a `sawtooth`.

**With the drums**, the first eleven keys of the lower row, from the left, are `bd sd hh oh cp rim lt mt ht cr rd`, in the last Kit that you used. The others are silent.

- **The range** is F3 to G5. OCT- and OCT+ move it by up to four octaves each way. On the drums they do nothing.
- **How hard you press makes no difference.** The level is that of the sound.
- After a stop, and without a page, they go on with the last sounds.
- They share [the notes that fit at once](/reference/#how-many-notes-at-once) with your patterns.

## The lights

| Light | What it says |
|---|---|
| PLAY | green: the page plays. Red: the code has a mistake, until an evaluation works. Off: stopped |
| SAVE | on: the code has changes that you do not hear yet |
| FX, SEL, ENV, LFO, EDIT, GLO | full: the Block sounds. Dim: it is muted, also if you wrote the `_` yourself. Off: there is no such Block |
| OCT-, OCT+ | on: the keys are moved down, or up |
| Keys | dim: the two C, or the eleven keys of the drums. Full: the key that you press |

HOME, ARP, SEQ and REC have none. Without Strudel only the keys, OCT- and OCT+ have theirs.

## Without Strudel

![The screen of the FM-1 without Strudel, group 1/2, all of Part 1: lpf OFF, lpq 1, release 0.01, room 0.](/screens/alone_start.png)

With no page connected the FM-1 is a small synth: the keys play the last sounds of your code, and the knobs change them. It is so as soon as you switch it on, close the page, pull the cable or the computer sleeps, and five seconds after a page freezes. What sounds is never cut.

| Turn | At first | After SELECT | With the drums |
|---|---|---|---|
| KNOB 1 | `lpf` | `attack` | `decay` |
| KNOB 2 | `lpq` | `decay` | `distort` |
| KNOB 3 | `release` | `delay` | `delay` |
| KNOB 4 | `room` | `fuzz` | `room` |

SELECT to the right goes to the second four, to the left or HOME back to the first.

- **They change the sound that the keys play**, the one that you choose with PRESETS. Each knob starts from the value that your code gave. When you switch it on, the sound is a `sawtooth` without a filter.
- **The numbers on the screen are Strudel's**: you can write them in your code.
- **`lpf` at the top is `OFF`**, no filter. For the drums, `distort` at the bottom is `OFF`, and `decay` at the top is `WHOLE`: each rings as long as it does by itself. The knobs move all the drums together.
- **`decay` falls to nothing**, as in Strudel: the sound fades while you hold the key. If your code gave a `sustain` below 1, it stops there.
- **A key that you hold** follows `lpf`, `lpq`, `delay` and `room`, and `fuzz` if it began with some. You hear the others from the next key.
- About ten notes of a `sawtooth` fit at once, and four of a stereo `supersaw` with a filter.

**When the page is back**, the code wins: the knobs turn your `slider()`s again, and the next notes bring back their own sound. Parts that the code does not use keep the sound that you made, and the keys keep their octave. Nothing is written in the code, and nothing is saved: switching the FM-1 off forgets it.

## Plain MIDI

Strudel's own `.midi()` plays the FM-1 with nothing to load. So does a DAW or any other sequencer, on the MIDI device `Strudelino FM-1`, and a keyboard in the FM-1's MIDI jack. The jack was tried only in a simulator.

```js
$: note("a2 e3 c3 e3").velocity("1 .5").midi('Strudelino FM-1')
$: note("36 42 38 42").midichan(10).midi('Strudelino FM-1')
```

- **Channels 1 to 4 are Parts 1 to 4.** Each plays the last sound that your code or the knobs gave it, a `sawtooth` at first. `.midi()` uses channel 1 unless you say another with `midichan`.
- **Channel 10 is the drums.** The other channels do nothing.
- **`velocity` is the level.** The sound names and the other controls of a pattern stay in the browser.
- **A note plays when it arrives**, so a busy page can delay it. With [`.lino()`](/reference/#lino) it plays at its time.
- **A note can hang** if its end gets lost. PLAY releases them all.
- Up to 32 of these notes are held, among all [the notes that fit at once](/reference/#how-many-notes-at-once). It works next to `.lino()` too.
- **The knobs, the keys and the buttons** are those [without Strudel](#without-strudel), as long as the page has no Strudelino.

### Drums by note

| Note | Drum |
|---|---|
| 35, 36 | `bd` |
| 37 | `rim` |
| 38, 40 | `sd` |
| 39 | `cp` |
| 42, 44 | `hh` |
| 46 | `oh` |
| 41, 43 | `lt` |
| 45, 47 | `mt` |
| 48, 50 | `ht` |
| 49, 52, 55, 57 | `cr` |
| 51, 53, 59 | `rd` |

These are the numbers of General MIDI. In Strudel they need `note`: `s("bd sd")` with `.midi()` sends nothing.

### Control changes

| CC | Control | From 0 to 127 | On the drums |
|---|---|---|---|
| 7 | the volume of the Part | 0 to 1 | yes |
| 10 | `pan` | 0 to 1, 64 is the centre | yes |
| 71 | `lpq` | 0 to 50 | no |
| 72 | `release` | 0 to 8 s | no |
| 73 | `attack` | 0 to 8 s | no |
| 74 | `lpf` | 20 to 20000 Hz | no |
| 75 | `decay` | 0 to 8 s | yes |
| 91 | `room` | 0 to 1 | yes |
| 120, 123 | releases the notes of the channel | any | no |

They change the last sound of the Part, as a knob does without Strudel, and it stays so: take `lpf` out of the pattern and the filter stays where it was. On channel 10 they change all the drums.

- A held note follows 7, 10 and 71, and 74 and 91 if it began with some. You hear the others from the next note.
- The next notes of a pattern with `.lino()` bring their own values.

**From Strudel**, this at the top of the code tells it the numbers:

```js
midimaps({ lino: {
  pan: 10, room: 91,
  lpq: { ccn: 71, max: 50 },
  release: { ccn: 72, max: 8, exp: 0.5 },
  attack: { ccn: 73, max: 8, exp: 0.5 },
  lpf: { ccn: 74, max: 20000, exp: 0.25 },
  decay: { ccn: 75, max: 8, exp: 0.5 },
} })
```

Then name the map in the pattern:

```js
$: note("a2*4").lpf(sine.range(300, 3000).slow(4)).lpq(8)
  .midimap('lino').midi('Strudelino FM-1')
```

MIDI has only 128 steps, so the values are rounded: `lpf` near 1000 by up to 4 %.
