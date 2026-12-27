# SPDX-License-Identifier: GPL-3.0-or-later
"""Everything on at once (dense_songs.py): drums, FM, both effects, a fuzz on every Part and ducking, on two cores and on one. The
budget holds, no block is late, only voices give way, and a second core that fails leaves no hole. The simulator counts by costs.c:
it says nothing about the FM-1's processor."""
import random
import re
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import protocol
import sound
from dense_songs import seconds, SONGS
from test_budget import ALWAYS, CEILING, COSTS, loads, note, record, START_MS, taken_in
from test_cores import apart, LSB
from test_late import work
from test_link import SESSION, sysex

RATE, BLOCK = 44100, 256
# Notes cut while held, in % of all, at most: what the issues tell. A better budget lowers them
LOST = {("techno", 2): 21, ("trance", 2): 23, ("garage", 2): 32, ("punk", 2): 28, ("everything", 2): 63,
        ("techno", 1): 40, ("trance", 1): 44, ("garage", 1): 53, ("punk", 1): 60, ("everything", 1): 75}


def records(name, turned=False):
    for at, *n in SONGS[name]:
        when = round(4 * (START_MS + 1000 * at))
        if n[0] == "duck":
            yield 1000 * at, protocol.duck(when, *n[1:])
        else:
            part, wave, pitch, duration, controls = n
            others = {k: v for k, v in controls.items() if k != "gain"}
            follow = {c: TURNED[c][0] for c in controls if turned and part and c in TURNED}
            yield 1000 * at, protocol.note(when, pitch, duration, controls.get("gain"), part=part, sound=wave, follow=follow, **others)


# What the hands do in Hands: a knob for each of these controls, on every synth note that has it, between two values
TURNED = {"lpf": (0, 150, 8000), "gain": (1, 0.1, 0.7), "room": (2, 0, 0.6), "distort": (3, 0, 2), "fuzz": (4, 0, 1), "fm": (5, 0, 5), "hpf": (6, 20, 900)}


def play(name, cores=2, tag="", ms=None, before=(), end=("work",), turned=False, **more):
    ms = ms or round(1000 * seconds(name)) + 300
    notes = [n for n in records(name, turned) if n[0] < ms]
    return record(f"dense_{name}_{cores}{tag}", notes, ms, (f"cores {cores}", *before), end=end, **more)


