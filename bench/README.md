# Checks on a real FM-1

The scripts that end each stage of the [build order](../docs/spec/first-release.md#build-order) with a check on the
FM-1. An agent can run them and lead the session; a person connects the FM-1, gives the go-ahead and listens. Results go
in the stage's issue, and the spec's "Not verified yet" list is updated.

**Writing to the FM-1's flash needs the owner's explicit go-ahead each time, after a full backup.** Every package must
contain the update loader.

Needs Node 24 with `npm ci` and `npm run build` in `library/`, `make setup package` in `firmware/`, Chrome, `uv`,
`m-flasher`, and `arecord` and `parecord` (Linux). All commands run from the repo root.

| Script | What it checks |
|---|---|
| `strudel.ts` | the built Library on the live strudel.cc, in a Chrome window, playing the FM-1: `play`, `clicks`, `delay`, `hang`, `stops`, and `--tabs 2` for two pages |
| `start.ts` | the first seconds after play: every clock logged, and which side each error comes from |
| `frames.py` | that every frame of ours is read in the USB interrupt and none reaches the platform's SysEx queue |
| `analyse.py` | the recordings of `strudel.ts`: `clicks` (evenness and shared clock) and `delay` (against the browser's sound) |

`analyse.py` needs NumPy and SciPy: `uv run --with numpy --with scipy python bench/analyse.py ...`. Keep OUT outside the
repo.

## Before installing

1. **Full backup**, then check it: `m-flasher backup ~/fm1-backups`. It reads the whole flash (1 MiB) and checks it
   against the chip's CRC. Its `.json` names the flash chip and the firmware that was on the unit.
2. **The way back**, confirmed before anything is written:
   - the backup restores the unit as it was: `m-flasher restore BACKUP.bin`
   - the official firmware's package is at hand (V15 or V16 from M-VAVE): `m-flasher firmware FM-1.fwsc`
   - both go through the chip's download mode, which is in its ROM: a firmware that does not start does not stop them
3. **The package**: `make -C firmware package` fails without the update loader. Its identity starts with `FM-1_5466`.
4. **The go-ahead**, at that moment, then `m-flasher firmware firmware/build/strudelino.fwsc`.

## Stage 1: the first note

Issue [#48](https://github.com/spippoli/strudelino/issues/48). Close every other tab that uses MIDI.

| Acceptance criterion | How |
|---|---|
| The pattern is heard from the Device, a key plays a sawtooth | `node bench/strudel.ts play OUT`, then a key, by ear |
| Frames all read in the interrupt, none in the platform's queue | `uv run --with mido --with python-rtmidi python bench/frames.py`, at the default 100 frames a second and again with `--rate 250`. Repeat after any update of `fm1-base` |
| Gap between time-stamped notes, against the prototype's 0.05 ms | MASTER at its top: the USB recording is taken after it. `node bench/strudel.ts clicks OUT`, then `analyse.py clicks`: `gap sd` |
| Shared clock, worst error over ten minutes, idle and with a heavy page | `node bench/strudel.ts clicks OUT --secs 600` and again with `--heavy`, then `analyse.py clicks`: `worst` against the line |
| The fixed correction against Strudel's own sound | The FM-1 beside the computer's speakers, MASTER at half: `node bench/strudel.ts delay OUT --secs 60`, three fresh runs, then `analyse.py delay`. The median should be within about 1 ms of 0. `FIXED_LATENCY_MS` in `library/src/device.ts` is the one place to change |
| No note hangs after stop, closing the page, pulling the cable | `node bench/strudel.ts hang OUT` each time: press stop, close the tab, pull the cable while a note sounds. The notes last 8 s, so a note that stops at once was released |

The recordings of `delay` are of a room: they are not published.

## The first seconds after play

Issue [#81](https://github.com/spippoli/strudelino/issues/81). No install: the Library only, on whatever Strudelino
firmware the FM-1 has. Run on 2026-12-24, with the results in the issue.

| Question | How |
|---|---|
| How far off are the notes at the start, and on which side? | The FM-1 beside the computer's speakers, MASTER at half: `node bench/start.ts OUT`, then again with `--heavy` |
| Is the browser really heard where Chrome says at the start? | `analyse.py delay OUT/start-*.wav`: the first figure of `every 10 s` against the last ones. It should move as `strudel` in the table |
| Does playing later help? | `node bench/start.ts OUT --wait 20` |
| Does the audio clock step after 30 s of silence, as in a muted Chrome? | `node bench/start.ts OUT --silent`: `audio` in the table |

The table gives the worst error in ms by seconds after play. `audio` is the browser's audio clock itself: when it steps,
the browser's sound moves too, and the Device must follow. `strudel` is Strudel's conversion to the page's clock, and
`ours` the Library's from there to Device time. `strudel` and `audio` take what Chrome says after 45 s as right: only the
microphone tells whether it is.

## Finding the Device again

Issue [#56](https://github.com/spippoli/strudelino/issues/56). No install: the Library only. Each check reads Strudel's
log, which `strudel.ts` prints with times in UTC, and listens to the bass line.

| Acceptance criterion | How |
|---|---|
| Cable pulled and plugged back: one notice, then the Library connects again by itself | `node bench/strudel.ts play OUT`, pull the cable for some seconds, plug it back |
| A question with session 0 while the port stays leads to a new hello | the same, then stop the Chrome that `strudel.ts` started for 8 s: `kill -STOP` and `kill -CONT` on its processes (`pgrep -f playwright_chromiumdev_profile`, from a shell whose command line does not contain that name). The Device gives up after 5 s, and the page connects again with no notice |
| A Device plugged in after the page loaded connects | pull the cable, start `node bench/strudel.ts play OUT`, plug it in |
| A replaced page stays replaced; the page in control connects again | `node bench/strudel.ts play OUT --tabs 2`: tab 2 takes the Device 15 s after tab 1. Then pull the cable for 6 s or more, plug it back: only tab 2 connects |

## Stops

Issue [#82](https://github.com/spippoli/strudelino/issues/82): once, the session was lost after a stop. Run on 2026-12-24
with the firmware of stage 1: 293 stops, none lost.

`node bench/strudel.ts stops OUT --secs 1800` plays and stops the bass line by itself, with stops of 1, 5 and 7 s and of
random lengths, and prints how many it made. The log should say `Connected to the Device` once, and never `The Device let
this page go` or `Nothing comes from the Device`. If it does, keep the whole output: the line says where the messages
stopped, and its time tells which stop it was.

With the firmware of stage 1, `its messages came through, but no answer reached it` would be the fault fixed in that
issue, at work. Run it again with the fixed firmware when it is installed for another check.

## Reading the figures

`analyse.py` takes the FM-1's audio clock as 44,117.647 Hz, the rate its USB recording really runs at. Read the
`clicks` figures as follows. `worst` against the line is the worst error of a note's time over the whole recording,
Strudel's scheduler included. `gap sd` compares neighbours only. `ppm` is the drift between the two clocks that the
Device's questions correct.

The recording runs on the Device's clock, so a line that fits well says nothing alone about the shared clock: a page
that never corrected its drift would also play an even line, at exactly 125 ms. **The clock is kept aligned when `ppm`
is the drift between the computer and the FM-1**: 44 ppm in the prototype of issue 21. Near 0 means it is not
corrected. Then `worst` is the error of the shared clock.

Notes are timed in ticks of 0.25 ms, so a time from Strudel is rounded by up to 0.125 ms: about 0.1 ms of `gap sd`. The
prototype played whole ticks.

`frames.py` keeps about RATE × NOTES / 5 notes waiting on the Device, 200 ms ahead. Past the 64 places of the waiting
list they are counted as *full*: that measures the list, not the reading of frames.

`frames.py` runs with the Device idle, since a page would take the session back. The prototype also checked at 20 and
90 % load, with a wait loop. *queued* counts the frames that reach the app through the platform's queue. A future
platform that dropped them before the app would show them as *lost* or *late* instead, which `frames.py` also checks.

The scripts take the licence of the side they drive: `strudel.ts` the Library's, AGPL-3.0-or-later; the Python ones the
firmware's, GPL-3.0-or-later.
