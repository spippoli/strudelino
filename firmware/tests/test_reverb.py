# SPDX-License-Identifier: GPL-3.0-or-later
"""The Device's one reverb (reverb.c) in the simulator: how long it is, how even and how wide, who sets it, and that it goes on when the
notes, the page or the second core do not."""
import math
import unittest

import protocol
import sound
from test_budget import CEILING, COSTS, loads, note, START_MS
from test_delay import at, bundle, hit, largest_step, OPEN, play, RATE
from test_link import SESSION, sysex


def clap(ms=0, **controls):
    """Four ms of white noise, all of it into the reverb."""
    return note(ms, 69, 0.004, 1, **{"sound": "white", "release": 0.001, "room": 1, **controls})


def band(x, middle):
    """What is in the octave around `middle` Hz: two band-passes, one after the other."""
    turn = 2 * math.pi * middle / RATE
    alpha, cosine = math.sin(turn) / (2 * 1.41), math.cos(turn)
    b, a1, a2 = alpha / (1 + alpha), -2 * cosine / (1 + alpha), (1 - alpha) / (1 + alpha)
    for _ in range(2):
        out, x1, x2, y1, y2 = [], 0.0, 0.0, 0.0, 0.0
        for v in x:
            y = b * (v - x2) - a1 * y1 - a2 * y2
            x1, x2, y1, y2 = v, x1, y, y1
            out.append(y)
        x = out
    return x


def falls(left, right):
    """The seconds in which the sound falls by 60 dB, from where what is left of it is 5 dB down to where it is 35 (Schroeder)."""
    energy, total = [], 0.0
    for a, b in zip(reversed(left), reversed(right)):
        total += a * a + b * b
        energy.append(total)
    energy.reverse()
    points = [(i / RATE, sound.db(energy[i] / total)) for i in range(0, len(energy), 50)]
    line = [(t, d) for t, d in points if -35 <= d <= -5]
    n, mt, md = len(line), sum(t for t, _ in line) / len(line), sum(d for _, d in line) / len(line)
    assert n > 10
    return -60 * sum((t - mt) ** 2 for t, _ in line) / sum((t - mt) * (d - md) for t, d in line)


def energy(x):
    return sum(v * v for v in x)


class Sound(unittest.TestCase):
    def test_it_falls_by_60_db_in_its_size(self):
        for size in (0.2, 0.5, 2, 5, 10):
            left, right, _ = play(f"room_{size}", [clap(roomsize=size)], round(1000 * (0.75 * size + 0.3)))
            skip = round(0.012 * RATE)
            for middle in (500, 1000):
                with self.subTest(size, middle=middle):
                    found = falls(*(band(x[skip:], middle) for x in (left, right)))
                    self.assertAlmostEqual(found / size, 1, delta=0.15)

    def test_the_tail_is_even_and_no_tone_stands_out(self):
        # each line of its spectrum against those around it. For noise the deviation is 1, for the prototype that was chosen by ear 2.2
        n = 32768
        for size, start in ((2, 0.3), (2, 1), (8, 0.3), (8, 4)):
            left, right, _ = play(f"even_{size}", [clap(roomsize=size)], 1800 if size == 2 else 4900)
            for side, power in zip("lr", sound.spectra(*(at(x, start, n / RATE)[:n] for x in (left, right)))):
                lines = power[round(150 * n / RATE):round(4000 * n / RATE)]
                near = [lines[k] / (sum(lines[max(0, k - 100):k + 101]) / len(lines[max(0, k - 100):k + 101])) for k in range(len(lines))]
                mean = sum(near) / len(near)
                with self.subTest(size, start=start, side=side):
                    self.assertLess(math.sqrt(sum((v - mean) ** 2 for v in near) / len(near)), 1.8)
                    self.assertLess(sound.db(max(near)), 14)

    def test_it_is_wide_and_mono_loses_little(self):
        left, right, _ = play("wide", [clap(roomsize=2)], 1500)
        left, right = (x[round(0.03 * RATE):] for x in (left, right))
        self.assertAlmostEqual(sound.db(energy(left) / energy(right)), 0, delta=1.5)
        for middle in (150, 300, 600, 1200, 2400, 4800):
            l, r = band(left, middle), band(right, middle)
            with self.subTest(middle):
                self.assertGreater(sound.db(energy([a + b for a, b in zip(l, r)]) / (energy(l) + energy(r))), -3)
                self.assertLess(abs(sum(a * b for a, b in zip(l, r))) / math.sqrt(energy(l) * energy(r)), 0.4)

    def test_the_send_comes_after_postgain_and_pan_does_not_move_it(self):
        tail = lambda name, **c: [at(x, 0.06, 0.4) for x in play(name, [hit(0, **c)], 500)[:2]]
        plain = tail("room_send", room=0.8)
        for name, factor, c in (("postgain", 0.5, {"room": 0.8, "postgain": 0.5}), ("less", 0.5, {"room": 0.4}), ("left", 1, {"room": 0.8, "pan": 0}),
                                ("right", 1, {"room": 0.8, "pan": 1})):
            for x, y in zip(tail(f"room_{name}", **c), plain):
                with self.subTest(name):
                    self.assertAlmostEqual(sound.rms(x) / sound.rms(y), factor, delta=0.01)

    def test_it_does_not_get_the_delays_repeats(self):
        c = {"delaytime": 0.1, "delayfeedback": 0.5}
        both, delay, room, dry = (play(f"apart_{k}", [hit(0, 0.3, **c, delay=d, room=r)], 600)[:2]
                                  for k, (d, r) in enumerate(((0.5, 0.5), (0.5, 0), (0, 0.5), (0, 0))))
        for side in (0, 1):
            left = max(abs(b - d - r + p) for b, d, r, p in zip(both[side], delay[side], room[side], dry[side]))
            self.assertLess(left, 1e-6)

    def test_its_16_bits_add_no_noise_above_the_limit(self):
        for gain in (1, 0.03):
            with self.subTest(gain):
                left, right, _ = play(f"room_noise_{gain}", [note(0, 69, 2.5, gain, sound="sine", room=1, roomsize=0.5)], 2450)
                x, y = (at(x, 1.6, 0.76)[:32768] for x in (left, right))
                noise = sound.off_harmonics(x, y, RATE, 440)
                self.assertLess(noise[0] if isinstance(noise, tuple) else noise, -90)

    def test_without_a_send_nothing_changes(self):
        song = lambda **c: [note(100 * k, 45 + 5 * k, 0.2, 0.4, sound="supersaw", lpf=1500, pan=k / 6, fuzz=0.4 if k > 3 else 0, **c) for k in range(7)]
        self.assertEqual(play("room_none", song(), 900)[:2], play("room_zero", song(room=0, roomsize=5), 900)[:2])


