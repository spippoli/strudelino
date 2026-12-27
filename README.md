# Strudelino

**Play the M-VAVE FM-1 from [Strudel](https://strudel.cc), and play Strudel from the FM-1.**

Strudelino is two things designed together:

- **a new firmware for the FM-1**, written for sound quality, with synth engines shaped around Strudel's own vocabulary
- **a library for strudel.cc** that makes the FM-1 feel like part of Strudel: patterns play the synth, and its knobs, keys and buttons act on your code

> **Status: just started.** Nothing is released: the [firmware](firmware/README.md) is built from this repository, and its keys play the last sound of a pattern. The [library](library/README.md) loads on strudel.cc and sends the notes of a pattern to the FM-1, which plays them with Strudel's basic synth sounds at the moment Strudel means, and silences them on stop. The knobs, buttons, keys and screen act on the code as described below. Without Strudel the knobs move the sound of the keys, Strudel's own `.midi()` plays the FM-1 too, and a notice in the page says why it is silent. All this was checked on one FM-1. [The install page](https://spippoli.github.io/strudelino/install/) puts the official firmware back, and will install ours once a version is published: tried on one FM-1. Every sound and every control, with examples: [the Reference](https://spippoli.github.io/strudelino/reference/). What every knob, button and key does: [Play](https://spippoli.github.io/strudelino/play/). How to use the rest of what works today: the [usage guide](docs/usage.md). What else is below is planned: the details are in the [spec of the first release](docs/spec/first-release.md).

## What it should feel like

Plug in the FM-1, open strudel.cc in Chrome or Edge, add one line, press play:

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@1.0.0') // not published yet

note("c2 eb2 g2 bb2")
  .s("sawtooth")
  .lpf(slider(800, 100, 8000)) // turn KNOB 1: this slider moves
  .room(.3)
  .lino()
```

### Strudel → FM-1

- Use the controls you already know (`note`, `s`, `lpf`, `attack`, `room`…) in the same units.
- Take an existing pattern, add the output call, and hear it on the hardware.

### FM-1 → Strudel

| On the FM-1 | In Strudel |
| --- | --- |
| **KNOB 1–4** | Move the `slider()`s in your code, on screen too |
| **Screen** | Shows the name and value of what each knob controls |
| **Keys** | Play the FM-1 directly, with the sound of a pattern |
| **Buttons** | Play, stop, evaluate, undo, and mute the first six patterns |

The knobs are endless encoders, so a value never jumps when you touch one.

## Principles

1. **Sound first.** Low aliasing, low noise and smooth parameter changes matter more than the number of engines.
2. **Immediate.** No mapping files, MIDI channels or device menus for the common case.
3. **Strudel stays Strudel.** Standard names, standard units, and the unmodified strudel.cc site.
4. **Always reversible.** You can return to the official firmware at any time.

## Roadmap

- [ ] **Prove the risky parts:** a knob moving an on-screen slider on the live site, and one high-quality voice measured on the real FM-1
- [ ] **First loop:** one engine, notes from patterns, knobs to sliders
- [ ] **Instrument:** more engines, effects, multiple parts
- [ ] **Control surface:** keys, buttons and screen feedback
- [ ] **Public beta:** web installer, documentation, example patterns, demo video
- [ ] **Release:** listing on [The Firmware Hub](https://thefirmwarehub.com/) and announcement to the Strudel and FM-1 communities

## Requirements

- An M-VAVE FM-1 and a USB data cable
- Chrome or Edge, for Web MIDI with SysEx

## Contributing

It is early, so ideas and experience with FM-1 audio or Strudel internals are especially useful. Please [open an issue](https://github.com/spippoli/strudelino/issues) before starting a large change.

## Licence

Each part has its own, with its text in its folder. The `LICENSE` in the root is the firmware's, for The Firmware Hub.

- **Firmware:** GPL-3.0-or-later. The files that come from fm1-base stay under MPL-2.0.
- **Strudel library:** AGPL-3.0-or-later, like Strudel itself.
- **Site:** AGPL-3.0-or-later. The install page uses fm1-base's update code, which stays under MPL-2.0. The example patterns, in `site/examples/`: CC0-1.0.
- **Protocol specification and its examples:** GPL-3.0-or-later.

## Credits

- [Strudel](https://codeberg.org/uzu/strudel) and its contributors
- [fm1-base](https://github.com/charlesvestal/fm1-base) by Charles Vestal, the platform the firmware is built on
- [felucca-bsp](https://github.com/hugelton/felucca-bsp) by Leo Kuroshita (Hügelton Instruments) and contributors, the hardware layer under fm1-base

Unofficial project, not affiliated with or endorsed by M-VAVE, JieLi or Strudel.
