# SPDX-License-Identifier: GPL-3.0-or-later
"""The reference sounds (reference_sounds.py), played by the firmware in the simulator, against their limits (limits.py)
and the approved renders, and proofs that the measurements (sound.py) find what they look for.

A sound past a limit is improved. One within the limits but unlike its approved render fails too, as a changed screen
does: the maintainer hears both, and once they approve it `make approve-sounds` keeps the new one.
"""
import math
import random
import re
import shutil
import sys
import unittest
import wave
from concurrent.futures import ProcessPoolExecutor
from itertools import repeat

import limits
import sound
from reference_sounds import (APPROVED, OUT, REFERENCES, WHOLE_VOICES, change, held, measure, measure_held, measure_noise, misses,
                              noise_misses)

SPEC = APPROVED.parents[2] / "docs" / "spec" / "first-release.md"
RATE = 44100
SAWTOOTH = REFERENCES[0]


class Limits(unittest.TestCase):
    def test_are_those_of_the_spec(self):
        table = SPEC.read_text().split("| Measure | Limit |", 1)[1].split("\n\n", 1)[0]
        rows = re.findall(r"^\| (.+?) \| (-?\d+) dB \|$", table, re.M)
        self.assertEqual([(name, int(limit)) for name, limit in rows], limits.spec_rows())


class References(unittest.TestCase):
    def test_are_within_the_limits(self):
        report = ["| Sound | Worst aliasing | Worst noise | Level | Samples at full scale |", "|---|--:|--:|--:|--:|"]
        with ProcessPoolExecutor() as pool:        # (every note of every sound: a minute and more, one by one)
            for reference in [*(r for r in REFERENCES if r.aliasing), *WHOLE_VOICES]:
                with self.subTest(reference.name):
                    highest = min(reference.highest, limits.ALIASING[reference.aliasing][1])
                    notes = range(reference.lowest, highest + 1)
                    pitches = [sound.noise_pitch(p, RATE) for p in range(reference.lowest + 2, max(highest - 1, reference.lowest + 3), 10)]
                    measured = list(pool.map(measure_held, repeat(reference), [*notes, *pitches],
                                             [False] * len(notes) + [True] * len(pitches)))
                    aliasing, noise = dict(zip(notes, measured)), dict(zip(pitches, measured[len(notes):]))
                    worst = max(aliasing, key=lambda p: aliasing[p]["off"])
                    levels = [m["level"] for m in (noise.values() if reference.detuned else measured)]
                    report.append(f"| {reference.name} | {aliasing[worst]['off']:.1f} dB, note {worst} "
                                  f"| {max(m['off'] for m in noise.values()):.1f} dB "
                                  f"| {min(levels):.1f} to {max(levels):.1f} dB | {sum(m['clipped'] for m in measured)} |")
                    self.assertEqual(misses(reference.aliasing, aliasing, noise, reference.detuned, reference.even), [])
            report += ["", "| Noise | Slope | Worst octave | Level | Samples at full scale |", "|---|--:|--:|--:|--:|"]
            noises = [r for r in REFERENCES if r.name in limits.SLOPES]
            for reference, m in zip(noises, pool.map(measure_noise, noises)):
                with self.subTest(reference.name):
                    report.append(f"| {reference.name} | {m['slope']:.2f} dB an octave | {m['off']:.1f} dB off "
                                  f"| {m['level']:.1f} dB | {m['clipped']} |")
                    self.assertEqual(noise_misses(reference.name, m), [])
        (OUT / "measurements.md").write_text("\n".join(report) + "\n")
        print("\n".join(["", *report]), file=sys.stderr)

    def test_are_the_approved_ones(self):
        both = OUT / "changed"                     # what CI attaches to the run
        shutil.rmtree(both, ignore_errors=True)
        for reference in REFERENCES:
            with self.subTest(reference.name):
                apart = change(reference)
                if apart is not None and apart <= limits.SAME:
                    continue
                both.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(OUT / "sounds" / f"{reference.name}.wav", both / f"{reference.name}-new.wav")
                if apart is None:
                    self.fail(f"{reference.name} has no approved render: hear {both}, and run make approve-sounds once "
                              "the maintainer approved it")
                shutil.copyfile(APPROVED / f"{reference.name}.wav", both / f"{reference.name}-approved.wav")
                self.fail(f"{reference.name} changed ({apart:.0f} dB from the approved render): hear both in {both}, and "
                          "run make approve-sounds once the maintainer approved the new one")


