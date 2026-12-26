# SPDX-License-Identifier: GPL-3.0-or-later
"""The Device's one delay (delay.c) in the simulator: its repeats, who sets it, that a new time makes no click, and that it goes on when
the notes, the page or the second core do not."""
import math
import unittest

import protocol
import sound
from test_budget import BUILD, CEILING, loads, note, record, START_MS
from test_link import HELLO, SESSION, sysex

RATE = 44117.647                                   # the FM-1's
OPEN = ("master 4096",)
FULL = 0.25                                        # a square at gain 1


def bundle(*records, seq=100):
    return sysex(protocol.bundle(SESSION, seq, *records))


def play(name, notes, ms, before=OPEN, **more):
    (left, right), out = record(name, notes, ms, before, **more)
    return left, right, out


def at(x, seconds, long=0.05):
    first = round(seconds * RATE)
    return x[first:first + round(long * RATE)]


def hit(ms, gain=0.5, pitch=69, **controls):
    return note(ms, pitch, 0.04, gain, **{"sound": "sawtooth", **controls})


def largest_step(x):
    return max(abs(a - b) for a, b in zip(x, x[1:]))


class Repeats(unittest.TestCase):
    def test_they_bounce_get_darker_and_die_away(self):
        left, right, _ = play("bounce", [hit(0, delay=0.5, delaytime=0.2, delayfeedback=0.5)], 1500)
        dry = sound.rms(at(left, 0))
        self.assertAlmostEqual(sound.rms(at(left, 0.2)) / dry, 0.5, delta=0.01)
        self.assertLess(sound.rms(at(right, 0.2)), 1e-5)
        tone = lambda x, n: abs(sound.tone(x, RATE, 440 * n))
        before = at(left, 0.2)
        for k in range(2, 6):
            here, there = (left, right) if k % 2 else (right, left)
            now = at(here, 0.2 * k)
            self.assertLess(sound.rms(at(there, 0.2 * k)), 0.01 * sound.rms(now))
            for n in (1, 5, 9):                    # (the low-pass at 3.4 kHz, and half of it back)
                want = 0.5 * abs(0.38 / (1 - 0.62 * complex(math.cos(2 * math.pi * 440 * n / RATE), -math.sin(2 * math.pi * 440 * n / RATE))))
                self.assertAlmostEqual(tone(now, n) / tone(before, n), want, delta=0.12 * want)
            before = now

    def test_the_send_comes_after_postgain_and_pan_does_not_move_it(self):
        repeat = lambda name, **c: [sound.rms(at(x, 0.2)) for x in play(name, [hit(0, delaytime=0.2, delayfeedback=0, **c)], 400)[:2]]
        plain = repeat("send", delay=0.8)
        self.assertAlmostEqual(repeat("send_postgain", delay=0.8, postgain=0.5)[0] / plain[0], 0.5, delta=0.01)
        self.assertAlmostEqual(repeat("send_less", delay=0.4)[0] / plain[0], 0.5, delta=0.01)
        for pan in (0, 0.5, 1):
            moved = repeat(f"send_pan_{pan}", delay=0.8, pan=pan)
            self.assertAlmostEqual(moved[0] / plain[0], 1, delta=0.01)
            self.assertLess(moved[1], 1e-5)

    def test_a_supersaw_sends_as_much_in_stereo_as_in_mono(self):
        sizes = []
        for stereo in (0, 1):
            left, _, _ = play(f"send_wide_{stereo}", [note(0, 57, 0.4, 0.5, sound="supersaw", delay=1, delaytime=0.6, delayfeedback=0)], 1100,
                              (*OPEN, f"stereo {stereo}"))
            sizes.append(sound.rms(at(left, 0.6, 0.4)))
        self.assertAlmostEqual(sizes[1] / sizes[0], 1, delta=0.12)

    def test_with_the_highest_feedback_they_still_die_away(self):
        left, right, _ = play("forever", [hit(0, 1, delay=1, delaytime=0.03, delayfeedback=1, pitch=57)], 9000)
        sizes = [sound.rms(at(left, s, 0.5)) for s in (0.5, 2, 4, 6, 8)]
        self.assertTrue(all(b <= 0.8 * a for a, b in zip(sizes, sizes[1:])), sizes)

    def test_its_16_bits_add_no_noise_above_the_limit(self):
        # a sine that comes back: what is not at its pitch, against the sound, at any level
        for gain in (1, 0.03):
            with self.subTest(gain):
                (left, right), _ = record(f"noise_{gain}", [note(0, 69, 0.9, gain, sound="sine", delay=1, delaytime=1, delayfeedback=0.9)], 1950, OPEN)
                x = left[round(1.1 * RATE):round(1.1 * RATE) + 32768]
                noise = sound.off_harmonics(x, x, RATE, 440)
                level = noise[0] if isinstance(noise, tuple) else noise
                self.assertLess(level, -90)

    def test_without_a_send_nothing_changes(self):
        notes = [note(100 * k, 45 + 5 * k, 0.2, 0.4, sound="supersaw", lpf=1500, pan=k / 6, fuzz=0.4 if k > 3 else 0) for k in range(7)]
        plain = play("no_send", notes, 900)
        other = [note(100 * k, 45 + 5 * k, 0.2, 0.4, sound="supersaw", lpf=1500, pan=k / 6, fuzz=0.4 if k > 3 else 0, delay=0, delaytime=0.1)
                 for k in range(7)]
        self.assertEqual(plain[:2], play("no_send_time", other, 900)[:2])


