# SPDX-License-Identifier: GPL-3.0-or-later
"""The FM Engine (oscillators.c) in the simulator: its partials against the Bessel functions, and its envelope and slides against Strudel's
rules, written here again."""
import math
import unittest

import protocol
import sound
from test_budget import COSTS, loads, note, START_MS
from test_delay import OPEN, play

RATE = 44100                                       # what the firmware counts with, and the recordings say

HELD = {"sound": "fm", "attack": 0.001, "decay": 0.001, "sustain": 1, "release": 0.01}
LEVEL = 0.25 * 1.18                                # a sine at gain 1


def at(x, seconds, long=0.05):
    first = round(seconds * RATE)
    return x[first:first + round(long * RATE)]


def bessel(k, x):
    """J_k(x), for any whole k."""
    n = 2000
    return sum(math.cos(k * t - x * math.sin(t)) for t in (math.pi * (i + 0.5) / n for i in range(n))) / n


def partials(index, ratio):
    """{frequency, as a part of the note's: amplitude}: those below 0 fold back, upside down."""
    found = {}
    for k in range(-40, 41):
        f, a = 1 + k * ratio, bessel(k, index)
        found[round(abs(f), 6)] = found.get(round(abs(f), 6), 0) + (a if f > 0 else -a)
    return found


def envelope(t, hold, attack=None, decay=None, sustain=None, linear=False):
    """getParamADSR of superdough's helpers.mjs, with the values that getADSRValues completes."""
    if attack is decay is sustain is None:
        return 1
    held = sustain if sustain is not None else 1 if decay is None else 0.001
    attack, decay, least, release = max(attack or 0, 0.001), max(decay or 0, 0.001), 0 if linear else 0.001, 0.01
    level = least + held * (1 - least)
    straight = lambda x: least + (1 - least) * x / attack if x < attack else 1 + (level - 1) * (x - attack) / decay
    points = [(0, least)]
    if attack > hold:
        points.append((hold, straight(hold)))
    elif attack + decay > hold:
        points += [(attack, 1), (hold, straight(hold))]
    else:
        points += [(attack, 1), (attack + decay, level), (hold, level)]
    points.append((hold + release, least))
    for (t0, a), (t1, b) in zip(points, points[1:]):
        if t < t1:
            way = (t - t0) / (t1 - t0)
            return a + (b - a) * way if linear else a * (b / a) ** way
    return least


def complete(attack=None, decay=None, sustain=None, linear=False):
    """The controls that the Library sends for these."""
    if attack is decay is sustain is None:
        return {}
    held = sustain if sustain is not None else 1 if decay is None else 0.001
    return {"fmattack": max(attack or 0, 0.001), "fmdecay": max(decay or 0, 0.001), "fmsustain": held, "fmenv": int(linear)}


class Partials(unittest.TestCase):
    def test_they_are_within_1_db_of_the_calculated_ones(self):
        for index, ratio, pitch, drift in ((0.5, 1, 57, 0), (2, 1, 57, 0), (4, 2, 57, 0), (1.5, 3.5, 57, 0), (2.2, 0.5, 69, 0), (8, 1, 45, 0), (2, 1, 57, 5)):
            left, _, _ = play(f"fm_{index}_{ratio}_{drift}", [note(0, pitch, 0.9, 1, **{**HELD, "drift": drift}, fm=index, fmh=ratio)], 900)
            x, base = at(left, 0.2, 0.5), sound.frequency(pitch)
            wanted = partials(index, ratio)
            loudest = max(map(abs, wanted.values()))
            for f, a in wanted.items():
                if not f or abs(a) < 0.02 * loudest or f * base > 15000:
                    continue
                with self.subTest(index=index, ratio=ratio, drift=drift, partial=f):
                    found = abs(sound.tone(x, RATE, f * base)) / LEVEL
                    self.assertAlmostEqual(20 * math.log10(found / abs(a)), 0, delta=1)

    def test_nothing_is_at_0_hz(self):
        left, _, _ = play("fm_dc", [note(0, 57, 0.9, 1, **HELD, fm=3, fmh=1)], 900)
        x = left[round(0.2 * RATE):][:round(100 * RATE / 220)]
        self.assertLess(abs(sum(x) / len(x)), 1e-4)

    def test_without_fm_it_is_a_sine(self):
        left, _, _ = play("fm_none", [note(0, 57, 0.4, 1, **HELD, fm=0)], 400)
        sine, _, _ = play("fm_sine", [note(0, 57, 0.4, 1, **{**HELD, "sound": "sine"})], 400)
        self.assertLess(max(abs(a - b) for a, b in zip(left, sine)), 1e-5)


