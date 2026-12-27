# SPDX-License-Identifier: GPL-3.0-or-later
"""The knobs without Strudel (alone.c, docs/adr/0008): with no page in control they move the sound that the keys play, through controls that are
always the same, the keys that are held go along, and the screen shows it."""
import unittest

import limits
import protocol
import sound
import test_budget as budget
from protocol import bundle, goodbye, hello, slider
from test_keys import DRUMS, held, KEY_A3, KEY_MS, loud, note, NOTE_MS, STEADY, WHITE
from test_link import SESSION, sysex
from test_notes import a, counted, RATE, run, START_MS
from test_screen import rows as page_rows, Shown, SONG
from test_simulator import BUILD

GROUPS = [["lpf", "lpq", "release", "room"], ["attack", "decay", "delay", "fuzz"]]
DRUM_GROUP = ["decay", "distort", "delay", "room"]
START = [["OFF", "1", "0.01", "0"], ["0.001", "0.05", "0", "0"]]                     # of a sawtooth that says nothing
SWEEP = 256


def play(name, records, during, ms=2000, page=False, cores=1):
    """Records of a page, which goes (unless page) before anything of `during` comes. Returns both channels, in 24 bits."""
    path = (BUILD / "sim" / "alone" / f"{name}.wav").resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    sent = [(START_MS, bundle(SESSION, 0, *records))] if records else []
    sent += [] if page else [(NOTE_MS + 100, goodbye(SESSION))]
    lines, spent = [], 0
    for at, line in sorted(during, key=lambda e: e[0]):
        lines.append((at - spent, line))
        spent += {"key": 2, "press": 2, "spin": 1, "usb": 1, "tap": 80}.get(line.split()[0], 0)   # (each takes some time)
    _, counters = run(f"alone_{name}", sent, ms, before=["stereo 1", f"record24 {path}", "master 4096"], cores=cores,
                      during=[*lines, (ms - spent, "record stop")])
    left, right, _ = sound.read_stereo(path)
    assert set(counted(counters)) <= {"refused"}, counters   # (the answers of the page that has gone)
    return left, right


def window(x, ms, length=sound.WINDOW):
    first = int(ms * RATE / 1000)
    return tuple(side[first:first + length] for side in x)