class Time(unittest.TestCase):
    def first_repeat(self, left, after):
        """Seconds from the start of a note at `after` to its first repeat: where the sound begins again after silence."""
        x = left[round((after + 0.06) * RATE):]
        return 0.06 + next(i for i, v in enumerate(x) if abs(v) > 0.002) / RATE

    def test_it_is_three_eighths_of_a_second_at_first_then_the_last_one_received(self):
        notes = [hit(0, delay=1, delayfeedback=0), hit(500, delay=1, delaytime=0.1, delayfeedback=0), hit(1000, delay=1, delayfeedback=0)]
        left, _, _ = play("time_default", notes, 1500)
        for after, want in ((0, 0.375), (0.5, 0.1), (1, 0.1)):
            self.assertAlmostEqual(self.first_repeat(left, after), want, delta=0.002)

    def test_it_is_at_most_a_second(self):
        for seconds in (1, 4):
            left, _, _ = play(f"time_{seconds}", [hit(0, delay=1, delaytime=seconds, delayfeedback=0)], 1300)
            self.assertAlmostEqual(self.first_repeat(left, 0), 1, delta=0.002)

    def test_the_shortest_one_is_heard(self):
        left, _, _ = play("time_least", [hit(0, delay=1, delaytime=0, delayfeedback=0.5)], 300)
        self.assertGreater(sound.rms(at(left, 0)), 0)

    def test_the_latest_note_that_uses_it_decides(self):
        notes = [hit(0, delay=1, delaytime=0.2, delayfeedback=0), hit(100, delaytime=0.3), hit(400, delay=1, delaytime=0.15, delayfeedback=0)]
        left, _, _ = play("time_latest", notes, 900)
        self.assertAlmostEqual(self.first_repeat(left, 0.1), 0.1, delta=0.002, msg="a note without a send does not move it")
        self.assertAlmostEqual(self.first_repeat(left, 0.4), 0.15, delta=0.002)

    def test_a_settings_record_changes_it_at_its_time(self):
        # (the note at 0 is of a Device whose time is 0.2; then a record, for 300 ms, says 0.1)
        notes = [hit(0, delay=1, delaytime=0.2, delayfeedback=0), hit(600, delay=1, delayfeedback=0)]
        one = bundle(protocol.settings(4 * (START_MS + 300), delaytime=0.1))
        left, _, out = play("time_settings", notes, 900, during=((100, one),))
        self.assertAlmostEqual(self.first_repeat(left, 0), 0.2, delta=0.002)
        self.assertAlmostEqual(self.first_repeat(left, 0.6), 0.1, delta=0.002)