class Shape(unittest.TestCase):
    """The whole sound against Strudel's rules, sample by sample."""

    @classmethod
    def setUpClass(cls):
        # the recording's first sample is a little after the note's
        left, _, _ = play("fm_first", [note(0, 57, 0.3, 1, **{**HELD, "sound": "sine"})], 100)
        off = lambda k: sum((left[i] / LEVEL - math.sin(2 * math.pi * 220 * (i + k) / RATE)) ** 2 for i in range(100, 600))
        cls.early = min(range(100), key=off)

    def model(self, index, ratio, hold, linear=False, semitones=None, **shape):
        """What the Device should play of note 57, up to the end of the note."""
        out, turn = [], 0.0
        for i in range(round(hold * RATE)):
            t = i / RATE
            bent = 2 ** (semitones(t) / 12) if semitones else 1
            amount = index * bent * envelope(t, hold, linear=linear, **shape)
            out.append(math.sin(2 * math.pi * turn + amount * math.sin(2 * math.pi * 220 * ratio * t)))
            turn += 220 * bent / RATE
        return out

    def check(self, name, index, ratio, hold, bends={}, delta=0.02, **more):
        shape = {k: v for k, v in more.items() if k in ("attack", "decay", "sustain", "linear")}
        left, _, _ = play(name, [note(0, 57, hold, 1, **HELD, fm=index, fmh=ratio, **complete(**shape), **bends)], round(1000 * hold) + 50)
        want = self.model(index, ratio, hold, **more)
        off = [a / LEVEL - b for a, b in zip(left, want[self.early:])]
        self.assertLess(sound.rms(off), delta)

    def test_the_envelope_is_strudels(self):
        for k, shape in enumerate(({}, {"decay": 0.1}, {"decay": 0.1, "sustain": 0.3}, {"attack": 0.05}, {"attack": 0.03, "decay": 0.1, "sustain": 0.5},
                                   {"sustain": 0.4}, {"attack": 0.5}, {"attack": 0.1, "decay": 0.5, "sustain": 0.2}, {"attack": 0, "decay": 0, "sustain": 0})):
            for linear in (False, True):
                with self.subTest(shape, linear=linear):
                    self.check(f"fm_shape_{k}_{int(linear)}", 3, 1.5, 0.3, linear=linear, **shape)

    def test_a_slide_moves_the_note_and_the_index_and_not_the_other_sine(self):
        bend = lambda t: 7 * t / 0.1 - 7 if t < 0.1 else 0
        self.check("fm_slide", 2, 1, 0.3, {"penv": 7, "pattack": 0.1, "pdecay": 0}, semitones=bend, delta=0.05)

    def test_the_release_ends_it_and_a_stop_too(self):
        from test_delay import bundle
        for name, hold, during in (("end", 0.2, ()), ("stop", 1, ((200, bundle(protocol.release())),))):
            left, _, _ = play(f"fm_{name}", [note(0, 57, hold, 1, **{**HELD, "release": 0.3}, fm=4, fmh=1, **complete(decay=5, sustain=0.9))], 600, during=during)
            x = at(left, 0.3, 0.1)                 # only the sine is left
            with self.subTest(name):
                self.assertLess(abs(sound.tone(x, RATE, 440)) / abs(sound.tone(x, RATE, 220)), 0.003)   # (Strudel's envelope ends at 0.001)
                self.assertGreater(abs(sound.tone(x, RATE, 220)), 0.05)


