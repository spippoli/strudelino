# SPDX-License-Identifier: GPL-3.0-or-later
"""distort, distortvol and shape (protocol/protocol.md, section 8) in the simulator: the curve, the volume they keep, their
place in the chain, and that nothing about them clicks. Their aliasing and noise are measured on the reference sounds, in
test_sound.py."""
import functools
import math
import unittest

import protocol
import sound
from protocol import bundle, example
from test_budget import ALWAYS, COSTS, MIX
from test_link import SESSION
from test_notes import BUILD, LOWEST, RATE, START_MS, a, run

NOTE_MS = 500                                      # when the notes start: Device time 2000
TICKS = 4                                          # a millisecond
FULL = 0.25                                        # a sawtooth's peak at gain 1, with MASTER up
AMOUNTS = (0, 0.5, 1, 1.5, 2, 2.5, 3)              # of distort, over which the volume is kept
KEPT = 1.2                                         # dB: how much of it may be lost or gained there
note = functools.partial(protocol.note, 2000, drift=0, attack=0.001, decay=0.001, sustain=1, release=0.01)


def play_stereo(name, records, ms, during=(), stereo=0):
    """Plays the records, whose notes start at 500 ms or later. Returns both channels in 24 bits, from there on. during:
    (ms, script line) pairs."""
    path = (BUILD / "sim" / "distort" / f"{name}.wav").resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    end = NOTE_MS + ms
    bundles = [(START_MS + k, bundle(SESSION, k, *records[4 * k:4 * k + 4])) for k in range((len(records) + 3) // 4)]
    run(f"distort_{name}", bundles, end, before=[f"stereo {stereo}", f"record24 {path}", "master 4096"],
        during=[*during, (end, "record stop")])
    left, right, rate = sound.read_stereo(path)
    assert rate == RATE
    return left[RATE * NOTE_MS // 1000:], right[RATE * NOTE_MS // 1000:]


def play(name, records, ms, **more):
    left, right = play_stereo(name, records, ms, **more)
    assert left == right
    return left


def steady(name, pitch=45, gain=0.8, **controls):
    """A stretch of a held note, sound.WINDOW samples from 0.2 s on."""
    return play(name, [note(pitch, 1.2, gain, **controls)], 1000)[RATE // 5:RATE // 5 + sound.WINDOW]


def level(x):
    """In dB, without what is constant, which is not heard."""
    middle = sum(x) / len(x)
    return 20 * math.log10(sound.rms([v - middle for v in x]))


def harmonics(x, pitch, *numbers):
    return [abs(sound.tone(x, RATE, n * a(pitch))) for n in numbers]


def curve(peak, *numbers):
    """The harmonics of a sine of this peak after x / sqrt(1 + x*x)."""
    n = 4096
    y = [peak * math.sin(2 * math.pi * i / n) for i in range(n)]
    return [abs(sum(v / math.sqrt(1 + v * v) * math.sin(2 * math.pi * k * i / n) for i, v in enumerate(y))) * 2 / n for k in numbers]


def step(x, first, last):
    """The largest step from one sample to the next in x[first:last]."""
    return max(abs(q - p) for p, q in zip(x[first:last - 1], x[first + 1:last]))


class Curve(unittest.TestCase):
    def test_without_distort_and_shape_a_note_does_not_go_through_it(self):
        plain = play("none", [note(45, 0.4, 1)], 600)
        self.assertGreater(sound.rms(plain), 0.05)
        self.assertEqual(play("volume_alone", [note(45, 0.4, 1, distortvol=0.3)], 600), plain)

    def test_its_drive_is_strudels_and_the_gain_comes_before_it(self):
        # the odd harmonics of a sine against its first one: they say how far up the curve it goes
        for distort, gain in ((0, 1), (1, 0.8), (2, 0.2), (2, 0.8), (3, 0.8)):
            with self.subTest(distort=distort, gain=gain):
                got = harmonics(steady(f"curve_{distort}_{gain}", gain=gain, sound="sine", distort=distort), 45, 1, 3, 5)
                want = curve(0.3 * 1.18 * gain * math.exp(distort), 1, 3, 5)
                for g, w in zip(got[1:], want[1:]):
                    self.assertLess(abs(g / got[0] - w / want[0]), 0.004)

    def test_shape_is_the_distort_of_the_same_drive_and_both_multiply(self):
        same = lambda x, y: self.assertLess(sound.difference((x, x), (y, y), RATE), -40)
        for shape in (0, 0.3, 0.6, 0.9):
            with self.subTest(shape):
                drive = (1 + shape) / (1 - shape)
                same(steady(f"shape_{shape}", shape=shape), steady(f"as_shape_{shape}", distort=math.log(drive)))
        same(steady("both", shape=0.5, distort=1), steady("as_both", distort=1 + math.log(3)))

    def test_distortvol_multiplies_the_level_after_it_and_postgain_too(self):
        plain = steady("volume_1", distort=2)
        for name, controls in (("distortvol", {"distortvol": 0.4}), ("postgain", {"postgain": 0.4})):
            with self.subTest(name):
                quieter = steady(f"volume_{name}", distort=2, **controls)
                self.assertLess(max(abs(q - 0.4 * p) for p, q in zip(plain, quieter)), 2e-5)

    def test_pan_comes_after_it(self):
        plain = play("pan_none", [note(45, 0.4, 1, distort=3)], 500)
        left, right = play_stereo("pan", [note(45, 0.4, 1, distort=3, pan=0.2)], 500)
        for side, law in ((left, math.cos), (right, math.sin)):
            self.assertLess(max(abs(q - law(0.1 * math.pi) * p) for p, q in zip(plain, side)), 2e-5)

    def test_it_comes_after_the_low_pass(self):
        # a dark note gets its highs back
        dark = harmonics(steady("dark", lpf=200, lpq=0), 45, 1, 9)
        bright = harmonics(steady("dark_distort", lpf=200, lpq=0, distort=3), 45, 1, 9)
        self.assertGreater(bright[1] / bright[0], 5 * dark[1] / dark[0])

    def test_it_comes_after_the_high_pass_and_the_band_pass(self):
        # a band around the fifth harmonic is close to a sine, which gets a third harmonic of its own
        for name, controls in (("band", {"bpf": 550, "bpq": 10}), ("high_band", {"hpf": 300, "bpf": 550, "bpq": 10})):
            with self.subTest(name):
                clean = harmonics(steady(name, **controls), 45, 5, 15)
                driven = harmonics(steady(f"{name}_distort", distort=3, **controls), 45, 5, 15)
                self.assertGreater(driven[1] / driven[0], 3 * clean[1] / clean[0])

    def test_the_envelope_goes_into_it(self):
        # a note at a quarter of its level clips less, and loses less than that
        for distort, most in ((0, 0.27), (3, 1)):
            whole, quarter = (sound.rms(steady(f"sustain_{s}_{distort}", sound="sine", distort=distort, sustain=s)) for s in (1, 0.25))
            self.assertLess(quarter / whole, most)
        self.assertGreater(quarter / whole, 0.7)

    def test_each_note_has_its_own_so_a_chord_stays_clear(self):
        pitches = (45, 49, 52)
        chord = play("chord", [note(p, 0.5, 0.3, distort=3) for p in pitches], 700)
        alone = [play(f"chord_{p}", [note(p, 0.5, 0.3, distort=3)], 700) for p in pitches]
        self.assertLess(max(abs(c - sum(parts)) for c, *parts in zip(chord, *alone)), 1e-5)

    def test_notes_with_and_without_it_do_not_change_each_other(self):
        clean, dirty = note(45, 0.5, 0.5, pan=0), note(52, 0.4, 0.5, distort=2, pan=1)
        both = play_stereo("mixed", [clean, dirty], 700)
        self.assertEqual(both[0], play_stereo("mixed_clean", [clean], 700)[0])
        self.assertLess(max(abs(p - q) for p, q in zip(both[1], play_stereo("mixed_dirty", [dirty], 700)[1])), 1e-6)


class Volume(unittest.TestCase):
    """A note stays about as loud from distort 0 to 3, and with shape."""

    def off(self, name, gain=0.8, amounts=AMOUNTS, control="distort", **controls):
        plain = level(steady(f"{name}_plain_{gain}", gain=gain, **controls))
        found = {d: level(steady(f"{name}_{control}_{d}_{gain}", gain=gain, **controls, **{control: d})) - plain for d in amounts}
        print(f"\nlevel with {control}, {name}, gain {gain}: {min(found.values()):+.2f} to {max(found.values()):+.2f} dB", end="")
        return found.values()

    def assert_kept(self, found, most=KEPT):
        self.assertLess(max(map(abs, found)), most)

    def test_the_pitched_sounds_at_any_gain(self):
        for wave in ("sawtooth", "triangle", "square", "pulse", "sine"):
            for gain in (0.2, 0.8, 1):
                with self.subTest(wave, gain=gain):
                    self.assert_kept(self.off(wave, gain, sound=wave))

    def test_a_thin_pulse_that_slides_is_as_loud_as_one_that_does_not(self):
        # its level follows the pitch while it slides, and the distortion must know it
        for distort in (0, 2):
            with self.subTest(distort):
                still = steady(f"pulse_still_{distort}", 100, sound="pulse", pw=0.9, distort=distort)
                slides = steady(f"pulse_slides_{distort}", 100, sound="pulse", pw=0.9, distort=distort, vib=5, vibmod=0.01)
                self.assertLess(abs(level(slides) - level(still)), 0.2)

    def test_a_supersaw_in_mono(self):
        # detuned so that it beats fast: any stretch then has the level of the whole
        self.assert_kept(self.off("supersaw", sound="supersaw", detune=2))

    def test_the_noises(self):
        for wave in ("white", "pink", "brown"):
            with self.subTest(wave):
                self.assert_kept(self.off(wave, sound=wave), 2)

    def test_after_both_low_passes(self):
        for name, controls in (("open", {"lpf": 6000}), ("resonant", {"lpf": 1000, "lpq": 8}), ("low", {"lpf": 300}),
                               ("ladder", {"lpf": 900, "lpq": 28, "ftype": 1, "drive": 0.7})):
            with self.subTest(name):
                self.assert_kept(self.off(name, **controls), 2)

    def test_shape(self):
        self.assert_kept(self.off("sawtooth", amounts=(0, 0.2, 0.4, 0.6, 0.8, 0.9), control="shape"))

    def test_a_stereo_supersaw_is_as_loud_as_a_mono_one(self):
        x = note(57, 1.2, 0.8, sound="supersaw", detune=2, spread=0.6, distort=2)
        stretch = slice(RATE // 5, RATE // 5 + sound.WINDOW)
        mono, wide = (sound.level(*(side[stretch] for side in play_stereo(f"supersaw_{k}", [x], 1000, stereo=k))) for k in (0, 1))
        self.assertLess(abs(mono - wide), 1, "dB")


class Extremes(unittest.TestCase):
    def test_whatever_the_controls_the_sound_stays_within_bounds(self):
        most = {"distort": 127.99, "shape": 2, "distortvol": 1}
        for name, controls in (("open", {}), ("resonant", {"lpf": 440, "lpq": 63.99}), ("ladder", {"lpf": 440, "lpq": 63.99, "ftype": 1}),
                               ("narrow", {"sound": "pulse", "pw": 1}), ("noise", {"sound": "white"}), ("pink", {"sound": "pink"})):
            with self.subTest(name):
                x = play(f"most_{name}", [note(45, 0.5, 1, **{**most, **controls})], 700)
                self.assertLess(sound.peak(x), 0.45)
                self.assertGreater(sound.peak(x), 0.001)
                self.assertEqual(max(map(abs, x[RATE * 6 // 10:])), 0, "it ends")

    def test_a_note_without_gain_is_silent(self):
        self.assertEqual(sound.peak(play("no_gain", [note(45, 0.3, 0, distort=3)], 400)), 0)


class NoClicks(unittest.TestCase):
    """Notes so low that the wave hardly moves by itself: a click would stand out. A triangle has no jumps of its own."""

    LOW = {"sound": "triangle"}

    def own(self, distort):
        """The largest step of the held wave itself."""
        x = play(f"own_{distort}", [note(LOWEST, 1.2, 1, distort=distort, **self.LOW)], 1000)
        return step(x, RATE // 5, RATE * 9 // 10)

    def test_a_note_driven_hard_ends_without_a_step(self):
        for distort in (1, 3, 8):
            for ms in (300, 330, 355):             # at several places of its cycle
                with self.subTest(distort, ms=ms):
                    x = play(f"end_{distort}_{ms}", [note(LOWEST, ms / 1000, 1, distort=distort, **self.LOW)], 500)
                    last = max(i for i, v in enumerate(x) if v)
                    self.assertGreater(max(map(abs, x[last - 2000:last - 1000])), 0.1 * FULL, "it was loud")
                    # (the quickest it may go: from full to silent over an eighth of its release, 55 samples)
                    self.assertLess(step(x, last - 600, last + 2), max(self.own(distort), 1.5 * FULL / 55))

    def test_turning_it_on_and_off_from_note_to_note(self):
        # each note begins as the one before is released
        each = (None, 3, None, 1, 0, None, 3, 3)
        notes = [protocol.note(2000 + 400 * k, LOWEST, 0.1, 1, drift=0, attack=0.005, decay=0.001, sustain=1, release=0.01,
                               **self.LOW, **({} if d is None else {"distort": d})) for k, d in enumerate(each)]
        x = play("on_off", notes, 1000)
        alone = [play(f"on_off_{d}", [note(LOWEST, 0.1, 1, **{**self.LOW, **({} if d is None else {"distort": d}), "attack": 0.005})], 300)
                 for d in (None, 0, 1, 3)]
        self.assertLess(step(x, 0, len(x)), 1.2 * max(step(y, 0, len(y)) for y in alone), "no step that one note has not")

    def test_a_voice_that_another_note_takes_fades_out(self):
        for taken, taking in ((3, None), (None, 3), (3, 3)):
            with self.subTest(taken=taken, taking=taking):
                controls = lambda d: {**self.LOW, **({} if d is None else {"distort": d})}
                held = [note(LOWEST, 0.6, 0.1, **controls(taken)) for _ in range(8)]
                ninth = protocol.note(2000 + 300 * TICKS, LOWEST, 0.2, 0.001, drift=0, **controls(taking))
                each = COSTS["VOICE"] + COSTS["TRIANGLE"] + (0 if taken is None else COSTS["DISTORT"] + COSTS["TWICE"] + COSTS["CLIP"])
                full = [(100, f"ceiling {ALWAYS + MIX + 8 * each}")]   # for the eight
                x = play(f"taken_{taken}_{taking}", [*held, ninth], 500, during=full)
                alone = play(f"not_taken_{taken}", held, 500, during=full)
                at = RATE * 300 // 1000
                voice = abs(alone[at + 400]) / 8
                gone = 3 if taking and not taken else 1    # (a distorted note needs the room of more plain ones)
                self.assertGreater(abs(alone[at + 400] - x[at + 400]), 0.8 * voice, "one of the eight has ended")
                self.assertLess(step(x, at - 200, at + 600), step(alone, at - 200, at + 600) + 0.05 * voice * gone)

    def test_a_release_and_a_panic(self):
        for name, during in (("release", (NOTE_MS + 300, "sysex " + " ".join(f"{b:02X}" for b in bundle(SESSION, 1, protocol.release())))),
                             ("panic", (NOTE_MS + 300, "panic"))):
            with self.subTest(name):
                x = play(name, [note(LOWEST, 1, 1, distort=3, **self.LOW)], 600, during=[during])
                self.assertEqual(max(map(abs, x[RATE * 400 // 1000:])), 0)
                self.assertLess(step(x, RATE // 4, len(x)), max(self.own(3), 1.5 * FULL / 55))

    def test_a_change_between_mono_and_stereo_while_it_sounds(self):
        controls = {"sound": "supersaw", "unison": 2, "detune": 0, "spread": 1, "lpf": 200, "lpq": 4, "pan": 0.3, "distort": 2}
        bend = lambda x, first, last: max(abs(x[i - 1] - 2 * x[i] + x[i + 1]) for i in range(first, last))
        x = [note(33, 1, 1, **controls)]
        still = [play_stereo(f"still_{k}", x, 900, stereo=k) for k in (0, 1)]
        first, last = RATE * 380 // 1000, RATE * 500 // 1000
        most = max(bend(side, first, last) for sides in still for side in sides)
        for old in (0, 1):
            found = play_stereo(f"{old}_to_{1 - old}", x, 900, during=[(NOTE_MS + 400, f"stereo {1 - old}")], stereo=old)
            for side in (0, 1):
                with self.subTest(old=old, side=side):
                    self.assertEqual(found[side][:first], still[old][side][:first])
                    self.assertGreater(max(abs(p - q) for p, q in zip(found[side][first:last], still[old][side][first:last])), 0.01)
                    self.assertLess(bend(found[side], first, last), 1.2 * most)
                    apart = max(abs(p - q) for p, q in zip(found[side][last + 2000:last + 9000], still[1 - old][side][last + 2000:last + 9000]))
                    self.assertLess(apart, 1e-3, "then it is as if it had always been so")


class Examples(unittest.TestCase):
    """The notes of protocol/examples.json that carry these controls, on this test's page."""

    def test_they_play_as_the_same_note_written_here(self):
        names = [name for name, _, meaning in protocol.examples("to device", "bundle") for r in meaning["records"][:1]
                 if {"distort", "shape"} & set(r.get("controls", {})) and r["sound"] != "fm"]
        self.assertGreaterEqual(len(names), 3)
        for name in names:
            frame, meaning = example(name)
            n = meaning["records"][0]
            length = 3 + (frame[8] << 7 | frame[9])
            record = [*frame[7:11], *protocol.u14(2000), *frame[13:7 + length]]
            mine = functools.partial(protocol.note, 2000, n["pitch"], n["duration"], sound=n["sound"], part=n["part"])
            with self.subTest(name):
                got = play("example", [record], 500)
                self.assertEqual(got, play("example_mine", [mine(**n["controls"])], 500))
                self.assertGreater(sound.peak(got), 0.01)
                self.assertNotEqual(got, play("example_plain", [mine()], 500), "it is distorted")


if __name__ == "__main__":
    unittest.main()
