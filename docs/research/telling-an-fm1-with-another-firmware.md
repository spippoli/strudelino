# Telling an FM-1 with another firmware from the page

Sources read on **2026-12-26**. **Tried on one FM-1 on 2026-12-27**, from Chrome on Linux: the official V15 and V16, Felucca 1.8.6 and an update that did not end
are each recognised. The rest comes from the code of `fm1-base` at the pinned commit
`d79031f`, and from tests with its answering code compiled on the computer. The code is
[`library/src/other.ts`](../../library/src/other.ts).

## Short answer

Every kind of FM-1 firmware we know of answers one question of M-VAVE's update protocol with its identity, a short text:

| Identity | What runs |
|---|---|
| `FM-1_015`, `FM-1_016`: `FM-1_0` and two digits | M-VAVE's official firmware, V15 and V16. `FM-1_099` is another project's installer |
| `ota-FM-1_...` | an update loader: an update began and did not end |
| `FM1_OFFICIAL_OPEN`, `FM1_COMMUNITY_<n>` | M-VAVE's FM1 Open |
| `FM-1_546...` | Strudelino (`firmware/fm1.toml`) |
| `FM-1_` and other digits | an app of `fm1-base` or of the BSP under it. To this question it gives three digits at most, and several apps can share them, so the name is taken from its port |

## The question

`F0 00 32 45 00 00 00 40 7F F7`: the bytes `00 59 11`, a length of 0 and a check, their bits in groups of seven. The answer has the same form, with the
identity in 27 bytes, zeros after the text.

- M-VAVE's own updater, `fm1-base`'s installer and its web pages send it to find out what is connected
  ([`tools/fm1_install.py`](https://github.com/charlesvestal/fm1-base/blob/d79031f/tools/fm1_install.py),
  [`web/fm1ports.js`](https://github.com/charlesvestal/fm1-base/blob/d79031f/web/fm1ports.js)). They say that the official firmware and the loaders answer it too.
- In `fm1-base` the answer is all that it causes: `ota_service()` in
  [`bsp/chip/ota.c`](https://github.com/charlesvestal/fm1-base/blob/d79031f/bsp/chip/ota.c) writes nothing and changes no state. What the official firmware does
  inside cannot be read.
- What starts an update is another message, `F0 22 24 35 7F F7`. It is nowhere in the Library, and a test checks that a port of another firmware is sent
  the question and nothing else.

## Who is asked

Only while there is no Strudelino FM-1, and only ports whose name has one of the parts that `fm1-base` takes as an FM-1's: `fm-1`, `fm1`, `felucca`, `ota` as a
word, `composite`, `sinco`, `usb-midi`, `optimist`, `sloop`, `melodee`, `loom-8`. Each is asked once, until it is unplugged. Its ports are opened for a second
at most, then closed, as on Windows an open port keeps other programs out.

- `usb-midi` and `composite` may also be other gear. Its maker's number is not `00 32 45`, so it ignores the question, as MIDI asks of it.
- The official firmware's port is called `FM-1` on Linux, V15 and V16 alike, and our update loader's `Felucca Update`.
- Firmwares whose port has only a name of their own, such as `Elixir`, `Clipper`, `Stallion` and `FOMAJAM`, are not asked: the notice is the plain one.

## Not tried on hardware

- The answer of FM1 Open, and of M-VAVE's own loader.
- The ports' names on Windows and macOS.
- Whether a port that another program has open answers, on Windows and macOS.
