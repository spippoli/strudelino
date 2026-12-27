# SPDX-License-Identifier: GPL-3.0-or-later
"""What the screen shows (screen.c): every case of docs/adr/0006 against its approved image, and how little is drawn.

The simulator must be built first: `make test` does both. Images are in build/sim/screens/.
"""
import subprocess
import unittest

from PIL import Image, ImageChops

from protocol import bundle, examples, hello, note, slider
from test_bench import switch
from test_link import Device, HELLO, of, SESSION, sysex
from test_simulator import BUILD, HERE, run, SIMULATOR

OUT = BUILD / "sim" / "screens"
SONG = [dict(name="lpf", block="bass", value="1240", position=7300), dict(name="lpq", block="bass", value="4.5", position=3700),
        dict(name="gain", block="lead", value="0.8", position=13100), dict(name="room", block="hh", value="0.25", position=4100)]


def rows(*sliders, **more):
    """The four rows that a page sends, the empty ones too."""
    return [slider(SESSION, k, **sliders[k], **more) if k < len(sliders) else slider(SESSION, k, empty=True, **more) for k in range(4)]


class Shown(unittest.TestCase):
    def setUp(self):
        self.device = Device(self.id().split(".")[-1])
        self.device.run(100)

    def tearDown(self):
        self.device.close()

    def connect(self, *frames):
        self.device.send(HELLO)
        self.device.run(10)
        self.show(*frames)

    def show(self, *frames, ms=500):
        for frame in frames:
            self.device.send(frame)
        return self.device.run(ms)

    def rows(self):
        """What the screen holds: the number of the screen, the group, and each row."""
        lines, _ = self.device.command("expect rows", lambda line: line == "ok")
        return lines[0], [line.split(" ", 2)[2] for line in lines[1:]]

    def drawn(self):
        lines, _ = self.device.command("expect drawn", lambda line: line == "ok")
        return tuple(map(int, lines[0].split()[1:]))

    def assert_approved(self, name):
        OUT.mkdir(parents=True, exist_ok=True)
        shot, approved = OUT / f"{name}.png", HERE / "approved" / f"{name}.png"
        shot.unlink(missing_ok=True)
        self.device.command(f"shot {shot}", lambda line: line == "ok")
        new = Image.open(shot).convert("RGB")
        self.assertTrue(approved.exists(), f"{shot} is new: show it, and copy it to {approved} once approved")
        old = Image.open(approved).convert("RGB")
        self.assertEqual(new.size, old.size)
        self.assertIsNone(ImageChops.difference(new, old).getbbox(),
                          f"the screen changed: compare {shot} with {approved}, and copy it there once approved")
        self.device.command("expect canvas", lambda line: line == "ok")   # (every drawing fitted)


class Approved(Shown):
    """Each screen once: the images in tests/approved/ are what the user has seen."""

    def test_the_splash_and_the_start(self):
        out = run("screen")
        for name in ("splash", "alone_start"):
            with self.subTest(name):
                new, old = (Image.open(folder / f"{name}.png").convert("RGB") for folder in (out, HERE / "approved"))
                self.assertIsNone(ImageChops.difference(new, old).getbbox(), f"{name} changed: see {out}")

    def test_four_sliders(self):
        self.connect(*rows(*SONG))
        self.assert_approved("four_sliders")

    def test_a_knob_that_turns(self):
        self.connect(*rows(*SONG))
        self.device.turn("KNOB 2", 1)
        self.show(slider(SESSION, 1, name="lpq", block="bass", value="4.6", position=3764))
        self.assert_approved("knob_turning")

    def test_the_second_group_with_an_empty_knob_and_a_variable(self):
        third = [dict(name="cut", block="lead", value="0.42", position=6900, sound_only=True), SONG[0], dict(empty=True), SONG[3]]
        self.connect(*(slider(SESSION, k, **r, group=1, groups=3) for k, r in enumerate(third)))
        self.assert_approved("second_group")

    def test_long_names_and_values(self):
        long = [dict(name="delayfeedbac", block="drums_and_hh", value="-1234.56", position=8192),
                dict(name="WWWWWWWWWWWW", block="WWWWWWWWWWWW", value="WWWWWWWW", position=16383),
                dict(name="a{~}\x01b", block="$", value="1e-7", position=0), dict(name="x", block="", value="12345678", position=1)]
        self.connect(*rows(*long, groups=99))
        self.assert_approved("long_texts")

    def test_a_code_without_sliders(self):
        self.connect(*rows(groups=0))
        self.assert_approved("no_slider")

    def test_a_page_that_has_not_said_its_sliders(self):
        self.connect()
        self.assert_approved("screen")

    def test_what_the_keys_play_after_presets(self):
        self.connect()
        self.device.turn("PRESETS", 1)
        self.show(ms=100)
        self.assert_approved("keys_start")
        self.connect(*rows(*SONG, groups=3), bundle(SESSION, 0, note(0, 57, 0.05, 0.01, part=2, sound="supersaw")))
        self.device.turn("PRESETS", 1)
        self.show(ms=100)
        self.assert_approved("keys_supersaw")

    def test_versions_that_do_not_match(self):
        self.show(hello(0, 0, SESSION))
        self.assert_approved("update_the_code")
        self.show(hello(0, 2, SESSION))
        self.assert_approved("update_the_fm1")
        self.device.plain()
        self.device.key(4, 100)
        self.device.run(20)
        self.assertEqual([m["type"] for m in self.device.plain()], ["key"], "the keys still play")
        self.show(HELLO)
        self.assert_approved("screen")


