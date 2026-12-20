# The USB protocol between firmware and Library: three candidates

Research for [issue #11](https://github.com/spippoli/strudelino/issues/11), 2026-12-20. It prepares the decision and does not take it. Nothing was sent to an FM-1.

- **[source]**: read in the code, at the commits below.
- **[computed]**: printed by the scripts in [usb-protocol/](usb-protocol/).
- **[host]**: fm1-base's real receive code run on the computer, with a model of the clock around it.
- **[measured elsewhere]**: measured on the user's FM-1 with other firmware.
- **[inference]**: our conclusion, not checked.

| Short name | Repository | Commit |
|---|---|---|
| (none) | [charlesvestal/fm1-base](https://github.com/charlesvestal/fm1-base/tree/3a1320992d02fc030cc195558d0dfad0368e1085), the pinned commit | `3a13209` |
| `bsp/` | [hugelton/felucca-bsp](https://github.com/hugelton/felucca-bsp/tree/033f8279df35af942973964fae01872be12759a1), its submodule | `033f827` |
| `strudel/` | [uzu/strudel](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e), `main` on 2026-12-20 | `226316f` |
| `chromium/` | [chromium](https://github.com/chromium/chromium/tree/275ab730c03b331b16b5656ad19d5de596daac62), `main` on 2026-12-20 | `275ab73` |
| `webmidi` | npm `webmidi`, the version in Strudel's lock file | 3.3.1 |

## Summary

**Recommendation: candidate C, a mix.** Patterns travel as SysEx bundles in which every note carries its sound, its length and the time to play. Keys, encoders and stock `.midi()` use ordinary channel messages.

- **Size does not decide it.** The busiest tune needs under 400 USB events a second in any candidate, and the FM-1 accepts thousands.
- **Bunching decides it.** A 15-note chord sent when it is due reaches the sound code spread over 6 to 29 ms, in every candidate. With a time stamp the spread does not matter. [host]
- **Strudel already gives the time needed.** It hands over each event 236 to 372 ms early, and still 142 ms early with a badly blocked page. [measured elsewhere]
- **One SysEx per note through the platform's normal path fails under load**: seconds late. [host] Our frames must be read in the USB interrupt instead. fm1-base offers the hook for it, with one catch described below.
- **Notes cannot hang** in B and C, because the length is in the note.

## What the Device side allows

| Fact | Source |
|---|---|
| USB MIDI is polled 2,000 times a second, **never during a render**. A poll takes one packet: 16 events, or 48 bytes of SysEx | `device/main_fm1.c:304-336`, `bsp/chip/usb.c:2261` |
| Channel messages go into a queue of 64, shared with the TRS jack. A packet is refused unless 24 places are free, and the computer tries again | `bsp/chip/usb.c:771,2260-2275` |
| The template empties that queue once per render, in the audio interrupt | `template/app.c:45-63` |
| SysEx frames go into a 648-byte queue. **The main loop takes one per pass.** A frame over 646 bytes is dropped | `bsp/chip/usb.c:739,2088-2160`, `device/main_fm1.c:1722-1749` |
| A full SysEx queue also refuses the packets with notes | `bsp/chip/usb.c:2268-2271` |
| A full redraw on every pass ran 43 times a second when idle and **11 to 24 times under full load** | [measured on the unit, issue #8](https://github.com/spippoli/strudelino/issues/8) |
| `APP_SYSEX_BYTE` gives the app every SysEx byte in the USB interrupt | `include/plat.h:1172`, `bsp/chip/usb.c:2174-2178` |
| Towards the computer: 64 channel events, dropped silently when full. SysEx goes first, is sent from the main loop only, and can wait 200 ms | `bsp/chip/usb.c:817-832,2472`, `include/plat.h:671-679` |
| If the computer stops reading for 50 ms, waiting channel messages are thrown away | `bsp/chip/usb.c:2409-2460` |
| Encoders are read with `plat_enc`, which counts clicks since the last call. The template does it in the main loop | `include/plat.h:70`, `device/plat_fm1.c:64-75` |

**SysEx numbers already taken.** `F0 7D 53 52` is the screen reader and `F0 7D 4C` the logs and remote control (`device/announce.c:42-44`, `device/crashlog.c:217`, `device/main_fm1.c:998`). `F0 22 24 35` is the update and download key (`bsp/chip/usb.c:2164`). Frames that decode to `00 59` are the updater (`bsp/chip/ota.c:6-13`). The drafts use `F0 7D 55`. `7D` is the shared non-commercial id, so the hello must confirm who is there.

**Identity.** The updater's handshake `0x11` returns the package identity, such as `FM-1_9700`. It is answered from the main loop (`bsp/chip/ota.c:216-225`). It recognises other firmware too, but says nothing about our protocol version. A hello of our own is needed as well.

### Reading SysEx in the interrupt

The hook alone is not enough: the platform still queues the same frame for the main loop, and that queue blocks everything when full.

The hook runs *before* the platform stores the byte. The app is compiled in the same unit as the platform (`device/unity.c:756`). So once it sees `7D 55` it can clear the platform's `sx_collect` flag, and the frame is never queued. [source] We ran this against the real queue code: 500 of our frames were read there, and 500 platform frames mixed in still reached the main loop. [host]

It relies on a private variable. A hook that returns "mine, forget it" would be cleaner: a few lines, MPL-2.0, offered upstream. Either way, recheck it when the pinned commit changes.

## What the browser side allows

| Fact | Source |
|---|---|
| Strudel enables Web MIDI **with SysEx**. Chrome asks one permission that covers both, so SysEx adds no prompt | `strudel/packages/midi/midi.mjs:58-70`, `chromium/…/midi_access_initializer.cc:50-54` |
| `WebMidi`, `enableWebMidi`, `getClockBridge` and `ensureMinimalOutput` are among the modules copied to the page's globals | `strudel/website/src/repl/util.mjs:82-117`, `strudel/packages/midi/midi.mjs:29` |
| One `send()` may hold several messages. webmidi's `output.send(bytes, {time})` passes them on unchanged | `chromium/…/midi_output.cc:99-156`, webmidi `Output.send` |
| On Linux and Windows a time on `send()` is a delayed task in Chrome. On macOS the system does the timing | `chromium/media/midi/midi_manager_alsa.cc:293-302`, `_win.cc:811-819`, `_mac.cc:328-389` |
| **A message already handed over cannot be taken back**: Chrome has no `clear()` | `chromium/…/midi_output.idl`; [measured elsewhere][limits] |
| webmidi's NRPN helper sends six messages for a 14-bit value, each in its own `send()` | webmidi `sendNrpnValue`, `_deselectNonRegisteredParameter` |

**Two messages with the same time can swap** on Linux and Windows. Chrome turns each time into a delay measured at that moment, so equal times end up microseconds apart. [source; the swap itself is an inference] Stock `.midi()` sends mapped controls just before their note in this way. Rule for us: **one note, or one chord, is one `send()`**.

**Linux can drop bytes** although the FM-1 does not. The kernel's sequencer discards what does not fit in its 4,096-byte buffer (Linux v6.12 `sound/core/seq/seq_midi.c:97-114`). This is a possible cause of the loss seen with 4,000 CCs at once. [measured elsewhere][limits]

**Deadlines.** `onSchedule(hap, targetTime, cps)` gives the moment in audio-clock seconds (`strudel/packages/core/cyclist.mjs:77-107`). `getClockBridge().getPerformanceTime()` converts it to the clock of Web MIDI (`strudel/packages/superdough/clockbridge.mjs`). The length is `hap.duration / cps`, `clip` included (`strudel/packages/pattern/hap.mjs:54-65`).

How early events are handed over, on the live site in Chrome on Linux [measured elsewhere][limits]:

| Page | Earliest to latest, ms before due |
|---|---|
| Idle | 236 to 368 |
| Hidden tab, 40 s | 237 to 374 |
| Page blocked 300 ms of every 600 | **142** to 367 |

The first events after Play are closer, about 0.11 s by the scheduler's arithmetic (`strudel/packages/core/zyklus.mjs:30-48`), and notes from stock `midikeys()` about 0.01 s. A late note plays at once.

[limits]: https://github.com/spippoli/fm-strudel/blob/research/fm1-midi-limits/docs/research/fm1-midi-limits.md

## The candidates

In all three the Library applies Strudel's rules and sends plain numbers: `gain × velocity`, `clip` and tempo turned into seconds, and the envelope rule that drops defaults. Sound names become numbers. A note carries everything that is not default, so no note depends on the one before.

### Units

Every value has 14 bits. This is finer than the three significant digits a slider shows. [computed, tested]

| Kind | Steps | Used for |
|---|---|---|
| Frequency | 20 Hz to 20.5 kHz, logarithmic, 0.7 cent | `lpf` `hpf` `bpf` |
| Time | 0, then 0.5 ms to 32 s, logarithmic, 0.07 % | envelopes, length, delay time |
| Gain | 0 to 4 | `gain`, `postgain` |
| Level | 0 to 2 | sends, sustain |
| Pan | 0 to 1, centre exact | `pan` |
| Decibels | 0 to 64, 1/256 dB | `lpq` |
| Octaves, semitones | ±8 octaves, ±64 semitones | `lpenv`, `penv` |
| Pitch | semitone + 1/128 | `note` |

With 7 bits a cutoff moves in steps of about one semitone. The sound can be smoothed, but the number on the screen would not match the code. The list of controls in [protocol.mjs](usb-protocol/protocol.mjs) is a draft of 49 and follows the Engine decision (#9).

### A: plain MIDI

One channel per Part. Sent when due.

| Message | Bytes |
|---|---|
| Start afresh | `Bc 79 00` |
| Sound, if changed | `Cc sound` |
| Control 0-28 | `Bc n msb`, `Bc n+32 lsb` |
| Control 29 and up | `Bc 63 00`, `Bc 62 id`, `Bc 06 msb`, `Bc 26 lsb` |
| Fraction of a semitone | `Bc 5E frac` |
| Note, then its end at the right time | `9c note level`, later `8c note 00` |

A knob on a held note is the control pair on that channel, and it reaches every note of the Part. Slider text, hello and errors do not fit in plain MIDI, so they still need the SysEx messages below.

### B: one SysEx per note

Sent when due.

```text
F0 7D 55 1p  <note body>  F7                      p = Part
<note body> = sound, pitch hi lo, length hi lo, groups, one flag byte per group used, then hi lo per control
```

The flags say which controls follow. Each group holds seven controls that are often used together. A Device skips controls it does not know, because all have the same size.

### C: timed bundles, and channel messages for what is immediate

The Library collects everything from one scheduler pass and sends it at once, about ten times a second.

```text
F0 7D 55 20 seq {record}* check F7                at most 240 bytes, then a second bundle
record  0p time hi lo <note body>                 a note for Part p, at this Device time
        1k control hi lo                          KNOB k's slider changed: held and waiting notes that follow it
        20                                        forget waiting notes, release held ones
```

- **Time**: 14 bits in steps of 0.25 ms. It wraps after 4.1 s, far beyond the 0.4 s in use.
- **`seq`** counts bundles, so a gap is noticed. **`check`** makes the sum of the bytes 0 modulo 128.
- **Follow**: a note can carry the control ids `follow1`, `follow2` with "this control comes from KNOB k". The Library sets it only when the slider feeds the control directly, as in `.lpf(slider(500))`.

### Messages shared by B and C, and needed beside A

| Message | Layout | Size |
|---|---|---|
| Hello | `F0 7D 55 01 major minor session F7` | 8 B |
| Hello reply | `F0 7D 55 02 major minor session fw×3 parts voices counters×7 name F7` | 30 B |
| Ping and reply | `F0 7D 55 03 n F7`; the reply adds the Device time at arrival and at departure | about 6 and 12 B |
| Error report | `F0 7D 55 04 code count arg hi lo F7` | 9 B |
| Slider on the screen | `F0 7D 55 3k position hi lo label 00 value F7`, label 12 and value 8 ASCII characters | 18 B for `cutoff 1234` |
| Encoder | `BF 14+e count`: clicks since power-on, modulo 128 | 3 B |
| Key | `90 note level`, `80 note 00` | 3 B |
| Button | `9F number 7F`, `8F number 00` | 3 B |

Encoder and key messages are the same in all candidates. Ping is not in the scripts.

## Numbers

Corpus: the 31 tunes in Strudel's own test snapshot (4,254 notes) and the six reference patterns of issue #7. Those give only pitch, length and level, so we added a full set of controls (19 per note). Tunes are played at their own tempo, or Strudel's default.

### Size [computed]

One USB event is 4 bytes on the wire and holds one channel message or 3 bytes of SysEx. A packet holds 16 events.

| | Bytes per note | Events per note, mean / p95 / max | Peak events in 5.8 ms | Peak events in 1 s |
|---|--:|--:|--:|--:|
| **31 tunes** | | | | |
| A | 25 | 8.4 / 17 / 34 | 198 | 365 |
| A with 7 bits | 17 | 5.8 / 10 / 19 | 121 | 228 |
| B | 20 | 7.1 / 10 / 16 | 134 | 252 |
| C | 21 | 7.0 / 9 / 15 | 123 | 232 |
| **Six reference patterns at once** (66 notes/s) | | | | |
| A | 123 | 41 / 41 / 42 | 526 | 2,700 |
| A with 7 bits | 69 | 23 / 23 / 24 | 292 | 1,512 |
| B | 54 | 18 / 18 / 18 | 234 | 1,188 |
| C | 55 | 18.3 / 17 / 17 | 236 | 1,197 |
| **Artificial**: 16 notes at once, 20 controls each | | | | |
| A / B / C | 129 / 54 / 54 | 43 / 18 / 18 | 673 / 288 / 288 | the same |

The 64-place queue with 24 kept free takes 48 events before it refuses a packet. Every peak above is larger, so **any chord of rich notes fills the queue**. Nothing is lost, but the computer has to wait.

### Through fm1-base's queues [host]

Time from sending until **the last note** is known to a render, and the spread between first and last. Worst of 32 starting moments. The load figures come from issue #8, and the loop passes assume a full redraw on every pass.

| 15-note chord from the tunes, ms | Render 20 %, pass 1 ms | Render 85 %, pass 59 ms | Render 95 %, pass 91 ms |
|---|--:|--:|--:|
| A | 29 / 23 | 30 / 29 | 58 / 52 |
| A, queue emptied every 1 ms | 14 / 12 | 35 / 29 | 64 / 52 |
| B, platform path | 23 / 17 | **964 / 894** | **1,399 / 1,300** |
| B, read in the interrupt | 10 / 6 | 23 / 17 | 41 / 35 |
| C, platform path | 10 / 6 | 134 / 64 | 204 / 93 |
| **C, read in the interrupt** | **10 / 6** | **23 / 12** | **35 / 17** |

Played through, median and worst delay in ms:

| | Busiest tune (28 notes/s), 85 % | Six patterns (66 notes/s), 85 % | Six patterns, 95 % |
|---|--:|--:|--:|
| A | 6 / 18 | 11 / 76 | 25 / 139 |
| B, platform path | 6,449 / 12,775 | 16,237 / 29,871 | 26,248 / 49,737 |
| B, interrupt | 5 / 14 | 6 / 35 | 11 / 64 |
| C, platform path | 41 / 73 | 1,284 / 1,583 | 4,514 / 8,400 |
| **C, interrupt** | 7 / 12 | 11 / 35 | 21 / 64 |

- In A and B these delays are heard, as late and smeared chords. **In C they are hidden while they stay below the lead**: 64 ms at worst here, against 142 ms or more.
- These rows assume that the computer fills its packets. **If it sends one packet per message**, A needs 119 ms for the 15-note chord at 20 % load and 453 ms at 85 %. C needs 10 and 23 ms. Which one happens depends on the operating system and is to be measured.
- C on the platform path keeps up with every tune, but not with the six patterns at once.

### What these figures say about latency

They cover one stretch only: from the USB port to the render that uses the note. Before it come the browser, the operating system and the cable. After it comes one block (5.8 ms) and the converter. **None of that is measured with this firmware.** On Felucca a ping from the page and back took 1.6 ms (median), 3.3 ms (p95). [measured elsewhere][limits]

## The ticket, point by point

### A note with its parameters, on time

All three keep them together: A collects controls until the note-on, B and C put them in one frame. The difference is in time.

| | Play on arrival (A, B) | Play at a time stamp (C) |
|---|---|---|
| Who keeps the time | Chrome's delayed task, then the queue | the Device, to the sample |
| Jitter | Chrome's timer, plus up to one block (5.8 ms), plus the spread above | the error of the shared clock |
| Busy page or screen | heard | hidden while shorter than the lead |
| After Stop | what was handed over still plays | one message clears what is waiting |
| Added delay | none | none: Strudel already schedules ahead |
| Cost | none | a clock to share, and memory for waiting notes |

Waiting notes: at most 15 within the longest lead in the tunes, and 33 with the six patterns. [computed] 64 places of about 100 bytes would take 6 KB. [inference]

**Clock.** The Library pings once a second and the reply carries the Device time. It uses the ping with the smallest uncertainty among the last eight. The figures are a model, with clocks 100 ppm apart. [computed]

| Random delay each way, mean | Error, median | p99 | Worst |
|---|--:|--:|--:|
| 0.5 ms | 0.14 ms | 0.6 ms | 0.7 ms |
| 3 ms | 0.4 ms | 2.0 ms | 2.3 ms |
| 10 ms | 1.0 ms | 4.8 ms | 6.7 ms |

Without correction the clocks would be 60 ms apart after ten minutes. The Library should apply corrections gradually, so that an even hi-hat stays even. A constant delay difference between the two directions cannot be seen this way and shifts everything by half of it. The codec's delay is also unknown. One constant, set once by ear or by measurement, covers both.

### Slider text

The Library formats the number, so the screen shows exactly what the code shows. At most 20 updates a second for each slider, latest only. On the Device the interrupt keeps the newest text for each knob and the screen draws it when it can. No queue, so it never delays a note.

### Hello and version mismatch

1. The Library finds the port by name, sends the hello and waits about 0.5 s.
2. **Same major version**: work. A newer minor version may add controls, and an older Device skips them.
3. **Different major version**: the Library sends no notes and says which side to update. The Device shows the same.
4. **No reply**: the Library asks the updater's handshake. It can then say "this FM-1 runs other firmware" instead of "not found".
5. The reply carries the encoder counts, so the first click does not jump.
6. `session` is a random number per page. With two tabs open, the last hello wins and the other tab is told.

Notes sent before a hello are refused with an error report.

### Stock `.midi()`, without the Library

It sends note-on, note-off and mapped CCs, and Start at cycle 0 (`strudel/packages/midi/midi.mjs:355-461`).

| Useful | Detail |
|---|---|
| Notes | channels 1 to N are the Parts |
| Drums on channel 10 | only patterns that set `note`. 470 of 4,254 notes in the tunes have none and are silent; 16 of 31 tunes contain some |
| CCs with the usual numbers | 7 volume, 10 pan, 71 resonance, 72 release, 73 attack, 74 cutoff, 75 decay, 91 reverb. The user writes a `midimap`; a step is 1/127 |
| All notes off (123, 120) and Stop | release everything |
| Start | ignored |

The same CCs serve any other sequencer or keyboard. It is a small layer over A's receiving side, without the 14-bit pairs.

### A held note that follows a knob

Two ways, with the same messages:

1. **Through the page.** The Device sends the click. The Library moves the slider and sends the new value back with record `1k`. There is one owner of the value, so nothing can disagree. Estimate: 10 to 35 ms with an idle page and a light screen. [inference] It stutters when the page is busy.
2. **On the Device at once.** The Device also applies the click itself, with the slider's range, curve and step. The Library's value comes back with the encoder count it has seen. The Device takes that value and adds only the clicks after it. The two always end equal. The price is the same curve and acceleration written twice.

Recommendation: start with 1 and measure it. Go to 2 only if it feels slow. The change is additive: one more message with the range, and the count in record `1k`.

Either way encoders must be read often. In the template's structure a slow redraw bunches the clicks, and acceleration then misreads them. Draw in small pieces.

### Loss and recovery

| What | Result |
|---|---|
| FM-1 receive queue full | packets wait, nothing is lost |
| Linux buffer full, or a bug | a gap in `seq` or a wrong `check`. The bundle is dropped and reported. No resend: the note would be late |
| Lost note in A | its controls or its **note-off** go missing, and nothing shows it |
| Too many waiting notes | the latest is dropped and counted in an error report |
| Encoder message lost | the next count repairs it. Counts are also repeated with each ping reply |
| Key-off lost towards the computer | the Device keeps the list of held keys and resends it on a hello |
| Session change or cable | `plat_usb_session` changes (`include/plat.h:695`). Waiting notes are dropped and the Library says hello again |

Error reports are counters, at most two a second, shown once by the Library in Strudel's log.

### Stuck notes

- **B and C**: none. Each note ends by itself, also when the page is closed, reloaded or crashes.
- **Stop**: there is no hook for it. The `strudel-stop` message that Strudel's MIDI code listens for has no sender in the source at this commit. The log event `[cyclist] stop` does exist (`strudel/packages/core/cyclist.mjs:184`, `strudel/packages/pattern/logger.mjs:40-50`). The Library can watch it and send record `20`.
- **Closing the page**: the Library can try record `20` on `pagehide`. If it does not arrive, at most 0.4 s of notes play to their end.
- **A, and stock `.midi()`**: the note-off waits inside Chrome. On Linux and Windows, closing the last page that uses MIDI destroys the object that owns the waiting messages (`chromium/media/midi/midi_service.cc:63-85`, `task_service.cc:183-206`). **The note-off is then lost and the note hangs.** [source; not tried]
- **No silence timer.** A missing ping must not cut the sound, because hidden tabs slow their timers. For stock notes a button on the Device should release everything.

## Comparison

| | A: plain MIDI | B: SysEx per note | **C: timed bundles + channel messages** |
|---|---|---|---|
| Chord tightness | worst | depends on load | exact, within the clock error |
| Busy page or screen | heard | heard | hidden up to the lead |
| Works without the interrupt reading | yes | no | tunes yes, dense sets no |
| Notes can hang | yes | no | no |
| Other software can play it | yes | no | through the stock layer |
| New controls later | CC numbers run out, NRPN costs four messages | skipped by older Devices | skipped by older Devices |
| Code to write | least | middle | most: shared clock, waiting notes |
| Depends on a platform detail | no | yes | yes |

**If C's clock proves unreliable**, the same frames without time give B. **If reading in the interrupt is not possible**, C on the platform path still plays normal tunes when the screen is drawn in small pieces.

## To measure on the FM-1 before locking the choice

None was run. Each needs an installed test app and the user's go-ahead.

| # | Question | Smallest test | Decides |
|---|---|---|---|
| 1 | Does reading in the interrupt hold on the Device? | An app that counts our frames in `app_sysex_byte` and clears `sx_collect`. Send 10,000 with numbers, at 20 % and 90 % load with constant redraws. Compare counts | C or the platform path |
| 2 | How full are the packets? | Same app: histogram of events per poll, for a chord in one `send()` and in many. On Linux, then Windows and macOS if available | how bad A is |
| 3 | Does the shared clock hold? | Ping once a second for ten minutes from strudel.cc, idle and with a heavy pattern. Log round trip and drift | time stamps |
| 4 | Are timed notes even? | Clicks every 125 ms by time stamp and by arrival, recorded over USB audio. Compare the spread | C against B |
| 5 | Constant delay | Strudel's own click and a Device click at the same moment, recorded together from both outputs | the fixed correction |
| 6 | Knob to held note through the page | Device sends a click, the page answers with a value, the Device times it. Idle page, busy page | option 1 or 2 above |
| 7 | Encoder clicks during redraws | Turn fast at full load, log the time between reports | how to draw, acceleration |
| 8 | Closing the page | Hold a stock `.midi()` note and close the tab. Then the same with `pagehide` and record `20` | the release button |

Tests 1 to 4 fit in one throwaway app. Test 1 comes first.

## Running the scripts

```sh
cd docs/research/usb-protocol
STRUDEL=<strudel checkout> node --test protocol.test.mjs
node measure.mjs <strudel checkout> <fm1-base checkout, with bsp>
```

They need Node 24, `gcc`, `python3`, and the branch `origin/prototype/voice-cost` for the reference patterns. Run on 2026-12-20: 7 tests passed, with 5,000 random notes and all 4,254 from the tunes going through the encoders and back.

| File | What |
|---|---|
| [protocol.mjs](usb-protocol/protocol.mjs) | the three layouts, encoders and decoders |
| [corpus.mjs](usb-protocol/corpus.mjs) | reads the tunes and the reference patterns |
| [protocol.test.mjs](usb-protocol/protocol.test.mjs) | round trips, loss, damage, older Device |
| [queues.c](usb-protocol/queues.c) | drives fm1-base's own receive code |
| [measure.mjs](usb-protocol/measure.mjs) | prints the figures above |

## Limits of this work

- The clock around the queues is a model: renders of equal length, a free main loop between them, and a computer that always has the next packet ready. The load figures are from a benchmark that redraws all the time, so real use should be milder.
- The tunes use few controls (2 per note at the median after our rules), because many play samples. The reference patterns stand for rich sounds, but their controls are ours.
- Many tunes are in the snapshot for one cycle only, and it does not show tempo changes inside a tune.
- Chrome was read, not run. No real browser sent any of these messages: a browser with Web MIDI would have opened the connected FM-1.
- Not studied: several FM-1s at once, Firefox, Safari, and Strudel's optional sync mode.