class NewTimes(unittest.TestCase):
    """A low sine through the delay: a click would stand out, and another pitch."""

    def moving(self, name, times, ms=1500, **more):
        held = note(0, 45, ms / 1000 - 0.1, 0.5, sound="sine", delay=1, delaytime=times[0], delayfeedback=0.5)
        quiet = [note(200 + 100 * k, 45, 0.02, 0.0005, sound="sine", delay=0.001, delaytime=t, delayfeedback=0.5) for k, t in enumerate(times[1:])]
        return play(name, [held, *quiet], ms, **more)

    def test_no_click_also_when_it_changes_at_every_note(self):
        still = self.moving("still", [0.1])
        for name, times in (("one", [0.1, 0.35]), ("every", [0.1, 0.35, 0.05, 0.5, 0.12, 0.3, 0.02, 0.6, 0.1, 0.33, 0.2])):
            with self.subTest(name):
                left, right, _ = self.moving(f"move_{name}", times)
                for x, y in ((left, still[0]), (right, still[1])):
                    self.assertLess(largest_step(x), 1.6 * largest_step(y))

    def test_no_change_of_pitch(self):
        # (a glide of 20 ms from 0.35 s to 0.05 would be a sweep up to 16 times the pitch: also the test above would find it)
        held = note(0, 69, 1.4, 0.3, sound="sine", postgain=1, delay=1, delaytime=0.35, delayfeedback=0)
        turn = note(700, 69, 0.02, 0.0001, sound="sine", delay=0.001, delaytime=0.05, delayfeedback=0)
        left, _, _ = play("move_pitch", [held, turn], 1100)
        for ms in range(500, 900, 25):
            x = left[round(ms * RATE / 1000):round((ms + 50) * RATE / 1000)]
            crossed = [i for i in range(1, len(x)) if x[i - 1] < 0 <= x[i]]
            for a, b in zip(crossed, crossed[1:]):
                self.assertAlmostEqual(RATE / (b - a), 440, delta=18)

    def test_the_last_of_many_times_wins(self):
        notes = [hit(0, delay=1, delaytime=0.3, delayfeedback=0), *(hit(100 + 5 * k, 0.0001, delay=0.001, delaytime=0.5 - 0.05 * k, delayfeedback=0)
                                                                    for k in range(6)), hit(600, delay=1, delayfeedback=0)]
        left, _, _ = play("move_last", notes, 1100)
        self.assertAlmostEqual(Time().first_repeat(left, 0.6), 0.25, delta=0.002)


class Parts(unittest.TestCase):
    def test_with_a_fuzz_the_send_is_the_parts(self):
        # two notes of a chord, the second one received with a send: all that comes out of the fuzz goes into the delay
        chord = lambda **c: [note(0, 57, 0.1, 0.5, sound="sawtooth", fuzz=0.5), note(0, 64, 0.1, 0.5, sound="sawtooth", fuzz=0.5, **c)]
        left, right, _ = play("fuzz_send", chord(delay=0.5, delaytime=0.3, delayfeedback=0), 600)
        dry, wet = at(left, 0, 0.12), at(left, 0.3, 0.12)
        self.assertAlmostEqual(sound.rms(wet) / sound.rms(dry), 0.5, delta=0.02)

    def test_turning_the_send_of_a_fuzzed_part_makes_no_click(self):
        held = note(0, 45, 1, 0.3, sound="sine", fuzz=0.1, delay=1, delaytime=0.1, delayfeedback=0)
        turned = note(400, 45, 0.02, 0.0001, sound="sine", fuzz=0.1, delaytime=0.1)
        still = play("fuzz_still", [held], 900)[0]
        x = play("fuzz_turn", [held, turned], 900)[0]
        self.assertLess(sound.rms(at(x, 0.7)), sound.rms(at(still, 0.7)))
        self.assertLess(largest_step(x), 1.2 * largest_step(still))

    def test_notes_with_the_same_pan_and_send_are_mixed_once(self):
        most = lambda name, one, other: loads(record(name, [note(0, 57, 0.2, **one), note(0, 64, 0.2, **other)], 300, ("cores 1",))[1])[-1][0]
        same = most("way_same", {"delay": 0.3}, {"delay": 0.3})
        from test_budget import COSTS
        self.assertEqual(most("way_apart", {"delay": 0.3}, {"delay": 0.4}), same + COSTS["MIX"] + COSTS["SEND"])
        self.assertEqual(most("way_none", {}, {}) + COSTS["SEND"] + COSTS["DELAY"], same)


