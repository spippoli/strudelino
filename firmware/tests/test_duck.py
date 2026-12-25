# SPDX-License-Identifier: GPL-3.0-or-later
"""Ducking (duck.c) in the simulator: its shape, which notes go down, that nothing clicks, and that a stop ends it. Each test plays the
same notes with the duck records and without: one recording over the other is how far down they were."""
import math
import unittest

import protocol
import sound
from test_budget import CEILING, START_MS, loads, note, record, taken_in
from test_delay import OPEN, RATE, at, bundle, play
from test_drums import hit

LOWEST = 0.01                                      # Strudel's: the level at depth 1
ORBIT = {"orbit": 2}
EARLY = 1.24                                       # ms: all that is timed is in these recordings by so much before its time, notes too


def duck(ms, orbit=2, attack=0.1, depth=1):
    return ms, protocol.duck(round(4 * (START_MS + ms)), orbit, attack, depth)


def held(ms=0, long=0.8, gain=0.5, pitch=69, **controls):
    return note(ms, pitch, long, gain, **{"sound": "square", **ORBIT, **controls})


def levels(down, plain):
    """How far down each sample is, by its time in ms. Those near 0 do not tell."""
    return [(1000 * i / RATE, a / b) for i, (a, b) in enumerate(zip(down, plain)) if abs(b) > 0.02]


def level(curve, ms):
    return min(curve, key=lambda e: abs(e[0] - ms))[1]


def ducked(name, notes, ducks, ms=900, side=0, **more):
    return levels(play(f"duck_{name}", notes + ducks, ms, **more)[side], play(f"duck_{name}_plain", notes, ms, **more)[side])


def steepest(curve):
    """The most that the level moves in 0.1 ms, in dB, where the samples are close enough to tell."""
    dbs = [(t, 20 * math.log10(max(v, 1e-4))) for t, v in curve]
    return max(abs(b - a) / max(t - s, 0.1) * 0.1 for (s, a), (t, b) in zip(dbs, dbs[4:]) if t - s < 0.3)


class Shape(unittest.TestCase):
    def assert_levels(self, curve, wanted):
        for ms, want in wanted:
            self.assertAlmostEqual(20 * math.log10(level(curve, ms - EARLY)), 20 * math.log10(want), delta=0.6, msg=f"at {ms} ms")

    def test_down_in_the_10_ms_before_and_back_over_the_attack_in_lines_of_db(self):
        curve = ducked("shape", [held()], [duck(300, attack=0.2)])
        self.assert_levels(curve, ((100, 1), (287, 1), (295, 0.1), (300, LOWEST), (350, 10 ** -1.5), (400, 0.1), (450, 10 ** -0.5), (501, 1), (700, 1)))
        self.assertLess(steepest(curve), 0.5)

    def test_the_depth_is_strudels(self):
        for depth in (0.25, 0.5, 0.9):
            with self.subTest(depth):
                low = 1 - math.sqrt(depth)
                self.assert_levels(ducked(f"depth_{depth}", [held()], [duck(300, depth=depth)]), ((287, 1), (300, low), (350, math.sqrt(low)), (401, 1)))
        plain = play("duck_depth_plain", [held()], 900)[:2]
        got = play("duck_depth_0", [held(), duck(300, depth=0)], 900)[:2]
        self.assertLess(max(abs(a - b) for a, b in zip(plain[0], got[0])), 1e-6)

    def test_one_that_comes_during_another_starts_from_the_level_it_finds(self):
        curve = ducked("again", [held()], [duck(300, attack=0.4), duck(500, attack=0.1, depth=1)])
        self.assert_levels(curve, ((300, LOWEST), (489, 10 ** (-2 + 189 / 200)), (500, LOWEST), (550, 0.1), (601, 1)))
        self.assertLess(steepest(curve), 0.5)
        curve = ducked("lower", [held()], [duck(300, attack=0.4), duck(350, attack=0.1, depth=0.25)])   # (it never goes up to its own)
        self.assert_levels(curve, ((340, 10 ** -1.8), (350, 10 ** -1.8), (400, 10 ** -0.9), (451, 1)))

    def test_two_at_once_are_the_deeper_one(self):
        for name, first, second in (("deep_first", 1, 0.25), ("deep_last", 0.25, 1)):
            with self.subTest(name):
                curve = ducked(name, [held()], [duck(300, depth=first), duck(300, depth=second)])
                self.assert_levels(curve, ((287, 1), (300, LOWEST), (350, 0.1), (401, 1)))

    def test_many_close_together_never_click(self):
        curve = ducked("close", [held()], [duck(200 + 7 * k, attack=(0, 0.02, 0.1)[k % 3], depth=(1, 0.3)[k % 2]) for k in range(40)])
        self.assertLess(steepest(curve), 40 / 3 * 0.1 * 1.6)   # (40 dB in 3 ms is the fastest way down, and in 2 ms the shortest attack)
        self.assert_levels(curve, ((187, 1), (700, 1)))

    def test_a_record_that_comes_late_turns_it_down_in_3_ms_from_then(self):
        late = bundle(protocol.duck(4 * (START_MS + 280), 2, 0.2))
        down = play("duck_late", [held()], 900, during=((300, late),))[0]
        curve = levels(down, play("duck_late_plain", [held()], 900)[0])
        first = next(t for t, v in curve if v < 0.9)
        self.assertLess(first, 320)
        self.assertLess(level(curve, first + 3.2), 0.012)
        self.assertLess(steepest(curve), 40 / 2.9 * 0.1 * 1.1)


