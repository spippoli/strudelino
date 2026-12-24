# SPDX-License-Identifier: GPL-3.0-or-later
"""The high-pass and the band-pass (protocol/protocol.md, section 8) in the simulator, against Web Audio's biquad filters,
which are Strudel's. Their aliasing and noise are measured on the reference sounds, in test_sound.py."""
import math
import unittest

import protocol
import sound
import test_lowpass
from protocol import example
from test_lowpass import harmonics, note, play, steady
from test_notes import RATE, a, onsets

TOLERANCE = 0.1                                    # dB: the most a harmonic may differ from Strudel's
CHECKED = 70                                       # dB: only harmonics that lose less than this are compared,
HEARD = -130                                       # and that stay above this, far from the rounding of 24 bits
PITCH = 33                                         # 55 Hz, and its harmonics up to 15.8 kHz
NUMBERS = (1, 2, 3, 5, 8, 12, 18, 27, 40, 60, 90, 135, 200, 288)


def carried(kind, x):
    """The value that reaches the Device: the protocol's 14 bits round it."""
    n = protocol.KINDS[kind](x)
    return 20 * 2 ** (n * 10 / 16383) if kind == "freq" else n / 256


# How much each filter lets through at f Hz, in dB, as Web Audio's BiquadFilterNode at the Device's rate. Compared with the
# getFrequencyResponse() of Chrome, from 20 Hz to 20 kHz: the same to 0.00001 dB.
def high_pass(f, cutoff, q=1):
    x, k = _place(f, cutoff), 10 ** (-carried("q", q) / 20)        # (its Q is in dB)
    return 20 * math.log10(x * x / math.hypot(1 - x * x, k * x))


def band_pass(f, centre, q=1):
    x, k = _place(f, centre), 1 / carried("q", q)                  # (its Q is a plain ratio)
    return 20 * math.log10(k * x / math.hypot(1 - x * x, k * x))


def _place(f, cutoff):
    return math.tan(math.pi * f / RATE) / math.tan(math.pi * carried("freq", cutoff) / RATE)


