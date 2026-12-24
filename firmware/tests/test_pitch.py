# SPDX-License-Identifier: GPL-3.0-or-later
"""The pitch envelope and the vibrato (protocol/protocol.md, section 8) in the simulator, against Strudel's curves.

The pitch is measured by its phase: the recording against a tone that follows the expected curve sample by sample. If the
Device follows it too, the phase between them stands still, and what it moves in 10 ms is how many cents they are apart.
"""
import cmath
import math
import unittest

import limits
import sound
from protocol import example
from reference_sounds import FIRST, OUT, render
from test_notes import RATE, a

STRAIGHT = {"drift": 0, "attack": 0.001, "decay": 0.001, "sustain": 1, "release": 0.01}
CENTS = 3                                          # how far from Strudel's curve the pitch may be, over any 10 ms
TURN = 0.1                                         # and how far its phase, in cycles, after the fastest slides
SPAN = RATE // 100
RELEASE = 0.01                                     # s: of the pitch envelope
PITCHED = {"sawtooth": {}, "supersaw": {"detune": 0, "unison": 1}, "triangle": {}, "square": {}, "pulse": {"pw": 0.9}, "sine": {}}


def curve(t, hold, penv=0, pattack=0.2, pdecay=0, vib=0, vibmod=0.5):
    """Strudel's semitones from the note at t seconds: getPitchEnvelope and getVibratoOscillator in superdough's
    helpers.mjs, with the controls as the protocol sends them. pdecay 0: penv alone or with pattack, whose psustain, and so
    panchor, is 1. Any other pdecay: they are 0.001, and 0 here, as on the Device."""
    start = 0 if pdecay else -penv

    def envelope(t):
        if t < pattack:
            return start + penv * t / pattack
        return (start + penv) * (1 - (t - pattack) / pdecay) if t < pattack + pdecay else 0

    semitones = envelope(min(t, hold))
    if t > hold and penv:
        semitones += (start - semitones) * min(1, (t - hold) / RELEASE)
    return semitones + (vibmod * math.sin(2 * math.pi * vib * t) if vib else 0)


def recorded(name, pitch, duration=0.4, after=0.1, **controls):
    """The note in 24 bits, from its first sample, which is silent without drift, to `after` seconds from its end."""
    path = render(OUT / "pitch" / f"{name}.wav", [(0, pitch, duration, 1)], {**STRAIGHT, **controls}, FIRST + duration + after)
    left, right, rate = sound.read_stereo(path)
    assert rate == RATE and left == right
    return left[next(i for i, v in enumerate(left) if v) - 1:]


