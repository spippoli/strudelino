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

`.lino()` goes last, after every function that changes the notes. Each note goes to the Device ahead of time, stamped
with the moment at which Strudel means it to play, and the Device plays it at that moment.

The Device has Strudel's basic synth sounds, supersaws and drums. A note with another one is silent, and the log names the
missing sound once per evaluation.

```js
note("c3 eb3 g3").s("saw").lino()            // plays
note("c3 eb3 g3").lino()                     // plays a triangle, Strudel's default sound
note("c3 eb3 g3").s("gm_piano").lino()       // silent: the log says the Device has no sound "gm_piano"
```

Which sounds exist: [sounds](#5-sounds). A dense song keeps playing: see [how many notes at once](#how-many-notes-at-once).

## 5. Sounds

To start from a finished sound, copy one from [section 17](#17-sounds-to-start-from). These play today, under Strudel's names:

| Sound | Name in `s` | Notes |
|---|---|---|
| Sawtooth | `sawtooth`, or `saw` | |
| Supersaw | `supersaw` | several sawtooths a little out of tune: see [below](#supersaw) |
| Triangle | `triangle`, or `tri` | also the sound of a note without `s` |
| Square | `square`, or `sqr` | |
| Pulse | `pulse` | its width is `pw` |
| Sine | `sine`, or `sin` | |
| White noise | `white` | the same at every frequency |
| Pink noise | `pink` | 3 dB less for each octave up |
| Brown noise | `brown` | 6 dB less for each octave up, above about 140 Hz |

```js
bass: note("a1 c2 e2 g2").s("<sawtooth triangle square pulse sine>").lino()
hats: s("white*8").decay(.05).gain(.4).lino()      // a noise needs no note, and note does not change it
```

The label `bass:` matters there: without one, a Block that plays several sounds takes a [Part](#8-parts-a-place-for-each-block)
for each of them. Once one Block has a label, Strudel plays only those that have one, so `hats:` needs its own.

Each one is as loud against the others as in Strudel: the square is the loudest, brown noise by far the quietest.

A sound the Device lacks, such as `gm_piano`, is silent, and the log names it once per evaluation.

### Supersaw

A supersaw is several sawtooths at once, a little apart in pitch. Three controls shape it, as in Strudel, with Strudel's
defaults:

| Control | What it sets | Without it |
|---|---|--:|
| `unison` | how many sawtooths, from 1 to 7 | 5 |
| `detune`, or `det` | the semitones from the lowest one to the highest | 0.18 |
| `spread` | how far apart they are between left and right, from 0 to 1 | 0.6 |

```js
chords: note("<[a3,c4,e4] [f3,a3,c4]>").s("supersaw").attack(.05).release(.3).gain(.4).lino()
lead: note("a4 c5 e5 g4").s("supersaw").unison(7).detune("<.1 .3 .6>").gain(.4).lino()
```

- **More than 7** play as 7, and the log says so. The level does not depend on how many there are.
- **It sounds in stereo**, except on an FM-1 with [one working core](#one-core): there it is in mono, the two sides added
  together at the same level, and `spread` changes almost nothing.
- **`spread(0)` is in mono** everywhere, and costs half: in a wide chord give it to the low notes, and more of them
  [play at once](#how-many-notes-at-once).
- `detune` is the only way to set it: Strudel also takes `n` for that, and the Device does not.
- `drift` moves the whole supersaw, and leaves the distance between its sawtooths as it is.

On any other sound these three do nothing, as in Strudel. The notes play, and the log says so.

### Pulse width

`pw` goes from 0 to 1, as in Strudel: **0 is a square**, 0.5, the default, is high for a quarter of the time, and towards
1 the pulse gets thinner and quieter, without going silent. `pwrate` and `pwsweep` are not played.

```js
note("a1*8").s("pulse").pw("<0 .25 .5 .75 .9>").lino()
```

### FM

A note with `fm` plays on the FM Engine: a sine whose frequency is moved by another sine. It makes bells, organs, growls and
metal, from few controls:

```js
note("a3 e4 a4 ~").s("sine").fm(3).fmh(2).fmdecay(.2).fmsustain(.1).decay(.5).sustain(0).lino()         // a plucked bell
note("<[f3,ab3,c4,eb4] [eb3,g3,bb3,d4]>*4").s("sine").fm("2.9:2").fmdecay(.17).fmsustain(.3).lpf(2600).decay(.35).sustain(.1).gain(.3).lino()
note("a2 ~ a2 c3 ~ a2 g2 ~").s("sine").fm(4.8).fmh(.5).fmdecay(.15).fmsustain(.45).lpf(3800).distort(1).lino()  // a growl
```

| Control | What it sets | Without it |
|---|---|--:|
| `fm` or `fmi` | how strong it is: 0 is a sine, 1 warm, 5 and more harsh | no FM |
| `fmh` | the second sine's frequency, as a multiple of the note's. Whole numbers are in tune, others are like metal | 1 |
| `fmattack`, `fmdecay`, `fmsustain` | an envelope for `fm`, in seconds and from 0 to 1 | `fm` stays still |
| `fmenv` | the envelope's kind, `exp` or `lin` | `exp` |

- `fm("3:2")` is `fm(3).fmh(2)`. The numbers and the envelope are Strudel's.
- All the other controls of a note work on it: envelope, filters, slides, `distort`, `fuzz`, `drift` and the effects.
- Only sines: a note with `fm` and another sound plays with a sine, also without `s()`, and the log says so. On a noise `fm` does
  nothing.
- A strong `fm` on notes above a4 gets rougher, as its highest tones do not fit any more.
- `fmwave` and more than one moving sine, as `fm2` or `fmh2`, are not played.

### Drift

The Device's oscillators are never quite still: each note starts a little out of tune and at another point of its cycle,
and its pitch wanders slowly while it sounds. `drift` sets by how many cents. It is Strudelino's own control: Strudel does
not have it, and Blocks in the browser ignore it.

```js
note("<[a2,c3,e3] [g2,b2,d3]>").s("sawtooth").gain(.4).lino()             // 5 cents, without the control
note("<[a2,c3,e3] [g2,b2,d3]>").s("sawtooth").gain(.4).drift(20).lino()   // an old, tired synth
note("<[a2,c3,e3] [g2,b2,d3]>").s("sawtooth").gain(.4).drift(0).lino()    // still: every note the same
```

The noises have no pitch, so `drift` does nothing there.

### Drums

```js
$: s("bd*4, ~ cp, [~ oh]*4, hh*16").lino()
$: s("bd sd [bd bd] sd, hh*8").gain("1 .7 .9 .7").lino()                       // gain, velocity, postgain and pan, as on notes
$: s("[~ oh]*4, cr").decay("<.05 .3>").lino()                                  // shorter hits
$: s("lt mt ht rim, rd*8").clip(.5).pan("0 .3 .7 1").lino()
$: s("bd*4, [~ sd]*2, hh*8").bank("<trance garage punk>").lino()               // another Kit in each cycle
```

| Sound | | Sound | |
|---|---|---|---|
| `bd` | bass drum | `lt`, `mt`, `ht` | low, mid and high tom |
| `sd` | snare drum | `rim` | rimshot |
| `cp` | clap | `cr` | crash cymbal |
| `hh`, `oh` | closed and open hi-hat | `rd` | ride cymbal |

- **They have a Part of their own**, whatever Block they are in. So they take none of the four [Parts](#8-parts-a-place-for-each-block) of
  the synths, and `.lino(2)` does not move them.
- **Each sound plays one hit at a time**: a new hit ends the one before, and `hh` always ends `oh`, as on a drum machine. Neither
  clicks.
- **A hit plays to its end.** `decay` is how many seconds it lasts, fading in a straight line. With `clip` it also ends with its
  event, at the shorter of the two.
- They are synthesized, not samples. `bank` chooses one of four **Kits**, for each hit. Another name plays `techno`, and the log says so.

| Kit | |
|---|---|
| `techno`, without `bank` | a long, low bass drum, a dry snare, bright hats |
| `trance` | a higher, tighter bass drum with a sharp front, a big snare, open hats |
| `garage` | a short, round bass drum, a thin snare with a ring, ticking hats. The quietest |
| `punk` | hard, dirty and close |

**Each hit takes `hpf`, `distort`, `shape`, `delay` and `room`**, with its own values:

```js
$: s("bd*4").distort("<1 2 3>").lino()                                         // about as loud at each one
$: s("bd*4, hh*16").hpf("0 3000").lino()                                       // without the lows in the second half
$: s("~ cp ~ cp").bank("trance").delay(.3).room(.4).lino()
```

- They are those of [`hpf`](#high-pass-and-band-pass-filters), [distortion](#distortion), [delay](#delay) and [reverb](#reverb), without
  `hpq`. A distorted kick leaves the hats alone.
- `fuzz` would grind all the drums together, so they have none: use `distort`.
- `note`, `n`, `speed`, `lpf`, `bpf` and the other controls of the synths do nothing on them, and the log names them.

## 6. Pitch, length, level, envelope, pan and filter

What the Library sends of each note, read as Strudel reads it.

### Pitch

`note` takes note names or numbers, and `freq` a frequency in Hz. `octave` adds octaves: `octave(1)` plays each note
one octave up, `octave(-1)` one down.

```js
note("c2 eb2 g2 bb2").s("sawtooth").lino()        // note names: c4 is middle C, the octave is 3 when not given
note("36 39 43 46").s("sawtooth").lino()          // MIDI numbers: the same notes
note("48 48.5 49").s("sawtooth").lino()           // fractions of a semitone, to 1/128
freq("110 220 330").s("sawtooth").lino()          // Hz, when there is no note
note("c2 e2 g2").octave("<0 1>").s("sawtooth").lino()  // C2, then an octave up
n("0 2 4 7").scale("A1:minor").s("sawtooth").lino()  // scale() turns n into notes
```

To transpose, add to the numbers, not to the notes they became. Strudel leaves a note as it is when a plain number is
added to it, so `.add()` with a plain number after `note()` or `n()` has no effect, in the browser as on the Device:

```js
n("<0 4 0 9 7>*16".add("<7 _ _ 6 5 _ _ 6>*2")).scale("g:minor").s("sawtooth").lino()     // adds to the numbers
n("<0 4 0 9 7>*16").add(n("<7 _ _ 6 5 _ _ 6>*2")).scale("g:minor").s("sawtooth").lino()  // adds n to n
n("<0 4 0 9 7>*16").add("<7 _ _ 6 5 _ _ 6>*2").scale("g:minor").s("sawtooth").lino()     // no effect
```

Names follow Strudel: `#` or `s` for sharp, `b` or `f` for flat, as in `c#3`, `cs3`, `eb3`, `ef3`. A note with neither
`note` nor `freq` plays C2, as in Strudel's own synths. The Device plays MIDI notes 0 to 127.99: higher or lower ones
are held at the edge. A value that is not a note, such as `note("x")`, is left out, and the log says so.

### Slides and vibrato

`penv` slides into each note, over that many semitones. Alone, it starts below the note and rises to it in 0.2 seconds. With
a negative number it starts above and falls. `pattack` sets the time in seconds.

With `pdecay` the slide is on the other side: the pitch jumps to `penv` semitones above the note, and falls back to it in
`pdecay` seconds. With a negative `penv` it jumps below and rises. If `pattack` is there too, the jump becomes a slide.

```js
note("<a2 c3 e3 g3>*2").s("sawtooth").penv("<12 -12>").lino()                // from an octave below, then from above
note("<a2 c3 e3 g3>*2").s("sawtooth").penv(5).pattack(.05).lino()            // short and quick
note("a1*4").s("sine").penv(24).pdecay(.08).lino()                           // a drop, like a drum
note("[a2,a3,e4]*2").s("supersaw").lpf(2200).lpenv(1).penv(-7).pdecay(.1).gain(.4).lino()   // a hoover stab
```

As in Strudel, `pattack` or `pdecay` without `penv` slide by 1 semitone, and once the note ends the pitch goes back to where
its slide started: you hear it with `penv` and a long `release`. `penv` goes from -64 to 64. `patt` and `pdec` are the short
names. `pcurve`, `panchor`, `psustain` and `prelease` are not played: the log says so, and the slide goes on without them.

`vib` makes the pitch waver, that many times a second. `vibmod` says by how many semitones each way, 0.5 when not given.
`vib` can carry both, with a colon:

```js
note("<a3 c4 e4 g4>").s("triangle").vib(5).lino()
note("<a3 c4 e4 g4>").s("sawtooth").vib("6:.2").lino()                       // the same as vib(6).vibmod(.2)
note("<a3 c4 e4 g4>").s("sawtooth").vib("<4:.25 8:12>").lino()               // gentle, then a siren
```

The noises have no pitch, so none of these does anything there.

### Length

A note lasts as long as Strudel says, `clip` included, and is released then.

```js
note("a1*4").s("sawtooth").clip(.25).lino()       // short notes: a quarter of their step
note("a1 ~ a1 ~").s("sawtooth").clip(2).lino()    // each note lasts two steps
```

The release comes after that length.

### Level

The level is `gain` times `velocity` times `postgain`, as in Strudel: `gain` is 0.8 when not given, the others 1.
Many loud notes at once do not distort: a limiter turns all the sound down as long as it would be too loud, and up again. It is
always on, and changes nothing below that.

```js
note("a1*8").s("sawtooth").velocity("1 .5 .7 .5").lino()
note("a1*8").s("sawtooth").gain(.5).lino()
note("a1*8").s("sawtooth").gain(.5).postgain("<1 .5>").lino()
```

`setGainCurve()` works as in the browser: Strudel applies the curve to `gain`, `velocity` and `postgain` one by one, their
defaults included, and so does the Library. The curve stays until the page is reloaded or sets another.

```js
setGainCurve(x => x * x)
note("a1*8").s("sawtooth").gain(.5).lino()        // as loud as .25 without the curve
```

### Envelope

`attack`, `decay` and `release` are in seconds, `sustain` is a level from 0 to 1. The short names `att`, `dec`, `sus` and
`rel` work too, and so do `adsr`, `ad`, `ds` and `ar`, which set several at once.

```js
note("a1 a2").s("sawtooth").attack(.1).release(.3).pan(.2).lino()
note("<[a3,c4,e4] [g3,b3,d4]>").s("sawtooth").adsr(".2:.3:.5:.6").gain(.4).lino()  // attack, decay, sustain, release
note("a1*8").s("sawtooth").ds(".1:0").lino()      // decay and sustain: a pluck
```

Without any of them a note has Strudel's default envelope: 0.001, 0.05, 0.6, 0.01. As in Strudel, **setting one drops the
defaults of the others**: attack and decay become 0.001 s, release 0.01 s, and sustain 1, or almost 0 if `decay` is set.

```js
note("a1 a2").s("sawtooth").release(.2).lino()    // sustain is 1, not 0.6: also louder
note("a1 a2").s("sawtooth").decay(.2).lino()      // falls to near silence
```

### Pan

`pan` goes from 0, left, to 1, right.

```js
note("a1*8").s("sawtooth").pan("0 .25 .5 .75 1 .75 .5 .25").lino()
note("a1 c2 e2 g2").s("sawtooth").jux(rev).lino() // jux() uses pan: one copy on each side
```

As in Strudel, `pan(.5)` is a little quieter than no `pan` at all, by 3 dB on each side.

### Low-pass filter

`lpf` sets the cutoff in Hz, up to 20000: what is above it gets quieter, by 12 dB for each octave. `cutoff`, `ctf` and `lp`
are the same control. Without `lpf`, a note does not go through the filter at all.

```js
note("a1*8").s("sawtooth").lpf("<300 800 2000 6000>").lino()
note("a1*8").s("sawtooth").lpf(800).lpq("<0 4 8 14 20>").lino()  // lpq is the resonance, 1 when not given
note("a1*8").s("sawtooth").lpf("800:8:3").lino()                 // lpf, lpq and lpenv in one
```

`lpq` is in dB, as in Strudel, from 0. The filter is Strudelino's own, not a copy of the browser's: it clips softly inside
its resonance. So a low `lpq` sounds warm and full, a higher one gets cleaner and rings more, and a very high one stops
growing instead of becoming deafening. It can still be much louder than the note alone when the cutoff is on the note's own
pitch, and then the limiter turns everything down with it: lower the `gain`.

**Its envelope** opens the filter at each note. `lpenv` says by how many octaves, up to 8, and never past 20000 Hz. A
negative one runs it backwards: the note starts open and closes. `lpattack`, `lpdecay` and `lprelease` are in seconds and
`lpsustain` is a level from 0 to 1. Their short names are `lpe`, `lpa`, `lpd`, `lpr` and `lps`.

```js
note("a1*8").s("sawtooth").lpf(800).lpq(8).lpenv(3).lino()
note("a1*4").s("sawtooth").lpf(300).lpenv(-3).lpattack(.2).lino()  // starts 3 octaves up, and closes
note("a1*8").s("sawtooth").lpf(200).lpenv(4).lpd(.1).lps(.2).lino()
```

With `lpenv` alone they are 0.005, 0.14, 0 and 0.1. As in Strudel, setting one of the four drops the
defaults of the others, by the same rule as the [envelope](#envelope) of the level. `lpenv` is then 1 if you do not set
it.

**The ladder** is a second filter: 24 dB for each octave, so darker, and it saturates where the resonance meets the note.
Choose it with `ftype`, either `ladder` or `24db`. `12db` is the filter above, which you also get without `ftype`. The
resonance, the envelope and their short names work on both.

```js
note("a1*8").s("sawtooth").lpf(700).lpq(20).lpenv(2).ftype("<12db ladder>").lino()
note("a1*8").s("sawtooth").lpf(600).lpq(16).ftype("ladder").drive("<0 .7 2 4>").lino()
note("a3 a3 a4 a3 c4 a3 a3 g4").fast(2).s("sawtooth").ftype("ladder").lpf(900).lpq(28).lpenv(2.6).lpd(.29).drive(.7).lino()
```

- `drive` is how hard the note goes into it, from 0, and 0.69 when not given, as in Strudel. More of it is rougher, not much
  louder, and leaves less of the resonance. It does nothing on the default filter.
- `lpq` is the strength of the feedback here, not dB, as in Strudel's ladder. It takes higher numbers: 20 is a clear
  resonance, 28 screams, and from 30 up it changes no more. It never sings without a note.
- In Strudel `24db` is two plain filters in a row. Here it is the same ladder.

Any other `ftype` plays the default filter, and the log says so:

```text
[lino] ftype takes 12db, ladder or 24db, not "moog": the notes play without it.
```

**An acid line** with `acidenv`, one control that opens the filter from 0 to 1. It is not part of Strudel: it
comes from [Switch Angel's prebake](https://github.com/switchangel/strudel-scripts), to load as that page says. Then:

```js
n("<0 0 7 0 3 0 0 10>*16").scale("a1:minor").s("sawtooth").acidenv(sine.range(.2, .8).slow(8)).lino()
```

Without the prebake, the same controls by hand:

```js
note("a1 a1 a2 a1 c2 a1 a1 g2").fast(2).s("sawtooth").lpf(100).lpenv("<3 5 7 9>").lps(.2).lpd(.12).lpq(2).lino()
```

### High-pass and band-pass filters

`hpf` takes away what is below a frequency in Hz, by 12 dB for each octave, and leaves room for the bass and the kick.
`bpf` keeps a band around a frequency, and takes away what is on both sides by 6 dB for each octave. Both go up to 20000.

```js
note("<[a2,c3,e3] [g2,b2,d3]>*4").s("supersaw").gain(.4).hpf("<100 400 1600>").lino()
note("a1*8").s("sawtooth").hpf(800).hpq("<0 6 12 18>").gain(.4).lino()     // hpq is the resonance, 1 when not given
note("a1*8").s("sawtooth").bpf("<300 800 2000>").bpq(4).lino()            // bpq is how narrow the band is, 1 when not given
note("a1*8").s("sawtooth").hpf("400:6").bpf("1200:2").lino()              // hpf and hpq, bpf and bpq in one
note("a2*8").s("supersaw").lpf(2600).lpenv(1.5).hpf(160).gain(.5).lino()  // after the low-pass
```

The other names are `hp`, `hcutoff` and `hresonance`, `bp`, `bandf` and `bandq`. A note goes through the low-pass first, then
the high-pass, then the band-pass, whatever the order in the code, and only through those that it has.

- **They sound as in Strudel.** Unlike the Device's low-pass they do not clip, so nothing holds back a strong resonance.
  `hpq` is in dB, from 0: at 20 what is at the cutoff becomes ten times as loud, so lower the `gain`.
- `bpq` is not in dB. A higher one gives a narrower band, never a louder one, and at 0 everything comes through.
- **Their envelopes are not played**: `hpenv`, `bpenv` and the others of the same families. The filter stays still, and the
  log says so once for each name.
- With `ftype("24db")` Strudel doubles these two filters too. The Device does not: `ftype` changes only the low-pass.

### Distortion

`distort` saturates each note, from 0 up: 1 is warm, 3 is almost square. `dist` is the same control. Each note of a chord is
distorted by itself, so the chord stays clear.

```js
note("a1*8").s("sawtooth").distort("<0 1 2 3>").lino()
note("<[a2,c3,e3] [g2,b2,d3]>").s("square").lpf(1500).gain(.4).distort(2).lino()
note("a1*8").s("sawtooth").distort("3:.5").lino()                 // the second number is distortvol: half the level
note("a1*8").s("sawtooth").shape("<.3 .6 .9>").lino()             // the older control, from 0 to 1
note("a3 a3 a4 a3 c4 a3 a3 g4").fast(2).s("sawtooth").ftype("ladder").lpf(900).lpq(28).lpenv(2.6).lpd(.29).drive(.7).distort(1.6).lino()
```

- **The volume stays about the same**, within about 1 dB for a held note from `distort(0)` to `distort(3)`. In Strudel it gets
  louder. A note that fades, such as a pluck, does sound longer and fuller, as its quiet part is brought up.
- As in Strudel, it comes after the filters, and `gain` and the envelope come before it: a louder note is distorted more.
  `postgain` and `pan` come after.
- `distortvol`, or `distvol`, is the level after it, from 0 to 1. The curve of `setGainCurve()` applies to it.
- `shape` is the same distortion with Strudel's older scale. A note can have both, and they add up.
- A thin `pulse`, with `pw` above 0.5, loses some of its level, up to 7 dB.

The Device has one kind of distortion, its own. Strudel's others, such as `distort("2:.5:diode")`, `soft(2)` or `fold(2)`,
play with that one, and the log says so:

```text
[lino] The Device has one distort shape, its own: notes with the shape "diode" play with that one.
```

### Fuzz

`fuzz` grinds all the notes of a Block together, from just above 0, light, to 1, heavy, while part of the lows goes around
it. It is Strudelino's own control: Strudel does not have it, and Blocks in the browser ignore it.

```js
note("e1 e1 e1 e2 g1 g1 a1 a2").s("pulse").pw(.24).lpf(650).lpenv(1.6).lpd(.15).fuzz(1).lino()       // a punk bass
note("e3 ~ e3 g3 ~ e3 d3 ~").s("sawtooth").lpf(3200).lpenv(1).lpd(.44).fuzz(.8).lino()               // a lead
note("[a2,a3,e4,g4]*4").s("supersaw").unison(3).lpf(1700).lpenv(1.8).lpd(.2).decay(.4).sustain(.2).fuzz(.35).lino()  // a stab
note("[e2,b2,e3]*4").s("supersaw").unison(3).lpf(2400).lpenv(1.2).lpd(.26).sustain(.6).fuzz(.85).lino()
note("a1*8").s("sawtooth").lpf(900).fuzz("<0 .3 .6 1>").postgain(.5).lino()                          // half the volume
```

- **It belongs to the [Part](#8-parts-a-place-for-each-block), not to the note.** With `distort` each note of a chord is
  distorted by itself; with `fuzz` they make new, rough tones together. Octaves and fifths stay solid, closer notes get dirty.
- **The latest note decides** how much, and one with `fuzz(0)` or without `fuzz` turns it off, also for the notes that still
  sound. Give a Block with `fuzz` a label or a number of its own, as Blocks that share a Part share its fuzz too.
- `pan` and `postgain` are those of the latest note too, for the whole Part. So `jux()` does not spread a Block with
  `fuzz`: both copies end up on one side. A supersaw in it is in mono.
- **`postgain` is its volume.** `gain` and the envelope come before it, and mostly change how rough it is: a held note at the
  default `gain` is about as loud at every `fuzz` above 0, within 3 dB, and a quieter one gets louder with more of it.
- It comes after the filters and `distort`, whatever the order in the code. The default low-pass clips a little harder
  before it.

### Delay

`delay` sends a note into an echo. Its value is how loud the first repeat is, against the note.

```js
note("a3 ~ ~ e4 ~ ~ c4 ~").s("sawtooth").lpf(2000).decay(.1).sustain(0).delay(.5).lino()       // 3/16 of a cycle
note("a3 ~ ~ e4 ~ ~ c4 ~").s("sawtooth").lpf(2000).decay(.1).sustain(0).delay(.5).delaysync(1/8).lino()
note("[a3,c4,e4] ~ ~ ~").s("supersaw").decay(.1).sustain(0).delay(".6:.25:.7").lino()          // level : seconds : feedback
note("a3 a3 c4 a3").s("square").fuzz(.4).decay(.1).sustain(0).delay(.3).lino()                 // the whole Block, after its fuzz
```

| Control | What it sets | Without it |
|---|---|--:|
| `delay` | how loud the first repeat is, from 0 to 1 | 0: none |
| `delaytime`, or `delayt` | the seconds between the repeats, at most 1 | from `delaysync` |
| `delaysync` | the same, as a part of a cycle: it follows the tempo | 3/16 |
| `delayfeedback`, or `delayfb` | how much of each repeat comes back again, up to 0.98 | 0.5 |

- **There is one delay for the whole Device.** Each note has its own `delay` level, but the time and the feedback are those of the latest
  note that uses it. When Blocks ask for different ones, the log says so.
- The repeats bounce: the first is on the left, the second on the right, and each is a little darker. `pan` moves only the
  note.
- A new time arrives in about 20 ms, without a click or a change of pitch.
- The repeats go on after stop, and die away by themselves.
- With `fuzz` the send belongs to the [Part](#8-parts-a-place-for-each-block), as `pan` and `postgain`.

### Reverb

`room` sends a note into a reverb. Its value is how much of it goes there.

```js
note("[a3,c4,e4] ~ ~ ~").s("supersaw").decay(.1).sustain(0).room(.5).lino()                    // falls in 2 seconds
note("[a3,c4,e4] ~ [g3,b3,d4] ~").s("supersaw").decay(.1).sustain(0).room(".6:5").lino()       // level : seconds
note("a3 ~ ~ e4 ~ ~ c4 ~").s("square").decay(.1).sustain(0).delay(.5).room(.4).roomsize(1).lino()
```

| Control | What it sets | Without it |
|---|---|--:|
| `room` | how much goes into the reverb, from 0 to 1 | 0: none |
| `roomsize`, or `size` | the seconds in which it falls by 60 dB, from 0.1 to 20. The highs fall sooner | 2 |

- **There is one reverb for the whole Device**, as with the [delay](#delay): the latest note with `room` decides its size, and the log
  says so when Blocks ask for different ones. A new size makes no click.
- The delay's repeats do not go into the reverb, only the note does.
- With `fuzz` the send belongs to the Part, and the reverb goes on after stop, as the delay.
- `roomlp`, `roomdim`, `roomfade` and `ir` have no effect.

### Ducking

At each hit of a kick the other Blocks can go down and come back, as with a sidechain compressor. Give those Blocks an
`orbit`, which is only a number, and name it in the kick's `duckorbit`:

```js
$: s("bd*4").duckorbit(2).duckattack(.3).lino()
$: note("[a2,c3,e3]").s("supersaw").lpf(1500).orbit(2).lino()
```

`"2:3"` names two orbits, and the other controls can then have a number for each. The kick can also play in the browser:

```js
$: s("bd*4").duckorbit("2:3").duckattack(".4:.2").duckdepth("1:.3")
$: note("a1*8").s("sawtooth").lpf(600).fuzz(.4).orbit(2).lino()
$: note("a4 c5 e5 g5").s("square").delay(.4).orbit(3).lino()
```

| Control | What it sets | Without it |
|---|---|--:|
| `orbit` | on the notes that go down: their number, from 0 to 127 | 1 |
| `duckorbit`, or `duck` | on the kick: the orbits that go down when it plays | none |
| `duckdepth` | how far down, from 0, not at all, to 1, almost to silence | 1 |
| `duckattack`, or `duckatt` | the seconds to come back | 0.1 |

- They go down as in Strudel: within the 10 ms before the hit, so that all of it is heard, and back in a straight line of dB.
  A hit that comes before they are back starts from where they are.
- **Every note of the orbit goes down**, on any Part, drums too. A note without `orbit` is of orbit 1: `duckorbit(1)` turns down
  every Block that does not say another one, the kick's own too.
- What those notes send to the [delay](#delay) and the [reverb](#reverb) goes down with them. Repeats and tails that already sound do
  not, while in Strudel they do: the Device has one delay and one reverb for all the orbits.
- With [`fuzz`](#fuzz) the whole Part goes down by the `orbit` of its latest note.
- **It works one way only**: a Block in the browser turns the Device's notes down, and one with `.lino()` never turns down what plays in the
  browser. To duck both, let the kick play in the browser.
- When the kick plays in the browser and only the Device's notes have the orbit that it names, Strudel's log says at each hit `duck target orbit 2
  does not exist`. It is right about the browser, and the Device's notes go down all the same.
- At most 8 orbits are down at once. `duckonset` is not played on the Device.

### Other controls

The Device plays no other control. The note plays without it, and the log says so once for each name at each evaluation:

```js
note("a1*8").s("sawtooth").vowel("a").lino()
```

```text
[lino] The Device does not play vowel: the notes play without it.
```

### How many notes at once

There is no fixed number. All Parts share the Device's processor, and a rich note uses more of it than a plain one:

| Notes of one Block | About how many at once | With `delay`, `room` and five drums at once | On [one core](#one-core) | On one core, with all that |
|---|--:|--:|--:|--:|
| `sawtooth` | 44, the most | 39 | 30 | 13 |
| FM | 36 | 24 | 18 | 8 |
| `supersaw` | 14 | 10 | 8, in mono | 3 |
| `sawtooth` with `lpf` | 14 | 9 | 7 | 3 |
| FM with `lpf` | 12 | 8 | 6 | 2 |
| `supersaw` with `lpf` | 5 | 4 | 4, in mono | 2 |

Each other filter, `distort`, `vib` and `penv` takes a little more, and `fuzz` as much as a few plain notes, once for its
whole Part: less on two cores, if that Part has no `delay` and no `room`. The numbers come from what each part of a note takes on an
FM-1, measured on 2026-12-26.

In our densest test songs, with drums, four Parts and several effects, a fifth to a third of the notes make way before their end on
two cores, and two to three fifths on one. With everything at once it is more: three fifths, and three quarters. The effects never do: an echo or a reverb always goes on to its end.

**When there is no room, a new note still plays**, and others make way for it: first those already released, the quietest
first, then the oldest of the Part that uses most. They fade in 3 ms, without a click. So in a dense
song the tails of a long `release` go first. The same happens, less often, when the notes that play take longer than planned: the
weakest one fades out, so that the sound is never late, and the log says so. If held notes disappear, use fewer notes, `unison` or filters, or a shorter `release` or `clip`.

#### One core

The FM-1 has two cores, and the firmware shares the notes out between them. On some units the second one is known to fail. Then
the Device goes on with one until it is switched off: a reduced mode, with fewer notes at once, as in the table, and supersaws in
mono. Everything else sounds the same, and there is nothing to set.

It can happen at the start or while you play. In the second case nothing stops: the notes that no longer fit fade out, and
supersaws move to mono without a click. If the Device was very busy at that moment, a short crackle is possible. The log then says so once:
`The Device renders sound on one core: ...`. Switch the FM-1 off and on to try both again.

**A trance gate** chops a held chord into sixteenths. `trancegate` is not part of Strudel: it comes from
[Switch Angel's prebake](https://github.com/switchangel/strudel-scripts), to load as that page says. Its three numbers are how
dense the gate is, which of its random rhythms it plays, and after how many cycles it repeats. Then:

```js
note("<[a2,c3,e3,g3] [f2,a2,c3,e3]>").s("supersaw").lpf(1800).release(.2).gain(.4).trancegate(1.5, 45, 1).lino()
```

Each step strikes the whole chord again, while the last one still fades: only those tails make way. Without the prebake, a
gate by hand:

```js
note("<[a2,c3,e3,g3] [f2,a2,c3,e3]>").struct("x ~ x x ~ x x ~ x x x ~ x x ~ x").clip(.7).s("supersaw").lpf(1800).release(.2).gain(.4).lino()
```

## 7. A whole song: `all(lino)`

`all(lino)` sends every Block to the Device, as if each one ended with `.lino()`. A Block that already ends with
`.lino()` is not sent twice.

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@VERSION')

$: note("<a1 c2 g1 e2>*2").s("sawtooth")
$: note("<[a3,c4,e4] [g3,b3,d4]>").s("sawtooth").clip(.5).gain(.4)
$: note("e4 ~ g4 a4").s("saw").velocity(.6).lino()
all(lino)
```

It needs labelled Blocks, such as `$:`: Strudel does not pass an unlabelled pattern to `all()`, and with `all()` in the
code such a pattern plays nowhere, neither in the browser nor on the Device.

## 8. Parts: a place for each Block

The Device has four synth **Parts**. Each one is an independent sound. The Library chooses the Part of each Block: a
Block with a label gets its own, and the Blocks without a label go by their sound, one Part for each sound they play.

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@VERSION')

bass: note("<a1 c2 g1 e2>*4").s("sawtooth").lino()              // Part 1
lead: note("e4 ~ g4 a4").s("sawtooth").gain(.5).lino()          // Part 2: the same sound, another label
$: note("a3 ~").s("sawtooth").gain(.4).lino()                   // Part 3
$: note("~ [c4,e4]").s("sawtooth").gain(.4).lino()              // Part 3 too: no label and the same sound
```

For now all Parts sound the same. The Part makes a difference with [`fuzz`](#fuzz), which belongs to it.

**Choose it by hand** with a number from 1 to 4. The other Blocks leave that Part free, as long as there are others:

```js
bass: note("a1*4").s("sawtooth").lino()                         // Part 1
lead: note("e4 g4").s("sawtooth").gain(.5).lino(2)              // Part 2
```

`.lino()` takes one plain number for the whole pattern. Anything else, such as `.lino(5)` or the pattern
`.lino("<1 2>")`, stops the evaluation with a message, and what was playing goes on.

**More than four:** a fifth Block shares a Part, and the log says which, once per evaluation:

```text
[lino] No Part is left for "pad": the Device has 4 synth Parts. It shares Part 1.
```

**While you edit**, a Block keeps its Part when you add, move, mute (`_bass:`) or solo (`Sbass:`) others. It changes
Part when you rename its label, when another Block takes its Part by hand and there is a free one, or when it shared a
Part and one becomes free. A muted Block finds its Part again, unless a new Block needed it.

**With `all(lino)`** the rules are the same, and a Part chosen by hand stays:

```js
bass: note("a1*4").s("sawtooth")                                // Part 1
lead: note("e4 g4").s("sawtooth").gain(.5).lino(4)              // Part 4
all(lino)
```

The Library looks at up to eight cycles of the song at each evaluation, fewer in a heavy one, and gives the Parts in
the order of the Blocks. A Block that starts later gets its Part at its first note.

## 9. The FM-1 and the browser together

Only the Blocks with `.lino()` go to the Device. The others play in the browser as usual, in time with the Device:

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@VERSION')

$: s("bd*4, [~ sd]*2, hh*8").bank("RolandTR909")       // a drum machine's samples, in the browser
$: note("<a1 c2 g1 e2>*4").s("sawtooth").lino()       // bass on the FM-1
```

## 10. Play, stop and evaluate again

- **Stop and pause** silence the Device at once: the notes waiting on it are dropped and the sounding ones released, each
  with its own `release`.
- **Evaluating again while playing** changes the pattern without repeating or losing the notes already sent.
- **Pressing Ctrl+Enter several times** while the Library downloads still plays each `$:` Block once.
- **Closing or reloading the page** says goodbye to the Device: the notes already sent play to their end.
- A stop longer than five seconds keeps the connection: play again and the Device plays.

## 11. Timing and `lino.latencyMs()`

The Library keeps a clock in step with the Device's, so that each note plays when Strudel means it, on the same beat as
the browser's sound. A correction of 3.5 ms is built in, measured on an FM-1 against Strudel's own sound.

If the Device sounds early or late against the browser, for example because the audio goes out through a device that
adds delay without Chrome knowing, move all of its notes:

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@VERSION')
lino.latencyMs(30) // the Device's notes 30 ms later; a negative number plays them earlier

$: s("bd*4").bank("RolandTR909")
$: note("a1*4").s("sawtooth").clip(.25).lino()
```

- It takes milliseconds from -100 to 1000, for the whole song, from that evaluation on.
- Remove the line and evaluate: it goes back to 0.
- Anything else, such as `lino.latencyMs("30")` or a pattern, stops the evaluation with a message.

The timing of notes and their release on stop were checked on an FM-1.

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

- **These move**: `gain` `velocity` `postgain` `pan`, `lpf` `lpq` `lpenv` `drive` `hpf` `hpq` `bpf` `bpq`, `penv` `vib` `vibmod` `detune` `spread` `pw`
  `drift` `fm` `fmh`, `distort` `distortvol` `shape` `shapevol` `fuzz`, `delay` `delaytime` `delayfeedback` `room` `roomsize`.
- **The rest waits for the next note**: the times and sustain levels of every envelope, `ftype`, `unison`, `orbit`, the sound and the
  pitch. So does a drum that has been struck: it plays to its end as it was.
- **A slider at 0 counts as turned on.** With `.fuzz(slider(0))`, `.room(slider(0))` or `.vib(slider(0, 0, 8))` the note
  [costs](#how-many-notes-at-once) as much as with the effect, so that turning it up takes no notes away.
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
- They share the [notes that fit at once](#how-many-notes-at-once) with your patterns.

**`.keys()` gives them a sound of their own**, that no pattern plays:

```js
bass: note("a1*4").s("sawtooth").lpf(600).lino()
lead: s("supersaw").lpf(slider(2000, 100, 8000)).room(.4).keys()
```

- A Block that ends with `.keys()` is silent, on the FM-1 and in the browser. Its notes and rhythm do not count: the keys take the sound of
  its first note, with all its controls.
- The keys play it as soon as you evaluate, and the screen shows its label, such as `lead`. A `$:` Block shows its sound.
- PRESETS has it after the Parts and the drums. If you choose something else, that stays when you evaluate again.
- Its `slider()`s have knobs too, and a key that you are holding follows them.
- Delete the Block, or mute it by hand with `_`, and the keys go back to what they played before.
- With a drum in it, as in `kit: s("bd").bank("trance").keys()`, the keys play the drums of that Kit, all with those controls.
- There can be up to four, on the Parts that your patterns leave free. When none is free, it shares one, and the log says so.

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
- It works next to `lino` as well. The notes of both share [what fits at once](#how-many-notes-at-once), up to 32 of these.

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
| `The Device renders sound on one core: a reduced mode, with fewer notes at once and supersaws in mono.` | The FM-1's second core did not start, or failed while playing: see [one core](#one-core). | Nothing: it plays. Switching the FM-1 off and on tries both cores again. |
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
| `The Device has no sound "gm_piano": its notes are silent.` | A Block with `.lino()` uses a sound that the Device does not have. | Choose one of [these](#5-sounds). |
| `The Device does not play vowel: the notes play without it.` | A control that the Device does not have. | Nothing: see [other controls](#other-controls). |
| `The Device does not play note on drums: the hits play without it.` | A control that other sounds have, on a [drum](#drums). | Nothing, or remove it. For `fuzz`, use `distort`. |
| `The Device has no Kit "RolandTR909": its drums play with techno.` | A `bank` that is not one of the Device's Kits. | Nothing, or remove it. |
| `The Device plays at most 7 oscillators: notes with a higher unison play with 7.` | A `unison` above 7. | Nothing, or lower it. |
| `The Device plays unison on supersaw only: the notes of other sounds play without it.` | `unison`, `detune` or `spread` on another sound. | Nothing, or use a [supersaw](#supersaw). |
| `The Device has one distort shape, its own: notes with the shape "fold" play with that one.` | A `distorttype`, or a control such as `fold()` or `soft()`. | Nothing: see [distortion](#distortion). |
| `pan takes a number, not "x": the notes play without it.` | `pan`, `postgain`, `pw`, `unison`, `detune`, `spread`, `drift`, `fuzz` or a part of the envelope, of a filter or of the distortion is not a number. | Fix the value. |
| `The Device has one delay for all: "bass" and "lead" ask for a different delaytime ...` | Two Blocks share the [delay](#delay), or the [reverb](#reverb), and want it different. | Give them the same value, or nothing. |
| `The Device's delay is at most 1 second long ...` | A `delaytime` above 1, or a slow tempo. | Give a shorter one, or a smaller `delaysync`. |
| `The function given to setGainCurve() does not give a number ...` | Your gain curve fails: the levels are played without it. | Fix the function. |
| `Strudel's gain curve cannot be read on this page ...` | strudel.cc changed, and `setGainCurve()` has no effect on the Device. The rest works. | Look for a newer version of Strudelino. |
| `"x" is not a note: it is left out.` | A pitch, octave, gain or velocity that is not a number or a note name. | Fix the value. |
| `The Device keeps 4 sounds of .keys(): "pad" is left out.` | More than four Blocks end with `.keys()`. | Remove or mute one. |
| `The Device has no sound "gm_piano": the keys do not get it.` | A Block with `.keys()` uses a sound that the Device does not have. | Choose one of [these](#5-sounds). |
| `No Part is left for "pad": the Device has 4 synth Parts. It shares Part 1.` | More than four lines play on the Device: see [Parts](#8-parts-a-place-for-each-block). | Nothing, or give two Blocks the same number, as in `.lino(2)`, to choose which ones share. |
| `.lino() takes a Part from 1 to 4 ...` | The value is not one. | Give a number from 1 to 4, or nothing. |
| `Too many notes at once for the Device: some are left out.` | More than 100 frames of notes in one second. | Play fewer notes at once. |
| `N notes reached the Device late, and played late.` / `... too late to play.` | Notes arrived after their time, usually from a busy computer. | Close heavy tabs, or try `lino.latencyMs()`. |
| `N notes were left out: too many were waiting on the Device.` | More than the Device can keep waiting. | Play fewer notes at once. |
| `N notes were cut short: the Device had too much to render to be on time.` | The notes took longer to render than planned, and the weakest faded out so that you hear no crackle. | Play fewer or [cheaper notes](#how-many-notes-at-once). |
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
  [ducking](#ducking) and the controls of [sounds](#5-sounds).
- From about 4 to 44 notes at once, by [what each one uses](#how-many-notes-at-once).
- ARP, SEQ and REC do nothing.
- No release: the firmware is built from this repository, and the only published Library is a trial.

What comes next, and in which order: the [spec of the first release](spec/first-release.md).

## 17. Sounds to start from

The sounds that Strudelino was tuned on, whole: copy one after the import line, then change it. Each one is a song of its own,
with its tempo, and the first six have their drums. On an FM-1 with [one working core](#one-core), Techno stab, Trance chords,
Rave stab, Dub chord, Organ stab and Hoover lose some of the notes of their chords.

### Techno line

```js
setcpm(134/4)
const hard = "1 0 1 0 0 0 1 0 0 1 0 0 1 0 0 1"
bass: note("a1 a1 a2 a1 c2 a1 a1 c3 a1 a2 a1 g1 a1 c2 g2 a2").s("sawtooth").clip(.6)
  .lpf(sine.rangex(190, 1520).slow(4).late(1)).lpq(14).lpenv(hard.range(1.2, 2.6)).lpd(.2)
  .decay(.3).sustain(.25).release(.03).gain(hard.range(.56, .8)).fuzz(1).lino()
drums: stack(
  s("bd*4").gain(1),
  s("[~ ~ oh ~]*4, ~ cp ~ cp").gain(.72),
  s("[hh ~ hh hh]*4, <[~!3 rim ~ ~ rim ~!4 rim ~ ~ rim ~] [~!3 rim ~ ~ rim ~!4 rim ~ rim rim ~]>").gain(.41)
).lino()
```

### Techno stab

```js
setcpm(134/4)
const hit = "<[1 ~ ~ .86 ~ ~ 1 ~ ~ ~ .86 ~!5] [1 ~ ~ .86 ~ ~ 1 ~!4 .86 ~!4]>"
stab: stack(
  note("[e4,a4]".add("<0 [0@6 3@10]>")).s("supersaw").spread(1).lpf(2350),
  note("[a2,a3,c4]".add("<0 [0@6 3@10]>")).s("supersaw").spread(0).lpf(2350),
  note("a1".add("<0 [0@6 3@10]>")).s("sine").postgain(.5)
).struct(hit).velocity(hit).clip(1.1).gain(.35).lpq(0).lpenv(hit.mul(1.3)).lpd(.2)
  .decay(.5).sustain(.5).release(.05).delay(.35).room(.22).lino()
drums: stack(
  s("bd*4").gain(1),
  s("[~ ~ oh ~]*4, ~ cp ~ cp").gain(.72),
  s("[hh ~ hh hh]*4, <[~!3 rim ~ ~ rim ~!4 rim ~ ~ rim ~] [~!3 rim ~ ~ rim ~!4 rim ~ rim rim ~]>").gain(.41)
).lino()
```

### Trance chords

```js
setcpm(138/4)
chords: note("<[a3,c4,e4,a4] [f3,c4,f4,a4] [g3,c4,e4,g4] [g3,b3,d4,g4]>").struct("x ~ x x ~ x x ~ x ~ x x ~ x x x")
  .s("supersaw").spread(.9).clip(.75).velocity("[1 .84!3]*4").gain(.4)
  .lpf(saw.rangex(700, 8500).slow(4)).lpq(0).lpenv(.8).lpd(.26).decay(.5).sustain(.6).release(.1).lino()
drums: stack(
  s("bd*4, [~ ~ oh ~]*4").gain(1),
  s("<[~ sd ~ sd]!3 [~ sd ~ [sd ~ sd sd]]>, <cr ~ ~ ~>").gain(.72),
  s("~ cp ~ cp").gain(.41),
  s("hh*16").gain("[.41 .41 .72 .41]*4")
).bank("trance").lino()
```

### Garage bass

```js
setcpm(132/4)
bass: note("<[f2@2 ~ f2 ~ ~ ab2@3 ~ ~ eb2@1.5 ~@1.5 f2@1.5 ~@0.5] [db2@2 ~ db2 ~ ~ f2@2 ~ ab2 ~ eb2@2 ~ c2@1.5 ~@0.5]>")
  .gain("<[.8@3 .62@8 .8@3 .62@2] [.62@3 .8@3 .62@5 .8@3 .62@2]>")
  .layer(x => x.s("supersaw").unison(2).detune(.22), x => x.s("sine").octave(-1))
  .lpf(260).lpq(1).lpenv(2).lpd(.26).decay(.6).sustain(.75).release(.05).fuzz(1).postgain(.7).swingBy(.3, 8).lino()
drums: stack(
  s("<[bd ~!9 bd ~!5] [bd ~!9 bd ~!5]>, ~ sd ~ sd").gain(1),
  s("[~ ~ hh ~ ~ hh ~ ~]*2").gain(.72),
  s("[hh ~!3 hh ~ ~ hh]*2, <[~!7 rim ~ rim ~!4 oh ~] [~!3 rim ~ ~ oh bd ~ rim ~!5 [rim,sd]]>").gain(.41)
).bank("garage").swingBy(.3, 8).lino()
```

### Punk bass

```js
setcpm(176/4)
bass: note("<[e1!7 e2] [e1!7 e2] [g1!7 g2] [a1!7 a2]>").s("pulse").pw(.24).clip(.75).gain("[.96 .75]*4").lpenv("[1.6 .96]*4")
  .superimpose(x => x.s("sawtooth").add(note(.07)).velocity(.42))
  .lpf(650).lpq(1.8).lpd(.15).decay(.25).sustain(.7).release(.02).fuzz(1).lino()
drums: stack(
  s("<[bd ~!5 bd ~ bd ~!7] [bd ~!5 bd ~ bd ~ bd ~!5] [bd ~!5 bd ~ bd ~!7] [bd ~!3 bd ~!11]>").gain(1),
  s("<[~ sd ~ sd]!3 [~ sd [ht ht mt mt] [lt ~ lt ~]]>").gain(1),
  s("<hh*8!3 [hh*4 ~]>, <cr ~ ~ ~>").gain(.72)
).bank("punk").lino()
```

### Punk lead

```js
setcpm(176/4)
lead: note("<[e3 ~ e3 g3 ~ e3 d3@2] [e3 ~ e3 bb3 ~ a3 g3@2] [e3 ~ e3 g3 ~ e3 d3@2] [b2 ~ d3 e3 ~ e4 d4 b3]>").clip(.95)
  .s("pulse").pw(.24).gain("[.72 .66!3]*2").superimpose(x => x.s("sawtooth").add(note(.07)).velocity(.42))
  .lpf(3200).lpq(0).lpenv(1).lpd(.44).decay(.6).sustain(.85).release(.05).fuzz(1).delay(".45:.115").room(.22).lino()
drums: stack(
  s("<[bd ~!5 bd ~ bd ~!7] [bd ~!5 bd ~ bd ~ bd ~!5] [bd ~!5 bd ~ bd ~!7] [bd ~!3 bd ~!11]>").gain(1),
  s("<[~ sd ~ sd]!3 [~ sd [ht ht mt mt] [lt ~ lt ~]]>").gain(1),
  s("<hh*8!3 [hh*4 ~]>, <cr ~ ~ ~>").gain(.72)
).bank("punk").lino()
```

### Rave stab

```js
setcpm(134/4)
const hit = "<[1 ~ ~ .86 ~ ~ 1 ~ ~ ~ .86 ~!5] [1 ~ ~ .86 ~ ~ 1 ~!4 .86 ~!4]>"
stab: stack(
  note("[e4,a4]".add("<0 [0@6 3@10]>")).spread(1),
  note("[a2,a3,c4]".add("<0 [0@6 3@10]>")).spread(0)
).struct(hit).velocity(hit).s("supersaw").clip(1.1).gain(.35).lpf(2600).lpq(0).lpenv(hit.mul(1.4)).lpd(.2).hpf(180)
  .decay(.5).sustain(.5).release(.05).delay(.25).delayfb(.4).room(.25).lino()
```

### Grinding stab

```js
setcpm(134/4)
const hit = "<[~ ~ 1 ~ ~ .86 ~ ~ 1 ~ ~ .86 ~ ~ 1 ~] [~ ~ .86 ~ ~ 1 ~ ~ .86 ~ ~ 1 ~ ~ .86 ~]>"
stab: note("<[a2,a3,e4,g4] [[a2,a3,e4,g4] [g2,g3,d4,f4]]>").struct(hit).velocity(hit).s("supersaw").unison(3).clip(1.1)
  .lpf(1700).lpq(0).lpenv(hit.mul(1.8)).lpd(.2).decay(.4).sustain(.2).release(.06).fuzz(.35).delay(.2).delayfb(.35).room(".2:1.8").lino()
```

### Wrecked stab

```js
setcpm(176/4)
const hit = "<[1 ~ ~ .86 ~ ~ 1 ~ .86 ~!3 1 ~!3] [.86 ~ ~ 1 ~ ~ .86 ~!3 1 ~ .86 ~!3]>"
stab: note("[e2,b2,e3]".add("<0 [3@8 5@4 -2@4]>")).struct(hit).velocity(hit).s("supersaw").unison(3).clip(1.8)
  .lpf(2400).lpq(.7).lpenv(hit.mul(1.2)).lpd(.26).decay(.5).sustain(.6).release(.05).fuzz(.85).room(".15:1.4").lino()
```

### Dub chord

```js
setcpm(134/4)
const hit = "<[~!3 1 ~!7 .86 ~ ~ 1 ~] [~!3 .86 ~!7 1 ~!4]>"
chord: note("a3,e4,g4,b4,c5").struct(hit).velocity(hit).s("supersaw").unison(3).spread(0).clip(1.6).gain(.4)
  .lpf(480).lpq(2.7).lpenv(hit.mul(2.1)).lpd(.29).hpf(180).decay(.5).sustain(0).release(.25)
  .delay(.75).delayfb(.62).room(".45:2.9").lino()
```

### Organ stab

```js
setcpm(132/4)
const hit = "~ ~ 1 ~ ~ .89 ~!4 1 ~ ~ .89 ~ ~"
stab: note("<[[f3,ab3,c4,eb4]@13 [eb3,g3,bb3,d4]@3] [[db3,f3,ab3,c4]@8 [eb3,g3,bb3,d4]@8]>").struct(hit).velocity(hit)
  .s("sine").fm("2.9:2").fmdecay(.22).fmsustain(.31).clip(1.2).gain(.3).lpf(3000).lpq(0).hpf(150)
  .attack(.003).decay(.35).sustain(.12).release(.08).distort(.6).delay(.3).delayfb(.45).room(.35).swingBy(.3, 8).lino()
```

### Hoover

```js
setcpm(134/4)
const hit = "<[1 ~!5 .86 ~!3 1 ~!5] [.86 ~!5 1 ~!4 .86 ~!4]>"
stab: stack(
  note("e4".add("<0 [0@6 -2@10]>")).spread(1),
  note("[a2,a3]".add("<0 [0@6 -2@10]>")).spread(0)
).struct(hit).velocity(hit).s("supersaw").clip(2.6).gain(.4).penv(-7).pdecay(.1).lpf(2200).lpq(1).lpenv(1).lpd(.66)
  .decay(.6).sustain(.8).release(.12).distort(1).delay(.2).delayfb(.4).room(".3:2.4").lino()
```

### Fuzz saw

```js
setcpm(176/4)
lead: note("<[e3 ~ e3 g3 ~ e3 d3@2] [e3 ~ e3 bb3 ~ a3 g3@2] [e3 ~ e3 g3 ~ e3 d3@2] [b2 ~ d3 e3 ~ e4 d4 b3]>").clip(.95)
  .s("sawtooth").lpf(3200).lpq(0).lpenv(1).lpd(.44).decay(.6).sustain(.85).release(.05).gain("[.8 .73!3]*2")
  .fuzz(.8).delay(".35:.115:.4").room(".2:1.8").lino()
```

### Fuzz pulse

```js
setcpm(176/4)
lead: note("<[e3 ~ e3 g3 ~ e3 d3@2] [e3 ~ e3 bb3 ~ a3 g3@2] [e3 ~ e3 g3 ~ e3 d3@2] [b2 ~ d3 e3 ~ e4 d4 b3]>").clip(.95)
  .s("pulse").pw(.24).gain("[.96 .88!3]*2").superimpose(x => x.s("sawtooth").add(note(.07)).velocity(.42))
  .lpf(2600).lpq(3).lpenv(1.4).lpd(.35).decay(.6).sustain(.8).release(.05).fuzz(.45).delay(".35:.115:.4").room(".2:1.8").lino()
```

### Screaming ladder

```js
setcpm(134/4)
const hard = "<[1 0 0 1 0!4 1 0 0 1 0 0 1 0] [0 0 0 1 0!4 1 0 0 1 0!4]>"
lead: note("a3 a3 a4 a3 c4 a3 a3 g4 a3 a4 a3 g3 a3 c4 g4 a4").s("sawtooth").clip("1.7 .8 .8".fast(16/3))
  .ftype("ladder").drive(.7).lpf(900).lpq(28).lpenv(hard.range(1.5, 2.5)).lpd(.29)
  .decay(.5).sustain(.7).release(.05).gain(hard.range(.62, .8)).distort(1.6).delay(.3).delayfb(.45).room(".2:1.9").lino()
```

### Trance lead

```js
setcpm(138/4)
lead: note("<[a4 c5 e5 a5 e5 c5 a4 e5] [a4 c5 f5 a5 f5 c5 a4 f5] [g4 c5 e5 g5 e5 c5 g4 e5] [g4 b4 d5 g5 d5 b4 g4 d5]>")
  .s("supersaw").spread(.9).clip(.85).gain("[.8 .73!3]*2").lpf(4200).lpq(0).lpenv(.8).lpd(.44).hpf("300:0")
  .decay(.5).sustain(.6).release(.1).delay(.45).room(".4:2.7").lino()
```

### FM lead

```js
setcpm(134/4)
lead: note("<[a3 ~ a3 c4 ~ a3 g3@2] [a3 ~ a3 eb4 ~ d4 c4@2] [a3 ~ a3 c4 ~ a3 g3@2] [e3 ~ g3 a3 ~ a4 g4 e4]>").clip(.95)
  .s("sine").fm("5.5:.5").fmdecay(.12).fmsustain(.3).gain("[.8 .73!3]*2").lpf(3800).lpq(1).lpenv(.8).lpd(.44)
  .decay(.5).sustain(.8).release(.05).distort(2).delay(.3).delayfb(.45).room(".25:1.9").lino()
```
