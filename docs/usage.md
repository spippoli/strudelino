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

On the Play page: [PLAY, SAVE and what a stop does](../site/pages/play.md#play-and-save).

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

On the Play page: [every knob, button and key](../site/pages/play.md#every-control) with a drawing of the panel, [the screen](../site/pages/play.md#the-screen), [the lights](../site/pages/play.md#the-lights), the FM-1 [without Strudel](../site/pages/play.md#without-strudel), and Strudel's own [`.midi()`](../site/pages/play.md#plain-midi).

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
