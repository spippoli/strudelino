# SPDX-License-Identifier: GPL-3.0-or-later
"""The switches of bench.c, which the simulator has as the package for the checks on the FM-1. bench/tell.py uses them."""
import array
import json
import re
import subprocess
import sys
import tempfile
import unittest
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import sound
from reference_sounds import REFERENCES, render
from test_budget import CEILING, note, record, taken_in
from test_cores import loads
from test_late import crowd, work
from test_link import BUILD, Device
from test_notes import RATE

ROOT = Path(__file__).resolve().parents[2]
sys.path.append(str(ROOT / "bench"))
import flash  # noqa: E402
import listen  # noqa: E402
import load  # noqa: E402
import panel  # noqa: E402
from device import COSTS, Simulated  # noqa: E402

NAMES = ["ceiling", "take_oldest", "old_fuzz", "guarded", "one_core", "fail_second", "redraw", "limited", "delay_move", "numbered"]
FIRSTS = [CEILING, 0, 0, 1, 0, 0, 0, 1, 20, 0]


def switch(name=None, value=0, which=None):
    k = which if which is not None else NAMES.index(name) + 1 if name else 0
    return bytes([0xF0, 0x7D, 0x42, k, value >> 7, value & 127, 0xF7])


def line(name, value):
    return "sysex " + switch(name, value).hex(" ").upper()


class Flash(unittest.TestCase):
    """bench/flash.py, which says whether a backup of the FM-1 holds a package."""

    def test_a_sector_that_is_not_the_packages(self):
        from fm1pkg_make import ufw, flash_image
        image = flash_image(bytes(range(256)) * 1000, 0x980F, 0x93000)
        raw = ufw(image, bytes(64), "FM-1_5466000001")
        backup = bytearray(b"\xff" * 0x100000)
        backup[:len(image)] = image
        end, wrong = flash.compare(bytes(backup), raw)
        self.assertGreater(end, 0x4000 + 256_000)
        self.assertEqual(wrong, [])
        backup[0x12345] ^= 1
        backup[end] ^= 1                                   # after the firmware: not compared
        self.assertEqual(flash.compare(bytes(backup), raw)[1], [0x12000])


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
        self.assertGreater(max(loads(out)[-1]), 4300)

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


class Costs(unittest.TestCase):
    """The table that the budget counts with can change in the package for the checks: one install does for a whole check."""

    def test_it_is_told_changed_and_put_back(self):
        device = Simulated()
        self.addCleanup(device.end)
        device.wait(0.02)
        table = {name: int(cost) for name, cost, _ in COSTS}
        self.assertEqual(device.table(), table)
        for name in ("FIXED", "KICK", "REVERB"):
            self.assertEqual(device.table({name: 1000}), {**table, name: 1000})
        self.assertEqual(device.table({}), table)

    def test_the_budget_counts_with_it(self):
        notes = [note(0, 40 + k, 0.3, 0.05, sound="triangle") for k in range(30)]
        taken = []
        for cost in (190, 600):
            at = [name for name, *_ in COSTS].index("TRIANGLE") + 1
            frame = bytes([0xF0, 0x7D, 0x43, at, cost >> 7, cost & 127, 0xF7])
            _, out = record(f"bench_cost_{cost}", notes, 400, ("sysex " + frame.hex(" "),))
            taken.append(len(taken_in(out)))
            self.assertLessEqual(max(max(loads(out)[c]) for c in (0, -1)), CEILING)
        self.assertEqual(taken[0], 0)
        self.assertGreater(taken[1], 5)


class Scripts(unittest.TestCase):
    def test_the_frames_lost_by_a_recording_are_found(self):
        with tempfile.TemporaryDirectory() as folder:
            device = Simulated()
            self.addCleanup(device.end)
            device.switch("numbered", 1)
            device.wait(0.1)
            path = Path(folder) / "a.wav"
            stop = device.record(path)
            device.wait(2)
            self.assertEqual(stop(), "")
            self.assertEqual(load.breaks(path), [])
            left, right = load.frames(path)
            self.assertLess(max(left), 32768 / 100, "very quiet, for who may be listening")
            both = [x for pair in zip(left, right) for x in pair]
            for gone in (1, 44, 256, 251 * 7, 20000):
                with wave.open(str(path), "wb") as w:
                    w.setparams((2, 2, 44100, 0, "NONE", ""))
                    w.writeframes(array.array("h", both[:2 * 30000] + both[2 * (30000 + gone):]).tobytes())
                self.assertEqual(load.breaks(path), [(round(30000 / load.RATE, 2), gone)])
            # what the FM-1 repeats while its USB audio starts does not count; what it repeats later does, once
            again = 90 * both[2 * 300:2 * 301]
            with wave.open(str(path), "wb") as w:
                w.setparams((2, 2, 44100, 0, "NONE", ""))
                w.writeframes(array.array("h", again + both[2 * 5000:2 * 30000] + 7 * both[2 * 29999:2 * 30000] + both[2 * 30000:]).tobytes())
            self.assertEqual(load.breaks(path), [(round((90 + 25000) / load.RATE, 2), -7)])

    def test_every_step_of_the_listening_plays_and_the_first_is_the_loudest(self):
        def loudest(step):
            with tempfile.TemporaryDirectory() as out:
                tape = Path(out) / "a.wav"
                r = subprocess.run([sys.executable, ROOT / "bench" / "listen.py", "play", step.name, out, "--sim", "--tape", tape],
                                   capture_output=True, text=True, timeout=120)
                self.assertEqual(r.returncode, 0, r.stderr)
                self.assertIn(step.asks, r.stdout)
                left, right = load.frames(tape)
            self.assertAlmostEqual(len(left) / RATE, listen.lasts(step), delta=0.1 * listen.lasts(step) + 1)
            half = RATE // 2
            return max(sum(x * x for side in (left, right) for x in side[a:a + 2 * half]) for a in range(0, len(left) - half, half)) ** 0.5

        with ThreadPoolExecutor(8) as pool:
            level, *others = pool.map(loudest, listen.STEPS)
        for step, found in zip(listen.STEPS[1:], others):
            with self.subTest(step.name):
                self.assertGreater(found, 0)
                self.assertLessEqual(found, 1.06 * level)      # (half a dB)

    def test_the_measure_of_every_cost_finds_the_table(self):
        # (the simulator's processor takes what the table says)
        with tempfile.TemporaryDirectory() as out:
            r = subprocess.run([sys.executable, ROOT / "bench" / "load.py", "costs", out, "--sim"], capture_output=True, text=True, timeout=120)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            found = json.loads((Path(out) / "costs.json").read_text())
        self.assertEqual(found["not valid"], [])
        for name, row in found["rows"].items():
            with self.subTest(name):
                self.assertAlmostEqual(row["measured"], row["table"], delta=0.03)
        script = (ROOT / "bench" / "load.py").read_text()
        for name in re.findall(r"^    X\((\w+),", (ROOT / "firmware" / "costs.c").read_text(), re.M):
            self.assertTrue(f'"{name}"' in script, f"{name} is measured too")


