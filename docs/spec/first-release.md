# Spec: the first public release

What Strudelino 1.0 contains, the order in which it is built, and what is still unproven. Agreed with the user on
2026-12-20.

This file says **what** to build. The reasons are in the ADRs, and the measurements are in the tickets: both are linked,
not copied. If this file and an older ticket disagree, this file wins. Words such as Device, Library, Part, Kit, Binding
and Block are defined in the [glossary](../../GLOSSARY.md).

## Goal

A firmware for the M-VAVE FM-1 and a Library for the unmodified strudel.cc. The user loads the Library with one line,
ends a pattern with `.lino()`, and the Device plays it. The Device's knobs, buttons and keys act on the code and the
sound.

People who already use Strudel come first, FM-1 owners discovering Strudel second. The main genres are techno, trance,
2-step/UK garage and synth punk. The order of priorities is in [CLAUDE.md](../../CLAUDE.md).

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@1.0.0')
bass: note("a1 a2").s("sawtooth").lpf(slider(800, 100, 5000)).fuzz(.5).lino()
drums: s("bd*4, ~ cp, hh*8").bank("techno").lino()
```

## What to build

### 1. Sound

Details: [ADR 0002](../adr/0002-engines-parts-and-shared-voices.md), [ADR 0004](../adr/0004-one-shared-delay-and-reverb.md),
[sound character](https://github.com/spippoli/strudelino/issues/7),
[stabs, leads and limits](https://github.com/spippoli/strudelino/issues/31),
[effects costs](https://github.com/spippoli/strudelino/issues/30).

**Engines and Parts**

- Three Engines: Synth, Drums and FM. Five Parts: one for drums, four for synths. A synth Part plays Synth or FM.
- Synth sounds: `sawtooth supersaw triangle square pulse sine white pink brown`, with Strudel's short aliases.
- Drum sounds: `bd sd hh oh cp rim lt mt ht cr rd`, in four Kits: `techno` (default), `trance`, `garage`, `punk`.
- Each drum sound has one voice. A new hit cuts the previous one, and `hh` always cuts `oh`. Hats and cymbals run at 1x
  oversampling.
- FM: two sines. Any note with `fm` uses it.
- Supersaws are stereo with two working cores and mono with one.

**Filters and saturation**

- Default: the 12 dB filter that clips inside its resonance. `ftype('ladder')` and `ftype('24db')` select the 24 dB ladder.
- Saturating stages run at 2x oversampling with the averaged clip `x / sqrt(1 + x*x)`. Before a fuzz, the default filter
  keeps its old clip.
- Oscillators always drift slightly, and `drift` sets how much.
- No built-in punch on the attack.

**Effects**

- One delay, up to 1 second, that bounces left and right and gets darker. One reverb. One limiter, always on.
- `distort` acts on each note and keeps its volume nearly constant from 0 to 3. `fuzz` acts on a whole synth Part, always
  at 2x, with part of the lows going around it.
- A new delay time arrives through a short crossfade, without a pitch change.

**Voices**

- All Parts share one budget, counted by cost, with a ceiling of 75 % of a core.
- A new note takes the quietest released voice, then the oldest voice of the Part that uses most.
- If a block still risks being late, the weakest voice is dropped. Effects never give way.
- Notes of a Part with the same pan and sends are mixed once, not one by one.
- If the second core fails, the Device goes on with one core until power-off (`cpu2_fallback = true`). There is no
  setting. The Library says so once in the log, and the self-test page reports it. One core is a documented reduced mode.

**Output**

- About 44.1 kHz, in blocks of 256 frames.
- With nothing in the headphone jack, both sides go to the FM-1's speaker, at half each: by itself it plays the left one only. With a
  plug in, and over USB, the sound is in stereo: with a plug in, tested in the simulator only.
- The computer records one stereo mix over USB, taken after the limiter and before MASTER, with the longer buffer on
  ([USB recording](https://github.com/spippoli/strudelino/issues/33)).

**Limits that block a PR**, measured as described in
[the ticket that set them](https://github.com/spippoli/strudelino/issues/31):

| Measure | Limit |
|---|--:|
| Aliasing without fuzz, up to note 88 | -60 dB |
| Aliasing with fuzz, up to note 88 | -55 dB |
| Aliasing of FM, up to note 69 | -55 dB |
| Noise | -90 dB |
| Zipper noise, cutoff jumping every 10 ms | -80 dB |

A drum loop has no aliasing limit: its hats alias on purpose, and no hit has a pitch to measure it on. Its level stays within 1 dB
of the prototype's that the user chose, nothing clips, and its hits end in silence.

The reference sounds are the six patterns, the six stabs, the five leads, a drum pattern and an FM sound.

### 2. Controls a pattern can use

Names, units, defaults and envelope rules are Strudel's, as read in the
[controls research](https://github.com/spippoli/strudelino/blob/research/strudel-sounds-and-controls/docs/research/strudel-sounds-and-controls.md).
Aliases work too. Only `fuzz` and `drift` are ours.

| Group | Synth and FM | Drums |
|---|---|---|
| Note and level | `note octave gain velocity postgain clip pan` | `gain velocity postgain clip pan` |
| Amplitude envelope | `attack decay sustain release` | `decay`: how long the hit lasts |
| Low-pass | `lpf lpq lpenv lpattack lpdecay lpsustain lprelease ftype drive` | - |
| Other filters | `hpf hpq bpf bpq` | `hpf` |
| Pitch | `penv pattack pdecay vib vibmod` | - |
| Oscillators | `unison detune spread` (supersaw), `pw` (pulse), `drift` | - |
| FM | `fm fmh fmenv fmattack fmdecay fmsustain` | - |
| Distortion | `distort distortvol shape fuzz` | `distort distortvol shape` |
| Sends | `delay room` | `delay room` |
| Whole Device | `delaytime delaysync delayfeedback roomsize` | the same |
| Ducking | `orbit duckorbit duckattack duckdepth` | the same |
| Kit | - | `bank` |

- Setting one envelope control drops the defaults of the others, as in Strudel.
- Without `clip` or `decay`, a drum hit plays to its end.
- Other `distort` shapes play with ours, with a message.
- Everything else is ignored with a message and the note still plays. This includes `noise`, `hpenv`, `dry`, `n` as a
  number of harmonics or as detune, other `room*` controls, and `note` and `speed` on drums.
- A sound the Device lacks, such as `gm_*` or piano, is silent, with a message.
- Messages appear once per name at each evaluation, in Strudel's log.

### 3. Library

Details: [ADR 0003](../adr/0003-patterns-reach-the-device-through-an-output.md),
[ADR 0001](../adr/0001-knobs-drive-strudel-sliders.md), [ADR 0007](../adr/0007-library-on-npm-served-by-jsdelivr.md).

- `.lino()` sends a pattern to the Device, and `all(lino)` a whole song. `.lino(1)` to `.lino(4)` choose a synth Part.
- Otherwise the Library chooses the Part, from the label or else from the sound. Synth lines beyond the fourth share a
  Part, with a message.
- `.keys()` makes a line a sound for the Device's keys only: up to four of them, on the Parts that the patterns leave free. A new one is
  chosen by itself. The screen names it, by its label or else by its sound.
- `lino.latencyMs(30)` plays the Device's pattern notes later, or earlier with a negative number, from -100 to 1000. A fixed
  correction of 3 to 4 ms is built in ([delay measurements](https://github.com/spippoli/strudelino/issues/34)).
- Knobs move the standard `slider()` through a Binding. Steps, acceleration, curve and undo are in the
  [knob prototype](https://github.com/spippoli/strudelino/issues/5).
- At load, the Library checks the page internals it needs and its own names, and says clearly what is missing.
- It never bundles Strudel packages. It is a single file that loads no other code.
- It looks for a newer version without delaying sound, and says so in one log line.

Problems already known to solve: evaluating again during the download doubles the `$:` Blocks, and the first notes after
play can go to the wrong Part ([pattern API](https://github.com/spippoli/strudelino/issues/10)). PLAY, SAVE and the mute
buttons must wait for the evaluation before them.

### 4. Protocol

Details: [ADR 0005](../adr/0005-timed-notes-over-sysex.md), the
[protocol research](https://github.com/spippoli/strudelino/blob/research/usb-protocol/docs/research/usb-protocol.md)
(candidate C, with byte layouts) and its [test on the FM-1](https://github.com/spippoli/strudelino/issues/21).

The specification is [protocol/protocol.md](../../protocol/protocol.md), with examples that the tests of both sides read
in [protocol/examples.json](../../protocol/examples.json). It starts from candidate C, and its control list comes from
section 2, not from the research.

- **To the Device**: timed notes with their whole sound; ducking events; a Part's `.keys()` sound; the delay time
  without a note; a knob's new value for held and waiting notes; "forget waiting notes and release"; names, Blocks, values
  and positions of four sliders with their group; playing, edited or mistake; the states of six Blocks; hello and goodbye.
- **To the page**: encoder counts, buttons and keys as plain MIDI; a question every second, which also keeps the clock
  aligned; versions, the number of working cores and error counts.
- A held note follows a knob only when the slider feeds the control directly, as in `.lpf(slider(500))`. Otherwise the
  next notes carry the new value. Envelope times and sustains, and the few controls that choose a kind of sound, wait for the next note
  always: the protocol lists them.
- The Library stays well below 268 frames a second, answers a knob at once and draws later. The Device reads encoders and
  SysEx in the interrupt.
- The Device never knows the tempo ([tempo](https://github.com/spippoli/strudelino/issues/32)).
- After 1.0 the protocol only grows by additions.
- **Stock `.midi()`**, without the Library: channels 1 to 4 are the synth Parts, channel 10 the drums with General MIDI
  note numbers, plus a few common CCs. Up to 32 of its notes are held: one more takes the place of the oldest.

### 5. Knobs, buttons, keys and screen

Details: [ADR 0006](../adr/0006-buttons-act-on-the-code-keys-play-the-device.md) and the full tables in
[Decide what keys, buttons and screen do](https://github.com/spippoli/strudelino/issues/12).

| Control | With Strudel | Without Strudel |
|---|---|---|
| KNOB 1-4 | the four sliders of the group | fixed controls of the chosen Part |
| SELECT, HOME | change group, first group | the same |
| PLAY | play and stop, releasing all notes | releases all notes |
| SAVE | evaluates | - |
| FX, SEL, ENV, LFO, EDIT, GLO | mute Blocks 1 to 6 | - |
| ALGORITHM | undo and redo | - |
| PRESETS | the Part or `.keys()` sound the keys play | the same |
| OCT-, OCT+ | move the keys by an octave | the same |
| MASTER | output volume | the same |
| ARP, SEQ, REC | - | - |

- Until PRESETS is turned, the keys play the first Part in use.
- Keys sound at once, at a fixed level ([key velocity](https://github.com/spippoli/strudelino/issues/24)). No pattern
  receives them.
- The screen shows four fixed rows with name, Block and value. Sound and controls never wait for it.

### 6. Without Strudel, reconnection and errors

Details: [ADR 0008](../adr/0008-device-plays-alone-and-the-code-wins-on-return.md), with the knob groups and the table of
errors in [its ticket](https://github.com/spippoli/strudelino/issues/23), and the
[tests in Chrome](https://github.com/spippoli/strudelino/issues/35).

- The last sound of each Part stays playable. Nothing is saved to flash and nothing survives power-off.
- The knobs move the sound that the keys play, from the value it has. A key that is held follows `lpf`, `lpq`, `room` and `delay`, and
  `fuzz` if it began with some: a fuzz that might come would take the room of half the keys. `lpf` at the top is no filter. The
  drums change all together, with `decay`, `distort`, `delay` and `room`.
- The page counts as gone when the cable is pulled, when it says goodbye, or after 5 seconds without an answer.
- The Library connects and reconnects by itself, the pattern never waits, and the code's values win on return.
- Without a Device, `.lino()` lines are silent and the page shows a notice. This is also what someone without an FM-1
  gets from a shared pattern; lines without `.lino()` play in the browser as usual.
- The notice is a bar above the code, in a place of its own: it never covers the code nor takes the keyboard, and it can be closed until the
  reason changes. If the page has no place for it, the log says it.
- When the FM-1 that is connected runs another firmware, the notice names it, and links to how Strudelino is installed.
- With more than one Device, the first is used, until it goes.

### 7. Installing and publishing

Details: [ADR 0009](../adr/0009-install-from-our-own-page.md), [ADR 0007](../adr/0007-library-on-npm-served-by-jsdelivr.md).

- One page of ours installs, updates and leaves the firmware, with a recovery table. `/update` leads to it.
- Identity `FM-1_5466` plus six version digits. Every package contains the update loader.
- `firmware-v…` tags build a signed draft release, and `library-v…` tags stage an npm version. A person approves each.
  After 1.0, betas of the firmware are numbered as patches 90 to 99 of the version before ([releasing](../../firmware/RELEASING.md)).
- `fmhub.json` is in the repo root. The user submits to The Firmware Hub with 1.0.

### 8. Site, examples and self-test

Details: [documentation, examples and beta](https://github.com/spippoli/strudelino/issues/37).

Six pages (Start; Install, update, leave; Play; Reference; Examples; Problems), eight CC0 example patterns, a guided
self-test page with a report to paste, and a short video filmed by the user ([plan](../video.md)). The install page shows what the FM-1 remembers of a
crash, until it is switched off, to paste in an issue.

The self-test is at `/self-test/`, and other pages lead to it. It speaks to the Device with the Library's own code, and writes nothing on it. The firmware
does not report its flash chip: `fm1-base` reads it at every start and keeps only whether it is one that it knows, and leaves it out of the identity on purpose, as
The Firmware Hub's installer then finds no FM-1. So the page asks the tester, who can read it in a backup made with M-Flasher.
It finds the number for `lino.latencyMs()` by ear, with the Library's own clocks, and asks for the cable last: a computer may move its sound to an FM-1 that is plugged in, and Chrome then needs
most of a minute to say again when that sound is heard. The report is pasted by hand in the "Beta report" form on GitHub.

The documentation must state these limits:

- more than half of the published patterns use `gm_*` or piano and play only in part
- one core is a reduced mode
- drum patterns without `note` are silent over stock `.midi()`, where a note can also hang
- the browser's own sound is not in the USB recording
- PLAY needs one click on the page first
- `lino.latencyMs()` should be removed before sharing a pattern

## How it is built

| Folder | Content | Licence |
|---|---|---|
| `firmware/` | the app, with `fm1-base` as an unmodified submodule | GPL-3.0-or-later; `fm1-base` stays MPL-2.0 |
| `library/` | TypeScript, built into one file | AGPL-3.0-or-later |
| `protocol/` | the specification and the shared examples | GPL-3.0-or-later |
| `site/` | documentation, install page, self-test | AGPL-3.0-or-later; example patterns CC0; parts taken from `fm1-base` stay MPL-2.0 |

- `fm1-base` is pinned at `d79031f`, with `ble = false` and `link = false`
  ([when to update it](https://github.com/spippoli/strudelino/issues/36)). It has `plat_sysex_take()`,
  [which we proposed](https://github.com/charlesvestal/fm1-base/pull/134).
- Prototypes are references for sound and behaviour. Their code is not merged as it is.
- Tests, and which of them block a PR, are in
  [Decide how to test without an FM-1](https://github.com/spippoli/strudelino/issues/28), with the limits above.

## Build order

Each stage that touches the firmware ends with a check on the user's FM-1. **Every install needs the user's go-ahead.**

1. **One note, end to end.** Repo structure, CI, the protocol specification, and a `sawtooth` note from strudel.cc played
   by the Device at its time stamp.
2. **Synth Engine.** All synth controls, both filters, the voice budget, two cores and fallback, sound measurements in CI.
3. **Effects, Drums and FM.** Then the CPU load with everything on.
4. **Knobs, screen, buttons and keys.** Bindings, mutes, `.keys()`.
5. **On its own and back.** Use without Strudel, reconnection, notices, stock `.midi()`.
6. **Install page and release pipelines.** Install, update, interruption and leaving, on the real FM-1.
7. **Site, examples and self-test.**
8. **Closed beta, public beta, 1.0.** Conditions are below.

Stages 6 and 7 can overlap with 4 and 5. The rest is in order.

## Before the betas and 1.0

The full lists are in [how to test](https://github.com/spippoli/strudelino/issues/28),
[how to install](https://github.com/spippoli/strudelino/issues/27) and
[the beta plan](https://github.com/spippoli/strudelino/issues/37).

- **Closed beta**: the release checks pass on the user's FM-1. 3 to 5 people, with at least one flash chip `0x856014`,
  one Windows and one macOS.
- **Public beta**: install, update and return to the official firmware worked on **both** flash chips. This is never
  relaxed, for 1.0 either.
- **1.0**: at least 4 weeks of public beta, 2 of them without changes to protocol, API or install, and the six conditions
  in the beta plan.

Only the user can: create the npm account with two-factor authentication, approve releases, judge the sound, film the
video, publish the posts and submit to the Hub.

## Not verified yet

Each item belongs to the stage that can settle it.

**Stage 1**

Checked on the user's FM-1 on 2026-12-21 ([results](https://github.com/spippoli/strudelino/issues/48)): the fixed
correction, the clock kept aligned, the frames read in the interrupt, and no note left hanging. The simulator's
`--serve` mode passes our plain MIDI out (`library/tests/simulated.test.ts`). On 2026-12-22 the live strudel.cc loaded
the trial version `0.0.1-trial.1` from jsDelivr and from unpkg.com, both identical to the build
([publication](https://github.com/spippoli/strudelino/issues/49)). Still open:

- Heavy page: on 2026-12-21 notes were up to 19 ms off in the first 40 seconds after play. On 2026-12-24 it was 6 ms at
  most, and the difference is not explained.

Settled on the FM-1 on 2026-12-24:

- **Notes in the first seconds after play** ([results](https://github.com/spippoli/strudelino/issues/81)). The error comes
  from the browser's side, Chrome's audio clock and Strudel's conversion of it: up to 6 ms in the first 10 seconds, then
  within 3 ms. Our clock stays within 0.5 ms. With nothing playing in the browser, Chrome's audio clock steps by up to 10 ms
  after 30 s of silence, and the notes with it. The Library kept Strudel's conversion then. Since 2026-12-25 it has its own
  ([why](https://github.com/spippoli/strudelino/issues/80)): Chrome's answers about its output are up to 20 ms off in the first
  half minute, and the pace of its audio clock is not. The Library remembers the delay between the two from one page to the
  next, in the browser's `localStorage`, and a constant at -140 dB keeps the sound card on. The first time, and on another
  sound card, it still starts with Strudel's conversion. By the microphone, a Block with `.lino()` then stays within 2 ms of
  those in the browser from the first seconds.
- **The session lost once after a stop** ([findings](https://github.com/spippoli/strudelino/issues/82)). It did not come
  back in 293 stops on the FM-1, nor in over 2,000 with the simulated Device. The cause is not known. After such a silence
  the Library connects again by itself, and the log says where the messages stopped: tested in the simulator only. A fault
  found on the way is fixed, also in the simulator only.

**Stage 2**

Measured on the user's FM-1 on 2026-12-25 ([results](https://github.com/spippoli/strudelino/issues/80)): what every sound,
filter and effect costs. With those costs the 75 % ceiling holds, and it is confirmed with the user: no late block in 20,000, in
the two hardest songs on two cores. Under a dense song no note in 14,400 was missing, and after the first minute they stayed
within 1.3 ms, on two cores, with a heavy page and on one core. When the second core stops, the music goes on with one. A dense
song is then 1 dB quieter, and a chord that fits is as loud.

By ear, the same day, through the USB audio: the reference patterns, stabs and leads are fine. Neither the old and the new fuzz on
the punk bass, nor the quietest and the oldest released voice, could be told apart: the new fuzz and the quietest stay. The acid
line and the trance gate sound as the browser's, the acid line 3.6 dB quieter. The change to one core has no click. Still open:

- The noise of the analogue output. The tones that were lost there on 2026-12-25 came from a faulty lead, as the user found: while it
  held, the left, the right and what is equal on both sides all arrived.
- What the analogue output does in the one late block when the second core stops.

**Stage 3**

Measured on the user's FM-1 on 2026-12-26 ([results](https://github.com/spippoli/strudelino/issues/122)): the RAM layout starts, also
after power-off, and what drums, FM and every effect cost is in `firmware/costs.c`. Drums and reverb took two to three times their
estimates and were made cheaper. The 75 % ceiling holds: no late block in the densest songs, on one core and on two, the worst at
94 %. The USB recording had no break in five minutes with the longer buffer, and no note in 7,200 was missing. When the second
core stops, the music goes on with one.

By ear, the same day, through the USB audio: FM, the drums and their controls, the delay and its crossfade, the reverb, ducking and
the dense songs are fine, also on one core and from Strudel. Still open:

- The noise of the analogue output.
- Strong FM on high notes misses -55 dB. The limit stops at note 69.

**Stage 4**

Checked on the user's FM-1 on 2026-12-26 ([results](https://github.com/spippoli/strudelino/issues/134)): every key, button and
encoder works, the screen is readable, and 256 clicks and 4x acceleration stay. On the live strudel.cc the knobs, turned while
typing, the mute buttons, PLAY, SAVE and the keys do what the guide says. A click reaches the new value in about 3 ms, 14 at most. No
click in 2,900 was lost, half of them with the whole screen drawn at every frame. After a pulled cable, a power-off and a reloaded
page, with a key held, the page connects again by itself and no note hangs. A note that a knob can move costs 0.2 to 0.3 % of a core
more, and no block was late in the densest songs, on one core and on two: the worst at 93 %. Still open:

- One late block is counted at each start, before any sound. The cause is not known.

**Stage 5**

Checked on the user's FM-1 on 2026-12-27 ([results](https://github.com/spippoli/strudelino/issues/176)): the knobs without Strudel, on synths and drums and on
battery, the code that wins on return, the notices for a pulled cable, a second tab and a refused MIDI permission, and stock `.midi()`. No block was late in the
densest songs, on one core and on two: the worst at 97 %. At the hardest use without the Library none was late either. A plain MIDI note sounds 10 ms
after it is sent, 14 at most, while the screen is still, and 60 of 60 notes among 10,000 other messages were played. Found there and corrected: `decay` was hardly heard, notes hung
when the cable was pulled, and after a real suspend the notes were out of time for half a minute. Still open:

- After a suspend, while the computer's time service puts its clock right (up to 11 seconds were seen), the notes are uneven: up to 165 ms off in the first two
  seconds of it and 99 ms in the others, worked out from what the page recorded. Seen on one computer, with Ubuntu's chrony.
- Recognising an FM-1 that runs another firmware: [settled](../research/telling-an-fm1-with-another-firmware.md) by the identity that each gives to
  the update protocol. Tried on 2026-12-27 on the user's FM-1 with V15, V16, Felucca and an update that did not end: the notice names each.
- A tab that Chrome freezes or discards: settled in the simulator, with the live strudel.cc (`library/tests/live-away.test.ts`).
  The page connects again by itself within a few seconds, its notes are on time, and those it missed are not played. A discarded tab is a new page: Chrome
  loads it with the code of the last evaluation, stopped. Chrome never keeps a page that asked for Web MIDI for its back button, so it is a new page too.

**Stage 6**

Checked on the user's FM-1 on 2026-12-27 ([results](https://github.com/spippoli/strudelino/issues/199)), from Chrome on Linux, with a full copy of the flash compared after each write: installed from V15, V16
and Felucca, updated from our previous version, with the cable out about half way and the FM-1 on, and left for V15, V16 and, from the Hub's page, Felucca. Found there: an
install does **not** go on after the FM-1 was switched off, against what `fm1-base` says ([ADR 0009](../adr/0009-install-from-our-own-page.md)). Still open:

- What an FM-1 does when it goes off half-written. It is not to be tried: it may need a board on its USB lines to start again.
- Whether our firmware should protect itself from that, as ChoralRoot's does with a small program in its first sector.
- m-bootloader, and the recovery table: safe mode, the calibration, REC at power-on and the download mode after four failed starts
  were read in `fm1-base`'s sources, not tried.
- The faster way of writing that the page uses on Windows and macOS: simulator only.
- That no other firmware uses `FM-1_5466`: free on 2026-12-27 among 613. Check again before the first release, with
  `firmware/tools/identity_free.py`.
- That the Hub skips a release without a `.fwsc`: its rules say so. To be seen after the first ones.
- That the Hub resumes our interrupted installs: its page has the code for it. To be tried once we are listed.
- The release workflows, until the first tag: they were checked piece by piece on a computer, never run on GitHub. The one that puts the page online ran on 2026-12-27.

**Stage 7**

Tried by the user on their FM-1 by 2026-12-28, on Linux, before the check of the stage ([its steps](../../bench/README.md#stage-7-the-site-the-examples-and-the-self-test)): the eight
examples, approved by ear; the drawing of the panel; the self-test in two sittings, with Chrome and with Brave (0 of 807 messages lost, the clock within 0.06 ms, 48
controls, delay 0 ms by ear, the cable out and back); and the crash report, without a crash. Still open:

- The self-test when the computer plays through the FM-1.
- A crash report from an FM-1 that crashed.
- The pages with a real screen reader. Tests check them with axe, the keyboard and a zoom of 200 %.
- A keyboard in the MIDI jack.

**Stages 7 and 8**

- Flash chip `0x856014`, any FM-1 other than the user's, and how many have a faulty second core.
- Windows, macOS, Edge, Bluetooth and USB sound cards.
- The port's name on Windows. Chrome shows the name that Windows gives, and Windows puts `2- ` before that of a second unit of the same model
  ([Microsoft](https://microsoft.github.io/MIDI/kb/how-midi1-port-names-are-generated/)). The Library looks for a name that *begins* with `Strudelino FM-1`, so it
  would not find `2- Strudelino FM-1`. Whether one FM-1 alone gets it, in another USB socket, is not known.
- The rules of the places where the beta is announced.

## Out of scope

- Sample playback, and a substitute for sounds the Device lacks
- A sequencer, menus or stored presets on the Device
- Bluetooth MIDI and Ableton Link
- A Strudel fork, or changes contributed to Strudel
- Felucca code or its protocol
- Separate Parts in the USB recording
- Key velocity and pressure, keys recorded into the code, `held()`
- Buttons assigned by the user, solo, tap tempo
- Pitched drums, and an octave-below oscillator: a second line does it
- `phaser`, `compressor`, `tremolo`, `vowel`, `crush`, `coarse`, `djf`
- A separate delay or reverb for each orbit
- An automatic delay correction with the microphone
- USB noise on the analogue output when the Device and an audio interface share one computer
