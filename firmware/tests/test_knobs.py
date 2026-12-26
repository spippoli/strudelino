# SPDX-License-Identifier: GPL-3.0-or-later
"""The knob record (protocol/protocol.md, section 7) in the simulator: every control that it moves on a note that sounds or
waits, that the note goes where the next one begins, without zipper noise, and that the budget counts what a knob can turn on.
The cutoff has more tests of its own in test_lowpass.py."""
import functools
import unittest

import limits
import protocol
import sound
import test_budget as budget
from protocol import bundle, example, knob
from test_link import SESSION, sysex
from test_notes import BUILD, RATE, START_MS, counted, run

NOTE_MS = 500                                      # when the notes start: Device time 2000
START = 4 * NOTE_MS
STEADY = {"drift": 0, "attack": 0.001, "decay": 0.001, "sustain": 1, "release": 0.01}
SINE = {"sound": "sine"}
LADDER = {**SINE, "lpf": 400, "ftype": 1}
FM = {"sound": "fm", "fmh": 1}

# Each control: two values that a knob jumps between, and the rest of the note
MOVED = {
    "gain": (0.2, 0.8, SINE), "velocity": (0.2, 0.8, SINE), "postgain": (0.2, 0.8, SINE), "pan": (0.1, 0.9, SINE),
    "lpf": (100, 1600, SINE), "lpq": (0, 20, {**SINE, "lpf": 100}), "drive": (0, 2, {**LADDER, "gain": 0.1}),
    "lpenv": (0, 4, {**SINE, "lpf": 60, "lpattack": 0.001, "lpdecay": 0.001, "lpsustain": 1, "lprelease": 0.01}),
    "hpf": (20, 200, SINE), "hpq": (0, 20, {**SINE, "hpf": 60}), "bpf": (50, 400, SINE), "bpq": (0.1, 8, {**SINE, "bpf": 100}),
    "penv": (0, 12, {**SINE, "pattack": 0.001, "pdecay": 20}), "vib": (0, 8, SINE), "vibmod": (0, 2, {**SINE, "vib": 6}),
    "detune": (1, 3, {"sound": "supersaw", "unison": 5}), "spread": (0, 1, {"sound": "supersaw", "unison": 5}),
    "pw": (0, 0.8, {"sound": "pulse"}), "drift": (0, 40, SINE), "fm": (0, 1, FM), "fmh": (1, 2, {**FM, "fm": 0.5}),
    "distort": (0, 1, {**SINE, "gain": 0.3}), "distortvol": (0.3, 1, {**SINE, "distort": 0, "gain": 0.1}),
    "shape": (0, 0.5, {**SINE, "gain": 0.3}), "fuzz": (0, 0.2, {**SINE, "gain": 0.02}), "delay": (0, 1, {**SINE, "delaytime": 0.02, "delayfeedback": 0}), "room": (0, 1, {**SINE, "roomsize": 0.1}),
}
BRIGHT = ("detune", "spread", "pw")                # with highs of their own
FREE = ("penv", "vib", "vibmod", "detune", "fmh", "drift")           # what the knob moves leaves its phase elsewhere: only the spectrum agrees


def play(name, records, ms=1000, sent=(), stereo=1, before=(), during=()):
    """Plays the records from Device time 2000, and `sent`, (ms, records) pairs. Returns both channels in 24 bits, from the
    notes' start, which is known to a millisecond, the counters and what the script says."""
    path = (BUILD / "sim" / "knobs" / f"{name}.wav").resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    bundles = [(at, bundle(SESSION, k, *r)) for k, (at, r) in enumerate([(START_MS, records), *sent])]
    end = NOTE_MS + ms
    said, counters = run(f"knobs_{name}", bundles, end, before=[f"stereo {stereo}", f"record24 {path}", "master 4096", *before],
                         during=[*during, (end, "record stop")])
    left, right, rate = sound.read_stereo(path)
    assert rate == RATE
    first = RATE * NOTE_MS // 1000
    return (left[first:], right[first:]), counted(counters)


def turned(name, control, value, follow=0, ms=1000, moves=(), **controls):
    """A note whose control follows Binding 0, and the knob's records: (ms after its start, value) pairs."""
    n = protocol.note(START, 33, 2, **{**STEADY, **controls, control: value}, follow={control: follow})
    x, counters = play(name, [n], ms, [(NOTE_MS + at, [knob(0, control, v)]) for at, v in moves])
    assert counters == {}, counters
    return x


