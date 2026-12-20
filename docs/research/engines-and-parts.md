# Engines, polyphony and Parts

Research for [issue #9](https://github.com/spippoli/strudelino/issues/9), done on 2026-12-20. It prepares a decision. It does not take one.

Labels: **[measured]** on the FM-1 in [#8](https://github.com/spippoli/strudelino/issues/8), **[simulated]** by the scripts here, **[read]** in source, **[assumed]** our guess. Nothing here ran on an FM-1, and nothing was judged by ear.

**Update, 2026-12-20.** Drums and FM are now measured on the FM-1: 1.3 to 4.9 % a drum, 6.4 to 7.4 % a filtered FM voice ([figures](https://github.com/spippoli/strudelino/tree/prototype/drum-fm-cost/prototypes/drum-fm-cost)). `sim.py` uses them. The tables below were made before, with guesses. With measured costs, the budget by cost with mono supersaws cuts held notes in 0.7 / 0.0 / 7.9 % of cases on one core (published synth patterns, ours sparse, ours dense) and 0.1 / 0.0 / 0.2 % on two. The recommendations do not change.

## Summary

- **Share the voices and budget them by cost.** It is the only policy tested that stays under the load ceiling and still keeps most notes. Fixed voices per Part lose many more held notes. [simulated]
- **One core is enough for sparse music, not for dense music.** With mono supersaws, our four sparse genre patterns lose no held note. Our four dense ones lose 10 %. Two cores bring that to 0.3 %. [simulated]
- **Steal released voices first, the quietest first. Then take the oldest voice of the Part that uses most.** Stealing from the same Part first was among the worst rules. [simulated]
- **Four synth Parts plus drums cover about 90 % of the patterns.** Two lines that share a Part lose little if every note carries its own settings. [simulated, inference]
- **Only 45 of 201 published patterns use nothing but sounds we plan.** A fallback for `gm_*` and piano adds 103. The other 53 also use samples we cannot replace. [simulated]
- The corpus represents our genres poorly, so eight patterns of our own were added. They are marked as ours everywhere.

## Method

1. [`corpus.py`](engines-and-parts/corpus.py) takes the 214 patterns of [#4](https://github.com/spippoli/strudelino/issues/4) and runs each through Strudel itself, without sound, for 64 cycles. Strudel is at commit `226316f`, which was still the head of the repository on 2026-12-20.
2. [`sim.py`](engines-and-parts/sim.py) turns events into voices with envelope and release, gives each a cost, and plays them on a model of the Device.

201 of 214 patterns ran. Of the 13 others, six are Tidal code, one is an audio file, and the rest use something the script does not provide or give no events. 193 have at least one sound the Device could play, and the tables use those. The scripts of #4 were not in the repository, so the selection was written again from them.

**Check against #4**: over the same cycles as Strudel's own test, the 31 tunes give a median peak of 5 events, or 7 with release, with 19 tunes at 8 or fewer and 29 at 16 or fewer. #4 found 5, 7, 19 and 28. Over 64 cycles the medians rise to 6 and 9, because most test snapshots are only one cycle long.

### Costs used, in % of one core

| Voice | Cost | Source |
|---|--:|---|
| One saw | 5.8 | [measured] |
| Square, pulse (two saws) | 6.8 | [measured], less the 0.4 noted in #8 |
| Sine, triangle, noise | 5.8 | [assumed] not above one saw |
| Supersaw, mono / stereo | 11.7 / 17.5 | [measured] with 7 saws. Strudel's default is 5 |
| Ladder filter | +0.6 | [measured] |
| `gm_*` or piano played by a fallback | 6.8 | [assumed] |
| One drum | 2, **5**, 10 | [assumed] range |
| FM | 4, **8**, 14 | [assumed] range |
| Fixed: idle, delay and reverb, one fuzz, three more down-sampled channels | 12.8 | [measured] parts, [assumed] sum |

Not counted: high-pass filter, vibrato, pan and distortion per note.

### Load ceiling: 75 %

#8 recorded cleanly over USB up to 82 % load. Nothing was late below 97 %, but USB was not checked there. 75 % leaves 7 points for what is not counted above. This gives 62 % of a core for voices on one core, and 137 % on two. The results with 65 % and 82 % are below.

### Choices in the model

- A voice ends when Strudel's linear release ends. The benchmark of #8 used an exponential release that takes about twice as long to fall by 60 dB. [read: `dsp.c`, `coefs()` on `prototype/voice-cost`]
- A voice that has decayed to silence is given back, even if its note is still held.
- Each drum name has one voice: a new `bd` replaces the last one. Drum lengths are guesses, from 0.06 s (`rim`) to 1.2 s (`cr`).
- "Held" means stolen before the end of its note. For a drum, that is the first 30 % of its length.
- Percentages are over all notes of a group, so long and busy patterns weigh more. The column that counts patterns does not have this bias.

## How well the corpus represents our genres

| Looks like, assuming 4 beats a cycle | Published patterns |
|---|--:|
| Techno or trance: kick on all four beats, 120 to 150 BPM | 11 |
| 2-step: broken kick, backbeat, 125 to 140 BPM | 2 |
| Synth punk: 160 to 200 BPM with a regular kick | 1 |

Poorly: 14 of 201. The 11 come from four collections, and seven are by one author. The two in the 2-step row look like song covers by their file names ("bennington", "feel-good-inc"), so there may be no real 2-step at all. These are rough tests of kick and tempo, not of style. Most of the corpus is song covers with `gm_*` instruments.

So [`genres/`](engines-and-parts/genres) holds eight patterns **written by us**: a sparse and a dense one for each genre. The trance chords, techno line, garage and punk basses start from the reference patterns of #7. The dense ones are meant as a stress test. They show what our genres can ask for, not what people write.

Patterns are grouped as: **published** (193), **published synths** (41, with at least one synth and no `gm_*`, piano or other samples), **sparse** and **dense** (4 each, ours).

## What the patterns need [simulated]

Without any limit:

| Patterns | Supersaw | Voices at the peak: median / p90 / max | Fit one core | Fit two cores |
|---|---|--:|--:|--:|
| published | mono | 10 / 19 / 55 | 50 % | 90 % |
| published | stereo | 10 / 19 / 55 | 49 % | 89 % |
| published synths | mono | 9 / 12 / 55 | 66 % | 98 % |
| published synths | stereo | 9 / 12 / 55 | 63 % | 98 % |
| sparse (ours) | mono | 9 / 13 / 13 | 3 of 4 | 4 of 4 |
| sparse (ours) | stereo | 9 / 13 / 13 | 3 of 4 | 3 of 4 |
| dense (ours) | mono | 23 / 24 / 24 | 0 of 4 | 1 of 4 |
| dense (ours) | stereo | 23 / 24 / 24 | 0 of 4 | 1 of 4 |

## Sharing the voices [simulated]

Each cell is **notes stolen / stolen while held**, in % of notes. The last two columns are the published synth patterns that lose more than 1 % of their notes while held, and the highest load. The large pools in stereo are left out: they reach 188 and 194 % load. So is the pool of 3 on one core: on published patterns it cuts 40 % of the notes while held.

| Cores, supersaw | Policy | published | published synths | sparse | dense | Patterns hurt, of 41 | Peak load |
|---|---|--:|--:|--:|--:|--:|--:|
| 1, mono | fixed: 3 drums + 2 + 1 + 1 | 49.1 / 28.7 | 40.3 / 15.1 | 35.5 / 20.1 | 61.4 / 26.7 | 30 | 75 % |
| | pool of 5, safe for supersaws | 47.9 / 19.4 | 36.4 / 11.1 | 37.3 / 7.3 | 68.4 / 33.9 | 22 | 71 % |
| | pool of 10, right for saws | 15.9 / 3.5 | 2.9 / 0.4 | 6.1 / 0.0 | 53.5 / 6.0 | 1 | **130 %** |
| | **budget by cost** | 26.8 / 5.7 | 23.2 / 2.5 | 24.3 / 0.0 | 52.4 / 9.9 | 6 | 75 % |
| 1, stereo | fixed: 3 drums + 1 + 1 | 57.8 / 42.9 | 48.3 / 36.5 | 38.3 / 26.1 | 63.0 / 37.2 | 34 | 63 % |
| | **budget by cost** | 28.5 / 9.4 | 27.0 / 13.0 | 29.3 / 8.3 | 47.3 / 11.3 | 8 | 75 % |
| 2, mono | fixed: 4 drums + 3 + 3 + 3 | 29.8 / 13.9 | 14.8 / 4.5 | 18.9 / 8.4 | 41.0 / 7.7 | 20 | 57 % |
| | pool of 11, safe for supersaws | 13.1 / 2.7 | 1.6 / 0.4 | 3.3 / 0.0 | 50.2 / 3.6 | 1 | 71 % |
| | pool of 22, right for saws | 2.0 / 0.3 | 0.4 / 0.1 | 0.0 / 0.0 | 0.9 / 0.0 | 1 | **133 %** |
| | **budget by cost** | 3.6 / 0.4 | 0.4 / 0.1 | 0.0 / 0.0 | 21.9 / 0.3 | 1 | 74 % |
| 2, stereo | fixed: 4 drums + 2 + 2 + 2 | 40.4 / 22.0 | 28.3 / 10.4 | 24.0 / 16.9 | 49.9 / 14.6 | 25 | 61 % |
| | pool of 7, safe for supersaws | 33.3 / 9.3 | 19.8 / 2.0 | 21.0 / 1.0 | 60.6 / 18.3 | 15 | 68 % |
| | **budget by cost** | 4.5 / 0.7 | 0.4 / 0.1 | 11.6 / 0.0 | 33.8 / 1.1 | 1 | 74 % |

- The large pools lose fewest notes only because they ignore the load. They would break up the sound, so they are not an option.
- Most stolen notes are release tails. In the sparse trance pattern on one core, two notes in three lose their tail, and none is cut while held. #8 tried this kind of stealing on the Device and the user did not object.
- One published pattern ("ghostsngoblinsc64") loses 59 % of its notes while held on one core. It accounts for part of the pooled figures.

## Which voice to steal [simulated]

Mono supersaws, budget by cost. Each cell is **stolen / while held / last voice of its line**, in % of notes. The last figure means that a whole line falls silent.

| Rule | 1 core: published | 1 core: dense | 2 cores: published | 2 cores: dense |
|---|--:|--:|--:|--:|
| oldest (Strudel's own rule) | 24.1 / 7.1 / 2.3 | 42.4 / 15.1 / 6.3 | 2.6 / 0.6 / 0.1 | 8.4 / 1.5 / 0.4 |
| quietest | 14.9 / 12.5 / 3.1 | 28.2 / 26.6 / 5.3 | 1.6 / 1.4 / 0.2 | 8.0 / 8.0 / 0.3 |
| released first, oldest | 26.7 / 5.8 / 1.7 | 51.5 / 12.7 / 4.4 | 3.2 / 0.4 / 0.0 | 11.9 / 0.3 / 0.0 |
| same Part first | 27.9 / 8.5 / 2.0 | 50.6 / 25.0 / 2.9 | 3.2 / 0.6 / 0.1 | 14.7 / 2.6 / 0.0 |
| released first, quietest; then oldest | 26.9 / 5.8 / 1.7 | 52.8 / 12.7 / 4.4 | 3.6 / 0.4 / 0.0 | 21.9 / 0.3 / 0.0 |
| **released first, quietest; then the largest Part** | 26.8 / 5.7 / 0.5 | 52.4 / 9.9 / 0.0 | 3.6 / 0.4 / 0.0 | 21.9 / 0.3 / 0.0 |

- "Quietest" alone steals fewer voices, but most of them are quiet notes still being held: hats, pads and slow attacks.
- "Same Part first" takes the notes of a chord while other Parts still have tails to give.
- The last rule protects a bass or a lead that has a single voice. "Largest Part" is the one whose voices cost most in total.
- On two cores, stealing the oldest tail costs fewer steals than stealing the quietest (11.9 against 21.9 % on dense patterns), with the same held losses. The quietest tail should be harder to hear. Only listening can settle this.

## Do the unmeasured costs change the conclusions? [simulated]

Held notes stolen, in % of notes, mono supersaws, budget by cost:

| Case | 1 core: published synths | 1: sparse | 1: dense | 2 cores: published synths | 2: sparse | 2: dense |
|---|--:|--:|--:|--:|--:|--:|
| base case: drums 5 %, FM 8 % | 2.5 | 0.0 | 9.9 | 0.1 | 0.0 | 0.3 |
| drums 2 %, FM 4 % | 0.7 | 0.0 | 7.7 | 0.1 | 0.0 | 0.2 |
| drums 10 %, FM 14 % | 5.9 | 3.2 | 23.7 | 0.1 | 0.0 | 0.8 |
| every drum hit has its own voice | 7.8 | 0.0 | 11.3 | 0.1 | 0.0 | 0.3 |
| tails twice as long | 2.5 | 0.0 | 9.9 | 0.1 | 0.0 | 0.3 |
| ceiling 82 % | 0.5 | 0.0 | 8.6 | 0.0 | 0.0 | 0.1 |
| ceiling 65 % | 6.8 | 5.0 | 15.2 | 0.2 | 0.0 | 0.6 |

- **What does not change**: the budget by cost stays ahead of fixed voices per Part, and two cores are enough, over the whole range.
- **What changes**: one core is comfortable only if drums are cheap. At 10 % a drum, even sparse patterns lose held notes, and on dense ones the budget by cost is only just ahead of fixed voices (23.7 against 26.7 %), which then peak at 90 % load.
- FM hardly matters here: 3 published patterns and 1 of ours use it.

## How many Parts [simulated]

A **line** here is one `$:` line if there is one, plus sound name, orbit and the set of controls used. Counted within one cycle, taking the busiest cycle of each pattern.

| Patterns | Counted | Median | p90 | Max | At most 2 | 3 | 4 | 6 |
|---|---|--:|--:|--:|--:|--:|--:|--:|
| published | sound names, no drums | 2 | 4 | 7 | 62 % | 86 % | 93 % | 99 % |
| published | lines, no drums | 2.5 | 5 | 9 | 50 % | 78 % | 88 % | 98 % |
| published synths | lines, no drums | 2 | 4 | 6 | 63 % | 85 % | 93 % | 100 % |
| published | drum names | 3 | 4 | 6 | 34 % | 78 % | 92 % | 100 % |
| dense (ours) | lines, no drums | 4.5 | 5 | 5 | 0 of 4 | 0 of 4 | 2 of 4 | 4 of 4 |
| dense (ours) | drum names | 6 | 7 | 7 | 0 of 4 | 0 of 4 | 0 of 4 | 3 of 4 |

In Strudel every note carries all its settings. If the Device does the same, two lines in one Part collide only in what belongs to the whole Part: fuzz, and the sound that keys and knobs act on. [inference] A Part with its own fuzz costs 3.7 % plus about 1 % of down-sampling per channel. [measured]

## Options and recommendations

### 1. Engines

| Option | For | Against |
|---|---|---|
| A. One synth Engine and one drum Engine | Follows "one excellent Engine". All synth sources share filters, envelopes and drift | `fm` needs an answer |
| B. A, with supersaw as an Engine of its own | Separate tuning | It differs from a saw only in its source, so the code would be doubled |
| C. A, plus an FM Engine | A wider palette | 3 of 201 published patterns use FM, and the reference stab and lead of #8 do not need it. Its cost is unknown |

**Recommended: A.**

| Engine | Sound names |
|---|---|
| Synth | `sawtooth`/`saw`, `supersaw`, `triangle`/`tri` (also when no sound is named), `square`/`sqr`, `pulse`, `sine`/`sin`, `white`, `pink`, `brown` |
| Drums | `bd sd hh oh cp rim lt mt ht cr rd`. Then `sh cb` if cheap. `sbd` plays as `bd`. Any `bank` is accepted and ignored |

`fm` would be a control of the Synth Engine, a second sine on the source, and stays in only if the benchmark shows it is cheap. Hard sync and the hoover (#7) are sources of the same Engine under names of their own. They can wait for #10.

Published patterns the Device could play in full [simulated]:

| Sounds used | Patterns |
|---|--:|
| Only planned ones | 45 |
| Also `gm_*` or piano | 103 |
| Also other samples | 53 |

### 2. Parts and voices

**Recommended: one drum Part and four synth Parts, all sharing one budget by cost.** Three would cover 78 % of published patterns, four 88 % and six 98 %. Let the protocol address 16, so that the number can grow. If there are more lines than Parts, they share a Part and all still play. How a pattern chooses its Part belongs to #10.

The firmware needs a table of costs, measured on the Device, and adds up the costs when a note starts. A slot limit of about 24 voices is enough for memory: our dense patterns peak at 24.

### 3. When voices run out

**Recommended**, in this order: the quietest released voice; then the oldest voice of the Part that uses most. Keep filter state and level when a voice is taken over, as in #8. Never refuse a new note. Each drum name has one voice.

### 4. Unknown sound names

In Strudel an unknown name makes no sound and logs an error. [read: [superdough.mjs](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/superdough.mjs#L583)]

| Option | For | Against |
|---|---|---|
| A. Silence and a message | Honest, simple, like Strudel | 128 of 201 patterns use `gm_*` or piano and would lose those lines |
| B. Always a fallback sound | Something always plays | A breakbeat or a voice sample becomes a wrong note |
| C. By kind (below) | Pitched music stays recognisable | Needs a small table in the Library |
| D. The browser plays what the Device cannot | Nothing is lost | Two outputs with different delay. Needs a choice in #10 |

**Recommended: C.**

- Drum names, with or without a bank: the part after the last `_` decides, so `RolandTR909_bd` plays `bd`.
- `gm_*` and `piano`: the Synth Engine, with a starting sound per family. Four would do: bass, plucked or struck, sustained, lead. The settings in the pattern still win. In the corpus, basses are in 51 patterns, guitars in 49, keys in 40, strings, pads and choirs in 37, winds in 34 and organs in 24.
- Anything else: silence.
- In the last two cases the Library says so once per name, not once per note.

The fallback lives in the Library, so the firmware only knows its own names.

### 5. Units without a usable second core

`fm1-base` detects a failed job and, with `cpu2_fallback = true`, continues on one core until power-off. Without it, the FM-1 restarts. [read: `docs/SECOND-CORE.md` at `3a13209`] How many units are affected is unknown.

**Recommended:**

- Use the second core when it works, with the fallback on. Losing it only makes the budget smaller (137 to 62), so the same stealing rule does the rest.
- **On one core, supersaws are mono.** Stereo there raises held losses on sparse patterns from 0 to 8 %. On two cores stereo holds: 0 % on sparse, 1.1 % on dense.
- Promise in the documentation only what one core does: about 10 saw voices, or 5 mono supersaws, with effects. These are 62 % divided by the costs above, without drums.

The alternative is mono everywhere: all units sound the same, and the user said stereo is not essential. The other alternative, one core only, is the simplest, but dense patterns then lose 10 % of held notes.

## Limits

- Costs are added up. #8 measured one kind of voice at a time, never a mix.
- The split over two cores assumes that voices can move between cores at every block. This was not built.
- Drum and FM costs, drum lengths and the cost of sine, triangle and noise are guesses.
- The eight genre patterns are ours and few. With four in a group, one pattern moves a figure a lot.
- The published patterns are cut at 64 cycles. Samples that the Device cannot play were left out, so patterns that use them look lighter than they are.
- Thirteen patterns did not run, and about ten functions that only exist on the page or in an author's own code were replaced by stubs.

## Run it again

```sh
cd docs/research
python3 -I engines-and-parts/corpus.py STRUDEL EXTERNAL events.json   # under a minute; needs bubblewrap and Node 24
python3 -I engines-and-parts/sim.py events.json                       # a few minutes
```

`STRUDEL` is a checkout at `226316f` after `pnpm install`. `EXTERNAL` holds the collections listed in the [note of #4](https://github.com/spippoli/strudelino/blob/research/strudel-sounds-and-controls/docs/research/strudel-sounds-and-controls.md), one folder each, named `owner__repo`. The published patterns are untrusted code, so they run in a sandbox without network or home folder. Their code and events are not copied into this repository.
