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
| `strudel.ts` | the built Library on the live strudel.cc, in a Chrome window, playing the FM-1: `play`, `clicks`, `delay`, `hang`, `stops`, `acid`, `gate`, `song`, `levels`, and `--tabs 2` for two pages |
| `start.ts` | the first seconds after play: every clock logged, and which side each error comes from |
| `frames.py` | that every frame of ours is read in the USB interrupt and none reaches the platform's SysEx queue |
| `analyse.py` | the recordings of `strudel.ts`: `clicks` (evenness and shared clock), `delay` and `levels` (against the browser's sound) |
| `load.py` | what each row of `firmware/costs.c` costs, the worst blocks of dense songs, frames lost by the USB recording, and a second core that fails |
| `silent.py` | all the measures of stage 3 that make no sound, one after the other |
| `listen.py` | all that is to be heard at the check of stage 3, step by step, each with its question |
| `phrases.py` | the reference sounds of `firmware/tests/`, played on the FM-1 to hear them, also as a blind comparison |
| `panel.py` | the keys, buttons, encoders, lights and screen, each in turn |
| `woke.py` | what the time of the notes does when the computer sleeps, from the trace of `strudel.ts hands --trace` |
| `plain.py` | without the Library: plain MIDI, its delay, what gets lost, and the hardest use |
| `install.mjs` | nothing by itself: it builds two test versions and serves the install page of each, for stage 6 |
| `site.mjs` | nothing by itself: it shows the site as it will be once all is published, whose links play the Library built here, for stage 7 |
| `flash.py` | whether a full backup of the FM-1 holds the whole firmware of a package. It reads two files, not the FM-1 |
| `tell.py` | moves the switches of the package for the checks while Strudel plays, and reads the load |

`load.py`, `phrases.py`, `tell.py`, `listen.py`, `panel.py` and `plain.py` run with `uv run --with mido --with python-rtmidi python`. With `--sim` they talk to the
simulator, which is how they were tested: `device.py` has both. `silent.py` and `strudel.ts` with `play`, `song`, `clicks`, `hands` and `stock` take `--sim` too.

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
4. **The go-ahead**, at that moment, then `m-flasher firmware firmware/build/strudelino.fwsc`. Or from the install page: `npm ci` in `site/`,
   `node site/build.mjs --package firmware/build/strudelino.fwsc`, then `node site/serve.ts`, and open the address it prints.

## Stage 1: the first note

Issue [#48](https://github.com/spippoli/strudelino/issues/48). Close every other tab that uses MIDI.

| Acceptance criterion | How |
|---|---|
| The pattern is heard from the Device, a key plays a sawtooth | `node bench/strudel.ts play OUT`, then a key, by ear |
| Frames all read in the interrupt, none in the platform's queue | `uv run --with mido --with python-rtmidi python bench/frames.py`, at the default 100 frames a second and again with `--rate 250`. Repeat after any update of `fm1-base` |
| Gap between time-stamped notes, against the prototype's 0.05 ms | MASTER where you like: the USB recording is taken before it. `node bench/strudel.ts clicks OUT`, then `analyse.py clicks`: `gap sd` |
| Shared clock, worst error over ten minutes, idle and with a heavy page | `node bench/strudel.ts clicks OUT --secs 600` and again with `--heavy`, then `analyse.py clicks`: `worst` against the line |
| The fixed correction against Strudel's own sound | The FM-1 beside the computer's speakers, MASTER at half: `node bench/strudel.ts delay OUT --secs 60`, three fresh runs, then `analyse.py delay`. The median should be within about 1 ms of 0. `FIXED_LATENCY_MS` in `library/src/device.ts` is the one place to change |
| No note hangs after stop, closing the page, pulling the cable | `node bench/strudel.ts hang OUT` each time: press stop, close the tab, pull the cable while a note sounds. The notes last 8 s, so a note that stops at once was released |

The recordings of `delay` are of a room: they are not published.

## Stage 2: the whole Synth

Issue [#80](https://github.com/spippoli/strudelino/issues/80). Run on 2026-12-25: the results are in the issue. All but
number 8, as the lead to the speaker was faulty.
Numbers 1 and 2 were run again with the costs measured then.

One install does for all of it: `make -C firmware package-bench` builds `firmware/build/strudelino-bench.fwsc`, the same firmware with
the switches of `firmware/bench.c`. It is never released. First everything in [Before installing](#before-installing), then
`m-flasher firmware firmware/build/strudelino-bench.fwsc`. Below, `PY` is `uv run --with mido --with python-rtmidi python`. Close
Strudel's tab for `load.py` and `phrases.py`; `tell.py` works beside it.

In this order:

| | Acceptance criterion | How |
|--:|---|---|
| 1 | Every estimated cost | `PY bench/load.py costs OUT`: a minute, nothing to hear. Then correct `firmware/costs.c` and mark the rows `MEASURED` |
| 2 | Worst block and late blocks at full polyphony, on one core and on two, with the screen and USB active; the guard of late blocks; the mix shared by a Part's notes | `PY bench/load.py full OUT`: six minutes, silent too. `without the guard` tells whether the 75 % ceiling is right: `late` should stay 0. `with it`, `late` must stay 0 |
| 3 | Reference patterns, stabs and leads, by ear | `PY bench/phrases.py play techno_line techno_stab trance_chords garage_bass rave_stab trance_lead hoover punk_lead grinding_stab wrecked_stab fuzz_saw_lead --times 2` |
| 4 | The old and the new fuzz on the punk bass | `PY bench/phrases.py blind punk_bass old_fuzz 0 1`: is A or B better, or are they the same? Then open the key |
| 5 | The acid line and the trance gate, against the browser's | `node bench/strudel.ts acid OUT`, then `gate`: a cycle each in turn. Then MASTER at its top, the computer's volume at 100 %, nothing else playing: `node bench/strudel.ts levels OUT --secs 16` and `analyse.py levels OUT` |
| 6 | Which released voice to take | `node bench/strudel.ts song OUT`, and meanwhile `PY bench/tell.py blind take_oldest 0 1 --secs 8` |
| 7 | The notes on time under load | MASTER at a quarter or more, and then not moved: the notes are hardly heard, as they go on for half an hour. `node bench/strudel.ts clicks OUT --dense --secs 600`, again with `--heavy`, and again after `PY bench/tell.py set one_core 1`. Then `analyse.py clicks`, against the figures of stage 1. `set one_core 0` |
| 8 | The analogue output, and its noise | Headphones or speakers on the FM-1: silence with MASTER at its top, then low, then `PY bench/phrases.py play sine garage_bass`, for hum, hiss, and whistles that change with the sound. First of all the checks by ear: a note with `pan(0)` must be heard on the left only. If it is on both sides, the ground contact is missing, often in the lead, and what is equal on both sides is lost |
| 9 | From two cores to one while playing | The change by itself: `node bench/strudel.ts gate OUT`, and `PY bench/tell.py set one_core 1`, then `0`, a few times. Then a real failure: `PY bench/load.py fail OUT`. No silence; is the change heard? |

To hear the FM-1 without its socket, through the computer's headphones, about 0.2 s late:

```sh
arecord -q -D hw:CARD=FM1,DEV=0 -f S16_LE -r 44100 -c 2 -t raw --buffer-time=200000 |
  pacat --playback --raw --rate=44100 --channels=2 --format=s16le --latency-msec=150
```

It takes the USB recording, so not together with `load.py full`, `clicks` or `levels`. With `acid` and `gate` that delay leaves a
gap at each change, which is not the FM-1's.

Number 9 is the last one, as after `load.py fail` the FM-1 stays on one core until it is switched off. `PY bench/tell.py show` tells
how the switches are, and `set reset` puts them back.

At the end the FM-1 goes back to the backup, or to the package without switches: another write, with its own go-ahead. Results go in
the issue, and the spec's "Not verified yet" list is updated.

## Stage 3: drums, FM and effects

Issue [#122](https://github.com/spippoli/strudelino/issues/122), with the list of what waits for the user.

`make -C firmware package-bench` first, from the last branch of the stack, then everything in [Before installing](#before-installing), and
with the go-ahead `m-flasher firmware firmware/build/strudelino-bench.fwsc`. One install does for all of it: after the costs are measured, the
budget counts with them until power-off, without another package. Below, `PY` is `uv run --with mido --with python-rtmidi python`, and OUT
the same folder for every step, outside the repo.

| | Acceptance criterion | How |
|--:|---|---|
| 1 | The new RAM layout starts, also after power-off | Switch the FM-1 off and on. The screen comes, a key plays, `PY bench/tell.py show` lists the switches and `PY bench/tell.py load` says `cores 2` |
| 2 | Every estimated cost; worst and late blocks with everything on; the USB recording; the notes on time under load; the second core that fails | MASTER at zero, headphones off, Strudel closed, then nobody is needed for half an hour: `uv run --with mido --with python-rtmidi --with numpy --with scipy python bench/silent.py OUT`. What was found is in `OUT/summary.txt`. `late` and the breaks must be 0, and no click missing. If a block is late with the guard, the lines `ceiling` in the summary say whether a lower one helps: it is settled with the user |
| 3 | Two cores again | Switch the FM-1 off and on: after the failure it stays on one |
| 4 | By ear | `PY bench/listen.py list`, then `PY bench/listen.py play STEP OUT`, in their order. `level` comes first, with MASTER at zero: nothing after it is louder. Before each sound it says what comes and for how long, and at the end it asks. After the answer to an A or B, `PY bench/listen.py key STEP OUT`. If `sides` tells that the lead is bad, or there is none, add `--computer 0.2` and leave out `noise` |
| 5 | The same from Strudel | `PY bench/load.py set OUT`, then `node bench/strudel.ts song OUT`: drums, FM, delay, reverb, fuzz and ducking from the live strudel.cc. It ends when its window is closed |

Then, without the FM-1: `OUT/table.json` goes into `firmware/costs.c`, its rows marked `MEASURED`, the simulator's tests run again, and the Reference page's
table of how many notes play at once follows them (`test_dense.py` fails until it does). The FM-1 goes back to the backup, or to the package without
switches: another write, with its own go-ahead. Results go in the issue, and the spec's "Not verified yet" list is updated.

Run on 2026-12-26, twice: drums and reverb cost two to three times their estimates and blocks were late on two cores, so they were made
cheaper and the silent measures run again. The results are in the issue. Only `noise` is left, which needs a good lead.

## Stage 4: the front panel

Issue [#134](https://github.com/spippoli/strudelino/issues/134), with the list of what waits for the user.

`make -C firmware package-bench` and `npm run build` in `library/` first, from the last branch of the stack, then everything in
[Before installing](#before-installing), and with the go-ahead `m-flasher firmware firmware/build/strudelino-bench.fwsc`. `PY` and OUT are
as in stage 3. Each step was tried with `--sim`, which has hands of its own.

| | Acceptance criterion | How |
|--:|---|---|
| 1 | It starts, also after power-off | Switch the FM-1 off and on. The screen comes, a key plays, `PY bench/tell.py show` lists the switches |
| 2 | The estimated costs, `FOLLOW` and `BEFORE` among them; worst and late blocks | MASTER at zero, headphones off, Strudel closed: `uv run --with mido --with python-rtmidi --with numpy --with scipy python bench/silent.py OUT --only costs full`. Then `OUT/summary.txt`: `late` must be 0 |
| 3 | Every key, button and encoder | `PY bench/panel.py touch OUT`: it asks for each in turn, and says by itself what came. The keys play a quiet sine |
| 4 | No click lost, 95 % of them alone in their message, while the whole screen is drawn at every frame | `PY bench/panel.py clicks OUT`: 20 clicks counted by hand, then all the knobs fast for 20 s |
| | No frame left out while the whole screen is drawn at every frame | `PY bench/panel.py frames OUT`: 100 frames a second for 20 s. All its counts must be 0 |
| 5 | Every light, and how dim the dim ones are | `PY bench/panel.py lights OUT`: seven states, each with what must be seen |
| 6 | The screen can be read at its real size, and does not flicker | `PY bench/panel.py screen OUT`: three screens, among them the longest names and numbers. Turn a knob to see its row light up |
| 7 | From click to new value | `PY bench/load.py set OUT`, then MASTER low and `node bench/strudel.ts hands OUT`: a song on the live strudel.cc. While knobs turn, it says every ten seconds how long they took. It ends when its window is closed |
| 8 | 256 clicks from one end to the other, and 4 times as far when turned fast: kept or changed | in the same song, from another terminal: `node bench/strudel.ts feel OUT sweep=128`, or `fastest=6`, or both. It changes at once. `feel OUT sweep=256 fastest=4` goes back |
| 9 | By hand | in the same song, the list below |
| 10 | No late block with everything in use | in the same song, with knobs and keys in use: `PY bench/tell.py load --secs 20`. `late` and `dropped` must be 0 |

What to try with the hands, in the song of step 7:

- **MASTER** changes how loud it is, and nothing in the code or on the screen.
- **KNOB 1 to 4** move the sliders on the screen, in the code and in the sound, together. SELECT goes to the next four.
- Turn one while typing elsewhere in the code: neither loses anything. Ctrl+Z takes back a whole turn.
- **The six top buttons** mute `drums`, `bass`, `chords`, `bells`, `stab` and `browser`. Press them faster than the song follows: the lights
  and the song agree at the end.
- **PLAY** stops and starts, **SAVE** evaluates what was typed, **ALGORITHM** undoes and redoes.
- **The keys** play `lead`, that ends with `.keys()`. **PRESETS** goes to the other Parts, and to the drums.
- Hold a key and, one at a time: close the page, pull the cable, switch the FM-1 off and on. No note hangs, and it plays again.

Then, without the FM-1, as after stage 3: the costs measured go into `firmware/costs.c`, the simulator's tests run again, and the Reference
page's table follows them. The FM-1 goes back to the package without switches: another write, with its own go-ahead.

## Stage 5: on its own and back

Issue [#176](https://github.com/spippoli/strudelino/issues/176), with the list of what waits for the user.

`make -C firmware package-bench` and `npm run build` in `library/` first, from the last branch of the stack, then everything in
[Before installing](#before-installing), and with the go-ahead `m-flasher firmware firmware/build/strudelino-bench.fwsc`. `PY` and OUT are
as in stage 3. Each command was tried with `--sim`.

| | Acceptance criterion | How |
|--:|---|---|
| 1 | It starts, also after power-off, and can be played at once | Switch the FM-1 off and on. The screen shows `NO STRUDEL` and four controls, a key plays, `PY bench/tell.py show` lists the switches |
| 2 | The costs again; worst and late blocks | MASTER at zero, headphones off, Strudel closed, about ten minutes: `uv run --with mido --with python-rtmidi --with numpy --with scipy python bench/silent.py OUT --only costs full`. Then `OUT/summary.txt`: `late` must be 0 |
| 3 | Without the Library: an idle block, late blocks at the hardest use, the time from a MIDI note to its sound, nothing lost in dense MIDI | MASTER at a quarter, headphones off: `PY bench/plain.py OUT`. A minute and a half, with very quiet clicks in the second half. It says by itself what is not as it should be |
| 4 | The knobs without Strudel | the list below, with the cable out: the FM-1 on its battery |
| 5 | The code wins on return, and the notices | `PY bench/load.py set OUT`, MASTER at zero, `node bench/strudel.ts hands OUT`, then MASTER up slowly: the list below |
| 6 | Stock `.midi()` | MASTER at zero, `node bench/strudel.ts stock OUT`, then MASTER up slowly: the list below |
| 7 | A real suspend | in the song of step 5, the list below |
| 8 | No late block in all of this | during each list: `PY bench/tell.py load --secs 20`, from another terminal. `late` and `dropped` must be 0 |

On its own, headphones low at first:

- **KNOB 1 to 4** move `lpf`, `lpq`, `release` and `room`. SELECT goes to `attack`, `decay`, `delay` and `fuzz`, HOME comes back. The sound
  goes along while a key is held, all but `fuzz`, that comes with the next key. Can the names and numbers be read? Does turning feel right?
- **PRESETS** goes to the drums: `decay`, `distort`, `delay` and `room` move all eleven.

In the song of step 5, which has the drums, `bass`, `chords` and `bells` on the FM-1:

- Pull the cable: the yellow bar comes above the code. The knobs move the sounds of the song on the Device. Plug it back in: the bar goes, the song
  plays as the code says, and the numbers in the code have not changed.
- Load the page again with F5, turn some knobs, then Ctrl+Enter: the same.
- Close the bar with its `×`, with the cable out: it stays away until there is another reason.
- A second tab, with MASTER low, as this line is louder: `node bench/strudel.ts play OUT --tabs 2`. After 15 seconds the first says that another page has the Device.
- The MIDI permission: `node bench/strudel.ts play OUT --ask`, and say no when Chrome asks. The bar says what to do.

In the song of step 6, without the Library:

- The FM-1 plays it with the last sounds of its Parts, the filter of the bass moves, and the screen shows it.
- KNOB 1 moves the sound of the Part that the keys play. A key plays along.
- Stop in the page: nothing hangs. Pull the cable while it plays: nothing hangs.

A real suspend, in the song of step 5 with MASTER low:

- Suspend the computer for a minute, with the FM-1 left connected, and turn a knob meanwhile. Wake it up. The song goes on by itself within a few
  seconds, on time and without a burst of notes, and the code has not changed. Note whether the FM-1 stayed on USB power, and what the log says.
- The same, with the cable pulled during the sleep.
- If the time of the notes is not right: `hands OUT --trace`, a minute before the sleep and two after it, then `python bench/woke.py OUT/trace-*.jsonl`
  says, second by second, what the Device's notes and the page's clocks did.

Then, without the FM-1, as after stage 4: the costs go into `firmware/costs.c` if they changed, and the simulator's tests run again. The FM-1 goes
back to the package without switches: another write, with its own go-ahead.

## Stage 6: the install page

Issue [#199](https://github.com/spippoli/strudelino/issues/199), with the list of what waits for the user. **Run on 2026-12-27**, all seven writes: the results are in the issue.

**Never switch the FM-1 off while it is written.** An install does not go on after that, and a half-written FM-1 may not start again: neither REC nor a backup helps, only
a board on its USB lines ([ADR 0009](../docs/adr/0009-install-from-our-own-page.md)).

Before the session, from the last branch of the stack: `make setup` in `firmware/`, `npm ci` in `site/`, `npm ci` and `npm run build` in `library/`. Then
`node bench/install.mjs`, left running. It builds the test versions 0.0.1 and 0.0.2, and serves the page of each: `…/old/install/` and `…/new/install/`. At hand:

- M-VAVE's V16, `FM-1.fwsc`, from <https://www.m-vave.com/download>
- V15, `FM-1_015.fwsc`, from [M-VAVE's repository](https://github.com/m-vave/fm1_open/tree/main/sdk/firmware)
- the charger: the FM-1 must have a good charge

**Every numbered step is a write to the flash, with its own go-ahead.** Before each one, `m-flasher backup ~/fm1-backups`: that backup is the safety
of the next step and also the check of the one before. `FLASH` is `firmware/fm1-base/.venv/bin/python bench/flash.py`:

```sh
FLASH ~/fm1-backups/BACKUP.bin PACKAGE.fwsc     # "ok    all of FM-1_016 is there"
```

| | Acceptance criterion | How | Then the backup holds |
|--:|---|---|---|
| 1 | Left for V16 | On `new`: find the FM-1, choose `FM-1.fwsc`, "Install the official firmware". It must start, and play | V16, to its end at `0xa8071` |
| 2 | Installed from V16 | On `old`: it says "the official firmware (V16)" and asks about a backup. "Install Strudelino 0.0.1" | `firmware/build/check-6/strudelino-0.0.1.fwsc` |
| 3 | Updated from our previous version, with the cable out while it writes | On `new`: "Update to 0.0.2". When the bar is past half way (before that, on Linux, it only checks the package), pull the cable, and **leave the FM-1 on**. Read its screen. Plug it in and press "Go on with Strudelino 0.0.2" | `strudelino-0.0.2.fwsc` |
| 4 | Left for V15 | As 1, with V15. It empties what V16 keeps from `0xA9000` to `0xBA000`, and puts V15's boot area: only the first backup brings them back | V15 |
| 5 | Installed from V15 | On `new`: "the official firmware (V15)". "Install Strudelino 0.0.2" | `strudelino-0.0.2.fwsc` |
| 6 | Left for another firmware | [Felucca from The Firmware Hub](https://thefirmwarehub.com/), with the Hub's own button. It must start | |
| 7 | Installed from another firmware | On `new`: the page names Felucca. "Install Strudelino 0.0.2", without interruptions | `strudelino-0.0.2.fwsc` |

Between the steps, without writing anything:

- **What the notice says of each**: with the page of the installation closed, `node bench/strudel.ts play OUT`. The bar above the code should name the official
  firmware (V16) after 1, (V15) after 4, Felucca after 6, and in 3, before going on, an update that did not end. Its link leads
  to the published page. Write down the identity, which "Details of the installation" shows after `start`, and the port's name, from `amidi -l`: they go in
  [the research](../docs/research/telling-an-fm1-with-another-firmware.md).
- **In step 3, before going on**: choose the official file. The page must refuse it, and say to finish first.
- **After 7**: the pattern of `play` is heard, a key plays, a knob moves the sound. Off and on again: it starts.
- **The key at power-on**: switch on with REC held. The computer should show the download mode, and `m-flasher info` should find it. Nothing is written. Off and on
  without REC, it starts as before.

**If a step goes wrong**, stop there. First the page's own button, which goes on from where it was. Then `m-flasher restore BACKUP.bin` with the last good backup. It needs a firmware that still runs, or the download mode. Keep the page's details and a backup of the state that failed.

m-bootloader is not in this list: it writes the part of the flash that a normal install never touches. Trying it is a choice of its own, at the end and with its own go-ahead.

At the end the FM-1 stays on 0.0.2, or goes back to the first backup, as its owner prefers. Results go in the issue, and the spec's "Not verified yet" list is updated.

## Stage 7: the site, the examples and the self-test

Issue [#221](https://github.com/spippoli/strudelino/issues/221), with the list of what waits for the user. **No install**: the FM-1 stays on the 0.0.2 of stage 6.

Before the session, from the last branch of the stack: `npm ci` in `site/`, `npm ci` and `npm run build` in `library/`, `make setup` and `make release VERSION=0.0.2` in
`firmware/`. Then this, left running:

```sh
node bench/site.mjs --package firmware/build/strudelino-0.0.2.fwsc
```

It opens a Chrome window with the site as it will be once the firmware and the Library are published. Its links open the live strudel.cc, which gets the Library built here. The
FM-1 is on USB, and nothing else uses it. The script was tried with `--sim`, which needs no FM-1.

| | Acceptance criterion | How | |
|--:|---|---|---|
| 1 | The eight examples, by ear | Examples, in that window: each button, then Ctrl+Enter | Approved on 2026-12-27: [the small ones](https://github.com/spippoli/strudelino/issues/212), [the songs](https://github.com/spippoli/strudelino/issues/213). Only one that changed since is heard again |
| 2 | The drawing of the panel is the FM-1 | Play, beside the FM-1 | [Compared on 2026-12-27](https://github.com/spippoli/strudelino/issues/216) |
| 3 | The self-test: connection, minute, controls | `/self-test/`, up to the last key. MASTER low | [Done on 2026-12-28](https://github.com/spippoli/strudelino/issues/218), Chrome: nothing lost, 48 controls |
| 4 | The self-test: sound, delay, cable | the same page: "Skip the minute", "Skip the rest", then to the end | [Done on 2026-12-28](https://github.com/spippoli/strudelino/issues/219), Brave: 0 ms, and the cable came back |
| 5 | The delay when the computer plays through the FM-1 | Choose the FM-1 as the computer's sound output, then as step 4, up to the clicks. Answer "the FM-1 itself". About 30 ms late are expected | To do, if wanted: a known case, never tried with this page |
| 6 | The self-test in one go, and its report makes sense | The page from the top, then read the report as someone who was not there: does it say what went well, and what did not? | To do: steps 3 and 4 were two sittings |
| 7 | The pages, read | Start, Install, Play, Reference, Examples, Problems, from top to bottom, then Start on a phone's width. **On Install read only: its button writes** | To do. The choices to weigh are in the issue |
| 8 | The crash report | Install, "After a crash", "Read the crash report" | [Done on 2026-12-28](https://github.com/spippoli/strudelino/issues/219): no crash. One that is real was never read |
| 9 | The video | [The plan](../docs/video.md) | To do |

To see the site as a visitor does before anything is published: `node site/build.mjs`, then `node site/serve.ts 8001`.

In a crash report `late 1` alone is no fault: the one late block comes from the start-up, and is there right after the FM-1 is switched on, before anything has played.

Results go in the issue, and the spec's "Not verified yet" list is updated.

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
