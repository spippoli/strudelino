# Strudelino library

> **This is a trial version, not for use yet.** Version 0.0.1-trial.1 exists to check that strudel.cc loads the
> Library from jsDelivr. It needs the Strudelino firmware on an M-VAVE FM-1, which is not released, and plays only
> plain sawtooth notes. Keep it out of patterns you share: trial versions stay on npm, but nothing will keep them
> working. Where the project stands: [github.com/spippoli/strudelino](https://github.com/spippoli/strudelino).

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@0.0.1-trial.1')
note("a1 a2").s("sawtooth").lino()
```

If jsDelivr is down, the same file is at `https://unpkg.com/strudelino@0.0.1-trial.1`. Every sound and
every control, with examples: [the Reference](https://spippoli.github.io/strudelino/reference/). What the FM-1's knobs, keys and
buttons do: [Play](https://spippoli.github.io/strudelino/play/). The rest of how to use it: the [usage guide](../docs/usage.md).

Loads into the unmodified [strudel.cc](https://strudel.cc) and adds `.lino()` to patterns. When it loads, it asks for
MIDI with SysEx, finds the Device and says hello: Strudel's log then says that the Device is connected, with the versions
of the firmware and the Library. It answers the Device's question every second, keeps a clock in step with the
Device's, says which side to update when their protocols differ, and tells a page when another one has taken the Device.

A pattern loads one exact version, so it never changes by itself. When it loads, the Library also asks jsDelivr
(`data.jsdelivr.com`) which versions are published, without waiting for the answer. If there is a newer one, Strudel's
log says so in one line, with the `import` line to copy. A stable version is only told of stable versions, a beta or a
trial also of betas, and trial versions are never suggested. If the check fails, nothing is said.

A Block that ends with `.lino()` plays on the Device instead of the browser: each note goes ahead of time, stamped with
the moment Strudel means it to play, with its pitch (`note`, `freq`, `octave`), length (`clip` included), level (`gain`,
`velocity` and `postgain`, after the curve of `setGainCurve()`), envelope (`attack`, `decay`, `sustain`, `release`),
pitch envelope (`penv`, `pattack`, `pdecay`), vibrato (`vib`, `vibmod`), `pan`, low-pass filter (`lpf`, `lpq`, `lpenv`,
`lpattack`, `lpdecay`, `lpsustain`, `lprelease`, `ftype`, `drive`), high-pass (`hpf`, `hpq`), band-pass (`bpf`, `bpq`) and
distortion (`distort`, `distortvol`, `shape`), by Strudel's rules. `fuzz`, a control that the Library adds, distorts all the
notes of a Part together.
The sounds are Strudel's `sawtooth`, `triangle`, `square`, `pulse` with its `pw`, `sine`, `white`, `pink` and `brown`,
and `drift`, the other control of its own, sets how much their pitch wanders. A note with any other sound is silent,
and a note with any other control plays without it. Strudel's log names each such sound and control once per evaluation.
Without a Device, Strudel's log says why the Block is silent. The other Blocks play in the browser as usual.

KNOB 1 to 4 of the Device turn the `slider()`s of the code, four at a time: the number, the control on the screen and the sound
follow at once, and Ctrl+Z takes back a whole turn (`sliders.ts`, `knobs.ts`). Notes that already sound move too, if the slider is all that
their control gets (`held.ts`). Each knob keeps its slider when the code
changes, SELECT goes to the next four and HOME to the first (`bindings.ts`). The Device's screen shows the four sliders under its knobs, with their names,
Blocks and values from the code (`rows.ts`, `code.ts`). PLAY plays and stops, SAVE evaluates, ALGORITHM undoes and redoes, and the Device's
lights show how the page is (`player.ts`). The six top buttons mute the first six Blocks with a `_` before their labels (`mutes.ts`). If Strudel changes something that this needs, the log
says so and the notes still play. Tested with the firmware in the simulator only.

Each Block with a label, such as `bass:`, plays on one of the Device's four synth Parts, and Blocks without a label share
one for each sound. `.lino(1)` to `.lino(4)` choose the Part by hand. A fifth line shares a Part, and the log says which.

`all(lino)` sends the whole song to the Device, as if each Block ended with `.lino()`, and a Block that already ends
with it is not sent twice. It needs labelled Blocks, such as `$:`: Strudel does not pass an unlabelled pattern to
`all()`, and with `all()` in the code such a pattern plays nowhere.

```js
$: note("a1 a2").s("sawtooth")
$: note("<e3 g3>").s("sawtooth").clip(.25)
all(lino)
```
 Stop and pause silence the Device at once: its waiting notes are dropped and the sounding ones released. Evaluating
again while playing changes the pattern without repeating or losing notes, and pressing Ctrl+Enter again while the
Library downloads still plays each `$:` Block once. When the page closes or reloads it says goodbye, and the notes
already sent play to their end. When the cable is pulled, Strudel's log says once that no Device is connected, and the
Blocks with `.lino()` are silent without waiting. When it is plugged back in, when the Device restarts, or when it is
plugged in after the page loaded, the Library finds it again by itself. A page whose Device was taken by another page's
Library gets it back only with a reload. `lino.latencyMs(30)` plays the Device's notes 30 ms later, for an output that
is late without Chrome knowing, or earlier with a negative number: from -100 to 1000, for the whole song, from that
evaluation on. Without the line it goes back to 0. A correction of 3.5 ms is always built in. The timing of notes and
their release were checked once on an FM-1; the rest was tested with the firmware in the simulator only.

Needs Node 24 or later, and Google Chrome for the browser tests.

```sh
npm ci              # once
npm run check       # types
npm test            # unit tests
npm run build       # builds dist/strudelino.min.js, and fails if it contains or loads code that is not ours
npm run test:live   # the built file on the live strudel.cc, in a muted Chrome of its own
npm run test:device # the built file in Chrome, talking to the firmware in the simulator (make setup simulator in ../firmware)
npm run test:live-device # the built file on the live strudel.cc, playing on the firmware in the simulator: play, stop, evaluating again, all(lino), latency, reload
npm run test:everything  # the same, with knobs, buttons, keys and typing at random over a dense song, and interruptions
npm run test:published   # after a publication: the live strudel.cc loads this version from jsDelivr and unpkg, identical to the build
```

The build is minified by us, with its source map: jsDelivr would minify the file itself otherwise, and the page would
run a copy that no test has seen. How a version is published: [PUBLISHING.md](PUBLISHING.md).

Strudel's page has no stable API. What the Library uses of it is listed at the top of [`src/load.ts`](src/load.ts) and
checked when it loads.

## Licence

AGPL-3.0-or-later: see [LICENSE](LICENSE). The built file contains no third-party code. The tools that build and test it
are listed in `package.json`: TypeScript and playwright-core (Apache-2.0), esbuild and @types/node (MIT).
