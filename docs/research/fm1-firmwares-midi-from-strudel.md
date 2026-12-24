# FM-1 firmwares that stock strudel.cc can play over MIDI

Research date and access date of every source: **2026-12-24**. Nothing here was tested on an FM-1, in a simulator or
in Strudel: it comes from reading source code and makers' documents. Code links are pinned to the commit that was read,
which is not always the commit a release was built from.

## Short answer

Many firmwares can. Strudel's own `.midi()` in Chrome is enough, with no library to load. The ones to try first:

| For | Firmware | Why |
| --- | --- | --- |
| Playing notes, nothing to install | **Official V16** | Eight Voices, 20 notes, notes on a channel per Voice. The CCs cover effects and performance, not the synth's own parameters. |
| Playing notes, with an open firmware | **SLOOP 2.8.5** | Three synth tracks on channels 1–3, GM drums on 10, a short standard CC map. Ignores Strudel's Start by default. |
| Deep CC control of one synth | **J6 1.4.0** | Every sound parameter has a documented CC, on any channel. No Start problem. |
| Deep CC control, several parts | **Adrift 0.4.0** | Up to six groups, 16 voices, about 80 CCs handled in the code. **DUELL 1.6.1** has a map of similar size for two parts, but Start needs a setting. |
| Drums and a whole track | **FLOOR 0.1** | A sound module: kick and drums, bass, pad, pluck and risers on channels 10 and 1–4, each with CCs, and no sequencer to start by accident. |
| Deep CC control of drums | **Elixir 1.7.1** | Seven drum tracks on channels 1–7, with CC and NRPN for the voices. |
| General MIDI, 16 channels | **GM-1 0.6.1** | 128 programs by Program Change, drums on 10. |