class Notes(unittest.TestCase):
    def test_every_note_has_the_same_sound_with_drift_too(self):
        # each starts at another place of its cycle, both sines by as much. (With a ratio of 1 the partials below 0 fold on the others)
        notes = [note(300 * k, 57, 0.25, 1, **{**HELD, "drift": 5}, fm=2, fmh=1) for k in range(6)]
        left, _, _ = play("fm_same", notes, 1800)
        for n in (1, 2, 3, 4):
            sizes = [abs(sound.tone(at(left, 0.3 * k + 0.02), RATE, 220 * n)) for k in range(6)]
            self.assertLess(20 * math.log10(max(sizes) / min(sizes)), 0.6)

    def test_the_synths_controls_work_on_it_and_a_supersaws_are_ignored(self):
        base = play("fm_base", [note(0, 57, 0.3, 0.5, **HELD, fm=3)], 400)[:2]
        for c in ({"lpf": 600, "lpenv": 1, "lpattack": 0.01, "lpdecay": 0.1, "lpsustain": 0, "lprelease": 0.1}, {"hpf": 900}, {"bpf": 900}, {"distort": 2},
                  {"shape": 0.5}, {"fuzz": 0.5}, {"pan": 0.2}, {"vib": 5, "vibmod": 1}, {"penv": 5, "pattack": 0.1, "pdecay": 0.1}, {"attack": 0.1},
                  {"postgain": 0.4}, {"delay": 0.5, "delaytime": 0.1}, {"room": 0.5}, {"fmh": 2}, {"lpf": 600, "ftype": 1}):
            with self.subTest(c):
                x = play("fm_with", [note(0, 57, 0.3, 0.5, **{**HELD, "fm": 3, **c})], 400)[:2]
                self.assertGreater(max(sound.rms([a - b for a, b in zip(p, q)]) for p, q in zip(x, base)), 0.005)
        x = play("fm_without", [note(0, 57, 0.3, 0.5, **HELD, fm=3, unison=2, detune=3, spread=1, pw=0.9)], 400)[:2]
        self.assertEqual(x, base)

    def test_a_modulator_above_what_the_device_can_play_moves_nothing(self):
        left, _, _ = play("fm_high", [note(0, 100, 0.3, 1, **HELD, fm=5, fmh=20)], 300)
        f = sound.frequency(100)
        self.assertAlmostEqual(abs(sound.tone(at(left, 0.05, 0.2), RATE, f)) / LEVEL, 1, delta=0.01)

    def test_it_costs_what_the_table_says(self):
        most = lambda name, **c: loads(play(name, [note(0, 57, 0.2, **c)], 300, (*OPEN, "cores 1"))[2])[-1][0]
        self.assertEqual(most("fm_cost", sound="fm", fm=2), most("fm_cost_sine", sound="sine") + COSTS["FM"] - COSTS["SINE"])


class Examples(unittest.TestCase):
    def test_the_notes_of_the_shared_examples_play_as_the_same_ones_written_here(self):
        names = [name for name, _, meaning in protocol.examples("to device", "bundle") for r in meaning["records"][:1]
                 if r["record"] == "note" and r["sound"] == "fm"]
        self.assertTrue(names)
        for name in names:
            frame, meaning = protocol.example(name)
            n = meaning["records"][0]
            length = 3 + (frame[8] << 7 | frame[9])
            theirs = [*frame[7:11], *protocol.u14(4 * START_MS), *frame[13:7 + length]]
            mine = protocol.note(4 * START_MS, n["pitch"], n["duration"], sound="fm", part=n["part"], **n["controls"])
            with self.subTest(name):
                got = play("fm_example", [(0, theirs)], 500)[:2]
                self.assertEqual(got, play("fm_example_mine", [(0, mine)], 500)[:2])
                self.assertGreater(sound.rms(at(got[0], 0.05)), 0.01)


if __name__ == "__main__":
    unittest.main()
