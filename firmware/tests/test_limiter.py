# SPDX-License-Identifier: GPL-3.0-or-later
"""The limiter (limiter.c) and MASTER after it: nothing gets past full scale, nothing changes below, and the USB recording does not
follow MASTER."""
import math
import unittest

import sound
from test_bench import line
from test_budget import BUILD, note, record

RATE = 44100
LIMIT = 0.95
SPAN = 32
OPEN = ("master 4096",)                          # MASTER at its highest, where it changes nothing
LSB = 1 / 8388608


def usb(name):
    left, right, _ = sound.read_stereo(BUILD / "sim" / "budget" / name / "usb.wav")
    return left, right


def recorded(name, notes, ms, before=OPEN, during=()):
    """What the app plays, and the USB recording from the same moment on."""
    heard, _ = record(name, notes, ms, (*before, "usb_rec usb.wav"), during=during, end=("usb_recstop",))
    both = usb(name)
    start = len(both[0]) - len(heard[0])
    return heard, tuple(x[start:] for x in both)


class NothingPasses(unittest.TestCase):
    def test_however_loud(self):
        chord = (33, 40, 45, 52)
        for name, controls in (("saws", {"sound": "supersaw", "unison": 7}), ("fuzz", {"sound": "square", "fuzz": 1}),
                               ("ring", {"sound": "sawtooth", "lpf": 440, "lpq": 40}), ("bass", {"sound": "sine"}), ("noise", {"sound": "white"})):
            for gain, more in ((1, {}), (4, {"postgain": 4}), (60, {"postgain": 60})):
                with self.subTest(name, gain=gain, **more):
                    notes = [note(60 * k, p + 12 * (part % 2), 0.4, gain, part=part, pan=part / 5, **controls, **more)
                             for part in (1, 2, 3, 4) for k, p in enumerate(chord)]
                    heard, tape = recorded(f"limit_{name}_{gain}", sorted(notes, key=lambda n: n[0]), 800)
                    for side in (*heard, *tape):
                        self.assertLessEqual(sound.peak(side), LIMIT + 1 / 32768)
                    self.assertGreater(max(map(sound.peak, heard)), 0.6 * LIMIT, "and it is not turned down more than it must")

    def test_below_it_not_one_bit_changes(self):
        notes = [note(150 * k, 40 + 7 * k, 0.3, 0.7, sound="supersaw", pan=k / 5, lpf=2000) for k in range(6)]
        with_it, _ = record("limit_none", notes, 1200, OPEN)
        without, _ = record("limit_off", notes, 1200, (*OPEN, line("limited", 0)))
        self.assertLess(max(map(sound.peak, with_it)), LIMIT)
        self.assertGreater(max(map(sound.peak, with_it)), 0.3)
        same = lambda by: [sum(x != y for x, y in zip(a[by:], b)) for a, b in zip(with_it, without)] == [0, 0]
        # (its delay, give or take the block that the switch takes)
        self.assertTrue(any(same(SPAN + by) for by in (-256, 0, 256)))

    def test_a_note_is_heard_at_its_time(self):
        (x, _), _ = record("limit_time", [note(100, 69, 0.2, 1, sound="square", attack=0)], 400)
        first = next(i for i, v in enumerate(x) if abs(v) > 0.0001)
        self.assertAlmostEqual(first, 4389, delta=2, msg="where it was before there was a limiter")


class HowItSounds(unittest.TestCase):
    def test_both_sides_go_down_together(self):
        # a loud burst on the left turns the quiet tone on the right down, as much as itself
        tone = note(0, 81, 1, 0.2, sound="sine", pan=1)
        burst = [note(300, 45, 0.2, 4, sound="sine", pan=0)]
        (left, right), _ = record("limit_sides", [tone, *burst], 900, OPEN)
        (_, quiet), _ = record("limit_quiet", [tone], 900, OPEN)
        a, b = RATE * 380 // 1000, RATE * 460 // 1000
        down = sound.rms(right[a:b]) / sound.rms(quiet[a:b])
        self.assertAlmostEqual(sound.peak(left[a:b]), LIMIT, delta=0.01)
        want = LIMIT / (4 * sound.peak(quiet[a:b]) / 0.2)
        self.assertAlmostEqual(down, want, delta=0.03 * want)

    def test_a_steady_tone_is_only_turned_down(self):
        for pitch in (29, 45, 69):
            with self.subTest(pitch):
                (x, _), _ = record(f"limit_tone_{pitch}", [note(0, pitch, 1.4, 6, sound="sine")], 1300, OPEN)
                hz, some = 440 * 2 ** ((pitch - 69) / 12), x[RATE // 2:RATE // 2 + 32768]
                first = abs(sound.tone(some, RATE, hz))
                over = math.sqrt(sum(abs(sound.tone(some, RATE, hz * k)) ** 2 for k in range(2, 8)))
                self.assertLess(20 * math.log10(over / first), -60)

    def test_its_gain_never_jumps(self):
        # a high tone under a bass that comes and goes: a step of the gain would be a click in it
        notes = [note(0, 45, 1.2, 0.5, sound="sine"), *(note(200 * k + 100, 47, 0.06, 5, sound="sine", attack=0.02, release=0.02) for k in range(5))]
        (x, _), _ = record("limit_steps", notes, 1250, OPEN)
        slope = LIMIT * 2 * math.pi * 124 / RATE           # the steepest that a wave of the bass's pitch is
        self.assertLess(max(abs(p - q) for p, q in zip(x, x[1:])), 1.6 * slope)


class Master(unittest.TestCase):
    NOTES = [note(0, 57, 0.9, 0.5, sound="supersaw")]

    def test_it_changes_the_output_and_not_the_recording(self):
        tapes = {}
        for pot in (4096, 2048, 0):
            (x, _), tapes[pot] = recorded(f"master_{pot}", self.NOTES, 700, (f"master {pot}",))
            level = sound.rms(x[RATE // 5:]) / sound.rms(tapes[pot][0][RATE // 5:])
            self.assertAlmostEqual(level, (pot / 4096) ** 2, delta=0.003)
        self.assertEqual(tapes[4096], tapes[2048])
        self.assertEqual(tapes[4096], tapes[0])

    def test_turning_it_makes_no_step(self):
        tone = [note(0, 45, 0.9, 0.8, sound="sine")]
        (x, _), tape = recorded("master_turn", tone, 800, during=((300, "master 1000"), (500, "master 4096")))
        _, still = recorded("master_still", tone, 800)
        both = min(len(tape[0]), len(still[0]))
        self.assertEqual(tape[0][:both], still[0][:both])
        self.assertLess(max(abs(p - q) for p, q in zip(x, x[1:])), 1.3 * max(abs(p - q) for p, q in zip(still[0], still[0][1:])) + 1 / 32768)


if __name__ == "__main__":
    unittest.main()
