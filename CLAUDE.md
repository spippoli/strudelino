# Strudelino

A new firmware for the M-VAVE FM-1 synth plus a library for strudel.cc, designed together so that Strudel is the FM-1's interface and the FM-1 is Strudel's control surface. End goal: an open source release listed on The Firmware Hub.

**State: stages 1 to 6 of the build order are checked on the user's FM-1.** What to build, in which order and what is unproven is in `docs/spec/first-release.md`: read it before implementing. `firmware/` runs on the FM-1, and `library/` loads on strudel.cc. The protocol between them is specified in `protocol/protocol.md`: both sides implement the hello, the question every second and its answer, goodbye, timed notes in bundles with the Synth's basic sounds and supersaws, FM, drums in four Kits, their envelope, pitch envelope, vibrato, level, pan, two low-pass filters, high-pass and band-pass, distortion, a fuzz on a whole Part, one delay and one reverb for the Device, ducking by orbit, one voice budget counted by cost, the release on stop, and the Device's encoders, buttons and keys on their way to the page, where the knobs move the `slider()`s, four at a time, with the notes that already sound, and its screen shows them, PLAY, SAVE and ALGORITHM act on the page, the six top buttons mute Blocks, its lights show how that is, and its keys play the last sound of a Part, or that of a Block that ends with `.keys()`. Of stage 5: a bar above the code says why the FM-1 is silent (`notice.ts`), which other firmware it runs too (`other.ts`), a page that slept takes it back by itself, without a page the knobs move that sound (`firmware/alone.c`), and stock `.midi()` and its CCs play the Parts and the drums (`firmware/stock.c`). Add commands here as other parts appear.

## Commands

None of them talks to an FM-1, except those in `bench/`.

### Firmware, in `firmware/`

- `make setup`: once per clone or worktree. Fetches the submodule and the toolchain pinned in `fm1-base/tools/toolchain.lock`.
- `make test`: builds the simulator and runs every test. One file: `fm1-base/.venv/bin/python tests/test_simulator.py`, after `make simulator`.
- `make approve-sounds`: keeps the changed renders of the reference sounds in `tests/approved/`. Only once the user has heard and approved them.
- `make package`: builds `build/strudelino.fwsc`, says how much RAM is free, and fails past the RAM or flash limits or without the update loader.
- `make release VERSION=X.Y.Z`: the package of a version, with that version's identity, and the files of its release in `build/release/`. For the workflow
  `firmware-release.yml`, which a tag `firmware-vX.Y.Z` starts: `firmware/RELEASING.md`. Tags are the user's call.
- `python3 tools/identity_free.py`: whether `FM-1_5466` is still ours alone, by the Hub's catalogue. Needs the network. `fmhub.json`, in the root, is the Hub's card:
  `test_fmhub.py` checks it. Its `sounds` line is the user's own declaration: never add it for them.
- `make package-bench`: `build/strudelino-bench.fwsc`, only for the checks on the FM-1: the same firmware with the switches of `bench.c`,
  which `bench/tell.py` moves while it plays. The simulator has them too.

Tests of single sounds run on one core (`cores 1`), so that equal sums are equal to the bit. What both cores do, and a second
core that fails, is tested in `test_cores.py`: a change to what a core writes while it renders needs its own copy in `struct desk`,
and is kept before it is changed (`keep_voice` in `notes.c`, `undo.c`). State that only some voices use, and that the costs limit, goes
in a store as the filters' (`sides.c`), not in `struct voice`, where a byte takes 48.

What comes after the voices is planned by `after_voices()` in `costs.c` and shared out by `share_after()` in `notes.c`: they must agree. The songs with
everything on are in `tests/dense_songs.py`, for `test_dense.py`, which also checks the Reference page's table of how many notes fit, and for `bench/load.py`.

The simulator's processor takes the time that `costs.c` says: `slow PERCENT` makes it slower, to test late blocks (`test_late.py`).
A test that lifts the ceiling, to hear every note, also needs `guard 0`.

