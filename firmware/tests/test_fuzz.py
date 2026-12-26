# SPDX-License-Identifier: GPL-3.0-or-later
"""fuzz (protocol/protocol.md, section 8) in the simulator: that it takes a Part's notes together and no other Part's, how the
Part follows its latest note, the volume it keeps, the older clip of the low-pass before it, and that nothing about it
clicks. Its aliasing and noise are measured on the reference sounds, in test_sound.py."""
import cmath
import functools
import math
import unittest

import limits
import protocol
import sound
from protocol import bundle, example
from test_distort import FULL, NOTE_MS, TICKS, harmonics, level, step
from test_link import SESSION
from test_notes import BUILD, LOWEST, RATE, START_MS, a, run

START = NOTE_MS * TICKS                            # the notes' Device time
TURN = 256                                         # samples that a change takes
LATER = 200                                        # ms after START at which something changes, in many tests
AT = RATE * LATER // 1000
STEADY = {"drift": 0, "attack": 0.001, "decay": 0.001, "sustain": 1, "release": 0.01}
LOW = {"sound": "triangle"}                        # with no jumps of its own: a click would stand out
LEAST = 0.001                                      # the lightest, near enough: 0 is none
AMOUNTS = (LEAST, 0.1, 0.25, 0.5, 0.75, 1)
KEPT = 3                                           # dB: how far apart they may be


def note(pitch, duration, gain=0.8, ms=0, **controls):
    return protocol.note(START + ms * TICKS, pitch, duration, gain, **{**STEADY, **controls})


