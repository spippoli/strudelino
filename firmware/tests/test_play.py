# SPDX-License-Identifier: GPL-3.0-or-later
"""The site's Play page (site/pages/play.md) says what the firmware does by itself: the knobs without Strudel, the keys, the screen and plain MIDI.
What the page of Strudel does is checked in library/tests/play.test.ts."""
import re
import unittest
from pathlib import Path

import protocol
from protocol import bundle, goodbye
from test_keys import DRUMS
from test_link import SESSION
from test_screen import Shown
import test_stock                                  # (its tests are not ours)

ROOT = Path(__file__).parents[2]
TEXT = (ROOT / "site/pages/play.md").read_text()


def section(heading):
    marks, rest = re.search(rf"^(#+) {re.escape(heading)}\n(.*)", TEXT, re.M | re.S).groups()
    return re.split(rf"^#{{1,{len(marks)}}} ", rest, maxsplit=1, flags=re.M)[0]


def table(text):
    """The rows of its first table, without the head."""
    rows = re.search(r"(?:^\|.*\n)+", text, re.M)[0].splitlines()
    return [[cell.strip() for cell in row.strip("|").split("|")] for row in rows[2:]]


def names(text):
    return re.findall(r"`([^`]+)`", text)


def source(file, pattern):
    """What the firmware's own text has there."""
    return re.search(pattern, (ROOT / "firmware" / file).read_text(), re.S)[1]


class Alone(Shown):
    """In the simulator, at power-on and after."""

    def shown(self):
        return [row.split("|")[1] for row in self.rows()[1]]

    def test_the_knobs_without_strudel(self):
        turns = table(section("Without Strudel"))
        self.assertEqual([row[0] for row in turns], [f"KNOB {k}" for k in range(1, 5)])
        first, second, drums = ([names(row[k])[0] for row in turns] for k in (1, 2, 3))
        self.assertEqual(self.shown(), first)
        for clicks, group in (1, second), (-1, first), (1, second):
            self.device.turn("SELECT", clicks)
            self.device.run(100)
            self.assertEqual(self.shown(), group)
        self.device.hold("HOME")
        self.device.run(20)
        self.device.hold()
        self.assertEqual(self.shown(), first)
        self.connect(bundle(SESSION, 0, protocol.note(0, 0, 0, 0.1, part=0, sound="hh")))
        self.show(goodbye(SESSION))
        self.assertEqual(self.shown(), drums, "only the drums have played")

    def test_the_picture_is_what_it_says(self):
        said = re.search(r"!\[(.*?)\]\(/screens/alone_start\.png\)", TEXT)[1]
        for row in self.rows()[1]:
            _, name, block, value, _ = row.split("|")
            self.assertIn(f"{name} {value}", said)
            self.assertIn(block, said)


class Says(unittest.TestCase):
    def test_the_drums_on_the_keys(self):
        self.assertEqual(re.search(r"from the left, are `(.*?)`", section("Keys"))[1].split(), DRUMS)

    def test_the_drums_by_note(self):
        own = [name.strip()[2:].lower() for name in source("stock.c", r"gm_drums\[\] = \{(.*?)\}").split(",")]
        first = int(source("stock.c", r"GM_FIRST (\d+)u"))
        page = {int(note): names(drum)[0] for notes, drum in table(section("Drums by note")) for note in notes.split(",")}
        self.assertEqual(page, {first + k: name for k, name in enumerate(own) if name != "none"})

    def test_the_ccs(self):
        rows = {int(cc): row for row in table(section("Control changes")) for cc in row[0].split(",")}
        self.assertEqual(sorted(rows), sorted({*map(int, source("stock.c", r"stock_ccs\[\] = \{(.*?)\}").split(",")), 120, 123}))
        for cc, (control, curve) in test_stock.Controls.CURVES.items():
            low, high = map(float, re.match(r"([\d.]+) to ([\d.]+)", rows[cc][2]).groups())
            self.assertEqual((low, high), (round(curve(0), 6), round(curve(127), 6)), control)
        none = re.search(r"!part && cc >= (\d+)u && cc <= (\d+)u", (ROOT / "firmware/stock.c").read_text())
        self.assertEqual([cc for cc, row in rows.items() if row[3] == "no" and cc < 120], list(range(int(none[1]), int(none[2]) + 1)))

    def test_the_words_of_the_screen(self):
        words = [name for row in table(section("The screen")) for name in names(row[0]) if re.search(r"[A-Z ]{5}|slider\(\)", name)]
        self.assertGreater(len(words), 5, words)
        text = (ROOT / "firmware/screen.c").read_text() + (ROOT / "firmware/app.h").read_text()
        for word in words:
            self.assertIn(f'"{word}"', text)

    def test_the_numbers(self):
        said = " ".join(TEXT.split())
        for file, name, value, words in (("keys.c", "NAMED_MS", 2000, "for two seconds"), ("link.c", "GONE_MS", 5000, "five seconds after a page freezes"),
                                         ("front.c", "OCTAVES", 4, "up to four octaves each way"),
                                         ("front.c", "STOCK_NOTES", 32, "Up to 32 of these notes"), ("front.c", "LOWEST_KEY", 53, "The range** is F3 to G5")):
            self.assertEqual(int(source(file, rf"#define {name} (\d+)")), value, name)
            self.assertIn(words, said)


if __name__ == "__main__":
    unittest.main()