class Notes(unittest.TestCase):
    def test_only_those_of_its_orbit_on_any_part(self):
        lines = [held(part=p, orbit=o, pan=pan, pitch=60 + 5 * p) for p, o, pan in ((1, 2, 0), (2, 3, 1))]
        both = play("duck_orbits_plain", lines, 700)[:2]
        got = play("duck_orbits", lines + [duck(300)], 700)[:2]
        half = round(RATE / 2)                     # (what is panned to the other side is still there, at 1 / 10^7)
        self.assertLess(max(abs(a - b) for a, b in zip(got[1][:half], both[1][:half])), 1e-5, "orbit 3 stays")
        self.assertLess(level(levels(got[0], both[0]), 300), 0.012)

    def test_without_an_orbit_a_note_is_of_orbit_1(self):
        plain = [note(0, 69, 0.6, 0.5, sound="square")]
        self.assertLess(level(ducked("orbit_1", plain, [duck(300, orbit=1)]), 300), 0.012)
        self.assertEqual(play("duck_orbit_2", plain + [duck(300)], 700)[:2], play("duck_orbit_none", plain, 700)[:2])

    def test_two_notes_of_a_part_with_other_orbits(self):
        notes = [held(orbit=2, pitch=57, sound="sine"), held(orbit=3, pitch=81, sound="sine")]
        x = play("duck_two_notes", notes + [duck(300, attack=4)], 700)[0]
        tones = [abs(sound.tone(at(x, s), RATE, f)) for s in (0.2, 0.31) for f in (220, 880)]
        self.assertLess(tones[2], 0.03 * tones[0])
        self.assertAlmostEqual(tones[3] / tones[1], 1, delta=0.01)

    def test_a_note_that_begins_while_it_is_down_is_down_too(self):
        curve = ducked("begins", [held(300, long=0.4)], [duck(300, attack=0.2)])
        self.assertAlmostEqual(20 * math.log10(level(curve, 400)), -20, delta=0.6)

    def test_a_supersaw_in_stereo_and_on_its_way_to_a_fuzz(self):
        notes = [held(sound="supersaw", spread=1), held(300, long=0.1, pitch=57, fuzz=0.3)]
        curves = [ducked("stereo", notes[:1], [duck(300, attack=0.2)], side=side) for side in (0, 1)]
        for curve in curves:
            self.assertAlmostEqual(20 * math.log10(level(curve, 400)), -20, delta=0.6)
        curve = ducked("to_fuzz", notes, [duck(290, attack=1)])
        for ms in (292, 296, 300, 303, 306, 310, 320):
            self.assertLess(level(curve, ms), 0.03, ms)

    def test_drums_go_down_too(self):
        for name, orbit, want in (("named", {"orbit": 2}, 0.1), ("not", {}, 1)):
            curve = ducked(f"drums_{name}", [hit(200, "bd", 0.3, **orbit)], [duck(200, attack=0.2)])
            self.assertAlmostEqual(20 * math.log10(level(curve, 300)), 20 * math.log10(want), delta=1)

    def test_eight_orbits_at_once(self):
        notes = [held(part=1 + k % 4, orbit=k, pitch=50 + 3 * k, gain=0.1) for k in range(8)]
        x = play("duck_eight", notes + [duck(300, orbit=k, attack=2) for k in range(8)], 600)[0]
        self.assertLess(sound.rms(at(x, 0.301, 0.01)), 0.02 * sound.rms(at(x, 0.2, 0.05)))


