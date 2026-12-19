# Which Strudel sounds and controls matter most

Research for [issue #4](https://github.com/spippoli/strudelino/issues/4), done on 2026-12-19 against Strudel commit [`226316f`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e). This file reports findings. Deciding what to support belongs to later tickets.

Labels: **[read]** seen in the source, **[counted]** produced by the counting script, **[docs claim]** stated in documentation or code comments and not checked against the code. **Inference** marks our own reading.

## Summary

- A small set covers most use. After the sound name and pitch, the most common controls are `gain`, `lpf`, `room`, `clip`, `release`, `delay`, `attack`, `sustain`, `decay`, `hpf`, `velocity` and `pan`. [counted]
- `sawtooth`, `supersaw` and `triangle` are the main synth sounds, followed by `square` and `sine`. `triangle` is also the default when no sound is named. [counted] [read]
- `bd`, `hh`, `sd` and `cp` are the main drum names, then `oh`, `cr`, `rd`, the toms and `rim`. In Strudel these names are samples. Only `sbd` and `goabd` are synthesised drums. [counted] [read]
- FM controls are rare: `fm` appears in 7 of 214 patterns. `crush`, `coarse` and `djf` appear in none. [counted]
- 119 of 214 patterns use `gm_*` soundfonts, which are sample-based. An Engine set without samples needs an answer for those names. [counted]
- Every event is a new voice. There is no mono mode, glide or note stealing by pitch. The limit is 128 voices. In Strudel's 31 test tunes the median peak is 5 overlapping events, or 7 with release. [read] [counted]
- The documentation disagrees with the code in places that affect sound, notably the `gain` curve and `lpq` units. See [Ambiguities](#ambiguities).

## Ranked controls

**Share** is the average of three percentages: the share of patterns using the control in group S, in E and in O. This stops the largest collection from deciding the ranking. "Patterns" gives the raw numbers, out of 35 / 104 / 75. "Collections" is out of 21.

- **S**: shipped with Strudel
- **E**: eefano's collection, one author
- **O**: 19 other public repositories

All counts are [counted]. Units, defaults, curves and scope are [read], except where marked "(docs)", which is a [docs claim]. "Literals" are the 10th percentile, median and 90th percentile of the numbers written directly in the code. They are a guide to typical values, not to what is heard.

| # | Control (aliases) | Share | Patterns S / E / O | Collections | Literals p10 / median / p90 | Unit | Range | Default | Curve | Scope |
|--:|---|--:|---|--:|---|---|---|---|---|---|
| 1 | `s` (sound) | 88% | 25 / 98 / 73 | 20 | – | name | any registered sound | `triangle` | – | per note |
| 2 | `gain` | 76% | 22 / 96 / 54 | 19 | 0.14 / 0.5 / 1 | linear factor | ≥ 0, not clamped | 0.8 | linear in code (docs say "exponential") | per note |
| 3 | `note` | 71% | 25 / 67 / 58 | 16 | – | MIDI number or name | – | 36 (C2) | equal temperament, A4 = 69 = 440 Hz | per note |
| 4 | `cutoff` (lpf, lp, ctf) | 59% | 17 / 62 / 52 | 17 | 220 / 1000 / 5000 | Hz | 0–20000 (docs) | off | static; its envelope is exponential | per note |
| 5 | `room` | 59% | 13 / 84 / 44 | 19 | 0.2 / 0.5 / 1.5 | send level | > 0, not clamped | off | linear | level per note, reverb shared |
| 6 | `clip` (legato) | 46% | 17 / 72 / 16 | 11 | 0.4 / 0.98 / 1.4 | × event length | ≥ 0 | 1 (none) | linear | per note |
| 7 | `release` (rel) | 46% | 6 / 63 / 45 | 14 | 0.02 / 0.2 / 2 | seconds | min 0.01 | 0.01 | linear fade | per note |
| 8 | `n` | 43% | 10 / 66 / 28 | 14 | – | index or scale degree | – | none | – | per note |
| 9 | `delay` | 36% | 16 / 19 / 34 | 16 | 0.1 / 0.36 / 0.9 | send level | 0–1 (docs) | 0 (off) | linear | level per note, delay shared |
| 10 | `attack` (att) | 35% | 3 / 38 / 45 | 15 | 0.01 / 0.05 / 0.8 | seconds | min 0.001 | 0.001 | linear | per note |
| 11 | `sustain` (sus) | 33% | 11 / 15 / 40 | 15 | 0 / 0.6 / 1.5 | level | 0–1, capped at 1 | 0.6 (see rule below) | linear | per note |
| 12 | `decay` (dec) | 32% | 11 / 13 / 40 | 16 | 0.03 / 0.2 / 1.2 | seconds | min 0.001 | 0.05 | linear | per note |
| 13 | `bank` | 28% | 5 / 40 / 23 | 13 | – | name prefix | – | none | – | per note, sample naming only |
| 14 | `speed` | 24% | 9 / 28 / 15 | 9 | 0.5 / 0.97 / 1.5 | × playback rate | negative = reversed | 1 | – | per note, **samples only** |
| 15 | `delaytime` (delayt, dt) | 22% | 9 / 18 / 18 | 10 | 0.125 / 0.333 / 0.6 | seconds | 0–1 | 3/16 of a cycle | – | shared, per orbit |
| 16 | `delayfeedback` (delayfb, dfb) | 22% | 7 / 18 / 22 | 12 | 0.1 / 0.3 / 0.7 | factor | clamped 0–0.98 | 0.5 | linear | shared, per orbit |
| 17 | `hcutoff` (hpf, hp) | 21% | 0 / 38 / 20 | 9 | 200 / 645 / 7000 | Hz | 0–20000 (docs) | off | as `cutoff` | per note |
| 18 | `velocity` (vel) | 21% | 2 / 43 / 12 | 4 | 0.1 / 0.5 / 1 | linear factor | 0–1 (docs), not clamped | 1 | multiplies `gain` | per note |
| 19 | `pan` | 17% | 1 / 32 / 14 | 10 | 0.3 / 0.51 / 0.7 | position | 0 left – 1 right | centre (off) | equal-power | per note |
| 20 | `lpenv` (lpe) | 14% | 9 / 7 / 8 | 7 | -4 / 1 / 4 | octaves | any, negative inverts | off; 1 if another `lp*` envelope control is set | exponential | per note |
| 21 | `lpattack` (lpa) | 14% | 9 / 6 / 8 | 4 | 0 / 0.05 / 0.5 | seconds | min 0.001 | 0.005 | exponential | per note |
| 22 | `resonance` (lpq) | 13% | 8 / 1 / 12 | 7 | 2 / 6 / 14 | dB of Q (see below) | 0–50 (docs) | 1 | – | per note |
| 23 | `roomsize` (size, sz, rsize) | 13% | 2 / 22 / 9 | 8 | 0.8 / 1.5 / 4 | seconds to −60 dB | 0–10 (docs) | 2 | exponential decay | shared, per orbit |
| 24 | `orbit` (o) | 12% | 2 / 2 / 21 | 10 | – | bus id | – | 1 | – | routing, per note |
| 25 | `distort` (dist) | 12% | 0 / 9 / 20 | 8 | 0.35 / 1.3 / 5 | drive amount | 0–10 useful (docs) | off | k = e^x − 1 into a waveshaper | per note |
| 26 | `postgain` | 11% | 1 / 5 / 18 | 5 | 0.5 / 0.9 / 1.7 | linear factor | ≥ 0 | 1 | linear | per note |
| 27 | `distortvol` (distvol) | 8% | 0 / 8 / 13 | 6 | – | linear factor | clamped 0.001–1 | 1 | linear | per note |
| 28 | `vib` (vibrato, v) | 8% | 2 / 16 / 2 | 4 | 0.1 / 5 / 10 | Hz | > 0 | off | sine | per note |
| 29 | `vibmod` (vmod) | 8% | 2 / 16 / 2 | 4 | 0.09 / 0.1 / 0.4 | semitones | – | 0.5 | sine, symmetric | per note |
| 30 | `penv` | 8% | 0 / 17 / 5 | 3 | -14 / 0.4 / 24 | semitones | any | off; 1 if another `p*` envelope control is set | linear; exponential with `pcurve(1)` | per note |
| 31 | `duckorbit` (duck) | 7% | 0 / 0 / 16 | 4 | – | orbit id | – | off | – | acts on a whole orbit |
| 32 | `shape` | 7% | 5 / 1 / 4 | 6 | 0.22 / 0.4 / 0.6 | drive amount | 0–1 | off | k = 2x / (1 − x) | per note |
| 33 | `pattack` (patt) | 6% | 0 / 16 / 3 | 4 | 0.07 / 0.5 / 1000 | seconds | min 0.001 | 0.2 if only `penv` is set | as `penv` | per note |
| 34 | `lpdecay` (lpd) | 5% | 2 / 4 / 5 | 5 | 0.1 / 0.259 / 0.9 | seconds | min 0.001 | 0.14 | exponential | per note |
| 35 | `unison` | 5% | 0 / 0 / 12 | 1 | 1 / 4 / 10 | oscillators | clamped 1–100 | 5 | – | per note, `supersaw` only |
| 36 | `octave` (oct) | 4% | 0 / 0 / 10 | 1 | -2 / 1 / 2 | octaves added | any | 0 | ×2 per step | per note |
| 37 | `duckattack` (duckatt, datt) | 4% | 0 / 0 / 10 | 4 | 0.01 / 0.1 / 0.25 | seconds | min 0.002 | 0.1 | exponential | acts on a whole orbit |
| 38 | `bandf` (bpf, bp) | 4% | 1 / 0 / 6 | 5 | 100 / 600 / 945 | Hz | 0–20000 | off | as `cutoff` | per note |
| 39 | `lpsustain` (lps) | 3% | 1 / 2 / 4 | 4 | – | level | 0–1, capped at 1 | 0 (see rule below) | exponential | per note |
| 40 | `fmi` (fm, fm1) | 3% | 1 / 2 / 4 | 5 | – | modulation index | ≥ 0 | off | deviation = index × modulator Hz | per note |
| 41 | `detune` (det) | 3% | 0 / 2 / 6 | 4 | – | semitones, total spread | ≥ 0 | 0.18 | ×2^(1/12) per step | per note, `supersaw` only |
| 42 | `cut` | 2% | 1 / 2 / 2 | 4 | – | group id | – | off | 10 ms fade of the previous sound | per group, **samples only** |
| 43 | `phaserrate` (phaser, ph) | 2% | 1 / 0 / 3 | 3 | – | Hz | – | off | triangle LFO on a notch | per note (docs say global) |
| 44 | `dry` | 2% | 0 / 0 / 5 | 1 | – | linear factor | 0–1 (docs) | 1 | linear | per note |

Rows left out because they are not sound controls on the Device: `chord`, `dictionary`, `anchor` and `mode` (choose notes before the event is sent), `color` (display), and `begin`/`end` (samples, 6 and 7 patterns).

**Below the table**, patterns out of 214 [counted]: `duckdepth` 5, `lprelease` 5, `hpq` 4, `compressor` 4, `fmh` 3, `noise` 3, `tremolodepth` 3, `tremolosync` 2, `tremolo` 2, `vowel` 2, `ftype` 2, `fmdecay` 2, `fmwave` 2, `hpenv` 2, `bpq` 2, `roomlp` 2, `roomdim` 1, `pw` 1, `pcurve` 1, `pdecay` 1. None: `crush`, `coarse`, `djf`, `fmattack`, `fmsustain`, `roomfade`, `pwrate`, `pwsweep`, `spread`, `lprate`, `lpsync`, `lpdepth`, `drive`, `partials`.

### How the counts handle aliases and shorthand

- `adsr`, `ad`, `ds` and `ar` count as their separate envelope controls. `ds` means decay:sustain, even though it is also listed as an alias of `delaysync`; the later definition wins. [read: [controls.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/core/controls.mjs#L3200)]
- Colon values count for each control they set: `lpf("500:8")` sets cutoff and resonance, then `lpenv`. `delay("a:b:c")` sets level, time and feedback. `room("a:b")` sets level and size. `distort("a:b:c")` sets amount, volume and type. [read: [controls.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/core/controls.mjs#L1525)] 18 patterns use colon values on such controls. [counted]
- `diode`, `soft`, `fold` and the other shaper names are shorthand for `distort` with a type. They count as `distort`. [read: [controls.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/core/controls.mjs#L4171)]

## Details behind the table

### Amplitude envelope

[read: [`getADSRValues`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/helpers.mjs#L182), [`getParamADSR`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/helpers.mjs#L55), [synth.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/synth.mjs#L27)]

- Synth default when none of the four controls is set: attack 0.001 s, decay 0.05 s, sustain 0.6, release 0.01 s.
- **Setting any one of them drops all four defaults.** Missing attack and decay become 0.001 s, and missing release becomes 0.01 s. Missing sustain becomes 1, unless decay is set, when it becomes 0.001.
  - `release(0.2)` alone therefore raises sustain from 0.6 to 1.
  - `decay(0.2)` alone gives a pluck that falls to near silence.
- Ramps are linear for amplitude and exponential for filter frequency.
- If the event ends during attack or decay, release starts from the level reached.

### Filters

[read: [`createFilter`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/helpers.mjs#L234), [superdough.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/superdough.mjs#L675)]

- `ftype` selects `12db` (0, default: one biquad), `ladder` (1) or `24db` (2: two identical biquads). `ladder` applies to the low-pass only; a high-pass or band-pass then stays a single biquad.
- The envelope moves between `cutoff` and `cutoff × 2^lpenv`, clamped to 0–20000 Hz. A negative `lpenv` runs it backwards. `fanchor` (default 0) shifts the range.
- With only `lpenv` set, the filter envelope is 0.005 / 0.14 / 0 / 0.1. Setting any filter ADSR control triggers the same default-dropping rule as above.
- `resonance` goes directly to the Web Audio `Q`. For low-pass and high-pass, [the Web Audio specification](https://www.w3.org/TR/webaudio-1.1/#filters-characteristics) treats `Q` as **decibels**; for band-pass it is a plain ratio. The ladder instead uses feedback `min(8, 0.13 × q)`.

### Pitch, vibrato and FM

[read: [helpers.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/helpers.mjs#L341)]

- `penv` alone starts `penv` semitones **below** the note and rises to it in 0.2 s. `pdecay` with `penv` starts **above** it and falls. The anchor follows `psustain` unless `panchor` is set.
- `vib` is a sine. `vibmod` is the deviation each way in semitones.
- `fm` is frequency modulation, not phase modulation. Peak deviation in Hz is `fm × fmh × note frequency`. The modulator is a sine by default and `fmh` defaults to 1. Up to 8 operators can be connected freely.
- Without an FM envelope control, depth is constant. With one, the curve is exponential unless `fmenv("lin")` is set.

### Distortion

[read: [worklets.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/worklets.mjs#L438), [helpers.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/helpers.mjs#L575)]

- `distort` uses `(1 + k)x / (1 + k|x|)` by default, with eight other shapes selectable.
- `shape` uses the same formula with a different `k`. The docs mark it deprecated. [docs claim]
- Both come after gain and filters, so `gain` changes the amount of distortion.

### Order of processing

Sound and envelope → `gain × velocity` → low-pass → high-pass → band-pass → vowel → `coarse` → `crush` → `shape` → `distort` → tremolo → compressor → `pan` → phaser → `postgain` → sends to delay and reverb. [read: [superdough.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/superdough.mjs#L600)] The order in the pattern code has no effect. [docs claim: [effects](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/website/src/pages/learn/effects.mdx)]

## Sounds

### Synth sounds: no samples needed

Patterns S / E / O, and the number of collections out of 21. [counted]

| Sound | Patterns | Collections | Notes [read] |
|---|---|--:|---|
| `sawtooth`, `saw` | 13 / 15 / 21 | 13 | peak 0.3 before `gain` |
| `supersaw` | 0 / 13 / 24 | 8 | 5 saws by default, 0.18 semitone total spread, stereo `spread` 0.6, random start phase, level scaled by 1/√voices |
| `triangle`, `tri` | 2 / 23 / 6 | 6 | also the default: 17 more patterns have notes and no sound name |
| `square`, `sqr` | 4 / 8 / 9 | 7 | peak 0.3 |
| `sine`, `sin` | 0 / 5 / 11 | 7 | peak 0.3 |
| `pulse` | 0 / 6 / 1 | 2 | `pw` default 0.5; **not** reduced to 0.3, so louder than `square` |
| `white`, `pink`, `brown`, `crackle` | 0 / 2 / 7 | – | summed over names; `white` leads with 5 |
| ZZFX (`z_*`) | 0 / 1 / 3 | 4 | separate small synth with its own controls |
| `sbd` (synth kick) | 0 / 0 / 1 | 1 | see drums |
| `bytebeat` | 0 / 0 / 1 | 1 | |
| `user`, `blue`, `goabd`, `one`, `bus` | none | 0 | |

Source: [synth.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/synth.mjs#L41).

### Sample-based sounds: no match without samples

| Family | Patterns S / E / O | Notes |
|---|---|---|
| Drum names | 18 / 61 / 60 | next section |
| `gm_*` soundfonts | 2 / 76 / 41 | most used: electric bass (finger), oboe, overdriven guitar, acoustic bass, jazz guitar |
| `piano` | 1 / 4 / 9 | named directly; `.piano()` is a separate shortcut, found in 21 patterns |
| Wavetables `wt_*` | 0 / 0 / 4 | loaded like samples |
| Other sample names | 14 / 25 / 18 | mostly different in every pattern |

All [counted]. A pattern can appear in several rows.

### Drum names

Patterns S / E / O, plus the 466 distinct grids in Strudel's [`drum_patterns.mjs`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/website/src/repl/drum_patterns.mjs). "Machines" is how many of the 71 drum machines in Strudel's default sample map have the name. [counted] Meanings come from the [samples page](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/website/src/pages/learn/samples.mdx). [docs claim]

| Name | Meaning | Patterns | Grids | Machines |
|---|---|---|--:|--:|
| `bd` | bass drum | 16 / 50 / 54 | 441 | 69 |
| `hh` | closed hi-hat | 14 / 36 / 38 | 351 | 58 |
| `sd` | snare | 10 / 43 / 32 | 416 | 65 |
| `cp` | clap | 4 / 7 / 20 | 21 | 41 |
| `oh` | open hi-hat | 0 / 22 / 8 | 107 | 57 |
| `cr` | crash | 0 / 22 / 3 | 0 | 42 |
| `rd` | ride | 1 / 16 / 2 | 0 | 32 |
| `lt` | low tom | 1 / 11 / 3 | 56 | 45 |
| `mt` | mid tom | 1 / 11 / 0 | 64 | 37 |
| `rim` | rimshot | 2 / 4 / 6 | 47 | 38 |
| `ht` | high tom | 1 / 5 / 2 | 31 | 48 |
| `sh` | shaker | 0 / 0 / 4 | 4 | 27 |
| `cb` | cowbell | 0 / 2 / 1 | 15 | 34 |
| `perc`, `misc`, `tb`, `fx` | other, tambourine, effects | 3 or fewer each | 0 | 39, 21, 25, 4 |

What a pattern expects from a drum name:

- `bank("RolandTR909")` only adds a prefix: the sound becomes `RolandTR909_bd`. [read: [superdough.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/superdough.mjs#L549)] 68 of 214 patterns use `bank`. The TR-909 is the most common (12, plus 4 as `tr909`), then the Linn 9000 (11). [counted] Dropping the prefix would keep such patterns playing, with a different character. *Inference.*
- `bd:3` or `n(3)` picks a variant and wraps around when too high. [read: [util.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/util.mjs)]
- `note` repitches a sample relative to MIDI 36, and `speed` multiplies the rate. [read: [util.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/util.mjs)]
- A drum sample plays to its end regardless of event length, unless `clip`, `loop` or `release` is set. [read: [sampler.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/sampler.mjs#L342)]
- The default sample envelope is flat, with sustain 1. [read: [sampler.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/sampler.mjs#L292)]
- `cut` lets a closed hat stop an open one. It works on samples only and is never automatic. [read: [sampler.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/sampler.mjs#L369)]

Strudel's own synthesised kicks are possible references [read: [synth.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/synth.mjs#L85)]:

- `sbd`: triangle through saturation plus a short brown-noise click. Default note 29, `decay` 0.5 s, `penv` 36 semitones, `pdecay` 0.5 s. It ignores attack, sustain and release.
- `goabd`: sine with a custom pitch curve. Default note 24, `penv` 84, `pdecay` 1 s, plus `hold` 0.2 s and `decay` 0.25 s.

## Voices and time

### Polyphony

- Each event starts its own voice, and chords are several events. The default limit is 128. Past it, the oldest voice is faded over about 0.25 s. [read: [superdough.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/superdough.mjs#L535)]
- The limit counts events, not oscillators: one `supersaw` event is 5 oscillators by default. [read]
- Measured on the 31 tunes in Strudel's [test snapshot](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/test/__snapshots__/tunes.test.mjs.snap), which lists the events each tune produces [counted]:

| Peak events at once | Median | Tunes at 8 or fewer | Tunes at 16 or fewer | Highest |
|---|--:|--:|--:|--:|
| Event lengths only | 5 | 24 of 31 | 29 of 31 | 24 |
| With `release` added | 7 | 19 of 31 | 28 of 31 | 32 |
| Starting at the same instant | 4 | 29 of 31 | 31 of 31 | 15 |

These figures add drums, synths and sampled instruments together. They assume Strudel's default tempo of 0.5 cycles per second and ignore the natural length of drum samples, so drum overlap is understated. Many tunes are snapshotted for one cycle only.

### Note length, release and overlaps

- Event length in seconds is `(event length in cycles × clip) ÷ cycles per second`. A numeric `duration` control replaces the event length, in cycles. [read: [hap.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/pattern/hap.mjs), [webaudio.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/webaudio/webaudio.mjs)]
- Release begins at the end of that length and adds to it. [read]
- The length is known when the note starts, so Strudel never sends a separate note-off to its own synths. [read]
- `clip` above 1 makes notes overlap. Overlapping notes, even at the same pitch, sound independently. Nothing is retriggered, tied or glided. [read]
- `slide` is registered as a control, but only ZZFX uses it in Strudel's synths. [docs claim: [synths](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/website/src/pages/learn/synths.mdx)]
- Controls are sampled once, at the start of each event. `lpf(sine.range(200, 2000))` gives each note a fixed cutoff. Movement inside a note comes only from envelopes, LFOs and vibrato. [docs claim: [effects](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/website/src/pages/learn/effects.mdx); consistent with the code read]

### Orbit

- An orbit owns one delay, one reverb, one `djf` filter and the gain that `duck` moves. The default is orbit 1 for everything. [read: [superdoughoutput.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/superdoughoutput.mjs)]
- `delay` and `room` are send levels per event. `delaytime`, `delayfeedback` and the `room*` settings belong to the orbit, and the latest event wins. [read]
- An orbit is an effects bus, not an instrument: different sounds can share one. 25 of 214 patterns set `orbit`. [counted] Mapping an orbit to a Part would therefore change its meaning. *Inference.*
- Reverb is a convolution with generated noise: −60 dB time `roomsize` (default 2 s), fade-in 0.1 s, low-pass moving from 15000 to 1000 Hz. Changing these settings rebuilds it. [read: [reverb.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/reverb.mjs#L28)]
- The delay line is created without a maximum length, so it is limited to [the Web Audio default of 1 s](https://www.w3.org/TR/webaudio-1.1/#DelayNode). [read: [feedbackdelay.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/feedbackdelay.mjs#L4)]

## Ambiguities

1. **`gain` curve.** The docs say it is exponential; the code multiplies linearly. Users can also replace the curve with `setGainCurve`. [read: [superdough.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/superdough.mjs#L71)]
2. **`gain` above 1.** Strudel accepts it and does not clamp. Stock `.midi()` sends `gain × velocity` and throws an error above 1. Its default velocity is 0.9. [read: [midi.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/midi/midi.mjs#L397)]
3. **`lpq` units.** The docs call it a "resonance factor between 0 and 50". In effect it is decibels for the default filter and something else for `ladder`.
4. **`n` has several meanings.** It is a scale degree before `.scale()`, which turns it into `note`, and a variant number for samples. On basic waveforms it sets the **number of harmonics**, and on `supersaw` it sets detune. [read: [synth.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/synth.mjs#L588)] So `n("0 3").s("sawtooth")` without a scale does not play a melody.
5. **Missing pitch.** Synths default to MIDI 36, `sbd` to 29, `goabd` to 24. Note 0 is also treated as missing. A name without an octave means octave 3, with `c3` = MIDI 48. [read: [helpers.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/helpers.mjs#L607)]
6. **`delaytime` default** depends on tempo (3/16 of a cycle), while an explicit value is in seconds. [read]
7. **Phaser scope.** The docs list it under global effects; the code builds one per event. [read: [superdough.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/superdough.mjs#L865)]
8. **`octave`** is documented as setting the default octave. The code adds it to the pitch, so `octave(1)` is one octave up. [read: [helpers.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/helpers.mjs#L607)]
9. **Relative loudness.** Basic waveforms peak at 0.3, `pulse` and samples at 1, and `goabd` at 0.5, all before `gain`. [read]
10. **`setMaxPolyphony()` without a number** yields "not a number" instead of 128, which disables the limit. [read: [superdough.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/superdough.mjs#L51)]

## Method and limits

**Corpus**: 214 patterns, 21 collections, about 11,000 lines. [counted]

| Group | Patterns | Content |
|---|--:|---|
| S | 35 | 31 tunes in [`tunes.mjs`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/website/src/repl/tunes.mjs) and 4 in [`examples.mjs`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/website/src/examples.mjs) |
| E | 104 | one author's collection |
| O | 75 | 19 small repositories |

Counted separately, outside the ranking: 466 drum grids, and 436 snippets from the English documentation. The snippets exist to teach individual controls, so their frequencies reflect the docs, not use.

**Counting**: a Python script read the files as text and never ran them. It took control names and aliases from `controls.mjs`, removed comments, then looked for calls to those names. A control counts once per pattern. Exact duplicates were removed. As a check, separate text searches on six controls in group E gave the same counts for five and differed by one for `clip`.

**Known gaps in the counting**

- Values set through JavaScript variables count as use of the control, but their numbers are not in "Literals".
- Sound names held in variables, and controls set through object literals or an author's own helper functions, are missed.
- Muted pattern lines are counted.
- Counts say which controls occur in a pattern, not which sound they apply to.

**Bias**

- Shipped tunes are demonstrations, not a random sample of use.
- Group E is one person's style, and 76 of its 104 patterns use soundfonts. A few rows come largely from it: `vib`, `penv` and `pattack`.
- `unison` and `octave` each come from a single collection.
- Group O was found through GitHub search, so it favours people who publish on GitHub. Some of those patterns may be machine-written. One collection whose README describes an AI workflow was left out, as was one tutorial.

**Not established**

- What people actually play on strudel.cc: the site's shared patterns were not sampled.
- Which controls people combine with synthesised drums, since almost all drums in the corpus are samples.
- Whether the live site runs exactly the commit read here.
- Anything by ear: no audio was rendered or compared.

**External collections** (patterns counted, linked at the version read):

- [eefano/strudel-songs-collection](https://github.com/eefano/strudel-songs-collection/tree/36f4b70b13a31eac54cf54386a9c678ac8711238): 104
- [Mariaareadne1/maria-live-codes](https://github.com/Mariaareadne1/maria-live-codes/tree/3707e6678db663241cfa8ba0bf76af4d51c64912): 4
- [MrThinkins/random-strudel-songs](https://github.com/MrThinkins/random-strudel-songs/tree/0e1484c3db9b7d2ef6f8a651c177334c4e3993a5): 1
- [Nitorac/strudel-songs](https://github.com/Nitorac/strudel-songs/tree/bd53539865d8d07d731c776a38862ddfde5c374f): 1
- [Trithir/StrudelSongs](https://github.com/Trithir/StrudelSongs/tree/146060273cb87d9ffbf628a29c7b01f3455ef40c): 3
- [arachnewren/StrudelSongs](https://github.com/arachnewren/StrudelSongs/tree/dda6d3b582848dc5294879b27be972cbaa9165f1): 1
- [cyriux/strudel-live-coding](https://github.com/cyriux/strudel-live-coding/tree/610cf73735f21db481164f21e1c6c1a525cf9df2): 1
- [dissonancefm/Strudel-Open-Songs](https://github.com/dissonancefm/Strudel-Open-Songs/tree/9724db0a73a6d700e027f525253fb39e9a479f29): 8
- [edisonabdiel/Strudel_Sounds](https://github.com/edisonabdiel/Strudel_Sounds/tree/554d33ebb749515d46abfeea4d3ecde83ca40eee): 3
- [emrexdeger/strudelPatterns](https://github.com/emrexdeger/strudelPatterns/tree/dc9287abfac3fdf8c1b85b9c457f3b7c42a34b1a): 4
- [nicholeyucode/strudel](https://github.com/nicholeyucode/strudel/tree/c73fce70fc9076542be79a77b0692fdb983aef26): 16
- [nicolagulmini/strudel_songs](https://github.com/nicolagulmini/strudel_songs/tree/763f489d0700e161b8757c91118a14a3ae7c9e61): 2
- [oscarbyrne/strudel-patterns](https://github.com/oscarbyrne/strudel-patterns/tree/9987579e240507f521cff131a26f4af5bc92090d): 1
- [pblanc5/strudel-songs](https://github.com/pblanc5/strudel-songs/tree/adf015c2d7197b500d12b8956bf331ca8294b1fa): 1
- [ptownlyn/strudel-patterns](https://github.com/ptownlyn/strudel-patterns/tree/cef101fac3c34c9c67bcc2684a2435cd1e933c03): 1
- [rennokki/strudel-experimental-songs](https://github.com/rennokki/strudel-experimental-songs/tree/ef38f2d4c3fe4554425b0d850b67e7064961ceb6): 6
- [shafsthegoat/StrudelSongs](https://github.com/shafsthegoat/StrudelSongs/tree/bca3b87644e006b7be9e5d897f84a25eef0c8e80): 1
- [sonarlunatic/strudel-patterns](https://github.com/sonarlunatic/strudel-patterns/tree/22ccd70ce193c4b404e018586341d259a1e2277c): 3
- [warsang/StrudelSongs](https://github.com/warsang/StrudelSongs/tree/f70743bee9617d5bf6e745a57c6c46fe095e2430): 1
- [y4k/strudel-patterns](https://github.com/y4k/strudel-patterns/tree/77781a3190a7915b49158617c9223f06395ce718): 17

## Suggestions for later tickets

Recommendations, not decisions.

- **Start with** `note`, `gain`, `velocity`, `postgain`, `clip`, ADSR, `lpf` with `lpq` and its envelope, `hpf`, `pan`, `delay` and `room` with their settings, and `distort`/`shape`. Add `penv`, `vib` and `fm` as cheap extras per voice.
- **Match the envelope rule exactly.** It changes the sound of very common code such as `.release(0.2)`.
- **Cover eleven drum names first**: `bd sd hh oh cp rim lt mt ht cr rd`. Ignore `bank` gracefully and let `oh` and `hh` share a `cut` group.
- **Give `gm_*` names a defined result**, even if it is a clear message or a fallback sound.
- **Send the note length with the note.** Strudel already knows it, and this avoids depending on note-offs.