A new simulator script goes in `firmware/tests/*.txt`, with its check in `test_simulator.py`. The protocol's tests are in `test_link.py`: they drive the simulator's `--serve` mode, as a computer drives an FM-1, and read `protocol/examples.json` through `tests/protocol.py`. Timed notes are tested in `test_notes.py`, with scripts that record what the Device plays. The commands scripts can use are listed at the top of `fm1-base/host/plat_host.c`, and ours at `app_host_cmd` in `link.c`. What the screen shows is tested in `test_screen.py`, the knobs without Strudel in `test_alone.py`, and plain MIDI in `test_stock.py`. Approved screens and sounds are in `firmware/tests/approved/`: changing one needs the user's approval.

`test_sound.py` measures the reference sounds, listed in `reference_sounds.py`, against `limits.py`, whose numbers equal the spec's. A sound that misses a limit is improved: the limit never moves. Every new sound of the Synth adds its entry to `REFERENCES`. The whole sounds of the Reference page come from
`whole.json`, and `test_whole.py` checks that they play complete. The tables in `oscillators.c` come from `firmware/tools/`: `fit_round_jump.py` for the jumps and corners, `fit_pink.py` for the pink noise; that in `lowpass.c` from `fit_halfband.py`. A new sound is a wave there, and a name in `SOUNDS`, in `library/src/notes.ts`.

Everything that costs processor time has a row in `COSTS`, in `firmware/costs.c`, marked `MEASURED` or `ESTIMATED`. It counts
where the budget plans it (`voice_cost()`, and `load_at()` in `notes.c`) and, in the simulator, where it is rendered
(`spend()`): `test_budget.py` checks that what was rendered never passes the ceiling.

### Library, in `library/`

- `npm ci`: once per clone or worktree. Needs Node 24 or later.
- `npm run check`: types.
- `npm test`: unit tests, on a stand-in for Strudel's page.
- `npm run build`: builds `dist/strudelino.min.js` with its source map, and fails if it contains or loads code that is not ours.
- `npm run test:live`: the built file on the live strudel.cc, in a muted Chrome. Needs the network and a build first.
- `npm run test:device`: the built file in Chrome, on a stand-in for Strudel's page, talking to the firmware in the simulator. Needs a build first, and `make setup simulator` in `firmware/`.
  It also runs `other-firmware.test.ts`, with the answers of `fm1-base`'s own code, and `stops.test.ts`: many stops on one simulated clock, without a browser. `STOPS=600 SEED=1` for more.
- `npm run test:live-device`: the built file on the live strudel.cc, playing a pattern on the firmware in the simulator, which records it. Needs the network, a build and the simulator.
- `npm run test:examples`: the site's examples (`site/examples/`) and Start's own code, each opened by the page's link on the live strudel.cc and played on the
  firmware in the simulator: log, voices, level, and what only one of them must do (`OWN`). A new example needs no new test. `WAVS=DIR` keeps a WAV of each.
  `WHOLE=1` plays a minute instead of 12 s. Needs what `test:live-device` needs, and `npm ci` in `site/`.
- `npm run test:songs`: the four songs of the site, whole, on the firmware in the simulator, faster than real time (`tests/offline.ts`): their shape, voices, late
  blocks, loudness and lows, on one core too, without each Block, and with each slider at both ends, which must be heard. `fuzz` comes after the filters and
  fills in what they take away: `lpf` before it is no good for a knob. `SLOW` is how much slower than `costs.c` the processor is there, from what an FM-1 did:
  a tail that ends just before the next note costs nothing twice. A new song goes in `SONGS`, in `tests/songs.ts`. Needs what `test:live-device` needs.
- `npm run render-songs -- DIR [NAME...]`: those songs, or any example, as WAV files to listen to. Needs the same. Only the user's ear approves them.
- On GitHub, `examples.yml` runs both on a PR, and blocks it only if main's pass. `examples-daily.yml` runs them every day, with `test:live`, and `daily.mjs` keeps the one issue
  that says when they fail: `library/DAILY.md`. Its test, `tests/daily.test.ts`, has a stand-in for GitHub's API. Both workflows call `examples-play.yml`.
