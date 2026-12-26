# SPDX-License-Identifier: GPL-3.0-or-later
"""Blocks that risk being late (late.c). The simulator's processor takes as long as costs.c says, or more with `slow`: what the
FM-1 really takes is measured on it, by bench/load.py."""
import re
import unittest

import sound
from test_budget import CEILING, note, record, taken_in
from test_cores import apart, FREE, LSB, song
from test_link import answer, Device, HELLO, of, protocol, SESSION
from test_notes import steps

IN_TIME = 9000                                   # late.c's
BOTH = ((1, ("cores 1",)), (2, ()))


def work(out):
    """The longest block, in hundredths of a percent of its time, the late blocks, and the voices dropped."""
    return tuple(int(n) for n in re.findall(r"work (\d+) (\d+) (\d+)", out)[-1])


def crowd(n=90, ms=5, long=0.5, **controls):
    """More notes than fit, so that the budget is full, each a little quieter than the one before."""
    some = {k: v for k, v in {"sound": "sawtooth", "lpf": 1500, **controls}.items() if v is not None}
    return [note(ms * k, 40 + k % 30, long, 0.3 - 0.002 * k, part=1 + k % 4, **some) for k in range(n)]


class InTime(unittest.TestCase):
    def test_nothing_goes_when_the_work_takes_what_was_planned(self):
        for cores, how in BOTH:
            for name, notes in (("song", song()), ("crowd", crowd()), ("fuzz", crowd(fuzz=0.5)), ("supersaw", crowd(sound="supersaw")),
                                ("plain", crowd(sound="sine", lpf=None)), ("again", crowd(long=0.02, release=0.01))):
                with self.subTest(name, cores=cores):
                    _, out = record(f"late_no_{name}_{cores}", notes, 900, how, end=("work",))
                    longest, late, dropped = work(out)
                    self.assertGreater(longest, 3000)
                    # (a block in which some notes end and others begin has the ways of both, into the mix and into the fuzz)
                    self.assertLessEqual(longest, CEILING + (600 if name == "fuzz" else 200))
                    self.assertEqual((late, dropped), (0, 0))

    def test_a_note_goes_before_a_block_is_late(self):
        for cores, how in BOTH:
            for slow in (130, 150):
                for name, notes in (("crowd", crowd()), ("fuzz", crowd(fuzz=0.5)), ("few", crowd(n=30, ms=25))):
                    if (name, cores, slow) == ("fuzz", 1, 150):
                        continue         # (four fuzzes on one core take half of a block then, and never give way: the test below)
                    with self.subTest(name, cores=cores, slow=slow):
                        of = f"late_{name}_{cores}_{slow}"
                        _, out = record(of + "_without", notes, 700, (*how, f"slow {slow}", "guard 0"), end=("work",))
                        without, were_late, dropped = work(out)
                        self.assertEqual(dropped, 0)
                        self.assertGreater(were_late, 50 if slow == 150 else -1, "without it, blocks are late")
                        _, out = record(of, notes, 700, (*how, f"slow {slow}"), end=("work",))
                        longest, late, _ = work(out)
                        # (with nothing late there may be nothing to do)
                        self.assertLess(longest, without if were_late else without + 1)
                        self.assertEqual(late, 0)
                        self.assertGreater(longest, 6500, "and no more go than need to")

    def test_a_chord_does_not_come_in_all_at_once(self):
        # (on the FM-1 twelve notes struck together kept the second core waiting for a fifth of a block)
        chords = [note(500 + 125 * t, 40 + n, 0.1, 0.05, part=1 + n % 4, sound="sawtooth") for t in range(8) for n in range(12)]
        _, out = record("late_chords", chords, 1700, during=((450, "starts"),), end=("starts",))
        self.assertLessEqual(int(re.findall(r"^starts (\d+)$", out, re.M)[-1]), 4)

    def test_what_takes_what_was_planned_does_not_pass_for_slow_work(self):
        # (the drum Part's own work had a time and no cost: each core thought itself a quarter slower, and voices went for nothing)
        hits = [note(125 * t + 2 * k, 0, 0, 0.5, sound=s, part=0) for t in range(16) for k, s in enumerate(("bd", "hh"))]
        fuzzed = [note(125 * t, 45, 0.1, 0.2, sound="square", fuzz=0.5) for t in range(16)]
        sent = [note(125 * t, 45, 0.1, 0.2, sound="sawtooth", room=0.3, delay=0.3) for t in range(16)]
        for cores, how in BOTH:
            for name, notes in (("drums", hits), ("fuzz", fuzzed), ("effects", sent), ("all", hits + fuzzed + sent)):
                with self.subTest(name, cores=cores):
                    _, out = record(f"late_pace_{name}_{cores}", notes, 2200, how, end=("pace",))
                    for pace in re.findall(r"^pace (\S+) (\S+)$", out, re.M)[-1][:cores]:
                        self.assertAlmostEqual(float(pace), 1, delta=0.05)

    def test_an_interrupt_does_not_pass_for_slow_work(self):
        # (on the FM-1 four fuzzes lost voices although no block came near its end: spippoli/strudelino#80)
        notes = [note(120 * t, 40 + 7 * t % 24 + 4 * n, 0.2, 0.1, part=p, sound="square", fuzz=0.6, lpf=1500, release=0.3)
                 for t in range(20) for p in (1, 2, 3, 4) for n in range(2)]
        for cores, how, stall in ((1, ("cores 1",), 350), (2, (), 200)):
            with self.subTest(cores=cores):
                _, out = record(f"late_stall_{cores}", notes, 2500, (*how, f"stall {stall}"), end=("work",))
                longest, late, dropped = work(out)
                self.assertGreater(longest, 6900, "the budget is full")
                self.assertLess(longest, IN_TIME)
                self.assertEqual((late, dropped), (0, 0))

    def test_none_goes_once_the_load_is_normal_again(self):
        for cores, how in BOTH:
            with self.subTest(cores=cores):
                notes = [*crowd(50, 10, 0.4), *crowd(50, 10, 0.4)]
                notes = [n if k < 50 else note(1500 + 10 * (k - 50), 40 + k % 30, 0.4, 0.3, part=1 + k % 4, sound="sawtooth", lpf=1500)
                         for k, n in enumerate(notes)]
                _, out = record(f"late_normal_{cores}", notes, 2500, how,
                                during=((100, "slow 150"), (1200, "slow 100"), (1450, "work")), end=("work",))
                dropped = [int(n) for n in re.findall(r"^work \d+ \d+ (\d+)$", out, re.M)]
                self.assertGreater(dropped[0], 0)
                self.assertEqual(dropped[0], dropped[1])
                self.assertGreater(work(out)[0], 7000, "and it is full again")

    def test_four_fuzzes_on_one_core_are_in_time_up_to_140(self):
        for slow, most in ((140, 0), (150, 30)):
            with self.subTest(slow):
                _, out = record(f"late_fuzz_{slow}", crowd(fuzz=0.5), 700, ("cores 1", f"slow {slow}"), end=("work",))
                longest, late, dropped = work(out)
                self.assertGreater(dropped, 0)
                self.assertLessEqual(late, most)
                self.assertLess(longest, 10200, "late by little")

    def test_at_twice_the_cost_few_blocks_are_late(self):
        # (more than ever measured: a dropped voice still costs its fade, and the costly ones come many at a time)
        for cores, how in BOTH:
            for name, notes in (("fuzz", crowd(fuzz=0.5)), ("supersaw", crowd(sound="supersaw"))):
                with self.subTest(name, cores=cores):
                    _, out = record(f"late_twice_{name}_{cores}", notes, 700, (*how, "slow 200"), end=("work",))
                    self.assertLess(work(out)[1], 28)

    def test_when_the_processor_slows_down_while_it_plays(self):
        # (the first slow block is the hard one: nothing told it)
        for cores, how in BOTH:
            with self.subTest(cores=cores):
                _, out = record(f"late_sudden_{cores}", crowd(), 900, how, during=((600, "slow 150"),), end=("work",))
                longest, late, dropped = work(out)
                self.assertGreater(dropped, 0)
                self.assertEqual(late, 0)
                self.assertLessEqual(longest, 10000)