class Size(unittest.TestCase):
    def tail(self, name, notes, start, **more):
        """How many dB it falls by in the 200 ms from `start` s on."""
        left, _, _ = play(name, notes, round(1000 * start) + 300, **more)
        x = band(left, 700)
        return sound.db(energy(at(x, start, 0.1)) / energy(at(x, start + 0.2, 0.1)))

    def test_it_is_2_seconds_without_one(self):
        x, y = (play(f"size_{k}", [clap(**c)], 600)[:2] for k, c in enumerate(({}, {"roomsize": 2})))
        for a, b in zip(x, y):               # (2 seconds of the protocol are 2.0004)
            self.assertLess(max(abs(p - q) for p, q in zip(a, b)), 1e-4)

    def test_the_latest_note_that_uses_it_decides_also_for_what_already_sounds(self):
        quiet = {"room": 0.0001, "sound": "sine"}
        self.assertLess(self.tail("size_long", [clap(roomsize=4), hit(200, 0.001, roomsize=0.3)], 0.3), 6)   # (it sends nothing)
        self.assertGreater(self.tail("size_short", [clap(roomsize=4), hit(200, 0.001, **quiet, roomsize=0.3)], 0.3), 30)

    def test_a_settings_record_changes_it(self):
        one = bundle(protocol.settings(4 * (START_MS + 250), roomsize=0.3))
        self.assertGreater(self.tail("size_settings", [clap(roomsize=4)], 0.3, during=((50, one),)), 30)

    def test_no_click_also_when_it_changes_at_every_note(self):
        held = note(0, 45, 1.4, 0.5, sound="sine", room=1, roomsize=2)
        turns = [note(200 + 100 * k, 45, 0.02, 0.0005, sound="sine", room=0.001, roomsize=size) for k, size in enumerate((0.1, 20, 0.2, 5, 0.1, 10, 0.5, 20))]
        still, moving = play("size_still", [held], 1300), play("size_moves", [held, *turns], 1300)
        for x, y in zip(moving[:2], still[:2]):
            self.assertLess(largest_step(x), 1.5 * largest_step(y))


class Parts(unittest.TestCase):
    def test_with_a_fuzz_the_send_is_the_parts(self):
        left, _, _ = play("room_fuzz", [note(0, 57, 0.1, 0.5, fuzz=0.5, sound="sawtooth"), note(0, 64, 0.1, 0.5, fuzz=0.5, sound="sawtooth", room=0.5)], 400)
        apart, _, _ = play("room_fuzz_not", [note(0, 57, 0.1, 0.5, fuzz=0.5, sound="sawtooth", room=0.5), note(0, 64, 0.1, 0.5, fuzz=0.5, sound="sawtooth")], 400)
        self.assertGreater(sound.rms(at(left, 0.2, 0.15)), 0.002)
        self.assertLess(sound.rms(at(apart, 0.2, 0.15)), 1e-4)

    def test_it_costs_what_the_table_says(self):
        most = lambda name, **c: loads(play(name, [note(0, 57, 0.2, **c)], 300, (*OPEN, "cores 1"))[2])[-1][0]
        bare = most("room_cost_none")
        self.assertEqual(most("room_cost", room=0.3), bare + COSTS["SEND"] + COSTS["REVERB"])
        self.assertEqual(most("room_cost_both", room=0.3, delay=0.3), bare + 2 * COSTS["SEND"] + COSTS["REVERB"] + COSTS["DELAY"])


