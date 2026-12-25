# SPDX-License-Identifier: GPL-3.0-or-later
"""Timed notes (protocol/protocol.md, section 7; docs/adr/0005) in the simulator: the bundles that a page sends, and the
recording of what the Device plays.

Each test runs a script whose Device time is known: 4 ticks a millisecond since the start. A hello at 100 ms gives the
session to the page, which answers a question every two seconds so that it keeps it. The recording starts with the
script, so sample i of it is at i / 44100 s, and a note at tick t should start at sample t * 44100 / 4000. The
simulator's clock moves in whole milliseconds, so the Device places its blocks about half a millisecond off: the tests
allow one constant offset of at most a millisecond, and then the sample itself.
"""
import functools
import math
import subprocess
import unittest

import limits
import protocol
import reference_sounds
import sound
from protocol import bundle, example, examples, note_read, release
from reference_sounds import Reference
from test_link import HELLO, SESSION, of, sysex
from test_simulator import BUILD, SIMULATOR

note = functools.partial(protocol.note, drift=0)    # every note the same and in tune, unless a test wants drift

RATE = 44100
TICKS_PER_MS = 4
START_MS = 200                                     # the notes' bundles, after the hello at 100 ms
SAMPLES_PER_TICK = RATE / 4000
MAX_OFFSET = RATE // 1000                          # one millisecond


def a(pitch):
    return 440 * 2 ** ((pitch - 69) / 12)


def play(name, sent, ms, before=()):
    """Runs a script that sends `sent`, (ms, frame) pairs, after the hello, and records `ms` milliseconds. `before`:
    script lines at the start. Returns the recording, whose channels must be equal, and the counters of the last
    status."""
    path, counters = run(name, sent, ms, before)
    return sound.read(path)[0], counters


def play_stereo(name, sent, ms):
    """As play, for sounds that are not in the centre: returns the left and the right channel."""
    return sound.read_stereo(run(name, sent, ms)[0])[:2]


def run(name, sent, ms, before=(), during=(), cores=1):
    """What play does: returns the recording's file and the counters. `during`: (ms, script line) pairs. cores: one, unless a test is
    about both (test_cores.py), so that supersaws are in mono and equal sums are equal to the bit."""
    out = BUILD / "sim" / "notes" / name
    out.mkdir(parents=True, exist_ok=True)
    lines, now = ["wav play.wav", "jack in", f"cores {cores}", *before, "wait 98", sysex(HELLO)], 100
    # ("jack in" takes 2 ms: with nothing plugged the output is not in stereo, speaker.c)
    answers = ((t, protocol.answer(SESSION, 99, 0)) for t in range(2000, ms, 2000))
    events = sorted([*((t, sysex(f)) for t, f in (*sent, *answers)), *during], key=lambda e: e[0])
    for at, line in events:
        if at > now:
            lines.append(f"wait {at - now}")
            now = at
        lines.append(line)
    lines += [f"wait {max(1, ms - now)}", "wavstop", "wait 600", "sysex_out"]
    (out / "play.txt").write_text("\n".join(lines) + "\n")
    r = subprocess.run([SIMULATOR, out / "play.txt", out], capture_output=True, text=True, timeout=120)
    if r.returncode:
        raise AssertionError(f"{name} failed:\n{r.stdout}{r.stderr}")
    frames = [protocol.read(bytes.fromhex(line.split("<", 1)[1])) for line in r.stdout.splitlines()
              if line.strip().startswith("sysex< F0 7D 55")]
    statuses = of(frames, "status")
    return out / "play.wav", statuses[-1]["counters"] if statuses else {}


def onsets(x, quiet=200):
    """The samples at which sound starts after at least `quiet` samples of silence."""
    return [i for i in range(1, len(x)) if x[i] and not any(x[max(0, i - quiet):i])]


def ends(x, quiet=200):
    """The samples after the last sound before at least `quiet` samples of silence."""
    return [i + 1 for i in range(len(x) - 1) if x[i] and not any(x[i + 1:i + 1 + quiet])]


def due(tick):
    """The first sound of a note at this tick: its first sample is silent, as a sawtooth starts at its jump."""
    return round(tick * SAMPLES_PER_TICK) + 1


def counted(counters):
    """The counters that are not 0, as a dict."""
    return {k: v for k, v in counters.items() if v}