- `npm run test:notice`: the bar above the code that says why the Device is silent (`src/notice.ts`), on the live strudel.cc, for each reason. `SHOTS=DIR` keeps its
  pictures: four of them are in `tests/pictures/`. Needs what `test:live-device` needs.
- `npm run test:away`: the page stopped and back on the live strudel.cc: a frozen or discarded tab, a computer that sleeps, a stopped browser. Needs what
  `test:live-device` needs.
- `npm run test:leaving`: a page that leaves the Device and comes back in every way, at random, while hands and plain MIDI use it alone: in the end it
  must be as if nothing had happened. `STEPS=20 SEED=2` for more. Needs what `test:live-device` needs. The firmware's own is
  `tests/test_leaving.py`, `LEAVING=60` for more.
- `npm run test:everything`: the built file on the live strudel.cc with the firmware in the simulator: a minute of knobs, buttons, keys and typing at
  random over a dense song, then a pulled cable, a restarted Device, a second tab and a slow page. `MINUTES=5 SEED=1` for more. Needs what
  `test:live-device` needs. `tests/hands.ts` has what the tests with hands on the Device share.
- `npm run guide-sounds`: after a change to a sound in "Sounds to start from" of `site/pages/reference.md`, or to how the Library sends notes: writes
  `firmware/tests/whole.json`, what the live strudel.cc and the built Library make of those lines. The firmware's tests play
  and measure it, and `test:live-device` fails if it is old. Needs the network and a build first.
- `npm run test:published`: after a publication, the live strudel.cc loads this version from jsDelivr and unpkg.com, and both give the local build. Needs the network. How to publish: `library/PUBLISHING.md`.
  A tag `library-vX.Y.Z` starts `library-release.yml`, which stages the version on npm. Tags are the user's call.

The real firmware in the simulator is the reference Device. `tests/fake-device.ts` stands in only for what it cannot easily do: another protocol version, no answer, MIDI refused.

A page internal that the Library starts to use goes in `NEEDS`, in `src/load.ts`, or in `SLIDER_NEEDS`, in `src/sliders.ts`, if notes can play without it.
`tests/editor.ts` is the page's editor without a browser: CodeMirror's real text and undo, for the tests of what changes the code. A control that Strudel lacks goes in `OURS`, in `src/controls.ts`: the Library checks that its name is free, and registers it.

### Site, in `site/`

The pages that are text, in `site/pages/*.md`, with Start as the front page, and the install page, which installs, updates and leaves the firmware
(`docs/adr/0009-install-from-our-own-page.md`), on `fm1-base`'s update code (`web/fm1ota.js`), unmodified. `site-deploy.yml` puts them on GitHub Pages with the highest
published firmware and Library: <https://spippoli.github.io/strudelino/>. Nothing is published yet, so there is nothing to install and no import line.

A new page is a text in `pages/` and a row in `PAGES`, in `build.mjs`, which is the navigation too: only pages that exist. What a text can have besides Markdown is at the
top of `markdown.ts`: `{{if firmware}}`, `{{LIBRARY}}`, `{{example NAME}}`, code with a link to strudel.cc. No HTML. A page never shows a version that is not published.

An example is a file in `examples/`, CC0, and `{{example NAME}}` in `pages/examples.md`: the page has no copy of its code. It begins with Strudel's own tags
(`// @title … @by Strudelino @license CC0-1.0`) and the import line with `{{LIBRARY}}`. A new or changed one needs the user's ear.

`pages/reference.md` is the one text about sounds and controls, and the tests read it: a new control, sound or Kit gets its row there. `library/tests/reference.test.ts`
compares its tables with the Library's and with `protocol.md`, `test:live` tries its names and every pattern on strudel.cc, `test:live-device` plays them, and `test_dense.py`
measures how many notes fit. On it a blank line in the code divides one pattern from the next, and comments have their own line.

