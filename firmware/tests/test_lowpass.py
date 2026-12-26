# SPDX-License-Identifier: GPL-3.0-or-later
"""The two low-pass filters (protocol/protocol.md, sections 7 and 8) in the simulator, the default one and the ladder: their
slope, resonance and envelope against Strudel's, the ladder's drive, the knob record, and how they behave when everything is
at its extreme. Their aliasing and noise are measured on the reference sounds, in test_sound.py."""
import functools
import math
import unittest

import limits
import protocol
import sound
from protocol import bundle, example, knob
from test_link import SESSION
from test_notes import BUILD, RATE, START_MS, a, counted, run

TOP = 20000                                        # Hz: Strudel's highest cutoff
LADDER = {"ftype": 1}
NOTE_MS = 500                                      # when the notes start: Device time 2000
note = functools.partial(protocol.note, 2000, drift=0, attack=0.001, decay=0.001, sustain=1, release=0.01)


def play(name, records, ms, sent=()):
    """Plays the records from Device time 2000, and `sent`, (ms, records) pairs. Returns the left channel in 24 bits, from
    the notes' start, which is known to a millisecond, and the counters."""
    path = (BUILD / "sim" / "lowpass" / f"{name}.wav").resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    bundles = [(at, bundle(SESSION, k, *r)) for k, (at, r) in enumerate([(START_MS, records), *sent])]
    end = NOTE_MS + ms
    _, counters = run(f"lowpass_{name}", bundles, end, before=[f"record24 {path}", "master 4096"], during=[(end, "record stop")])
    left, right, rate = sound.read_stereo(path)
    assert rate == RATE and left == right
    return left[RATE * NOTE_MS // 1000:], counters


def steady(name, pitch, **controls):
    """A stretch of a held note, sound.WINDOW samples from 0.2 s on."""
    x, _ = play(name, [note(pitch, 1.2, 1, **controls)], 1000)
    return x[RATE // 5:RATE // 5 + sound.WINDOW]


def level(x):
    return 20 * math.log10(sound.rms(x))


def harmonics(x, pitch, *numbers):
    """The level of these harmonics, in dB."""
    return [20 * math.log10(abs(sound.tone(x, RATE, n * a(pitch)))) for n in numbers]


def second_order(f, cutoff, q):
    """How much a 12 dB low-pass lets through, in dB, with the resonance as Web Audio and so Strudel take it: lpq dB at
    the cutoff."""
    s = 1j * f / cutoff
    return -20 * math.log10(abs(s * s + s * 10 ** (-q / 20) + 1))


class Filter(unittest.TestCase):
    def test_without_lpf_a_note_does_not_go_through_it(self):
        plain, _ = play("none", [note(45, 0.4, 1)], 600)
        others, _ = play("no_lpf", [note(45, 0.4, 1, lpq=20, lpenv=4, lpattack=0.1, lpdecay=0.1, lpsustain=0.5,
                                         lprelease=0.1)], 600)
        self.assertGreater(sound.rms(plain), 0.05)
        self.assertEqual(plain, others)

    def test_it_falls_by_12_db_an_octave_from_its_cutoff(self):
        # a sine, which the clip leaves alone once it is weak, one to four octaves above the cutoff
        for pitch in (69, 93):
            levels = [level(steady(f"slope_{pitch}_{k}", pitch, sound="sine", lpf=a(pitch) / 2 ** k, lpq=0)) for k in (2, 3, 4)]
            for upper, lower in zip(levels, levels[1:]):
                with self.subTest(pitch):
                    self.assertLess(abs(upper - lower - 12), 0.8)

    def test_lpq_raises_the_cutoff_as_in_strudel_over_its_usual_range(self):
        # the harmonic at the cutoff, against the first one, with lpq from 0 to 20
        for pitch, n in ((33, 8), (45, 10), (45, 30), (57, 20)):
            rises = {}
            for q in (0, 5, 10, 15, 20):
                first, at_cutoff = harmonics(steady(f"lpq_{pitch}_{n}_{q}", pitch, lpf=n * a(pitch), lpq=q), pitch, 1, n)
                rises[q] = at_cutoff - first
            with self.subTest(pitch, harmonic=n):
                values = list(rises.values())
                self.assertEqual(values, sorted(values))
                for q, rise in rises.items():
                    strudel = 20 * math.log10(1 / n) + second_order(n, n, q) - second_order(1, n, q)
                    self.assertLess(abs(rise - strudel), 10, f"lpq {q}")
                self.assertLess(abs(rises[20] - rises[0] - 20), 5)

    def test_the_resonance_is_at_the_cutoff_also_on_high_ones(self):
        # white noise through a strong resonance: its loudest place
        for cutoff in (200, 1000, 5000, 9000):
            x = steady(f"tuned_{cutoff}", 60, sound="white", lpf=cutoff, lpq=30)
            spectrum = sound.spectra(x, x)[0]
            near = [(i * RATE / sound.WINDOW, e) for i, e in enumerate(spectrum) if 0.7 < i * RATE / sound.WINDOW / cutoff < 1.4]
            centre = sum(f * e for f, e in near) / sum(e for _, e in near)
            with self.subTest(cutoff):
                self.assertLess(abs(12 * math.log2(centre / cutoff)), 0.7, f"{centre:.0f} Hz")

    def test_an_open_filter_is_as_loud_as_none(self):
        for q in (0, 1, 6, 12, 20, 40):
            with self.subTest(q):
                self.assertLess(abs(level(steady(f"open_{q}", 45, lpf=8000, lpq=q)) - level(steady("open", 45))), 3)

    def test_the_highest_cutoff_is_20_khz(self):
        top = steady("top", 57, lpf=TOP)
        self.assertEqual(steady("above", 57, lpf=20480), top)
        # the same for the envelope, which stays at its top here: 5 kHz and 8 octaves are 20 kHz
        x = steady("envelope_top", 57, lpf=5000, lpenv=8, lpattack=0.001, lpdecay=0.001, lpsustain=1, lprelease=0.01)
        self.assertLess(sound.difference((x, x), (top, top), RATE), -80)


class Ladder(unittest.TestCase):
    """The second filter, against the first one and against Strudel's ladder."""

    SHAPE = range(1, 31)                           # the harmonics that its character is read from

    def shape(self, x, pitch):
        """The harmonics' levels, from the loudest one."""
        found = harmonics(x, pitch, *self.SHAPE)
        return [h - max(found) for h in found]

    def test_ftype_0_is_the_default_filter_and_so_is_a_number_the_device_does_not_know(self):
        controls = {"lpf": 900, "lpq": 6, "drive": 3}
        default = steady("ladder_none", 45, **controls)
        for ftype in (0, 2, 9):
            self.assertEqual(steady(f"ladder_{ftype}", 45, **controls, ftype=ftype), default)
        self.assertNotEqual(steady("ladder_1", 45, **controls, ftype=1), default)

    def test_it_falls_by_24_db_an_octave_from_its_cutoff(self):
        for pitch in (69, 93):
            levels = [harmonics(steady(f"ladder_slope_{pitch}_{k}", pitch, sound="sine", lpf=a(pitch) / 2 ** k, lpq=0, drive=0,
                                       **LADDER), pitch, 1)[0] for k in (2, 3, 4)]
            for upper, lower in zip(levels, levels[1:]):
                with self.subTest(pitch):
                    self.assertLess(abs(upper - lower - 24), 1.5)

    # What follows is about the filter while nothing clips. A loud wave clips all the time, which weakens the resonance: a
    # very narrow pulse clips for an instant, and then the filter rings by itself.
    def pulses(self, name, cutoff, q, pitch=21):
        return steady(f"ladder_{name}", pitch, sound="pulse", pw=1, lpf=cutoff, lpq=q, drive=0, **LADDER)

    def test_the_resonance_is_at_the_cutoff_also_on_high_ones(self):
        for cutoff in (200, 1000, 5000, 9000):
            x = self.pulses(f"tuned_{cutoff}", cutoff, 40, pitch=0)
            first = max(range(round(RATE / a(0))), key=lambda i: abs(x[i])) + RATE // 500
            found = sound.pitch(x[first:first + max(400, 12 * RATE // cutoff)], RATE, cutoff)
            with self.subTest(cutoff):
                self.assertLess(abs(12 * math.log2(found / cutoff)), 0.3, f"{found:.0f} Hz")

    def test_lpq_is_the_feedback_of_strudels_ladder(self):
        # the harmonic at the cutoff against a low one, and against the same at lpq 0: four poles with 0.13 lpq of feedback
        rises = {}
        for q in (0, 5, 10, 20, 28):
            low, at_cutoff = harmonics(self.pulses(f"q_{q}", 36 * a(21), q), 21, 4, 36)
            rises[q] = at_cutoff - low
        for q, rise in rises.items():
            four_poles = lambda x, q=q: -20 * math.log10(abs((1 + 1j * x) ** 4 + 0.13 * q))
            wanted = four_poles(1) - four_poles(1 / 9) - four_poles(1, 0) + four_poles(1 / 9, 0)
            with self.subTest(lpq=q):              # (a strong resonance clips a little by itself)
                self.assertLess(abs(rise - rises[0] - wanted), 1.5 if q <= 20 else 5, f"{rise - rises[0]:.1f}, not {wanted:.1f} dB")

    def test_an_open_ladder_is_as_loud_as_no_filter(self):
        for wave in ("sawtooth", "sine", "pulse"):
            plain = level(steady(f"ladder_{wave}", 45, sound=wave))
            for q in (0, 1, 6, 12, 20, 28, 40):
                with self.subTest(wave, lpq=q):
                    self.assertLess(abs(level(steady(f"ladder_open_{wave}_{q}", 45, sound=wave, lpf=8000, lpq=q, **LADDER)) - plain), 3)

    def test_the_drive_changes_the_character_more_than_the_volume(self):
        for q in (1, 14, 28):
            sounds = [steady(f"ladder_drive_{q}_{d}", 33, lpf=800, lpq=q, drive=d, **LADDER) for d in (0, 0.69, 2, 4)]
            levels = [level(x) for x in sounds]
            shapes = [self.shape(x, 33) for x in sounds]
            with self.subTest(lpq=q):
                self.assertLess(max(levels) - min(levels), 3, "dB")
                for low, high in zip(shapes, shapes[1:]):
                    self.assertGreater(max(abs(p - r) for p, r in zip(low, high)), 3, "dB: another sound")

    def test_without_drive_it_is_strudels_default(self):
        without, default = (steady(f"ladder_drive_{k}", 45, lpf=900, **LADDER, **drive)
                            for k, drive in enumerate(({}, {"drive": 0.69})))
        self.assertLess(sound.difference((without, without), (default, default), RATE), -50)   # (0.69 travels in 1/128)


class Supersaw(unittest.TestCase):
    """A supersaw goes through one filter in mono, and in stereo through one for each side."""

    FILTER = {"lpf": 900, "lpq": 6, "lpenv": 2}
    CLICK_FREE = 0                                 # a bend that is no click, however smooth the sound around it

    def play(self, name, pitch=57, before=1, after=None, **controls):
        """Both channels in 24 bits, from the note's start. before, and after 400 ms of it: 0 mono, 1 stereo."""
        name = f"{type(self).__name__}_{name}"
        path = (BUILD / "sim" / "lowpass" / f"supersaw_{name}.wav").resolve()
        path.parent.mkdir(parents=True, exist_ok=True)
        x = note(pitch, 1, 1, sound="supersaw", **{**self.FILTER, **controls})
        during = [(NOTE_MS + 400, f"stereo {after}")] if after is not None else []
        run(f"lowpass_supersaw_{name}", [(START_MS, bundle(SESSION, 0, x))], NOTE_MS + 900,
            before=[f"stereo {before}", f"record24 {path}", "master 4096"], during=[*during, (NOTE_MS + 900, "record stop")])
        left, right, _ = sound.read_stereo(path)
        return left[RATE * NOTE_MS // 1000:], right[RATE * NOTE_MS // 1000:]

    def test_each_side_has_its_own_filter(self):
        left, right = self.play("wide", unison=2, detune=4, spread=1)
        for side, pitch in ((left, 59), (right, 55)):   # at spread 1 each side is one sawtooth, 2 semitones from the note
            alone, _ = self.play(f"alone_{pitch}", pitch, unison=1)
            stretch = slice(RATE // 4, RATE // 4 + sound.WINDOW)
            for got, want in zip(harmonics(side[stretch], pitch, 1, 2, 3, 5), harmonics(alone[stretch], pitch, 1, 2, 3, 5)):
                self.assertLess(abs(got - want), 0.1, "dB")

    def test_without_spread_stereo_is_the_same_as_mono(self):
        stereo, mono = (self.play(f"narrow_{k}", before=k, spread=0) for k in (1, 0))
        self.assertEqual(stereo[0], stereo[1])
        self.assertLess(max(abs(p - q) for p, q in zip(stereo[0], mono[0])), 1e-5)

    def test_mono_is_as_loud_as_stereo(self):
        stereo, mono = (self.play(f"loud_{k}", before=k, detune=2) for k in (1, 0))
        levels = [sound.level(*(side[RATE // 10:RATE * 9 // 10] for side in x)) for x in (stereo, mono)]
        self.assertLess(abs(levels[0] - levels[1]), 0.5, "dB")

    def test_a_change_between_mono_and_stereo_while_it_sounds_makes_no_click(self):
        # a smooth, resonant sound, whose own steps are small: a click would stand out in how its slope changes
        controls = {"pitch": 33, "unison": 2, "detune": 0, "spread": 1, "lpf": 200, "lpq": 14, "lpenv": 0, "pan": 0.3}

        def bend(x, first, last):
            return max(abs(x[i - 1] - 2 * x[i] + x[i + 1]) for i in range(first, last))
        still = [self.play(f"still_{k}", before=k, **controls) for k in (0, 1)]
        first, last = RATE * 380 // 1000, RATE * 500 // 1000
        most = max(bend(x, first, last) for sides in still for x in sides)
        for old in (0, 1):
            found = self.play(f"{old}_to_{1 - old}", before=old, after=1 - old, **controls)
            for side in (0, 1):
                with self.subTest(old=old, side=side):
                    self.assertEqual(found[side][:first], still[old][side][:first])
                    self.assertGreater(max(abs(p - q) for p, q in zip(found[side][first:last], still[old][side][first:last])),
                                       0.01, "it changed")
                    self.assertLess(bend(found[side], first, last), max(1.2 * most, self.CLICK_FREE))


class SupersawLadder(Supersaw):
    FILTER = {**Supersaw.FILTER, **LADDER}
    CLICK_FREE = 2.5e-4                            # less than the default filter's own in the same sound, 3e-4


class Extremes(unittest.TestCase):
    """Whatever the controls, the sound stays within bounds, and dies away."""

    name, FILTER = "default", {}
    LOUDEST = 0.75                                 # of full scale: an unfiltered note at gain 1 peaks at 0.3

    def test_the_strongest_resonance_stays_within_bounds(self):
        for wave in ("sawtooth", "square", "white"):
            for cutoff in (20, 110, 440, 3000, 20000):
                with self.subTest(wave, cutoff=cutoff):
                    x, _ = play(f"{self.name}_most_{wave}_{cutoff}", [note(45, 0.8, 1, sound=wave, lpf=cutoff, lpq=63.99, **self.FILTER)], 900)
                    self.assertLess(sound.peak(x), self.LOUDEST)

    def test_the_fastest_envelopes_and_knobs_stay_within_bounds(self):
        fast = dict(self.FILTER, lpq=63.99, lpattack=0.001, lpdecay=0.001, lpsustain=1, lprelease=0.01)
        for env in (-8, 8):
            for wave in ("sawtooth", "white"):
                with self.subTest(wave, lpenv=env):
                    records = [note(33, 0.8, 1, sound=wave, lpf=20, lpenv=env, follow={"lpf": 3}, **fast)]
                    moves = [(NOTE_MS + 10 * k, [knob(3, "lpf", 20 if k % 2 else TOP)]) for k in range(1, 70)]
                    x, _ = play(f"{self.name}_fast_{wave}_{env}", records, 900, moves)
                    self.assertGreater(sound.peak(x), 0.01)
                    self.assertLess(sound.peak(x), self.LOUDEST)

    def test_the_strongest_resonance_dies_away_and_does_not_sing_by_itself(self):
        # a high note far above the cutoff strikes the filter once, as it starts: what rings is the filter alone
        x, _ = play(f"{self.name}_ring", [note(100, 3, 1, sound="sine", lpf=600, lpq=50, **self.FILTER)], 2900)
        least = 2 / (1 << 23)                      # two steps of 24 bits: below them only the rounding is left
        ring = [max(least, abs(sound.tone(x[i:i + RATE // 5], RATE, 600))) for i in (round(s * RATE) for s in (0.1, 1, 2, 2.6))]
        self.assertEqual(ring, sorted(ring, reverse=True))
        self.assertLess(ring[-1], ring[0] / 3)


class ExtremesLadder(Extremes):
    name, FILTER = "ladder", {**LADDER, "drive": 0}

    def test_the_strongest_resonance_dies_away_and_does_not_sing_by_itself(self):
        # a very narrow pulse every 122 ms: between two of them what rings is the filter alone
        x, _ = play(f"{self.name}_ring", [note(0, 3, 1, sound="pulse", pw=1, lpf=600, lpq=50, **self.FILTER)], 1000)
        period, span = round(RATE / a(0)), RATE // 50
        first = max(range(RATE // 2, RATE // 2 + period), key=lambda i: abs(x[i])) + RATE // 200
        ring = [abs(sound.tone(x[i:i + span], RATE, 600)) for i in range(first, first + 4 * span, span)]
        self.assertGreater(ring[0], 0.001)
        self.assertEqual(ring, sorted(ring, reverse=True))
        self.assertLess(ring[-1], ring[0] / 3)


class ExtremesLadderDriven(ExtremesLadder):
    name, FILTER = "driven", {**LADDER, "drive": 127.99}
    test_the_strongest_resonance_dies_away_and_does_not_sing_by_itself = None   # it clips all the time, and never rings


class Envelope(unittest.TestCase):
    """The cutoff while a note sounds, read from how much of a high sine comes through."""

    name, FILTER = "default", {}
    PITCH = 100                                    # 2637 Hz: every cutoff below is under it

    @classmethod
    def level(cls, x):                             # the sine's alone: the ladder's clip also moves its middle off 0
        return harmonics(x, cls.PITCH, 1)[0]

    @classmethod
    def setUpClass(cls):
        cutoffs = [60 * 2 ** (k / 2) for k in range(12)]        # 60 to 2715 Hz
        cls.scale = [(cls.level(steady(f"{cls.name}_scale_{c:.0f}", cls.PITCH, sound="sine", lpf=c, **cls.FILTER)), math.log2(c)) for c in cutoffs]

    def cutoff(self, x, at):
        """The cutoff `at` seconds into the note, in Hz, from 5 ms around it."""
        middle, half = round(at * RATE), RATE // 400
        found = self.level(x[middle - half:middle + half])
        for (low, c), (high, d) in zip(self.scale, self.scale[1:]):
            if found <= high:
                break
        return 2 ** (c + (d - c) * (found - low) / (high - low))

    def check(self, name, wanted, duration=1.0, release=0.01, **controls):
        """wanted: {seconds: the cutoff in Hz}."""
        record = note(self.PITCH, duration, 1, sound="sine", **{**self.FILTER, **controls, "release": release})
        x, _ = play(f"{self.name}_{name}", [record], round(1000 * (duration + release)) + 50)
        for at, hz in wanted.items():
            with self.subTest(name, at=at):
                self.assertLess(abs(12 * math.log2(self.cutoff(x, at) / hz)), 1.5, f"{self.cutoff(x, at):.0f}, not {hz:.0f} Hz")

    def test_it_rises_falls_and_stays_in_straight_lines_of_octaves(self):
        # 100 Hz and 4 octaves: 1600 Hz at the top. The sustain is a level between the two, in Hz
        held = 100 + 0.5 * 1500
        self.check("adsr", {0.1: 200, 0.2: 400, 0.3: 800, 0.4: 1600, 0.5: math.sqrt(1600 * held), 0.6: held, 0.9: held},
                   lpf=100, lpenv=4, lpattack=0.4, lpdecay=0.2, lpsustain=0.5, lprelease=0.1)

    def test_a_negative_one_runs_backwards(self):
        # it starts 3 octaves up, falls to the cutoff, and goes back
        held = 1600 + 0.25 * (200 - 1600)
        self.check("backwards", {0.02: 1600 / 2 ** 0.2, 0.15: 1600 / 2 ** 1.5, 0.3: 200, 0.6: held, 0.9: held},
                   lpf=200, lpenv=-3, lpattack=0.3, lpdecay=0.2, lpsustain=0.25, lprelease=0.1)

    def test_a_note_shorter_than_its_attack_or_decay_ends_where_strudels_does(self):
        # Strudel's line then reaches, at the end of the note, the place that a line straight in Hz would have there
        end = 100 + 0.5 * 1500
        self.check("short_attack", {0.1: math.sqrt(100 * end), 0.195: end}, duration=0.2, lpf=100, lpenv=4, lpattack=0.4,
                   lpdecay=0.1, lpsustain=1, lprelease=0.1)
        end = 1600 - 0.5 * 1500
        self.check("short_decay", {0.1: math.sqrt(1600 * end), 0.195: end}, duration=0.2, lpf=100, lpenv=4, lpattack=0.001,
                   lpdecay=0.4, lpsustain=0, lprelease=0.1)

    def test_the_release_goes_back_to_the_start_while_the_note_fades(self):
        # against the same note whose filter stays: the cutoff cannot be read from the level of a note that fades
        controls = dict(self.FILTER, sound="sine", lpf=100, lpenv=4, lpattack=0.001, lpdecay=0.001, lpsustain=1, release=1)
        moving, still = (play(f"{self.name}_release_{r}", [note(self.PITCH, 0.2, 1, **controls, lprelease=r)], 900)[0] for r in (0.4, 30))
        lost = lambda at: self.level(moving[round(at * RATE):][:441]) - self.level(still[round(at * RATE):][:441])
        self.assertLess(abs(lost(0.19)), 0.1)
        fall = self.level(steady(f"{self.name}_scale_1600", self.PITCH, sound="sine", lpf=1600, **self.FILTER)) - self.scale[0][0]
        self.assertLess(lost(0.4), -10)
        self.assertLess(lost(0.62), -30)
        self.assertGreater(lost(0.62), -fall)

    def test_acidenv(self):
        # what acidenv(x), of https://github.com/switchangel/strudel-scripts, asks for. Its sustain is a fifth of the way,
        # in Hz, from 100 Hz to a top of 9 x octaves above, which at x = 1 is past 20 kHz: 8 octaves, the protocol's
        # most, are too
        for x, top in ((0, 100), (0.25, 475.7), (0.5, 2262.7), (0.75, 10763.5), (1, TOP)):
            asked = dict(self.FILTER, lpq=2, lpattack=0.001, lpdecay=0.12, lpsustain=0.2, lprelease=0.01)
            for pitch in (33, 57):
                with self.subTest(x, pitch=pitch):
                    held = steady(f"{self.name}_acid_{x}_{pitch}", pitch, lpf=100, lpenv=9 * x, **asked)
                    still = steady(f"{self.name}_acid_still_{x}_{pitch}", pitch, lpf=100 + 0.2 * (top - 100), lpq=2, **self.FILTER)
                    self.assertLess(sound.difference((held, held), (still, still), RATE), -45)

    def test_acidenv_opens_more_with_more_x(self):
        # the first 30 ms of a sawtooth: its harmonics above 1 kHz against x
        highs = []
        for x in (0, 0.25, 0.5, 0.75, 1):
            y, _ = play(f"{self.name}_acid_open_{x}", [note(33, 0.1, 1, lpf=100, lpenv=9 * x, lpq=2, lpattack=0.001, lpdecay=0.12,
                                                lpsustain=0.2, lprelease=0.01, **self.FILTER)], 150)
            highs.append(sum(10 ** (h / 10) for h in harmonics(y[RATE // 100:RATE // 25], 33, *range(20, 90))))
        for less, more in zip(highs, highs[1:]):
            self.assertGreater(more, less)


class EnvelopeLadder(Envelope):
    name, FILTER = "ladder", LADDER


class Knob(unittest.TestCase):
    """The knob record moves the cutoff of the notes that follow its Binding."""

    name, FILTER = "default", {}

    def held(self, name, moves, follow=0, q=1, cutoff=400):
        """A low sine whose cutoff the knob moves, (ms, Hz) pairs from the note's start: both channels, 0.25 s on."""
        records = [note(33, 1.2, 1, sound="sine", lpf=cutoff, lpq=q, **self.FILTER, **({} if follow is None else {"follow": {"lpf": follow}}))]
        x, counters = play(f"{self.name}_{name}", records, 1100, [(NOTE_MS + ms, [knob(0, "lpf", hz)]) for ms, hz in moves])
        self.assertEqual(counted(counters), {})
        x = x[RATE // 4:RATE // 4 + sound.WINDOW]
        return x, x

    def test_zipper_noise_with_the_cutoff_jumping_every_10_ms(self):
        paths = {
            "over 4 octaves in steps of 1/8": lambda k: 400 * 2 ** (4 * (1 - abs(k / 32 % 2 - 1))),
            "4 octaves at a time": lambda k: (100, 1600)[k % 2],
        }
        for q in (1, 14, 40):
            still = self.held(f"still_{q}", [], q=q)
            for name, path in paths.items():
                moving = self.held(f"moving_{q}_{path(0)}", [(150 + 10 * k, path(k)) for k in range(90)], q=q)
                found = sound.zipper(moving, still, RATE, limits.ZIPPER)
                with self.subTest(name, lpq=q):
                    print(f"\nzipper noise, {self.name} filter, lpq {q}, {name}: {found:.0f} dB", end="")
                    self.assertGreater(sound.difference(moving, still, RATE), -40, "the knob is heard")
                    self.assertLess(found, limits.ZIPPER)

    def test_a_held_note_reaches_the_new_value_and_one_without_the_binding_does_not_move(self):
        wanted, first = self.held("at_1000", [], cutoff=1000)[0], self.held("at_400", [])[0]
        apart = lambda x, y: sound.difference((x, x), (y, y), RATE)
        self.assertLess(apart(self.held("moved", [(100, 1000)])[0], wanted), -60)
        self.assertEqual(self.held("another", [(100, 1000)], follow=1)[0], first)
        # (the last bits apart: what goes into the filter is louder before it, or inside it)
        self.assertLess(apart(self.held("unbound", [(100, 1000)], follow=None)[0], first), -110)

    def test_a_waiting_note_takes_the_new_value_and_a_later_note_keeps_its_own(self):
        early = [(-200, 1000)]                     # after the note's bundle, before its time
        still = self.held("at_1000_too", early, cutoff=1000, follow=1)   # (the same record, for another Binding)
        self.assertEqual(self.held("waiting", early)[0], still[0])
        x, _ = play(f"{self.name}_later", [knob(0, "lpf", 1000), note(33, 0.4, 1, lpf=400, follow={"lpf": 0}, **self.FILTER)], 500)
        still, _ = play(f"{self.name}_later_still", [note(33, 0.4, 1, lpf=400, follow={"lpf": 0}, **self.FILTER)], 500)
        self.assertEqual(x, still, "the knob had moved before the note was sent")

    def test_an_envelope_goes_on_from_the_new_cutoff(self):
        controls = dict(self.FILTER, sound="sawtooth", lpenv=2, lpattack=0.001, lpdecay=0.001, lpsustain=1, lprelease=0.01)
        moved, _ = play(f"{self.name}_knob_env", [note(33, 1.2, 1, lpf=200, follow={"lpf": 5}, **controls)], 1000,
                        [(NOTE_MS + 100, [knob(5, "lpf", 500)])])
        still, _ = play(f"{self.name}_knob_env_still", [note(33, 1.2, 1, lpf=2000, **self.FILTER)], 1000)
        x, y = moved[RATE // 2:RATE // 2 + 8192], still[RATE // 2:RATE // 2 + 8192]
        self.assertLess(sound.difference((x, x), (y, y), RATE), -45)

    def test_a_knob_of_another_control_changes_nothing_and_an_unknown_one_is_counted(self):
        plain, _ = play(f"{self.name}_knob_none", [note(33, 0.3, 1, lpf=400, follow={"lpf": 0}, **self.FILTER)], 400)
        known, counters = play(f"{self.name}_knob_other", [note(33, 0.3, 1, lpf=400, follow={"lpf": 0}, **self.FILTER)], 400,
                               [(NOTE_MS + 50, [knob(0, "room", 1)])])
        self.assertEqual((known, counted(counters)), (plain, {}))
        unknown = bytes(example("a knob record for a control of an unknown id is skipped")[0][7:-2])
        _, counters = play(f"{self.name}_knob_unknown", [note(33, 0.3, 1, lpf=400, **self.FILTER)], 400, [(NOTE_MS + 50, [list(unknown)])])
        self.assertEqual(counted(counters), {"skipped": 1})


class KnobLadder(Knob):
    name, FILTER = "ladder", LADDER


class Examples(unittest.TestCase):
    """The notes and the knob of protocol/examples.json that use the filter, on this test's page."""

    def test_the_low_pass_examples_play_as_the_same_note_written_here(self):
        names = [name for name, _, meaning in protocol.examples("to device", "bundle")
                 if any("lpf" in r.get("controls", {}) for r in meaning["records"])]
        self.assertGreaterEqual(len(names), 6)
        for name in names:
            frame, meaning = example(name)
            first = meaning["records"][0]
            length = 3 + (frame[8] << 7 | frame[9])
            record = [*frame[7:10], frame[10], *protocol.u14(2000), *frame[13:7 + length]]
            with self.subTest(name):
                got, _ = play("example", [record], 700)
                mine = protocol.note(2000, first["pitch"], first["duration"], sound=first["sound"], part=first["part"],
                                     follow=protocol.follows(first), **first["controls"])
                self.assertEqual(got, play("example_mine", [mine], 700)[0])
                self.assertGreater(sound.peak(got), 0.01)
                bare = {k: v for k, v in first["controls"].items() if not k.startswith("lp") and k not in ("ftype", "drive")}
                plain, _ = play("example_plain", [protocol.note(2000, first["pitch"], first["duration"], sound=first["sound"],
                                                                part=first["part"], **bare)], 700)
                self.assertNotEqual(got, plain, "it goes through the filter")

    def test_the_knob_of_the_examples_moves_the_bass_line_of_the_examples(self):
        # its note follows Binding 0, and the knob goes from its 800 Hz to 1500
        frame, meaning = example("the bass line of the spec: lpf from a slider, fuzz on the Part, two notes")
        first = meaning["records"][0]
        turned, knob_meaning = example("KNOB 1 moved the slider of Binding 0, which feeds lpf")
        length = 3 + (frame[8] << 7 | frame[9])
        record = [*frame[7:11], *protocol.u14(2000), *frame[13:7 + length]]
        moved, _ = play("bass", [record], 300, [(NOTE_MS - 100, [list(turned[7:-2])])])
        value = knob_meaning["records"][0]["value"]
        still, _ = play("bass_at", [protocol.note(2000, first["pitch"], first["duration"], **{**first["controls"], "lpf": value},
                                                       follow={"lpf": 1})], 300,
                        [(NOTE_MS - 100, [list(turned[7:-2])])])
        self.assertEqual(moved, still)


if __name__ == "__main__":
    unittest.main()
