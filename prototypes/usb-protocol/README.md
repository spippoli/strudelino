# Prototype: does the USB protocol hold on the FM-1?

Throwaway code for [Test the USB protocol on the FM-1](https://github.com/spippoli/strudelino/issues/21). An `fm1-base` app that plays and counts frames of ADR 0005, and a script that drives the live strudel.cc in a private Chrome.

**Run on the user's FM-1 on 2026-12-20**, build `545DF654`. The protocol holds; figures and limits are in the issue.

Needs `fm1-base` at `3a1320992d02fc030cc195558d0dfad0368e1085` in `BASE`, Node 24, Chrome, `arecord`. **Installing writes the flash: full backup first, then the user's go-ahead.**

```sh
python3 $BASE/tools/build.py .                 # identity FM-1_9600
export CLAUDE_JOB_DIR=$(mktemp -d); mkdir $CLAUDE_JOB_DIR/tmp   # for Chrome's temporary profile
node raw.mjs 10000 OUT                         # frames straight to the port, no browser
node bench.mjs OUT packets numbers clicks strudel knob closing clock
node closing.mjs stock|ours close|reload|quit   # is a held note still on after the page is gone?
MINS=30 node bench.mjs OUT feel                # KNOB 1 turns the filter; FX switches A and B, PLAY the drone
uv run --with numpy --with scipy python analyse.py OUT
```

- `app.c`: our frames (`F0 7D 55`) read in the USB interrupt, the same as `F0 7D 56` through the platform's queue, notes by time stamp or on arrival, a pretended load, encoders read in the render
- `page.js`: the Library's side: shared clock, timed notes, knob to value
- `fm1-base-sysex-take.patch` (MPL-2.0): `plat_sysex_take()`, the clean way to keep a frame from the platform's queue. Passes its own simulator test; on the FM-1 only the same line inside the app was run. Not proposed upstream
- `protocol.mjs`: from `research/usb-protocol`, unchanged. `knob-slider.js`: from `prototype/knob-slider`, unchanged

Written from scratch, GPL-3.0-or-later. `fm1-base` is MPL-2.0 and is not copied.