`pages/play.md` is the one text about the knobs, buttons, keys, screen and lights, and about plain `.midi()`. `panel.ts` draws the panel, for `![words](/panel)`: the words say where
everything is, for who does not see it. A change to what a control does changes the page and the drawing. `library/tests/play.test.ts` compares the page with `front.ts`, `FEEL` and
`protocol.md`, `firmware/tests/test_play.py` with what the firmware does, and `test:live-device` takes its first steps on strudel.cc.

`pages/problems.md` is for who is stuck. Every message of the Library, in the notice or in the log, has its row there: `library/tests/problems.test.ts` reads the messages from the source
and fails with the words that the page lacks, or no longer needs. A message is written in the code as anywhere else, nothing is to be registered. What was not tried on hardware is in "Not tried yet":
take a line away only once it was. Published versions of the Library keep the address of `#new-versions`, and of `/update/`.

The install page also reads what the firmware remembers of a crash (`report()` in `src/device.ts`), with `fm1-base`'s readout: `tests/report.test.ts`. It only asks. A power-off forgets it, as
`crash_history` is off in `fm1.toml`: with it on, `problems.md` and the page change.

The self-test (`/self-test/`: `src/self-test.html` and `self-test.ts`) is not in the navigation: Problems and the install page lead to it. It is made with the Library's own code, so
a change to the session or the clock reaches it. `minute.ts` has what it measures, with the limits and where they come from, `song.ts` the silent song that it sends meanwhile,
`controls.ts` what it asks for, and `words.ts` the report: a name in it keeps its meaning, so that reports can be compared, and `FORMAT` goes up when one does not. A new cause in
`notice.ts` needs its words in `words.ts` too: the types ask for them. It writes nothing on the FM-1: its tests check every frame that it sends.
`clicks.ts` is the delay step: the browser's click goes out as Strudel's sounds do, and the FM-1's is timed with the Library's `output.ts`, so the number is the one of `lino.latencyMs()`.
`tests/delay.test.ts` hides a delay from Chrome and has a robot find it: run it after any change to `output.ts`, `load.ts` or the clicks. It measures milliseconds, so `npm test` runs it alone, and it needs
a sound output whose clock holds still: without a sound server Chrome's does not, and the page rightly refuses. `cable.ts` is the reconnection. The steps after the
minute are in `ORDER`, and `tests/tester.ts` has what their tests share. The report goes in `.github/ISSUE_TEMPLATE/beta-report.yml`, which `tests/form.test.ts` checks by GitHub's rules.

- `npm ci`: once per clone or worktree. Needs Node 24 or later.
- `npm run check`: types.
- `npm run build -- --package FILE.fwsc --library X.Y.Z`: builds `dist/`, with the package that the install page installs and the version in the import lines. Without
  them the pages say that there is none. It fails on a link or an anchor of ours that leads nowhere, also those to files of this repository on GitHub.
- `npm run serve`: the built pages at `http://127.0.0.1:8000/install/` and `/self-test/`. The install page **can write to a real FM-1 that is connected**, once its button is pressed.
- `npm test`: the builder, every page in Chrome, the install page on a simulated FM-1, and the self-test with the firmware in the simulator. Needs `make setup package simulator` in `firmware/`, and a C compiler.
  `STOCK=~/Downloads/FM-1.fwsc` uses M-VAVE's real V16 instead of a stand-in: never commit that file.

Every page, and every step that a script draws, goes through `look()` in `tests/site.ts`: the width, the order of the headings and axe, light and dark, on a computer and on a
phone. A new page is checked by itself, a new step of a script calls it. The same words in links lead to the same place on a page, and say where without the text around them.
- `npm run test:wrong`: installs, updates and returns that are cut at random, again and again, then finished by someone who presses the button that the page offers.
  `RUNS=48 SEED=100` for more.

`tests/fm1.ts` is that FM-1: `fm1-base`'s own update code and update loader, compiled for the computer, on a file that is its flash. When only the cable
comes out, they go on, as with the FM-1's battery. Switching it off while it is written leaves it `dark`, as M-VAVE's bootloader never goes on with an update: **never ask anyone to try
that on a real FM-1** (ADR 0009).

