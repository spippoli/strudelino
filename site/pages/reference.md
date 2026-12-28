<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# Reference

Every sound and every control that the FM-1 plays from Strudel, with its unit and its range, and where the FM-1 differs from Strudel.

{{if nothing}}

**Nothing is published yet**: there is no firmware to install, and no line that connects Strudel to the FM-1. Until there is, this page is only to read. What it says was checked on one FM-1, and some details only in a simulator.

{{else}}
{{if firmware}}
{{else}}

**The firmware is not published yet.** Without it the FM-1 stays silent.

{{end}}
{{if library}}
{{else}}

**The line that connects Strudel to the FM-1 is not published yet.** Without it these patterns do not reach the FM-1.

{{end}}
{{end}}

{{if library}}

The code on this page goes under [the line that loads Strudelino](/#i-use-strudel). **Open in Strudel** adds it by itself.

{{end}}

- [Every control](#every-control), [every sound](#every-sound), [the four Kits](#the-four-kits)
- [What the FM-1 does not play](#what-the-fm-1-does-not-play), and what then happens
- [Notes](#notes): [pitch](#pitch), [slides and vibrato](#slides-and-vibrato), [length](#length), [level](#level), [envelope](#envelope), [pan](#pan)
- [Synth sounds](#synth-sounds): [supersaw](#supersaw), [pulse width](#pulse-width), [FM](#fm), [drift](#drift)
- [Drums](#drums)
- [Filters](#filters): [low-pass](#low-pass-filter), [high-pass and band-pass](#high-pass-and-band-pass-filters)
- [Effects](#effects): [distortion](#distortion), [fuzz](#fuzz), [delay](#delay), [reverb](#reverb), [ducking](#ducking)
- [From Strudel to the FM-1](#from-strudel-to-the-fm-1): [`.lino()`](#lino), [`all(lino)`](#a-whole-song-alllino), [Parts](#parts-a-place-for-each-block), [`.keys()`](#keys), [timing](#timing-and-linolatencyms), [how many notes at once](#how-many-notes-at-once)
- [Sounds to start from](#sounds-to-start-from), whole, to copy

## Every control

They have Strudel's names, units and defaults. Only [`drift`](#drift) and [`fuzz`](#fuzz) are Strudelino's own: Strudel ignores them.

- **Plays on**: `notes` are all the sounds that are not drums.
- **With a knob**: what happens when a [`slider()`](/examples/#four-knobs) is all that the control gets, as in `.lpf(slider(800))`, and you turn its knob. `held` moves the notes that already sound too, `next` is heard from the next note. A drum that was struck always plays to its end as it was.
- Times are in seconds, up to 32.

| Control | What it does | Unit and range | Without it | Plays on | With a knob | Also |
|---|---|---|---|---|---|---|
| [`attack`](#envelope) | the time to full level | s | 0.001 | notes | next | `att` |
| [`bank`](#the-four-kits) | which Kit the drums play | a name | `techno` | drums | next | |
| [`bpf`](#high-pass-and-band-pass-filters) | keeps a band around this frequency | Hz, 20 to 20000 | no filter | notes | held | `bp`, `bandf` |
| [`bpq`](#high-pass-and-band-pass-filters) | how narrow that band is | from 0 | 1 | notes | held | `bandq` |
| [`clip`](#length) | the length, as a part of the step | from 0 | 1, and a drum to its end | all | next | `legato` |
| [`decay`](#envelope) | the time from full level to `sustain`. On a [drum](#drums), how long it lasts | s | 0.05, and a drum to its end | all | next | `dec` |
| [`delay`](#delay) | how loud the first echo is | 0 to 1 | 0 | all | held | |
| [`delayfeedback`](#delay) | how much of each echo comes back again | 0 to 0.98 | 0.5 | all | held | `delayfb`, `dfb` |
| [`delaysync`](#delay) | the time between echoes, in cycles: it follows the tempo | cycles | 3/16 | all | held | `delays` |
| [`delaytime`](#delay) | the time between echoes, in seconds | s, up to 1 | from `delaysync` | all | held | `delayt`, `dt` |
| [`detune`](#supersaw) | how far apart in pitch the sawtooths are | semitones, from 0 | 0.18 | `supersaw` | held | `det` |
| [`distort`](#distortion) | saturates each note: 1 is warm, 3 almost square | from 0 | off | all | held | `dist` |
| [`distortvol`](#distortion) | the level after `distort` | 0 to 1 | 1 | all | held | `distvol` |
| [`drift`](#drift) | how far the pitch wanders by itself | cents, from 0 | 5 | notes | held | |
| [`drive`](#low-pass-filter) | how hard the note goes into the ladder filter | from 0 | 0.69 | notes | held | |
| [`duckattack`](#ducking) | the time to come back after a duck | s | 0.1 | all | next | `duckatt`, `datt` |
| [`duckdepth`](#ducking) | how far down the others go | 0 to 1 | 1 | all | next | |
| [`duckorbit`](#ducking) | the orbits that go down at each hit | orbits, 0 to 127 | none | all | next | `duck` |
| [`fm`](#fm) | how strong the FM is | from 0 | off | notes | held | `fmi` |
| [`fmattack`](#fm) | the time for `fm` to rise | s | `fm` stays still | notes | next | `fmatt` |
| [`fmdecay`](#fm) | the time for `fm` to fall to `fmsustain` | s | `fm` stays still | notes | next | `fmdec` |
| [`fmenv`](#fm) | the shape of that envelope | `exp` or `lin` | `exp` | notes | next | `fme` |
| [`fmh`](#fm) | the frequency that moves the note, as a multiple of it | from 0 | 1 | notes | held | |
| [`fmsustain`](#fm) | how much of `fm` stays | 0 to 1 | `fm` stays still | notes | next | `fmsus` |
| [`freq`](#pitch) | the pitch, when there is no `note` | Hz | `note` | notes | next | |
| [`ftype`](#low-pass-filter) | the kind of low-pass | `12db`, `ladder` or `24db` | `12db` | notes | next | |
| [`fuzz`](#fuzz) | grinds all the notes of a Part together | 0 to 1 | 0 | notes | held | |
| [`gain`](#level) | the level, before the distortion | from 0 | 0.8 | all | held | |
| [`hpf`](#high-pass-and-band-pass-filters) | takes away what is below this frequency | Hz, 20 to 20000 | no filter | all | held | `hp`, `hcutoff` |
| [`hpq`](#high-pass-and-band-pass-filters) | its resonance | dB, from 0 | 1 | notes | held | `hresonance` |
| [`lpattack`](#low-pass-filter) | the time for the low-pass to open | s | 0.005 | notes | next | `lpa` |
| [`lpdecay`](#low-pass-filter) | the time for it to close again | s | 0.14 | notes | next | `lpd` |
| [`lpenv`](#low-pass-filter) | how far the low-pass opens at each note | octaves, -8 to 8 | it stays still | notes | held | `lpe` |
| [`lpf`](#low-pass-filter) | takes away what is above this frequency | Hz, 20 to 20000 | no filter | notes | held | `lp`, `cutoff`, `ctf` |
| [`lpq`](#low-pass-filter) | its resonance | dB, from 0. No unit on the ladder | 1 | notes | held | `resonance` |
| [`lprelease`](#low-pass-filter) | the time for it to go back when the note ends | s | 0.1 | notes | next | `lpr` |
| [`lpsustain`](#low-pass-filter) | how open it stays | 0 to 1 | 0 | notes | next | `lps` |
| [`note`](#pitch) | the pitch, as a name or a MIDI number | 0 to 127.99 | `c2` | notes | next | |
| [`octave`](#pitch) | octaves up, or down if negative | octaves | 0 | notes | next | `oct` |
| [`orbit`](#ducking) | the number that [`duckorbit`](#ducking) turns down | 0 to 127 | 1 | all | next | `o` |
| [`pan`](#pan) | from left to right | 0 to 1 | full on both sides | all | held | |
| [`pattack`](#slides-and-vibrato) | the time of the slide into the note | s | 0.2 | notes | next | `patt` |
| [`pdecay`](#slides-and-vibrato) | the time to fall back from `penv` | s | no fall | notes | next | `pdec` |
| [`penv`](#slides-and-vibrato) | slides from this far below the note | semitones, -64 to 64 | off | notes | held | |
| [`postgain`](#level) | the level, after the distortion | from 0 | 1 | all | held | |
| [`pw`](#pulse-width) | the width of the pulse: 0 is a square | 0 to 1 | 0.5 | `pulse` | held | |
| [`release`](#envelope) | the time to silence after the note's end | s | 0.01 | notes | next | `rel` |
| [`room`](#reverb) | how much goes into the reverb | 0 to 1 | 0 | all | held | |
| [`roomsize`](#reverb) | how long the reverb lasts | s, 0.1 to 20 | 2 | all | held | `size`, `sz`, `rsize` |
| [`s`](#every-sound) | the sound | a name | `triangle` | all | next | `sound` |
| [`shape`](#distortion) | the older `distort` | 0 to 1 | off | all | held | |
| [`spread`](#supersaw) | how wide in stereo the sawtooths are | 0 to 1 | 0.6 | `supersaw` | held | |
| [`sustain`](#envelope) | the level that a note stays at | 0 to 1 | 0.6 | notes | next | `sus` |
| [`unison`](#supersaw) | how many sawtooths | 1 to 7 | 5 | `supersaw` | next | |
| [`velocity`](#level) | the level, times `gain` | from 0 | 1 | all | held | `vel` |
| [`vib`](#slides-and-vibrato) | vibrato, this many times a second | Hz, from 0 | off | notes | held | `vibrato`, `v` |
| [`vibmod`](#slides-and-vibrato) | how far the vibrato goes each way | semitones, from 0 | 0.5 | notes | held | `vmod` |

An envelope changes the defaults of its other times as soon as you set one: see [envelope](#envelope).

## Every sound

They are synthesized in the FM-1, not samples.

| Sound | Also | What it is |
|---|---|---|
| `sawtooth` | `saw` | bright: it has every harmonic |
| [`supersaw`](#supersaw) | | several sawtooths, a little out of tune |
| `triangle` | `tri` | also a note without `s` |
| `square` | `sqr` | the loudest |
| [`pulse`](#pulse-width) | | its width is `pw` |
| `sine` | `sin` | with [`fm`](#fm), bells, organs and metal |
| `white` | | noise, the same at every frequency |
| `pink` | | noise, 3 dB less for each octave up |
| `brown` | | noise, 6 dB less for each octave up above about 140 Hz. By far the quietest |
| [`bd`](#drums) | | bass drum |
| `sd` | | snare drum |
| `cp` | | clap |
| `hh` | | closed hi-hat |
| `oh` | | open hi-hat |
| `rim` | | rimshot |
| `lt` | | low tom |
| `mt` | | mid tom |
| `ht` | | high tom |
| `cr` | | crash cymbal |
| `rd` | | ride cymbal |

```js
bass: note("a1 c2 e2 g2")
  .s("<sawtooth triangle square pulse sine>").lino()
hats: s("white*8").decay(.05).gain(.4).lino()
```

Each one is as loud against the others as in Strudel. A noise has no pitch: it needs no `note`, and `drift`, `penv`, `vib` and `fm` do nothing on it.

## The four Kits

`bank` chooses a Kit for each hit. Each Kit has all eleven drums.

| Kit | `bd` | `sd` | `hh` and `oh` | All of it |
|---|---|---|---|---|
| `techno` | long and low | dry | bright | the one without `bank` |
| `trance` | higher and tighter, with a sharp front | big | open | |
| `garage` | short and round | thin, with a ring | ticking | the quietest |
| `punk` | short and distorted | full of noise | lower | hard, dirty and close |

```js
s("bd*4, [~ sd]*2, hh*8").bank("<techno trance garage punk>").lino()
```

## What the FM-1 does not play

Nothing stops: the notes play without what is missing, and Strudel's log names it once at each evaluation. Only a sound that the FM-1 does not have is silent.

| In your code | On the FM-1 |
|---|---|
| any other sound, as `gm_piano` or a sample | silent. Leave `.lino()` out of that Block, and [the browser plays it](#the-fm-1-and-the-browser-together) |
| any other `bank`, as `RolandTR909` | the drums play `techno` |
| `n` on a note, for harmonics or for `detune` | the note plays without it. `n` with `scale()` works: it makes notes |
| `vowel`, `noise`, `crush`, `coarse`, `djf`, `phaser`, `tremolo`, `leslie`, `compressor`, `dry`, `lfo`, and any control that is not in [the table](#every-control) | the note plays without it |
| `hpenv`, `hpattack`, `hpdecay`, `hpsustain`, `hprelease`, `bpenv`, `bpattack`, `bpdecay`, `bpsustain`, `bprelease` | the high-pass and the band-pass stay still |
| `lprate`, `lpsync`, `lpdepth`, `lpshape`, `fanchor` | the low-pass plays without them |
| `pcurve`, `panchor`, `psustain`, `prelease` | the slide goes on without them |
| `pwrate`, `pwsweep` | the pulse keeps its width |
| `fmwave`, `fmrelease`, and a second FM, as `fm2`, `fmh2` | the first `fm` plays without them |
| `fm` on another sound than `sine` | it plays with a sine. On a noise, without `fm` |
| `unison` above 7 | 7 |
| `unison`, `detune`, `spread` on another sound than `supersaw` | nothing changes, as in Strudel |
| `distorttype`, `soft()`, `hard()`, `cubic()`, `diode()`, `asym()`, `fold()`, `sinefold()`, `chebyshev()` | the FM-1's own [distortion](#distortion) |
| any other `ftype` | the `12db` filter |
| `delaytime` above 1 | 1 |
| `roomlp`, `roomdim`, `roomfade`, `ir` | the reverb plays without them |
| `duckonset` | the others go down at once |
| `note`, `n`, `speed`, `lpf`, `bpf`, `fuzz` and the other controls of the notes, on a drum | the hit plays without them |

**What plays, but not as in the browser:**

- The [low-pass](#low-pass-filter) is Strudelino's own, and `24db` is the same as `ladder`.
- [`distort`](#distortion) keeps the volume about the same. In Strudel it gets louder.
- There is [one delay](#delay) and [one reverb](#reverb) for everything. In Strudel each orbit has its own.
- [Ducking](#ducking) leaves alone the echoes and tails that already sound.

## Notes

In the examples from here on, a blank line divides one pattern from the next: copy one at a time.

### Pitch

`note` takes names or numbers, and `freq` a frequency in Hz. `octave(1)` plays each note an octave up, `octave(-1)` one down.

```js
note("c2 eb2 g2 bb2").s("sawtooth").lino()

// the same notes, as MIDI numbers
note("36 39 43 46").s("sawtooth").lino()

// between the keys
note("48 48.5 49").s("sawtooth").lino()

freq("110 220 330").s("sawtooth").lino()

note("c2 e2 g2").octave("<0 1>").s("sawtooth").lino()

n("0 2 4 7").scale("A1:minor").s("sawtooth").lino()
```

- Names are Strudel's: `c4` is middle C, `#` or `s` is sharp, `b` or `f` is flat, and the octave is 3 when not given.
- A note with neither `note` nor `freq` plays C2.
- Notes above 127.99 or below 0 play as those.
- Something that is not a note, as `note("x")`, is left out, and the log says so.

**To transpose, add before `scale()` or add notes.** A plain number does nothing to what is already a note, in the browser as on the FM-1:

```js
// adds to the numbers
n("<0 4 0 9 7>*16".add("<7 _ _ 6 5 _ _ 6>*2"))
  .scale("g:minor").s("sawtooth").lino()

// adds n to n
n("<0 4 0 9 7>*16").add(n("<7 _ _ 6 5 _ _ 6>*2"))
  .scale("g:minor").s("sawtooth").lino()

// no effect
n("<0 4 0 9 7>*16").add("<7 _ _ 6 5 _ _ 6>*2")
  .scale("g:minor").s("sawtooth").lino()
```

### Slides and vibrato

`penv` slides into each note from that many semitones below, in `pattack` seconds. A negative one slides from above.

With `pdecay` the pitch jumps to `penv` semitones above the note instead, and falls back in `pdecay` seconds. With `pattack` too, the jump becomes a slide.

```js
// from an octave below, then from above
note("<a2 c3 e3 g3>*2").s("sawtooth").penv("<12 -12>").lino()

// short and quick
note("<a2 c3 e3 g3>*2").s("sawtooth").penv(5).pattack(.05).lino()

// a drop, like a drum
note("a1*4").s("sine").penv(24).pdecay(.08).lino()

// a hoover stab
note("[a2,a3,e4]*2").s("supersaw").lpf(2200).lpenv(1)
  .penv(-7).pdecay(.1).gain(.4).lino()
```

As in Strudel, `pattack` or `pdecay` without `penv` slide by 1 semitone. When the note ends, the pitch goes back to where its slide began: you hear it with a long `release`.

`vib` makes the pitch waver, and `vibmod` says how far. `vib("6:.2")` is `vib(6).vibmod(.2)`.

```js
note("<a3 c4 e4 g4>").s("triangle").vib(5).lino()

note("<a3 c4 e4 g4>").s("sawtooth").vib("6:.2").lino()

// gentle, then a siren
note("<a3 c4 e4 g4>").s("sawtooth").vib("<4:.25 8:12>").lino()
```

### Length

A note lasts as long as its step. `clip` makes it shorter or longer, and `release` comes after it.

```js
// a quarter of the step
note("a1*4").s("sawtooth").clip(.25).lino()

// two steps
note("a1 ~ a1 ~").s("sawtooth").clip(2).lino()
```

### Level

The level is `gain` times `velocity` times `postgain`. `gain` and `velocity` come before [`distort`](#distortion) and [`fuzz`](#fuzz), so they also change how rough a note is. `postgain` comes after.

```js
note("a1*8").s("sawtooth").velocity("1 .5 .7 .5").lino()

note("a1*8").s("sawtooth").gain(.5).postgain("<1 .5>").lino()
```

- **Many loud notes do not distort**: a limiter turns everything down for as long as it would be too loud.
- **`setGainCurve()` works as in the browser**, on `gain`, `velocity`, `postgain`, `distortvol` and `delay` one by one, their defaults included. The curve stays until you reload the page or set another.

```js
// .5 is now as loud as .25 was
setGainCurve(x => x * x)
note("a1*8").s("sawtooth").gain(.5).lino()
```

### Envelope

`attack`, `decay` and `release` are times, and `sustain` is a level. `adsr`, `ad`, `ds` and `ar` set several at once.

```js
note("a1 a2").s("sawtooth").attack(.1).release(.3).lino()

// attack, decay, sustain, release
note("<[a3,c4,e4] [g3,b3,d4]>").s("sawtooth")
  .adsr(".2:.3:.5:.6").gain(.4).lino()

// decay and sustain: a pluck
note("a1*8").s("sawtooth").ds(".1:0").lino()
```

**Setting one drops the defaults of the others**, as in Strudel. The times become as short as they can be, and `sustain` becomes 1, or almost 0 if `decay` is set:

```js
// also louder: sustain is 1, not 0.6
note("a1 a2").s("sawtooth").release(.2).lino()

// falls to near silence
note("a1 a2").s("sawtooth").decay(.2).lino()
```

The envelopes of the [low-pass](#low-pass-filter) and of [`fm`](#fm) follow the same rule.

### Pan

```js
note("a1*8").s("sawtooth").pan("0 .25 .5 .75 1 .75 .5 .25").lino()

// one copy on each side
note("a1 c2 e2 g2").s("sawtooth").jux(rev).lino()
```

As in Strudel, `pan(.5)` is 3 dB quieter than no `pan` at all.

## Synth sounds

### Supersaw

Several sawtooths at once: `unison` says how many, `detune` how far the lowest is from the highest, `spread` how wide they are.

```js
note("<[a3,c4,e4] [f3,a3,c4]>").s("supersaw")
  .attack(.05).release(.3).gain(.4).lino()

note("a4 c5 e5 g4").s("supersaw")
  .unison(7).detune("<.1 .3 .6>").gain(.4).lino()
```

- The level does not depend on how many there are.
- **`spread(0)` is in mono, and costs half**: in a wide chord give it to the low notes, and [more notes fit](#how-many-notes-at-once).
- On an FM-1 with [one working core](#one-core) every supersaw is in mono.
- Strudel also takes `n` for `detune`. The FM-1 does not.

### Pulse width

`pw(0)` is a square, `pw(.5)` is high for a quarter of the time, and towards 1 the pulse gets thinner and quieter, without going silent.

```js
note("a1*8").s("pulse").pw("<0 .25 .5 .75 .9>").lino()
```

### FM

A sine whose frequency another sine moves: bells, organs, growls and metal. `fm` says how much: 1 is warm, 5 and more is harsh. `fmh` is the frequency of the other sine: whole numbers are in tune, others sound like metal. `fm("3:2")` is `fm(3).fmh(2)`.

```js
// a plucked bell
note("a3 e4 a4 ~").s("sine").fm(3).fmh(2)
  .fmdecay(.2).fmsustain(.1).decay(.5).sustain(0).lino()

// an organ stab
note("<[f3,ab3,c4,eb4] [eb3,g3,bb3,d4]>*4").s("sine").fm("2.9:2")
  .fmdecay(.17).fmsustain(.3).lpf(2600)
  .decay(.35).sustain(.1).gain(.3).lino()

// a growl
note("a2 ~ a2 c3 ~ a2 g2 ~").s("sine").fm(4.8).fmh(.5)
  .fmdecay(.15).fmsustain(.45).lpf(3800).distort(1).lino()
```

- `fmattack`, `fmdecay` and `fmsustain` are an [envelope](#envelope) for `fm`. Without any of them `fm` stays still.
- A strong `fm` on notes above a4 gets rougher: its highest tones do not fit any more.
- A knob that turns `fm` up from 0 moves a held `sine`. Another sound changes to FM at its next note.

### Drift

Each note starts a little out of tune, and its pitch wanders slowly while it sounds. `drift` says by how many cents. It is Strudelino's own.

```js
// an old, tired synth
note("<[a2,c3,e3] [g2,b2,d3]>").s("sawtooth").gain(.4).drift(20).lino()

// every note the same
note("<[a2,c3,e3] [g2,b2,d3]>").s("sawtooth").gain(.4).drift(0).lino()
```

## Drums

```js
s("bd*4, ~ cp, [~ oh]*4, hh*16").lino()

s("bd sd [bd bd] sd, hh*8").gain("1 .7 .9 .7").lino()

// shorter hits
s("[~ oh]*4, cr").decay("<.05 .3>").lino()

s("lt mt ht rim, rd*8").clip(.5).pan("0 .3 .7 1").lino()

// harder and harder, and about as loud
s("bd*4").distort("<1 2 3>").lino()

// without the lows in the second half
s("bd*4, hh*16").hpf("0 3000").lino()

s("~ cp ~ cp").bank("trance").delay(.3).room(.4).lino()
```

- **A hit plays to its end.** `decay` makes it shorter, fading in a straight line. `clip` ends it with its step, if that comes first.
- **Each drum plays one hit at a time**: a new one ends the one before, and `hh` ends `oh`, as on a drum machine.
- **Each hit has its own** `gain`, `velocity`, `postgain`, `pan`, `hpf`, `distort`, `shape`, `delay` and `room`. A distorted kick leaves the hats alone.
- A softer hit is not only quieter: it is duller too.
- `fuzz` would grind all the drums together, so they have none: use `distort`.
- They have a [Part](#parts-a-place-for-each-block) of their own, whatever Block they are in. They take none of the four of the synths.

## Filters

A note goes through the low-pass, then the high-pass, then the band-pass, whatever the order in the code, and only through those that it has.

### Low-pass filter

`lpf` takes away what is above its frequency, by 12 dB for each octave. `lpf("800:8:3")` is `lpf(800).lpq(8).lpenv(3)`.

```js
note("a1*8").s("sawtooth").lpf("<300 800 2000 6000>").lino()

note("a1*8").s("sawtooth").lpf(800).lpq("<0 4 8 14 20>").lino()

note("a1*8").s("sawtooth").lpf("800:8:3").lino()
```

It clips softly inside its resonance, and the browser's does not: a low `lpq` is warm and full, a high one rings, and a very high one stops growing instead of becoming deafening. When the cutoff is on the note's own pitch it can still be loud: lower the `gain`.

**Its envelope** opens it at each note, by `lpenv` octaves. A negative `lpenv` runs it backwards: the note starts open and closes.

```js
note("a1*8").s("sawtooth").lpf(800).lpq(8).lpenv(3).lino()

// starts 3 octaves up, and closes
note("a1*4").s("sawtooth").lpf(300).lpenv(-3).lpattack(.2).lino()

note("a1*8").s("sawtooth").lpf(200).lpenv(4).lpd(.1).lps(.2).lino()

// an acid line
note("a1 a1 a2 a1 c2 a1 a1 g2").fast(2).s("sawtooth")
  .lpf(100).lpenv("<3 5 7 9>").lps(.2).lpd(.12).lpq(2).lino()
```

- The times and the sustain in the table are those with `lpenv` alone. Setting one of the four [drops the defaults of the others](#envelope), and `lpenv` is then 1 if you do not set it.
- It never opens past 20000 Hz.
- `acidenv`, from [Switch Angel's prebake](https://github.com/switchangel/strudel-scripts), works too.

**The ladder**, `ftype("ladder")`, is darker, with 24 dB for each octave, and saturates where the resonance meets the note.

```js
note("a1*8").s("sawtooth").lpf(700).lpq(20).lpenv(2)
  .ftype("<12db ladder>").lino()

note("a1*8").s("sawtooth").lpf(600).lpq(16)
  .ftype("ladder").drive("<0 .7 2 4>").lino()

note("a3 a3 a4 a3 c4 a3 a3 g4").fast(2).s("sawtooth")
  .ftype("ladder").lpf(900).lpq(28).lpenv(2.6).lpd(.29).drive(.7).lino()
```

- More `drive` is rougher, not much louder, and leaves less of the resonance. It does nothing on the default filter.
- `lpq` is not in dB here, and takes higher numbers: 20 is a clear resonance, 28 screams, and from 30 up it changes no more. It never sings without a note.

### High-pass and band-pass filters

`hpf` takes away what is below its frequency, by 12 dB for each octave: it leaves room for the bass and the kick. `bpf` keeps a band, and takes away 6 dB for each octave on both sides. `hpf("400:6")` is `hpf(400).hpq(6)`, and `bpf("1200:2")` is `bpf(1200).bpq(2)`.

```js
note("<[a2,c3,e3] [g2,b2,d3]>*4").s("supersaw").gain(.4)
  .hpf("<100 400 1600>").lino()

note("a1*8").s("sawtooth").hpf(800).hpq("<0 6 12 18>").gain(.4).lino()

note("a1*8").s("sawtooth").bpf("<300 800 2000>").bpq(4).lino()

note("a1*8").s("sawtooth").hpf("400:6").bpf("1200:2").lino()

note("a2*8").s("supersaw").lpf(2600).lpenv(1.5).hpf(160).gain(.5).lino()
```

- They sound as in Strudel, and nothing holds back a strong resonance: at `hpq(20)` what is at the cutoff is ten times as loud. Lower the `gain`.
- A higher `bpq` is narrower, never louder. At 0 everything comes through.
- `ftype("24db")` changes only the low-pass. In Strudel it doubles these two as well.

## Effects

### Distortion

`distort` saturates each note by itself, so a chord stays clear. `distort("3:.5")` is `distort(3).distortvol(.5)`. The second number of `shape` is its level too.

```js
note("a1*8").s("sawtooth").distort("<0 1 2 3>").lino()

note("<[a2,c3,e3] [g2,b2,d3]>").s("square").lpf(1500)
  .gain(.4).distort(2).lino()

// half the level
note("a1*8").s("sawtooth").distort("3:.5").lino()

note("a1*8").s("sawtooth").shape("<.3 .6 .9>").lino()

// a screaming ladder
note("a3 a3 a4 a3 c4 a3 a3 g4").fast(2).s("sawtooth")
  .ftype("ladder").lpf(900).lpq(28).lpenv(2.6).lpd(.29).drive(.7)
  .distort(1.6).lino()
```

- **The volume stays about the same** at every `distort`, and in Strudel it grows. A pluck does sound longer and fuller, as its quiet part comes up. A thin `pulse`, with `pw` above 0.5, gets up to 7 dB quieter.
- It comes after the filters, `gain` and the envelope: a louder note is distorted more. `postgain` and `pan` come after it.
- A note can have both `distort` and `shape`: they add up.

### Fuzz

`fuzz` grinds all the notes of a Block together, from light just above 0 to heavy at 1, while part of the lows goes around it. It is Strudelino's own.

```js
// a punk bass
note("e1 e1 e1 e2 g1 g1 a1 a2").s("pulse").pw(.24)
  .lpf(650).lpenv(1.6).lpd(.15).fuzz(1).lino()

// a lead
note("e3 ~ e3 g3 ~ e3 d3 ~").s("sawtooth")
  .lpf(3200).lpenv(1).lpd(.44).fuzz(.8).lino()

// a stab
note("[a2,a3,e4,g4]*4").s("supersaw").unison(3)
  .lpf(1700).lpenv(1.8).lpd(.2).decay(.4).sustain(.2).fuzz(.35).lino()

note("[e2,b2,e3]*4").s("supersaw").unison(3)
  .lpf(2400).lpenv(1.2).lpd(.26).sustain(.6).fuzz(.85).lino()

// half the volume
note("a1*8").s("sawtooth").lpf(900).fuzz("<0 .3 .6 1>").postgain(.5).lino()
```

- **With `distort` each note is distorted by itself; with `fuzz` they make new, rough tones together.** Octaves and fifths stay solid, closer notes get dirty.
- **`postgain` is its volume.** `gain` and the envelope mostly change how rough it is.
- **It belongs to the [Part](#parts-a-place-for-each-block), not to the note.** The latest note decides how much, also for the notes that still sound, and one without `fuzz` turns it off. Give a Block with `fuzz` a label or a number of its own.
- `pan`, `postgain`, `delay`, `room` and `orbit` are those of the latest note too. So `jux()` does not spread a Block with `fuzz`, and a supersaw in it is in mono.
- It comes after the filters and `distort`.

### Delay

`delay` sends a note into an echo. `delay(".6:.25:.7")` is `delay(.6).delaytime(.25).delayfeedback(.7)`.

```js
note("a3 ~ ~ e4 ~ ~ c4 ~").s("sawtooth").lpf(2000)
  .decay(.1).sustain(0).delay(.5).lino()

note("a3 ~ ~ e4 ~ ~ c4 ~").s("sawtooth").lpf(2000)
  .decay(.1).sustain(0).delay(.5).delaysync(1/8).lino()

note("[a3,c4,e4] ~ ~ ~").s("supersaw")
  .decay(.1).sustain(0).delay(".6:.25:.7").lino()

// the whole Block, after its fuzz
note("a3 a3 c4 a3").s("square").fuzz(.4)
  .decay(.1).sustain(0).delay(.3).lino()
```

- **There is one delay for the whole FM-1.** Each note has its own `delay`, but the time and the feedback are those of the latest note that uses it. When Blocks ask for different ones, the log says so.
- The echoes bounce: the first is on the left, the second on the right, each a little darker. `pan` moves only the note.
- Without a time or a feedback above 0 there is no echo.
- The echoes go on after stop, and die away by themselves.

### Reverb

`room` sends a note into a reverb. `room(".6:5")` is `room(.6).roomsize(5)`.

```js
note("[a3,c4,e4] ~ ~ ~").s("supersaw").decay(.1).sustain(0).room(.5).lino()

note("[a3,c4,e4] ~ [g3,b3,d4] ~").s("supersaw")
  .decay(.1).sustain(0).room(".6:5").lino()

note("a3 ~ ~ e4 ~ ~ c4 ~").s("square").decay(.1).sustain(0)
  .delay(.5).room(.4).roomsize(1).lino()
```

- **There is one reverb for the whole FM-1**: the latest note with `room` decides its size. When Blocks ask for different ones, the log says so.
- `roomsize` is the time in which it falls by 60 dB. The highs fall sooner.
- The echoes of the delay do not go into the reverb, only the note does.
- It goes on after stop, as the delay.

### Ducking

At each hit of a kick the other Blocks go down and come back, as with a sidechain compressor. Give those Blocks an `orbit`, which is only a number, and name it in the kick's `duckorbit`:

```js open
$: s("bd*4").duckorbit(2).duckattack(.3).lino()
$: note("[a2,c3,e3]").s("supersaw").lpf(1500).orbit(2).lino()
```

`"2:3"` names two orbits, and the other controls can then have a number for each. The kick can also play in the browser:

```js open Ducking from the browser
$: s("bd*4").duckorbit("2:3").duckattack(".4:.2").duckdepth("1:.3")
$: note("a1*8").s("sawtooth").lpf(600).fuzz(.4).orbit(2).lino()
$: note("a4 c5 e5 g5").s("square").delay(.4).orbit(3).lino()
```

- **Every note of the orbit goes down**, drums too. A note without `orbit` is of orbit 1, the kick itself included: `duckorbit(1)` turns that down too.
- What those notes send to the [delay](#delay) and the [reverb](#reverb) goes down with them. Echoes and tails that already sound do not, and in Strudel they do.
- **It works one way**: a kick in the browser turns the FM-1's notes down, and one with `.lino()` never turns down what plays in the browser. To duck both, let the kick play in the browser. Strudel's log may then say `duck target orbit 2 does not exist`: the FM-1's notes go down all the same.
- With [`fuzz`](#fuzz) the whole Part goes down, by the `orbit` of its latest note.
- At most 8 orbits are down at once.

## From Strudel to the FM-1

### `.lino()`

A pattern that ends with `.lino()` plays on the FM-1 instead of the browser. It goes last, after everything that changes the notes.

```js
note("a1 a1 c2 g1").s("sawtooth").lino()
```

A Block is one pattern of your code, as a line that begins with `$:` or `bass:`. Once one pattern has such a label, Strudel plays only those that have one, in the browser too.

### A whole song: `all(lino)`

`all(lino)` sends every Block to the FM-1, as if each one ended with `.lino()`.

```js open
$: note("<a1 c2 g1 e2>*2").s("sawtooth")
$: note("<[a3,c4,e4] [g3,b3,d4]>").s("sawtooth").clip(.5).gain(.4)
all(lino)
```

It needs Blocks with a label or `$:`. A pattern without either plays nowhere when the code has an `all()`.

### The FM-1 and the browser together

Only the Blocks with `.lino()` go to the FM-1. The others play in the browser as usual, in time with it:

```js open
$: s("bd*4, [~ sd]*2, hh*8").bank("RolandTR909")
$: note("<a1 c2 g1 e2>*4").s("sawtooth").lino()
```

### Parts: a place for each Block

The FM-1 has four synth **Parts**, and one more for the drums. A Block with a label has a Part of its own. Blocks without one go by their sound, one Part for each sound that they play.

```js
bass: note("<a1 c2 g1 e2>*4").s("sawtooth").lino()     // Part 1
lead: note("e4 ~ g4 a4").s("sawtooth").gain(.5).lino() // Part 2
$: note("a3 ~").s("sawtooth").gain(.4).lino()          // Part 3
$: note("~ [c4,e4]").s("sawtooth").gain(.4).lino()     // Part 3 too
```

All Parts sound the same. It matters which one a Block has for [`fuzz`](#fuzz), which belongs to the Part, and for the FM-1's keys, which play the last sound of a Part.

- **To choose it by hand**, give a number from 1 to 4, as in `.lino(2)`. The other Blocks leave that Part free, as long as there are others. It takes one plain number: `.lino(5)` or `.lino("<1 2>")` stops the evaluation with a message, and what was playing goes on.
- **A fifth Block shares a Part**, and the log says which.
- **A Block keeps its Part while you edit**, also when you add, move, mute (`_bass:`) or solo (`Sbass:`) others. It changes when you rename its label, when another Block takes its Part by hand, or when it shared one and another becomes free.
- `all(lino)` follows the same rules, and leaves a Part chosen by hand.

### `.keys()`

A Block that ends with `.keys()` is silent, and gives its sound to the FM-1's keys:

```js open
bass: note("a1*4").s("sawtooth").lpf(600).lino()
lead: s("supersaw").lpf(slider(2000, 100, 8000)).room(.4).keys()
```

- The keys take the sound of its first note, with all its controls. Its notes and its rhythm do not count.
- With a drum in it, as in `kit: s("bd").bank("trance").keys()`, the keys play the drums of that Kit, all with those controls.
- Its `slider()`s have knobs too, and a key that you hold follows them.
- There can be up to four, on the Parts that your patterns leave free. When none is free it shares one, and the log says so.
- Delete the Block, or mute it with `_`, and the keys go back to what they played before.
- PRESETS chooses among these sounds and those of your patterns: [the keys](/play/#keys).

### Timing and `lino.latencyMs()`

Each note plays when Strudel means it, together with the browser's sound. If the FM-1 is early or late, for example because the computer's sound goes through a device that adds a delay without Chrome knowing, move all of its notes:

```js open
lino.latencyMs(30)
$: s("bd*4").bank("RolandTR909")
$: note("a1*4").s("sawtooth").clip(.25).lino()
```

- It takes milliseconds, from -100 to 1000. A negative number plays the FM-1 earlier. Anything else stops the evaluation with a message.
- [The test](/self-test/) finds the number for your computer, by ear.
- It holds for the whole song, from that evaluation on. Remove the line and evaluate, and it goes back to 0.
- **Remove it before you share a pattern**: it is right only for your computer.

### How many notes at once

There is no fixed number: a rich note takes more of the FM-1 than a plain one.

| Notes of one Block | About how many at once | With `delay`, `room` and five drums | On [one core](#one-core) | On one core, with all that |
|---|--:|--:|--:|--:|
| `sawtooth` | 44, the most | 39 | 30 | 13 |
| FM | 36 | 24 | 18 | 8 |
| `supersaw` | 14 | 10 | 8, in mono | 3 |
| `sawtooth` with `lpf` | 14 | 9 | 7 | 3 |
| FM with `lpf` | 12 | 8 | 6 | 2 |
| `supersaw` with `lpf` | 5 | 4 | 4, in mono | 2 |

Each other filter, `distort`, `vib` and `penv` takes a little more, and `fuzz` as much as a few plain notes, once for its whole Part.

**When there is no room, a new note still plays**, and others make way for it without a click: first those already released, the quietest first, then the oldest of the Part that uses most. Echoes and reverb never make way. If held notes disappear, use fewer notes, `unison` or filters, or a shorter `release` or `clip`.

A gate over a held chord costs little, as only the tails make way:

```js
note("<[a2,c3,e3,g3] [f2,a2,c3,e3]>")
  .struct("x ~ x x ~ x x ~ x x x ~ x x ~ x").clip(.7)
  .s("supersaw").lpf(1800).release(.2).gain(.4).lino()
```

`trancegate`, from [Switch Angel's prebake](https://github.com/switchangel/strudel-scripts), works too.

#### One core

The FM-1 has two processor cores. On some units the second one is known to fail. The FM-1 then goes on with one, with fewer notes at once and supersaws in mono. Everything else sounds the same.

It can happen while you play: nothing stops, and the log says `The Device renders sound on one core`. Switch the FM-1 off and on to try both again.

## Sounds to start from

The sounds that Strudelino was tuned on, whole. Each is a song of its own, with its tempo, and the first six have their drums.

{{if library}}

**Open in Strudel** adds the line that loads Strudelino. Into a song of yours, copy only the code: it goes under that line.

{{end}}

On an FM-1 with [one working core](#one-core), Techno stab, Trance chords, Rave stab, Dub chord, Organ stab and Hoover lose some of the notes of their chords.

### Techno line

```js open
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

```js open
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

```js open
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

```js open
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

```js open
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

```js open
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

```js open
setcpm(134/4)
const hit = "<[1 ~ ~ .86 ~ ~ 1 ~ ~ ~ .86 ~!5] [1 ~ ~ .86 ~ ~ 1 ~!4 .86 ~!4]>"
stab: stack(
  note("[e4,a4]".add("<0 [0@6 3@10]>")).spread(1),
  note("[a2,a3,c4]".add("<0 [0@6 3@10]>")).spread(0)
).struct(hit).velocity(hit).s("supersaw").clip(1.1).gain(.35).lpf(2600).lpq(0).lpenv(hit.mul(1.4)).lpd(.2).hpf(180)
  .decay(.5).sustain(.5).release(.05).delay(.25).delayfb(.4).room(.25).lino()
```

### Grinding stab

```js open
setcpm(134/4)
const hit = "<[~ ~ 1 ~ ~ .86 ~ ~ 1 ~ ~ .86 ~ ~ 1 ~] [~ ~ .86 ~ ~ 1 ~ ~ .86 ~ ~ 1 ~ ~ .86 ~]>"
stab: note("<[a2,a3,e4,g4] [[a2,a3,e4,g4] [g2,g3,d4,f4]]>").struct(hit).velocity(hit).s("supersaw").unison(3).clip(1.1)
  .lpf(1700).lpq(0).lpenv(hit.mul(1.8)).lpd(.2).decay(.4).sustain(.2).release(.06).fuzz(.35).delay(.2).delayfb(.35).room(".2:1.8").lino()
```

### Wrecked stab

```js open
setcpm(176/4)
const hit = "<[1 ~ ~ .86 ~ ~ 1 ~ .86 ~!3 1 ~!3] [.86 ~ ~ 1 ~ ~ .86 ~!3 1 ~ .86 ~!3]>"
stab: note("[e2,b2,e3]".add("<0 [3@8 5@4 -2@4]>")).struct(hit).velocity(hit).s("supersaw").unison(3).clip(1.8)
  .lpf(2400).lpq(.7).lpenv(hit.mul(1.2)).lpd(.26).decay(.5).sustain(.6).release(.05).fuzz(.85).room(".15:1.4").lino()
```

### Dub chord

```js open
setcpm(134/4)
const hit = "<[~!3 1 ~!7 .86 ~ ~ 1 ~] [~!3 .86 ~!7 1 ~!4]>"
chord: note("a3,e4,g4,b4,c5").struct(hit).velocity(hit).s("supersaw").unison(3).spread(0).clip(1.6).gain(.4)
  .lpf(480).lpq(2.7).lpenv(hit.mul(2.1)).lpd(.29).hpf(180).decay(.5).sustain(0).release(.25)
  .delay(.75).delayfb(.62).room(".45:2.9").lino()
```

### Organ stab

```js open
setcpm(132/4)
const hit = "~ ~ 1 ~ ~ .89 ~!4 1 ~ ~ .89 ~ ~"
stab: note("<[[f3,ab3,c4,eb4]@13 [eb3,g3,bb3,d4]@3] [[db3,f3,ab3,c4]@8 [eb3,g3,bb3,d4]@8]>").struct(hit).velocity(hit)
  .s("sine").fm("2.9:2").fmdecay(.22).fmsustain(.31).clip(1.2).gain(.3).lpf(3000).lpq(0).hpf(150)
  .attack(.003).decay(.35).sustain(.12).release(.08).distort(.6).delay(.3).delayfb(.45).room(.35).swingBy(.3, 8).lino()
```

### Hoover

```js open
setcpm(134/4)
const hit = "<[1 ~!5 .86 ~!3 1 ~!5] [.86 ~!5 1 ~!4 .86 ~!4]>"
stab: stack(
  note("e4".add("<0 [0@6 -2@10]>")).spread(1),
  note("[a2,a3]".add("<0 [0@6 -2@10]>")).spread(0)
).struct(hit).velocity(hit).s("supersaw").clip(2.6).gain(.4).penv(-7).pdecay(.1).lpf(2200).lpq(1).lpenv(1).lpd(.66)
  .decay(.6).sustain(.8).release(.12).distort(1).delay(.2).delayfb(.4).room(".3:2.4").lino()
```

### Fuzz saw

```js open
setcpm(176/4)
lead: note("<[e3 ~ e3 g3 ~ e3 d3@2] [e3 ~ e3 bb3 ~ a3 g3@2] [e3 ~ e3 g3 ~ e3 d3@2] [b2 ~ d3 e3 ~ e4 d4 b3]>").clip(.95)
  .s("sawtooth").lpf(3200).lpq(0).lpenv(1).lpd(.44).decay(.6).sustain(.85).release(.05).gain("[.8 .73!3]*2")
  .fuzz(.8).delay(".35:.115:.4").room(".2:1.8").lino()
```

### Fuzz pulse

```js open
setcpm(176/4)
lead: note("<[e3 ~ e3 g3 ~ e3 d3@2] [e3 ~ e3 bb3 ~ a3 g3@2] [e3 ~ e3 g3 ~ e3 d3@2] [b2 ~ d3 e3 ~ e4 d4 b3]>").clip(.95)
  .s("pulse").pw(.24).gain("[.96 .88!3]*2").superimpose(x => x.s("sawtooth").add(note(.07)).velocity(.42))
  .lpf(2600).lpq(3).lpenv(1.4).lpd(.35).decay(.6).sustain(.8).release(.05).fuzz(.45).delay(".35:.115:.4").room(".2:1.8").lino()
```

### Screaming ladder

```js open
setcpm(134/4)
const hard = "<[1 0 0 1 0!4 1 0 0 1 0 0 1 0] [0 0 0 1 0!4 1 0 0 1 0!4]>"
lead: note("a3 a3 a4 a3 c4 a3 a3 g4 a3 a4 a3 g3 a3 c4 g4 a4").s("sawtooth").clip("1.7 .8 .8".fast(16/3))
  .ftype("ladder").drive(.7).lpf(900).lpq(28).lpenv(hard.range(1.5, 2.5)).lpd(.29)
  .decay(.5).sustain(.7).release(.05).gain(hard.range(.62, .8)).distort(1.6).delay(.3).delayfb(.45).room(".2:1.9").lino()
```

### Trance lead

```js open
setcpm(138/4)
lead: note("<[a4 c5 e5 a5 e5 c5 a4 e5] [a4 c5 f5 a5 f5 c5 a4 f5] [g4 c5 e5 g5 e5 c5 g4 e5] [g4 b4 d5 g5 d5 b4 g4 d5]>")
  .s("supersaw").spread(.9).clip(.85).gain("[.8 .73!3]*2").lpf(4200).lpq(0).lpenv(.8).lpd(.44).hpf("300:0")
  .decay(.5).sustain(.6).release(.1).delay(.45).room(".4:2.7").lino()
```

### FM lead

```js open
setcpm(134/4)
lead: note("<[a3 ~ a3 c4 ~ a3 g3@2] [a3 ~ a3 eb4 ~ d4 c4@2] [a3 ~ a3 c4 ~ a3 g3@2] [e3 ~ g3 a3 ~ a4 g4 e4]>").clip(.95)
  .s("sine").fm("5.5:.5").fmdecay(.12).fmsustain(.3).gain("[.8 .73!3]*2").lpf(3800).lpq(1).lpenv(.8).lpd(.44)
  .decay(.5).sustain(.8).release(.05).distort(2).delay(.3).delayfb(.45).room(".25:1.9").lino()
```