class Timing(unittest.TestCase):
    def assert_on_time(self, found, ticks):
        self.assertEqual(len(found), len(ticks), f"onsets {found} for ticks {ticks}")
        offsets = [f - due(t) for f, t in zip(found, ticks)]
        self.assertLessEqual(max(offsets) - min(offsets), 1, f"to the sample: offsets {offsets}")
        self.assertLessEqual(max(map(abs, offsets)), MAX_OFFSET, f"offsets {offsets}")

    def test_notes_start_at_their_time_stamp_to_the_sample_also_inside_a_block(self):
        # a block is 256 frames, 23.2 ticks: one note at each of many places in it
        ticks = [2000 + 400 * k + k * 3 for k in range(12)]
        x, counters = play("to_the_sample", [(START_MS, bundle(SESSION, 0, *(note(t, 69, 0.05, 1) for t in ticks)))],
                           ms=2200 + 400 * 12)
        self.assert_on_time(onsets(x), ticks)
        self.assertEqual(counted(counters), {})

    def test_the_notes_of_a_chord_start_together(self):
        chord = [57, 61, 64]
        x, _ = play("chord", [(START_MS, bundle(SESSION, 0, *(note(2000, p, 0.2, 0.8) for p in chord)))], ms=900)
        alone = [play(f"chord_{p}", [(START_MS, bundle(SESSION, 0, note(2000, p, 0.2, 0.8)))], ms=900)[0] for p in chord]
        self.assertEqual(onsets(x), onsets(alone[0]))
        worst = max(abs(c - sum(parts)) for c, *parts in zip(x, *alone))
        self.assertLess(worst, 4 / 32768, "the chord is its three notes, each from the same sample")

    def test_delaying_or_bunching_the_bundles_by_less_than_the_lead_changes_nothing(self):
        ticks = [3200 + 250 * k for k in range(8)]          # from 800 ms, every 62.5 ms
        notes = [note(t, 45 + 2 * k, 0.04, 0.9) for k, t in enumerate(ticks)]
        each = [(t // TICKS_PER_MS - 150, bundle(SESSION, k, n)) for k, (t, n) in enumerate(zip(ticks, notes))]
        late = [(t // TICKS_PER_MS - 20, bundle(SESSION, k, n)) for k, (t, n) in enumerate(zip(ticks, notes))]
        bunched = [(START_MS, bundle(SESSION, 0, *notes))]
        # (the recordings may end a block apart, as the simulator splits its waits: compare the first 1.4 s)
        heard = [play(name, sent, ms=1500)[0][:int(1.4 * RATE)] for name, sent in
                 (("each", each), ("late", late), ("bunched", bunched))]
        self.assertEqual(len(onsets(heard[0])), 8)
        self.assertEqual(heard[0], heard[1], "sent 150 ms or 20 ms before their time")
        self.assertEqual(heard[0], heard[2], "sent one by one or all together")

    def test_a_late_note_plays_at_once_and_a_later_one_is_dropped(self):
        # the bundles at 500 ms, Device time 2000: one note 75 ms late, one 100.25 ms late
        x, counters = play("late", [(500, bundle(SESSION, 0, note(2000 - 300, 69, 0.05, 1))),
                                    (1000, bundle(SESSION, 1, note(4000 - 401, 69, 0.05, 1)))], ms=1500)
        found = onsets(x)
        self.assertEqual(len(found), 1, "the note too late is dropped")
        self.assertLessEqual(abs(found[0] - 500 * RATE / 1000), 2 * 256, "the late one plays within a block or two")
        self.assertEqual(counted(counters), {"late": 1, "too late": 1})

    def test_a_note_beyond_the_waiting_rooms_capacity_is_dropped_and_counted(self):
        # 70 notes waiting at once, in bundles of 14: the room holds 64
        ticks = [6000 + 20 * k for k in range(70)]
        sent = [(START_MS + k, bundle(SESSION, k, *(protocol.note(t, 69, 0.001, 0.5) for t in ticks[14 * k:14 * k + 14])))
                for k in range(5)]
        _, counters = play("full", sent, ms=2000)
        self.assertEqual(counted(counters), {"full": 6})

    def test_a_damaged_or_missing_bundle_is_counted_and_the_others_play(self):
        good = [note(2000 + 400 * k, 69, 0.05, 1) for k in range(4)]
        damaged = bytearray(bundle(SESSION, 1, good[1]))
        damaged[-2] ^= 1                                    # a wrong check
        x, counters = play("damaged", [(START_MS, bundle(SESSION, 0, good[0])), (START_MS + 1, bytes(damaged)),
                                       (START_MS + 2, bundle(SESSION, 3, good[3]))], ms=1000)
        self.assert_on_time(onsets(x), [2000, 2000 + 1200])
        self.assertEqual(counted(counters), {"damaged": 1, "lost": 2})

    def test_a_bundle_that_comes_again_is_not_counted_as_lost(self):
        first = bundle(SESSION, 0, note(2000, 69, 0.05, 1))
        _, counters = play("again", [(START_MS, first), (START_MS + 1, bundle(SESSION, 1, note(2400, 69, 0.05, 1))),
                                     (START_MS + 2, first)], ms=1000)
        self.assertNotIn("lost", counted(counters))

    def test_the_14_bit_wrap_around_does_not_disturb_the_notes(self):
        # Device time passes 16384 ticks at 4.096 s: notes every 200 ms across it, each sent 300 ms before
        ticks = [15000 + 800 * k for k in range(5)]
        sent = [(t // TICKS_PER_MS - 300, bundle(SESSION, k, note(t, 69, 0.05, 1))) for k, t in enumerate(ticks)]
        x, counters = play("wrap14", sent, ms=5000)
        self.assert_on_time(onsets(x), ticks)
        self.assertEqual(counted(counters), {})

    def test_the_28_bit_wrap_around_does_not_disturb_the_notes(self):
        # Device time set so that it wraps at 600 ms; the notes are at these ticks after the wrap
        start = (1 << 28) - 600 * TICKS_PER_MS
        ticks = [400 + 800 * k for k in range(4)]           # 700, 900, 1100, 1300 ms
        sent = [(START_MS + 1, bundle(SESSION, 0, *(note(t, 69, 0.05, 1) for t in ticks)))]
        x, counters = play("wrap28", sent, ms=1600, before=[f"device_time {start}"])
        self.assert_on_time(onsets(x), [t + 600 * TICKS_PER_MS for t in ticks])
        self.assertEqual(counted(counters), {})


class Sound(unittest.TestCase):
    def test_pitch_length_and_level_follow_the_note(self):
        notes = [(2000, 45, 0.5, 0.8), (6000, 57, 0.25, 0.4), (9000, 52, 1.0, 0.2)]
        x, _ = play("sound", [(START_MS, bundle(SESSION, 0, *(note(*n) for n in notes[:2]))),
                              (1500, bundle(SESSION, 1, note(*notes[2])))], ms=4000)
        starts, stops = onsets(x), ends(x)
        self.assertEqual(len(starts), 3)
        levels = []
        for (tick, pitch, duration, gain), start, stop in zip(notes, starts, stops):
            with self.subTest(pitch=pitch):
                # the length: the release (0.01 s) begins after duration
                self.assertLessEqual(abs((stop - start) / RATE - (duration + 0.01)), 0.0005)
                held = x[start + int(0.1 * RATE):start + int((duration - 0.02) * RATE)]
                strength = abs(sound.tone(held, RATE, a(pitch))) / sound.rms(held)
                self.assertLess(abs(strength - 1.10), 0.05, "a sawtooth")
                self.assertLess(abs(1200 * math.log2(sound.pitch(held, RATE, a(pitch)) / a(pitch))), 1, "its pitch")
                levels.append(sound.rms(held))
        for level, (_, _, _, gain) in zip(levels, notes):
            self.assertLess(abs(level / levels[0] - gain / 0.8), 0.01, "the level follows gain")

    def test_a_note_ends_by_itself_when_the_page_goes(self):
        x, _ = play("page_goes", [(START_MS, bundle(SESSION, 0, note(2000, 57, 0.3, 0.8))),
                                  (300, example("goodbye on pagehide")[0])], ms=1500)
        self.assertEqual(len(onsets(x)), 1)
        self.assertLessEqual(abs((ends(x)[0] - onsets(x)[0]) / RATE - 0.31), 0.0005)
        self.assertEqual(max(map(abs, x[int(0.9 * RATE):])), 0)

    def test_a_sound_the_device_lacks_or_on_another_part_is_silent_and_counted(self):
        x, counters = play("other_sound", [(START_MS, bundle(SESSION, 0, note(2000, 57, 0.3, 0.8, sound="fm"),
                                                             note(2000, 57, 0.3, 0.8, part=0)))], ms=1000)
        self.assertEqual(max(map(abs, x)), 0)
        self.assertEqual(counted(counters), {"skipped": 2})

    def test_the_release_record_forgets_the_waiting_notes_and_releases_the_others(self):
        x, _ = play("release", [(START_MS, bundle(SESSION, 0, note(2000, 57, 1, 0.8), note(4000, 57, 1, 0.8))),
                                (700, bundle(SESSION, 1, release()))], ms=1500)
        self.assertEqual(len(onsets(x)), 1)
        self.assertLessEqual(abs(ends(x)[0] / RATE - 0.712), 0.008, "released within a block or two of the record")

    def test_a_longer_release_record_from_a_newer_library_releases_too(self):
        for extra in 1, 2, 3:
            with self.subTest(extra=extra):
                longer = [release()[0], 0, extra, *[0] * extra]
                x, counters = play("longer_release", [(START_MS, bundle(SESSION, 0, note(2000, 57, 1, 0.8))),
                                                      (700, bundle(SESSION, 1, longer))], ms=1500)
                self.assertEqual(counted(counters), {})
                self.assertLessEqual(abs(ends(x)[0] / RATE - 0.712), 0.008)

    def test_a_bundle_from_another_session_is_refused(self):
        x, counters = play("refused", [(START_MS, bundle(1111, 0, note(2000, 57, 0.3, 0.8)))], ms=1000)
        self.assertEqual(max(map(abs, x)), 0)
        self.assertEqual(counted(counters), {"refused": 1})


LOWEST = 0                                         # a pitch of 8.2 Hz: long ramps between its jumps, where a click shows
PERIOD = RATE / a(LOWEST)
FULL = 0.0625                                      # a note's peak at gain 1, with the simulator's MASTER half way


def steps(x, start, end):
    """The largest step from one sample to the next in x[start:end]."""
    return max(abs(q - p) for p, q in zip(x[start:end - 1], x[start + 1:end]))


def shape(x, start, ms, pitch=100):
    """The level (rms) around each of these moments after `start`, over 4 ms or two cycles, the longer. Not the peak,
    which depends on where the samples fall beside the sawtooth's jump."""
    half = round(max(0.002, 1 / a(pitch)) * RATE)
    return [sound.rms(x[start + round(m * RATE / 1000) - half:start + round(m * RATE / 1000) + half]) for m in ms]


class Controls(unittest.TestCase):
    """The controls of a note reach its voice."""

    def assert_shape(self, x, moments, levels, full):
        got = [v / full for v in shape(x, onsets(x)[0], moments)]
        for m, v, want in zip(moments, got, levels):
            self.assertLess(abs(v - want), 0.04, f"at {m} ms: {v:.3f}, not {want}")

    def one(self, name, duration=0.4, ms=1500, **controls):
        return play(f"controls_{name}", [(START_MS, bundle(SESSION, 0, note(2000, 100, duration, 1, **controls)))], ms)[0]

    def full(self):
        """The level of this note at its full level."""
        x = self.one("full", attack=0.01, decay=0.01, sustain=1, release=0.01)
        return shape(x, onsets(x)[0], [200])[0]

    def test_each_part_of_the_envelope_has_its_length_and_level(self):
        x = self.one("adsr", attack=0.1, decay=0.2, sustain=0.5, release=0.4)
        self.assert_shape(x, [25, 50, 100, 200, 300, 380, 500, 600, 700],
                          [0.25, 0.5, 1, 0.75, 0.5, 0.5, 0.375, 0.25, 0.125], self.full())
        self.assertLessEqual(abs((ends(x)[0] - onsets(x)[0]) / RATE - 0.8), 0.002)

    def test_without_an_envelope_a_note_has_strudels(self):
        written = self.one("written", attack=0.001, decay=0.05, sustain=0.6, release=0.01)
        worst = max(abs(p - q) for p, q in zip(self.one("default"), written))
        self.assertLess(worst, 4 / 32768, "the same, but for the rounding of the numbers sent")
        self.assert_shape(self.one("default"), [51, 100, 390], [0.6, 0.6, 0.6], self.full())

    def test_a_note_shorter_than_its_attack_is_released_from_where_it_got_to(self):
        x = self.one("short", duration=0.1, attack=0.2, decay=0.1, sustain=1, release=0.2)
        self.assert_shape(x, [50, 100, 200], [0.25, 0.5, 0.25], self.full())

    def test_a_sustain_of_0_ends_with_the_decay(self):
        x = self.one("pluck", duration=0.8, attack=0.001, decay=0.1, sustain=0, release=0.01)
        self.assertLessEqual(abs((ends(x)[0] - onsets(x)[0]) / RATE - 0.101), 0.002)

    def test_the_longest_attack_reaches_full_level_in_its_time(self):
        x = self.one("long", duration=9, ms=10000, attack=8, decay=0.01, sustain=1, release=0.01)
        self.assert_shape(x, [2000, 4000, 7000, 8500], [0.25, 0.5, 0.875, 1], self.full())

    def test_postgain_multiplies_the_level(self):
        plain = self.one("plain")
        for postgain in (0.25, 1.5):
            with self.subTest(postgain):
                x = self.one("postgain", postgain=postgain)
                self.assertLess(abs(sound.rms(x) / sound.rms(plain) - postgain), 0.002)

    def test_pan_places_a_note_by_strudels_law_and_no_pan_is_full_on_both_sides(self):
        plain = sound.rms(self.one("plain"))
        for pan in (0, 0.2, 0.5, 0.75, 1):
            with self.subTest(pan):
                left, right = play_stereo(f"pan_{pan}", [(START_MS, bundle(SESSION, 0, note(2000, 100, 0.4, 1, pan=pan)))], 1500)
                self.assertLess(abs(sound.rms(left) / plain - math.cos(pan * math.pi / 2)), 0.002)
                self.assertLess(abs(sound.rms(right) / plain - math.sin(pan * math.pi / 2)), 0.002)

    def test_notes_with_different_controls_do_not_change_each_other(self):
        first = note(2000, 57, 0.4, 0.5, pan=0, attack=0.1, decay=0.1, sustain=0.3, release=0.2)
        second = note(2300, 64, 0.3, 0.7, pan=1, postgain=0.5)
        both = play_stereo("two", [(START_MS, bundle(SESSION, 0, first, second))], 1300)
        one, _ = play_stereo("two_left", [(START_MS, bundle(SESSION, 0, first))], 1300)
        _, other = play_stereo("two_right", [(START_MS, bundle(SESSION, 0, second))], 1300)
        self.assertEqual(both[0], one)
        self.assertEqual(both[1], other)


def held(name, pitch=57, **controls):
    """The steady part of one note, sound.WINDOW samples in 24 bits: the left channel, both being equal."""
    left, right, _ = reference_sounds.held(Reference(name, None, pitch, (), {"drift": 0, **controls}), pitch)
    assert left == right
    return left


# How loud Strudel plays each sound against its sawtooth, in dB. The tones were measured on strudel.cc on 2026-12-22,
# held at notes 45, 57 and 81. The noises are those of its noise.mjs, before a browser plays them a fraction of a sample
# off, which softens the highs of the white by up to 3 dB.
STRUDELS = {"triangle": 1.45, "square": 4.77, "sine": 3.21, "pulse": -2.5, "white": 1.45, "pink": -7.9, "brown": -18.6}


class Waves(unittest.TestCase):
    """The Synth's basic sounds."""

    def test_each_is_as_loud_against_the_sawtooth_as_in_strudel(self):
        sawtooth = sound.rms(held("sawtooth", sound="sawtooth"))
        for name, wanted in STRUDELS.items():
            with self.subTest(name):
                off = 20 * math.log10(sound.rms(held(name, sound=name)) / sawtooth) - wanted
                self.assertLess(abs(off), 1.0 if name in limits.SLOPES else 0.3)

    def test_each_has_its_harmonics(self):
        shapes = {
            "triangle": [0, 1 / 9, 0, 1 / 25, 0],
            "square": [0, 1 / 3, 0, 1 / 5, 0],
            "sine": [0, 0, 0, 0, 0],
            "pulse": [abs(math.sin(n * math.pi / 4) / n / math.sin(math.pi / 4)) for n in range(2, 7)],
        }
        for name, wanted in shapes.items():
            x = held(name, sound=name)
            first = abs(sound.tone(x, RATE, a(57)))
            for n, part in enumerate(wanted, 2):
                with self.subTest(name, harmonic=n):
                    self.assertLess(abs(abs(sound.tone(x, RATE, n * a(57))) / first - part), 0.003)

    def width(self, pw, pitch=57):
        return held(f"pulse_{pw}", pitch, sound="pulse", pw=pw)

    def test_pw_is_strudels_0_a_square_and_1_the_narrowest(self):
        for pw in (0, 0.25, 0.5, 0.75, 0.9):
            with self.subTest(pw):
                x, part = self.width(pw), (1 - pw) / 2
                first, second = (abs(sound.tone(x, RATE, n * a(57))) for n in (1, 2))
                self.assertLess(abs(second / first - abs(math.cos(math.pi * part))), 0.003)

    def test_pw_changes_the_level_smoothly_to_its_extremes_and_never_to_silence(self):
        for pitch in (45, 88):
            levels = [20 * math.log10(sound.rms(self.width(pw, pitch))) for pw in (0, 0.5, 0.8, 0.9, 0.94, 0.97, 0.985, 0.99, 1)]
            with self.subTest(pitch):
                steps_down = [p - q for p, q in zip(levels, levels[1:])]
                self.assertTrue(all(0 <= d < 7 for d in steps_down), steps_down)
                self.assertLess(abs(levels[-2] - levels[-1]), 0.02, "0.99 is the narrowest")
                self.assertLess(levels[0] - levels[-1], 35)

    def test_the_narrowest_pulse_does_not_alias(self):
        for pitch in (45, 76, 86, 88):
            with self.subTest(pitch):
                x = self.width(1, pitch)
                self.assertLess(sound.off_harmonics(x, x, RATE, a(pitch)), limits.ALIASING["without fuzz"][0])

    def test_no_wave_has_a_constant_level(self):
        for name, controls in (("triangle", {}), ("square", {}), ("sine", {}), ("pulse", {"pw": 0.9})):
            with self.subTest(name):
                x = held(f"constant_{name}", sound=name, **controls)
                self.assertLess(abs(sum(x) / len(x)) / sound.rms(x), 0.01)

    def test_two_noises_at_once_are_not_the_same(self):
        pair = [note(2000, 60, 0.8, 0.5, sound="white", pan=pan) for pan in (0, 1)]
        left, right = play_stereo("two_noises", [(START_MS, bundle(SESSION, 0, *pair))], ms=1400)
        left, right = (x[round(0.6 * RATE):round(0.6 * RATE) + 8192] for x in (left, right))
        both = sound.rms(left) * sound.rms(right)
        for late in range(-20, 21):
            alike = sum(p * q for p, q in zip(left[20:-20], right[20 + late:])) / len(left[20:-20]) / both
            self.assertLess(abs(alike), 0.06, f"{late} samples apart")


def supersaw(name, pitch=69, stereo=True, **controls):
    """The steady part of one supersaw, sound.WINDOW samples in 24 bits: both channels."""
    reference = Reference(f"supersaw_{name}_{'stereo' if stereo else 'mono'}", None, pitch, (),
                          {"sound": "supersaw", "drift": 0, **controls}, (f"stereo {int(stereo)}",))
    return reference_sounds.held(reference, pitch)[:2]


def places(unison, detune):
    """How far from the note Strudel puts each sawtooth, in semitones."""
    return [detune * (k / (unison - 1) - 0.5) for k in range(unison)] if unison > 1 else [0]


def saws_at(left, right, freqs):
    """How loud each of these frequencies is on the two sides."""
    return [(abs(sound.tone(left, RATE, f)), abs(sound.tone(right, RATE, f))) for f in freqs]


class Supersaw(unittest.TestCase):
    """Sawtooths a little apart in pitch, as Strudel's, in mono and in stereo (docs/adr/0002)."""

    WIDE = {"detune": 2, "spread": 0.6}            # they beat fast: any stretch of a note has the level of the whole

    def assert_saws(self, left, right, pitch, harmonic, unison, detune, spread):
        """That there are `unison` sawtooths, as loud as Strudel's, `detune` semitones from the first to the last, one
        towards the left and the next towards the right."""
        one = abs(sound.tone(held("sawtooth", pitch), RATE, harmonic * a(pitch)))   # 1.18: see STRUDELS' triangle
        sides = saws_at(left, right, [harmonic * a(pitch + p) for p in places(unison, detune)])
        for k, side in enumerate(sides):
            for got, towards in zip(side, (-1, 1) if k % 2 == 0 else (1, -1)):
                want = 1.18 * math.sqrt((0.5 + towards * spread / 2) / unison)
                self.assertLess(abs(got / one - want), 0.02, f"sawtooth {k}")
        outside = saws_at(left, right, [harmonic * a(pitch + detune / (unison - 1) * k * (unison + 1) / 2) for k in (-1, 1)])
        self.assertLess(max(max(side) for side in outside) / one, 0.02, "and none outside them")

    def test_without_controls_it_has_strudels_5_sawtooths_over_018_semitones_with_a_spread_of_06(self):
        self.assert_saws(*supersaw("default", 88), 88, 7, 5, 0.18, 0.6)

    def test_unison_detune_and_spread_set_how_many_how_far_and_how_wide(self):
        for unison, detune, spread in ((2, 1, 0.3), (3, 2, 1), (4, 0.5, 0), (7, 2.4, 0.8)):
            with self.subTest(unison=unison, detune=detune, spread=spread):
                x = supersaw(f"{unison}", 81, unison=unison, detune=detune, spread=spread)
                self.assert_saws(*x, 81, 5, unison, detune, spread)

    def test_more_than_7_sawtooths_are_7(self):
        for stereo in (False, True):
            self.assertEqual(supersaw("7", unison=7, stereo=stereo), supersaw("12", unison=12, stereo=stereo))

    def test_a_unison_of_1_is_one_sawtooth_in_the_centre_whatever_the_detune_and_spread(self):
        one = held("sawtooth", 69)
        for unison in (0, 1):
            left, right = supersaw(f"one_{unison}", unison=unison, detune=1, spread=1)
            self.assertEqual(left, right)
            worst = max(abs(p - 1.18 * math.sqrt(0.5) * q) for p, q in zip(left, one))
            self.assertLess(worst, 1e-6)

    def test_the_mono_one_is_the_sum_of_the_stereo_ones_sides_at_the_same_level(self):
        for unison, spread in ((5, 0.6), (4, 1), (7, 0.2)):
            with self.subTest(unison=unison, spread=spread):
                controls = {"unison": unison, "detune": 2, "spread": spread}
                left, right = supersaw(f"sum_{unison}", **controls)
                mono, other = supersaw(f"sum_{unison}", stereo=False, **controls)
                self.assertEqual(mono, other)
                both = [p + q for p, q in zip(left, right)]
                size = sound.rms(mono) / sound.rms(both)
                self.assertLess(max(abs(m - size * b) for m, b in zip(mono, both)) / sound.peak(mono), 1e-4, "its sum")
                self.assertLess(abs(sound.level(mono, mono) - sound.level(left, right)), 0.15, "dB")

    def test_pan_is_web_audios_for_a_stereo_sound_and_the_mono_one_is_as_loud_on_each_side(self):
        left, right = supersaw("pan", **self.WIDE)
        for pan in (0, 0.2, 0.5, 0.9, 1):
            with self.subTest(pan):
                got = supersaw(f"pan_{pan}", pan=pan, **self.WIDE)
                turn = min(pan, 1 - pan) * math.pi
                near, far = (left, right) if pan <= 0.5 else (right, left)
                want = [p + math.cos(turn) * q for p, q in zip(near, far)], [math.sin(turn) * q for q in far]
                for x, y in zip(got if pan <= 0.5 else got[::-1], want):
                    self.assertLess(max(abs(p - q) for p, q in zip(x, y)), 1e-4)
                mono = supersaw(f"pan_{pan}", stereo=False, pan=pan, **self.WIDE)
                whole = sound.level(*got)
                self.assertLess(abs(sound.level(*mono) - whole), 0.15, "dB")
                for m, x in zip(mono, got):        # (the odd sawtooth is on one side: up to 0.6 dB of it at 5)
                    if sound.rms(x) > 1e-4:
                        self.assertLess(abs(20 * math.log10(sound.rms(m) / sound.rms(x))), 0.8, "dB")

    def test_no_number_of_them_starts_a_note_with_a_peak(self):
        for unison in range(2, 8):
            with self.subTest(unison):
                x, _ = play(f"supersaw_start_{unison}", [(START_MS, bundle(SESSION, 0, note(
                    2000, 69, 1, 0.8, sound="supersaw", unison=unison, detune=1, attack=0.001, decay=0.001, sustain=1,
                    release=0.01)))], ms=1700)
                start = onsets(x)[0]
                first, whole = sound.rms(x[start + 50:start + 350]), sound.rms(x[start + 50:start + int(0.9 * RATE)])
                self.assertLess(abs(20 * math.log10(first / whole)), 3)

    def test_with_drift_each_note_starts_elsewhere(self):
        notes = [protocol.note(2000 + 1600 * k, 57, 0.3, 0.8, sound="supersaw") for k in range(2)]
        x, _ = play("supersaw_drift", [(START_MS, bundle(SESSION, 0, *notes))], ms=1500)
        first, second = (x[round((t + 40) * SAMPLES_PER_TICK):][:4000] for t in (2000, 3600))
        apart = sound.rms([p - q for p, q in zip(first, second)])
        self.assertGreater(apart, 0.3 * sound.rms(first))

    def test_the_widest_detune_on_the_highest_note_plays_what_can_be_heard(self):
        left, right = supersaw("widest", 127, unison=7, detune=127, spread=1)
        self.assertGreater(sound.level(left, right), -40)
        self.assertLess(max(sound.peak(left), sound.peak(right)), 1)

    def changing(self, before, after):
        """The channels of a held supersaw, panned and very low, whose sawtooths do not jump from 1050 ms to 1095 ms.
        before, after 1060 ms: 0 mono, 1 stereo."""
        x = note(2000, LOWEST, 1, 1, sound="supersaw", unison=2, detune=0, spread=1, pan=0.3, attack=0.001, decay=0.001,
                 sustain=1, release=0.01)
        path, _ = run(f"supersaw_{before}_to_{after}", [(START_MS, bundle(SESSION, 0, x))], ms=1700,
                      before=(f"stereo {before}",), during=[(1060, f"stereo {after}")])
        return sound.read_stereo(path)[:2]

    def test_a_change_between_mono_and_stereo_while_it_sounds_makes_no_click(self):
        still = [self.changing(k, k) for k in (0, 1)]
        first, last = round(1.05 * RATE), round(1.095 * RATE)
        for old in (0, 1):
            found = self.changing(old, 1 - old)
            for side in (0, 1):
                with self.subTest(old=old, side=side):
                    x, before, after = found[side], still[old][side], still[1 - old][side]
                    self.assertEqual(x[:first], before[:first])
                    self.assertEqual(x[last:], after[last:])
                    at_once = max(abs(p - q) for p, q in zip(before[first:last], after[first:last]))
                    self.assertGreater(at_once, 0.1 * FULL, "the two are not the same")
                    self.assertLess(steps(x, first, last), 0.03 * at_once)


class Drift(unittest.TestCase):
    """Oscillators are never quite still, unless drift(0) asks for it."""

    NOTES = 12

    def notes(self, drift, pitch=69):
        """The same note NOTES times: each one's samples, from 20 ms after its start, 0.3 s long."""
        ticks = [2000 + 1600 * k for k in range(self.NOTES)]
        one = functools.partial(protocol.note, sound="sine", attack=0.001, decay=0.001, sustain=1, release=0.01)
        controls = {} if drift is None else {"drift": drift}
        sent = [(t // TICKS_PER_MS - 150, bundle(SESSION, k, one(t, pitch, 0.34, 1, **controls))) for k, t in enumerate(ticks)]
        x, _ = play_stereo(f"drift_{drift}", sent, ms=500 + 400 * self.NOTES)
        firsts = [round((t + 80) * SAMPLES_PER_TICK) for t in ticks]
        return [x[f:f + round(0.3 * RATE)] for f in firsts]

    def cents(self, notes):
        """How far from its pitch each note is, for each tenth of a second."""
        tenth = RATE // 10
        return [[1200 * math.log2(sound.pitch(x[i * tenth:(i + 1) * tenth], RATE, a(69)) / a(69)) for i in range(3)]
                for x in notes]

    def spread(self, values):
        mean = sum(values) / len(values)
        return math.sqrt(sum((v - mean) ** 2 for v in values) / len(values))

    def test_it_is_on_without_the_control_a_few_cents_and_no_two_notes_are_the_same(self):
        notes = self.notes(None)
        cents = [c for note in self.cents(notes) for c in note]
        self.assertGreater(self.spread(cents), 2)
        self.assertLess(max(map(abs, cents)), 25)
        starts = [note[0] for note in notes]
        self.assertGreater(self.spread(starts), 0.3 * max(map(abs, notes[0])), "each starts elsewhere in its cycle")

    def test_drift_0_turns_it_off_and_every_note_is_the_same(self):
        notes = self.notes(0)
        self.assertLess(max(abs(c) for note in self.cents(notes) for c in note), 0.1)
        for other in notes[1:]:                     # (a note may be a sample off: see Timing)
            apart = min(max(abs(p - q) for p, q in zip(notes[0][2:-2], other[2 + late:])) for late in (-1, 0, 1))
            self.assertLess(apart, 2e-5)

    def test_more_drift_is_more_and_a_note_moves_while_it_sounds(self):
        few, many = (self.cents(self.notes(drift)) for drift in (5, 40))
        whole = [self.spread([c for note in cents for c in note]) for cents in (few, many)]
        self.assertGreater(whole[1], 4 * whole[0])
        self.assertGreater(max(max(note) - min(note) for note in many), 15)

    def test_its_steps_make_no_noise(self):
        # a low sine under a strong drift: nothing above 2 kHz
        x = held("drift_noise", 45, sound="sine", drift=40)
        still = held("drift_none", 45, sound="sine")
        self.assertLess(sound.zipper((x, x), (still, still), RATE, limits.ZIPPER), limits.ZIPPER)


EIGHT = ("ceiling 2600",)                          # a budget for eight sawtooths of one Part, by costs.c


class NoClicks(unittest.TestCase):
    """The start, the end and the taking over of a voice leave no step in the sound."""

    def test_the_start_and_the_end_of_a_note(self):
        # half a cycle long, so that the sawtooth jumps only at its silent start
        x, _ = play("edges", [(START_MS, bundle(SESSION, 0, note(2000, LOWEST, 0.05, 1, attack=0.005, decay=0.005,
                                                                 sustain=1, release=0.01)))], ms=900)
        # (the first sample of a sawtooth is silent, so its second is two steps of the attack away, and a little more:
        # the rounded jump goes past the level it reaches)
        self.assertLess(steps(x, 0, len(x)), 2.4 * FULL / (0.005 * RATE), "no step larger than the attack's own")

    def test_the_start_and_the_end_of_a_note_that_drifts(self):
        # each starts at its own point of the cycle: a triangle, which has no jumps of its own
        notes = [protocol.note(2000 + 800 * k, LOWEST, 0.05, 1, sound="triangle", attack=0.005, decay=0.005, sustain=1,
                               release=0.01) for k in range(8)]
        x, _ = play("edges_drift", [(START_MS, bundle(SESSION, 0, *notes))], ms=2300)
        self.assertGreater(sound.rms(x), 0)
        level = 1.18 * FULL                                 # a triangle's peak
        self.assertLess(steps(x, 0, len(x)), 1.2 * level * (1 / 0.005 + 4 * a(LOWEST)) / RATE, "the attack's and its own")

    def test_a_voice_that_another_note_takes_fades_out(self):
        # eight notes fill the budget; the ninth comes three quarters into their third cycle, far from their jumps
        held = [note(2000, LOWEST, 1.5, 0.5, attack=0.001, decay=0.001, sustain=1, release=0.5) for _ in range(8)]
        tick = 2000 + round(2.8 * PERIOD / SAMPLES_PER_TICK)
        ninth = note(tick, LOWEST, 0.1, 0.01)
        first = (START_MS, bundle(SESSION, 0, *held[:4]))
        x, _ = play("taken", [first, (START_MS + 1, bundle(SESSION, 1, *held[4:], ninth))], ms=1200, before=EIGHT)
        alone, _ = play("not_taken", [first, (START_MS + 1, bundle(SESSION, 1, *held[4:]))], ms=1200, before=EIGHT)
        at = due(tick)
        voice = 0.6 * 0.5 * FULL                            # what one of them plays there: 0.8 of its way from -1 to 1
        self.assertGreater(alone[at + 300] - x[at + 300], 0.8 * voice, "one of the eight has ended")
        self.assertLess(steps(x, at - 200, at + 300), 0.1 * voice, "but not in one step")

    def test_a_panic_silences_a_long_release_within_a_few_ms_without_a_click(self):
        long = note(2000, LOWEST, 0.05, 1, attack=0.005, decay=0.001, sustain=1, release=20)
        path, _ = run("panic", [(START_MS, bundle(SESSION, 0, long))], ms=1200, during=[(600, "panic")])
        x = sound.read(path)[0]
        self.assertLessEqual(abs(ends(x)[-1] / RATE - 0.603), 0.008)
        self.assertLess(steps(x, 0, len(x)), 0.02 * FULL)

    def test_voices_taken_in_quick_succession_all_fade(self):
        # eight notes, eight more that take their voices, and eight more 2 ms later; at several places in a block, so that the
        # last ones fall in the next
        level = 0.1
        for offset in (0, 6, 12, 18):
            with self.subTest(offset):
                taking = 2000 + round(2.6 * PERIOD / SAMPLES_PER_TICK) + offset
                notes = [note(t, LOWEST, 1.5, level, attack=0.002, decay=0.001, sustain=1, release=0.5)
                         for t in (2000, taking, taking + 8) for _ in range(8)]
                sent = [(START_MS + k, bundle(SESSION, k, *notes[6 * k:6 * k + 6])) for k in range(4)]
                x, _ = play(f"burst_{offset}", sent, ms=1200, before=EIGHT)
                at = due(taking)
                self.assertGreater(abs(x[at - 150]), 8 * 0.1 * level * FULL, "the first eight sound")
                self.assertLess(steps(x, at - 200, at + 1000), 0.5 * level * FULL, "less than one voice cut short")


class Examples(unittest.TestCase):
    """The Device reads the notes of protocol/examples.json as they mean."""

    def read(self, frames):
        out = BUILD / "sim" / "notes" / "examples"
        out.mkdir(parents=True, exist_ok=True)
        (out / "read.txt").write_text("\n".join(["wait 100", sysex(HELLO), *map(sysex, frames), "notes_read"]) + "\n")
        r = subprocess.run([SIMULATOR, out / "read.txt", out], capture_output=True, text=True, timeout=60)
        if r.returncode:
            raise AssertionError(r.stdout + r.stderr)
        return [note_read(line.strip()) for line in r.stdout.splitlines() if line.strip().startswith("note ")]

    def test_every_note_of_the_examples(self):
        for name, frame, meaning in examples("to device", "bundle"):
            notes = [r for r in meaning["records"] if r["record"] == "note"]
            if not notes:
                continue
            with self.subTest(name):
                read = self.read([frame])
                self.assertEqual(len(read), len(notes))
                for got, want in zip(read, notes):
                    self.assertEqual([got[k] for k in ("part", "time", "sound")], [want[k] for k in ("part", "time", "sound")])
                    self.assertLessEqual(abs(got["pitch"] - want["pitch"]), 1 / 128)
                    self.assertLessEqual(abs(got["duration"] - want["duration"]), want["duration"] * 0.0007 + 1e-9)
                    controls = want.get("controls", {})
                    self.assertEqual(list(got["controls"]), list(controls))
                    kinds = dict(protocol.CONTROLS)
                    for control, value in controls.items():
                        to = protocol.KINDS[kinds[control]]
                        self.assertLessEqual(abs(to(got["controls"][control]) - to(value)), 1, f"{control}, within a step")

    def test_a_note_of_the_examples_with_envelope_pan_and_postgain_sounds_as_it_means(self):
        frame, meaning = example("a slow start to the left, as attack, release and pan of a pattern give it")
        n = meaning["records"][0]
        c = n["controls"]
        frame = bundle(SESSION, 0, [*list(frame[7:-2])])    # (the same record, from this test's page)
        left, right = play_stereo("example", [(START_MS, frame)], ms=1800)
        start, end = onsets(left)[0], ends(left)[-1]
        self.assertLessEqual(abs((end - start) / RATE - (n["duration"] + c["release"])), 0.003)
        self.assertLess(abs(sound.rms(right) / sound.rms(left) - math.tan(c["pan"] * math.pi / 2)), 0.002)
        half, full = shape(left, start, [1000 * c["attack"] / 2, 1000 * c["attack"] + 50], n["pitch"])
        self.assertLess(abs(half / full - 0.5), 0.1, "half way through the attack")

    def test_the_notes_of_the_examples_with_the_basic_sounds_play(self):
        # on this test's page
        for name, wanted in (("a supersaw with its oscillator controls and drift; pulse width", ["supersaw", "pulse"]),
                             ("the noise sounds", ["white", "pink", "brown"])):
            frame, meaning = example(name)
            records = [(r["sound"], protocol.note(2000 + r["time"], r["pitch"], r["duration"], sound=r["sound"], part=r["part"],
                                                 **r.get("controls", {}))) for r in meaning["records"]]
            played = []
            for k, (kind, record) in enumerate(records):
                x, counters = play(f"example_{kind}", [(START_MS, bundle(SESSION, 0, record))], ms=1500)
                played += [kind] if any(x) else []
                self.assertEqual(counted(counters), {} if any(x) else {"skipped": 1})
            self.assertEqual(played, wanted)

    def test_the_supersaw_of_the_examples_has_its_sawtooths_where_it_means(self):
        _, meaning = example("a supersaw with its oscillator controls and drift; pulse width")
        n = meaning["records"][0]
        c = n["controls"]
        left, right = supersaw("example", n["pitch"], **{**c, "drift": 0})
        # (its harmonic 40, where the seven are 25 Hz apart)
        sides = saws_at(left, right, [40 * a(n["pitch"] + p) for p in places(c["unison"], c["detune"])])
        far, near = (math.sqrt(0.5 + side * c["spread"] / 2) for side in (-1, 1))
        for k, (p, q) in enumerate(sides):
            with self.subTest(k):
                self.assertLess(abs(p / q - (near / far if k % 2 else far / near)), 0.03)

    def test_the_damaged_notes_of_the_examples_are_not_read(self):
        for name, frame, meaning in examples("to device", "damaged"):
            if meaning["damaged"] in ("overrun", "controls"):
                with self.subTest(name):
                    self.assertEqual(self.read([frame]), [])

    def test_the_writer_of_these_tests_agrees_with_the_examples(self):
        first, meaning = example("the first note of stage 1: a sawtooth a2 of 0.25 s, all at defaults")
        n = meaning["records"][0]
        self.assertEqual(bundle(meaning["session"], meaning["seq"], protocol.note(n["time"], n["pitch"], n["duration"])), first)
        gain, meaning = example("a control of an unknown id is skipped, the others are used")
        self.assertEqual(protocol.note(4100, 45, 0.25, 0.5)[3:], list(gain[10:-5]), "a note with gain, without the unknown id")


if __name__ == "__main__":
    unittest.main()