def stretch(x, first=RATE // 4, length=sound.WINDOW):
    return tuple(side[first:first + length] for side in x)


class EveryControl(unittest.TestCase):
    def test_the_list_is_that_of_the_protocol(self):
        self.assertEqual(sorted([*MOVED, "delaytime", "delayfeedback", "roomsize"]), sorted(protocol.MOVED))

    def test_a_held_note_goes_where_the_next_one_begins(self):
        for control, (low, high, rest) in MOVED.items():
            for start, end in ((low, high), (high, low)):
                with self.subTest(control, start=start, end=end):
                    late = functools.partial(stretch, first=RATE * 8 // 10)   # (what rang at the turn is over)
                    wanted = late(turned(f"at_{control}_{end}", control, end, ms=1700, **rest))
                    before = late(turned(f"at_{control}_{start}", control, start, ms=1700, **rest))
                    x = late(turned(f"to_{control}_{end}", control, start, ms=1700, moves=[(100, end)], **rest))
                    if control != "drift":         # (each wanders in its own way)
                        self.assertGreater(sound.difference(before, wanted, RATE), -40, "the two values are not the same sound")
                    if control not in FREE:
                        self.assertLess(sound.difference(x, wanted, RATE), -60)
                        continue
                    for mine, its in zip(x, wanted):
                        for one, other in zip(sound.octaves(mine, RATE, 40), sound.octaves(its, RATE, 40)):
                            if other > max(sound.octaves(its, RATE, 40)) - 50:
                                # (the sawtooths of a supersaw beat at other moments)
                                self.assertLess(abs(one - other), 6 if control == "detune" else 2)

    def test_a_waiting_note_takes_the_value_and_plays_as_one_that_came_with_it(self):
        for control, (low, high, rest) in MOVED.items():
            for start, end in ((low, high), (high, low)):
                with self.subTest(control, start=start, end=end):
                    self.assertEqual(turned(f"waits_{control}", control, start, moves=[(-200, end)], ms=300, **rest),
                                     turned(f"came_{control}", control, end, ms=300, **rest))

    def test_the_knob_of_another_binding_changes_nothing(self):
        for control, (low, high, rest) in MOVED.items():
            with self.subTest(control):
                self.assertEqual(turned(f"other_{control}", control, low, 1, 300, [(100, high)], **rest),
                                 turned(f"none_{control}", control, low, 1, 300, **rest))

    def test_zipper_noise_with_each_control_jumping_every_10_ms(self):
        for control, (low, high, rest) in MOVED.items():
            still = [stretch(turned(f"still_{control}_{v}", control, v, **rest)) for v in (low, high)]
            x = stretch(turned(f"zipper_{control}", control, low, moves=[(150 + 10 * k, (high, low)[k % 2]) for k in range(80)], **rest))
            with self.subTest(control):
                self.assertGreater(sound.difference(x, still[0], RATE), -40, "the knob is heard")
                if control in BRIGHT:              # (its highs are no louder than those of the louder of the two)
                    self.assertLess(sound.above(x, 2000, RATE), max(sound.above(s, 2000, RATE) for s in still) + 1)
                    continue
                found = sound.zipper(x, still[0], RATE, limits.ZIPPER)
                print(f"\nzipper noise, {control}: {found:.0f} dB", end="")
                self.assertLess(found, limits.ZIPPER)


class Effects(unittest.TestCase):
    """The delay and the reverb of the whole Device follow the knob of the latest note that uses them, also after it has ended."""

    NOTE = {**STEADY, "sound": "triangle"}

    def effect(self, name, controls, follow, moves=(), notes=()):
        n = protocol.note(START, 57, 0.05, **{**self.NOTE, **controls}, follow=follow)
        return play(name, [n, *notes], 1500, [(NOTE_MS + at, [knob(*k)]) for at, k in moves])

    def test_after_the_note_has_ended(self):
        for control, start, end, send in (("delaytime", 0.4, 0.25, {"delay": 1}), ("delayfeedback", 0.2, 0.9, {"delay": 1, "delaytime": 0.2}),
                                          ("roomsize", 6, 0.3, {"room": 1})):
            with self.subTest(control):
                still, _ = self.effect(f"still_{control}", {**send, control: start}, {control: 3})
                x, counters = self.effect(f"moved_{control}", {**send, control: start}, {control: 3}, [(150, (3, control, end))])
                other, _ = self.effect(f"other_{control}", {**send, control: start}, {control: 3}, [(150, (4, control, end))])
                self.assertEqual(counters, {})
                self.assertEqual(other, still)
                self.assertGreater(sound.difference(stretch(x), stretch(still), RATE), -20)

    def test_a_later_note_without_the_binding_takes_them_away(self):
        later = protocol.note(START + 400, 57, 0.05, **self.NOTE, delay=0.5, delaytime=0.4)
        still, _ = self.effect("later_still", {"delay": 1, "delaytime": 0.4}, {"delaytime": 3}, notes=[later])
        x, _ = self.effect("later", {"delay": 1, "delaytime": 0.4}, {"delaytime": 3}, [(200, (3, "delaytime", 0.1))], [later])
        self.assertEqual(x, still)


class Notes(unittest.TestCase):
    def test_all_the_notes_of_a_chord_move(self):
        # more than can move in one block, on one core and on both
        chord = lambda gain: [protocol.note(START, 40 + k, 1.5, gain, sound="sine", **STEADY, follow={"gain": 5}) for k in range(24)]
        bundles = lambda notes, *more: [(START_MS + k, notes[6 * k:6 * k + 6]) for k in range(1, 4)] + list(more)
        moved, still = chord(0.02), chord(0.05)
        for cores in (1, 2):
            with self.subTest(cores=cores):
                before = [f"cores {cores}"]
                x, counters = play(f"chord_{cores}", moved[:6], 1000, bundles(moved, (NOTE_MS + 100, [knob(5, "gain", 0.05)])), before=before)
                y, _ = play(f"chord_still_{cores}", still[:6], 1000, bundles(still), before=before)
                self.assertEqual(counters, {})
                self.assertLess(sound.difference(stretch(x), stretch(y), RATE), -80)

    def test_a_note_follows_as_many_knobs_as_it_has_controls(self):
        rest = {**STEADY, "sound": "sawtooth", "lpf": 500, "pan": 0.2, "gain": 0.3, "distort": 0, "hpf": 100}
        ends = {"lpf": 2000, "pan": 0.7, "gain": 0.6, "distort": 0.5, "hpf": 300}
        follow = {name: k for k, name in enumerate(ends)}
        x, _ = play("many", [protocol.note(START, 45, 1.5, **rest, follow=follow)], 1000,
                    [(NOTE_MS + 100, [knob(follow[name], name, v) for name, v in ends.items()])])
        y, _ = play("many_still", [protocol.note(START, 45, 1.5, **{**rest, **ends}, follow=follow)], 1000)
        self.assertLess(sound.difference(stretch(x), stretch(y), RATE), -60)

    def test_velocity_is_multiplied_into_the_gain(self):
        x, _ = play("velocity", [protocol.note(START, 45, 0.3, 0.8, **STEADY, velocity=0.5)], 400)
        y, _ = play("gain", [protocol.note(START, 45, 0.3, 0.4, **STEADY)], 400)
        self.assertLess(sound.difference(stretch(x, 1000, 8192), stretch(y, 1000, 8192), RATE), -60)

    def test_a_drum_that_has_been_struck_plays_on_and_a_waiting_one_changes(self):
        hits = lambda first, second: [protocol.note(START + t, 0, 0, part=0, sound="oh", gain=g, follow={"gain": 2})
                                      for t, g in ((0, first), (1600, second))]
        x, _ = play("drums", hits(0.8, 0.8), 800, [(NOTE_MS + 50, [knob(2, "gain", 0.3)])])
        y, _ = play("drums_still", hits(0.8, 0.3), 800)
        self.assertEqual(x, y)

    def test_a_release_and_a_knob_at_once(self):
        n = protocol.note(START, 45, 1.5, 0.5, **STEADY, follow={"gain": 0})
        x, counters = play("release", [n], 600, [(NOTE_MS + 200, [protocol.release(), knob(0, "gain", 0.8)])])
        self.assertEqual(counters, {})
        self.assertEqual(max(map(abs, x[0][RATE * 300 // 1000:])), 0)

    def test_the_knobs_of_the_examples(self):
        for frame, meaning in (example("KNOB 1 moved the slider of Binding 0, which feeds lpf"), example("KNOB 2 moved the slider of Binding 1, which feeds velocity")):
            record = meaning["records"][0]
            self.assertEqual(knob(record["binding"], record["control"], record["value"]), list(frame[7:14]))


class Budget(unittest.TestCase):
    """What a knob can turn on is paid for from the start: turning it takes no note away, and never passes the ceiling."""

    TURNED = {"fuzz": (0, 1, {}), "room": (0, 1, {}), "delay": (0, 1, {}), "hpf": (20, 200, {}), "bpf": (20, 400, {}), "penv": (0, 12, {}),
              "lpenv": (0, 3, {"lpf": 800}), "vib": (0, 5, {}), "spread": (0, 1, {"sound": "supersaw"})}

    def chord(self, control, turning, cores):
        """Many more notes than fit: what is left when the knob begins to turn, the voices taken after, and the most that each core had."""
        low, high, rest = self.TURNED[control]
        notes = [budget.note(0, 40 + k, 1, 0.1, **{"sound": "sawtooth", **rest, control: low}, follow={control: 0}) for k in range(44)]
        turns = [(300 + 10 * k, sysex(bundle(SESSION, k, knob(0, control, (high, low)[k % 2])))) for k in range(30 if turning else 0)]
        x, out = budget.record(f"knob_{control}_{turning}_{cores}", notes, 700, [f"cores {cores}", "guard 0"],
                               during=[(250, "taken"), (251, "load"), *turns])
        before, after = out.split("load ", 1)
        return x, len(budget.taken_in(before)), budget.taken_in(after), budget.loads(out)

    def test_what_is_turned_on_fits_and_takes_nobody(self):
        for control in self.TURNED:
            for cores in (1, 2):
                with self.subTest(control, cores=cores):
                    x, taken, more, loads = self.chord(control, True, cores)
                    self.assertGreater(taken, 0, "the budget is full")
                    self.assertEqual(more, [])
                    self.assertLessEqual(max(map(max, loads)), budget.CEILING)
                    still, _, _, rest = self.chord(control, False, cores)
                    self.assertGreater(sound.difference(x, still, RATE), -40, "the knob is heard")


if __name__ == "__main__":
    unittest.main()