class Effects(unittest.TestCase):
    def test_what_they_send_goes_down_and_what_sounds_there_does_not(self):
        early = note(0, 69, 0.05, 0.5, sound="square", delay=1, delaytime=0.3, delayfeedback=0.5, **ORBIT)
        plain = play("duck_tail_plain", [early], 900)[:2]
        self.assertGreater(sound.rms(at(plain[0], 0.3)), 0.05)
        self.assertEqual(play("duck_tail", [early, duck(300, attack=0.5)], 900)[:2], plain)
        during = note(300, 69, 0.05, 0.5, sound="square", delay=1, delaytime=0.3, delayfeedback=0, **ORBIT)
        curve = ducked("sent", [during], [duck(300, attack=0.2)])
        self.assertAlmostEqual(20 * math.log10(level(curve, 320)), 20 * math.log10(level(curve, 620)), delta=1)
        self.assertLess(level(curve, 620), 0.05)

    def test_the_reverb_too(self):
        clap = [note(300, 69, 0.05, 0.5, sound="white", room=1, **ORBIT)]
        tail = lambda name, more: sound.rms(at(play(f"duck_room_{name}", clap + more, 900)[0], 0.4, 0.2))
        self.assertLess(tail("down", [duck(300, attack=0.4)]), 0.05 * tail("plain", []))
        self.assertAlmostEqual(tail("after", [duck(400, attack=0.4)]) / tail("plain", []), 1, delta=1e-6)


class Fuzz(unittest.TestCase):
    def test_a_part_goes_down_by_the_orbit_of_its_latest_note(self):
        first, second = held(fuzz=0.5, pitch=45, orbit=3), held(100, long=0.7, fuzz=0.5, pitch=52)
        curve = ducked("fuzz", [first, second], [duck(300, attack=0.2)])
        self.assertAlmostEqual(20 * math.log10(level(curve, 400)), -20, delta=0.6)
        self.assertEqual(play("duck_fuzz_3", [first, second, duck(300, orbit=3)], 900)[:2], play("duck_fuzz_plain", [first, second], 900)[:2])

    def test_a_new_orbit_while_the_old_one_is_down_makes_no_click(self):
        notes = [held(fuzz=0.5, pitch=45), held(320, long=0.4, fuzz=0.5, pitch=45, orbit=3)]
        curve = ducked("fuzz_moves", notes, [duck(300, attack=2)])
        self.assertLess(level(curve, 316), 0.02)
        self.assertAlmostEqual(level(curve, 330), 1, delta=0.01)
        rises = [v for t, v in curve if 316 < t < 330]
        self.assertLess(max(abs(a - b) for a, b in zip(rises, rises[1:])), 0.05)

    def test_what_it_sends_goes_down_too(self):
        notes = [held(300, long=0.05, fuzz=0.5, pitch=57, delay=1, delaytime=0.3, delayfeedback=0)]
        curve = ducked("fuzz_sends", notes, [duck(300, attack=0.3)])
        self.assertLess(level(curve, 620), 0.05)


class Stop(unittest.TestCase):
    def test_a_stop_forgets_those_that_wait(self):
        stop = ((150, bundle(protocol.release())),)
        new = [(ms, r) for ms, r in (held(400, long=0.4),)]
        after = ((200, bundle(new[0][1])),)
        waits = bundle(protocol.duck(4 * (START_MS + 500), 2, 0.3))
        got = play("duck_stop_waits", [], 900, during=((100, waits), *stop, *after))[:2]
        self.assertEqual(got, play("duck_stop_plain", [], 900, during=(*stop, *after))[:2])

    def test_and_brings_the_level_back(self):
        stop, after = (210, bundle(protocol.release())), (220, bundle(held(270, long=0.4)[1]))
        down = (100, bundle(protocol.duck(4 * (START_MS + 200), 2, 5)))
        got = play("duck_back", [], 900, during=(down, stop, after))[0]
        self.assertAlmostEqual(level(levels(got, play("duck_back_plain", [], 900, during=(stop, after))[0]), 280), 1, delta=0.001)

    def test_no_click_when_a_long_release_goes_on(self):
        notes, stop = [held(release=1)], (310, bundle(protocol.release()))
        curve = ducked("back_release", notes, [duck(300, attack=5)], during=(stop,))
        self.assertAlmostEqual(level(curve, 375), 1, delta=0.01)
        self.assertLess(steepest(curve), 0.5)