def turns(control, clicks, at):
    """What turns the knob of a control so far until this ms: its group is chosen before. A pause between two turns: each is slow."""
    group = next(g for g in range(2) if control in GROUPS[g])
    step = 60 if clicks > 0 else -60
    parts = [step] * (clicks // step) + [clicks % step] * (clicks % step != 0)
    first = at - 260 * (len(parts) - 1)
    return [(first - 50, "spin SELECT 1" if group else "press HOME"),
            *((first + 260 * k, f"spin K{GROUPS[group].index(control) + 1} {n}") for k, n in enumerate(parts))]


class Panel(Shown):
    """What the knobs do, as the screen says."""

    def values(self):
        return [row.split("|")[3] for row in self.rows()[1]]

    def turn(self, encoder, clicks=1, ms=300):
        self.device.turn(encoder, clicks)
        self.device.run(ms)

    def test_at_power_on_a_sawtooth_and_the_first_group(self):
        screen, rows = self.rows()
        self.assertTrue(screen.endswith("group 1/2"))
        self.assertEqual([row.split("|")[1:4] for row in rows], [[name, "Part 1", value] for name, value in zip(GROUPS[0], START[0])])

    def test_select_changes_the_group_and_home_comes_back(self):
        for encoder, clicks, group in (("SELECT", 1, 1), ("SELECT", 3, 1), ("SELECT", -1, 0), ("SELECT", -1, 0), ("SELECT", 1, 1)):
            self.turn(encoder, clicks, 100)
            screen, rows = self.rows()
            self.assertTrue(screen.endswith(f"group {group + 1}/2"))
            self.assertEqual([row.split("|")[1] for row in rows], GROUPS[group])
        self.device.hold("HOME")
        self.device.run(20)
        self.assertTrue(self.rows()[0].endswith("group 1/2"))

    def test_256_slow_clicks_from_one_end_to_the_other_of_each(self):
        ends = [[("20", "OFF"), ("0", "50"), ("0.01", "8"), ("0", "1")], [("0.001", "8"), ("0.001", "8"), ("0", "1"), ("0", "1")]]
        for group in range(2):
            for k in range(4):
                with self.subTest(GROUPS[group][k]):
                    knob, (least, most) = f"KNOB {k + 1}", ends[group][k]
                    self.turn(knob, -60, 300)
                    for _ in range(4):             # (a pause between them: each is slow)
                        self.turn(knob, -60)
                    self.assertEqual(self.values()[k], least)
                    for clicks in 60, 60, 60, 60, 15:
                        self.turn(knob, clicks)
                    self.assertNotEqual(self.values()[k], most)
                    self.turn(knob, 1)
                    self.assertEqual(self.values()[k], most)
                    self.turn(knob, 9)
                    self.turn(knob, -1)
                    self.assertNotEqual(self.values()[k], most, "it does not go on past the end")
            self.turn("SELECT")

    def test_four_times_as_far_when_turned_fast(self):
        for _ in range(16):                        # 200 clicks a second
            self.turn("KNOB 4", 2, 10)
        self.assertAlmostEqual(float(self.values()[3]), 32 * 4 / SWEEP, delta=0.1)
        for _ in range(5):
            self.turn("KNOB 2", -2, 400)
        for _ in range(16):                        # 5 a second
            self.turn("KNOB 2", 2, 400)
        self.assertAlmostEqual(float(self.values()[1]), 50 * 32 / SWEEP, delta=0.1)

    def test_each_click_can_be_seen_and_goes_back(self):
        self.turn("KNOB 1", -50)
        self.turn("KNOB 1", -50)
        before = self.values()
        for k in range(4):
            seen = {self.values()[k]}
            for _ in range(8):
                self.turn(f"KNOB {k + 1}", 1)
                seen.add(self.values()[k])
            self.assertEqual(len(seen), 9, GROUPS[0][k])
            self.turn(f"KNOB {k + 1}", -8)
        for was, now in zip(before, self.values()):
            self.assertAlmostEqual(float(was), float(now), delta=0.02 * float(was) + 1e-9)

    def test_they_start_from_what_the_sound_has(self):
        said = {"lpf": 700, "lpq": 8, "release": 0.4, "room": 0.3, "attack": 0.02, "decay": 0.25, "delay": 0.6, "fuzz": 0.15}
        self.connect(bundle(SESSION, 0, protocol.note(0, 57, 0.05, 0.1, part=3, sound="supersaw", **said)))
        self.show(goodbye(SESSION))
        for group in GROUPS:
            for name, row in zip(group, self.rows()[1]):
                kind, shown, block, value, position = row.split("|")
                self.assertEqual((shown, block), (name, "Part 3"))
                self.assertAlmostEqual(float(value), said[name], delta=0.01 * said[name], msg=name)
            self.turn("SELECT")
        self.turn("KNOB 3", 4)
        self.assertAlmostEqual(float(self.values()[2]), 0.6 + 4 / SWEEP, delta=0.002)

    def test_after_a_goodbye_and_after_five_seconds_without_an_answer(self):
        for name, leave in (("goodbye", lambda: self.show(goodbye(SESSION))), ("no answer", lambda: self.device.run(5500))):
            with self.subTest(name):
                self.connect(*page_rows(*SONG, group=2, groups=3))
                self.turn("KNOB 4", 9)
                self.assertIn("group 3/3", self.rows()[0])
                leave()
                self.device.run(100)
                before = self.values()
                self.assertIn("group 1/2", self.rows()[0])
                self.turn("KNOB 4", 9)
                self.assertNotEqual(self.values(), before)
                self.turn("KNOB 4", -60)
                self.assertEqual(self.values()[3], "0", "what it turned for the page did not count")

    def test_with_a_page_they_are_the_pages(self):
        self.connect()
        for encoder in "KNOB 1", "KNOB 2", "SELECT":
            self.turn(encoder, -20)
        self.show(goodbye(SESSION))
        self.assertIn("group 1/2", self.rows()[0])
        self.assertEqual(self.values(), START[0])

    def test_save_the_mutes_and_algorithm_do_nothing_and_are_dark(self):
        before = self.rows()
        for button in "SAVE", "FX", "SEL", "ENV", "LFO", "EDIT", "GLO":
            self.device.hold(button)
            self.device.run(50)
            lines, _ = self.device.command("expect lights", lambda line: line == "ok")
            self.assertEqual(lines[0].split()[1:], [], button)
        self.device.hold()
        self.turn("ALGORITHM", 5)
        self.assertEqual(self.rows(), before)

    def names(self):
        return [row.split("|")[1] for row in self.rows()[1]]

    def used(self, *records, session=SESSION):
        self.device.send(hello(0, 1, session))
        self.show(bundle(session, 0, *records))

    def test_the_drums_have_one_group_and_presets_goes_from_one_to_the_other_at_once(self):
        self.used(protocol.note(0, 57, 0.05, 0.1, part=2, sound="fm"), protocol.note(0, 0, 0, 0.1, part=0, sound="hh", decay=0.1, room=0.25))
        self.show(goodbye(SESSION))
        self.turn("SELECT")
        self.turn("PRESETS", 1, 20)
        screen, rows = self.rows()
        self.assertTrue(screen.endswith("group 1/1"))
        self.assertEqual([row.split("|")[1:4] for row in rows],
                         [[name, "Drums", value] for name, value in zip(DRUM_GROUP, ("0.1", "OFF", "0", "0.25"))])
        self.device.run(3000)
        self.assert_approved("alone_drums")
        self.turn("SELECT")
        self.assertEqual(self.names(), DRUM_GROUP)
        self.turn("KNOB 2", 9)
        self.assertEqual(self.values()[1], "0.109")
        self.turn("KNOB 2", -9)
        self.assertEqual(self.values()[1], "OFF")
        for _ in range(4):
            self.turn("KNOB 1", 60)
        self.assertEqual(self.values()[0], "WHOLE")
        self.turn("KNOB 1", -1)
        self.assertAlmostEqual(float(self.values()[0]), 2, delta=0.03)
        self.turn("PRESETS", -1, 20)
        self.assertEqual(self.names(), GROUPS[1], "the group of the synth sounds is where it was")

    def test_a_sound_of_the_keys_is_moved_as_that_of_a_part(self):
        self.used(protocol.note(0, 57, 0.05, 0.1, part=1, lpf=500))
        self.show(*protocol.keys_sounds(SESSION, dict(name="lead", part=2, lpf=900), dict(name="kit", part=0, sound="bd", decay=0.2)), goodbye(SESSION))
        self.assertEqual(self.rows()[1][0].split("|")[2:4], ["lead", "900"])
        self.turn("KNOB 1", -20)
        lead = self.values()[0]
        self.assertLess(float(lead), 600)
        self.turn("PRESETS")
        self.assertEqual((self.names(), self.values()[0]), (DRUM_GROUP, "0.2"))
        self.turn("PRESETS", -2)
        self.assertEqual(self.values()[0], "500", "that of the Part is another")
        self.turn("PRESETS")
        self.assertEqual(self.values()[0], lead)

    def test_the_code_wins_when_it_is_back_and_what_it_does_not_use_stays(self):
        said = [protocol.note(0, 57, 0.05, 0.1, part=1, lpf=500), protocol.note(0, 57, 0.05, 0.1, part=3, lpf=500),
                protocol.note(0, 0, 0, 0.1, part=0, sound="bd")]
        self.used(*said)
        self.show(goodbye(SESSION))
        self.device.hold("OCT+")
        self.device.run(20)
        self.device.hold()
        for clicks in 0, 1, 1:                     # (Part 1, Part 3, the drums)
            self.turn("PRESETS", clicks)
            self.turn("KNOB 1", -20)
        self.turn("PRESETS", -1)
        changed = self.values()[0]
        for again in SESSION, SESSION + 1:
            self.used(said[0], session=again)
            self.show(*(slider(again, k, name="cut", block="x", value="7", position=9) for k in range(4)))
            self.assertEqual(self.names(), ["cut"] * 4, "the knobs are the page's")
            lights, _ = self.device.command("expect lights", lambda line: line == "ok")
            self.assertIn("OCT+", lights[0])
            self.show(goodbye(again))
            self.assertEqual(self.rows()[1][0].split("|")[2:4], ["Part 3", changed], "the chosen Part, and it was not used")
            self.turn("PRESETS", -1)
            self.assertEqual(self.values()[0], "500", "the code's")
            self.turn("PRESETS", 1)

    def test_a_page_without_code_and_one_of_another_version_leave_it_playable(self):
        self.show(hello(0, 9, SESSION))
        self.turn("KNOB 4", 60)
        self.device.plain()
        self.device.key(KEY_A3, 100)
        self.device.run(50)
        self.assertEqual([m["type"] for m in self.device.plain() if m["type"] == "key"], ["key"])
        self.device.key(KEY_A3, 0)
        self.connect()
        self.device.key(KEY_A3, 100)
        self.device.run(50)
        self.assertEqual([m["pressed"] for m in self.device.plain() if m["type"] == "key"], [False, True])
        self.device.key(KEY_A3, 0)
        self.show(goodbye(SESSION))
        self.assertGreater(float(self.values()[3]), 0.2, "the knobs moved it under the message too")

    def test_the_bindings_of_another_page_move_nothing_of_the_first(self):
        first = [protocol.note(0, 57, 0.05, 0.1, part=1, lpf=500, follow={"lpf": 0}), protocol.note(0, 0, 0, 0.1, part=0, sound="bd", room=0.2, follow={"room": 0})]
        for again, moves in (SESSION, True), (SESSION + 1, False):
            with self.subTest(same_page=moves):
                self.used(*first)
                self.show(*protocol.keys_sounds(SESSION, dict(name="lead", part=2, lpf=500, follow={"lpf": 0})), goodbye(SESSION))
                self.device.send(hello(0, 1, again))
                self.show(bundle(again, 1, protocol.knob(0, "lpf", 900), protocol.knob(0, "room", 0.5)), goodbye(again))
                values = [self.values()[0]]
                for at in 3, 0:
                    self.turn("PRESETS", -1)
                    values.append(self.values()[at])
                self.assertEqual(values, ["900", "0.5", "900"] if moves else ["500", "0.2", "500"])
                self.turn("PRESETS", 2)

    def test_the_screens(self):
        self.turn("KNOB 1", -60, 100)
        self.assert_approved("alone")
        self.turn("SELECT", 1, 2000)
        self.assert_approved("alone_second_group")
        self.turn("PRESETS", 1, 100)
        self.assert_approved("alone_named")

    def test_only_what_changes_is_drawn(self):
        self.device.run(500)
        self.drawn()
        self.device.run(500)
        self.assertEqual(self.drawn(), (0, 0))
        self.turn("KNOB 2", 1, 100)
        self.assertEqual(self.drawn()[1], 240 * 54, "one row")
        self.turn("KNOB 2", 1, 100)
        self.assertEqual(self.drawn()[1], 114 * 44 + 240 * 10, "its value and its bar")


class Sound(unittest.TestCase):
    SOUNDS = {"plain": {}, "filtered": {"lpf": 700}, "ladder": {"lpf": 700, "ftype": 1}, "lpenv": {"lpf": 300, "lpenv": 2}, "fuzzed": {"fuzz": 0.1}}
    HELD = [("plain", "lpf", -90), ("filtered", "lpf", -60), ("filtered", "lpf", 200), ("ladder", "lpf", 40), ("lpenv", "lpf", 60),
            ("filtered", "lpq", 40), ("ladder", "lpq", 90), ("plain", "room", 120), ("plain", "delay", 120), ("fuzzed", "fuzz", 100), ("fuzzed", "fuzz", -30)]

    KEY = 1800

    def heard(self, name, base, turned, key=held(start=1800, stop=3700), **more):
        effects = {"delaytime": 0.02, "delayfeedback": 0, "roomsize": 0.1}
        return play(name, [note(33, 0.05, **{**self.SOUNDS[base], **effects}, sound="triangle")], [*key, *turned], ms=3900, **more)

    def test_a_held_key_goes_where_the_next_one_begins(self):
        for cores in 1, 2:
            for base, control, clicks in self.HELD:
                with self.subTest(base, control=control, clicks=clicks, cores=cores):
                    late = lambda x: window(x, self.KEY + 1600)
                    name = f"{base}_{control}_{clicks}_{cores}"
                    moved = self.heard(f"held_{name}", base, turns(control, clicks, self.KEY + 1000), cores=cores)
                    new = self.heard(f"next_{name}", base, turns(control, clicks, self.KEY - 100), cores=cores)
                    still = self.heard(f"still_{name}", base, [], cores=cores)
                    self.assertGreater(sound.difference(late(new), late(still), RATE), -40, "the knob is heard")
                    self.assertLess(sound.difference(late(moved), late(new), RATE), -60)

    def test_fuzz_from_nothing_waits_for_the_next_key(self):
        x = self.heard("fuzz_waits", "plain", turns("fuzz", 100, self.KEY + 1000))
        self.assertLess(sound.difference(window(x, self.KEY + 1600), window(self.heard("fuzz_never", "plain", []), self.KEY + 1600), RATE), -80)

    def test_a_key_is_what_the_pattern_played_until_a_knob_turns(self):
        for base, controls in self.SOUNDS.items():
            with self.subTest(base):
                x = self.heard(f"unturned_{base}", base, [], held())
                y = self.heard(f"unturned_{base}_page", base, [], held(), page=True)
                self.assertLess(sound.difference(window(x, KEY_MS + 100), window(y, KEY_MS + 100), RATE), -80)

    def test_with_the_cable_out(self):
        turned = [(self.KEY - 200, "usb unplug"), *turns("lpf", -90, self.KEY + 500)]
        x = self.heard("cable", "plain", turned, page=True)
        y = self.heard("cable_goodbye", "plain", turned[1:])
        self.assertLess(sound.difference(window(x, self.KEY + 1000), window(y, self.KEY + 1000), RATE), -60)

    def test_the_next_key_has_all_eight(self):
        clicks = {"lpf": -100, "lpq": 30, "release": 60, "room": 80, "attack": 40, "decay": 50, "delay": 70, "fuzz": 60}
        most = {"lpf": 20000, "lpq": 50, "release": 8, "room": 1, "attack": 8, "decay": 8, "delay": 1, "fuzz": 1}
        least = {"release": 0.01, "attack": 0.001, "decay": 0.001}
        first = {"lpf": 1, "lpq": 1 / 50, "decay": (0.05 ** 0.5 - 0.001 ** 0.5) / (8 ** 0.5 - 0.001 ** 0.5)}
        effects = {"delaytime": 0.1, "delayfeedback": 0.2, "roomsize": 0.5, "sustain": 0.4}
        steady = {k: v for k, v in STEADY.items() if k not in ("release", "attack", "decay", "sustain")}
        place = {name: first.get(name, 0) + n / SWEEP for name, n in clicks.items()}
        square = lambda low, high, p: (low ** 0.5 + (high ** 0.5 - low ** 0.5) * p) ** 2
        values = {name: 20 * 1000 ** p if name == "lpf" else square(least[name], most[name], p) if name in least else most[name] * p
                  for name, p in place.items()}
        n = lambda **more: protocol.note(4 * NOTE_MS, 57, 0.05, **{**steady, **effects, **more})
        turned = [e for k, name in enumerate(clicks) for e in turns(name, clicks[name], KEY_MS + 400 * k)]
        KEY = KEY_MS + 3000
        key = held(start=KEY, stop=KEY + 400)
        x = play("all_eight", [n()], [*turned, *key], ms=5000)
        y = play("all_eight_said", [n(**values)], key, ms=5000)
        for at in 10, 50, 200, 350, 450, 600:
            for mine, its in zip(window(x, KEY + at, 2048), window(y, KEY + at, 2048)):
                self.assertAlmostEqual(sound.db(sound.rms(mine) ** 2), sound.db(sound.rms(its) ** 2), delta=0.5, msg=at)

    def test_a_decay_falls_to_nothing_unless_the_code_gave_a_sustain(self):
        plain = {k: v for k, v in STEADY.items() if k not in ("attack", "decay", "sustain", "release")}
        whole = {"attack": 0.001, "decay": 0.05, "release": 0.01}   # (the four go together)
        KEY = KEY_MS + 1000
        for name, said, left in (("nothing", {}, None), ("full", {**whole, "sustain": 1}, None), ("some", {**whole, "sustain": 0.5}, 0.5)):
            with self.subTest(name):
                n = protocol.note(4 * NOTE_MS, 57, 0.05, **{**plain, **said})
                turned = [*turns("decay", 10, KEY_MS + 500), *held(start=KEY, stop=KEY + 1200)]
                x = play(f"decay_{name}", [n], turned, ms=KEY + 1400)
                start, end = (sound.rms(window(x, KEY + at, 2048)[0]) for at in (40, 1000))
                if left is None:
                    self.assertLess(end, 0.01 * start)
                else:
                    self.assertAlmostEqual(end / start, left, delta=0.15)

    def test_all_the_drums_move_also_those_that_nobody_has_struck(self):
        for name, clicks in ("decay", -190), ("distort", 200), ("room", 200):
            knob = f"spin K{1 + DRUM_GROUP.index(name)}"
            parts = [60 if clicks > 0 else -60] * (abs(clicks) // 60)
            turned = [(700 + 260 * k, f"{knob} {n}") for k, n in enumerate(parts)]
            for key, drum in zip(WHITE, DRUMS):
                if drum in ("hh", "rim") and name == "decay":
                    continue                       # (shorter than that)
                with self.subTest(name, drum=drum):
                    struck = [protocol.note(4 * NOTE_MS, 0, 0, 0.8, part=0, sound="rd", roomsize=1)]
                    hit = held(key, start=2000, stop=2020)
                    x, y = (window(play(f"drum_{name}_{drum}_{len(t)}", struck, [*t, *hit], ms=2700), 2000) for t in (turned, []))
                    self.assertGreater(sound.difference(x, y, RATE), -40)

    def test_what_sounds_when_the_page_goes_or_comes_back_plays_to_its_end(self):
        x = play("leaves", [note(57, 1.0)], [], ms=2200)
        self.assertGreater(loud(x, NOTE_MS + 800, 0.1), -30)
        self.assertEqual(sound.peak(x[0][RATE * (NOTE_MS + 1100) // 1000:]), 0)
        back = sysex(hello(0, 1, SESSION + 1))
        still = self.heard("key_and_nobody", "plain", [])
        held_on = self.heard("key_and_page", "plain", [(self.KEY + 500, back)])
        self.assertLess(sound.difference(window(held_on, self.KEY + 1000), window(still, self.KEY + 1000), RATE), -80)
        self.assertEqual(sound.peak(held_on[0][RATE * 3800 // 1000:]), 0, "its key ends it")

    def test_zipper_noise_with_each_control_jumping_every_10_ms(self):
        for base, control, _ in (("plain", "lpf", 0), ("filtered", "lpf", 0), ("filtered", "lpq", 0), ("plain", "room", 0), ("plain", "delay", 0), ("fuzzed", "fuzz", 0)):
            with self.subTest(base, control=control):
                quiet = {**self.SOUNDS[base], "sound": "sine", "delaytime": 0.02, "delayfeedback": 0, "roomsize": 0.1, "gain": 0.02 if control == "fuzz" else 0.3}
                if base == "filtered":
                    quiet["lpf"] = 100
                n = [note(33, 0.05, **quiet)]
                group = turns(control, 1, KEY_MS)
                step = -60 if base == "plain" and control == "lpf" else 8
                jumps = [(KEY_MS + 150 + 10 * k, f"{group[1][1].rsplit(' ', 1)[0]} {step if k % 2 == 0 else -step}") for k in range(80)]
                low = [(NOTE_MS + 150 + 100 * k, "tap OCT-") for k in range(2)]   # (43 Hz: what the clip adds to it stays below 2 kHz)
                key = [*low, *held(0, stop=KEY_MS + 1200)]
                x = play(f"zipper_{base}_{control}", n, [group[0], *key, *jumps], ms=2400)
                still = play(f"zipper_still_{base}_{control}", n, key, ms=2400)
                part = lambda z: window(z, KEY_MS + 250)
                self.assertGreater(sound.difference(part(x), part(still), RATE), -40, "the knob is heard")
                found = sound.zipper(part(x), part(still), RATE, limits.ZIPPER)
                print(f"\nzipper noise, {control}, {base}: {found:.0f} dB", end="")
                self.assertLess(found, limits.ZIPPER)


class Budget(unittest.TestCase):
    """What the knobs can turn on is paid for from the start, by every key that is held."""

    def chord(self, name, sounds, keys, cores):
        """Keys pressed one after the other, and then knobs that turn as far as they go: how many notes gave way, and the most that each
        core had."""
        lines = [(100, sysex(goodbye(SESSION)))]
        lines += [(200 + 20 * k, f"key {2 * k} down") for k in range(keys)]
        lines += [(600 + 60 * k, f"spin K{1 + k % 4} {(-60, 60, 60, 60)[k % 4]}") for k in range(20)]
        lines += [(1000, "spin SELECT 1")]
        _, out = budget.record(f"alone_{name}_{keys}_{cores}", [budget.note(0, 57, 0.05, 0.1, **sounds)], 2000, [f"cores {cores}", "guard 0"], during=lines)
        return len(budget.taken_in(out)), budget.loads(out)

    def test_it_holds_with_everything_that_the_knobs_turn_on(self):
        for name, sounds in ("saw", {"sound": "sawtooth"}), ("supersaw", {"sound": "supersaw", "lpf": 900}):
            for cores in 1, 2:
                with self.subTest(name, cores=cores):
                    fit = 0
                    for keys in range(1, 14):
                        gone, loads = self.chord(name, sounds, keys, cores)
                        self.assertLessEqual(max(map(max, loads)), budget.CEILING)
                        fit = keys if not gone else fit
                    print(f"\nkeys at once, {name}, {cores} cores: {fit}", end="")
                    self.assertGreaterEqual(fit, {("saw", 2): 10, ("supersaw", 2): 4}.get((name, cores), 2))


if __name__ == "__main__":
    unittest.main()