def play_stereo(name, records, ms, during=(), stereo=0):
    """Plays the records, whose notes start at 500 ms or later. Returns both channels in 24 bits, from there on. during:
    (ms, script line) pairs."""
    path = (BUILD / "sim" / "fuzz" / f"{name}.wav").resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    end = NOTE_MS + ms
    bundles = [(START_MS + k, bundle(SESSION, k, *records[4 * k:4 * k + 4])) for k in range((len(records) + 3) // 4)]
    run(f"fuzz_{name}", bundles, end, before=[f"stereo {stereo}", f"record24 {path}", "master 4096"],
        during=[*during, (end, "record stop")])
    left, right, rate = sound.read_stereo(path)
    assert rate == RATE
    return left[RATE * NOTE_MS // 1000:], right[RATE * NOTE_MS // 1000:]


def play(name, records, ms, **more):
    left, right = play_stereo(name, records, ms, **more)
    assert left == right
    return left


def steady(name, *notes, **more):
    """A stretch of held notes, sound.WINDOW samples from 0.2 s on. notes: (pitch, gain, controls)."""
    return play(name, [note(p, 1.2, gain, **controls) for p, gain, controls in notes], 1000, **more)[AT:AT + sound.WINDOW]


def apart(x, y):
    return max(abs(p - q) for p, q in zip(x, y))


class WholePart(unittest.TestCase):
    def test_the_notes_of_a_part_grind_together(self):
        chord = [(p, 0.8, {"sound": "sine", "fuzz": 0.5}) for p in (57, 64)]
        x = steady("chord", *chord)
        alone = [steady(f"chord_{p}", n) for n in chord for p in n[:1]]
        # the two sines make tones that neither has: the first is a fifth below the first note, near 110 Hz
        tone = lambda y: abs(sound.tone(y, RATE, 2 * a(57) - a(64)))
        self.assertGreater(tone(x), 0.01)
        self.assertLess(max(map(tone, alone)), 0.0005)

    def test_other_parts_do_not_change_by_one_bit(self):
        # the fuzz comes, changes and goes on Part 2, on the left, while Part 1 plays on the right
        other = [note(45, 0.5, 0.5, pan=1, lpf=900, lpq=6), note(57, 0.3, 0.4, 100, pan=1, sound="supersaw", distort=1),
                 note(40, 0.2, 0.5, 333, pan=1, sound="pulse", lpf=2000)]
        fuzzes = ({"fuzz": 1}, {"fuzz": 0.2}, {}, {"fuzz": 0.7}, {}, {"fuzz": 1})
        # (the same notes on Part 2, so that every note has the same voice, and the sums the same rounding)
        mine = lambda *each: [note(33, 0.3, 0.8, k * 50, part=2, pan=0, **f) for k, f in enumerate(each)]
        for stereo in (0, 1):
            with self.subTest(stereo=stereo):
                without, beside = (play_stereo(f"{name}_{stereo}", [*other, *notes], 700, stereo=stereo)
                                   for name, notes in (("without", mine(*[{}] * 6)), ("beside", mine(*fuzzes))))
                self.assertGreater(sound.peak(without[1]), 0.05)
                self.assertNotEqual(beside[0], without[0])
                self.assertEqual(beside[1], without[1])

    def test_two_parts_with_a_fuzz_each_have_their_own(self):
        one, two = note(45, 0.4, pan=0, fuzz=0.9), note(52, 0.3, 0.5, 30, part=2, pan=1, fuzz=0.1)
        both = play_stereo("two", [one, two], 600)
        self.assertEqual(both[0], play_stereo("two_1", [one], 600)[0])
        self.assertLess(apart(both[1], play_stereo("two_2", [two], 600)[1]), 1e-6)

    def test_part_of_the_lows_goes_around_it(self):
        # two sines: a hard clip would leave little of the low one under a louder high one
        x = steady("lows", (28, 0.4, {"sound": "sine", "fuzz": 1}), (69, 1, {"sound": "sine", "fuzz": 1}))
        low, high = harmonics(x, 28, 1)[0], harmonics(x, 69, 1)[0]
        self.assertGreater(low / high, 0.15)

    def test_a_louder_note_is_saturated_more(self):
        third = {g: (lambda h: h[1] / h[0])(harmonics(steady(f"gain_{g}", (45, g, {"sound": "sine", "fuzz": LEAST})), 45, 1, 3))
                 for g in (0.05, 0.3, 1)}
        self.assertLess(third[0.05], 0.02)
        self.assertGreater(third[1], 2 * third[0.3])

    def test_a_supersaw_goes_in_as_in_mono(self):
        x = [note(45, 0.5, sound="supersaw", fuzz=0.5, lpf=2000, spread=1)]
        self.assertEqual(play("wide", x, 700, stereo=1), play("narrow", x, 700, stereo=0))


class LatestNote(unittest.TestCase):
    """The Part follows its latest note, and its notes that still sound follow the Part."""

    def test_a_note_without_fuzz_turns_it_off(self):
        plain = lambda **c: [note(45, 0.6, 0.3), note(52, 0.3, 0.3, LATER, pan=0.2, **c)]
        clean = play_stereo("off_clean", plain(), 700)
        x = play_stereo("off", [note(45, 0.6, 0.3, fuzz=0.8), *plain()[1:]], 700)
        self.assertGreater(apart(x[0][:AT], clean[0][:AT]), 0.05, "the first note had it")
        for side in (0, 1):
            self.assertEqual(x[side][AT + TURN + 100:], clean[side][AT + TURN + 100:], "then neither has, to the bit")

    def test_a_fuzz_of_0_is_none(self):
        # by itself, with the low-pass that has two clips, and after a note with fuzz
        for name, before in (("alone", []), ("after", [note(45, 0.6, 0.3, fuzz=0.8)])):
            with self.subTest(name):
                zero, none = (play_stereo(f"zero_{name}_{k}", [*before, note(52, 0.3, 0.5, LATER, lpf=900, lpq=6, pan=0.2, **c)], 700)
                              for k, c in enumerate(({"fuzz": 0}, {})))
                self.assertTrue(zero == none, "not the same to the bit")

    def test_a_note_with_fuzz_takes_in_those_that_sound(self):
        both = [note(45, 0.6, 0.5, fuzz=0.6), note(52, 0.3, 0.5, LATER, fuzz=0.6)]
        x = play("on", [note(45, 0.6, 0.5), both[1]], 700)
        self.assertEqual(x[:AT - 100], play("on_clean", [note(45, 0.6, 0.5)], 700)[:AT - 100])
        self.assertLess(apart(x[AT + 4000:], play("on_both", both, 700)[AT + 4000:]), 1e-4)

    def test_after_a_silence_a_change_is_whole_from_the_first_sample(self):
        for name, first, second in (("on", {}, {"fuzz": 0.8}), ("off", {"fuzz": 0.8}, {}), ("other", {"fuzz": 1, "pan": 0}, {"fuzz": 0.1})):
            with self.subTest(name):
                later = note(45, 0.2, ms=LATER, **second)
                x = play_stereo(f"rest_{name}", [note(45, 0.1, **first), later], 500)
                alone = play_stereo(f"rest_{name}_alone", [later], 500)
                self.assertEqual([side[AT - 1000:] for side in x], [side[AT - 1000:] for side in alone])

    def test_notes_all_with_the_same_fuzz_change_nothing_for_each_other_but_the_sum(self):
        # a silent note that comes in the middle asks for the same
        held = note(33, 0.6, fuzz=0.7)
        self.assertEqual(play("same", [held, note(60, 0.1, 0, LATER, fuzz=0.7)], 700), play("same_alone", [held], 700))

    def test_pan_and_postgain_are_the_latest_notes(self):
        first = lambda **c: note(45, 0.6, fuzz=0.5, **c)
        plain = play("pan_none", [first()], 700)
        for pan, gain in ((0, 1), (0.3, 1), (0.5, 0.5), (1, 0.25)):
            with self.subTest(pan=pan, postgain=gain):
                want = [[gain * law(pan * math.pi / 2) * v for v in plain] for law in (math.cos, math.sin)]
                alone = play_stereo(f"pan_{pan}", [first(pan=pan, postgain=gain)], 700)
                moved = play_stereo(f"pan_to_{pan}", [first(pan=0.9), note(60, 0.1, 0, LATER, fuzz=0.5, pan=pan, postgain=gain)], 700)
                for side in (0, 1):
                    self.assertLess(apart(alone[side], want[side]), 2e-5)
                    self.assertLess(apart(moved[side][AT + 2 * TURN:], want[side][AT + 2 * TURN:]), 2e-5)

    def test_of_the_notes_that_start_together_the_last_one_sent_decides(self):
        for name, order in (("left", (1, 0)), ("right", (0, 1))):
            with self.subTest(name):
                chord = [note(p, 0.3, 0.4, fuzz=0.5, pan=pan) for p, pan in zip((45, 52), order)]
                left, right = map(sound.rms, play_stereo(f"together_{name}", chord, 400))
                self.assertGreater(*((left, 100 * right) if name == "left" else (right, 100 * left)))


class Volume(unittest.TestCase):
    """A held note at the default gain stays about as loud over the whole range."""

    def spread(self, name, *notes):
        found = [level(steady(f"{name}_{x}", *((p, g, {**c, "fuzz": x}) for p, g, c in notes))) for x in AMOUNTS]
        plain = level(steady(f"{name}_none", *notes))
        print(f"\nlevel over fuzz 0 to 1, {name}: {max(found) - min(found):.1f} dB apart, {min(found) - plain:+.1f} to "
              f"{max(found) - plain:+.1f} dB against none", end="")
        return max(found) - min(found)

    def test_the_pitched_sounds(self):
        for wave in ("sawtooth", "triangle", "square", "pulse", "sine"):
            with self.subTest(wave):
                self.assertLess(self.spread(wave, (45, 0.8, {"sound": wave})), KEPT)
        # detuned so that it beats fast: any stretch then has the level of the whole
        self.assertLess(self.spread("supersaw", (45, 0.8, {"sound": "supersaw", "detune": 2})), KEPT)

    def test_low_and_high(self):
        for pitch in (28, 76):
            with self.subTest(pitch):
                self.assertLess(self.spread(f"note_{pitch}", (pitch, 0.8, {})), KEPT)

    def test_after_the_low_passes_and_the_distortion(self):
        for name, controls in (("default", {"lpf": 1500, "lpq": 8}), ("ladder", {"lpf": 900, "lpq": 16, "ftype": 1}),
                               ("distort", {"distort": 2})):
            with self.subTest(name):
                self.assertLess(self.spread(name, (45, 0.8, controls)), KEPT)

    def test_a_chord(self):
        self.assertLess(self.spread("chord", *((p, 0.4, {"lpf": 3000}) for p in (45, 52, 57, 64))), KEPT)

    def test_whatever_the_controls_the_sound_stays_within_bounds(self):
        most = {"fuzz": 1, "distort": 127.99, "lpf": 440, "lpq": 63.99}
        for name, notes in (("one", [note(45, 0.5, 4, **most)]), ("eight", [note(40 + 3 * k, 0.5, 4, sound="supersaw", **most) for k in range(8)]),
                            ("noise", [note(45, 0.5, 4, sound="white", fuzz=1)])):
            with self.subTest(name):
                x = play(f"most_{name}", notes, 700, during=[(100, "guard 0"), (100, "ceiling 100000")])
                self.assertLess(sound.peak(x), 0.6)
                self.assertGreater(sound.peak(x), 0.05)
                self.assertEqual(max(map(abs, x[RATE * 6 // 10:])), 0, "it ends")

    def test_a_note_without_gain_is_silent(self):
        self.assertEqual(sound.peak(play("no_gain", [note(45, 0.3, 0, fuzz=1)], 400)), 0)


class OldClip(unittest.TestCase):
    """What the default low-pass, wide open, makes of a sine: the curve of its clips. Seen through a fuzz so weakly fed that it
    only colours the sound: its own filters, worked out here, are taken away."""

    DRIVE, PITCH, N = 1.76, 57, 4096               # (at lpq 0)

    @staticmethod
    def through_the_fuzz(freq, gain=3 * 0.56, lows=0.44):
        z = cmath.exp(-2j * math.pi * freq / (2 * RATE))
        pole = lambda k: k / (1 - (1 - k) * z)
        low = pole(0.0078)
        average, still = (1 + z) / 2, 1 - pole(0.00142)
        return abs(gain * (1 - 0.8 * low) * pole(0.3926) * average * still * pole(0.34) ** 2 + lows * low * low)

    def curve(self, clips, *numbers):
        y = [clips(1.18 * self.DRIVE * math.sin(2 * math.pi * i / self.N)) for i in range(self.N)]
        return [abs(sum(v * cmath.exp(-2j * math.pi * k * i / self.N) for i, v in enumerate(y))) for k in numbers]

    @staticmethod
    def old(x):
        a = x if x > 0 else -x / 0.8
        y = a if a <= 0.5 else 0.5 + (a - 0.5) / (1 + 2 * (a - 0.5))
        y = min(3, 1.5 * y) if x > 0 else max(-3, -1.5 * 0.8 * y)
        return y * (27 + y * y) / (27 + 9 * y * y)

    @staticmethod
    def new(x):
        soft = lambda v: v / math.sqrt(1 + v * v)
        return soft(1.5 * 0.9 * (soft(1.1319 * x - 0.1118) + 0.1111))

    def ratios(self, name, **controls):
        """The 2nd to 5th harmonics against the first."""
        h = harmonics(steady(name, (self.PITCH, 0.01 if "fuzz" in controls else 0.8, {"sound": "sine", "lpf": 20000, "lpq": 0, **controls})),
                      self.PITCH, 1, 2, 3, 4, 5)
        if "fuzz" in controls:
            h = [v / self.through_the_fuzz(n * a(self.PITCH)) for n, v in enumerate(h, 1)]
        return [v / h[0] for v in h[1:]]

    def off(self, got, clips):
        first, *want = self.curve(clips, 1, 2, 3, 4, 5)
        return max(abs(g - w / first) for g, w in zip(got, want))

    def test_a_note_with_fuzz_has_the_old_one(self):
        # (that the others have the new one, to the bit, is what the approved renders say)
        found = self.ratios("clip_old", fuzz=LEAST)
        self.assertLess(self.off(found, self.old), 0.003)
        self.assertGreater(self.off(found, self.new), 0.009)

    def test_it_is_driven_as_hard_up_to_an_lpq_of_3(self):
        # the default low-pass is driven less with more resonance: without a fuzz already from 0
        third = lambda lpq, **c: self.ratios(f"drive_{lpq}_{len(c)}", lpq=lpq, **c)[1]
        self.assertLess(abs(third(3, fuzz=LEAST) - third(0, fuzz=LEAST)), 0.01)
        self.assertLess(third(3), 0.8 * third(0))
        self.assertLess(third(14, fuzz=LEAST), 0.5 * third(0, fuzz=LEAST))

    def test_the_ladder_has_only_one(self):
        h = [self.ratios(f"clip_ladder_{k}", ftype=1, drive=0, **c) for k, c in enumerate(({}, {"fuzz": LEAST}))]
        self.assertLess(max(abs(p - q) for p, q in zip(*h)), 0.004)


class NoClicks(unittest.TestCase):
    """Notes so low that the wave hardly moves by itself: a click would stand out."""

    def own(self, name, *notes):
        x = play(f"own_{name}", list(notes), 1000)
        return step(x, RATE // 5, RATE * 9 // 10)

    def test_turning_it_on_and_off_and_changing_it_under_a_held_note(self):
        # a silent note asks for it, at several places of the wave
        for name, was, then in (("on", {}, {"fuzz": 1}), ("off", {"fuzz": 1}, {}), ("more", {"fuzz": LEAST}, {"fuzz": 1}),
                                ("less", {"fuzz": 1}, {"fuzz": LEAST}), ("softer", {"fuzz": 0.5}, {"fuzz": 0.5, "postgain": 0})):
            most = max(self.own(f"{name}_{k}", note(LOWEST, 1.2, **LOW, **c)) for k, c in enumerate((was, then)))
            for ms in (200, 217, 231, 244):
                with self.subTest(name, ms=ms):
                    x = play(f"turn_{name}_{ms}", [note(LOWEST, 0.8, **LOW, **was), note(60, 0.01, 0, ms, **then)], 700)
                    at = RATE * ms // 1000
                    # (the wave's own, and from one side to the other over the turn, at its steepest)
                    self.assertLess(step(x, at - 300, at + TURN + 300), most + 2 * 1.5 * FULL / TURN)

    def test_on_and_off_from_note_to_note(self):
        # each note begins as the one before is released
        each = (None, 1, None, LEAST, 0.5, 0, 1, 1)
        notes = [note(LOWEST, 0.1, ms=100 * k, attack=0.005, **LOW, **({} if f is None else {"fuzz": f})) for k, f in enumerate(each)]
        x = play("on_off", notes, 1000)
        alone = [play(f"on_off_{f}", [note(LOWEST, 0.1, attack=0.005, **LOW, **({} if f is None else {"fuzz": f}))], 300) for f in (None, LEAST, 0.5, 1)]
        # (what one note has, and the quickest that the one before may go, as at a note's end)
        self.assertLess(step(x, 0, len(x)), max(step(y, 0, len(y)) for y in alone) + 1.5 * FULL / 55)

    def test_a_note_ends_without_a_step(self):
        for fuzz in (LEAST, 0.5, 1):
            own = self.own(f"end_{fuzz}", note(LOWEST, 1.2, 1, fuzz=fuzz, **LOW))
            for ms in (300, 330, 355):             # at several places of its cycle
                with self.subTest(fuzz, ms=ms):
                    x = play(f"end_{fuzz}_{ms}", [note(LOWEST, ms / 1000, 1, fuzz=fuzz, **LOW)], 500)
                    last = max(i for i, v in enumerate(x) if v)
                    self.assertGreater(max(map(abs, x[last - 2000:last - 1000])), 0.1 * FULL, "it was loud")
                    # (the quickest it may go: from full to silent over an eighth of its release, 55 samples)
                    self.assertLess(step(x, last - 600, last + 2), max(own, 1.5 * FULL / 55))

    def test_a_release_a_panic_and_a_voice_that_another_note_takes(self):
        # at the pitch of a bass: a sum that falls at once crosses the middle, and the fuzz makes an edge of it, as it
        # does twice in every cycle. It must not be steeper
        own = self.own("taken", *(note(33, 1.2, 0.8, fuzz=0.8, **LOW) for _ in range(8)))
        stop = "sysex " + " ".join(f"{b:02X}" for b in bundle(SESSION, 9, protocol.release()))
        held = [note(33, 1, 0.8, fuzz=0.8, **LOW) for _ in range(8)]
        for name, more, during in (("release", [], [(NOTE_MS + 300, stop)]), ("panic", [], [(NOTE_MS + 300, "panic")]),
                                   ("taken", [note(33, 0.2, 0, 300, fuzz=0.8)], [(100, "ceiling 3570")])):   # (for eight of them)
            with self.subTest(name):
                x = play(name, [*held, *more], 600, during=during)
                self.assertLess(step(x, RATE // 4, len(x)), 1.2 * own)
                if name != "taken":
                    self.assertEqual(max(map(abs, x[RATE * 400 // 1000:])), 0)

    def test_zipper_noise_with_its_controls_jumping_every_10_ms(self):
        # a sine too quiet for the fuzz to give it highs
        held = note(33, 1.2, 0.02, sound="sine", fuzz=LEAST)
        stretch = lambda x: tuple(side[AT:AT + sound.WINDOW] for side in x)
        still = stretch(play_stereo("still", [held], 1100))
        jumps = {"fuzz": (LEAST, 0.1), "pan": (0.2, 0.8), "postgain": (0.5, 1)}
        for name, pair in jumps.items():
            with self.subTest(name):
                silent = [note(33, 0.001, 0, 150 + 10 * k, **{"fuzz": LEAST, name: pair[k % 2]}) for k in range(40)]
                x = stretch(play_stereo(f"zipper_{name}", [held, *silent], 1100))
                found = sound.zipper(x, still, RATE, limits.ZIPPER)
                print(f"\nzipper noise, {name} under a fuzz: {found:.0f} dB", end="")
                self.assertGreater(sound.difference(x, still, RATE), -40, "the change is heard")
                self.assertLess(found, limits.ZIPPER)


class Examples(unittest.TestCase):
    """The notes of protocol/examples.json that carry it, on this test's page."""

    def test_they_play_as_the_same_note_written_here(self):
        names = [name for name, _, meaning in protocol.examples("to device", "bundle") for r in meaning["records"][:1]
                 if "fuzz" in r.get("controls", {})]
        self.assertGreaterEqual(len(names), 2)
        for name in names:
            frame, meaning = example(name)
            n = meaning["records"][0]
            length = 3 + (frame[8] << 7 | frame[9])
            record = [*frame[7:11], *protocol.u14(START), *frame[13:7 + length]]
            mine = functools.partial(protocol.note, START, n["pitch"], n["duration"], sound=n["sound"], part=n["part"])
            with self.subTest(name):
                got = play_stereo("example", [record], 500)
                self.assertEqual(got, play_stereo("example_mine", [mine(**n["controls"], follow=protocol.follows(n))], 500))
                self.assertGreater(sound.peak(got[0]), 0.01)
                bare = {k: v for k, v in n["controls"].items() if k != "fuzz"}
                self.assertNotEqual(got, play_stereo("example_plain", [mine(**bare)], 500), "it has a fuzz")


if __name__ == "__main__":
    unittest.main()