class WorseOnPurpose(unittest.TestCase):
    """The Device's own sawtooth passes, and fails once spoiled."""

    @classmethod
    def setUpClass(cls):
        cls.high, cls.low = held(SAWTOOTH, 86), held(SAWTOOTH, sound.noise_pitch(45, RATE))

    def judge(self, high=None, low=None):
        return misses("without fuzz", {86: measure(*(high or self.high), 86)},
                      {45: measure(*(low or self.low), sound.noise_pitch(45, RATE))})

    def spoiled(self, recording, spoil):
        left, right, rate = recording
        return [spoil(s) for s in left], [spoil(s) for s in right], rate

    def test_as_it_is_it_passes(self):
        self.assertEqual(self.judge(), [])

    def test_a_sawtooth_with_plain_jumps_aliases(self):
        step, size = sound.frequency(86) / RATE, max(self.high[0])
        plain = [size * (2 * (i * step % 1) - 1) for i in range(sound.WINDOW)]
        self.assertRegex(" ".join(self.judge(high=(plain, plain, RATE))), "aliasing .* on note 86")

    def test_a_curve_in_the_output_aliases(self):
        found = self.judge(high=self.spoiled(self.high, lambda s: math.tanh(12 * s) / 12))
        self.assertRegex(" ".join(found), "aliasing .* on note 86")

    def test_the_noise_of_16_bits_is_too_much(self):
        found = self.judge(low=self.spoiled(self.low, lambda s: math.floor(s * 32768) / 32768))
        self.assertRegex(" ".join(found), "noise .* on note 45")

    def test_clipping_is_found(self):
        found = self.judge(low=self.spoiled(self.low, lambda s: max(-1.0, min(1.0, 8 * s))))
        self.assertIn("samples at full scale", " ".join(found))

    def test_a_weaker_note_is_found(self):
        found = self.judge(high=self.spoiled(self.high, lambda s: 0.8 * s))
        self.assertIn("levels from", " ".join(found))

    def test_a_click_or_another_level_is_not_the_approved_render(self):
        x = self.low[0]
        click = [*x[:9000], x[9000] + 0.02, *x[9001:]]
        louder = [1.01 * s for s in x]
        rounded = [math.floor(s * 32768) / 32768 for s in x]
        for name, y, same in (("rounded to 16 bits", rounded, True), ("a click", click, False), ("0.1 dB", louder, False)):
            with self.subTest(name):
                self.assertEqual(sound.difference((x, x), (x, y), RATE) <= limits.SAME, same)


class Noises(unittest.TestCase):
    def test_the_slope_of_a_noise_is_found_and_another_one_fails(self):
        dice, white = random.Random(1), []
        for _ in range(3 * sound.WINDOW):
            white.append(dice.uniform(-0.5, 0.5))
        fall, off = sound.slope(sound.octaves(white, RATE))
        judge = lambda name: noise_misses(name, {"slope": fall, "off": off, "clipped": 0})
        self.assertEqual(judge("white"), [])
        self.assertRegex(" ".join(judge("pink")), "dB an octave, not -3")


class Stereo(unittest.TestCase):
    def tone(self, freq, size=0.25):
        return [size * math.sin(2 * math.pi * freq * i / RATE) for i in range(sound.WINDOW)]

    def test_each_channel_is_measured_against_the_louder_one(self):
        # a wrong tone at 1550 Hz, 40 dB below a note at 1000 Hz
        clean, silent = self.tone(1000), [0.0] * sound.WINDOW
        wrong = [a + b for a, b in zip(clean, self.tone(1550, 0.0025))]
        weights = 20 * math.log10(sound.hearing(1550) / sound.hearing(1000))
        for left, right, expected in ((clean, wrong, -40 + weights), (wrong, clean, -40 + weights),
                                      (wrong, silent, -40 + weights), (clean, silent, -140)):
            found = sound.off_harmonics(left, right, RATE, 1000)
            self.assertLess(found, expected + 0.1)
            if expected > -100:
                self.assertGreater(found, expected - 0.1)

    def test_recordings_of_16_and_24_bits_are_read(self):
        left, right = [0, 0.5, -0.5, -1.0], [0.25, -0.25, 0.125, 1 - 2 ** -15]
        OUT.mkdir(parents=True, exist_ok=True)
        for width in (2, 3):
            path, full = OUT / f"stereo{8 * width}.wav", 1 << (8 * width - 1)
            with wave.open(str(path), "wb") as f:
                f.setnchannels(2), f.setsampwidth(width), f.setframerate(RATE)
                f.writeframes(b"".join(int(s * full).to_bytes(width, "little", signed=True)
                                       for pair in zip(left, right) for s in pair))
            self.assertEqual(sound.read_stereo(path), (left, right, RATE))


class Zipper(unittest.TestCase):
    """A low sine whose level goes up and down over 0.64 s, in jumps of 10 ms, as a pattern or a knob moves a control."""

    def moving(self, smoothing):
        """smoothing(value, target): what the control becomes in one sample."""
        x, value = [], 0.5
        for i in range(sound.WINDOW):
            step = i // (RATE // 100)
            value = smoothing(value, 0.5 + 0.4 * (1 - abs(step / 32 % 2 - 1)))
            x.append(value * math.sin(2 * math.pi * 110 * i / RATE))
        return x, x

    def setUp(self):
        self.still = self.moving(lambda value, target: 0.5)

    def test_jumps_as_they_come_fail_and_smoothed_ones_pass(self):
        slow = 1 - math.exp(-1 / (0.005 * RATE))
        smooth = []                                # two smoothings in a row, 5 ms each

        def twice(value, target):
            smooth[:] = [smooth[0] + (target - smooth[0]) * slow] if smooth else [value]
            return value + (smooth[0] - value) * slow

        raw = sound.zipper(self.moving(lambda value, target: target), self.still, RATE, limits.ZIPPER)
        smoothed = sound.zipper(self.moving(twice), self.still, RATE, limits.ZIPPER)
        self.assertGreater(raw, limits.ZIPPER + 10)
        self.assertLess(smoothed, limits.ZIPPER - 10)

    def test_a_note_with_its_own_highs_is_refused(self):
        saw = [2 * (110 * i / RATE % 1) - 1 for i in range(sound.WINDOW)]
        with self.assertRaises(ValueError):
            sound.zipper((saw, saw), (saw, saw), RATE, limits.ZIPPER)


if __name__ == "__main__":
    unittest.main()
