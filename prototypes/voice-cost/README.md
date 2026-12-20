# Prototype: what one voice costs

Throwaway code for [Measure what one voice costs on the FM-1](https://github.com/spippoli/strudelino/issues/8). An `fm1-base` app that plays the chosen sound with cheaper code, and reports over USB how long each part takes. It is not a firmware to play, and it has no settings to save.

Needs `fm1-base` at `3a1320992d02fc030cc195558d0dfad0368e1085` and the JieLi toolchain:

```sh
python3 tools/build.py <this directory>          # in fm1-base; installing writes the flash
python bench.py cost | full | micro              # needs mido and python-rtmidi
python bench.py listen WORK/rec && python listen.py WORK   # the comparison page
python usbrec.py              # clean USB recording under load
```

Keep the `fm1-base` clone outside this directory: its build scans everything in here.

- `kern.h`: the inner loops, built three times (from flash, from RAM, from RAM with divisions)
- `dsp.c`: voices, effects and the single-operation timings; `app.c`: MIDI control, screen and report
- `host.c`, `compare.py`: the same DSP on the computer, against the `sound-character` prototype
- `design.py`: how the decimator and the saturation constants were found

All code here is written from scratch, GPL-3.0-or-later. `fm1-base` is MPL-2.0 and is not copied.
