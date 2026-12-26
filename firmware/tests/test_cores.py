# SPDX-License-Identifier: GPL-3.0-or-later
"""The two cores (docs/adr/0002) in the simulator: that they sound as one, that neither is given more than its budget, and what
happens when the second one fails.

The simulated second core runs its whole job before the first core's share, or after it ("core2 later"), never at the same time:
what two real cores could do to each other is for the FM-1 to show. It fails as the real one can: it does not answer at the
start, it refuses a job, or it stops in the middle of a voice. The ceiling is high where a test compares sounds: the same
voices must play."""
import os
import random
import re
import subprocess
import unittest
from unittest import mock

import protocol
import sound
from protocol import answer
from test_budget import ALWAYS, CEILING, COSTS, PLAIN, START_MS, WAY, loads, note, record, taken_in, tri
from test_link import HELLO, SESSION, Device, of, sysex
from test_drums import hit
from test_duck import duck
from test_notes import FULL, LOWEST, RATE, steps

FREE = "guard 0\nceiling 100000"           # (so that late.c takes no note either)
LSB = 1 / 2 ** 23
BLOCK = 256


def apart(a, b, first=0, last=None):
    """The most that two stereo recordings differ."""
    return max(abs(p - q) for x, y in zip(a, b) for p, q in zip(x[first:last], y[first:last]))