class What(Shown):
    def test_the_shared_examples(self):
        for name, frame, meaning in examples("to device", "slider"):
            with self.subTest(name):
                self.connect(frame)
                screen, held = self.rows()
                kind = "empty" if meaning["empty"] else "sound" if meaning["soundOnly"] else "slider"
                self.assertEqual(held[meaning["row"]], "|".join([kind, meaning["name"], meaning["block"], meaning["value"], str(meaning["position"])]))
                self.assertIn(f"group {meaning['group'] + 1}/{meaning['groups']}", screen)

    def test_the_devices_own_knobs_come_back_when_the_page_goes_and_another_page_shows_its_own_sliders(self):
        self.connect(*rows(*SONG))
        self.assertTrue(self.rows()[0].startswith("screen 2 "))
        self.device.send(hello(0, 1, 99))
        self.device.run(20)
        self.assertTrue(self.rows()[0].startswith("screen 2 "), "nothing flashes in between")
        self.show(slider(SESSION, 0, name="old", block="x", value="1"), slider(99, 0, name="new", block="y", value="2"))
        self.assertEqual(self.rows()[1][0], "slider|new|y|2|0")
        self.device.run(6000)                          # no answers
        self.assertTrue(self.rows()[0].startswith("screen 1 "))
        self.assert_approved("alone_start")

    def test_a_row_is_lit_from_the_first_click_for_a_second_and_a_half(self):
        self.connect(*rows(*SONG[:3]))
        self.device.turn("KNOB 1", -1)
        self.device.turn("KNOB 4", 1)
        self.device.turn("SELECT", 1)
        self.device.run(20)
        lit = lambda: [" lit" in row.split("|")[0] for row in self.rows()[1]]
        self.assertEqual(lit(), [True, False, False, False], "KNOB 4 has no slider")
        self.device.run(1400)
        self.assertTrue(lit()[0])
        self.device.run(200)
        self.assertFalse(lit()[0])

    def test_only_what_changes_is_drawn(self):
        self.connect(*rows(*SONG))
        self.assertGreaterEqual(self.drawn()[1], 240 * 240, "the whole screen at first")
        self.device.run(200)
        self.assertEqual(self.drawn(), (0, 0), "at rest nothing is")
        self.show(*rows(*SONG), ms=100)
        self.assertEqual(self.drawn(), (0, 0), "nor when the same comes again")
        self.show(slider(SESSION, 0, **{**SONG[0], "value": "1300"}), ms=100)
        self.assertEqual(self.drawn(), (1, 114 * 44), "a value")
        self.device.turn("KNOB 1", 1)
        self.device.run(100)
        self.assertEqual(self.drawn(), (3, 240 * 54), "a row that lights up")
        for k in range(10):
            self.show(slider(SESSION, 0, **{**SONG[0], "value": f"13{k}1", "position": 7400 + k}), ms=50)
        areas, pixels = self.drawn()
        self.assertEqual((areas, pixels), (20, 10 * (114 * 44 + 240 * 10)), "a turned knob: its value and its bar")

    def test_every_row_gets_its_turn_while_all_change(self):
        """More changes than passes: each row still shows a value that is at most a quarter of a second old."""
        self.connect(*rows(*SONG))
        for step in range(60):
            for k in range(4):
                self.device.send(slider(SESSION, k, **{**SONG[k], "value": str(1000 + step), "position": 100 * step}))
            self.device.run(10)
        self.device.run(250)
        self.assertEqual([row.split("|")[3] for row in self.rows()[1]], ["1059"] * 4)
        self.device.run(300)
        self.drawn()
        self.device.run(100)
        self.assertEqual(self.drawn(), (0, 0))

    def test_encoders_and_questions_do_not_wait_for_a_screen_drawn_at_every_pass(self):
        self.connect(*rows(*SONG))
        self.device.send(switch("redraw", 1))
        self.device.command("expect pass_every 87", lambda line: line == "ok")
        self.device.plain()
        for k in range(20):
            self.device.turn("KNOB 3", 1)
            self.device.run(12)
        counts = [m["count"] for m in self.device.plain() if m["type"] == "encoder"]
        self.assertEqual(counts, list(range(1, 21)))
        self.assertEqual(len(of(self.device.run(3000), "question")), 3)