def turns(x, pitch, hold, seconds, **slide):
    """For each 10 ms, how many cycles x is ahead of a tone that follows the curve, and the tone's frequency."""
    phase, found, hann = 0.0, [], [0.5 - 0.5 * math.cos(2 * math.pi * (i + 0.5) / SPAN) for i in range(SPAN)]
    for k in range(int(seconds * RATE) // SPAN):
        first, z = phase, 0
        for i in range(SPAN):
            z += x[k * SPAN + i] * hann[i] * cmath.exp(-2j * math.pi * phase)
            phase += a(pitch + curve((k * SPAN + i + 0.5) / RATE, hold, **slide)) / RATE
        turn = cmath.phase(z) / (2 * math.pi)
        found.append((turn + round(found[-1][0] - turn) if found else turn, (phase - first) * RATE / SPAN))
    return found


def apart(found):
    """The worst distance in cents from one 10 ms to the next, of turns()."""
    return max(abs(1200 * math.log2(1 + (q - p) * RATE / SPAN / freq)) for (p, _), (q, freq) in zip(found, found[1:]))


def below(x, hz):
    """The energy below hz against that above, in dB, weighted for hearing: with every harmonic above, it is aliasing."""
    energy = [e * w for e, w in zip(sound.spectra(x, x)[0], sound._weights(len(x), RATE))]
    first, split = (math.ceil(f * len(x) / RATE) for f in (sound.LOWEST, hz))
    return sound.db(sum(energy[first:split]) / sum(energy[split:]))


class Curves(unittest.TestCase):
    def assert_follows(self, name, pitch, slide, seconds=None, hold=0.4, **controls):
        x = recorded(name, pitch, hold, 0.4, **slide, **controls)
        self.assertLess(apart(turns(x, pitch, hold, seconds or hold, **slide)), CENTS)

    def test_the_pitch_follows_strudels_curve(self):
        for name, slide in {
            "penv alone: from below": {"penv": 12, "pattack": 0.2, "pdecay": 0},
            "negative: from above": {"penv": -12, "pattack": 0.2, "pdecay": 0},
            "pdecay: from the other side": {"penv": 12, "pattack": 0.001, "pdecay": 0.2},
            "pdecay, negative": {"penv": -7, "pattack": 0.001, "pdecay": 0.1},
            "both: up and back": {"penv": 5, "pattack": 0.1, "pdecay": 0.15},
            "an attack longer than the note": {"penv": 12, "pattack": 0.8, "pdecay": 0},
            "vib alone: half a semitone each way": {"vib": 5},
            "vib and vibmod": {"vib": 7, "vibmod": 2},
            "wide and slow": {"vib": 2, "vibmod": 12},
            "together": {"penv": 7, "pattack": 0.1, "pdecay": 0.2, "vib": 6, "vibmod": 1},
        }.items():
            with self.subTest(name):
                self.assert_follows("curve", 81, slide)

    def test_every_sound_with_a_pitch_follows_it(self):
        for name, own in PITCHED.items():
            with self.subTest(name):
                self.assert_follows(name, 69, {"penv": 12, "pattack": 0.05, "pdecay": 0.3, "vib": 5}, sound=name, **own)

    def test_after_the_note_the_pitch_goes_back_to_where_it_started(self):
        # Strudel's release of the pitch: it is heard when the level has a longer one
        for name, slide in (("from below", {"penv": 5, "pattack": 0.1, "pdecay": 0}),
                            ("during the attack", {"penv": -5, "pattack": 0.8, "pdecay": 0}),
                            ("from the note", {"penv": 5, "pattack": 0.001, "pdecay": 0.1})):
            with self.subTest(name):
                self.assert_follows("release", 81, slide, seconds=0.6, release=2)

    def test_the_fastest_slides_over_several_octaves_lose_no_part_of_a_cycle(self):
        for slide in ({"penv": 48, "pattack": 0.001, "pdecay": 0.005}, {"penv": -48, "pattack": 0.02, "pdecay": 0.02},
                      {"penv": 36, "pattack": 0.005, "pdecay": 0}):
            with self.subTest(slide):
                x = recorded("fast", 69, sound="sine", **slide)
                # (after the slide. A sine that starts at 0 is a quarter of a cycle behind the tone)
                late = [turn + 0.25 for turn, _ in turns(x, 69, 0.4, 0.4, **slide)[5:]]
                self.assertLess(max(map(abs, late)), TURN)


class Together(unittest.TestCase):
    """With the other controls, and without anything to do."""

    def test_without_an_amount_a_note_is_the_same_to_the_bit(self):
        for sounds in ("pulse", "supersaw"):
            plain = recorded("plain", 57, sound=sounds)
            for controls in ({"penv": 0, "pattack": 0.1, "pdecay": 0.1}, {"vibmod": 2}, {"vib": 5, "vibmod": 0}):
                with self.subTest(sounds, **controls):
                    self.assertEqual(recorded("nothing", 57, sound=sounds, **controls), plain)

    def test_the_noises_do_not_change(self):
        for name in limits.SLOPES:
            with self.subTest(name):
                notes = [recorded(name, 57, sound=name, **c) for c in ({}, {"penv": 24, "pattack": 0.1, "vib": 5})]
                self.assertTrue(any(notes[0]))
                self.assertEqual(*notes)

    def test_a_note_that_drifts_does_so_around_the_curve(self):
        slide = {"penv": 12, "pattack": 0.05, "pdecay": 0.2, "vib": 5}
        found = turns(recorded("drift", 81, sound="sine", drift=20, **slide), 81, 0.4, 0.4, **slide)
        self.assertGreater(apart(found), CENTS)
        self.assertLess(apart(found), 100)

    def test_a_narrow_pulse_that_slides_up_is_as_loud_as_one_that_is_there(self):
        # its least width follows the pitch: from note 45 to 88
        still = recorded("narrow", 88, sound="pulse", pw=0.99)
        slid = recorded("narrow_slid", 88, sound="pulse", pw=0.99, penv=43, pattack=0.1, pdecay=0)
        level = lambda x: 20 * math.log10(sound.rms(x[RATE // 5:RATE * 3 // 10]))
        self.assertLess(abs(level(still) - level(slid)), 0.1)


class Clean(unittest.TestCase):
    """Fast slides neither click nor alias."""

    def test_no_slide_clicks(self):
        still = recorded("clean", 45, 1, sound="sine", attack=0.05)[:sound.WINDOW]
        for slide in ({"penv": 24, "pattack": 0.3, "pdecay": 0.05}, {"penv": 12, "pattack": 0.3, "pdecay": 0.001},
                      {"penv": -36, "pattack": 0.3, "pdecay": 0.02}, {"vib": 8, "vibmod": 12}):
            with self.subTest(slide):
                x = recorded("clean", 45, 1, sound="sine", attack=0.05, **slide)[:sound.WINDOW]
                self.assertLess(sound.zipper((x, x), (still, still), RATE, limits.ZIPPER), limits.ZIPPER)

    def test_fast_slides_over_several_octaves_do_not_alias(self):
        limit = limits.ALIASING["without fuzz"][0]
        for name, own in {**PITCHED, "supersaw": {}}.items():
            for slide in ({"penv": 36, "pattack": 0.1, "pdecay": 0.1}, {"penv": 64, "pattack": 0.1, "pdecay": 0.1},
                          {"penv": 24, "pattack": 0.001, "pdecay": 0.05}, {"vib": 8, "vibmod": 12}):
                with self.subTest(name, **slide):
                    x = recorded("alias", 76, 0.9, sound=name, attack=0.05, **own, **slide)[:sound.WINDOW]
                    self.assertLess(below(x, 0.7 * a(76 - slide.get("vibmod", 0))), limit)

    def test_a_slide_that_would_pass_half_the_sample_rate_stays_out_of_hearing_and_silent_below(self):
        # 64 semitones above note 80 is 33 kHz. It falls by 6 semitones in the window: from 20 kHz, then from 12 kHz
        limit = limits.ALIASING["without fuzz"][0]
        for name in PITCHED:
            x = recorded("top", 80, 3.6, sound=name, attack=0.05, penv=64, pattack=0.001, pdecay=8)
            for first, lowest in ((0.05, 135.07 - 1), (2.0, 144 - 8 * 2.8)):
                with self.subTest(name, at=first):
                    start = round(first * RATE)
                    self.assertLess(below(x[start:start + sound.WINDOW], 0.7 * a(min(lowest, 135))), limit)


class Examples(unittest.TestCase):
    """The notes of protocol/examples.json with these controls have the pitch they mean."""

    def test_they_follow_their_curve(self):
        for name in ("a pitch envelope alone: it rises to the note from below, and its pdecay is 0",
                     "a stab that slides: with pdecay the pitch starts at the note, goes to penv in 1 ms and comes back",
                     "a vibrato at its default depth, which is not sent"):
            with self.subTest(name):
                _, meaning = example(name)
                n = meaning["records"][0]
                slide = n["controls"]
                x = recorded("example", n["pitch"], n["duration"], sound=n["sound"], **slide)
                self.assertLess(apart(turns(x, n["pitch"], n["duration"], n["duration"], **slide)), CENTS)


if __name__ == "__main__":
    unittest.main()