**The main trap:** Strudel sends MIDI Start with every event that begins at cycle 0. On X0X, fm1-tonic, S1Vave, FM1-GM,
DUELL, Polly, M-VANCE, probably FM1 Open and possibly the official firmware, that can start the FM-1's own sequencer on
top of the pattern. See [Start and Stop](#start-and-stop).

## How complete this is

- [The Firmware Hub](https://thefirmwarehub.com)'s [catalogue](https://thefirmwarehub.com/catalog.json), updated
  2026-12-24 09:02 UTC, lists **577 firmwares** from 575 repositories, all for the FM-1. Versions and dates below come
  from it unless another source is given.
- The official firmware comes from [M-VAVE's download page](https://www.m-vave.com/download). The catalogue still has
  V15; the maker's page has **V16**.
- GitHub searches found more repositories than the Hub lists. They were not followed up, so the list is **not
  exhaustive**.
- A text search over 582 repositories (the Hub's, plus a few added by hand; 4 gave no source files) found the byte
  `0x90` and the word MIDI in the same source file in 539. That is only a **hint** that MIDI input is common: the match can also
  be MIDI output or shared code. It is not a count of usable firmwares.
- About twenty were read in detail. They were chosen by installs, by the size of their CC documentation and by type. A
  firmware missing from this page was **not examined**; that does not mean it lacks MIDI input.

How each claim is supported:

- **code**: the handling of incoming MIDI was read in the source
- **docs**: stated by the maker, not checked in code
- **not found**: looked for and not found, which is not the same as unsupported

## Comparison

"Start" is what Strudel's MIDI Start does with the firmware's default settings.

| Firmware (version, date) | Licence | Notes: channels and polyphony | Sound control | Start | Evidence |
| --- | --- | --- | --- | --- | --- |
| Official V16 (2026-10-21) | closed | 8 Voices, a channel each; 20 notes shared | FX on CC 70–93; CC 1, 2, 4, 7, 11, 64; bend; PC | may start the sequencer | docs |
| FM1 Open V14 (2026-10-19) | GPL-3.0 app, closed engine | 1–7 → tracks 1–7, 10 → track 8 | about 15 CCs, by engine | probably starts it | docs; code in part |
| SLOOP 2.8.5 (2026-11-04) | GPL-3.0 | 1–3 synths, 10 drums, others the selected track | 12 CCs, 16 learnable, bend, PC | ignored | code |
| Skiff 2.8 (2026-12-12) | GPL-3.0 | 1–6 → tracks 1–6 | about 11 CCs, 10 learnable, bend, bank + PC | ignored | code |
| Felucca 1.8.6 (2026-12-22) | GPL-3.0 | 1–4 → tracks 1–4 | about 11 CCs, bend, PC | ignored | code |
| JIANT V10.9.61 (2026-12-23) | GPL-3.0 | 1–6 → tracks 1–6 (5 and 6 need TRACKS 6) | 23 mapped CCs, bend, PC; NRPN per the docs only | ignored | code, except NRPN |
| J6 1.4.0 (2026-10-29) | MPL-2.0 | any channel; 6 voices | the whole synth by CC, bend, pressure, PC | ignored | code |
| Adrift 0.4.0 (2026-11-15) | MPL-2.0 | up to 6 groups on channels set by the preset; 16 voices | about 80 CCs, bend, pressure, PC | restarts the arps only | code |
| DUELL 1.6.1 (2026-12-24) | GPL-3.0 | 1 and 2 → parts 1 and 2 | 77 CCs, bend, bank + PC | **starts it** | code |
| S1Vave 2.0.1 (2026-11-13) | GPL-3.0 | omni, or a channel for A and the next for B; 8 voices | about 40 CCs, PC | **starts it** | code |
| M-VANCE 4.5 (2026-12-22) | GPL-3.0 | two parts, channels per program; 12 voices | about 40 CCs, bend, PC | **starts it** | code |
| ANTHEM 0.1 (2026-12-14) | MPL-2.0 | any channel; one voice | about 40 CCs, bend, pressure | restarts gate and delay | code |
| DX747 0.1 (2026-11-06) | GPL-3.0 + SDK exception | 8 parts on 1–8; 16 voices | CC 1, 2, 4, 7, 10, 11, 64, 71/74, 91; bend, PC; DX7 SysEx | ignored | routing in code; engine closed |
| FLOOR 0.1 (2026-12-14) | MPL-2.0 | 10 drums, 1 bass, 2 pad, 3 pluck, 4 risers | CCs on every part | no sequencer | code |
| Elixir 1.7.1 (2026-12-03) | GPL-3.0 | 1–7 → D1 D2 D3 SN CY CH OH, 10 global | CC and NRPN for the voices, PC | ignored | code |
| X0X 1.3.1 (2026-11-29) | GPL-3.0 | 10 = 909, 11 = 808, 2 and 3 = 303s, 4 = break | CCs on every part and the mixer | **starts it** | code |
| fm1-tonic 1.9.13 (2026-12-14) | GPL-3.0 | drums on GM notes, by part | CCs behind a setting | **starts it** | code |
| GM-1 0.6.1 (2026-12-07) | GPL-3.0 | 16 channels, drums on 10; 24 voices | GM controllers, bend, PC | nothing found | code |
| fm1-sf2 1.2.0 (2026-11-19) | not given in the catalogue | 16 channels, drums on 10; 40 voices | GM controllers, bend, bank + PC | not found | docs |
| Polly 0.6.5 (2026-11-29) | GPL-3.0 | 16 channels | GM controllers, PC | **starts the arranger** | code |
| FM1-GM 1.2.0 (2026-11-08) | GPL-3.0 | the selected track, or 16 channels in MULTI | GM controllers, bend, PC in MULTI | **starts it** | code |

USB: felucca-bsp, the hardware layer under Felucca and many of these firmwares, presents a
[class-compliant USB-MIDI interface](https://github.com/hugelton/felucca-bsp/blob/c29b16931fa017a0ec4ede14c96d4176b1fa294f/chip/usb.c#L4-L25).
The official manual says the FM-1 ["appears as a standard USB MIDI device"](https://m.media-amazon.com/images/I/A1WOydif9HL.pdf).
Chrome should therefore see them without a driver (inferred).

## The Strudel side

Read from Strudel at commit
[`6a80d7b`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs),
2026-12-24. The file served by strudel.cc that day,
[`midi.fBYZZUvw.js`](https://strudel.cc/_astro/midi.fBYZZUvw.js), has the same Start and Stop code; the rest was not
compared.

### What `.midi()` sends

- **Port.** A name matches any output that [contains it](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/util.mjs#L27-L45).
  With no name it takes a port with "IAC" in it, else the first output, which may not be the FM-1. Always pass the
  name. The log prints the ports found.
- **Notes.** Note on with velocity = [`gain` × `velocity`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L397),
  which must stay [between 0 and 1](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L279-L280),
  and a note off just before the event ends. The default velocity is 0.9 and the
  [default channel 1](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L329-L332).
  Drums need note numbers in `note("36 38")`: `s("bd")` sends no note.
- **Channel.** [`midichan`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/website/src/pages/learn/input-output.mdx#L63), 1–16.
- **CC.** `ccn` is the number and `ccv` a value [from 0 to 1, sent as 0–127](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L205-L215).
  For a raw value *v* write `ccv(v/127)`. One event carries one `ccn`; for more, use several `$:` lines or a
  [`midimaps`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L127-L163) entry.
- **Smoothness.** A CC goes out once per event. A sweep needs `segment(n)`, and it moves in steps.
- **Order.** In one event, `midimap` CCs go [before the note; Program Change, `ccn`/`ccv`, NRPN and bend after it](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L399-L455).
  A Program Change on the same event as a note therefore arrives after the note.
- **Others.** `progNum` 0–127, `midibend` −1 to 1, `miditouch` 0 to 1 (channel pressure), `sysexid`/`sysexdata`, and
  [`nrpnn("msb:lsb")` with `nrpv`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/core/controls.mjs#L3305-L3325).
  Unlike `ccv`, `nrpv` is a raw 0–127 number.

### Start and Stop

- Every event that begins at cycle 0 also sends
  [MIDI Start](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L457-L461).
  Several `$:` lines send several Starts.
- Stopping the pattern sends
  [MIDI Stop to every MIDI output](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L78-L82) of the computer.
- MIDI clock is **not** sent unless the pattern asks, for example with
  [`midicmd("clock*48")`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/website/src/pages/learn/input-output.mdx#L97-L103).
  A sequencer started this way runs at its own tempo or waits for a clock, depending on the firmware.

What to do on a firmware that obeys Start, safest first:

1. Turn it off, where a setting exists: DUELL's *MIDI START/STOP OFF*, M-VANCE's *CLK IN OFF*, Polly's internal clock.
2. Leave the FM-1's own pattern empty.
3. Shift every line so that nothing begins at cycle 0, for example with `.late(1/128)`. This follows from the code and
   is untested.

## Recommended firmwares

All snippets are **untested**. Port names come from the firmware's source or manual unless marked; check them against
the names Strudel logs. In Strudel, use single quotes for the port name: double quotes become mini-notation.

### Official V16: notes with nothing to install

- [V16 release notes](https://yms-file-store.oss-cn-hongkong.aliyuncs.com/software/releaseNote/firmware/FM-1.txt): eight
  Voices, each with its own MIDI channel, level and pan, sharing 20 notes. The V15 notes in the same file say V15 had
  one part and 12 notes.
- The notes give these CCs: FX on **CC 70–93**, only on the **Effect Ch** (Filter 70–73, Reverb 74–77, Delay 78–81,
  Distortion 82–85, Chorus 86–89, Phaser 90–93); CC 1, 2 and 4 for modulation; CC 7 master volume; CC 11 expression.
- **The maker's [MIDI document](https://yms-file-store.oss-cn-hongkong.aliyuncs.com/software/releaseNote/firmware/FM-1%20MIDI%20EN.docx)
  is out of date for V16.** It still lists the FX on CC 0–23, which the V16 notes say no longer work. It is the source
  for the rest: notes on all channels by default, Effect Ch 2, Program Change 0–127, bend, sustain, and single DX7
  parameters by SysEx. Whether V16 kept those defaults was not found.
- On the Effect Ch, V16 uses notes 0–26 to light the key LEDs and they make no sound.
- No CC for the FM synth's own parameters (operators, envelopes) was found.
- The MIDI document says Start plays from step 0. Whether that needs external clock was not found.

```js
// Untested. USB port name not found: replace 'FM-1' with the one Strudel logs.
$: note("<c3 a2 f2 g2>*2").midichan(1).midi('FM-1')
// Effect Ch (2 in the older document). CC 72 should be the filter's cutoff: order inferred from V15.
$: ccn(72).ccv(sine.segment(16).slow(4)).midichan(2).midi('FM-1')
```

### SLOOP 2.8.5: an easy open groovebox

- Channels [1, 2, 3 for the synths and 10 for the drums](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/GUIDE.md#L958-L982);
  any other channel plays the selected track. Drums use GM notes (36 kick, 38 snare, 42 hat, 46 open hat).
- [CCs](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/GUIDE.md#L1005-L1034): 5 glide,
  7 level, 10 pan, 11 expression, 71 resonance, 72 release, 73 attack, 74 cutoff or brightness, 75 decay, 91 reverb,
  93 chorus, 94 delay. MIDI LEARN binds up to 16 others.
- Code: [notes and CCs](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/firmware/src/seq.c#L3437-L3530);
  Start is [ignored](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/firmware/src/seq.c#L3176-L3180)
  with SYNC at INT, [the default](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/firmware/src/params.c#L170).

```js
// Untested. The USB port is called 'Felucca', not 'SLOOP'.
$: note("c2 [c2 eb2] g1 bb1").midichan(1).midi('Felucca')
$: ccn(74).ccv(sine.range(.2,.9).segment(16).slow(4)).midichan(1).midi('Felucca')
$: note("36 42 38 42").midichan(10).midi('Felucca')
```

### J6 1.4.0: a whole synth by CC

- A six-voice Juno-style synth that listens on [any channel](https://github.com/JackieAlacrity2373/fm1-j6/blob/daa88230233cc3db9cc478f3e22e4449aa6d2f77/docs/MIDI_CC.md#L11).
- [Full CC chart](https://github.com/JackieAlacrity2373/fm1-j6/blob/daa88230233cc3db9cc478f3e22e4449aa6d2f77/docs/MIDI_CC.md):
  20 range, 21 saw, 22 pulse, 23 sub, 24 noise, 25 pulse width, 27 filter envelope, 31 high-pass, 74 cutoff,
  71 resonance, 73/75/70/72 ADSR, 76–79 LFO, 93 chorus, and more. Values above a control's maximum are clamped, so for
  the chorus (0–3) send `ccv(2/127)`, not `ccv(.5)`.
- Code: [input](https://github.com/JackieAlacrity2373/fm1-j6/blob/daa88230233cc3db9cc478f3e22e4449aa6d2f77/src/app.c#L174-L191).
  It drops every status from `0xF0` up, so Start and Stop do nothing.
- The chart asks for CCs [about 2 ms apart](https://github.com/JackieAlacrity2373/fm1-j6/blob/daa88230233cc3db9cc478f3e22e4449aa6d2f77/docs/MIDI_CC.md#L125):
  a long burst can overflow the input. Avoid many CCs on the same event.

```js
// Untested.
$: note("<[c3,eb3,g3] [ab2,c3,eb3]>").midichan(1).midi('J6 FM-1')
$: ccn(74).ccv(sine.range(.2,.8).segment(32).slow(4)).midichan(1).midi('J6 FM-1')
$: ccn(93).ccv(2/127).midichan(1).midi('J6 FM-1')
```

### Adrift 0.4.0: deep CC on up to six parts

- A 16-voice resonator synth split into up to six groups. Each group answers on its own channel, and groups may share
  one. The channels are [set by the preset](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/src/synth/presets.c#L1617-L1630),
  so check the GRP page before using more than channel 1.
- [CC chart](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/README.md#L217-L240): exciter 14–21, envelope 1
  on 22–28, LFOs 31–38 and 83–86, filter 74/71, resonator feedback 75, envelope 2 on 73/80/81/72, arps 102–109, effects
  110–119. Program Change 0–23 loads the factory presets.
- Code: [CCs](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/src/synth/midi.c#L11-L225) and
  [messages](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/src/synth/midi.c#L233-L308).
  Start [only resets the arpeggiators](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/src/synth/arp.c#L332-L350).

```js
// Untested. USB port name not found: replace 'FM-1' with the one Strudel logs.
$: note("c3 g3 eb3 bb3").midichan(1).midi('FM-1')
$: ccn(75).ccv(sine.range(.3,.8).segment(16).slow(8)).midichan(1).midi('FM-1')
```

### FLOOR 0.1: drums, bass and chords together

- A sound module with no sequencer. [Parts](https://github.com/alextrzyna/fm1-floor/blob/adbaac8f44487e2ecb971bbfefa930b31951fcc5/app/docs/MANUAL.md#L37-L47):
  channel 10 kick (36, 35) and drums (38 snare, 39 clap, 42 hat, 46 open hat), 1 bass, 2 pad and 3 pluck with six notes
  each, 4 risers.
- [CCs](https://github.com/alextrzyna/fm1-floor/blob/adbaac8f44487e2ecb971bbfefa930b31951fcc5/app/docs/MANUAL.md#L107-L164):
  74 and 71 are cutoff and resonance on channels 1, 2 and 3; on channel 10, 20–24 shape the kick. CC 85 sets each
  part's pump depth.
- Code: [input](https://github.com/alextrzyna/fm1-floor/blob/adbaac8f44487e2ecb971bbfefa930b31951fcc5/app/app.c#L86-L105).
- It is a first version, 0.1.

```js
// Untested.
$: note("36*4").midichan(10).midi('FLOOR FM-1')
$: note("~ 42 ~ 42").midichan(10).midi('FLOOR FM-1')
$: note("c2*8").midichan(1).midi('FLOOR FM-1')
$: ccn(74).ccv(saw.range(.2,.8).segment(16).slow(4)).midichan(1).midi('FLOOR FM-1')
$: note("<[c3,eb3,g3] [ab2,c3,eb3]>").midichan(2).midi('FLOOR FM-1')
```

### Elixir 1.7.1: drums shaped by CC

- Tracks D1 D2 D3 SN CY CH OH on [channels 1–7, global on 10](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/firmware/src/engine.c#L24-L34).
  By default a note plays its track at [the note's pitch](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/MANUAL.md#L1728),
  so GM drum notes on channel 10 do not make a kit.
- [Voice CCs](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/MANUAL.md#L1784-L1792), in the order
  D1 D2 D3 SN CY HH: filter 38–43, resonance 44–49, volume 89–94. **NRPN** *n*
  [sets parameter *n* + 128](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/MANUAL.md#L1730).
- **Do not send CC 0 or stray Program Changes:** they can load kits and patterns.
- Code: [CC and messages](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/firmware/src/midi.c#L253-L362);
  Start is [ignored](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/firmware/src/seq.c#L2989-L2992)
  unless the tempo is turned down to MIDI.

```js
// Untested.
$: note("c3*4").midichan(1).midi('Elixir')
$: note("~ c3").midichan(4).midi('Elixir')
$: ccn(38).ccv(sine.segment(16).slow(4)).midichan(1).midi('Elixir')
```

### GM-1 0.6.1: General MIDI

- [16 channels, drums on 10, 128 programs](https://github.com/Bat51/gm-1/blob/3826849ddd63dcac290d655b8ca6dc3f1ec915ca/docs/MANUAL.md#L148-L162),
  with modulation, volume, pan, expression, sustain, reverb, chorus and bend. Bank select is ignored.
- Code: [input](https://github.com/Bat51/gm-1/blob/3826849ddd63dcac290d655b8ca6dc3f1ec915ca/app/gmctl.c#L152-L190). It has no filter CC in its documentation.

```js
// Untested. Send the program on its own line: on the note's event it would arrive after the note.
$: progNum(33).midichan(2).midi('GM-1 FM1')
$: note("c2 g2").midichan(2).midi('GM-1 FM1')
$: note("36 42 38 42").midichan(10).midi('GM-1 FM1')
```

## Usable, with something to know first

- **X0X 1.3.1**, port `X0X FM-1`. [Channels](https://github.com/charlesvestal/fm1-x0x/blob/ce13c53c5c6d0effcdc4b87c4f4c41eed73d713b/docs/MANUAL.md#L1034-L1052):
  909 on 10, 808 on 11, two 303s on 2 and 3, a break on 4. On the 303s CC 74 is cutoff, 71 resonance and 18 envelope;
  overlapping notes slide and velocity 100 or more is an accent. **Strudel's default velocity of 0.9 is 114, so every
  303 note is accented**: use `.velocity(.7)`. Start [runs its sequencer](https://github.com/charlesvestal/fm1-x0x/blob/ce13c53c5c6d0effcdc4b87c4f4c41eed73d713b/firmware/src/app/engine.c#L719-L729)
  whatever the settings, so use an empty pattern.
- **fm1-tonic 1.9.13.** Drums on GM notes, with the same [unconditional Start](https://github.com/luigirossi-music/fm1-tonic/blob/8e6b1f6639fc755f784086d4b91ee31940468081/firmware/src/app/engine.c#L591-L601).
- **DUELL 1.6.1**, port `FM-1 DUELL`. Two parts and a [77-CC map](https://github.com/oscillr/DUELL/blob/c46b0e8e507102f24b603c7912ddac089df863dd/README.md#L105-L190):
  74 and 71 filter, 44–51 the engine's eight values, 70 morph. The clock defaults to
  [AUTO](https://github.com/oscillr/DUELL/blob/c46b0e8e507102f24b603c7912ddac089df863dd/duell/firmware/src/params.c#L405), which
  [obeys Start](https://github.com/oscillr/DUELL/blob/c46b0e8e507102f24b603c7912ddac089df863dd/duell/firmware/src/midi_clock.c#L212-L216):
  set [MIDI START/STOP OFF](https://github.com/oscillr/DUELL/blob/c46b0e8e507102f24b603c7912ddac089df863dd/README.md#L91). In LAYER
  mode channel 1 plays both parts.
- **S1Vave 2.0.1**, port `Felucca`. An S-1-style synth with a [CC for nearly every knob](https://github.com/AndrewGG88/S1Vave/blob/e8370184f85b05f7c50f7e9f65cb3f6b69642d30/README.md#L126-L172).
  Start [runs its sequencer](https://github.com/AndrewGG88/S1Vave/blob/e8370184f85b05f7c50f7e9f65cb3f6b69642d30/firmware/src/s1vave.c#L1631-L1636).
- **M-VANCE 4.5.** Two JP-8080-style parts; [CC table](https://github.com/bk40-home/M-vance/blob/15f8788c36782a9072c73ea02310d707077ad3d7/firmware/gen/mv_params.h#L217-L275):
  74 cutoff, 71 resonance, 82/83/28/29 filter envelope, 73/75/31/72 amp envelope. Start
  [runs its sequencer](https://github.com/bk40-home/M-vance/blob/15f8788c36782a9072c73ea02310d707077ad3d7/firmware/src/mvance.c#L943-L950):
  set [CLK IN to OFF](https://github.com/bk40-home/M-vance/blob/15f8788c36782a9072c73ea02310d707077ad3d7/README.md#L57-L65).
- **JIANT V10.9.61**, port `FM-1`. [Channels 1–6](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/docs/MIDI.md)
  and a [CC map](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/firmware/src/midi_control.c#L201-L208)
  that includes 16–23 for the engine's eight values and 102/103 for the filter. Its [NRPN document](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/docs/NRPN.md)
  promises every automatable parameter, but the published `firmware/src` has **no NRPN handler that could be found**:
  [CC 98 and 99 only cancel the RPN](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/firmware/src/midi_control.c#L340-L342).
  The released package may differ from that source. Rely on the CCs until NRPN is tried.
- **Skiff 2.8**, port `Felucca`. [MIDI chapter](https://github.com/illuminus5/skiff/blob/8df2d05dd7ded400a22a272ad514db3619814a8b/README.md#L835-L870);
  [code](https://github.com/illuminus5/skiff/blob/8df2d05dd7ded400a22a272ad514db3619814a8b/firmware/src/midi_control.c#L464-L512).
  Six tracks and the same short CC map as Felucca. The clock is [internal by default](https://github.com/illuminus5/skiff/blob/8df2d05dd7ded400a22a272ad514db3619814a8b/firmware/src/params.c#L209).
- **Felucca 1.8.6**, port `Felucca`. [Channels 1–4 by default](https://github.com/hugelton/Felucca/wiki/Menu);
  [CC map](https://github.com/hugelton/Felucca/blob/b8e9fde1197b7491d96a0f1cd992a5b0729f3ff4/firmware/src/midi_control.c#L216) and
  [events](https://github.com/hugelton/Felucca/blob/b8e9fde1197b7491d96a0f1cd992a5b0729f3ff4/firmware/src/midi_control.c#L398-L414).
- **ANTHEM 0.1**, port `ANTHEM FM-1`. One supersaw voice with a [long CC list](https://github.com/alextrzyna/fm1-anthem/blob/db349fd3259151bbe497352abf43c0845beec486/app/docs/MANUAL.md#L113-L170).
  Good for a lead, not for chords. [Code](https://github.com/alextrzyna/fm1-anthem/blob/db349fd3259151bbe497352abf43c0845beec486/app/app.c#L59-L100).
- **DX747 0.1.** [Eight DX7 parts on channels 1–8](https://github.com/esbenvb/fm1-dx747/blob/68e6808826a35bfe25bdba174334c560f2d641c1/DX747.md#L48).
  The [router](https://github.com/esbenvb/fm1-dx747/blob/68e6808826a35bfe25bdba174334c560f2d641c1/app/midi_router.c#L88-L98)
  drops clock and Start. CC 74 or 71 sets a part's brightness, with 64 as the centre. The
  [MIDI reference](https://github.com/esbenvb/fm1-dx747/blob/68e6808826a35bfe25bdba174334c560f2d641c1/docs/MIDI.md) warns that some
  voices stay silent until a controller arrives.
- **FM1 Open V14.** M-VAVE's open firmware. [Channels 1–7 and 10](https://github.com/m-vave/fm1_open/blob/b108106635303cba1303393f4bb7e387c41e5ded/README.md#L18-L26).
  Its app [accepts transport even on internal clock](https://github.com/m-vave/fm1_open/blob/b108106635303cba1303393f4bb7e387c41e5ded/app/midi_router.c#L306-L309)
  unless CLK OUT is on, and the simulator's engine [passes Start to the sequencer](https://github.com/m-vave/fm1_open/blob/b108106635303cba1303393f4bb7e387c41e5ded/web/engine/sound.c#L863-L871).
  The FM-1 uses a closed library instead, so on hardware this is inferred. CCs are in the manual inside the
  [Workbench](https://open.m-vave.com/fm1-workbench).
- **fm1-sf2 1.2.0.** [16 channels, 40 voices](https://github.com/mwedmark/fm1-sf2/blob/3bf0074fd03bd8f889e54609657a70af3f0c3a15/README.md#L407-L426),
  and needs a sound bank loaded.
- **Polly 0.6.5**, port `Polly FM-1`. [All 16 channels](https://github.com/charlesvestal/fm1-polly/blob/ba2a8dd3a2b0eb423b883c6b1487fbc59e1e6ec2/app/ui.c#L4316-L4346).
  It ignores Start only on internal clock, which is [not the default](https://github.com/charlesvestal/fm1-polly/blob/ba2a8dd3a2b0eb423b883c6b1487fbc59e1e6ec2/app/project.c#L46).
- **FM1-GM 1.2.0.** By default every channel plays the selected track, without velocity: set **MULTI** for 16 channels.
  Start [plays its song](https://github.com/jartificer/fm1-gm/blob/7a40a75adcae898e345c5bb6072fa0f69902e3a2/firmware/src/app/ui.c#L579-L617).
  Its README has a [safety notice](https://github.com/jartificer/fm1-gm/blob/7a40a75adcae898e345c5bb6072fa0f69902e3a2/README.md#L4): versions up to 0.9.8 can make a sudden, very loud noise.

Seen in code to receive notes, without a full reading of channels and CCs:
[CS-1](https://github.com/twochannels/CS-1/blob/5dce8fadd3aa86cf47a3290289ee1c10b7c102e4/firmware/src/cs1.c#L1222-L1240),
[Dinghy](https://github.com/zvenson/dinghy/blob/14cda7a85d867d9fce7fdc1359b811866cad360e/firmware/src/kit_midi.h#L77-L110) and
[Fune](https://github.com/hugelton/Fune/blob/7f9386df2dd4f05f29d579cffad910728881e714/src/kreisel_io.c#L107-L132).

## Gaps and uncertainties

- **No hardware test.** Timing, CC density, stuck notes and port names in Chrome are all unverified.
- **USB port names not found** for the official firmware, Adrift, FM1 Open, DX747, M-VANCE, fm1-sf2, fm1-tonic and
  FM1-GM. Several forks call themselves `Felucca`, so the name does not say which firmware is running.
- **Official V16:** current defaults for the note channel and Effect Ch, the exact meaning and range of each CC in
  70–93, and what Start does on internal clock.
- **JIANT:** whether the released package handles NRPN.
- **GM-1 and fm1-sf2:** no Start handling was found in GM-1, and it was not settled for fm1-sf2.
- **Source and release may differ.** The code read is each repository's latest commit, not always the release.
- **Unread firmwares.** The text search also found long CC lists in Electro-SIx, Stallion, Clipper, Sidou, CS_FM1 and
  others. They may be as good as the ones recommended here.

Firmware list, versions and dates: The Firmware Hub, <https://thefirmwarehub.com>, CC BY 4.0.
