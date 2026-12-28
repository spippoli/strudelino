# Strudelino

**Play the M-VAVE FM-1 from [Strudel](https://strudel.cc), and play Strudel from the FM-1.**

A firmware for the FM-1, and one line of code for strudel.cc. Your patterns play on the FM-1, and its knobs, keys and buttons act on your code.

> **Nothing is published yet**: there is no firmware to install, and no line to paste. Everything below works when it is built from this repository. It was checked on one FM-1, with Chrome on Linux, and some details only in a simulator.

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@1.0.0') // not published yet

bass: note("<a1 c2 g1 e2>*8").s("sawtooth").clip(.8)
  .lpf(slider(800, 100, 5000)) // KNOB 1 turns this
  .lino()                      // and this sends it to the FM-1

drums: s("bd*4, ~ cp, hh*8").lino()
```

![The screen of the FM-1, with a row for each of its four knobs: lpf of the bass at 1240, lpq of the bass at 4.5, gain of the lead at 0.8, room of the hh at 0.25.](firmware/tests/approved/four_sliders.png)

- **Sounds**: Strudel's basic synths, supersaws, FM and four drum kits, with filters, distortion, delay, reverb and ducking. They have Strudel's own names and units, and all of them are made in the FM-1.
- **Knobs** move the `slider()`s of your code, on the page too, and the screen shows which.
- **Buttons** play, stop, evaluate, undo, and mute the first six patterns.
- **Keys** play the FM-1 directly, with the sound of a pattern.
- **Without the page** the FM-1 is a small synth of its own, and Strudel's `.midi()` plays it too.

## The site

**<https://spippoli.github.io/strudelino/>**

- [Start](https://spippoli.github.io/strudelino/): what you need, and the first sound
- [Install](https://spippoli.github.io/strudelino/install/): puts the firmware on the FM-1, and the official one back
- [Play](https://spippoli.github.io/strudelino/play/): every knob, button and key
- [Reference](https://spippoli.github.io/strudelino/reference/): every sound and control, with code
- [Examples](https://spippoli.github.io/strudelino/examples/): short patterns and whole songs
- [Problems](https://spippoli.github.io/strudelino/problems/): when it is silent, every message, the known limits

## In this repository

| Folder | What it has |
|---|---|
| [`firmware/`](firmware/README.md) | the firmware, on fm1-base, with a simulator |
| [`library/`](library/README.md) | what the line loads into strudel.cc |
| [`protocol/`](protocol/protocol.md) | how the two talk |
| [`site/`](site/pages) | the site |
| [`docs/`](docs/spec/first-release.md) | what the first release is to have, and why |

To install a firmware that you built: [`bench/README.md`](bench/README.md#before-installing).

## Contributing

Ideas, and experience with the FM-1's audio or with Strudel's internals, are welcome. Please [open an issue](https://github.com/spippoli/strudelino/issues) before you start a large change. For something that goes wrong, [what to write](https://spippoli.github.io/strudelino/problems/#report-a-problem).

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