def song(supersaws=True):
    """Some of everything, on the five Parts, two of them with a fuzz, and an orbit that goes down again and again."""
    wide = "supersaw" if supersaws else "square"
    return sorted([
        *(note(125 * k, 33 + k % 5, 0.1, 0.4, part=1, sound="sawtooth", lpf=700, lpq=8, lpenv=2, fuzz=0.6) for k in range(6)),
        *(note(250 * k, p, 0.2, 0.2, part=2, sound=wide, lpf=1500, release=0.3, pan=0.3, drift=6) for k in range(3) for p in (57, 60, 64)),
        *(note(60 * k, 50 + k, 0.05, 0.3, part=3, sound="square", distort=1, hpf=300, fuzz=0.3, pan=0.8, orbit=1 + k // 2 % 2) for k in range(10)),
        *(note(125 * k, 72 - k, 0.1, 0.3, part=4, sound=s, bpf=900, vib=5, ftype=1, lpf=3000) for k, s in
          enumerate(("sine", "triangle", "pulse", "pink", "white", "sawtooth"))),
        *(duck(100 * k + 10, 1, 0.09, 0.4) for k in range(9)),
        *(hit(100 * k, s, 0.4, pan=0.2 + 0.1 * (k % 3), hpf=80, distort=1, delay=0.3) for k, s in enumerate(("bd", "oh", "sd", "hh", "cp", "rim", "cr")))], key=lambda n: n[0])


class SoundAsOne(unittest.TestCase):
    def test_the_recording_equals_the_one_of_one_core(self):
        one, _ = record("cores_1", song(), 900, ("cores 1", "stereo 1", FREE))
        for name, how in (("before", ()), ("after", ("core2 later",))):
            with self.subTest(name):
                two, out = record(f"cores_2_{name}", song(), 900, (*how, FREE))
                self.assertGreater(min(loads(out)[-1]), 1500, "both work")
                self.assertGreater(sound.peak(two[0]), 0.05)
                # (sums in another order are rounded another way)
                self.assertLess(apart(one, two), 4 * LSB)

    def test_whichever_core_comes_first_not_one_bit_changes(self):
        first, later = (record(f"order_{len(how)}", song(), 900, (*how, FREE))[0] for how in ((), ("core2 later",)))
        self.assertEqual(first, later)

    def test_supersaws_are_in_stereo(self):
        (left, right), _ = record("wide", [note(0, 57, 0.3, sound="supersaw")], 400)
        self.assertGreater(max(abs(p - q) for p, q in zip(left, right)), 0.01)


class Budgets(unittest.TestCase):
    def test_neither_is_passed_whatever_comes(self):
        def one(dice, ms):
            some = {k: v for k, v in (("lpf", 900), ("hpf", 200), ("distort", 1), ("vib", 5), ("penv", 7), ("fuzz", 0.4),
                                      ("pan", dice.random()), ("orbit", dice.randrange(1, 4)), ("ftype", 1), ("bpf", 700)) if dice.random() < 0.35}
            return note(ms, dice.randrange(33, 80), dice.choice((0.004, 0.05, 0.2, 0.6)), 0.2, part=dice.randrange(1, 5),
                        sound=dice.choice(("sawtooth", "supersaw", "supersaw", "square", "sine", "white")),
                        release=dice.choice((0.002, 0.05, 0.8)), decay=0.05, sustain=dice.choice((0, 0.5)), **some)
        for seed in range(24):
            dice = random.Random(100 + seed)
            times = sorted(dice.choice((dice.uniform(0, 1000), 125 * dice.randrange(8))) for _ in range(160))
            lead = (150, 6, 2, -10)[seed % 4]
            with self.subTest(seed=seed, lead=lead):
                _, out = record(f"cores_random_{seed}", sorted([one(dice, ms) for ms in times] + [duck(100 * k, 1 + k % 3, 0.2) for k in range(12)], key=lambda e: e[0]), 1200, ("core2 later",) * (seed // 4 % 2), lead)
                self.assertLessEqual(max(loads(out)[-1]), CEILING)
                self.assertLessEqual(int(re.findall(r"load .* (\d+)$", out, re.M)[-1]), CEILING, "nor by the whole block")
                self.assertGreater(min(loads(out)[-1]), 0.8 * CEILING, "and both are used")

    def test_a_fuzz_more_makes_room_on_both(self):
        # every Part fills up, then all four get a fuzz
        low = [note(k, 45 + k % 20, 1, 0.1, part=1 + k % 4, sound="sawtooth", lpf=900) for k in range(24)]
        fuzz = [note(300 + 40 * p, 40, 0.3, 0.1, part=1 + p, sound="sawtooth", fuzz=0.5) for p in range(4)]
        _, out = record("fuzz_more", [*low, *fuzz], 800)
        self.assertLessEqual(max(loads(out)[-1]), CEILING)
        self.assertTrue(taken_in(out))

    def test_two_cores_play_about_twice_as_many(self):
        notes = [note(k, 40 + k, 0.5, 0.1, sound="sawtooth", lpf=900) for k in range(40)]
        lost = [len(taken_in(record(f"many_{cores}", notes, 700, (f"cores {cores}",))[1])) for cores in (1, 2)]
        self.assertGreater(40 - lost[1], 1.9 * (40 - lost[0]))

    def test_many_of_the_cheapest(self):
        # more than there are voices, held: the new ones still play
        crowd = [note(k, 60, 1.5, 0.02, sound="white", part=1 + k % 4) for k in range(60)]
        last = tri(600, 69, 0.1, 1, part=2, pan=1)
        (left, right), out = record("cheapest", [*crowd, last], 900, lead=20)
        self.assertLessEqual(max(loads(out)[-1]), CEILING)
        at = RATE * 600 // 1000
        self.assertGreater(abs(sound.tone(right[at + 400:at + 4000], RATE, 440)), 0.03)

    def test_a_released_voice_of_the_other_core_goes_before_a_held_one(self):
        held = [tri(k, 40 + k, 1, 0.1) for k in range(8)]
        tails = [tri(20 + k, 60 + k, 0.05, 0.1, release=2) for k in range(4)]
        room = f"ceiling {ALWAYS + COSTS["SECOND"] + 6 * PLAIN + WAY}"
        out = record("other_core", [*held, *tails, *(tri(300 + 20 * k, 70 + k, 0.5) for k in range(4))], 700, (room,))[1]
        self.assertGreaterEqual(len(taken_in(out)), 1)
        self.assertEqual({how for *_, how in taken_in(out)}, {"released"})


class Failure(unittest.TestCase):
    """What a second core that fails at any point leaves behind."""

    HOW = [("misread",), *(("fault", n) for n in (1, 2, 5, 9, 14, 23, 38))]

    def test_the_block_is_whole_and_the_sound_goes_on(self):
        # without supersaws, which change: all the rest is as if nothing had happened
        whole, _ = record("whole", song(False), 900, (FREE,))
        for how in self.HOW:
            for order in ((), ("later",)):
                line = "core2 " + " ".join(map(str, how))
                with self.subTest(line, order=order):
                    x, out = record("fails", song(False), 900, (FREE,), during=[(300, line)], end=("cores_now",))
                    self.assertIn("cores 1", out)
                    self.assertLess(apart(whole, x), 6 * LSB)

    def test_not_one_bit_of_the_block_changes(self):
        # wherever it stops, with everything that its voices can change: the low-passes and distortions of both sides, supersaws
        # on their way to mono and back, as their Part's fuzz comes and goes, notes with a place of their own, the fuzzes, those that
        # the effects wait for too, the effects, and the drum Part
        turning = [note(100 * k, 50 + k, 0.25, 0.2, part=3, sound="supersaw", lpf=2000, distort=0.5, hpf=100, **({"fuzz": 0.5} if k % 2 else {}))
                   for k in range(8)]
        sending = [note(90 * k, 40 + k, 0.08, 0.2, part=4, sound="sawtooth", fuzz=0.4, delay=0.4, delaytime=0.05, room=0.3) for k in range(8)]
        hits = [note(110 * k, 0, 0, 0.3, part=0, sound="bd" if k % 2 else "sd", room=0.2) for k in range(7)]
        notes = sorted([n for n in song() if n[0] < 700] + turning + sending + hits, key=lambda n: n[0])
        whole, _ = record("exact", notes, 800, (FREE,))
        first, where = RATE * START_MS // 1000, set()
        for ms, all_of in ((300, 110), (306, 40), (420, 120)):   # (every step of a block, at one time)
            for n in (*range(1, all_of), *range(all_of, 220, 6)):
                with self.subTest(ms=ms, step=n):
                    x, out = record("exact_fails", notes, 800, (FREE,), during=[(ms, f"core2 fault {n}")], end=("core2_failed",))
                    at, what = re.search(r"failed (\d+) (\w+)", out).groups()
                    end = int(at) + BLOCK - first
                    self.assertGreater(end, RATE * ms // 1000)
                    self.assertTrue(all(p[:end] == q[:end] for p, q in zip(x, whole)), f"the block at {at} is not whole")
                    where.add(what)
        self.assertEqual(where, {"voices", "fuzzes", "last"})

    def test_not_one_bit_of_the_block_changes_while_knobs_move_its_notes(self):
        rich = {"lpf": 900, "hpf": 60, "bpf": 700, "distort": 0.5, "room": 0.2, "vib": 5}
        ends = {"gain": (0.1, 0.3), "lpf": (900, 3000), "hpf": (60, 200), "pan": (0.2, 0.9), "distort": (0.5, 2), "room": (0.2, 0), "vib": (5, 1),
                "spread": (0.8, 0.1), "fuzz": (0, 0.5)}
        follow = {name: k for k, name in enumerate(ends)}
        notes = [note(0, 40 + 5 * k, 0.7, 0.1, part=1 + k % 2, sound=("supersaw", "sawtooth", "pulse")[k % 3], **rich, pan=0.2, spread=0.8,
                      fuzz=0, follow=follow) for k in range(6)]
        turns = [(260 + 4 * k, sysex(protocol.bundle(SESSION, 90 + k, *(protocol.knob(binding, name, ends[name][k % 2 == 0]) for name, binding in follow.items()))))
                 for k in range(30)]
        whole, _ = record("turning", notes, 500, (FREE,), during=turns)
        first = RATE * START_MS // 1000
        for ms in (300, 303):
            for n in range(1, 120, 2):
                with self.subTest(ms=ms, step=n):
                    x, out = record("turning_fails", notes, 500, (FREE,), during=[*turns, (ms, f"core2 fault {n}")], end=("core2_failed",))
                    end = int(re.search(r"failed (\d+) ", out)[1]) + BLOCK - first
                    self.assertGreater(end, RATE * ms // 1000)
                    self.assertTrue(all(p[:end] == q[:end] for p, q in zip(x, whole)), "the block is not whole")

    def test_in_the_middle_of_the_fuzzes(self):
        # two Parts with a fuzz and one note each: the second core has one voice and one fuzz, and refuses the fuzz
        notes = [note(0, 40 + 7 * p, 0.6, 0.3, part=1 + p, sound="sawtooth", fuzz=0.5) for p in range(2)]
        whole, _ = record("fuzzes", notes, 700, (FREE,))
        x, out = record("fuzzes_fail", notes, 700, (FREE,), during=[(300, "core2 misread_fuzz")], end=("cores_now",))
        self.assertIn("cores 1", out)
        self.assertLess(apart(whole, x), 6 * LSB)

    def test_supersaws_go_to_mono_without_a_click(self):
        notes = [note(0, 45, 0.8, 0.5, sound="supersaw", lpf=400, spread=1)]
        still, _ = record("mono_still", notes, 900, (FREE,))
        for how in self.HOW[:4]:
            line = "core2 " + " ".join(map(str, how))
            with self.subTest(line):
                (left, right), _ = record("to_mono", notes, 900, (FREE,), during=[(300, line)])
                for x, y in ((left, still[0]), (right, still[1])):
                    self.assertLess(steps(x, 0, RATE * 7 // 10), 1.15 * steps(y, 0, RATE * 7 // 10))
                end = RATE * 400 // 1000
                self.assertGreater(max(abs(p - q) for p, q in zip(left[:end // 2], right[:end // 2])), 0.01)
                self.assertEqual(left[end:], right[end:], "mono at the end")

    def test_what_no_longer_fits_goes_by_the_usual_rules(self):
        # both cores full of held notes, and some tails: the tails go first, then the oldest of the Part that uses most
        fits = ALWAYS + COSTS["SECOND"] + 5 * PLAIN + WAY
        held = [tri(k, LOWEST, 1, 0.05, part=1) for k in range(8)]
        tails = [tri(10 + k, LOWEST, 0.05, 0.05, part=1, release=2) for k in range(2)]
        level = 1.18 * FULL * 0.05
        (x, _), out = record("smaller", [*held, *tails], 900, (f"ceiling {fits}",), during=[(299, "load"), (300, "core2 misread"), (320, "load")])
        taken = taken_in(out)
        self.assertEqual([t[3] for t in taken], ["released"] * 2 + ["held"] * 3)
        full, _, after = loads(out)
        self.assertGreater(min(full), ALWAYS)
        self.assertLessEqual(after[0], fits - COSTS["SECOND"])
        self.assertEqual(after[1], 0)
        self.assertLess(steps(x, 1000, RATE // 2), 10 * (4 * level * 8.18 / RATE + 1.2 * level / 128))

    def test_later_notes_keep_to_one_core(self):
        notes = [note(60 * k, 40 + k, 0.4, 0.1, sound="sawtooth", lpf=900, part=1 + k % 4) for k in range(20)]
        _, out = record("one_left", notes, 1500, during=[(200, "core2 fault 3"), (240, "load")])
        self.assertEqual(loads(out)[-1][1], 0)
        self.assertLessEqual(loads(out)[-1][0], CEILING)


class Status(unittest.TestCase):
    def cores(self, name, line=None):
        device = Device(name)
        self.addCleanup(device.close)
        device.run(100)
        device.send(HELLO)
        frames = device.run(2)
        device.send(answer(SESSION, of(frames, "welcome")[0]["question"], 0))
        frames += device.run(600)
        if line:
            device.command(f"expect {line}", lambda reply: reply == "ok")
            now = 4 * device.ms
            device.send(protocol.bundle(SESSION, 0, *(protocol.note(now + 400 + k, 50 + k, 0.3, 0.2) for k in range(4))))
            frames += device.run(1500)
        return [s["cores"] for s in of(frames, "status")]

    def test_two_when_both_work(self):
        self.assertEqual(self.cores("status_two"), [2])

    def test_one_when_the_second_does_not_start(self):
        with mock.patch.dict(os.environ, STRUDELINO_CORE2="silent"):
            self.assertEqual(self.cores("status_silent"), [1])
            (left, right), out = record("silent", [note(0, 57, 0.3, sound="supersaw")], 400)
        self.assertEqual(left, right)
        self.assertGreater(sound.peak(left), 0.02)
        self.assertEqual(loads(out)[-1][1], 0)

    def test_one_from_the_moment_it_fails(self):
        self.assertEqual(self.cores("status_fails", "core2 misread"), [2, 1])


if __name__ == "__main__":
    unittest.main()
