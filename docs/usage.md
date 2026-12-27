# Using Strudelino

How to play an M-VAVE FM-1 from [strudel.cc](https://strudel.cc) with Strudelino, as it works today, with examples.
Each example in this guide was run on the live strudel.cc, with the firmware in the simulator standing in for the FM-1.

> **Status: early, not released.** The firmware is not published: it is built from this repository. The Device plays Strudel's basic synth sounds, supersaws and FM, with their own pitch, length, level,
> envelope, pan, filters, distortion, fuzz, delay, reverb and Part. Its sounds, drums and effects were
> measured and heard on one real FM-1 on 2026-12-26 and 27, through the USB audio; some details were tested in the simulator only.
> What is planned is in the [spec of the first release](spec/first-release.md), not here.

**Contents**

1. [What you need](#1-what-you-need)
2. [The firmware on the FM-1](#2-the-firmware-on-the-fm-1)
3. [Load the Library](#3-load-the-library)
4. [Play a pattern on the FM-1](#4-play-a-pattern-on-the-fm-1)
5. [Sounds](#5-sounds)
6. [Pitch, length, level, envelope, pan and filter](#6-pitch-length-level-envelope-pan-and-filter)
7. [A whole song: `all(lino)`](#7-a-whole-song-alllino)
8. [Parts: a place for each Block](#8-parts-a-place-for-each-block)
9. [The FM-1 and the browser together](#9-the-fm-1-and-the-browser-together)
10. [Play, stop and evaluate again](#10-play-stop-and-evaluate-again)
11. [Timing and `lino.latencyMs()`](#11-timing-and-linolatencyms)
12. [Cables, restarts and other tabs](#12-cables-restarts-and-other-tabs)
13. [The FM-1's knobs and keys](#13-the-fm-1s-knobs-and-keys)
14. [Messages in Strudel's log](#14-messages-in-strudels-log)
15. [New versions](#15-new-versions)
16. [Limits today](#16-limits-today)

Words such as Device, Library and Block are used as in the [glossary](../GLOSSARY.md): the **Device** is an FM-1
running Strudelino, the **Library** is the code that strudel.cc loads, and a **Block** is one pattern of your code, such
as a line that starts with `$:`.

## 1. What you need

- An M-VAVE FM-1 running the Strudelino firmware, and a USB data cable.
- Chrome or Edge on a computer. Firefox is not supported for now.
- The unmodified strudel.cc. Nothing to install in the browser.

## 2. The firmware on the FM-1

[The install page](https://spippoli.github.io/strudelino/install/) installs the firmware, updates it, and puts M-VAVE's official firmware back, from Chrome or Edge.
It says what your FM-1 runs before it writes anything, and what to do if something goes wrong. If the cable comes out, leave the FM-1 on, plug it in again and press
the same button: it goes on. **Charge the FM-1 first, and do not switch it off meanwhile: it may not start again.** Tried on one FM-1, from Chrome on Linux.

**What another firmware saved on the FM-1 may be lost.** To keep it, first make a full copy with
[M-Flasher](https://jvitkauskas.github.io/m-apps/flasher/).

No version is published yet, so for now the page has nothing to install. A package built from this repository is installed from the
same page, served on your own computer: [`bench/README.md`](../bench/README.md#before-installing).

Once installed, the FM-1 shows up on the computer as a MIDI device named **Strudelino FM-1**.

## 3. Load the Library

Plug in the FM-1, open strudel.cc in Chrome or Edge, and start your code with the import line:

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@VERSION')
```

`VERSION` is an exact version of the Library. The only one published so far is the trial `0.0.1-trial.1`, which is older
than parts of this guide: it plays only `sawtooth`, has no `all(lino)`, no notice of newer versions, and does not find
the Device again after the cable is pulled. Until the next version is published, the Library of this repository is built
with `npm run build` in `library/`.

- **Single quotes only.** Strudel reads text in double quotes or backticks as mini-notation.
- **MIDI permission.** The first time, Chrome asks whether strudel.cc may use MIDI devices. Allow it: the Library needs
  MIDI with SysEx.
- If jsDelivr is down, the same file is at `https://unpkg.com/strudelino@VERSION`.

Press Ctrl+Enter. Strudel's log (the console panel under the editor) then says:

```text
[lino] Connected to the Device: Strudelino FM-1 firmware a development build, protocol 0.1, Library 0.0.1-trial.1.
```

with the versions of the firmware (a firmware built from this repository is "a development build"), of the protocol
they speak and of the Library. Every message of the Library starts
with `[lino]`. If the Device cannot be reached, the log says why: see [messages](#14-messages-in-strudels-log).

The import line loads the Library once per page. Evaluating it again does nothing.

## 4. Play a pattern on the FM-1

Add `.lino()` at the end of a pattern. It plays on the FM-1 instead of the browser:

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@VERSION')

note("a1 a1 c2 g1").s("sawtooth").lino()
```

Which sounds and controls it takes, and everything else about the code: the [Reference page](../site/pages/reference.md).

## 5. Sounds

On the Reference page: [every sound](../site/pages/reference.md#every-sound), [the Kits](../site/pages/reference.md#the-four-kits), and [what each control of the synth sounds](../site/pages/reference.md#synth-sounds) and [of the drums](../site/pages/reference.md#drums) does.

## 6. Pitch, length, level, envelope, pan and filter

On the Reference page: [a table of every control](../site/pages/reference.md#every-control), with its unit and its range, and what each one does. Also [what the FM-1 does not play](../site/pages/reference.md#what-the-fm-1-does-not-play), and [how many notes fit at once](../site/pages/reference.md#how-many-notes-at-once).

## 7. A whole song: `all(lino)`

On the Reference page: [a whole song](../site/pages/reference.md#a-whole-song-alllino).

## 8. Parts: a place for each Block

On the Reference page: [Parts](../site/pages/reference.md#parts-a-place-for-each-block).

## 9. The FM-1 and the browser together

On the Reference page: [the FM-1 and the browser together](../site/pages/reference.md#the-fm-1-and-the-browser-together).

## 10. Play, stop and evaluate again

- **Stop and pause** silence the Device at once: the notes waiting on it are dropped and the sounding ones released, each
  with its own `release`.
- **Evaluating again while playing** changes the pattern without repeating or losing the notes already sent.
- **Pressing Ctrl+Enter several times** while the Library downloads still plays each `$:` Block once.
- **Closing or reloading the page** says goodbye to the Device: the notes already sent play to their end.
- A stop longer than five seconds keeps the connection: play again and the Device plays.

## 11. Timing and `lino.latencyMs()`

On the Reference page: [timing](../site/pages/reference.md#timing-and-linolatencyms).

## 12. Cables, restarts and other tabs

The Library follows the FM-1 for as long as the page is open. No reload is needed:

- **Cable pulled:** the log says once that no Device is connected. The Blocks with `.lino()` are silent, the pattern
  goes on without waiting, and the browser's Blocks keep playing.
- **Cable plugged back in:** the Library finds the Device again by itself, and the log says it is connected.
- **FM-1 plugged in after the page loaded:** it connects by itself.
- **A frozen tab or a sleeping computer:** the Device lets the session go, after five seconds without the page or as soon as the computer sleeps. When
  the page wakes up, it connects again by itself, the log says why the Device had let it go, and the pattern goes on from
  where it is by then: what was missed is not played afterwards.
- **A tab that Chrome discarded** to save memory: Chrome loads it again when you go back to it, so it is a new page. It has your code as it was at the
  last Ctrl+Enter, and it is stopped: press Ctrl+Enter to play. What you typed after the last Ctrl+Enter is lost. To keep Chrome from
  discarding it, add strudel.cc to "Always keep these sites active" in Chrome's performance settings.

**The notice.** Whenever what your code sends to the FM-1 cannot be heard, a yellow bar above the code says why and what to do. It goes by itself when the
FM-1 is back, or when your code no longer has anything for it. Its `×` closes it until there is another reason. Strudel's log
[says the same](#14-messages-in-strudels-log), with more details. An FM-1 with another firmware is recognised, if it says who it is, and the notice names what it
runs. To find out, the Library asks MIDI devices that are named as an FM-1, once, and only when there is no Strudelino FM-1.

**Two FM-1s:** only the first one plays, and the log says so. If you unplug it, the other takes over.

**Two tabs:** the Device follows one page at a time, the last one that loaded the Library. The other page is told:

```text
[lino] Another page has the Device: patterns with .lino() are silent here. Reload this page to take the Device back.
```

That page does not take the Device back by itself, not even after the cable is pulled and plugged back in, so two tabs
never fight over it. Reload it to take the Device back.

After a computer has slept, the notes may be uneven for some seconds, while its time service puts its clock right: up to 11 seconds were seen.

Each of these cases was checked on an FM-1, except a frozen and a discarded tab: those were tried with the simulator.

## 13. The FM-1's knobs and keys

### Knobs

KNOB 1 to 4 turn the `slider()`s of the code: the first four, from top to bottom, when you load it. `slider()` is Strudel's own: the pattern you
share then holds the numbers you heard, and its sliders work for everyone with the mouse.

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@VERSION')

bass: note("<a1 c2 g1 e2>*8").s("sawtooth").clip(.8)
  .lpf(slider(800, 100, 5000)).lpq(slider(4, 0, 20)).distort(slider(0, 0, 3)).gain(slider(.8)).lino()
```

- **The number in the code, the control on the screen and the sound follow together**, without evaluating. They move
  the sliders of the Blocks that play in the browser too.
- **`slider(value, min, max, step)`**: 256 slow clicks go from `min` to `max`, 0 to 1 without them, and turning fast goes up to
  4 times further. When `step` is more than a click would go, each click is one step.
- **Wide ranges go by ratios** when `min` is above 0 and `max` at least 10 times it, as in `slider(800, 100, 5000)`: an
  octave takes as many clicks everywhere. Ranges below 0, such as `slider(0, -12, 12)`, work.
- **A knob keeps its slider** when you edit the code and evaluate, also if you move, cut and paste or mute its line. A new
  slider takes the first free knob, so it can be on a knob before or after those around it.
- **SELECT reaches the sliders beyond the fourth**, four at a time, and stops at the last. HOME goes back to the first four. An
  evaluation keeps the four you are on.
- **Ctrl+Z takes back a whole turn**, with the sound. Two knobs turned together go back together.
- **A slider with a variable or an expression**, such as `slider(cut, 100, 5000)`, has no number to change: the knob moves the
  sound until you evaluate again.

**Notes that already sound move with the knob** when the slider is all that the control gets, as in `.lpf(slider(800))`: a long
chord opens under your hand. With anything around the slider, as in `.lpf(slider(800).mul(2))`, `.lpf("<200 800>".add(slider(0)))` or a
slider in a variable, the turn is heard from the next note on.

- **Which controls move**: the last column of [the table of every control](../site/pages/reference.md#every-control).
- **The others wait for the next note.** So does a drum that has been struck: it plays to its end as it was.
- **A slider at 0 counts as turned on.** With `.fuzz(slider(0))`, `.room(slider(0))` or `.vib(slider(0, 0, 8))` the note
  [costs](../site/pages/reference.md#how-many-notes-at-once) as much as with the effect, so that turning it up takes no notes away.
- **`fm` up from 0** moves a held `sine`. Another sound changes to fm at its next note, since fm on the Device is made of sines.
- The mouse on a slider, undo and an evaluation with a new number move the held notes too.

### The screen

The screen has a row for each knob, in the same order: the control and the Block of its slider, its number, and a bar from its
`min` to its `max`. The row of the knob that you turn lights up.

- **Names come from the code**: `lpf` and `bass` in `bass: note("a1").lpf(slider(800))`. A slider in a variable, as in
  `const cut = slider(800)`, has the variable's name. A `$:` Block goes by its first sound.
- **`1/3` in the corner** says which four of the sliders the knobs are on, when there are more than four.
- **`SOUND ONLY`** in a row: the slider has a variable or an expression for its number, so its knob does not change the code.
- **`add slider() to your code`**: the code has none.
- **`UPDATE THE FM-1` or `UPDATE THE CODE`**: the firmware and the Library do not speak the same protocol, and that is the older one.
- Until the first evaluation, the screen shows Strudelino and its version. With no page connected, it shows
  [the knobs without Strudel](#without-strudel).

Long names and numbers are cut to what fits: 12 characters, and 8 for the number.

### Buttons

- **PLAY** plays the code in the editor, or stops. Every stop releases all notes. It lights green while the page plays, and red after a
  mistake in the code, until an evaluation works.
- **SAVE** evaluates the code, as Ctrl+Enter does: also from a stop, and then it plays. It is lit while the code has changes that do not play.
- **FX, SEL, ENV, LFO, EDIT and GLO** mute the first six Blocks, in the order of the code, also those that play in the browser. They write `_`
  before the label, as in `_bass:` or `_$:`, and evaluate; a second press takes it away. Ctrl+Z takes back one press.
  - **Full light**: the Block sounds. **Dim**: it is muted, also if you wrote the `_` by hand. **Off**: there is no such Block.
  - A Block above the others shifts them all by one button. A Block that ends with `.keys()` has none.
  - They evaluate your unfinished edits too. If those have a mistake, the `_` goes away again and the music goes on unchanged.
  - While nothing plays, a mute does not start it.
  - Strudel plays only the Blocks whose name starts with `S`, if there are any, such as `Synth:`. The lights do not show that.
- **ALGORITHM** undoes one step of the code a click, and redoes it clockwise. It takes back typing too, and does not evaluate.
- **PLAY without a page** releases all notes. The other buttons do nothing then, and the lights are off.
- While the code is being evaluated, PLAY stops at once, and SAVE waits for the end. Many presses count as one.
- **After a reload of the page** the buttons work again once you evaluate the code with Ctrl+Enter, because it is the code that loads the Library.
- ARP, SEQ and REC do nothing.

### Keys

The keys play the FM-1 directly, with the sound of your pattern: the last one that a Part has played, with its filters, effects
and level. Change the code or turn a knob, and the keys change too. They sound at once, many together, for as long as you hold them.
No pattern receives them, and they never change your code.

- **PRESETS** chooses the Part, among those that your code has used since the FM-1 was switched on: Part 1 to 4, then the drums. The
  screen shows its name for two seconds, such as `Part 2, supersaw`. Until you choose, the keys play the first of them. Your
  choice stays when you evaluate again.
- **With drums**, the first eleven white keys from the left play `bd sd hh oh cp rim lt mt ht cr rd`, in the last Kit that you used. The
  others are silent.
- **OCT-** and **OCT+** move the keys by an octave, up to four, and one of the two is lit meanwhile. Both together go back to the
  centre. They do nothing on the drums.
- **The lights of the keys**: the two C are dim, or the eleven keys of the drums. A key that you press is full.
- **How hard you press** makes no difference.
- **Without a page**, or after a stop, they go on with the last sounds. A note that you are holding does not stop with the pattern.
  Before any code has played, they are a `sawtooth`.
- They share the [notes that fit at once](../site/pages/reference.md#how-many-notes-at-once) with your patterns.

**[`.keys()`](../site/pages/reference.md#keys) gives them a sound of their own**, that no pattern plays. The keys play it as soon as you evaluate, and the screen shows its
label, such as `lead`. A `$:` Block shows its sound. PRESETS has it after the Parts and the drums. If you choose something else, that stays when you
evaluate again.

### Without Strudel

With no page connected the FM-1 goes on as a small synth: the keys play the last sounds of your code, and the knobs change them. It is so from
when you switch it on, and as soon as the page closes or the cable is pulled. A computer that sleeps counts as gone, and a frozen tab after five seconds. What
sounds is never cut.

| | KNOB 1 | KNOB 2 | KNOB 3 | KNOB 4 |
|---|---|---|---|---|
| at first | `lpf` | `lpq` | `release` | `room` |
| after a turn of SELECT | `attack` | `decay` | `delay` | `fuzz` |
| with the drums | `decay` | `distort` | `delay` | `room` |

- **They change the sound that the keys play**: that of the Part you choose with PRESETS, or one of `.keys()`. Each knob starts from the
  value that your code gave. At power-on it is a `sawtooth` without a filter.
- **The screen** says `NO STRUDEL`, and shows the four controls with their values in Strudel's units, so that you can write them in your code.
  HOME goes back to the first four.
- **The drums** move all together, whatever each had in your code.
- **`decay` falls to nothing**, as in Strudel: the sound fades while you hold the key. If your code gave a `sustain` below 1, it stops there.
- **`lpf` at the top is `OFF`**: no filter at all. `distort` at the bottom is `OFF` too, and a drum's `decay` at the top is `WHOLE`: the
  drum rings as long as it does by itself.
- **A key that you are holding** follows `lpf`, `lpq`, `delay` and `room`, and `fuzz` if it began with some. The rest is heard from the next key.
- **PLAY** releases all notes. SAVE, ALGORITHM and the top buttons do nothing.
- About ten notes of a `sawtooth` fit at once, and four of a stereo `supersaw` with a filter.
- **When the page is back** the knobs move your `slider()`s again, and the code wins: its next notes bring back their own sound, and an
  evaluation those of `.keys()`. Nothing is written into the code. The Parts that it does not use keep the sound that you made, and the keys
  their octave and their Part.
- Nothing is saved: switching off forgets it.

### Without the Library: `.midi()`

Strudel's own `.midi()` plays the FM-1 too, with nothing to load, and so does any other sequencer or a keyboard in the FM-1's MIDI jack:

```js
$: note("a2 e3 c3 e3").velocity("1 .5").midi('Strudelino FM-1')
$: note("36 42 38 42").midichan(10).midi('Strudelino FM-1')
```

- **Channels 1 to 4 are the Parts 1 to 4.** Each plays the last sound that your code or the knobs gave it, a `sawtooth` at first. `.midi()`
  uses channel 1 unless you say another with `midichan`.
- **Channel 10 is the drums**, by their General MIDI notes: 35 and 36 `bd`, 38 and 40 `sd`, 39 `cp`, 37 `rim`, 42 and 44 `hh`, 46 `oh`, 41 and 43
  `lt`, 45 and 47 `mt`, 48 and 50 `ht`, 49, 52, 55 and 57 `cr`, 51, 53 and 59 `rd`. They need `note`: Strudel sends nothing for `s("bd sd")`.
- **`velocity` is the level**, as `gain` from 0 to 1. The sound names and the other controls of the pattern stay in the browser: only `lino` sends them.
- **Its timing is that of plain MIDI**: a note plays when it arrives, and a busy page can delay it. A note can also hang, if its end gets lost: PLAY
  releases everything.
- It works next to `lino` as well. The notes of both share [what fits at once](../site/pages/reference.md#how-many-notes-at-once), up to 32 of these.

A few controls can come along, as MIDI control changes. Strudel needs to know their numbers, so put this at the top of the code:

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
$: note("a2*4").lpf(sine.range(300, 3000).slow(4)).lpq(8).midimap('lino').midi('Strudelino FM-1')
```

- **They change the last sound of the Part**, as a knob does [without Strudel](#without-strudel): it stays so for the notes that follow, also of other
  patterns, until something changes it again. Take `lpf` out of the code, and the filter stays where it was.
- `pan`, `room`, `lpq`, `lpf`, `attack`, `decay` and `release` are all there is, and CC 7 is the volume of the Part. The drums have `pan`, `room`, `decay` and the
  volume, for all eleven at once.
- MIDI has only 128 steps, so the values are rounded: up to 4 % for `lpf` near 1000. `release`, `attack` and `decay` go up to 8 s.
- **A note that is held** follows `lpf`, `lpq`, `pan`, `room` and the volume. `lpf` and `room` only if it began with some: the first time, they are heard from the next note.
- The next notes of a pattern that ends with `lino` bring their own values.

## 14. Messages in Strudel's log

Whatever leaves the Device silent also shows [a notice](#12-cables-restarts-and-other-tabs) above the code: the log is where the rest is. Each message
appears once. The ones about notes, and about why the Device cannot play them, appear again at each
evaluation, while a Block with `.lino()` plays.

| Message | What it means | What to do |
|---|---|---|
| `Connected to the Device: ...` | The page has the Device. | Play. |
| `The Device renders sound on one core: a reduced mode, with fewer notes at once and supersaws in mono.` | The FM-1's second core did not start, or failed while playing: see [one core](../site/pages/reference.md#one-core). | Nothing: it plays. Switching the FM-1 off and on tries both cores again. |
| `No Device is connected: patterns with .lino() are silent. The Device is an FM-1 running Strudelino, on USB.` | No Strudelino FM-1 among the MIDI devices, or the cable was pulled. | Plug it in: the Library finds it by itself. |
| `An FM-1 is connected, but it runs the official firmware (V16), not Strudelino.` / `... "J6" ...` / `... another firmware ...` | What the FM-1 answered when the Library asked. | [Install Strudelino](#2-the-firmware-on-the-fm-1). |
| `An FM-1 is connected, but an update of its firmware did not end.` | The FM-1 is waiting for the rest of an installation. | Go on from [the install page](https://spippoli.github.io/strudelino/install/). If you were updating M-VAVE's own firmware, the page says so. |
| `No Device is connected: an FM-1 was found but did not answer ... Is it running Strudelino?` | The MIDI device is there, but four hellos got no answer. | Check that the FM-1 runs Strudelino. It connects by itself once it answers. |
| `No Device is connected: MIDI access was refused ...` | The MIDI permission was refused. | Allow MIDI devices for strudel.cc in Chrome's site settings, then reload. |
| `No Device is connected: this browser has no Web MIDI ...` | The browser has no Web MIDI. | Use Chrome or Edge. |
| `No Device is connected: MIDI could not be opened ...` | MIDI failed otherwise, or the FM-1's port is busy. | Close other programs that use the FM-1, plug it in again or reload. |
| `The Device let this page go: ... Connecting again.` | The Device had no answer from this page for five seconds, or restarted. The line says what the page saw: messages lost or held up on the way, a page that did not run, a Device that sent nothing. | Nothing: it connects again by itself. If it comes back often, try another cable or port, and report the line. |
| `Nothing comes from the Device: patterns with .lino() may be silent until it is heard again.` | The FM-1 is there, but has sent nothing for more than five seconds. | Wait a moment. If it stays silent, plug the FM-1 in again. |
| `2 Devices are connected: only the first one plays.` | Two FM-1s running Strudelino are plugged in. | Nothing, or unplug the one you do not want. |
| `Another page has the Device ...` | Another tab took the Device. | Reload this page to take it back. |
| `The Device speaks protocol X (firmware Y) and Strudelino Z speaks W: update ...` | Firmware and Library do not speak the same protocol. Nothing is sent. | Update the side the message names. |
| `The Device has no sound "gm_piano": its notes are silent.` | A Block with `.lino()` uses a sound that the Device does not have. | Choose one of [these](../site/pages/reference.md#every-sound). |
| `The Device does not play vowel: the notes play without it.` | A control that the Device does not have. | Nothing: see [other controls](../site/pages/reference.md#what-the-fm-1-does-not-play). |
| `The Device does not play note on drums: the hits play without it.` | A control that other sounds have, on a [drum](../site/pages/reference.md#drums). | Nothing, or remove it. For `fuzz`, use `distort`. |
| `The Device has no Kit "RolandTR909": its drums play with techno.` | A `bank` that is not one of the Device's Kits. | Nothing, or remove it. |
| `The Device plays at most 7 oscillators: notes with a higher unison play with 7.` | A `unison` above 7. | Nothing, or lower it. |
| `The Device plays unison on supersaw only: the notes of other sounds play without it.` | `unison`, `detune` or `spread` on another sound. | Nothing, or use a [supersaw](../site/pages/reference.md#supersaw). |
| `The Device has one distort shape, its own: notes with the shape "fold" play with that one.` | A `distorttype`, or a control such as `fold()` or `soft()`. | Nothing: see [distortion](../site/pages/reference.md#distortion). |
| `pan takes a number, not "x": the notes play without it.` | `pan`, `postgain`, `pw`, `unison`, `detune`, `spread`, `drift`, `fuzz` or a part of the envelope, of a filter or of the distortion is not a number. | Fix the value. |
| `The Device has one delay for all: "bass" and "lead" ask for a different delaytime ...` | Two Blocks share the [delay](../site/pages/reference.md#delay), or the [reverb](../site/pages/reference.md#reverb), and want it different. | Give them the same value, or nothing. |
| `The Device's delay is at most 1 second long ...` | A `delaytime` above 1, or a slow tempo. | Give a shorter one, or a smaller `delaysync`. |
| `The function given to setGainCurve() does not give a number ...` | Your gain curve fails: the levels are played without it. | Fix the function. |
| `Strudel's gain curve cannot be read on this page ...` | strudel.cc changed, and `setGainCurve()` has no effect on the Device. The rest works. | Look for a newer version of Strudelino. |
| `"x" is not a note: it is left out.` | A pitch, octave, gain or velocity that is not a number or a note name. | Fix the value. |
| `The Device keeps 4 sounds of .keys(): "pad" is left out.` | More than four Blocks end with `.keys()`. | Remove or mute one. |
| `The Device has no sound "gm_piano": the keys do not get it.` | A Block with `.keys()` uses a sound that the Device does not have. | Choose one of [these](../site/pages/reference.md#every-sound). |
| `No Part is left for "pad": the Device has 4 synth Parts. It shares Part 1.` | More than four lines play on the Device: see [Parts](../site/pages/reference.md#parts-a-place-for-each-block). | Nothing, or give two Blocks the same number, as in `.lino(2)`, to choose which ones share. |
| `.lino() takes a Part from 1 to 4 ...` | The value is not one. | Give a number from 1 to 4, or nothing. |
| `Too many notes at once for the Device: some are left out.` | More than 100 frames of notes in one second. | Play fewer notes at once. |
| `N notes reached the Device late, and played late.` / `... too late to play.` | Notes arrived after their time, usually from a busy computer. | Close heavy tabs, or try `lino.latencyMs()`. |
| `N notes were left out: too many were waiting on the Device.` | More than the Device can keep waiting. | Play fewer notes at once. |
| `N notes were cut short: the Device had too much to render to be on time.` | The notes took longer to render than planned, and the weakest faded out so that you hear no crackle. | Play fewer or [cheaper notes](../site/pages/reference.md#how-many-notes-at-once). |
| `The Device was late with its sound ...: you may have heard a crackle.` | A piece of sound was not ready in time. It should not happen. | Play fewer notes at once, and report it with the pattern. |
| `N frames reached the Device damaged ...` / `N bundles of notes never reached the Device.` | Something went wrong on USB. | Try another cable or port. |
| `N frames reached the Device by the wrong path ...` | A fault of the firmware. | Report it, as the message says. |
| `lino.latencyMs() takes a number of milliseconds from -100 to 1000 ...` | The value is not one. | Give a number in that range. |
| `Strudelino X is out. To use it, change the import line to: ...` | A newer version is published. | Copy the line when you want it. See [new versions](#15-new-versions). |
| `Strudelino X is already running. To use Y, reload the page.` | Another version was loaded earlier on this page. | Reload, then evaluate. |
| `Strudel has changed, and Strudelino X cannot run on it. Missing: ...` | strudel.cc changed in a way this version cannot follow. | Look for a newer version of Strudelino. |
| `Strudel has changed: the Device's knobs do not move sliders ...` | strudel.cc changed what the knobs need. Notes still play. | Look for a newer version of Strudelino. |
| `Strudel has changed: with Strudelino X, PLAY, SAVE and the mute buttons do nothing ...` / `... ALGORITHM does not undo ...` / `... the mute buttons do nothing ...` | strudel.cc changed what those buttons need. The rest works. | Look for a newer version of Strudelino. |
| `The browser lets Strudel play only after a click on the page ...` | PLAY or SAVE was pressed before the browser lets the page sound. | Click once on the page, then press again. |
| `Strudelino X cannot start: something else on this page already uses the name lino` / `... the name .keys()` / `... the name drift` / `... the name fuzz` | Your code, or another library, defines `lino`, `keys`, `drift` or `fuzz`. | Rename it, and reload the page. |

## 15. New versions

A pattern loads one exact version of the Library, so it never changes by itself and a shared pattern keeps working as
it was. When it loads, the Library asks jsDelivr which versions are published, without waiting for the answer. If
there is a newer one, the log says so once, with the import line to copy:

```text
[lino] Strudelino 1.1.0 is out. To use it, change the import line to: await import('https://cdn.jsdelivr.net/npm/strudelino@1.1.0')
```

A stable version is told only of stable versions, a beta or a trial also of betas. Trial versions are never offered.
If the check fails, nothing is said.

## 16. Limits today

- The basic synth sounds, supersaws, FM and drums only, with level, envelope, pan, the filters, distortion, fuzz, delay, reverb,
  [ducking](../site/pages/reference.md#ducking) and the controls of [sounds](../site/pages/reference.md#every-sound).
- From about 4 to 44 notes at once, by [what each one uses](../site/pages/reference.md#how-many-notes-at-once).
- ARP, SEQ and REC do nothing.
- No release: the firmware is built from this repository, and the only published Library is a trial.

What comes next, and in which order: the [spec of the first release](spec/first-release.md).

## 17. Sounds to start from

On the Reference page: [sounds to start from](../site/pages/reference.md#sounds-to-start-from), whole, to copy.
