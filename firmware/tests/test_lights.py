# SPDX-License-Identifier: GPL-3.0-or-later
"""The lights of the buttons (lights.c) as the page in control says, and what PLAY does without a page (docs/adr/0006)."""
import unittest

import protocol
from protocol import example, goodbye, hello, page
from test_link import Device, HELLO, of, SESSION
from test_notes import ends, note, RATE, run, START_MS
import sound


class Lights(unittest.TestCase):
    def setUp(self):
        self.device = Device(self.id().split(".")[-1])
        self.device.run(100)

    def tearDown(self):
        self.device.close()

    def lit(self, *frames, ms=20):
        """The lights that are on after these frames."""
        for frame in frames:
            self.device.send(frame)
        self.device.run(ms)
        lines, _ = self.device.command("expect lights", lambda line: line == "ok")
        return lines[0].split()[1:]

    def test_play_and_save_are_as_the_page_says(self):
        self.assertEqual(self.lit(HELLO), [])
        for playing, edited, mistake, lit in ((1, 0, 0, ["PLAY-green"]), (1, 1, 0, ["PLAY-green", "SAVE"]), (1, 1, 1, ["SAVE", "PLAY-red"]),
                                              (0, 1, 1, ["SAVE", "PLAY-red"]), (0, 1, 0, ["SAVE"]), (0, 0, 0, [])):
            with self.subTest(playing=playing, edited=edited, mistake=mistake):
                self.assertEqual(self.lit(page(SESSION, playing, edited, mistake)), lit)

    def test_each_top_button_shows_its_block(self):
        names = ["FX", "SEL", "ENV", "LFO", "EDIT", "GLO"]
        self.lit(HELLO)
        for k, name in enumerate(names):
            for state, lit in (("sounds", [name]), ("muted", [f"{name}-dim"]), ("none", [])):
                with self.subTest(name, state=state):
                    self.assertEqual(self.lit(page(SESSION, False, blocks=["none"] * k + [state])), lit)

    def test_the_shared_examples(self):
        for name, lit in (("playing, with edits not yet evaluated, Block 2 muted", ["PLAY-green", "FX", "SEL-dim", "ENV", "SAVE"]),
                          ("stopped after a mistake in the code", ["FX", "SEL", "ENV", "LFO", "EDIT", "GLO-dim", "PLAY-red"])):
            frame, meaning = example(name)
            self.assertEqual(self.lit(hello(0, 1, meaning["session"]), frame), lit)

    def test_they_are_off_without_a_page_and_come_back_with_it(self):
        playing = page(SESSION, True)
        self.assertEqual(self.lit(HELLO, playing), ["PLAY-green"])
        self.assertEqual(self.lit(goodbye(SESSION)), [])
        self.assertEqual(self.lit(playing), [], "it is not in control")
        self.assertEqual(self.lit(HELLO), [], "nothing is known of it yet")
        self.assertEqual(self.lit(playing), ["PLAY-green"])
        self.assertEqual(self.lit(ms=6000), [], "it did not answer for five seconds")

    def test_another_page_that_takes_control_sets_its_own(self):
        self.assertEqual(self.lit(HELLO, page(SESSION, True)), ["PLAY-green"])
        other = SESSION + 1
        self.assertEqual(self.lit(hello(0, 1, other), page(other, False, edited=True)), ["SAVE"])
        self.assertEqual(self.lit(page(SESSION, True)), ["SAVE"], "the first page is not in control any more")

    def test_a_state_that_is_too_short_is_damaged_and_a_longer_one_is_read(self):
        self.lit(HELLO, page(SESSION, True))
        short = protocol.frame(protocol.PAGE, *protocol.u14(SESSION), 0, 1)
        self.device.send(short)
        self.assertEqual(of(self.device.run(1000), "status")[-1]["counters"]["damaged"], 1)
        self.assertEqual(self.lit(), ["PLAY-green"])
        self.assertEqual(self.lit(protocol.frame(protocol.PAGE, *protocol.u14(SESSION), 0, 1, *[0] * 6, 5, 5)), ["SAVE"])


class Play(unittest.TestCase):
    def ended(self, name, gone):
        """When a note of 2 s that starts at 500 ms ends, with PLAY pressed at 800, in ms."""
        sent = [(START_MS, protocol.bundle(SESSION, 0, note(2000, 57, 2, 0.8, release=0.01))), *([(700, goodbye(SESSION))] if gone else [])]
        path, _ = run(f"play_{name}", sent, 3000, during=[(800, "press PLAY")])
        return ends(sound.read(path)[0])[0] * 1000 / RATE

    def test_without_a_page_play_releases_all_notes(self):
        self.assertAlmostEqual(self.ended("alone", True), 818, delta=10, msg="in the second block after it, and 10 ms of release")

    def test_with_a_page_play_is_for_the_page(self):
        self.assertGreater(self.ended("with_a_page", False), 2400)


if __name__ == "__main__":
    unittest.main()
