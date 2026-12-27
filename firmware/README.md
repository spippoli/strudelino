# Strudelino firmware

An app on [fm1-base](https://github.com/charlesvestal/fm1-base). The keys play the sound of a Part, or of a Block that
ends with `.keys()` (`keys.c`), and the screen shows the name and version, or the sliders under the four knobs as the Library sends them, one
changed area at each pass of the main loop (`screen.c`). The lights of PLAY, SAVE and the six top buttons show how the page and its Blocks are (`lights.c`). It answers the Library's hello, asks its question every second, and
sends encoders, buttons and keys to the page as plain MIDI on channel 16 ([protocol](../protocol/protocol.md)), read in the audio
interrupt so that the screen never holds them up (`front.c`). It plays the timed notes
that the Library sends, each from the sample of its time stamp, with their own sound, envelope, level and pan. The sounds are sawtooth, supersaw, triangle, square, pulse, sine, white, pink and brown noise, and FM of two sines (`oscillators.c`).
Supersaws are in stereo, and in mono when only one core works.
A note with `lpf` goes through a low-pass (`lowpass.c`), at 2x: 12 dB an octave, clipping inside its resonance, or with
`ftype` 1 the ladder, 24 dB an octave, with its `drive`. `hpf` and `bpf` add a high-pass and a band-pass after it, the same as
Strudel's (`highband.c`).
One with `distort` or `shape` is saturated by itself (`distort.c`), at 2x too, and keeps its volume. With `fuzz` all the notes
of its Part are saturated together (`fuzz.c`), at 2x.
`delay` sends notes, or a Part after its fuzz, into the Device's one delay (`delay.c`, `space.c`), up to 1 second, and
`room` into its one reverb (`reverb.c`).
The drums `bd sd hh oh cp rim lt mt ht cr rd` (`drums.c`) play on a Part of their own, with one voice each, in four Kits. Hats
and cymbals run at 1x, the others at 2x, and so do `hpf` and `distort` on each hit.
The pitch slides with `penv`, `pattack` and `pdecay` and wavers with `vib` and `vibmod` (`oscillators.c`).
Each core looks at the clock before each voice (`late.c`): when the block risks being late, its weakest voice fades out. The simulator's
processor takes what `costs.c` says, or more with the script command `slow`.
Both cores render the voices (`cores.c`). If the second one does not start, or fails while playing, the Device goes on with one
until power-off, and the block in which it fails is still whole. In the simulator, the script command `core2` makes it fail.
All Parts share one budget of processor time, up to 75 % of each core, by the table of costs in `costs.c`, measured on
the FM-1. A note that does not fit takes the quietest released voice, then the oldest of the Part that
uses most, and they fade out in the 3 ms before it starts. Notes of a Part with the same pan are mixed once (`mix.c`). A limiter (`limiter.c`) comes last, then
MASTER; the USB recording is taken between the two. Checked on one FM-1, by measures and by ear through USB: the
clock, notes at their time, the sounds, drums and effects, both cores and one that fails. The noise of the analogue output was not. How to install it:
[`bench/README.md`](../bench/README.md#before-installing).

Needs Linux x86-64 or an Apple silicon Mac, with `git`, `curl`, `make` and a C compiler. On a Mac the package build also
needs Docker or podman.

```sh
make setup      # once: fetches the pinned toolchain into fm1-base/.toolchain, checking every download
make test       # builds the simulator, runs the scripts in tests/ and checks the sound and the screen
make approve-sounds   # keeps the changed reference sounds, once the maintainer approved them
make package    # builds build/strudelino.fwsc and checks its size, identity and update loader
make package-bench     # build/strudelino-bench.fwsc, for the checks on the FM-1 only: with the switches of bench.c
```

Nothing here talks to an FM-1.

When a screen changes on purpose, show the old and the new one in the PR. Once the
maintainer approves it, copy it from `build/sim/` to `tests/approved/`.

`make test` also plays the reference sounds of `tests/reference_sounds.py` and measures their aliasing, noise, level and
clipping, or the slope of the spectrum of the noises, or, of the drum loops, their level against the prototype's (`test_drums.py`). One past a limit of `tests/limits.py` fails: improve the sound,
not the limit. One within the limits but unlike its render in `tests/approved/` fails too, and both WAVs are in
`build/sim/changed/`, or in the CI run's `changed-sounds`. Once the maintainer has heard and approved the new one, `make
approve-sounds` keeps it. Zipper noise is measured in
`tests/test_lowpass.py`, on a cutoff that a knob moves every 10 ms, and in `tests/test_knobs.py` on every other control that a knob moves
while a note sounds.

## Licence

GPL-3.0-or-later: see [LICENSE](LICENSE). `fm1-base/` is an unmodified submodule under MPL-2.0, with parts under the
licences listed in its [LICENSING.md](https://github.com/charlesvestal/fm1-base/blob/3a1320992d02fc030cc195558d0dfad0368e1085/LICENSING.md).
Every package also contains three files of JieLi's AC79 SDK, under Apache-2.0.