class Filters(unittest.TestCase):
    def check(self, name, wanted, without=None, gain=1, **controls):
        """What the controls take away from each harmonic of a sawtooth is wanted(its frequency), in dB. without: the
        controls that the note has in both cases."""
        without = without or {}
        plain, filtered = (harmonics(self.held(f"high_{name}_{k}", gain, {**without, **c}), PITCH, *NUMBERS)
                           for k, c in enumerate(({}, controls)))
        compared = 0
        for n, before, after in zip(NUMBERS, plain, filtered):
            dB = wanted(n * a(PITCH))
            if dB > -CHECKED and before + dB > HEARD:
                compared += 1
                with self.subTest(name, harmonic=n):
                    self.assertLess(abs(after - before - dB), TOLERANCE, f"{after - before:.2f}, not {dB:.2f} dB")
        self.assertGreater(compared, 2)

    def held(self, name, gain, controls):
        x, _ = play(name, [note(PITCH, 1.2, gain, **controls)], 1000)
        return x[RATE // 5:RATE // 5 + sound.WINDOW]

    def test_without_them_a_note_does_not_go_through_them(self):
        plain, _ = play("high_none", [note(45, 0.4, 1)], 600)
        others, _ = play("high_only_q", [note(45, 0.4, 1, hpq=20, bpq=20)], 600)
        self.assertGreater(sound.rms(plain), 0.05)
        self.assertEqual(plain, others)

    def test_the_high_pass_is_strudels(self):
        for cutoff in (20, 160, 1000, 6000, 20000):
            for q in (0, 6, 20):
                self.check(f"hpf_{cutoff}_{q}", lambda f: high_pass(f, cutoff, q), gain=0.2, hpf=cutoff, hpq=q)

    def test_the_band_pass_is_strudels(self):
        for centre in (110, 1000, 6000):
            for q in (0.3, 4, 30):
                self.check(f"bpf_{centre}_{q}", lambda f: band_pass(f, centre, q), bpf=centre, bpq=q)

    def test_without_hpq_and_bpq_they_are_1_which_is_1_db_and_a_ratio_of_1(self):
        self.check("hpq_default", lambda f: high_pass(f, 700, 1), hpf=700)
        self.check("bpq_default", lambda f: band_pass(f, 700, 1), bpf=700)

    def test_a_bpq_of_0_lets_everything_through_as_in_web_audio(self):
        self.assertEqual(steady("high_bpq_0", 45, bpf=700, bpq=0), steady("high_bpq_none", 45))

    def test_both_together_take_away_what_each_one_does(self):
        self.check("both", lambda f: high_pass(f, 300, 9) + band_pass(f, 900, 2), hpf=300, hpq=9, bpf=900, bpq=2)

    def test_they_come_after_the_low_pass_and_its_clip(self):
        # what the low-pass makes of the wave, also by clipping, is what they filter. Before it, they would change the clip
        for ftype in (0, 1):
            low = {"lpf": 1500, "lpq": 12, "ftype": ftype}
            self.check(f"after_{ftype}", lambda f: high_pass(f, 400, 6) + band_pass(f, 1200, 2), low,
                       hpf=400, hpq=6, bpf=1200, bpq=2)

    def test_a_note_starts_with_empty_filters(self):
        # the second note takes the voice that the first one left, and sounds the same
        loud = [protocol.note(2400 + 400 * k, 45, 0.05, 1, drift=0, hpf=300, hpq=30, bpf=500, bpq=20) for k in range(2)]
        x, _ = play("high_again", loud, 1000)
        starts = onsets(x)
        self.assertEqual(len(starts), 2)
        first, last = (x[at:at + RATE // 15] for at in starts)
        self.assertLess(sound.difference((first, first), (last, last), RATE), -60)

    def test_a_struck_band_pass_dies_away_as_fast_as_its_q_says(self):
        # a very narrow pulse every 122 ms: between two of them what rings is the filter alone
        for centre, q in ((600, 30), (3000, 63)):
            x, _ = play(f"high_ring_{centre}", [note(0, 3, 1, sound="pulse", pw=1, bpf=centre, bpq=q)], 1000)
            period, span = round(RATE / a(0)), RATE // 100
            first = max(range(RATE // 2, RATE // 2 + period), key=lambda i: abs(x[i])) + RATE // 200
            ring = [20 * math.log10(abs(sound.tone(x[i:i + span], RATE, centre))) for i in range(first, first + 4 * span, span)]
            fall = 20 * math.log10(math.e) * math.pi * centre / q * span / RATE      # dB in each stretch
            with self.subTest(centre):
                for early, late in zip(ring, ring[1:]):
                    self.assertLess(abs(early - late - fall), 0.5, f"{early - late:.2f}, not {fall:.2f} dB")

    def test_at_their_extremes_they_are_still_strudels(self):
        # a quiet note, as nothing holds back a strong resonance, and high ones, which settle before the measurement
        self.check("extreme_middle", lambda f: high_pass(f, 2970, 40) + band_pass(f, 2970, 60), gain=0.01, hpf=2970, hpq=40, bpf=2970, bpq=60)
        self.check("extreme_high", lambda f: high_pass(f, 15840, 50), gain=0.01, hpf=15840, hpq=50)


class SupersawHighband(test_lowpass.Supersaw):
    """A stereo sound has filters of its own on each side: the tests of the low-pass, with the three filters in a row."""

    FILTER = {**test_lowpass.Supersaw.FILTER, "hpf": 150, "hpq": 12, "bpf": 300, "bpq": 3}


class SupersawHighbandAlone(test_lowpass.Supersaw):
    """The same without a low-pass."""

    FILTER = {"hpf": 150, "hpq": 12, "bpf": 300, "bpq": 3}

    def play(self, name, pitch=57, before=1, after=None, **controls):
        if "lpf" in controls:                      # the smooth sound of the test of clicks: here a narrow band-pass makes it
            controls = {k: v for k, v in controls.items() if not k.startswith("lp")} | {"hpf": 60, "bpf": 110, "bpq": 12}
        return super().play(name, pitch, before, after, **controls)


class Examples(unittest.TestCase):
    """The notes of protocol/examples.json that use these filters, on this test's page."""

    def test_the_examples_play_as_the_same_note_written_here(self):
        ours = ("hpf", "hpq", "bpf", "bpq")
        names = [name for name, _, meaning in protocol.examples("to device", "bundle")
                 if any(c in ours for c in meaning["records"][0].get("controls", {}))]
        self.assertGreaterEqual(len(names), 5)
        for name in names:
            frame, meaning = example(name)
            first = meaning["records"][0]
            length = 3 + (frame[8] << 7 | frame[9])
            record = [*frame[7:11], *protocol.u14(2000), *frame[13:7 + length]]
            write = lambda controls: protocol.note(2000, first["pitch"], first["duration"], sound=first["sound"],
                                                   part=first["part"], **controls)
            with self.subTest(name):
                got, _ = play("high_example", [record], 700)
                self.assertEqual(got, play("high_example_mine", [write(first["controls"])], 700)[0])
                self.assertGreater(sound.peak(got), 0.001)
                bare = {k: v for k, v in first["controls"].items() if k not in ours}
                self.assertNotEqual(got, play("high_example_plain", [write(bare)], 700)[0], "it goes through the filters")


if __name__ == "__main__":
    unittest.main()
