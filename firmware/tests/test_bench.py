# SPDX-License-Identifier: GPL-3.0-or-later
"""The switches of bench.c, which the simulator has as the package for the checks on the FM-1. bench/tell.py uses them."""
import unittest

import sound
from reference_sounds import REFERENCES, render
from test_budget import CEILING, note, record, taken_in
from test_cores import loads
from test_late import crowd, work
from test_link import BUILD, Device
from test_notes import RATE

NAMES = ["ceiling", "take_oldest", "old_fuzz", "guarded", "one_core", "fail_second", "redraw", "limited", "delay_move"]
FIRSTS = [CEILING, 0, 0, 1, 0, 0, 0, 1, 20]


def switch(name=None, value=0, which=None):
    k = which if which is not None else NAMES.index(name) + 1 if name else 0
    return bytes([0xF0, 0x7D, 0x42, k, value >> 7, value & 127, 0xF7])


def line(name, value):
    return "sysex " + switch(name, value).hex(" ").upper()


class Switches(unittest.TestCase):
    def ask(self, device, frame):
        device.send(frame)
        lines, _ = device.command("run 5", lambda reply: reply.startswith("ok "))
        got = [bytes.fromhex(x[3:]) for x in lines if x.startswith("sx F07D42")]
        self.assertEqual(len(got), 1)
        return [got[0][k] << 7 | got[0][k + 1] for k in range(3, len(got[0]) - 1, 2)]

    def test_they_are_told_set_and_put_back(self):
        device = Device("bench")
        self.addCleanup(device.close)
        device.run(20)
        self.assertEqual(self.ask(device, switch()), FIRSTS)
        for k, name in enumerate(NAMES[:5]):
            want = list(FIRSTS)
            want[k] = 6000 if name == "ceiling" else 1 - want[k]
            self.assertEqual(self.ask(device, switch(name, want[k])), want)
            self.assertEqual(self.ask(device, switch(which=127)), FIRSTS)
        self.assertEqual(self.ask(device, switch(which=99, value=5)), FIRSTS, "one it does not have")

    def test_a_ceiling(self):
        _, out = record("bench_ceiling", crowd(), 500, (line("ceiling", 5000),))
        self.assertLessEqual(max(loads(out)[-1]), 5000)
        self.assertGreater(max(loads(out)[-1]), 4500)

    def test_the_oldest(self):
        notes = [*(note(20 * k, 40 + k, 0.01, 0.1 + 0.02 * k, sound="sawtooth", lpf=900, release=2) for k in range(12)),
                 note(400, 80, 0.1, 0.2, sound="sawtooth", lpf=900)]
        first = {}
        for oldest in (0, 1):
            loud = [n if k % 2 else note(20 * k, 40 + k, 0.01, 0.5, sound="sawtooth", lpf=900, release=2) for k, n in enumerate(notes[:12])]
            _, out = record(f"bench_oldest_{oldest}", [*loud, notes[12]], 600, ("cores 1", line("take_oldest", oldest)))
            first[oldest] = taken_in(out)[0][1]
        self.assertNotEqual(first[0], first[1])

    def test_one_core_and_back(self):
        notes = [note(100 * k, 45 + k, 0.09, 0.2, sound="supersaw") for k in range(12)]
        (left, right), _ = record("bench_one", notes, 1300, during=((350, line("one_core", 1)), (750, line("one_core", 0))))
        apart = [max(abs(p - q) for p, q in zip(left[a:a + 3000], right[a:a + 3000])) for a in (int(44.1 * ms) for ms in (100, 620, 1100))]
        self.assertGreater(apart[0], 0.005)
        self.assertEqual(apart[1], 0)
        self.assertGreater(apart[2], 0.005)

    def test_stereo_on_one_core(self):
        (left, right), out = record("bench_one_stereo", [note(0, 57, 0.3, sound="supersaw")], 400, (line("one_core", 2),), end=("cores_now",))
        self.assertIn("cores 1", out.splitlines())
        self.assertGreater(max(abs(p - q) for p, q in zip(left, right)), 0.005)

    def test_the_second_core_fails(self):
        notes = [note(100 * k, 45 + k, 0.09, 0.2, sound="supersaw") for k in range(12)]
        (left, right), out = record("bench_fail", notes, 1300, during=((350, line("fail_second", 1)),), end=("cores_now", "load_log"))
        self.assertIn("cores 1", out.splitlines())
        self.assertIn("cores 1 why 2", out)
        a = int(44.1 * 620)
        self.assertEqual(left[a:a + 3000], right[a:a + 3000])
        self.assertGreater(sound.peak(left[a:a + 3000]), 0.005)

    def test_the_guard(self):
        for guarded in (0, 1):
            _, out = record(f"bench_guard_{guarded}", crowd(), 500, ("slow 150", line("guarded", guarded)), end=("work",))
            _, late, dropped = work(out)
            self.assertEqual((late > 0, dropped > 0), (not guarded, bool(guarded)))


class Scripts(unittest.TestCase):
    def test_the_measure_of_every_cost_finds_the_table(self):
        # (the simulator's processor takes what the table says)
        import json
        import re
        import subprocess
        import sys
        import tempfile
        from pathlib import Path
        root = Path(__file__).resolve().parents[2]
        with tempfile.TemporaryDirectory() as out:
            r = subprocess.run([sys.executable, root / "bench" / "load.py", "costs", out, "--sim"], capture_output=True, text=True, timeout=120)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            found = json.loads((Path(out) / "costs.json").read_text())
        self.assertEqual(found["not valid"], [])
        for name, row in found["rows"].items():
            with self.subTest(name):
                self.assertAlmostEqual(row["measured"], row["table"], delta=0.03)
        script = (root / "bench" / "load.py").read_text()
        for name in re.findall(r"^    X\((\w+),", (root / "firmware" / "costs.c").read_text(), re.M):
            self.assertTrue(f'"{name}"' in script, f"{name} is measured too")


class OldFuzz(unittest.TestCase):
    def test_on_the_punk_bass_it_is_as_far_as_the_prototypes_were(self):
        # https://github.com/spippoli/strudelino/issues/31: 0.1 dB a band up to 4 kHz, 0.4 dB above 8 kHz
        bass = next(r for r in REFERENCES if r.name == "punk_bass")
        seconds = 0.7 + max(start + duration for start, _, duration, *_ in bass.phrase)
        found = []
        for k in (0, 1):
            left, right, rate = sound.read_stereo(render(BUILD / "sim" / "sounds" / f"bench_punk_{k}.wav", bass.phrase, bass.controls,
                                                         seconds, before=(line("old_fuzz", k),)))
            found.append(sound.octaves(left[RATE // 2:], rate, 40))
        apart = [abs(p - q) for p, q in zip(*found)]
        print("old and new fuzz, dB apart by octave from 40 Hz:", " ".join(f"{v:.2f}" for v in apart))
        self.assertGreater(max(apart), 0.05, "the switch does something")
        self.assertLess(max(apart[:6]), 0.4)
        self.assertLess(max(apart), 1)


if __name__ == "__main__":
    unittest.main()