class GoesOn(unittest.TestCase):
    def test_after_a_stop_and_a_goodbye(self):
        whole = play("room_whole", [clap()], 1200)
        for name, line in (("stop", bundle(protocol.release())), ("goodbye", sysex(protocol.goodbye(SESSION)))):
            with self.subTest(name):
                for x, y in zip(play(f"room_{name}", [clap()], 1200, during=((150, line),)), whole[:2]):
                    self.assertEqual(x[:len(y) - 600], y[:len(y) - 600])

    def test_a_panic_silences_it_without_a_click(self):
        tone = [note(0, 45, 1, 0.5, sound="sine", room=1), *(clap(1000) for _ in range(4))]   # (the last one is sent after the panic)
        panic, still = play("room_panic", tone, 1500, during=((600, "panic"),)), play("room_no_panic", tone[:1], 700)
        for x, y in zip(panic[:2], still[:2]):
            self.assertEqual(max(map(abs, at(x, 0.65, 0.3))), 0)
            self.assertLess(largest_step(x[:round(0.9 * RATE)]), 3 * largest_step(y))
            self.assertGreater(sound.rms(at(x, 1.1)), 0.003, "and it works again")

    def test_when_the_second_core_fails_in_it(self):
        # with the delay on the first core, and alone
        for name, sends in (("alone", {}), ("both", {"delay": 0.4, "delaytime": 0.2})):
            song = [hit(120 * k, 0.3, 57 + 7 * k % 12, room=0.6, roomsize=1 + k % 3, fuzz=0.3 * (k % 2), **sends) for k in range(8)]
            whole = play(f"room_fail_none_{name}", song, 1200, (*OPEN, "stereo 0"))
            for how in ("misread_effects", "fault 1", "fault 3", "fault 6", "fault 9", "fault 13", "fault 17"):
                for order in ((), ("core2 later",)):
                    with self.subTest(name, how=how, order=order):
                        x = play("room_fail", song, 1200, (*OPEN, "stereo 0", *order), during=((600, f"core2 {how}"),), end=("cores_now", "core2_failed"))
                        self.assertIn("cores 1", x[2])
                        for a, b in zip(x[:2], whole[:2]):
                            self.assertLess(max(abs(p - q) for p, q in zip(a, b)), 8 / 8388608)

    def test_it_rests_when_it_is_silent(self):
        _, _, out = play("room_rests", [hit(0, 0.01, room=0.01, roomsize=0.1)], 700, during=((60, "load"), (600, "load")))
        first, middle, last = loads(out)
        self.assertGreater(middle[0] + middle[1], last[0] + last[1])


class Examples(unittest.TestCase):
    def test_the_note_of_the_shared_examples_plays_as_the_same_one_written_here(self):
        names = [name for name, _, meaning in protocol.examples("to device", "bundle") for r in meaning["records"][:1]
                 if r["record"] == "note" and "roomsize" in r.get("controls", {})]
        self.assertTrue(names)
        for name in names:
            frame, meaning = protocol.example(name)
            n = meaning["records"][0]
            length = 3 + (frame[8] << 7 | frame[9])
            theirs = [*frame[7:11], *protocol.u14(4 * START_MS), *frame[13:7 + length]]
            mine = protocol.note(4 * START_MS, n["pitch"], n["duration"], sound=n["sound"], part=n["part"], **n["controls"])
            with self.subTest(name):
                got = play("room_example", [(0, theirs)], 500)[:2]
                self.assertEqual(got, play("room_example_mine", [(0, mine)], 500)[:2])
                self.assertGreater(sound.rms(at(got[0], 0.3)), 0.001)


class Budget(unittest.TestCase):
    def test_a_full_song_with_both_effects_stays_within(self):
        for cores in (1, 2):
            for fuzz in (0, 0.5):
                notes = [note(20 * k, 40 + 5 * k % 30, 0.4, 0.2, part=1 + k % 4, sound="sawtooth", lpf=1500, release=0.3, pan=k % 5 / 4, fuzz=fuzz,
                              delay=0.3 * (k % 3 > 0), delaytime=0.1 + 0.05 * (k % 4), room=0.3 * (k % 2)) for k in range(48)]
                with self.subTest(cores=cores, fuzz=fuzz):
                    _, _, out = play(f"room_budget_{cores}_{fuzz}", notes, 1300, (f"cores {cores}",))
                    self.assertLessEqual(max(loads(out)[-1]), CEILING)
                    self.assertGreater(max(loads(out)[-1]), 0.75 * CEILING)


if __name__ == "__main__":
    unittest.main()
