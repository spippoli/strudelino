<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# Problems

Find what you hear or see. The most likely cause comes first.

{{if nothing}}

**Nothing is published yet**: there is no firmware to install, and no line that connects Strudel to the FM-1. Until there is, this page is only to read. What it says was checked on one FM-1, and some details only in a simulator.

{{else}}
{{if firmware}}
{{else}}

**The firmware is not published yet.** Without it the FM-1 stays silent.

{{end}}
{{if library}}
{{else}}

**The line that connects Strudel to the FM-1 is not published yet.** Without it Strudel does not play the FM-1.

{{end}}
{{end}}

- [The FM-1 is silent](#the-fm-1-is-silent)
- [Strudel stops with an error](#strudel-stops-with-an-error) at the line that loads Strudelino
- [Part of the music is missing](#part-of-the-music-is-missing), or [notes end too early](#notes-end-too-early)
- [It crackles](#it-crackles), [it is early or late](#it-is-early-or-late), [a note does not end](#a-note-does-not-end)
- [A knob or a button does nothing](#a-knob-or-a-button-does-nothing)
- [After a pulled cable, a sleep or another tab](#after-a-pulled-cable-a-sleep-or-another-tab)
- [Record the FM-1](#record-the-fm-1)
- [It crashed](#it-crashed), and how to [report a problem](#report-a-problem)
- [What the log says](#what-the-log-says): every message
- [New versions](#new-versions)
- [Known limits](#known-limits), and what was [not tried yet](#not-tried-yet)

For an installation that went wrong, [see the install page](/install/#wrong).

## The FM-1 is silent

**Look for a yellow bar above the code.** It says why:

| The bar says | What to do |
|---|---|
| `No FM-1 with Strudelino is connected, so what plays on it is silent. Plug it in by USB.` | Switch the FM-1 on and plug it in, with a cable that carries data: some only charge. It needs [the firmware](/install/): **How to install it** leads there |
| `The FM-1 is silent: this site may not use MIDI devices. Allow them in the browser's site settings, then reload the page.` | [Allow MIDI](#midi-permission) |
| `The FM-1 is no longer connected. Plug it in again, and it goes on by itself.` | Plug it in again. Nothing to reload |
| `Another tab plays the FM-1, so this one is silent on it. Reload this page to take it back.` | Reload the tab that you want to hear |
| `The FM-1 runs "J6", not Strudelino, so what plays on it is silent.` | It names what your FM-1 has, as `the official firmware (V16)`. [Install Strudelino](/install/) |
| `The FM-1 does not answer. Is it running Strudelino? If it is, plug it in again.` | Plug it in again. If it stays, switch the FM-1 off and on |
| `The FM-1 is silent: MIDI could not be opened. Close other programs that use the FM-1, then plug it in again or reload the page.` | Close music programs and the install page, then reload |
| `This browser cannot reach the FM-1, as it has no Web MIDI. Use Chrome or Edge.` | Safari has no Web MIDI, and Firefox is not supported for now |
| `The FM-1 is silent: an update of its firmware did not end. Start the installation again.` | Leave the FM-1 on, and press the button of [the install page](/install/): it goes on |
| `The FM-1 is silent: its firmware is too old for this version of Strudelino. Update the firmware.` | **How to update it** leads to [the install page](/install/) |
| `The FM-1 is silent: its firmware needs a newer Strudelino. Change the version in the import line.` | [New versions](#new-versions) |
| `Nothing comes from the FM-1, and it may be silent. If this stays, plug it in again.` | Wait a moment, then plug it in again |
| `The FM-1 is silent: Strudel has changed, and this version of Strudelino cannot run on it. Look for a newer one.` | [New versions](#new-versions) |

The bar goes away by itself. Its `×` closes it until there is another reason.

**No bar? Hold a key of the FM-1.**

If the key is silent too:

1. Turn MASTER up.
2. Look at the headphone jack: with a plug in, the speaker is off.
3. Turn PRESETS to another sound. With the drums, [only eleven keys play](/play/#keys).

If the key sounds, the FM-1 is fine and the pattern does not reach it:

1. Press Ctrl+Enter. The light of PLAY is green while Strudel plays, and red when the code has a mistake.
2. Look for `.lino()` at the end of [the Block](/play/#start-here). Without it, the Block plays in the browser.
3. Look for a `_` before its name, as in `_bass:`. It is muted: take the `_` away.
4. With `all(lino)`, look for `$:` or a name before each pattern. Without one, a pattern plays nowhere.
5. Read [the log](#what-the-log-says). It names a sound that the FM-1 does not have.
6. Look at the sliders: `gain` at 0 or `lpf` at the bottom is silence.

### MIDI permission

The first time, the browser asks whether strudel.cc may use your MIDI devices. Strudelino needs a yes.

If it was a no: click the icon to the left of the address, open the site settings, allow MIDI devices, and reload the page.

## Strudel stops with an error

These are Strudel's own words, when the line that loads Strudelino is missing or wrong:

| Strudel says | What to do |
|---|---|
| `note(...).s(...).lino is not a function`, or `lino is not defined` | Put the line that loads Strudelino at the top of the code |
| `[mini] parse error` | The address is in double quotes or backticks. Put it in single quotes, `'` |
| `Failed to fetch dynamically imported module` | Check the network, then the version in the address |

{{if library}}

If only jsDelivr is down, the same file is on unpkg:

```js
await import('https://unpkg.com/strudelino@{{LIBRARY}}')
```

{{end}}

## Part of the music is missing

**A Block is silent, and the log says that the FM-1 has no such sound.** It has [these sounds](/reference/#every-sound), and no samples. More than half of the patterns that people publish use `gm_` sounds or `piano`, so they play only in part. Leave `.lino()` out of those Blocks and [the browser plays them](/reference/#the-fm-1-and-the-browser-together), in time with the FM-1. With `all(lino)` that is not possible: put `.lino()` on the other Blocks instead.

**The sound is there, but not as in Strudel.** The log names each control that the FM-1 does not have. The rest is in [what the FM-1 does not play](/reference/#what-the-fm-1-does-not-play).

**The drums do nothing over `.midi()`.** `s("bd sd")` sends no notes there. [Write them as numbers](/play/#drums-by-note), or use `.lino()`.

## Notes end too early

**`1 note was cut short` in the log is not a fault.** A dense song shows it now and then. The FM-1 had too much to do for a moment, and ended the note that you hear least, so that the sound never breaks up.

If you hear notes go, there are more than fit. Use fewer notes, a shorter `release`, less `unison` or fewer filters. [How many fit](/reference/#how-many-notes-at-once) depends on the sound: from 44 plain ones to 4 rich ones with drums and echoes.

If much less than that fits, look in the log for `one core`. [The FM-1 then works with half its strength](/reference/#one-core). Switch it off and on.

## It crackles

It should not. The FM-1 gives up notes before it lets the sound break.

1. Look in the log for `The Device was late with its sound`. If it is there, play fewer notes at once, and [report it](#report-a-problem) with the pattern.
2. If it is not, [record over USB](#record-the-fm-1). If the recording is clean, look at the audio cable and at what it is plugged into.

## It is early or late

Strudelino puts the FM-1 in time with the browser's sound. With the computer's own speakers there is nothing to set: on the one computer that was measured, the two were within 2 ms.

**You need a correction when the browser's sound goes through something that adds a delay without telling Chrome.** It happens when the FM-1 itself is the sound output of the computer, which may choose it when you plug it in: the browser's sound then comes out of the FM-1, about 30 ms late. Choose the speakers again in the sound settings, or correct it. Bluetooth and other sound cards may do the same: they were not tried.

**[The test](/self-test/) finds the number**: two clicks, a slider that makes them one, and the line to copy. You can skip what comes before. Or find it in Strudel, with the same hit on both:

```js open
$: s("rim*2").bank("RolandTR909")
$: s("rim*2").lino()
```

1. Wait half a minute. The first time on a computer, or on another sound card, the FM-1 can be up to 20 ms off until then.
2. **One hit**: there is nothing to do. **Two hits**: find out which is first, by muting one.
3. **The FM-1 is first**: add `lino.latencyMs(30)` and evaluate. Raise the number until the two hits are one.
4. **The FM-1 is last**: the same, with a negative number.

**Remove that line before you share the pattern.** It is right only for your computer. More on [`lino.latencyMs()`](/reference/#timing-and-linolatencyms).

If the notes are uneven, now early and now late, the computer is busy: close heavy tabs. After a sleep it lasts some seconds, until the computer has put its clock right. If it stays, [test your FM-1](/self-test/): it measures what gets lost on the way, and how well the FM-1 and the browser agree on the time.

## A note does not end

Press PLAY on the FM-1: it stops, and releases everything. It can happen with plain MIDI, when the end of a note gets lost: Strudel's `.midi()`, a DAW, a keyboard. With `.lino()` each note carries its own length.

## A knob or a button does nothing

[The test](/self-test/) asks for each knob, button and key, and shows which ones answer. If they all do, it is one of these:

- **PLAY and SAVE**: click once on the page. Browsers let a page sound only after a click.
- **Everything, after a reload of the page**: press Ctrl+Enter once. It is the code that connects the page to the FM-1.
- **KNOB 1 to 4**: they turn the `slider()`s of the code. Without one, the screen says `add slider() to your code`. With more than four, [SELECT goes to the others](/play/#more-than-four-sliders).
- **The slider moves, and the note that sounds does not**: [some controls wait for the next note](/play/#notes-that-already-sound).
- **ARP, SEQ and REC** do nothing. [Every control](/play/#every-control) says what the others do.
- **The log says that Strudel has changed**: [look for a new version](#new-versions). The notes still play.

## After a pulled cable, a sleep or another tab

- **The cable came out**: the browser's Blocks go on, and those with `.lino()` are silent. Plug it in again, and they are back by themselves.
- **The computer slept, or the browser froze the tab**: the page connects again by itself. The music goes on from where it is by then.
- **Chrome threw the tab away** to save memory: when you go back, it is a new page, stopped, with the code of your last Ctrl+Enter. What you typed after that is lost. To prevent it, add strudel.cc to the sites that Chrome keeps active, in its performance settings.
- **Two tabs with Strudelino**: the FM-1 follows the one that loaded last. The other stays silent on it, also after a pulled cable, until you reload it.
- **Two FM-1s**: only one plays. Unplug it, and the other takes over.

A frozen and a discarded tab were tried only in a simulator.

## Record the FM-1

The USB cable carries its sound too. In your recording program, choose `Strudelino FM-1` as the audio input: stereo, 44.1 kHz.

- **MASTER does not change the recording.** Turn it down to record in silence.
- **You record all that the FM-1 plays**, its effects and the keys too, in one stereo track. For separate tracks, [mute](/play/#mutes) the other Blocks and record one at a time.
- **The browser's own sound is not in it.** Record that on another track, as the sound of the computer, or play the whole song on the FM-1 with [`all(lino)`](/reference/#a-whole-song-alllino).

Tried on Linux only.

## It crashed

A red screen says `STRUDELINO CRASH`, with some numbers. After a few seconds the FM-1 starts again, says `RESTARTED AFTER A CRASH`, and the page finds it by itself.

1. **Leave it on.** It remembers the crash until you switch it off.
2. **[Read the crash report](/install/#crash)** on the install page. That writes nothing on the FM-1.
3. **[Report it](#report-a-problem)**, with that text.

If it freezes, wait ten seconds before you switch it off: it should start again by itself, and the report says so.

`STRUDELINO SAFE MODE` means that it failed to start twice. [How to get out of it](/install/#wrong). The report can be read there too.

## Report a problem

**First [test your FM-1](/self-test/)**, if it is about the connection, the sound, the time, or a knob, button or key. It takes about five minutes, writes nothing on the FM-1, and gives a text to paste. To say how the test went, also when all is well, paste it in [a beta report](https://github.com/spippoli/strudelino/issues/new?template=beta-report.yml).

For any other problem, [open an issue on GitHub](https://github.com/spippoli/strudelino/issues/new), in English if you can. Both are public: leave out names and serial numbers. Without an account there, answer where you read about Strudelino. Write:

- **what you did, what happened**, and what you expected
- **the code**, as short as it can be and still go wrong
- **the lines of the log that begin with `[lino]`**. The one that says `Connected to the Device` has the versions
- **your computer**: system, browser, and what the sound goes through
- the text of [the test](/self-test/)
- after a crash, [the crash report](/install/#crash)

## What the log says

Strudel's log is the `console` tab of its panel. The lines of Strudelino begin with `[lino]`. "The Device" is an FM-1 that runs Strudelino. The names and numbers here are examples.

A message about notes comes once for each evaluation.

### The connection

| Message | What it means, and what to do |
|---|---|
| `Connected to the Device: Strudelino FM-1 firmware X.Y.Z, protocol X.Y, Library X.Y.Z.` | All is well. A firmware that you built yourself is `a development build` |
| `No Device is connected: patterns with .lino() are silent. The Device is an FM-1 running Strudelino, on USB.` | Switch it on and plug it in. The page finds it by itself |
| `No Device is connected: MIDI access was refused, so patterns with .lino() are silent. Allow MIDI devices for this site in the browser's site settings, then reload the page.` | [Allow MIDI](#midi-permission) |
| `No Device is connected: MIDI could not be opened, so patterns with .lino() are silent. Plug the Device in again, or reload the page, to try again.` | Close other programs that use the FM-1 first |
| `No Device is connected: this browser has no Web MIDI, so patterns with .lino() are silent. Use Chrome or Edge.` | Safari has none, and Firefox is not supported for now |
| `No Device is connected: an FM-1 was found but did not answer, so patterns with .lino() are silent. Is it running Strudelino?` | Plug it in again, or switch it off and on |
| `An FM-1 is connected, but it runs "J6", not Strudelino.` | [Install Strudelino](/install/) |
| `An FM-1 is connected, but an update of its firmware did not end.` | Go on from [the install page](/install/) |
| `Another page has the Device: patterns with .lino() are silent here. Reload this page to take the Device back.` | Another tab has the FM-1 |
| `2 Devices are connected: only the first one plays.` | Unplug the one that you do not want |
| `The Device let this page go: it restarted. Connecting again.` | Nothing to do. If it comes back often, try another cable or port, and [report the line](#report-a-problem). After the colon it says what happened, as the next ones |
| `this page did not run for 8 seconds` | The browser had stopped the page, or the computer slept |
| `it sent nothing for 6 seconds`, `its messages of 6 seconds were lost on the way here`, `its messages were held up for 6 seconds on the way here`, `its messages came through, but no answer reached it` | Something between the FM-1 and the page: cable, port, or a computer that is too busy |
| `Nothing comes from the Device: patterns with .lino() may be silent until it is heard again.` | Wait a moment, then plug it in again |
| `The Device renders sound on one core: a reduced mode, with fewer notes at once and supersaws in mono.` | [One of its two cores does not work](/reference/#one-core). Switch it off and on to try again |

### Sounds and controls

| Message | What it means, and what to do |
|---|---|
| `The Device has no sound "gm_piano": its notes are silent.` | Choose [one that it has](/reference/#every-sound), or leave `.lino()` out of the Block |
| `The Device does not play vowel: the notes play without it.` | [What it does not play](/reference/#what-the-fm-1-does-not-play) |
| `The Device does not play note on drums: the hits play without it.` | Drums have [their own controls](/reference/#drums) |
| `The Device does not play fuzz on drums: the hits play without it. Use distort, which each hit has for itself.` | `fuzz` is for the synths |
| `The Device has no Kit "RolandTR909": its drums play with techno.` | It has [four Kits](/reference/#the-four-kits) |
| `The Device plays at most 7 oscillators: notes with a higher unison play with 7.` | Nothing to do |
| `The Device plays unison on supersaw only: the notes of other sounds play without it.` | The same for `detune` and `spread`: use [`supersaw`](/reference/#supersaw) |
| `The Device plays fm with sines: notes with fm and another sound, as "square", play with a sine.` | [FM](/reference/#fm) |
| `The Device does not play fm on noises: those notes play without it.` | Nothing to do |
| `The Device has one distort shape, its own: notes with the shape "fold" play with that one.` | [Distortion](/reference/#distortion) |
| `The Device's delay is at most 1 second long: a longer delaytime plays as 1.` | Shorten `delaytime`, or `delaysync` at a slow tempo |
| `The Device has one delay for all: "bass" and "lead" ask for a different delaytime, and the latest note with delay decides.` | The same for the reverb. Give the Blocks one value |
| `The Device does not play duckonset: the notes that go down do so at once.` | [Ducking](/reference/#ducking) |
| `No Part is left for "pad": the Device has 4 synth Parts. It shares Part 1.` | More than four synth lines. [Choose which ones share](/reference/#parts-a-place-for-each-block). A line without a name is one of `the Blocks without a label that play "sawtooth"` |
| `The Device keeps 4 sounds of .keys(): "pad" is left out.` | Mute a Block that ends with `.keys()` |
| `The Device has no sound "gm_piano": the keys do not get it.` | A Block with `.keys()` needs [a sound that it has](/reference/#every-sound) |

### Too many notes, or late

| Message | What it means, and what to do |
|---|---|
| `1 note was cut short: the Device had too much to render to be on time.` | Not a fault. [Why](#notes-end-too-early) |
| `Too many notes at once for the Device: some are left out.` | More in one second than can be sent. Play fewer notes at once |
| `3 notes were left out: too many were waiting on the Device.` | The same |
| `3 notes reached the Device late, and played late.` | The computer was busy. Close heavy tabs. If it stays, try [`lino.latencyMs(30)`](/reference/#timing-and-linolatencyms) |
| `3 notes reached the Device too late to play.` | The same |
| `The Device was late with its sound: you may have heard a crackle.` | It should not happen. Play fewer notes at once, and [report it](#report-a-problem) with the pattern |
| `2 frames reached the Device damaged, and were left out.` | Something went wrong on USB. Try another cable or port |
| `2 bundles of notes never reached the Device.` | The same |
| `2 frames reached the Device by the wrong path, and were left out: a fault of this firmware, please report it at https://github.com/spippoli/strudelino/issues` | [Report it](#report-a-problem) |

### The code

| Message | What it means, and what to do |
|---|---|
| `"x" is not a note: it is left out.` | A pitch, `octave`, `gain` or `velocity` that is not a note or a number |
| `"x" is not a level: the keys do not get that sound.` | The same, on a Block with `.keys()` |
| `pan takes a number, not "x": the notes play without it.` | Correct the value. For `ftype` it lists the names that it takes |
| `.lino() takes a Part from 1 to 4, such as .lino(2), or nothing: 7 is not one.` | Nothing plays until it is corrected. A pattern does not go there: `a pattern or an object is not one` |
| `lino.latencyMs() takes a number of milliseconds from -100 to 1000, such as lino.latencyMs(30): 2000 is not one.` | The same |
| `The function given to setGainCurve() does not give a number: levels are played without it.` | Correct the function |
| `The code was not evaluated: x is not defined` | You pressed SAVE, PLAY or a mute button. After the colon is Strudel's reason |
| `The browser lets Strudel play only after a click on the page: click on it once, then press the button again.` | Once for each time that you open the page |

### Versions, and a Strudel that changed

| Message | What it means, and what to do |
|---|---|
| `Strudelino X.Y.Z is out. To use it, change the import line to: await import('https://cdn.jsdelivr.net/npm/strudelino@X.Y.Z')` | Copy the line [when you want](#new-versions) |
| `Strudelino X.Y.Z is already running. To use X.Y.Z, reload the page.` | You changed the version in the line. Reload, then press Ctrl+Enter |
| `The Device speaks protocol X.Y (firmware X.Y.Z) and Strudelino X.Y.Z speaks X.Y: update the firmware. Patterns with .lino() are silent until then.` | [Update the firmware](/install/). If it says `update Strudelino`, [change the line](#new-versions) |
| `Strudelino X.Y.Z cannot start: something else on this page already uses the name lino`, `cannot start: something else on this page already uses the name .lino()`, `cannot start: something else on this page already uses the name .keys()`, `cannot start: something else on this page already uses the name fuzz` | Your code, or something that it loads, gives this name to something else. The same for `drift`. Rename it, and reload the page |
| `Strudel has changed, and Strudelino X.Y.Z cannot run on it. Missing: getClockBridge. Look for a newer version of Strudelino.` | strudel.cc is new, and this version does not know it. [New versions](#new-versions) |
| `Strudel has changed: the Device's knobs do not move sliders with Strudelino X.Y.Z. Their values have other names. Look for a newer version of Strudelino.` | The notes still play |
| `Strudel has changed: with Strudelino X.Y.Z, PLAY, SAVE and the mute buttons do nothing, and the lights of the buttons stay off. Missing: strudelMirror.stop. Look for a newer version of Strudelino.` | The notes still play. It can also say that `ALGORITHM does not undo`, or only that `the mute buttons do nothing` |
| `Strudel's gain curve cannot be read on this page: setGainCurve() does not change the Device's levels.` | The rest works |

## New versions

A pattern loads the exact version that its first line names. So it never changes by itself, and what you share goes on sounding as it did.

**The line.** When a newer version is out, the log says so once, with the line to copy. Put it in place of the old one, reload the page and press Ctrl+Enter. A stable version hears only of stable ones, a beta of betas too.

**The firmware.** [The install page](/install/) says which version your FM-1 has, and updates it.

They need not have the same number. When they do not understand each other, the bar above the code says which one to update.

## Known limits

- **More than half of the published patterns play only in part**, as they use `gm_` sounds or `piano`. [What to do](#part-of-the-music-is-missing).
- **One core is a reduced mode.** On an FM-1 whose second core fails, [fewer notes fit](/reference/#one-core) and supersaws are mono.
- **Over plain `.midi()`, drum patterns without `note` are silent**, and a note can hang. [Plain MIDI](/play/#plain-midi).
- **The browser's own sound is not in the USB recording.** [Record the FM-1](#record-the-fm-1).
- **PLAY needs one click on the page first**, and so does SAVE.
- **`lino.latencyMs()` is to be removed before you share a pattern.** It is right for one computer. [It is early or late](#it-is-early-or-late).
- **From about 4 to 44 notes at once**, by [what each one uses](/reference/#how-many-notes-at-once).
- **Nothing is saved on the FM-1.** Switching it off forgets the sounds. The code has them.
- **ARP, SEQ and REC do nothing.**

### Not tried yet

What these pages say was checked on one FM-1, on Linux: Strudel with Chrome, and [the test](/self-test/) with Brave too. Some details were tried only in a simulator. Nobody has tried:

- **the first FM-1s**, with the memory chip `0x856014`. Those sold since autumn 2026 have `0xB36014`, as the one that was tried. It matters when you [install](/install/)
- **Windows and macOS**
- **Edge**. It is made from the same code as Chrome
- **Bluetooth headphones or speakers, and USB sound cards**, for the browser's sound
- **a crash report** from an FM-1 that really crashed
- **a keyboard in the MIDI jack** of the FM-1
- **a screen reader** on these pages

If you have one of these, [test your FM-1](/self-test/) and [say how it went](#report-a-problem), also when all is well.
