# SPDX-License-Identifier: GPL-3.0-or-later
"""The whole sounds of the site's Reference page (whole.json, from "Sounds to start from") on the Device as it is, with its budget: they
play complete. How they sound is in test_sound.py."""
import unittest
from concurrent.futures import ThreadPoolExecutor

from reference_sounds import FIRST, OUT, WHOLE, render, whole_phrase


def lost(name):
    """What the budget took from a whole sound while it played once: (how many voices still held, late blocks, dropped voices)."""
    seconds = WHOLE[name]["seconds"]
    log = render(OUT / "whole" / f"{name}.wav", whole_phrase(WHOLE[name]["notes"], seconds), {}, FIRST + seconds + 0.1, budget=("cores 2",),
                 end=("taken", "work")).with_suffix(".log").read_text().splitlines()
    taken = [line.split()[-1] for line in log if line.startswith("taken")]
    assert len(taken) < 1024, "the simulator keeps no more: some are missing"
    late, dropped = next(line.split()[2:] for line in log if line.startswith("work"))
    return taken.count("held"), int(late), int(dropped)


class Whole(unittest.TestCase):
    def test_no_held_note_gives_way_on_two_cores(self):
        self.assertEqual(len(WHOLE), 17)
        with ThreadPoolExecutor(4) as pool:
            for name, found in zip(WHOLE, pool.map(lost, WHOLE)):
                with self.subTest(name):
                    self.assertEqual(found, (0, 0, 0))


if __name__ == "__main__":
    unittest.main()
