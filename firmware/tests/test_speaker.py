# SPDX-License-Identifier: GPL-3.0-or-later
"""The FM-1's own speaker plays the left side only: with nothing in the jack both sides go there (speaker.c)."""
import unittest

import sound
from test_budget import BUILD, note, record

RATE = 44100


class Speaker(unittest.TestCase):
    def outputs(self, name, notes, ms=700, before=(), during=()):
        """What the output, the USB recording and the app's own render play: (left, right) each, from the same moment. MASTER is
        at its highest, as the recording is taken before it."""
        app, _ = record(name, notes, ms, ("master 4096", "wav out.wav", "usb_rec usb.wav", *before), during=during, end=("usb_recstop", "wavstop"))
        found = [app]
        for file in ("out.wav", "usb.wav"):
            left, right, _ = sound.read_stereo(BUILD / "sim" / "budget" / name / file)
            start = len(left) - len(app[0])
            found.append((left[start:], right[start:]))
        return found

    def test_what_is_panned_right_is_heard_with_nothing_plugged(self):
        notes = [note(0, 57, 0.5, 0.3, sound="sawtooth", pan=1)]
        (_, right), out, usb = self.outputs("speaker_right", notes)
        self.assertGreater(sound.rms(right), 0.005)
        for side in out:
            self.assertAlmostEqual(sound.rms(side) / sound.rms(right), 0.5, delta=0.01)
        self.assertLess(sound.rms(usb[0]), 1e-4, "the USB recording stays in stereo")
        self.assertAlmostEqual(sound.rms(usb[1]) / sound.rms(right), 1, delta=0.01)

    def test_what_is_the_same_on_both_sides_keeps_its_level(self):
        app, out, usb = self.outputs("speaker_same", [note(0, 57, 0.5, 0.3, sound="sawtooth")])
        for both in (out, usb):
            for side, was in zip(both, app):
                self.assertLess(max(abs(a - b) for a, b in zip(side, was)), 2 / 32768)

    def test_with_a_plug_in_the_output_is_in_stereo(self):
        app, out, _ = self.outputs("speaker_plug", [note(0, 57, 0.5, 0.3, sound="sawtooth", pan=1)], before=("jack in",))
        for side, was in zip(out, app):
            self.assertLess(max(abs(a - b) for a, b in zip(side, was)), 2 / 32768)

    def test_a_plug_while_it_plays_makes_no_click(self):
        notes = [note(0, 45, 1.0, 0.3, sound="sine", pan=1)]
        (_, right), (left, out), _ = self.outputs("speaker_change", notes, 1000, during=((400, "jack in"), (700, "jack out")))
        step = max(abs(a - b) for a, b in zip(right, right[1:]))
        for side in (left, out):
            self.assertLess(max(abs(a - b) for a, b in zip(side, side[1:])), 1.3 * step)
        at = lambda ms: slice(ms * RATE // 1000, (ms + 100) * RATE // 1000)
        self.assertLess(sound.rms(left[at(500)]), 1e-4)
        self.assertGreater(sound.rms(left[at(200)]), 0.4 * sound.rms(right[at(200)]))
        self.assertGreater(sound.rms(left[at(800)]), 0.4 * sound.rms(right[at(800)]))


if __name__ == "__main__":
    unittest.main()
