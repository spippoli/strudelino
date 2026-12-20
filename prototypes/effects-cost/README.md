# Prototype: does everything decided for the sound fit together?

Throwaway code for [Measure the decided effects on the FM-1](https://github.com/spippoli/strudelino/issues/30). It puts the whole decided
mix in one program: four synth Parts (Synth and FM) and the drum Part, `hpf`, `bpf` and `distort` per note, fuzz per Part, pan and
sends per note, ducking, a 1-second delay, a reverb, a limiter, and voices taken from one budget by cost. On one core or two.

**Measured on the FM-1 on 2026-12-20**, build `42318AC7` (commit `6ab2146`). Main figures, % of one core:

| What | Cost |
|---|--:|
| Fixed, nothing playing: one core / two cores | 15.9 / 10.9 |
| of which sends, delay and reverb / limiter | 7.1 / 0.7 |
| Voice with its way into the mix: saw, supersaw mono, supersaw stereo, FM with filter | 6.7, 12.7, 18.8, 7.7 |
| `hpf`, `bpf` or `distort`, each, on a mono voice | 1.0 to 1.1 |
| Sends on a mono voice / ducking | 0.5 / 0 |
| Fuzz on a Part: 2x / 4x | 4.4 / 7.9 |
| Drums with their way into the mix: `bd`, `sd`, `cp`, `hh` | 4.5, 6.3, 3.9, 2.3 |
| `hpf` or `distort` on a drum: 2x sounds / hats and cymbals | 1.0 / 0.5 |

The budget in that build counts drums too low, so its songs pass the ceiling. `fx.c` has since got `truew` (right drum costs) and `shared`
(notes of a Part mixed once), which are only a cost model for `host.c`: they have not run on the FM-1.

## Measuring it on the FM-1

Step 3 writes the flash. **It needs the user's explicit go-ahead on that day, and the full backup from step 2 first.** `BASE` is a clone of
`fm1-base` at `3a1320992d02fc030cc195558d0dfad0368e1085` with its submodule. `PY` is a Python with `mido`, `python-rtmidi` and `numpy`.

1. Build: `python3 $BASE/tools/build.py .` must print `loader ... ota.bin` and identity `FM-1_9900`.
2. Back up: `m-flasher download-mode; sleep 6; m-flasher backup ~/fm1-backup; m-flasher restart`. Go on only if it says that the CRC32 matches.
3. After a yes: `$PY $BASE/tools/fm1_install.py build/fxcost.fwsc --port <the name --info shows> --yes`
4. Measure, about 15 minutes, nothing is written to flash: `$PY bench.py all OUT`

## How the mix is built

- Notes without fuzz go straight into four shared buses at 2x: left, right, delay send, reverb send. Ducking is a gain on the way. So a
  Part without fuzz has no cost of its own.
- A Part with fuzz has a mono bus. Its pan, sends and ducking come after the fuzz, so they are those of the Part, not of each note.
- Hats and cymbals run at 1x, other drums at 2x. The drum Part is saturated at 1x, in stereo.
- Delay and reverb keep 16-bit samples. The reverb does not get the delay's repeats.
- The second core takes half the voices, then half the fuzzes, then the sends with delay and reverb.

## Files

- `fx.c`, `kern.h`: the mix and the new loops. Voice, FM and drum loops come unchanged from `../voice-cost` and `../drum-fm-cost`; `drums.h` is copied
- `model.py`, `onecore.py`: the cost model against the measured songs, what gives way, and the sounds of the listening page. `usblong.py`: USB recording for longer
- `app.c`: MIDI in, screen, report. `bench.py`: the measurement; `--sim HOST` tests the script on the simulator
- `songs.py`: five songs, played the same on the FM-1 and the computer. `host.c`, `check.py`: the computer's version and its checks

MIDI: channels 1 to 4 are the synth Parts, 10 the drums, 16 the whole Device. The CCs are in `fx_midi`.

All code is written from scratch, GPL-3.0-or-later. `fm1-base` is MPL-2.0 and is not copied.
