# Prototype: sign of life and reconnection in Chrome

Throwaway code for [Check the sign of life and reconnection in Chrome](https://github.com/spippoli/strudelino/issues/35). It drives the live strudel.cc in a private Chrome, with the user's FM-1 and a virtual MIDI port that notes when each sign of life arrives.

**Run on 2026-12-20**, Chrome 159 headless on Linux. The answer and the figures are in the issue.

Needs Node 24, Chrome, `aseqdump`, and an FM-1 running the app of `prototypes/effects-cost` (branch `prototype/effects-cost`), used only because it already sends a report every 100 ms. Nothing here writes to the Device's flash.

```sh
node hidden.mjs 12     # a front, a hidden silent and a hidden playing tab: longest silence, minute by minute
node leaving.mjs       # close, reload, leave, crash, quit; a blocked page and a frozen one
node cable.mjs 10      # prints what Chrome says while you pull the cable or switch the FM-1 off and on
```

Run one at a time: they share the virtual port's name. `hidden.mjs 12 headed` uses a real window; not tried.

`page.js` tries three signs of life: a page timer, a worker's timer, and an answer to the Device without any timer. `cdp.mjs` is from `prototype/usb-protocol`, unchanged.

Written from scratch, GPL-3.0-or-later.
