# Prototype: sound character

Throwaway code for [Find the sound character by ear](https://github.com/spippoli/strudelino/issues/7). It is not firmware and nothing here has run on an FM-1.

```sh
uv run --with numpy python build.py   # needs gcc and ffmpeg
xdg-open out/index.html
```

It renders 6 patterns in 4 filters, 3 saturation levels and 2 oscillator behaviours, matched in loudness, and prints aliasing, zipper and noise figures. `NOPRE=1` turns off the rounding before the saturation in filters B and D, to compare aliasing.

All code is written from scratch, GPL-3.0-or-later. The drums are placeholders.

Second round, with new sources for the stab and the lead: `uv run --with numpy python build2.py`, then open `out2/index.html`.

Third round, four ways to hit harder: `build3.py`, then `out3/index.html`.

Fourth round, fuzz basses and rebuilt stabs and leads with delay and reverb: `build4.py`, then `out4/index.html`.

`fuzz_alias.py` measures the aliasing of the fuzz.
