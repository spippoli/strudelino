# SPDX-License-Identifier: GPL-3.0-or-later
"""Runs the simulator scripts of this folder and checks what they recorded.

The simulator must be built first: `make test` does both. Output stays in build/sim/.
"""
import math
import shutil
import subprocess
import unittest
from pathlib import Path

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


class Keys(unittest.TestCase):
    """The keys before anything has been played: a sawtooth. The rest of what they do is in test_keys.py."""

    def assert_pitch(self, x, rate, expected):
        # first that the tone is there at all: pitch() only measures small differences. In a sawtooth it is 1.10 x the RMS. (In a
        # short stretch: the note drifts by a few cents, as Strudel's)
        some = x[:int(0.05 * rate)]
        strength = abs(sound.tone(some, rate, expected)) / sound.rms(some)
        self.assertLess(abs(strength - 1.10), 0.05, f"no sawtooth at {expected:.1f} Hz")
        self.assertLess(abs(cents(sound.pitch(x, rate, expected), expected)), 10, f"not {expected:.1f} Hz")

    def test_the_sound_starts_with_the_key_and_ends_with_it(self):
        x, rate = sound.read(run("keys") / "keys.wav")
        ms = rate / 1000
        # the script: down at 200 ms, up at 802, give or take two blocks (12 ms), and 10 ms of release
        self.assertEqual(sound.peak(x[:int(194 * ms)]), 0, "sound before the key")
        held = [sound.rms(x[int(t * ms):int((t + 50) * ms)]) for t in range(300, 750, 50)]
        self.assertGreater(min(held), 0.005, "no sound while the key is down")
        self.assertLess(max(held) / min(held), 1.05, "the level moves while the key is down")
        self.assertEqual(sound.peak(x[int(840 * ms):]), 0, "sound after the key")

    def test_the_lowest_and_highest_keys_are_f3_and_g5(self):
        out = run("range")
        for name, expected in (("lowest", 174.614), ("highest", 783.991)):
            x, rate = sound.read(out / f"{name}.wav")
            self.assert_pitch(x[int(0.2 * rate):int(0.35 * rate)], rate, expected)

    def test_two_keys_play_together_and_each_ends_by_itself(self):
        out = run("two_keys")
        a3, e4 = 220.0, 329.628
        both, rate = sound.read(out / "second.wav")
        both = both[int(0.1 * rate):int(0.15 * rate)]
        first, second = abs(sound.tone(both, rate, a3)), abs(sound.tone(both, rate, e4))
        self.assertLess(abs(sound.db(first / second)), 1, "both at the same level")
        self.assert_pitch(sound.read(out / "first_again.wav")[0], rate, a3)
        self.assertEqual(sound.peak(sound.read(out / "silence.wav")[0]), 0)


if __name__ == "__main__":
    unittest.main()