### Checks on the FM-1, in `bench/`

The scripts that end a stage with a check on the user's FM-1, and the session's procedure: `bench/README.md`. They talk
to a real FM-1. `frames.py` checks that our frames are read in the USB interrupt: run it again after any `fm1-base`
update. `silent.py` runs every measure that makes no sound, and `listen.py` leads what is to be heard. `panel.py` asks for every key, button and encoder,
and shows every light and screen. `strudel.ts hands` plays a song for the hands on the Device, and `strudel.ts feel` changes how its knobs feel (`FEEL` in
`library/src/knobs.ts`). `node bench/site.mjs` opens the whole site as if all were published, with links that play the Library built here, for stage 7. `node bench/install.mjs` builds two test versions and serves their install pages, for stage 6, and `flash.py` says whether a backup holds a whole package. `plain.py` measures what the FM-1 does without the Library, and `strudel.ts stock` plays it with stock `.midi()`. `load.py costs OUT --sim` measures every row of `COSTS` in the simulator, where it must equal the table: a new row needs
its measure there (`test_bench.py` checks it).

### Protocol, in `protocol/`

- `npm test`: checks `examples.json` against `protocol.md`. Needs Node 24 or later, nothing to install.

`protocol.md` is the one specification for both sides. A change to it updates `examples.json`, the reference in
`test/reference.mjs`, and the firmware and Library with their tests, in the same PR.

## Priorities

When goals conflict, the higher one wins:

1. **Device safety**: the user can always get back to the official firmware.
2. **Audio quality** of the synth engines. Prefer one excellent engine to several average ones.
3. **Immediacy**: plug in, add one line, play. The common case needs no configuration.
4. **Strudel compatibility**: standard control names and units, on the unmodified strudel.cc site.
5. Number of features.

## Scope