class GoesOn(unittest.TestCase):
    LONG = [hit(0, delay=1, delaytime=0.25, delayfeedback=0.8)]

    def test_after_a_stop_and_a_goodbye(self):
        whole = play("on_whole", self.LONG, 1500)
        for name, line in (("stop", bundle(protocol.release())), ("goodbye", sysex(protocol.goodbye(SESSION)))):
            with self.subTest(name):
                for x, y in zip(play(f"on_{name}", self.LONG, 1500, during=((150, line),)), whole[:2]):
                    self.assertEqual(x[:len(y) - 600], y[:len(y) - 600])

    def test_a_panic_silences_it_without_a_click(self):
        tone = [note(0, 45, 1, 0.5, sound="sine", delay=1, delaytime=0.25, delayfeedback=0.8),
                *(hit(1000, delay=1, delaytime=0.25, delayfeedback=0) for _ in range(4))]   # (the last one is sent after the panic)
        left, right, _ = play("on_panic", tone, 1800, during=((600, "panic"),))
        still = play("on_no_panic", tone[:1], 700)
        for x, y in ((left, still[0]), (right, still[1])):
            self.assertEqual(max(map(abs, at(x, 0.65, 0.3))), 0)
            self.assertLess(largest_step(x[:round(0.9 * RATE)]), 3 * largest_step(y))
        self.assertGreater(sound.rms(at(left, 1.25)), 0.01, "and it works again")
        self.assertLess(max(map(abs, at(left, 1.4, 0.3))), 1e-6, "with nothing of before")

    def test_when_the_second_core_fails_in_it(self):
        song = [hit(120 * k, 0.3, 57 + 7 * k % 12, delay=0.6, delaytime=0.15 + 0.05 * (k % 3), delayfeedback=0.7, fuzz=0.3 * (k % 2)) for k in range(10)]
        whole = play("fail_none", song, 1500, (*OPEN, "stereo 0"))
        for how in ("misread_effects", "fault 1", "fault 3", "fault 6", "fault 9", "fault 13", "fault 17"):
            for order in ((), ("core2 later",)):
                with self.subTest(how, order=order):
                    x = play("fail", song, 1500, (*OPEN, "stereo 0"), during=((700, f"core2 {how}"),), end=("cores_now", "core2_failed"))
                    self.assertIn("cores 1", x[2])
                    for a, b in zip(x[:2], whole[:2]):
                        self.assertLess(max(abs(p - q) for p, q in zip(a, b)), 8 / 8388608)

    def test_it_rests_when_it_is_silent(self):
        _, _, out = play("rests", [hit(0, 0.01, delay=0.01, delaytime=0.05, delayfeedback=0)], 1400, during=((20, "load"), (1350, "load")))
        first, middle, last = loads(out)
        self.assertGreater(middle[0] + middle[1], last[0] + last[1])


class Examples(unittest.TestCase):
    """The records of protocol/examples.json that use the delay, on this test's page."""

    def test_the_notes_play_as_the_same_ones_written_here(self):
        names = [name for name, _, meaning in protocol.examples("to device", "bundle") for r in meaning["records"][:1]
                 if r["record"] == "note" and "delaytime" in r.get("controls", {})]
        self.assertGreaterEqual(len(names), 2)
        for name in names:
            frame, meaning = protocol.example(name)
            n = meaning["records"][0]
            length = 3 + (frame[8] << 7 | frame[9])
            theirs = [*frame[7:11], *protocol.u14(4 * START_MS), *frame[13:7 + length]]
            mine = protocol.note(4 * START_MS, n["pitch"], n["duration"], sound=n["sound"], part=n["part"], **n["controls"])
            with self.subTest(name):
                got = play("example", [(0, theirs)], 900)[:2]
                self.assertEqual(got, play("example_mine", [(0, mine)], 900)[:2])
                late = at(got[0], n["controls"]["delaytime"] + 0.01)
                self.assertGreater(sound.rms(late), 0.001, "it comes back")

    def test_the_settings(self):
        frame, meaning = protocol.example("the delay time without a note, after a change of tempo")
        length = 3 + (frame[8] << 7 | frame[9])
        theirs = [*frame[7:10], *protocol.u14(4 * (START_MS + 100)), *frame[12:7 + length]]
        notes = [hit(300, delay=1, delayfeedback=0.001)]
        left, _, _ = play("example_settings", notes, 900, during=((0, bundle(theirs)),))
        self.assertAlmostEqual(Time().first_repeat(left, 0.3), meaning["records"][0]["controls"]["delaytime"], delta=0.002)


class Budget(unittest.TestCase):
    def test_a_full_song_with_sends_stays_within(self):
        for cores in (1, 2):
            for fuzz in (0, 0.5):
                notes = [note(20 * k, 40 + 5 * k % 30, 0.4, 0.2, part=1 + k % 4, sound="sawtooth", lpf=1500, release=0.3, pan=k % 5 / 4, fuzz=fuzz,
                              delay=0.3 * (k % 3 > 0), delaytime=0.1 + 0.05 * (k % 4)) for k in range(48)]
                with self.subTest(cores=cores, fuzz=fuzz):
                    _, _, out = play(f"budget_{cores}_{fuzz}", notes, 1500, (f"cores {cores}",))
                    self.assertLessEqual(max(loads(out)[-1]), CEILING)
                    self.assertGreater(max(loads(out)[-1]), 0.8 * CEILING)


if __name__ == "__main__":
    unittest.main()
