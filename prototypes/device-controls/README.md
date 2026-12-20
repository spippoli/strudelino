# Prototype: what keys, buttons and screen do

Throwaway material for [Decide what keys, buttons and screen do](https://github.com/spippoli/strudelino/issues/12). Nothing is decided here.

**Open `index.html` with a double click.** It needs no network, no FM-1 and no Strudel. Switch between three proposals and a recommended mix, then try the guided scenarios. The second screen is the same one enlarged twice.

| File | What it is |
|---|---|
| `index.html` | the mock |
| `check.mjs` | runs every scenario and works every control in a headless browser |
| `strudel-hooks.mjs` | tries the button actions on the live strudel.cc, with a fake Web MIDI |
| `embed_font.py` | puts Terminus bitmaps from `fm1-base` into `index.html` |
| `Terminus-LICENSE.txt` | licence of that font (SIL OFL 1.1) |

Both `.mjs` files need `playwright-core` and Chrome.

## The controls that exist

Read from [`fm1-base`](https://github.com/charlesvestal/fm1-base/tree/3a1320992d02fc030cc195558d0dfad0368e1085) `3a13209` and its `bsp` `033f827`. Not checked on the FM-1 here.

| Control | What an app gets | Source |
|---|---|---|
| 14 buttons: FX SEL ENV LFO EDIT GLO / HOME SAVE ARP SEQ PLAY REC / OCT- OCT+ | held or not, so press, release and combinations. A long press is the app's own timing; the template times REC for 1 s | `include/plat.h:56-57,68`, `template/app.c:313-318` |
| 7 encoders: KNOB 1-4, SELECT, ALGORITHM, PRESETS | clicks since the last call, clockwise positive. Counted up to about 300 clicks a second | `include/plat.h:58,70`, `bsp/boards/fm1/fm1_input.h:33-42` |
| Encoder push | **none found**: the matrix has 14 buttons, 27 keys and two contacts per encoder | `fm1_input.h:231-242` |
| MASTER | a pot, 0 to 4096. It already sets the gain, as a square curve. By default it also changes the USB recording; `plat_usb_audio_full(1)` separates the two | `plat.h:71,758-760`, `fm1b_config.h:21-23` |
| 27 keys, F3 to G5 | held or not. With `lib/touch`, velocity on all keys and pressure on the 20 lowest | `plat.h:60,69`, `lib/touch.h:8-11` |
| Lights: one per button and key, plus a second on PLAY | four levels: off, glow, mid, lit. A blink is the app's own timing | `plat.h:89-103`, `bsp/examples/hwtest/README.md:16` |
| Light colours | **only PLAY is stated: red and green.** The others are not described in the source. The web pages draw them coral and teal, which is a page style | `device/plat_fm1.c:183-187`, `web/fm1panel.js:19-22` |
| Panel layout | a drawing used by the emulator. The mock follows its positions. No measurements or photo | `web/fm1panel.js:79-118` |
| Screen | rectangles, lines and text on a small canvas sent to any area | `device/gfx.c:72-157,231`, `device/lcd.c:103-138` |
| Fonts | 10 to 32 pixels high. The two largest have capitals and digits only. Barlow is the default, Terminus the pixel alternative used in the mock | `tools/gen_font.py:29-43,62` |

Held at power-on, REC starts the update mode and OCT- with OCT+ the panel calibration (`device/main_fm1.c:1644-1650`). Neither matters once it is running.

**Cost of drawing.** Sending a full screen takes about 21 ms at the default clock and 77 ms at the slow one. That is the number of pixels divided by the clock (`device/lcd.c:11-13`), not a measurement. Building the picture comes on top: a comment reports 20 to 40 ms for a strip under a heavy render (`device/gfx.c:80`). The mock shows the sending time of each redraw. For one knob click:

| | A, mix | B | C |
|---|---|---|---|
| Area | 240×47 | 240×62 and 59×82 | 240×138 |
| Fast / slow clock | 4 / 15 ms | 7 / 26 ms | 12 / 44 ms |

## What a button can do in Strudel

Source read: [`226316f`](https://codeberg.org/uzu/strudel/src/commit/226316f38f1c2127ebcfc776056dd02c00d9ce3e), `main` on 2026-12-20. Then run on the live site with `strudel-hooks.mjs` on 2026-12-20: headless Chrome 159, fresh profile, muted. 27 of 27 checks came out as listed here.

| Action | How | Reliable? |
|---|---|---|
| Play, evaluate | `strudelMirror.evaluate()` | yes, after one mouse click on the page. Before that it waits forever, because Strudel starts audio on the first `mousedown` (`superdough.mjs:321`) |
| Stop | `strudelMirror.stop()` | yes |
| Playing, edited, error | `repl.scheduler.started`, `repl.state.isDirty`, `repl.state.evalError` | yes, by reading them now and then. We found no event for it |
| Mute a block | write `_` before its label, then evaluate: `_bass:`, `_$:` | yes, 8 ms at worst in 10 tries. It also evaluates any unfinished edit. With a mistake in the code nothing changes, so the Library must take the `_` back |
| Solo a block | write `S` before its label, then evaluate | yes. But any label that starts with `S` is already a solo: `Synth:` silences everything else (`repl.mjs:282`) |
| Undo, redo | a `beforeinput` event of type `historyUndo` or `historyRedo` on the editor | yes, also with Vim, Emacs and VS Code keys. It takes back typing too, and does not evaluate |
| Tap tempo | `repl.setCps()` | partly. It holds across evaluations only when the code has no `setcpm()`. Otherwise the number in the code must be rewritten, which is hard for `setcpm(140/4)` |
| A button defined in code | `.when(ref(() => state), x => …)` | yes, with no evaluation |
| Write played notes into the code | `strudelMirror.appendCode()`, then evaluate | yes, and one undo removes it. Turning played timing into mini-notation is our work, and is not tried |

All of this uses page internals, like the slider route in ADR 0001. They can change.

## Keys: three ways

| | At once on the Device | Through a pattern | Both |
|---|---|---|---|
| Key to sound, calculated | 7 to 14 ms with 256-frame blocks, 4 to 8 ms with 128 | 18 to 26 ms with 256, **plus** the browser's and USB's own delay, not measured | as at once |
| Sound of the key | the chosen Part as it was last played | whatever the code makes of it: chords, scales, effects | the chosen Part |
| Recording into code | no: the page never sees the keys | yes | yes |
| Pattern stopped | plays | silent with stock `midikeys()`. The Library could do better: the last pattern can still be queried | plays |
| No Strudel | plays | silent, unless it falls back to "at once" | plays |
| Releasing a key | exact | stock `midikeys()` ignores it and gives every note a fixed length, half a cycle by default (`midi.mjs:646,674`). The Library would have to send the release itself | exact |
| Risk | none | delay changes with the load of the browser | the same note twice, if the pattern also plays the keys on that Part |

How the times are made up. At once: 1.1 to 2.2 ms to accept the press (`fm1_input.h:22-24`), up to one block of waiting, one block to play. Through a pattern: the press, about 1 ms in the page (seen with a fake keyboard), 10 ms that `midikeys()` adds on purpose (`midi.mjs:641`, seen too), then 6 to 12 ms in the FM-1 as for any note.

What each asks of the USB protocol ([#11](https://github.com/spippoli/strudelino/issues/11)):

- **At once**: nothing. The Device must know which Part the keys play, and keep its last values.
- **Through a pattern**: press, velocity and release to the page. Notes back with an identity, so that a release stops the right ones, and with no length known in advance. These must not wait behind screen messages.
- **Both**: press, velocity and release to the page, with the time of the press if they are to be recorded. Nothing comes back for them.

## The proposals

| | A. Four sliders | B. Mixer | C. Your buttons | Mix (recommended) |
|---|---|---|---|---|
| Screen at rest | four rows: name, block, value | blocks on or off, last slider large, four small columns | beat and button names. **Slider names are hidden** until a knob moves or HOME is held | as A |
| A knob moves | its row lights up | its column, and the large middle | takes over the screen for 1.5 s | as A |
| Slider holding a variable | SOUND ONLY in the row | the same, in two places | the same, while it moves | as A |
| Six top buttons | nothing | mute a block; ARP held: solo | defined in the code | mute a block |
| Other buttons | PLAY, SAVE evaluate, EDIT undo, HOME first group | PLAY, SAVE, SEQ tap, REC, HOME all on | PLAY, SAVE, REC, HOME show sliders | PLAY, SAVE, HOME first group |
| ALGORITHM | fine steps | scroll blocks | undo, redo | undo, redo |
| PRESETS | Part for the keys | the same | the same | the same |
| Key lights at rest | the two C | notes being played | notes in the scale | the two C |
| Keys, to start with | at once | both | through a pattern | both |
| No Strudel | four fixed controls of the sound | the last four sliders stay. Some, such as a pattern's `gain`, may mean little there | four fixed controls | as A |
| Wrong version | message over the whole screen, keys play | top line only | message until HOME | as A |
| Extra protocol | least | block names and states | button names, beat, scale, keys both ways | block states, short texts |

In all of them SELECT changes the group, MASTER is volume, OCT- and OCT+ move the keys, PLAY is green while playing and red after a mistake in the code, and SAVE is lit while the code has edits that are not playing.

Common to all, for the protocol:

- Names need the block as well as the control. Two sliders called GAIN in one group cannot be told apart otherwise. A block named `$` has no name; the mock shows its first sound.
- A closed page leaves the cable connected, so `plat_usb_alive` does not notice it (`plat.h:693`). Both sides need a regular sign of life.
- The value on the screen comes from the page, which knows range and curve. The encoder counts go the other way.

## Checked, and not

`check.mjs` in headless Chrome 159: 676 checks passed, no console errors, no network requests. The screenshots of every scenario step were looked at.

Not checked: the real panel, its light colours and brightness, whether 12-pixel text can be read on the real screen (B and C use it for names, A does not), real latency, other browsers, evaluations that overlap because a button is pressed quickly (each one was awaited here), and anything on an FM-1. Keys, sounds, blocks and Parts in the mock are invented examples, and its recording ignores rhythm.
