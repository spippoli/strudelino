# The Strudelino protocol

How the Library and the Device talk over USB MIDI. Firmware and Library both follow this file. Change both sides, their
tests and [`examples.json`](examples.json) in the same PR.

**Protocol version 0.1.** Run on the user's FM-1 on 2026-12-21. SPDX-License-Identifier: GPL-3.0-or-later.

Words such as Device, Library, Part, Kit, Binding and Block are defined in the [glossary](../GLOSSARY.md). What the
protocol must carry comes from section 4 of the [first release spec](../docs/spec/first-release.md). The reasons are in
[ADR 0005](../docs/adr/0005-timed-notes-over-sysex.md), the
[protocol research](https://github.com/spippoli/strudelino/blob/research/usb-protocol/docs/research/usb-protocol.md)
(candidate C) and [its test on the FM-1](https://github.com/spippoli/strudelino/issues/21).

## 1. Overview

Patterns travel as SysEx frames of our own, in which every note carries its Part, its sound, its length and the Device
time at which it plays. What is immediate travels as plain MIDI channel messages: encoders, buttons and keys towards
the page, and stock `.midi()` towards the Device.

| Message | Direction | Form | Section |
|---|---|---|---|
| hello, goodbye | to the Device | SysEx `01`, `02` | [5](#5-session-and-sign-of-life) |
| welcome: versions, Device time, encoder counts | to the page | SysEx `41` | [5](#5-session-and-sign-of-life) |
| question every second, and its answer | to the page, back | SysEx `42`, `03` | [5](#5-session-and-sign-of-life), [6](#6-clock) |
| timed notes with their whole sound | to the Device | record `01` in a bundle `10` | [7](#7-messages-to-the-device) |
| ducking events | to the Device | record `02` in a bundle | [7](#7-messages-to-the-device) |
| the delay time without a note | to the Device | record `03` in a bundle | [7](#7-messages-to-the-device) |
| a knob's new value for held and waiting notes | to the Device | record `04` in a bundle | [7](#7-messages-to-the-device) |
| forget waiting notes and release | to the Device | record `05` in a bundle | [7](#7-messages-to-the-device) |
| names, Blocks, values and positions of four sliders, with their group | to the Device | SysEx `20` | [7](#7-messages-to-the-device) |
| playing, edited or mistake, and the states of six Blocks | to the Device | SysEx `21` | [7](#7-messages-to-the-device) |
| a Part's `.keys()` sound | to the Device | SysEx `22` | [7](#7-messages-to-the-device) |
| number of working cores and error counts | to the page | SysEx `43` | [9](#9-messages-to-the-page) |
| encoder counts, buttons, keys | to the page | plain MIDI, channel 16 | [9](#9-messages-to-the-page) |
| stock `.midi()`, without the Library | to the Device | plain MIDI, channels 1 to 4 and 10 | [11](#11-stock-midi-without-the-library) |

The Device never knows the tempo ([tempo](https://github.com/spippoli/strudelino/issues/32)): every time and length
arrives in seconds, already worked out by the Library. MIDI clock is ignored.

## 2. Conventions

### Frames

Every SysEx frame of ours has this form:

```text
F0 7D 55 type  fields...  check F7
```

- `7D` is the non-commercial manufacturer id, and `55` is ours. `fm1-base` at the pinned commit `d79031f` uses
  `F0 7D 4C` (logs and remote control), `F0 7D 46 4C` (debugging), `F0 7D 53 52` (screen reader), `F0 00 32 45`
  (the update loader's identity handshake), `F0 22 24 35` and frames that decode to `00 59` (update and backup). Our
  frames are none of them, and the Device leaves them to the platform. While there is no Device, the Library sends the handshake's question, once, to ports that are
  named as an FM-1, to say in the page [which firmware it runs](../docs/research/telling-an-fm1-with-another-firmware.md). It never sends the others.
- `type` says what the frame is. Types `01` to `3F` go to the Device, `40` to `7F` go to the page.
- `check` makes the sum of every byte from `type` to `check` a multiple of 128: `check = (128 - sum % 128) % 128`.
- A frame is at most **240 bytes** from `F0` to `F7`, which fits in one 256-byte chunk of Chrome on Linux and well
  within the platform's limit of 640 bytes between `F0` and `F7`.
- Every byte between `F0` and `F7` is 0 to 127, as MIDI requires.

In the layouts below, `F0 7D 55` and `check F7` are left out. A name in a layout is one byte unless it is followed by
a size, such as `time·2`.

### Numbers

- **14-bit values** take two bytes, high first: `hi = v >> 7`, `lo = v & 127`, `v = hi * 128 + lo`. Range 0 to 16383.
- **28-bit values** take four bytes, high first. Range 0 to 268,435,455.
- **Text** is ASCII from `20` to `7E`, ended by `00`. The Library replaces any other character with `?` and cuts the
  text to the length given. The Device shows any byte outside `20` to `7E` as `?`.

### Session

A session is a number from 1 to 16383 that the page picks at random when it loads, and keeps until it closes. 0 means
"no page". Every frame between the page and the Device carries it, so the Device knows which tab is in control and a
tab knows when another has taken over.

### Device time

The Device counts time in **ticks of 0.25 ms** since power-on, as a 28-bit number that wraps after 67,108.864 s
(about 18.6 hours). Questions carry all 28 bits. Timed records carry only the low 14 bits, which wrap every 4.096 s:
see [clock wrap-around](#wrap-around).

## 3. Units

Every control value is a 14-bit number `v` in one of these kinds. The Library converts, rounds with
`round(x) = floor(x + 0.5)`, as JavaScript's `Math.round` does, and clamps to `0..16383`. The Device converts back.
Both sides' tests compare within one step.

| Kind | To the number | Back | Range | Step |
|---|---|---|---|---|
| `freq` | `round(16383 * log2(f / 20) / 10)` | `20 * 2^(10 v / 16383)` | 20 to 20480 Hz | 0.73 cent |
| `time` | `0` for 0, else `max(1, round(1024 * log2(t / 0.0005)) + 1)` | `0`, else `0.0005 * 2^((v - 1) / 1024)` | 0, then 0.5 ms to 32.7 s | 0.07 % |
| `gain` | `round(4096 x)` | `v / 4096` | 0 to 3.9998 | 0.00024 |
| `level` | `round(8191 x)` | `v / 8191` | 0 to 2 | 0.00012 |
| `pan` | `round(16382 x)` | `v / 16382` | 0 to 1, 0.5 exact | 0.00006 |
| `q` | `round(256 x)` | `v / 256` | 0 to 63.996 | 1/256 |
| `octaves` | `round(1024 x) + 8192` | `(v - 8192) / 1024` | -8 to +8 | 1/1024 |
| `semitones` | `round(128 x) + 8192` | `(v - 8192) / 128` | -64 to +64 | 1/128 |
| `small` | `round(128 x)` | `v / 128` | 0 to 127.99 | 1/128 |
| `int` | `v` | `v` | 0 to 16383 | 1 |

A pitch is a `small`: a MIDI note number with 1/128 of a semitone, from 0 to 127.99.

## 4. Versions and growth

The version has a major and a minor number. This file is **0.1**.

- While the major is **0**, nothing is released and any change may break: both sides must have the same major and minor.
- From **1.0**, the first release, the protocol only grows by additions within a major
  ([ADR 0005](../docs/adr/0005-timed-notes-over-sysex.md)). A new minor may add message types, record types, controls,
  sounds, counters and fields at the end of a frame. Nothing is renamed, moved or given a new meaning. Each addition
  says in this file which minor brought it.
- A new major is a break. There is no plan for one.

**Compatible** means the same major and, while it is 0, the same minor. Otherwise:

| Side | What it does |
|---|---|
| Library | sends no notes, and shows a notice that says which side to update: the one with the lower version |
| Device | still answers the hello with a welcome, but does not give that page the session. It shows a full-screen message saying which side to update. The keys still play |

**How an older Device skips what it does not know**, within a compatible major:

- a frame with an unknown `type`: ignored whole
- a record with an unknown type: skipped, using its length
- a control with an unknown id: skipped, since every control takes three bytes
- an unknown sound: the note is silent
- extra bytes after the fields it knows, at the end of a frame or of a fixed record: ignored

The first four are counted as *skipped* ([status](#status)). The same rules apply to an older Library reading a newer
Device.

The Library may also leave out what the Device's minor does not have, and say once in the log that a firmware update
would add it.

The first bytes of the hello and the welcome, up to the session, never change, so that any version can read the other's
version.

## 5. Session and sign of life

### Hello, to the Device

```text
01 major minor session·2                                         10 bytes
```

The Library sends a hello when it finds the Device. It looks for the output and input whose names start with
`Strudelino FM-1`, also after the number that Windows gives to a second unit, as in `2- Strudelino FM-1`, and
follows them for as long as the page is open, without a reload:

- at the first evaluation
- when the Device's ports appear: a cable plugged back in, or a Device plugged in after the page found none at load
- when a question with session 0 arrives at a page that had control, or never had it: the Device restarted, or ended
  the session after 5 seconds without an answer, or has just started

A page that lost control to another page's hello does not take it back by itself: not when the cable is pulled and
plugged back in, nor when the Device's questions later carry session 0. Only a reload takes it back, so that two tabs
never fight over the Device.

### Welcome, to the page

```text
41 major minor session·2 firmware·3 question time·4 encoders·7   25 bytes
```

- `major minor`: the Device's protocol version.
- `session`: the hello's session, if the versions are compatible and the session is now in control. Otherwise the
  session that stays in control, or 0.
- `firmware`: the firmware version, three numbers 0 to 99, as in the identity `FM-1_5466XXYYZZ`. `0 0 0` is a
  development build, whose identity is `FM-1_546600`.
- `question time`: the welcome is also a [question](#question-and-answer), number `question`, sent at Device time `time`.
  The page answers it like any question.
- `encoders`: the running counts of the seven encoders ([encoders](#encoders-buttons-and-keys)), so that the first
  click does not jump.

A [status](#status) follows the welcome at once. After a welcome that gives it the session, the Library sends the
four slider rows, the page state and every keys sound again, so that the code's values win
([ADR 0008](../docs/adr/0008-device-plays-alone-and-the-code-wins-on-return.md)). Its notes bring their own sound.

If no welcome arrives within 0.5 s, the Library sends the hello again, up to three times. Then it says that no Device
was found, or that the FM-1 runs another firmware if the update loader's handshake recognises it. That handshake is
`fm1-base`'s, not part of this protocol.

### Question and answer

```text
to the page   42 session·2 question time·4 roundtrip·2 encoders·7   22 bytes
to the Device 03 session·2 question held·2                           11 bytes
```

- The Device sends a question **every second** while USB is connected, with or without a session. After the answer
  to a welcome, it sends the next question at once, so that the clock is aligned within milliseconds of a hello. It does so too when it
  [gives up on a page](#when-the-page-counts-as-gone).
- `question` counts questions, 0 to 127 and round again.
- `time` is the Device time when the question left, all 28 bits.
- `roundtrip` is for the **previous** question: the ticks from sending it to receiving its answer, minus the answer's
  `held`. 16383 means none: no answer arrived, it was not the latest question, or its `held` was 16383.
- `encoders` repeats the seven counts, so that a lost encoder message is repaired within a second.
- The page answers **at once**, from the MIDI input handler, never from a timer: browsers slow the timers of hidden
  tabs. `held` is the ticks between the question's arrival time stamp (`MIDIMessageEvent.timeStamp`) and the answer,
  16383 at most.
- Only the page in control answers: the one whose session the question carries. A page that sees another session has
  lost control: it stops sending and shows a notice. A question with session 0 is answered by nobody, and may lead to
  a hello ([hello](#hello-to-the-device)).

### Goodbye, to the Device

```text
02 session·2                                                      8 bytes
```

The Library sends it on `pagehide`.

### When the page counts as gone

The Device ends the session when:

- the page in control says goodbye
- no answer from that session has arrived for **5 seconds**. Any answer counts, also a late one. The Device then sends a question with session 0
  **at once**: a page that only slept reads all that waited for it in its order, and must know that the encoders and buttons that follow were not for it
- USB is disconnected or reset, or the computer sleeps: `plat_usb_session` changes, or `plat_usb_alive` says that the bus is idle, as the first stays
  the same while a cable is out

Then the screen shows `NO STRUDEL` and the controls work as without Strudel
([ADR 0008](../docs/adr/0008-device-plays-alone-and-the-code-wins-on-return.md)). **The sound is never cut**: notes
already received, held or waiting, play to their end.

Another tab's hello takes control. The Device then refuses frames with the old session, and its questions carry the new
one.

## 6. Clock

The Library needs the Device time that matches a moment of its own clock (`performance.now()`, the clock of Web MIDI
time stamps). For each question `n`:

1. When it arrives, the page keeps `a(n)`, its arrival time stamp in ms, and `T(n)`, the Device time in ticks.
2. When question `n + 1` arrives with `roundtrip(n)` = `r` ticks, the page has one sample:
   `offset = T(n) * 0.25 + r * 0.125 - a(n)` ms, with an uncertainty of `r * 0.125` ms. Device time in ms is then
   about `performance.now() + offset`.
3. It keeps the best sample: the one with the smallest `r` among the last eight.

Recommended for the Library: take the best sample as it is until one with `r` of at most 16 ticks (2 ms either way)
has arrived, then move towards each new best sample by at most 1 ms a second, so that an even hi-hat stays even. An
estimate more than 1 ms outside the best sample's uncertainty is wrong for sure, and moves that close at once. Once the
last 20 seconds or more of samples show how fast the clocks drift apart, follow that drift, and choose the best sample
among the last minute, each carried to the present by the drift. On the user's FM-1 the clocks drifted 44 ppm apart
([test on the FM-1](https://github.com/spippoli/strudelino/issues/21)). After a sleep, a computer's
time service may run the page's clock some percent too fast for a few seconds. So a sample that no drift explains waits
for the next: if that one is not where those before were either, forget them, and while the steps go on take each at
once. If it is, forget the one that waited. Start again from scratch after a welcome that
gives the page the session, and whenever a question's `time` is not where the time since the last one puts it, since
the Device has restarted.

The constant difference between the two directions and the sound card's delay cannot be seen this way. The fixed
correction of 3 to 4 ms and `lino.latencyMs()` cover them in the Library
([delay measurements](https://github.com/spippoli/strudelino/issues/34)).

### Wrap-around

A timed record carries `t`, the low 14 bits of the Device time at which it plays. The Device compares it with the low
14 bits of its own time `now`:

```text
d = (t - now) mod 16384
d < 8192    the record is d ticks ahead, at most 2.048 s: it waits
d >= 8192   it is 16384 - d ticks late
```

- **Late by up to 400 ticks (100 ms)**: it plays at once, and is counted as *late*.
- **Later than that**: it is dropped, and counted as *too late*.

Strudel hands notes over 142 ms or more before they are due, so a late note means a problem on the way.

The 28 bits of a question wrap after 18.6 hours. The page computes differences of Device time modulo 2^28.

## 7. Messages to the Device

### Bundle

```text
10 session·2 seq record...
record = kind length·2 payload
```

- The Library gathers everything from one scheduler pass into as few bundles as fit in 240 bytes, about ten times a
  second. Immediate records (knob, release) go out at once, in a bundle of their own if needed.
- `seq` counts bundles, 0 to 127 and round again, separately for each session. A gap counts the missing bundles as
  *lost* ([section 10](#10-damaged-missing-late-and-excess)). The first bundle after a welcome starts the count.
- `length` is the number of payload bytes that follow. A Device skips a record of a kind it does not know.
- Records are applied in order. Timed records wait for their time, in any order.

#### Controls in records

Several records end with **controls**, three bytes each, until the end of the payload:

```text
id value·2          a control: id from 1 to 126, value in its kind
7F control binding  this note's control follows this Binding (see knob)
```

The ids, kinds and defaults are in [section 8](#8-controls-and-sounds). A control that is absent takes its default.
A control may appear only once in a record.

#### `01` Note, timed

```text
01 length·2 part time·2 sound pitch·2 duration·2 controls...     payload 8 + 3 per control
```

- `part`: 0 is the drum Part, 1 to 4 the synth Parts.
- `time`: low 14 bits of the Device time at which the note starts.
- `sound`: a sound number ([sounds](#sounds)).
- `pitch`: MIDI note as `small`. Drums ignore it: the Library sends 0.
- `duration`: seconds as `time`, from the start until the release begins, as Strudel computes it with `clip`. 0 means
  the natural length: a drum hit plays to its end. Synth sounds take 0 as the shortest possible note. For drums the
  Library sends 0 unless the note sets `clip`, and the hit then also ends at its `decay` if that comes first.
- The release comes after `duration`. A note ends by itself: nothing is sent to stop it.

A note carries everything that is not at its default, so it never depends on the note before.

#### `02` Duck, timed

```text
02 length·2 time·2 orbit attack·2 depth·2                         payload 7
```

At `time`, every note of `orbit`, on any Part, is turned down by `depth` (`level`, 0 to 1) and comes back over
`attack` (`time`), as Strudel's `duckorbit`, `duckdepth` and `duckattack`. `duckorbit("2:3")` gives one record per
orbit. A Block that plays in the browser can duck the Device too.

- **Level**: down to `1 - sqrt(depth)`, at least 0.01, or to the level that it finds if that is lower already. It gets there at
  `time`, in the 10 ms before, and goes back to 1 over `attack`, at least 2 ms: both in a straight line of dB. If the record
  comes too late for that, it goes down in 3 ms from then.
- An event during another starts from the level it finds. Of two within the same 10 ms, the lower level counts.
- What the notes send to the delay and the reverb goes down with them, and what already sounds there does not
  ([ADR 0004](../docs/adr/0004-one-shared-delay-and-reverb.md)).
- A Part with `fuzz` goes down whole, by the `orbit` of its latest note. If a new note changes it, the level moves over in 6 ms.
- The Device turns down at least 8 orbits at once. Events for more are dropped.
- A release record forgets the events that wait, and brings every level back to 1 in at most 50 ms.

#### `03` Settings, timed

```text
03 length·2 time·2 controls...                                   payload 2 + 3 per control
```

Changes controls of the whole Device at `time`, without a note. Only the controls of scope *Device* are allowed; others
are skipped. The Library sends it when the tempo changes and the delay time in use depends on it, so that the keys
follow ([tempo](https://github.com/spippoli/strudelino/issues/32)).

#### `04` Knob, immediate

```text
04 length·2 binding control value·2                              payload 4
```

A knob moved the slider of Binding `binding` (0 to 126, numbered by the Library) to `value`, in the kind of `control`.
Every note, held or waiting, that has `7F control binding` takes the new value at once, smoothed. Other notes are
unchanged, and the next notes carry the new value themselves. A knob record with a control the Device does not know is
skipped. The numbers are those of one session: when another one takes control, no knob record moves what an earlier one left.

A held note ends where a note that comes with the new value begins: the same sound, but for what the note has done so far. It
gets there within 12 ms, the cutoff within 30.

These controls follow a knob:

- **Levels**: `gain` `velocity` `postgain` `pan`
- **Filters**: `lpf` `lpq` `lpenv` `drive` `hpf` `hpq` `bpf` `bpq`
- **Pitch and wave**: `penv` `vib` `vibmod` `detune` `spread` `pw` `drift` `fm` `fmh`
- **Saturation**: `distort` `distortvol` `shape` `fuzz`
- **Sends**: `delay` `room`
- **The whole Device's**: `delaytime` `delayfeedback` `roomsize`. They follow the Binding of the latest note that uses the effect, also
  after it has ended

The others **wait for the next note**: `orbit`, `unison`, `ftype`, `fmenv`, `kit`, and the times and sustain levels of every envelope. The
Device ignores a `7F` entry for one of them. A `7F` entry can come without its control: that has its default then. The default low-pass of a note that goes
into a `fuzz` clips in another way, and that too changes at the next note only. A drum hit that has been struck plays to its end as it was, and one that waits follows.

A note with a `7F` entry can have what the knob would turn on, also while its value is at 0: a filter at 20 Hz, a vibrato of no depth, a send of
nothing. So the note is counted at what it costs with it on ([ADR 0002](../docs/adr/0002-engines-parts-and-shared-voices.md)), and no turn of a knob takes voices away.
A `fuzz` at 0 is none, as without a knob, and the budget counts it all the same.

The Library sends a `7F` entry only when the slider feeds the control directly, as in `.lpf(slider(500))`. It answers
a knob at once and draws later.

#### `05` Release, immediate

```text
05 length·2                                                       payload 0
```

Forgets every waiting timed record and releases every sounding note on every Part, also those from stock `.midi()`.
Notes held by keys under a finger keep sounding. The Library sends it on stop.

#### Unknown records

A record of any other kind is skipped and counted.

### `20` Slider row

```text
20 session·2 row flags group groups position·2 name 00 block 00 value 00
```

One of the screen's four rows, for KNOB `row + 1` (0 to 3).

- `flags`: bit 0, the row is empty. Bit 1, the code has no number for the slider, as in `slider(cut)`:
  its knob changes the sound and leaves the code as it is, and the row shows `SOUND ONLY`.
- `group`: the current group of four, from 0. `groups`: how many there are, 0 if the code has no slider.
- `position`: where the slider stands between its minimum (0) and its maximum (16383), for a bar.
- `name`: at most 12 characters, from the code around the slider. `block`: the Block's label, at most 12. `value`: the
  number as the code shows it, at most 8.
- An empty row has empty texts and position 0.

The Library sends a row when it changes, at most 20 times a second for each row, the latest only. The Device keeps the
newest row of each and draws it when it can.

### `21` Page state

```text
21 session·2 playing flags blocks·6
```

- `playing`: 0 stopped, 1 playing.
- `flags`: bit 0, edits are not yet evaluated (SAVE is lit). Bit 1, the last evaluation had a mistake (PLAY is red).
- `blocks`: Blocks 1 to 6 in the order of the code, `.keys()` Blocks left out: 0 none, 1 sounds, 2 muted.

Sent after each change, and after each welcome. The Device lights its buttons from it, and turns them off when it has no page. More
bytes than these are a newer Library's, and are left out.

### `22` Keys sound

```text
22 session·2 total [slot part name 00 sound controls...]
```

- `total`: how many `.keys()` sounds the code has now, 0 to 4. The Device forgets slots from `total` on. With 0,
  nothing follows. One frame carries one slot.
- `slot`: which one this is, from 0. `part`: the Part that plays it. `name`: the Block's label, at most 12 characters,
  shown briefly when PRESETS selects it.
- `sound` and `controls`: as in a note.

The Library sends every slot after each evaluation that changes one.

## 8. Controls and sounds

### Controls

Names, units, defaults and envelope rules are Strudel's
([controls research](https://github.com/spippoli/strudelino/blob/research/strudel-sounds-and-controls/docs/research/strudel-sounds-and-controls.md)).
Only `fuzz` and `drift` are ours.

- **Engines**: S Synth, F FM, D Drums. A control an Engine does not have is ignored there.
- **Scope**: *note*, for this note only. *Part*, for the whole Part from this note on. *Device*, for the whole Device
  from this note on.
- **Default**: what the Device uses when the control is absent. "Sent with X" means the Library always sends it when X
  is present, so the Device needs no default.

| Id | Control | Kind | Unit | Default | Scope | Engines |
|--:|---|---|---|---|---|---|
| 1 | `gain` | `gain` | factor, `gain × velocity`, or `gain` alone if the note has `velocity` too | 0.8 | note | S F D |
| 2 | `postgain` | `gain` | factor | 1 | note | S F D |
| 3 | `pan` | `pan` | 0 left, 1 right | no pan: full on both sides | note | S F D |
| 4 | `orbit` | `int` | orbit number, 0 to 127, for ducking | 1 | note | S F D |
| 5 | `attack` | `time` | s | 0.001 | note | S F |
| 6 | `decay` | `time` | s; on drums, how long the hit lasts | S F 0.05; D the whole hit | note | S F D |
| 7 | `sustain` | `level` | level 0 to 1 | 0.6 | note | S F |
| 8 | `release` | `time` | s | 0.01 | note | S F |
| 9 | `lpf` | `freq` | Hz | no low-pass | note | S F |
| 10 | `lpq` | `q` | Strudel's resonance | 1 | note | S F |
| 11 | `lpenv` | `octaves` | octaves | no envelope | note | S F |
| 12 | `lpattack` | `time` | s | sent with `lpenv` | note | S F |
| 13 | `lpdecay` | `time` | s | sent with `lpenv` | note | S F |
| 14 | `lpsustain` | `level` | level 0 to 1 | sent with `lpenv` | note | S F |
| 15 | `lprelease` | `time` | s | sent with `lpenv` | note | S F |
| 16 | `ftype` | `int` | 0 the 12 dB filter, 1 the 24 dB ladder; any other number is 0 | 0 | note | S F |
| 17 | `drive` | `small` | Strudel's ladder drive: a gain of `exp(drive)` | 0.69 | note | S F |
| 18 | `hpf` | `freq` | Hz | no high-pass | note | S F D |
| 19 | `hpq` | `q` | dB of resonance | 1 | note | S F |
| 20 | `bpf` | `freq` | Hz | no band-pass | note | S F |
| 21 | `bpq` | `q` | Strudel's band-pass Q, a ratio | 1 | note | S F |
| 22 | `penv` | `semitones` | semitones | no envelope | note | S F |
| 23 | `pattack` | `time` | s | sent with `penv` | note | S F |
| 24 | `pdecay` | `time` | s; 0 when the note has none | sent with `penv` | note | S F |
| 25 | `vib` | `small` | Hz | no vibrato | note | S F |
| 26 | `vibmod` | `small` | semitones each way | 0.5 | note | S F |
| 27 | `unison` | `int` | sawtooths, 1 to 7 | 5 | note | S, `supersaw` |
| 28 | `detune` | `small` | semitones from the lowest sawtooth to the highest | 0.18 | note | S, `supersaw` |
| 29 | `spread` | `level` | stereo width 0 to 1 | 0.6 | note | S, `supersaw` |
| 30 | `pw` | `level` | Strudel's pulse width, 0 to 1 | 0.5 | note | S, `pulse` |
| 31 | `drift` | `small` | cents of slow pitch wander | 5 | note | S F |
| 32 | `fm` | `small` | modulation index | sent with sound `fm` | note | F |
| 33 | `fmh` | `small` | modulator to carrier ratio | 1 | note | F |
| 34 | `fmenv` | `int` | 0 exponential, 1 linear | 0 | note | F |
| 35 | `fmattack` | `time` | s | no envelope | note | F |
| 36 | `fmdecay` | `time` | s | no envelope | note | F |
| 37 | `fmsustain` | `level` | level 0 to 1 | no envelope | note | F |
| 38 | `distort` | `small` | drive amount | none | note | S F D |
| 39 | `distortvol` | `level` | factor | 1 | note | S F D |
| 40 | `shape` | `level` | drive 0 to 1 | none | note | S F D |
| 41 | `fuzz` | `level` | amount 0 to 1 | none | Part | S F |
| 42 | `delay` | `level` | send | 0 | note | S F D |
| 43 | `room` | `level` | send | 0 | note | S F D |
| 44 | `delaytime` | `time` | s, at most 1 | 0.375 at power-on, then the last received | Device | all |
| 45 | `delayfeedback` | `level` | factor, at most 0.98 | 0.5 | Device | all |
| 46 | `roomsize` | `time` | s to -60 dB | 2 | Device | all |
| 47 | `kit` | `int` | 0 `techno`, 1 `trance`, 2 `garage`, 3 `punk` | 0 | note | D |
| 48 | `velocity` | `gain` | factor, multiplied into `gain` | 1 | note | S F D |

Envelope groups travel whole. When a note uses any of `attack decay sustain release`, the Library applies Strudel's
rule that drops the other defaults and sends all four. The same holds for `lpattack lpdecay lpsustain lprelease` with
`lpenv`, `pattack pdecay` with `penv`, and `fmattack fmdecay fmsustain` together.

The Library applies the minima of Strudel's amplitude envelope too: 0.001 s for `attack` and `decay`, 0.01 s for
`release`, and at most 1 for `sustain`. The Device makes no part of the envelope shorter than 0.001 s. Its parts are
straight lines, and a note whose `duration` ends during its attack or decay is released from the level it has then.

`gain` and `postgain` carry the page's own gain curve, which Strudel's `setGainCurve` sets: the Library applies it to
Strudel's `gain`, `velocity` and `postgain` one by one, then multiplies the first two. It applies it to `distortvol` too. It sends `velocity` by itself only when
`gain` or `velocity` follows a knob, so that one moves without the other. `postgain` multiplies the level
again after every effect of the note, and before its sends.

`pan` follows Web Audio, as Strudel does:

- **No `pan`**: a mono sound plays at its full level on both sides.
- **A mono sound with `pan` p**: `cos(p π/2)` of it on the left, `sin(p π/2)` on the right. The centre, 0.5, is 3 dB down
  on each side, so it is not the same as no `pan`, and the Library sends 0.5 too.
- **A stereo sound** keeps its own sides at the centre. Towards the left, with `x = 2p`, the left gets all of the left
  plus `cos(x π/2)` of the right, and the right keeps `sin(x π/2)` of itself. Towards the right, the same with the sides
  exchanged and `x = 2 - 2p`.

`pw` is not the part of the cycle that the pulse is high, which is `(1 - pw) / 2`, as Strudel's: 0 is a square, 0.5 a
quarter of the cycle, and above 0.99 the pulse gets no narrower. The Library sends the size of a negative `pw`, whose pulse
sounds the same.

With `drift` above 0 each note of an oscillator starts at a point of its cycle and at a pitch of its own, up to `drift`
cents either way, and wanders around that pitch by about as much (rms), at about 2 Hz. With 0 every note starts the same
and stays in tune. The noises have no pitch, so `drift` does nothing there.

A `supersaw` is `unison` sawtooths, as Strudel's: from `detune / 2` below the note to `detune / 2` above it, in equal steps,
each at `1 / sqrt(unison)` of the level.

- **At most 7.** Strudel allows 100. The Library sends 7 for more, with a message, and the Device plays 7 if it gets more.
- **In stereo**, the first sawtooth, the lowest, has `sqrt((1 - spread) / 2)` of its level on the left and
  `sqrt((1 + spread) / 2)` on the right, the next one the opposite, and so on. One sawtooth alone is in the centre.
- **In mono**, on a Device with one working core, it is the sum of those two sides, as loud as they are together. `pan`
  then follows the rule for a stereo sound, and `spread` changes only how loud each side is.
- When the number of cores changes, sounding notes move from one to the other without a click.
- `drift` moves the whole note, so its sawtooths keep their distance. Each one starts at its own point of the cycle, also
  with `drift` 0, where every note starts the same.

The Library sends these three controls only with a `supersaw`.

The Device plays the sounds of the Synth at Strudel's own balance between them.

**FM** is a sine whose frequency another sine moves, as Strudel's: the other one's is `fmh` times the note's, and it moves the first
one's by `fm` × `fmh` × the note's frequency each way at most.

- Both start with the note, at the start of their cycles, so that every note sounds the same. With `drift` they start further on
  by as much, and wander together.
- `penv` and `vib` move the note and the strength of the FM, and not the other sine, as in Strudel.
- `fmattack fmdecay fmsustain` are an envelope for `fm`, from nothing to `fm` and to its part `fmsustain`. When `duration` ends it goes to
  nothing in 0.01 s, Strudel's shortest release. The exponential one starts and ends at 0.001. If `duration` ends before the attack or
  the decay, they reach the level they would have there, on a curve of their own, as Strudel's do.
- None of the three is no envelope: `fm` stays still. The Library sends all three or none, completed by Strudel's rule.
- Another sine above half the Device's rate moves nothing.
- `fm` of 0, or none, is a sine. The Library sends the size of a negative `fm`, which has the same partials.
- The controls that the table gives to the Synth only do nothing here.

In the Library a note with an `fm` other than 0 takes this sound whatever its own, with a message if that is not a sine. The noises play
without `fm`, with a message.

The **pitch envelope** adds semitones to a note's pitch, in lines straight in semitones. As in Strudel, it has two shapes:

- **Without a decay**, which a `pdecay` of 0 says, it starts at `-penv` semitones, so below the note if `penv` is positive,
  and reaches the note after `pattack`.
- **With a decay**, any other `pdecay`, it starts at the note, reaches `penv` semitones after `pattack`, and comes back to the
  note over `pdecay`.
- When `duration` ends, it goes back to where it started, from where it is then, in 0.01 s. That is Strudel's shortest
  release. With `penv` alone Strudel takes 0.001 s.
- With any of `penv pattack pdecay` the envelope is on. `penv` is 1 if not set. If only `penv` is set, `pattack` is 0.2 and
  there is no decay. Otherwise a `pattack` not set is 0.001, a `pdecay` not set is no decay, and one that is set is 0.001 at
  least. A `penv` of 0 is no envelope: the Library sends none of the three.

The **vibrato** adds a sine of `vib` Hz and `vibmod` semitones each way, which starts with the note, at its pitch and upwards.
It is on only when a note has a `vib` above 0: the Library then sends `vibmod` if the note sets it, and nothing otherwise. It
sends the size of a negative `vibmod`, whose vibrato is the same, starting downwards.

`penv`, `vib` and `drift` add up, and move every sawtooth of a `supersaw` together. The pitch stops at 20 kHz, and from 8.4 to
10 kHz a note that slides loses its harmonics, which nobody hears there. The noises have no pitch, so these controls do nothing
there.

The **low-pass** is on only when a note has `lpf`: without it the other low-pass controls do nothing. A stereo sound
goes through it one side at a time, each with a filter of its own. As in Strudel:

- On the default filter, `lpq` is the height of the resonance at the cutoff, in dB. The filter also
  clips inside its resonance, so a strong one grows less than that and stays bounded at every value. A negative `lpq` is
  sent as 0.
- The cutoff goes from 20 Hz to 20 kHz. The Library clamps it, and the Device clamps it again after the envelope and a knob.
- The envelope moves the cutoff between `lpf` and `lpenv` octaves above it. It starts at `lpf`, reaches the top after
  `lpattack`, then the sustain after `lpdecay`, and goes back to `lpf` over `lprelease` once the note's `duration` ends. A
  negative `lpenv` runs it backwards: it starts as many octaves above `lpf`, reaches `lpf`, and goes back up.
- Its lines are straight in octaves. `lpsustain` is a level between the start and the top, in Hz. When `duration` ends
  during the attack or the decay, the line is the one that reaches, at that moment, the place where a line straight in Hz
  would be.
- With `lpf` and any of `lpenv lpattack lpdecay lpsustain lprelease`, the envelope is on. `lpenv` is 1 if not set. If only
  `lpenv` is set, the others are 0.005, 0.14, 0 and 0.1. Otherwise those not set follow the rule of the amplitude envelope,
  with the same minima.
- `lpenv` carries at most 8 octaves. From 80 Hz up, 8 octaves and more all reach 20 kHz.

With `ftype` 1 the filter is the **ladder**: 24 dB an octave, clipping where its feedback meets the input. The cutoff, the
envelope and a knob work as on the default filter, and two controls have the meaning of Strudel's own ladder:

- `lpq` is the feedback, 0.13 for each unit. It would sing by itself from a feedback of 4: the Device stops at 3.9, so
  from `lpq` 30 up the resonance grows no more.
- `drive` is how hard the input meets the clip: a gain of `exp(drive)`, and 2000 at most. The Device adds a little more
  with more `lpq`, as the feedback takes away from the lows. It takes the added level away again after the clip, so `drive`
  changes the character more than the volume.

The Library sends `ftype` only when it is 1, and `drive` only with it: the default filter has none. A negative `drive`,
less than a gain of 1, is sent as 0.

The **high-pass** is on only when a note has `hpf`, and the **band-pass** only when it has `bpf`: without them `hpq` and `bpq`
do nothing. They come after the low-pass, the high-pass first, and a stereo sound has its own on each side. They are
Strudel's, which are Web Audio's biquad filters, and they do not clip:

- `hpq` is the height of the resonance at the cutoff, in dB. Nothing holds back a strong one. A negative one is sent as 0.
- `bpq` is the band's middle frequency over its width, a plain ratio. The middle comes through at its own level at every
  `bpq`. At 0 everything comes through, and a negative one is sent as 0.
- Both frequencies go from 20 Hz to 20 kHz, and the Library clamps them. With an `hpf` of 0 or less, which lets everything
  through in Strudel, it sends neither `hpf` nor `hpq`.
- `ftype` changes only the low-pass. In Strudel `24db` also doubles these two filters.

**`distort` and `shape`** saturate each note by itself, so a chord stays clear. As in Strudel, the note goes into them after
its filters, with its envelope and its `gain`, and `distortvol`, `postgain` and `pan` come after. A stereo sound goes through
one side at a time.

- The curve is `x / sqrt(1 + x*x)`, on a sawtooth that reaches 0.3 at gain 1, as Strudel's. Its drive is a gain of
  `exp(distort)`, and of `(1 + shape) / (1 - shape)`: Strudel's own numbers. A note with both has the product of the two,
  which is what Strudel's two curves in a row come to. The drive is 2000 at most.
- **The volume is kept.** The Device takes away what the drive adds, so that a held note is about as loud as without
  distortion at every `gain`: within 1.2 dB from `distort` 0 to 3 on the pitched sounds, at their default controls. In Strudel
  both get louder.
- Where the envelope is below 1/8, the output fades with it, so that a note driven hard ends without a click.
- `distort` 0 and `shape` 0 are not the same as none: the note goes through the curve, almost unchanged.
- `distortvol` multiplies the level after them, and does nothing without them. Strudel keeps it from 0.001 to 1, after the
  gain curve, and so does the Library.
- `shapevol`, the second number of `shape("0.5:0.8")`, has no control of its own. With `shape` alone the Library sends it as
  `distortvol`. With `distort` too it only changes how hard that one is driven: the Library multiplies it into the drive of
  `shape`, down to a drive of 1.
- A negative `distort` or `shape` is sent as 0, and a `shape` above 0.999 as 0.999.

**`fuzz`** saturates the sum of a synth Part's notes, so that they grind together, while part of the lows goes around it. It
belongs to the Part: its pan, sends and ducking then come from the Part, not from each note.

- **The Part follows its latest note**: the one that starts last and, of those that start together, the last one received. If
  it has a `fuzz` above 0, the whole Part goes through one, with the amount, `pan` and `postgain` of that note. If it does not, the Part
  has none. Notes that still sound follow too: with a fuzz they go into it, without one they go back to their own `pan`
  and `postgain`. Each change takes about 6 ms, without a click. If no other note of the Part sounds, it is made at once.
- Before the fuzz each note has its own envelope, filters, `distort`, `distortvol` and `gain`: a louder note is saturated more.
  `postgain` comes after it, as in Strudel after every other effect: it is the volume of the Part.
- The fuzz is mono, and so is a supersaw in it.
- `fuzz` 0 is the same as none, and the Library does not send it, nor a negative one. Just above 0 the drive is 3, which is
  light, and at 1 it is 75, in equal ratios between them. The Library sends one above 1 as 1.
- **The volume is kept**: a held note at the default `gain` is about as loud at every `fuzz`, within 3 dB. A quieter note
  gets louder with more of it.
- Where the envelopes of all the Part's notes are below 1/8, the output fades with the loudest, as with `distort`.
- A note with `fuzz` goes through the default low-pass with an older clip, chosen by ear before a fuzz. It is decided when the
  note is received: a note that comes under a fuzz later, or loses it, keeps the clip it has.
- Drums have no `fuzz`: the Device ignores it there.

**Drums** play on Part 0, and only they do: the Device skips a note of another sound there, and a drum on another Part.

- **Each drum sound has one voice.** A new hit ends the one before of the same sound, and `hh` ends `oh`. The old one fades in
  the 3 ms before the new one starts.
- `kit` is each hit's own. The rule above holds between Kits too, and a Kit that is not there is the first.
- Without `duration` and `decay` a hit plays to its natural end. `decay` is a straight line from the hit's full level to nothing,
  as long as it says. `duration` ends the hit with a fade of 10 ms, if that comes first.
- `gain` 1 is a drum struck as hard as it goes. A softer hit is not only quieter: it is duller too, as each drum says.
- `gain`, `postgain` and `pan` act before one gentle saturation of the whole drum Part, on each side.
- `hpf`, then `distort` and `shape`, then `postgain`, `pan`, `delay` and `room` are each hit's own. `hpf` is at the default resonance.
- A drum goes into `distort` as loud as a sample in Strudel, about 1 at `gain` 1. **The volume is kept** here too: from `distort` 0 to 3 a hit
  has the energy that it has without, within 2.2 dB. As it falls below 1/8 the output fades with it.
- `attack`, `sustain`, `release`, `pitch` and the controls whose Engines leave D out are ignored.

`delaytime`, `delayfeedback` and `roomsize` belong to the single delay and reverb
([ADR 0004](../docs/adr/0004-one-shared-delay-and-reverb.md)):

- `delay` sends the note into the delay, after its `postgain`. The dry note does not change, and `pan` does not move the
  repeats. With a `fuzz` the send belongs to the Part, as `pan` and `postgain`: it is that of the latest note.
- **The latest note that uses the effect sets it**: `delaytime` and `delayfeedback` count on a note with `delay` above 0, from its
  start. Without `delaytime` the time stays as it was, without `delayfeedback` it is 0.5.
- The first repeat comes on the left, the second on the right and so on, each darker than the one before. A `delaytime` below
  0.0008 s plays as that, and one above 1 s as 1.
- A new time arrives through a crossfade of about 20 ms, without a click or a change of pitch.
- `room` sends the note into the reverb, as `delay` into the delay. The reverb does not get the delay's repeats.
- `roomsize` counts on a note with `room` above 0, from its start; without it, it is 2 s. It is the time in which sound at 500 Hz to 1 kHz
  falls by 60 dB; the highs fall sooner. Below 0.1 s it plays as that, above 20 s as 20. A new one arrives without a click.
- The repeats and the reverb go on after a release record, a goodbye and a page that goes away.

### Resolved in the Library, not sent

| Control | What the Library does |
|---|---|
| `note`, `octave` | `pitch`, with `octave` added |
| `velocity` | multiplied into `gain`, unless a knob moves one of them |
| the page's gain curve | applied to `gain`, `velocity`, `postgain`, `distortvol` and `shapevol` |
| `clip` | into `duration`, as Strudel computes the event's length |
| `s` and its aliases | the sound number. A note with `fm` takes sound `fm` |
| `bank` | `kit`. Other bank names are ignored with a message |
| `ftype('ladder')`, `ftype('24db')`, or Strudel's numbers 1 and 2 | `ftype` 1. `ftype('12db')` or 0 is the default filter. Any other value too, with a message |
| `fmenv('lin')`, `fmenv('exp')` | 1, 0 |
| `delaysync` and the tempo | `delaytime` in seconds |
| `duckorbit`, `duckattack`, `duckdepth` | duck records |
| `distort` with another shape: a `distorttype` other than `scurve` or 0, or `soft`, `hard`, `fold`... | `distort` with ours, and a message |
| `shapevol` | `distortvol`, or into `shape` when the note has `distort` too |
| colon forms, such as `lpf("500:8")` | the separate controls |
| aliases, such as `cutoff`, `ctf`, `lp` | the control's own id |

Everything else is ignored with a message, and the note still plays. This includes `noise`, `hpenv`, `dry`, `n` as a
number of harmonics or detune, other `room*` controls, `duckonset`, and `note` and `speed` on drums.

### Sounds

| Number | Sound | Engine | Part |
|--:|---|---|---|
| 1 | `sawtooth` | Synth | 1 to 4 |
| 2 | `supersaw` | Synth | 1 to 4 |
| 3 | `triangle` | Synth | 1 to 4 |
| 4 | `square` | Synth | 1 to 4 |
| 5 | `pulse` | Synth | 1 to 4 |
| 6 | `sine` | Synth | 1 to 4 |
| 7 | `white` | Synth | 1 to 4 |
| 8 | `pink` | Synth | 1 to 4 |
| 9 | `brown` | Synth | 1 to 4 |
| 16 | `fm` | FM | 1 to 4 |
| 32 | `bd` | Drums | 0 |
| 33 | `sd` | Drums | 0 |
| 34 | `hh` | Drums | 0 |
| 35 | `oh` | Drums | 0 |
| 36 | `cp` | Drums | 0 |
| 37 | `rim` | Drums | 0 |
| 38 | `lt` | Drums | 0 |
| 39 | `mt` | Drums | 0 |
| 40 | `ht` | Drums | 0 |
| 41 | `cr` | Drums | 0 |
| 42 | `rd` | Drums | 0 |

Strudel's short aliases, such as `saw`, `tri`, `sqr` and `sin`, become the same numbers. A sound the Device lacks,
such as `gm_*` or piano, is not sent: the Library leaves the note out, with a message. A note whose sound does not
belong to its Part, or that the Device does not know, is silent and counted as *skipped*.

## 9. Messages to the page

### Status

```text
43 session·2 cores count counters·2...
```

- `cores`: how many cores render sound, 2 or 1. One is a documented reduced mode, which the Library says once in the
  log.
- `count`: how many counters follow. Each counter is a 14-bit number since power-on, which wraps. The page uses the
  differences.

| Counter | Counts |
|--:|---|
| 0 *damaged* | frames dropped as damaged |
| 1 *lost* | bundles missing in the `seq` count |
| 2 *late* | timed records played late, at once |
| 3 *too late* | timed records dropped as too late |
| 4 *full* | timed records dropped because the waiting list was full |
| 5 *refused* | frames from a session not in control, or before a hello |
| 6 *skipped* | unknown frame types, records, controls and sounds |
| 7 *dropped voices* | voices dropped to keep the audio on time |
| 8 *late blocks* | audio blocks finished late |
| 9 *queued* | frames of ours that reached the platform's own SysEx queue instead of being read in the USB interrupt |

*queued* stays 0 on a sound firmware. It grows only if an update of the platform breaks the way our frames are kept
out of its queue, where they would take the place of a firmware update's. Those frames are dropped.

The Device sends a status after each welcome, and when a counter or `cores` changes, at most twice a second. The
Library writes a line in Strudel's log when a counter grows, at most once for each kind at each evaluation.

### Encoders, buttons and keys

Plain MIDI on **channel 16**, so that they never mix with the channels of stock `.midi()`. As in the frames, status and value
bytes are in hexadecimal: a key is always at `64`, which is 100.

| What | Message | Meaning |
|---|---|---|
| Encoder | `BF cc count`, `cc` 20 to 26 | KNOB 1 to 4, SELECT, ALGORITHM, PRESETS. `count`: clicks since power-on, modulo 128, clockwise counting up |
| Button | `BF cc 7F` pressed, `BF cc 00` released, `cc` 102 to 115. CCs, so that buttons never look like keys | PLAY, SAVE, HOME, FX, SEL, ENV, LFO, EDIT, GLO, OCT-, OCT+, ARP, SEQ, REC |
| Key | `9F note 64` pressed, `8F note 00` released | the MIDI note it plays, with the octave shift |

- The page works out clicks as `((count - before + 64) mod 128) - 64`, so up to 63 clicks either way between two
  messages.
- The Device sends an encoder's count at most once per audio block (5.8 ms), the latest only.
- The page uses KNOB 1 to 4, SELECT, ALGORITHM, PLAY, SAVE, HOME and the six mute buttons. The others are sent too, for
  completeness, and the Device acts on them itself (PRESETS, OCT-, OCT+). MASTER is not sent.
- Keys sound on the Device at once. No pattern receives them.

## 10. Damaged, missing, late and excess

The Device keeps one frame of ours (at most 240 bytes) while it arrives in the USB interrupt, checks it whole, then
acts on it. Nothing is sent again: a note sent again would be late.

| Case | What happens | Counter |
|---|---|---|
| `check` is wrong | the frame is dropped whole | *damaged* |
| More than 240 bytes before `F7` | dropped | *damaged* |
| Cut off by a new `F0` or a status byte before `F7` | dropped | *damaged* |
| Shorter than its fixed fields, a record running past the frame's end, controls that are not a multiple of three, a text without `00` or too long | dropped whole | *damaged* |
| A gap in `seq` | the missing bundles are counted | *lost* |
| A timed record late by at most 100 ms | played at once | *late* |
| A timed record late by more | dropped | *too late* |
| The waiting list is full: room for at least 64 timed records | the new record is dropped | *full* |
| A frame from a session not in control, or a bundle before any hello | dropped | *refused* |
| An unknown frame type, record, control or sound | skipped, the rest is used | *skipped* |
| A frame of ours in the platform's SysEx queue, not read in the interrupt | dropped | *queued* |
| A lost encoder message | the next count, or the next question, repairs it | - |
| A lost button or key message towards the page | not repaired. Keys do not affect the page | - |
| A lost answer | the session goes on. Five seconds without any answer end it | - |
| A frame towards the page that is damaged | the page drops it | - |

**Excess.** On Linux, frames sent faster than the Device reads them are lost without an error: 268 frames a second was
the most at 90 % load ([test on the FM-1](https://github.com/spippoli/strudelino/issues/21)). The Library therefore sends
**at most 100 frames in any second**, and the lost count shows if that is too many.

## 11. Stock `.midi()`, without the Library

A small layer for Strudel's own `.midi()` and any other sequencer. Notes can still hang here, so PLAY, a MIDI Stop and
the release record release them.

### Channels

| Channel | Part |
|---|---|
| 1 to 4 | synth Parts 1 to 4 |
| 10 | the drum Part |
| others | ignored |

- **Note on** with velocity above 0 plays the Part's current sound
  ([ADR 0008](../docs/adr/0008-device-plays-alone-and-the-code-wins-on-return.md)) at that note, with
  `gain = velocity / 127`, until its note off. It plays at once.
- **Note off**, or note on with velocity 0, releases it. Drums ignore it and play the hit to its end.
- The same note again on its channel ends the one that sounds, and begins anew: one note off is enough for both. Past 32 held notes, a new one
  ends the oldest.
- A pulled USB cable releases the notes that came over it, as their note off can no longer come. PLAY releases all of them, with a page or without.
- Pitch bend, program change, aftertouch and other CCs are ignored.

### Drums, General MIDI notes

| Notes | Sound |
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

Other notes are silent. Strudel's `.midi()` sends no note for a drum pattern without `note`, so such patterns are
silent here: the documentation says so.

### Control changes

They change the Part's current sound, for the notes it holds and the next ones, as a knob does without Strudel. With
`x = value / 127`:

| CC | Control | Value |
|--:|---|---|
| 7 | volume of the Part | `x` |
| 10 | `pan` | `value / 128` up to 64, then `0.5 + (value - 64) / 126`: 64 is the exact centre |
| 71 | `lpq` | `50 x` |
| 72 | `release` | `8 x²` s |
| 73 | `attack` | `8 x²` s |
| 74 | `lpf` | `20000 x⁴` Hz, at least 20 |
| 75 | `decay` | `8 x²` s |
| 91 | `room` | `x` |
| 120, 123 | - | release every note of that channel |

A held note follows 7, 10 and 71, and 74 and 91 if it began with a filter or a send: one that is only ready would take from what fits at
once. Attack, decay and release are heard from the next note. A decay falls to nothing, as in Strudel, unless the sound has a `sustain` below 1:
that stays. On channel 10 a change reaches all the drums. When more come than the Device can
follow, the latest of each wins, and no note waits for them.

CCs for a control the Part's Engine lacks are ignored. These curves are those of Strudel's `midimap` with the same
`min`, `max` and `exp`, so this map sends Strudel's own units:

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

### System messages

| Message | What happens |
|---|---|
| Stop `FC` | as the release record: waiting notes forgotten, every note released |
| Start `FA`, Continue `FB`, Clock `F8` | ignored. Stock `.midi()` sends Start at cycle 0 |

## 12. Traffic limits

| Way | Limit |
|---|---|
| Frames to the Device | at most 100 in any second, each at most 240 bytes |
| Slider rows | at most 20 a second for each row, the latest only |
| Questions | one a second, plus one at once after the answer to a welcome |
| Status | at most two a second |
| Encoder messages | at most one per encoder per audio block |

The Device reads encoders and our SysEx in the interrupt, and never waits for the screen.

## 13. Examples

[`examples.json`](examples.json) holds an example of every message, record, control and sound in this file, as bytes
and as meaning, with damaged and unknown ones, timing cases and stock `.midi()` messages. The tests of the firmware and
of the Library read it. Its format is described at its top.

[`test/`](test/) checks in CI that every example agrees with the layouts, sizes and tables here: `npm test` in this
folder, with Node 24 and nothing to install. The code there is a reference for the tests only, not part of either side.