class Panel(unittest.TestCase):
    """bench/panel.py, with the simulator's own hands."""

    def run_it(self, *what):
        with tempfile.TemporaryDirectory() as out:
            r = subprocess.run([sys.executable, ROOT / "bench" / "panel.py", what[0], out, "--sim", *what[1:]], capture_output=True, text=True, timeout=60)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            return r.stdout, json.loads((Path(out) / f"panel-{what[0]}.json").read_text())

    def test_every_key_button_and_encoder_is_asked_for_and_works(self):
        said, found = self.run_it("touch")
        self.assertEqual(set(found.values()), {""})
        self.assertEqual(len(found), 27 + 14 + 7)
        self.assertIn("all 48 work", said)

    def test_one_that_does_not_answer_and_one_that_answers_for_another(self):
        p = panel.Panel(True)
        self.addCleanup(p.d.end)
        p.counts = dict(p.d.counts)
        self.assertEqual(p.ask("button", "PLAY", (), ""), "missing: down and up")
        self.assertEqual(p.ask("button", "PLAY", (1,), ""), "missing: up")
        hand = p.d.hand
        p.d.hand = lambda what, name, down: hand(what, "SAVE", down)
        self.assertEqual(p.ask("button", "PLAY", (1, 0), ""), "missing: down and up, but SAVE came")
        p.d.hand = hand
        self.assertEqual(p.ask("encoder", "PRESETS", (2,), ""), "missing: left")

    def test_clicks_under_redraws_lights_and_screens(self):
        _, found = self.run_it("clicks", "--secs", "4")
        self.assertEqual(found["fast"]["KNOB 1"], {"right": 200, "left": 0, "messages": 200, "alone": 200, "lost": 0})
        _, found = self.run_it("frames", "--secs", "2")
        self.assertEqual(found, {"sent": found["sent"], "damaged": 0, "lost": 0, "full": 0, "queued": 0})
        self.assertAlmostEqual(found["sent"], 200, delta=10)
        _, found = self.run_it("lights", "--secs", "0.2")
        self.assertEqual(found, [state[0] for state in panel.STATES])

    def test_the_screens_come_as_they_are_told(self):
        p = panel.Panel(True)
        self.addCleanup(p.d.end)
        p.screen(0.5)
        self.assertEqual(len(p.seen), len(panel.SCREENS))
        for (_, rows, group, groups), (screen, *lines) in zip(panel.SCREENS, p.seen):
            self.assertIn(f"group {group + 1}/{groups}", screen)
            for row, line in zip(rows, lines):
                self.assertIn("empty" if row.get("empty") else f"|{row['name']}|{row['block']}|{row['value']}|{row['position']}", line)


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


class Plain(unittest.TestCase):
    """bench/plain.py: what it measures in the simulator is what is known of it."""

    def test_every_step(self):
        with tempfile.TemporaryDirectory() as out:
            r = subprocess.run([sys.executable, ROOT / "bench" / "plain.py", out, "--sim"], capture_output=True, text=True, timeout=120)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            found = json.loads((Path(out) / "plain.json").read_text())
        self.assertAlmostEqual(found["idle"]["still"]["avg"], sum(int(c) for name, c, _ in COSTS if name in ("FIXED", "BEFORE", "LIMITER", "SECOND")), delta=10)
        self.assertEqual([found["hard"][cores]["cores"] for cores in ("2", "1")], [2, 1])
        self.assertGreater(min(r["worst"] for r in found["hard"].values()), 6000, "it is hard")
        self.assertLess(max(found["delay"][screen]["most"] for screen in ("still", "moving", "whole")), 14)
        self.assertEqual(found["lost"]["notes"], found["lost"]["of"])


if __name__ == "__main__":
    unittest.main()