class DenseSongs(unittest.TestCase):
    def test_nothing_costs_more_than_planned_and_no_block_is_late(self):
        def one(key):
            (left, right), out = play(*key)
            return key, max(map(abs, left + right)), loads(out)[-1], work(out), [t[3] for t in taken_in(out)].count("held")
        with ThreadPoolExecutor(4) as pool:
            for (name, cores), peak, most, (longest, late, dropped), held in pool.map(one, LOST):
                notes = sum(n[1] != "duck" for n in SONGS[name])
                with self.subTest(name, cores=cores, held=held, notes=notes):
                    self.assertLessEqual(max(most), CEILING)
                    self.assertGreater(most[0], 0.9 * CEILING, "and it is dense")
                    # (a block in which some notes end and others begin has the ways into the mix of both)
                    self.assertLessEqual(longest, CEILING + 650)
                    self.assertEqual((late, dropped), (0, 0))
                    self.assertLess(peak, 1)
                    self.assertLessEqual(100 * held / notes, LOST[name, cores])

    def test_when_the_work_takes_longer_voices_go_and_no_block_is_late(self):
        for name in SONGS:
            for cores in (2, 1):
                with self.subTest(name, cores=cores):
                    _, out = play(name, cores, "_slow", 3500, before=("slow 130",))
                    _, late, dropped = work(out)
                    self.assertGreater(dropped, 0)
                    self.assertEqual(late, 0)

    def test_the_block_in_which_the_second_core_fails_is_whole(self):
        for name in ("techno", "everything"):
            whole, _ = play(name, ms=2500)
            where = set()
            for step in (1, 7, 20, 40, 55, 70, 80, 90, 100, 110, 120):
                with self.subTest(name, step=step):
                    x, out = play(name, tag="_fails", ms=2500, during=[(1500, f"core2 fault {step}")], end=("core2_failed", "cores_now"))
                    at, what = re.search(r"failed (\d+) (\w+)", out).groups()
                    where.add(what)
                    end = int(at) + BLOCK - RATE * START_MS // 1000
                    self.assertIn("cores 1", out)
                    self.assertTrue(all(p[:end] == q[:end] for p, q in zip(x, whole)))
                    # and there is no silence after it
                    quiet = min(sound.rms(x[0][k:k + 1024]) for k in range(end, end + RATE // 2, 1024))
                    self.assertGreater(quiet, 0.1 * sound.rms(whole[0][end:end + RATE // 2]))
            self.assertIn("voices", where)
            self.assertIn("last", where)


class Hands(unittest.TestCase):
    """The same songs with hands on the Device: knobs that turn fast, on notes that sound, up to 27 keys, and another sound for them."""

    @staticmethod
    def hands(name, ms, seed=1):
        """Script lines at their time, none after `ms`: a knob every 10 ms, a key every 60 on average, PRESETS now and then."""
        pick = random.Random(f"{name} {seed}")
        lines, down, seq = [], {}, 0
        for at in range(0, ms, 10):
            control, (binding, low, high) = pick.choice(list(TURNED.items()))
            lines.append((at, sysex(protocol.bundle(SESSION, 64 + seq % 64, protocol.knob(binding, control, pick.uniform(low, high))))))
            seq += 1
            for key in [k for k, until in down.items() if until <= at]:
                lines.append((at + 3, f"key {key} up"))
                del down[key]
            key = pick.randrange(27)
            if pick.random() < 1 / 6 and key not in down and at < ms - 700:
                lines.append((at + 5, f"key {key} down"))
                down[key] = at + pick.choice((30, 100, 300, 600))
            if pick.random() < 1 / 100:
                lines.append((at + 7, f"turn PRESET {pick.choice((-1, 1))} 1"))
        return lines

    def test_nothing_costs_more_than_planned_and_none_hangs(self):
        def one(key):
            (name, cores), seed = key
            ms = round(1000 * seconds(name))
            # (the reverb may go on for as long as it lasts: the voices must have gone, the tail of a cymbal too)
            (left, right), out = play(name, cores, f"_hands_{seed}", ms + 3100, turned=True, during=[*self.hands(name, ms, seed), (ms + 3000, "load")])
            return key, max(map(abs, left + right)), loads(out), work(out)
        with ThreadPoolExecutor(4) as pool:
            for (song, seed), peak, (most, rest), (longest, late, dropped) in pool.map(one, [(k, seed) for k in LOST for seed in (1, 15, 20)]):
                with self.subTest(song, seed=seed):
                    self.assertLessEqual(max(most), CEILING)
                    self.assertGreater(most[0], 0.9 * CEILING, "and it is dense")
                    self.assertLessEqual(longest, CEILING + 700)
                    self.assertEqual((late, dropped), (0, 0))
                    self.assertLess(peak, 1)
                    self.assertLessEqual(max(rest), ALWAYS + sum(COSTS[c] for c in ("DELAY", "DELAY_MOVE", "REVERB")), "every voice has ended")


FILTERED = {"lpf": 1200, "lpenv": 1}
SENT = {"delay": 0.4, "room": 0.4}
FILTER_FX = {**FILTERED, **SENT, "hpf": 200}
# How many held notes fit: with nothing else, and with delay, reverb and five drums that sound together, on two cores and on one. The
# first six rows are those of the site's Reference page ("How many notes at once"), the others the table of spippoli/strudelino#30
MOST = {
    "sawtooth": ({"sound": "sawtooth"}, (44, 30), (39, 13)),
    "supersaw": ({"sound": "supersaw"}, (14, 8), (10, 3)),
    "fm": ({"sound": "fm", "fm": 2}, (36, 18), (24, 8)),
    "sawtooth, lpf": ({"sound": "sawtooth", **FILTERED}, (14, 7), (9, 3)),
    "supersaw, lpf": ({"sound": "supersaw", **FILTERED}, (5, 4), (4, 2)),
    "fm, lpf": ({"sound": "fm", "fm": 2, **FILTERED}, (12, 6), (8, 2)),
    "saws, sends and hpf": ({"sound": "sawtooth", **FILTER_FX}, None, (9, 3)),
    "saws, every effect": ({"sound": "sawtooth", **FILTER_FX, "bpf": 900, "distort": 0.8}, None, (6, 2)),
    "supersaw mono, sends and hpf": ({"sound": "supersaw", "spread": 0, **FILTER_FX}, None, (5, 1)),
    "supersaw stereo, sends and hpf": ({"sound": "supersaw", **FILTER_FX}, None, (3, 1)),
}


def on_the_page():
    """The table of the Reference page, as MOST has it."""
    text = (Path(__file__).parents[2] / "site/pages/reference.md").read_text().split("### How many notes at once\n")[1]
    rows = [line.strip("|").split("|") for line in text.splitlines() if line.startswith("|")][2:]
    found = {}
    for name, *cells in rows[:next(k for k, row in enumerate(rows + [[""]]) if len(row) != 5)]:
        two, two_full, one, one_full = (int(re.match(r"\s*(\d+)", cell)[1]) for cell in cells)
        found[name.strip().lower().replace("`", "").replace(" with ", ", ")] = (two, one), (two_full, one_full)
    return found


class HowMany(unittest.TestCase):
    DRUMS = [note(400, 0, 0, 0.5, sound=s, part=0, room=0.1) for s in ("bd", "sd", "cp", "oh", "cr")]

    def fit(self, name, controls, n, cores, full):
        notes = [note(k, 40 + k % 24, 0.6, 0.02, **{**controls, **(SENT if full else {})}) for k in range(n)]
        _, out = record(f"most_{name.replace(' ', '_')}_{cores}_{full}", notes + (self.DRUMS if full else []), 600, (f"cores {cores}",))
        return "held" not in [t[3] for t in taken_in(out)]

    def test_the_reference_page_says_these_numbers(self):
        self.assertEqual(on_the_page(), {name: (alone, beside) for name, (_, alone, beside) in list(MOST.items())[:6]})

    def test_so_many_notes_fit_as_the_reference_page_says(self):
        for name, (controls, alone, beside) in MOST.items():
            for full, both in enumerate((alone, beside)):
                for cores, most in zip((2, 1), both or ()):
                    with self.subTest(name, cores=cores, full=full):
                        n = most
                        while n < 48 and self.fit(name, controls, n + 1, cores, full):
                            n += 1
                        while n and not self.fit(name, controls, n, cores, full):
                            n -= 1
                        self.assertEqual(n, most)


class OnlyVoices(unittest.TestCase):
    """A hit on the left goes to both effects, and a crowd on the right to none: all that is left on the left are echoes."""
    HIT = [note(0, 57, 0.05, 0.3, sound="sawtooth", pan=0, delay=0.7, delaytime=0.13, delayfeedback=0.8, room=0.6, roomsize=4)]
    CROWD = [note(150 + 6 * k, 40 + k % 30, 0.7, 0.03, part=1 + k % 4, pan=1, sound="supersaw", lpf=1500, spread=0) for k in range(60)]

    def left(self, name, notes, *before, **more):
        (left, _), out = record(f"echoes_{name}", notes, 1200, before, **more)
        return left, out

    def test_the_echoes_are_the_same_whatever_gives_way(self):
        alone, _ = self.left("alone", self.HIT, "cores 2")
        self.assertGreater(sound.rms(alone[RATE // 2:]), 0.0005)
        for name, before, during in (("budget", ("cores 2",), ()), ("one_core", ("cores 1",), ()),
                                     ("slow", ("cores 2",), ((400, "slow 150"),)), ("slow_one", ("cores 1",), ((400, "slow 150"),)),
                                     ("fails", ("cores 2",), ((500, "core2 fault 9"),)), ("refuses", ("cores 2",), ((500, "core2 misread_last"),))):
            with self.subTest(name):
                x, out = self.left(name, self.HIT + self.CROWD, *before, during=during, end=("work", "cores_now"))
                self.assertTrue(taken_in(out))
                if name.startswith("slow"):
                    self.assertGreater(work(out)[2], 0)
                if name in ("fails", "refuses"):
                    self.assertIn("cores 1", out)
                self.assertLess(apart((alone,), (x,)), 8 * LSB)

    def test_a_drum_that_has_just_started_stays_while_a_released_note_can_go(self):
        tails = [note(5 * k, 45 + 5 * k, 0.05, 0.05, part=1 + k % 4, pan=1, sound="sawtooth", lpf=1500, release=1.5) for k in range(5)]
        for wave in ("bd", "sd", "cp", "oh"):
            drum = note(290, 0, 0, 0.8, part=0, sound=wave, pan=0)
            whole, _ = self.left(f"drum_{wave}", [*tails, drum], "cores 1", "ceiling 100000", "guard 0")
            x, out = self.left(f"drum_{wave}_slow", [*tails, drum], "cores 1", during=((300, "slow 190"),), end=("work",))
            with self.subTest(wave):
                self.assertGreater(work(out)[2], 0)
                self.assertLess(apart((whole,), (x,)), 8 * LSB)


if __name__ == "__main__":
    unittest.main()
