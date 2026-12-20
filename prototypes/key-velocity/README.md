# Prototype: is the FM-1's key velocity good enough?

Throwaway code for [Check key velocity on the FM-1](https://github.com/spippoli/strudelino/issues/24). An `fm1-base` app with `lib/touch` on. The plain key scan runs beside it, so misses and delay are measured on the same press.

**Run on the user's FM-1 on 2026-12-20**, build `08F4269E`. Velocity is not reliable enough: keys play at a fixed level in the first release. Figures and limits are in the issue. The top seven keys' readings do not exist in the simulator.

Needs `fm1-base` at `3a1320992d02fc030cc195558d0dfad0368e1085` in `BASE`. **Installing writes the flash: full backup first, then the user's go-ahead.**

```sh
python3 $BASE/tools/build.py .          # identity FM-1_9500
python3 keys.py record presses.bin      # while playing; Ctrl+C to stop
python3 keys.py report presses.bin      # mixes every time a phase was played
python3 passes.py presses.bin 18 19 20  # one run each of SOFT, NORMAL and HARD, by the numbers it lists
```

On the Device, PLAY moves through the phases:

1. **PLAY**: free playing. FX switches A (velocity) and B (one level, from the plain scan). KNOB 1 changes the velocity curve, KNOB 2 how much velocity changes the level.
2. **SOFT**, **NORMAL**, **HARD**: press each lit key four times; its light goes off when done. REC starts the phase over.
3. **FAST**: trills and repeats, to look for missed presses.

Written from scratch, GPL-3.0-or-later. `fm1-base` is MPL-2.0 and is not copied.
