# Prototype: final stabs and leads, and the limits every sound must pass

Throwaway code for [Tune stabs and leads, and settle the technical floor](https://github.com/spippoli/strudelino/issues/31). **Computer only: nothing here has run on an FM-1.**

**Decided with the user on 2026-12-20:** all eleven sounds in `sounds.py` stay, with the soft attack (`punch` 0). The new clips are used, `avg.h` as it is by default. `penv` and `pdecay` join the controls.

```sh
export BASE=/path/to/fm1-base          # a clone at 3a13209
uv run --with numpy python page.py     # the listening page: .work-sound-tuning/page/index.html
uv run --with numpy python check.py    # aliasing and tone, before and after
uv run --with numpy python limits.py   # every sound of the page against the limits
```

## A clip that aliases less at the same cost

The aliasing came from the clip inside filter C's loop and from the fuzz. Both now use `x / sqrt(1 + x*x)`, averaged between one sample and the next (antiderivative antialiasing). The average is `(x + x') / (sqrt(1 + x*x) + sqrt(1 + x'*x'))`: one fast square root and one division, and it can never be 0/0.

| Wrong energy, dB, note 88, 2x | Before | After |
|---|--:|--:|
| Filter C, low / medium / high drive | -67 / -50 / -40 | -73 / -75 / -62 |
| Filter B, low / medium / high drive | -69 / -70 / -44 | -69 / -68 / -67 |
| `distort` at 3 | -44 | -61 |
| Heavy fuzz, cutoff 4 kHz | -34 | -57 |

Estimated cost on the FM-1, from the instructions in a device build that was never installed: filter C +0.2 points a voice, filter B +0.1, `distort` +0.3, fuzz -0.7.

**The filter before a fuzz keeps its old clip.** The user heard the new one on the punk bass (round 1), and `bass.py` found why: the new loop clip moves some harmonics by 2 dB or more, and the fuzz makes that audible. With the old filter and the new fuzz the tone is within 0.7 dB, and the fuzz alone removes enough aliasing. Without fuzz the new filter is within 0.4 dB. A closer clip made of two curves also works everywhere, but is estimated at +1.9 points a voice.

Weak point: maximum drive, cutoff at 9 kHz and fuzz together stay at -43 to -51 dB.

## Files

- `avg.h`: the new loops. `tune.c`: a copy of `../effects-cost/fx.c` that uses them, with `avg` to go back
- `sounds.py`: the stabs and leads. `page.py`, `page.html`: the page
- `bass.py`: the tone of the clips on the basses. `page/round2.html`: the second comparison
- `lib.py`, `host.c`: driving it. `alias.c`, `alias.py`: the first comparison. `estimate.py`: the cost

All code is written from scratch, GPL-3.0-or-later.
