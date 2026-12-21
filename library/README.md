# Strudelino library

Loads into the unmodified [strudel.cc](https://strudel.cc) and adds `.lino()` to patterns. When it loads, it asks for
MIDI with SysEx, finds the Device and says hello: Strudel's log then says that the Device is connected, with the versions
of the firmware and the Library. It answers the Device's question every second, keeps a clock in step with the
Device's, says which side to update when their protocols differ, and tells a page when another one has taken the Device.

A Block that ends with `.lino()` plays on the Device instead of the browser: each note goes ahead of time, stamped with
the moment Strudel means it to play, with its pitch (`note`, `freq`, `octave`), length (`clip` included) and level
(`gain` times `velocity`). For now the only sound is `sawtooth`, and the other controls are not sent: a note with any
other sound is silent, and Strudel's log names the sound once per evaluation. Without a Device, Strudel's log says why
the Block is silent. The other Blocks play in the browser as usual.

Stop and pause silence the Device at once: its waiting notes are dropped and the sounding ones released. Evaluating
again while playing changes the pattern without repeating or losing notes, and pressing Ctrl+Enter again while the
Library downloads still plays each `$:` Block once. When the page closes or reloads it says goodbye, and the notes
already sent play to their end. `lino.latencyMs(30)` plays the Device's notes 30 ms later, for an output that is late
without Chrome knowing, or earlier with a negative number: from -100 to 1000, for the whole song, from that evaluation
on. Without the line it goes back to 0. A correction of 3.5 ms is always built in. It has been tested with the firmware
in the simulator only, never with an FM-1, and is not published yet.

Needs Node 24 or later, and Google Chrome for the browser tests.

```sh
npm ci              # once
npm run check       # types
npm test            # unit tests
npm run build       # builds dist/strudelino.js, and fails if it contains or loads code that is not ours
npm run test:live   # the built file on the live strudel.cc, in a muted Chrome of its own
npm run test:device # the built file in Chrome, talking to the firmware in the simulator (make setup simulator in ../firmware)
npm run test:live-device # the built file on the live strudel.cc, playing on the firmware in the simulator: play, stop, evaluating again, latency, reload
```

Strudel's page has no stable API. What the Library uses of it is listed at the top of [`src/load.ts`](src/load.ts) and
checked when it loads.

## Licence

AGPL-3.0-or-later: see [LICENSE](LICENSE). The built file contains no third-party code. The tools that build and test it
are listed in `package.json`: TypeScript and playwright-core (Apache-2.0), esbuild and @types/node (MIT).