class Said(unittest.TestCase):
    """A screen reader hears what the screen shows. In scripts: --serve has no reader."""

    def said(self, name, *lines):
        """What is said after the first pass of the screen, one list for each "said" pause: a "wait" of the script."""
        path = BUILD / "sim" / f"said_{name}.txt"
        path.write_text("\n".join(["wait 100", "listen", *lines]) + "\n")
        out = subprocess.run([SIMULATOR, path, path.with_suffix("")], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        return [line.split(": ", 1)[1].strip() for line in out.stdout.splitlines() if line.startswith("said")]

    def test_the_whole_screen_when_it_starts_to_listen(self):
        path = [sysex(HELLO), "wait 10", *map(sysex, rows(*SONG[:2], groups=3)), "wait 300", "where", "wait 100"]
        self.assertEqual(self.said("where", *path)[-1], "1/3. KNOB 1 lpf bass 1240. KNOB 2 lpq bass 4.5.")

    def test_a_turned_knob_once_it_rests_and_a_new_screen_at_once(self):
        turned = lambda k, more, *values: [f"turn K{k + 1} 1", "wait 20",
                                           *(x for v in values for x in (sysex(slider(SESSION, k, **{**more, "value": v})), "wait 50"))]
        cut = dict(name="cut", block="", sound_only=True)
        said = self.said("turned", sysex(HELLO), "wait 10", *map(sysex, rows(groups=0)), "wait 100",
                         *map(sysex, rows(SONG[0], {**cut, "value": "7"})), "wait 100",
                         *turned(0, SONG[0], "1250", "1260"), "wait 400", *turned(1, cut, "8"), "wait 400")
        self.assertEqual(said[1:], ["STRUDELINO DEV", "STRUDELINO add slider() to your code", "KNOB 1 lpf bass 1240. KNOB 2 cut 7 SOUND ONLY.",
                                    "lpf bass 1260", "cut 8 SOUND ONLY"])

    def test_the_knobs_without_strudel(self):
        said = self.said("alone", "turn K2 1", "turn K2 1", "wait 400", "turn SELECT 1", "wait 100")
        self.assertEqual(said, ["NO STRUDEL. 1/2. KNOB 1 lpf Part 1 off. KNOB 2 lpq Part 1 1. KNOB 3 release Part 1 0.01. KNOB 4 room Part 1 0.",
                                "lpq Part 1 1.39",
                                "NO STRUDEL. 2/2. KNOB 1 attack Part 1 0.001. KNOB 2 decay Part 1 0.05. KNOB 3 delay Part 1 0. KNOB 4 fuzz Part 1 0."])

    def test_which_side_to_update(self):
        said = self.said("update", sysex(hello(0, 2, SESSION)), "wait 100")
        self.assertEqual(said[1:], ["UPDATE THE FM-1 Your code loads a Strudelino newer than this firmware. The keys still play."])


if __name__ == "__main__":
    unittest.main()