class TheWeakest(unittest.TestCase):
    def chord(self, name, slow, extra=()):
        """Six filtered notes of which one is quiet and released, on one core: at `slow` they are too many by one."""
        notes = [note(0, 82, 0.05, 0.05, sound="sawtooth", lpf=6000, release=0.9), *extra,
                 *(note(20, p, 0.8, 0.2, sound="sawtooth", lpf=900) for p in (45, 52, 57, 60, 64))]
        (x, _), out = record(name, sorted(notes, key=lambda n: n[0]), 700, ("cores 1",), during=((300, f"slow {slow}"),), end=("work",))
        return x, work(out), out

    def level(self, x, pitch, a, b):
        return abs(sound.tone(x[a:b], 44100, 440 * 2 ** ((pitch - 69) / 12)))

    def test_it_is_the_released_one(self):
        whole, (longest, _, none), _ = self.chord("weak_none", 100)
        self.assertEqual(none, 0)
        slow = round(100 * IN_TIME / longest) + 3
        x, (_, late, dropped), out = self.chord("weak_one", slow)
        self.assertEqual((late, dropped), (0, 1))
        self.assertEqual(taken_in(out), [], "no new note took it")
        for pitch in (45, 52, 57, 60, 64):
            was = self.level(whole, pitch, 18000, 26000)
            self.assertAlmostEqual(self.level(x, pitch, 18000, 26000) / was, 1, delta=0.02)
        self.assertLess(self.level(x, 82, 18000, 26000), 0.2 * self.level(whole, 82, 18000, 26000))
        # it fades out: what is missing starts without a step
        gone = [p - q for p, q in zip(whole, x)]
        self.assertGreater(sound.peak(gone), 0.001)
        self.assertLess(steps(gone, 0, len(gone)), 1.2 * steps(whole, 0, len(whole)))

    def test_the_rest_of_the_song_is_the_same(self):
        # a song that fits is not touched by the guard at all: not one voice, and the same sums but for their order
        # (on two cores, as at first the guard takes the costs for what they take, whatever `slow` says)
        one, _ = record("late_same_without", song(), 900, ("cores 1", "stereo 1", FREE))
        two, out = record("late_same", song(), 900, ("ceiling 100000", "slow 50"), end=("work",))
        self.assertEqual(work(out)[1:], (0, 0))
        self.assertLess(apart(one, two), 4 * LSB)