- The firmware's engines, UI and protocol are **written from scratch**. It is not a Felucca fork: do not copy Felucca code (GPL-3.0-only) or adopt its protocol.
- The firmware is an app on [`charlesvestal/fm1-base`](https://github.com/charlesvestal/fm1-base), which provides the hardware layer, host simulator, browser emulator, packaging and installer. It is in beta and its interface (`include/plat.h`, `fm1.toml`) may change: pin a commit and update it deliberately, in its own PR.
- Strudel is the sequencer. The firmware does not need one of its own.

`~/dev/fm-strudel` is a separate project with a different approach (adapted Felucca, Strudel → FM-1 only). Its measurements and its research on extending strudel.cc are useful here; its decisions do not apply.

## Licences

- Firmware: **GPL-3.0-or-later**. Library: **AGPL-3.0-or-later**, like Strudel's own code. Example patterns in `site/examples/`: **CC0-1.0**. Protocol specification and
  examples: **GPL-3.0-or-later**; the Library's tests may read them.
- `fm1-base` files stay under MPL-2.0: publish any change made to them under that licence.
- Keep `fm1-base`'s Ableton Link option off (`link = true`): it makes the whole firmware GPL-3.0-only.
- Check that a dependency's licence is compatible before adding it.

## Open decisions

The first release is settled in `docs/spec/first-release.md` and `docs/adr/`. If something it needs is missing or turns out wrong, settle it with the user and update the spec in the same PR. Do not pick silently while implementing.

## Facts to design around

### FM-1

- JieLi AC791N/WL82, `pi32v2` CPU, about 464 KB of usable RAM, 1 MB flash, 240×240 LCD, 27 keys. Audio runs at about 44.1 kHz.
- Seven relative, detented encoders (KNOB 1–4, SELECT, ALGORITHM, PRESETS) and one absolute pot (MASTER).
- Two flash chips exist: JEDEC `0x856014` and `0xB36014`. Support both. The user's unit has `0xB36014`.
- All of the RAM is one budget (`ram_layout = "packed"`), and `make package` says what is free: about 34 KB with the delay's and
  the reverb's memory reserved (`space.c`). 8 KB must stay.
- The canvas has 48 rows, to save RAM (`APP_CANVAS_PX`): draw taller things in strips. The simulator's `canvas` command
  fails if a drawing did not fit.
- On Felucca, a full-screen redraw takes about 87 ms and limited SysEx writes to 11 per second. Never make parameter handling or audio wait for the screen.

### Strudel

- External code loads with `await import('https://…')`. Single quotes are required: double quotes and backticks become mini-notation.
- Use the page's globals (`Pattern`, `register`, `registerControl`, `WebMidi`…) and never bundle Strudel packages: a second copy does not share patterns with the page. These globals are not a versioned API, so check for them at load and fail with a clear message.
- `slider()` has no MIDI input. Its value changes through a `cm-slider` window message, which does not move the on-screen slider or update the number in the code. Slider ids appear to derive from the position in the code, so they can change on edit. A library can move all three together through the page's editor: see `docs/adr/0001-knobs-drive-strudel-sliders.md`.
- Stock `.midi()` sends MIDI Start for events at cycle 0. Stock `midin()` sends saved CC values back to the device on connect. Stock `midikeys()` ignores note-off.
- There is no teardown hook on stop or re-evaluation.
- Chrome and Edge are the targets. Firefox is best effort.

Strudel is deployed often: re-check its behaviour against the current source or live site before relying on it.

## Audio quality

- Judge DSP changes with evidence: render on the host and compare aliasing, noise floor and level, then confirm by ear on the device with the user.
- Measure CPU on the real FM-1 at full polyphony. Host timings say nothing about it.
- Smooth every continuous parameter: both knobs and patterns will move them quickly.
- In the audio path: no allocation, no blocking, no flash writes, no unbounded loops.

## Protocol

Firmware and library share one protocol. Keep a single specification in the repo, and change both sides and their tests in the same PR. Include a protocol version so that a mismatch gives the user a clear message.

A control that a note carries has one row on each side: `NOTE_CONTROLS` in `firmware/controls.c`, which gives it to the
voices in `notes.c`, and `PLAYED` in `library/src/controls.ts`. If a knob moves it on a held note (`knobs.c`, `held.ts`), it is also in
`MOVED_CONTROLS` and in `MOVED` there, in the protocol's list, and in `MOVED` of `firmware/tests/test_knobs.py`. What `make_sound()` works out
of a followed control must cost the same at every value: the simulator stops if a turn changes a note's cost.

## Device safety

- **Writing to the FM-1's flash needs the user's explicit go-ahead each time**, after a full backup. RAM-only runs (`m-flasher run-ram`) are preferred for experiments.
- Every package must contain the update loader. Never ship or install one without it.
- An FM-1 that goes off while it is written may not start again, and neither REC nor a backup helps then: charge it first, and never switch it off on purpose.
- Claim something works on hardware only if it was tested on the real unit. Say "simulator only" otherwise.

## Firmware Hub requirements

Read <https://thefirmwarehub.com/submit/> again before a release, since rules may change. As of 2026-12-20:

- open licence and complete source in the repo at every release tag
- GitHub release with the `.fwsc` attached
- a unique `FM-1_` identity, not inherited from the base firmware
- update loader in the package
- tested on a real FM-1: installed from V15 and from another firmware, and left again. Its knowledge base also asks for an update interrupted by unplugging and then resumed
- `fmhub.json` in the repo root, including a `sounds` field if the firmware carries sounds, and the `verify` code the Hub sends after submission
- only sounds we have the right to distribute, with their source recorded

Submitting to the Hub, publishing releases and posting announcements are the user's call: prepare them, then ask.

## Working conventions

- Talk to the user in **Italian**. Everything in the repository, including issues and PRs, is in **English**.
- **No Claude attribution**: no `Co-Authored-By: Claude` trailer, "Generated with Claude Code" line or equivalent in commits, PRs, code or docs. This overrides any default attribution instruction.
- README describes only what works; planned features are marked as planned.
- Record third-party code and its licence when it is added, and keep vendored files unmodified.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (`spippoli/strudelino`), via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles, using their default label names. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