class Budget(unittest.TestCase):
    def song(self, fuzz=0, wide="supersaw"):
        notes = [note(20 * k, 40 + 5 * k % 30, 0.4, 0.2, part=1 + k % 4, sound=wide if k % 5 == 0 else "sawtooth", lpf=1500, release=0.3,
                      orbit=1 + k % 4, pan=k % 5 / 4, fuzz=fuzz * (k % 4 > 1), delay=0.3 * (k % 3 > 0), room=0.2 * (k % 2)) for k in range(48)]
        return sorted(notes + [duck(100 * k, orbit=1 + j, attack=0.15) for k in range(1, 10) for j in range(4)], key=lambda e: e[0])

    def test_a_full_song_stays_within(self):
        for cores in (1, 2):
            for fuzz in (0, 0.5):
                with self.subTest(cores=cores, fuzz=fuzz):
                    _, out = record(f"duck_budget_{cores}_{fuzz}", self.song(fuzz), 1500, (*OPEN, f"cores {cores}"))
                    self.assertLessEqual(max(loads(out)[-1]), CEILING)
                    self.assertGreater(max(loads(out)[-1]), 0.8 * CEILING)
                    self.assertTrue(taken_in(out))

    def test_two_cores_play_what_one_plays(self):
        notes = [e for e in self.song(0.5, "sawtooth") if e[0] < 300]
        one, two = (record(f"duck_cores_{n}", notes, 700, (*OPEN, f"cores {n}", "ceiling 100000", "guard 0"))[0] for n in (1, 2))
        self.assertGreater(sound.peak(one[0]), 0.05)
        for a, b in zip(one, two):
            self.assertLess(max(abs(x - y) for x, y in zip(a, b)), 1e-5)


class Shared(unittest.TestCase):
    def test_a_kick_ducks_orbits_2_and_3(self):
        frame, meaning = protocol.example("a kick ducks orbits 2 and 3")
        records, i, body = [], 7, frame[:-2]
        while i < len(body):
            size = 3 + (body[i + 1] << 7 | body[i + 2])
            records.append(list(body[i:i + size]))
            i += size
        time = protocol.u14(4 * (START_MS + 300))
        for r in records:                          # (at our own time: a duck's comes first, a note's after its Part)
            r[slice(3, 5) if r[0] == 2 else slice(4, 6)] = time
        for said, r in zip(meaning["records"][1:], records[1:]):
            with self.subTest(said["orbit"]):
                line = [held(orbit=said["orbit"])]
                got = play(f"duck_example_{said['orbit']}", line, 900, during=((0, bundle(r)),))[0]
                curve = levels(got, play("duck_example_plain", line, 900)[0])
                low = max(LOWEST, 1 - math.sqrt(said["depth"]))
                self.assertAlmostEqual(level(curve, 300), low, delta=0.05 * low)
                self.assertAlmostEqual(level(curve, 300 + 500 * said["attack"]), math.sqrt(low), delta=0.05)
        kick = play("duck_example_kick", [], 900, during=((0, bundle(*records)),))[:2]
        self.assertGreater(sound.peak(kick[0]), 0.05)

    def test_the_orbit_of_a_note(self):
        frame, meaning = protocol.example("a whole amplitude envelope, level, pan, orbit and sends")
        theirs = [*frame[7:11], *protocol.u14(4 * START_MS), *frame[13:-2]]
        orbit = meaning["records"][0]["controls"]["orbit"]
        plain = play("duck_example_orbit_plain", [], 500, during=((-100, bundle(theirs)),))[0]
        got = play("duck_example_orbit", [duck(200, orbit=orbit, attack=5)], 500, during=((-100, bundle(theirs)),))[0]
        self.assertLess(sound.rms(at(got, 0.201)), 0.5 * sound.rms(at(plain, 0.201)))   # (its reverb goes on)


if __name__ == "__main__":
    unittest.main()