class Told(unittest.TestCase):
    def test_the_status_counts_both(self):
        for name, guard in (("dropped voices", 1), ("late blocks", 0)):
            with self.subTest(name):
                device = Device(f"late_status_{guard}")
                self.addCleanup(device.close)
                device.run(100)
                device.send(HELLO)
                frames = device.run(2)
                device.send(answer(SESSION, of(frames, "welcome")[0]["question"], 0))
                device.run(600)
                for line in ("slow 150", f"guard {guard}"):
                    device.command(f"expect {line}", lambda reply: reply == "ok")
                now = 4 * device.ms
                for seq in range(10):
                    device.send(protocol.bundle(SESSION, seq, *(protocol.note(now + 800 + 40 * seq + k, 40 + 3 * seq + k, 0.6, 0.2, sound="sawtooth",
                                                                             lpf=1500) for k in range(4))))
                counters = of(device.run(1500), "status")[-1]["counters"]
                self.assertGreater(counters[name], 0)
                self.assertEqual(counters["late blocks" if guard else "dropped voices"], 0)

    def test_the_readout(self):
        _, out = record("late_log", crowd(), 700, ("slow 150",), end=("load_log", "work", "load_log"))
        lines = [t for t in re.findall(r"^log (.*)$", out, re.M) if not t.startswith("bench")]
        self.assertEqual(len(lines), 12)
        self.assertLessEqual(max(map(len, lines)), 40)
        first, second = lines[:6], lines[6:]
        shape = (r"load n (\d+) avg (\d+) worst (\d+)", r"plan avg (\d+) worst (\d+)", r"second avg (\d+) worst (\d+)",
                 r"cost first (\d+) second (\d+)", r"voices taken (\d+) dropped (\d+)", r"late (\d+) cores 2 why 0 stack \d+")
        load, plan, other, cost, voices, late = [[int(n) for n in re.fullmatch(s, line).groups()] for s, line in zip(shape, first)]
        longest, late_blocks, dropped = work(out)
        self.assertEqual((load[2], late, voices[1]), (longest, [late_blocks], dropped))
        self.assertGreater(load[0], 100)
        self.assertEqual(voices[0], len(taken_in(out)))
        for avg, worst in (load[1:], plan, other):
            self.assertLessEqual(avg, worst)
        # the work takes 1.5 times what the costs say
        self.assertAlmostEqual(other[0] / cost[1], 1.5, delta=0.05)
        self.assertEqual(re.fullmatch(shape[0], second[0])[1], "0", "each time it starts again")


if __name__ == "__main__":
    unittest.main()
