# Prototype: what drums and an FM voice cost

Throwaway code for [Decide Engines, polyphony and Parts](https://github.com/spippoli/strudelino/issues/9). It adds eleven synthesised drums and an FM voice to the benchmark in [`voice-cost`](../voice-cost), so that one install and one command can measure them on the FM-1.

**Measured on the FM-1 on 2026-12-20**, build `A1953CA8`. % of one core per sounding voice:

| Voice | at 2x | at 1x |
|---|--:|--:|
| `bd`, toms | 3.0 | 1.5 |
| `sd`, `rim` | 4.9 | 2.4 |
| `cp` | 2.5 | 1.3 |
| `hh oh cr rd` | 3.1 | 1.5 |
| FM, two sines: no filter / filter C | 2.4 / 6.4 | – |
| FM, three sines: no filter / filter C | 3.4 / 7.4 | – |

The full figures are in the issue. After listening, the user kept all four kits, heard no difference between hats at 1x and 2x, and wants FM in the first release.

## Measuring it on the FM-1

Step 3 writes the flash. **It needs the user's explicit go-ahead on that day, and the full backup from step 2 first.**

Set these paths. `REPO` is the main checkout. `BASE` is a clone of `fm1-base` at `3a1320992d02fc030cc195558d0dfad0368e1085` with its submodule, kept outside this directory. `PY` is a Python with `mido`, `python-rtmidi` and `numpy`.

```sh
HERE=<this directory>
REPO=<main checkout>
BASE=$REPO/.work-voice-cost/fm1-base
PY=$REPO/.work-voice-cost/venv/bin/python
```

**1. Build.** Nothing touches the FM-1. The build must print `loader ... ota.bin` and identity `FM-1_9800`.

```sh
python3 $BASE/tools/build.py $HERE
sha256sum $HERE/build/drumfmcost.fwsc
```

**2. Back up the whole flash.** The FM-1 restarts into download mode and is only read. Go on only if the output says `Checked: the chip's CRC32 of the flash matches the read` and the new `.bin` is 1,048,576 bytes.

```sh
m-flasher download-mode; sleep 6
m-flasher backup ~/fm1-backup
ls -l ~/fm1-backup | tail -2
m-flasher restart; sleep 14
```

**3. Ask the user. After a yes, install.** The benchmark replaces the firmware on the FM-1. `VOICECOST` is the firmware it runs now: use the name that `--info` shows.

```sh
$PY $BASE/tools/fm1_install.py --info
$PY $BASE/tools/fm1_install.py $HERE/build/drumfmcost.fwsc --port VOICECOST --yes
sleep 12; $PY $BASE/tools/fm1_install.py --info      # must say FM-1_9800
```

**4. Measure.** It takes about 8 minutes and writes nothing to flash. The FM-1 plays sounds meanwhile: MASTER can be turned down, because the USB recording does not follow it. Do not touch the knobs or use the port from another program.

```sh
$PY $HERE/bench.py all $REPO/.work-drum-fm/device
```

**5. Listen to the recordings** beside the computer's version. This replaces the page made before the measurement.

```sh
gcc -O2 -ffp-contract=off -I$BASE/include $HERE/host.c -o $REPO/.work-drum-fm/host -lm
$PY $HERE/page.py $REPO/.work-drum-fm/host $REPO/.work-drum-fm/page/index.html $REPO/.work-drum-fm/device
```

**Going back** writes the flash too, so it needs a go-ahead as well: install another package with `fm1_install.py`, or run `m-flasher download-mode` and then `m-flasher restore <backup>.bin --restart`.

## What is measured

`bench.py all` prints each figure and saves it in `results.json` and `log.txt`:

| Part | What |
|---|---|
| anchor | one saw and one supersaw voice, already measured by `voice-cost` (5.8, 6.4 and 11.7 %). If these differ, do not trust the rest |
| drums | each of the eleven sounds, held at full level, at 2x and at 1x; four of them also from flash |
| drum Part | its saturation and its down-sampling |
| FM | two and three sines, with and without filter C |
| full | most saw, supersaw and FM voices on one core, alone and beside five drums, with fuzz, delay, reverb, screen, USB recording and 1,000 CC a second |
| loops | average and worst load of 14 loops and 5 FM patterns, late blocks, and a USB recording of each |

Costs per voice are the difference between one and several voices, so fixed costs cancel out. One core only. The benchmark drops every voice if a render stays above 97 % for four blocks, and the script reports that as invalid.

## What is in it

- Drums `bd sd hh oh cp rim lt mt ht cr rd`, in four kits: techno, trance, garage, punk. Four loops make all of them: a falling sine (`bd`, toms), two sines and noise (`sd`, `rim`), noise in a band (`cp`), six squares and noise (the metal sounds). They go through the project's shared saturation. `hh` cuts `oh`, which is a proposal.
- FM: Strudel's `fm`, `fmh`, `fm2`, `fmh2`, `fmattack`, `fmdecay`, `fmsustain`, on a sine, then filter C. True frequency modulation, with a deviation of `fm × fmh × note frequency`, as in [`applyFM`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e/packages/superdough/helpers.mjs#L430). Not done: other modulator waves, `fmenv("lin")`, the other routings, and other carriers (Strudel's default sound is a triangle). The release of the envelope is approximate.
- The squares of the metal sounds are not band-limited, so they alias. The page asks whether 2x is worth it there.

## Files

- `kern.h`, `kit.c`: loops, sounds and mix. `kit.c` includes `../voice-cost/dsp.c` unchanged, so both are needed
- `app.c`: MIDI in, screen and report
- `loops.py`: everything that is played, the same for the FM-1 and the computer
- `bench.py`: the measurement. `--sim HOST` runs it on the simulator (built with `companion = true` in `fm1.toml`) to test the script; its figures mean nothing
- `host.c`, `check.py` (needs `scipy`): levels, DC, cuts, FM against theory, aliasing
- `estimate.py`: an estimate of the cost from the instructions in the build
- `page.py` (needs `ffmpeg`): the listening page

MIDI: channel 1 is the synth, 2 the FM, 10 the drums (General MIDI notes); a program change picks the patch or kit. The CCs are in `kit_midi`.

All code here is written from scratch, GPL-3.0-or-later. `fm1-base` is MPL-2.0 and is not copied.
