# SPDX-License-Identifier: GPL-3.0-or-later
"""Runs the simulator scripts of this folder and checks what they recorded.

The simulator must be built first: `make test` does both. Output stays in build/sim/.
"""
import math
import shutil
import subprocess
import unittest
from pathlib import Path

from PIL import Image, ImageChops

import sound

HERE = Path(__file__).resolve().parent
BUILD = HERE.parent / "build"
SIMULATOR = BUILD / "host" / "strudelino_host"


def run(script):
    """Run a script and return the folder with its output."""
    out = BUILD / "sim" / script
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    r = subprocess.run([SIMULATOR, HERE / f"{script}.txt", out], capture_output=True, text=True, timeout=60)
    if r.returncode or "FAIL" in r.stdout:        # (a command of ours, in link.c, says so but cannot stop the script)
        raise AssertionError(f"{script}.txt failed:\n{r.stdout}{r.stderr}")
    return out


def cents(a, b):
    return 1200 * math.log2(a / b)


class Sawtooth(unittest.TestCase):
    def assert_pitch(self, x, rate, expected):
        # first that the tone is there at all: pitch() only measures small differences. In a sawtooth it is 1.10 x the RMS
        strength = abs(sound.tone(x, rate, expected)) / sound.rms(x)
        self.assertLess(abs(strength - 1.10), 0.05, f"no sawtooth at {expected:.1f} Hz")
        self.assertLess(abs(cents(sound.pitch(x, rate, expected), expected)), 3, f"not {expected:.1f} Hz")

    def test_starts_with_the_key_and_ends_with_it(self):
        x, rate = sound.read(run("keys") / "keys.wav")
        ms = rate / 1000
        # the script: down at 200 ms, up at 802, give or take a block (6 ms)
        self.assertEqual(sound.peak(x[:int(194 * ms)]), 0, "sound before the key")
        held = [sound.rms(x[int(t * ms):int((t + 50) * ms)]) for t in range(220, 750, 50)]
        self.assertGreater(min(held), 0.05, "no sound while the key is down")
        self.assertLess(max(held) / min(held), 1.05, "the level moves while the key is down")
        self.assertEqual(sound.peak(x[int(820 * ms):]), 0, "sound after the key")

    def test_has_the_pitch_and_the_harmonics_of_a_sawtooth(self):
        x, rate = sound.read(run("keys") / "keys.wav")
        x = x[int(0.3 * rate):int(0.75 * rate)]
        self.assert_pitch(x, rate, 220.0)
        first = abs(sound.tone(x, rate, 220.0))
        for h in range(2, 11):                    # every harmonic, each 1/h of the first
            level = abs(sound.tone(x, rate, 220.0 * h)) / first
            self.assertLess(abs(20 * math.log10(level * h)), 1, f"harmonic {h} is not 1/{h}")

    def test_the_lowest_and_highest_keys_are_f3_and_g5(self):
        out = run("range")
        for name, expected in (("lowest", 174.614), ("highest", 783.991)):
            x, rate = sound.read(out / f"{name}.wav")
            self.assert_pitch(x[int(0.1 * rate):int(0.35 * rate)], rate, expected)

    def test_the_last_key_wins_and_gives_the_sound_back(self):
        out = run("two_keys")
        for name, expected in (("second", 329.628), ("first_again", 220.0)):
            x, rate = sound.read(out / f"{name}.wav")
            self.assert_pitch(x, rate, expected)
        self.assertEqual(sound.peak(sound.read(out / "silence.wav")[0]), 0)


class Screen(unittest.TestCase):
    def test_are_the_approved_ones(self):
        out = run("screen")                       # (which also fails if a drawing did not fit the canvas)
        for name in ("splash", "screen"):
            with self.subTest(name):
                shot, approved = out / f"{name}.png", HERE / "approved" / f"{name}.png"
                new, old = Image.open(shot).convert("RGB"), Image.open(approved).convert("RGB")
                self.assertEqual(new.size, old.size)
                self.assertIsNone(ImageChops.difference(new, old).getbbox(),
                                  f"the screen changed: compare {shot} with {approved}, and copy it there once approved")


if __name__ == "__main__":
    unittest.main()
