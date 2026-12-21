# SPDX-License-Identifier: GPL-3.0-or-later
"""Timed notes (protocol/protocol.md, section 7; docs/adr/0005) in the simulator: the bundles that a page sends, and the
recording of what the Device plays.

Each test runs a script whose Device time is known: 4 ticks a millisecond since the start. A hello at 100 ms gives the
session to the page, which answers a question every two seconds so that it keeps it. The recording starts with the
script, so sample i of it is at i / 44100 s, and a note at tick t should start at sample t * 44100 / 4000. The
simulator's clock moves in whole milliseconds, so the Device places its blocks about half a millisecond off: the tests
allow one constant offset of at most a millisecond, and then the sample itself.
"""
import math
import subprocess
import unittest

import protocol
import sound
from protocol import bundle, example, examples, note, note_read, release
from test_link import HELLO, SESSION, of, sysex
from test_simulator import BUILD, SIMULATOR

RATE = 44100
TICKS_PER_MS = 4
START_MS = 200                                     # the notes' bundles, after the hello at 100 ms
SAMPLES_PER_TICK = RATE / 4000
MAX_OFFSET = RATE // 1000                          # one millisecond


def a(pitch):
    return 440 * 2 ** ((pitch - 69) / 12)


def play(name, sent, ms, before=()):
    """Runs a script that sends `sent`, (ms, frame) pairs, after the hello, and records `ms` milliseconds. `before`:
    script lines at the start. Returns the recording and the counters of the last status."""
    out = BUILD / "sim" / "notes" / name
    out.mkdir(parents=True, exist_ok=True)
    lines, now = ["wav play.wav", *before, "wait 100", sysex(HELLO)], 100
    events = sorted([*sent, *((t, protocol.answer(SESSION, 99, 0)) for t in range(2000, ms, 2000))], key=lambda e: e[0])
    for at, frame in events:
        if at > now:
            lines.append(f"wait {at - now}")
            now = at
        lines.append(sysex(frame))
    lines += [f"wait {max(1, ms - now)}", "wavstop", "wait 600", "sysex_out"]
    (out / "play.txt").write_text("\n".join(lines) + "\n")
    r = subprocess.run([SIMULATOR, out / "play.txt", out], capture_output=True, text=True, timeout=120)
    if r.returncode:
        raise AssertionError(f"{name} failed:\n{r.stdout}{r.stderr}")
    frames = [protocol.read(bytes.fromhex(line.split("<", 1)[1])) for line in r.stdout.splitlines()
              if line.strip().startswith("sysex< F0 7D 55")]
    statuses = of(frames, "status")
    return sound.read(out / "play.wav")[0], statuses[-1]["counters"] if statuses else {}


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
        sent = [(START_MS + k, bundle(SESSION, k, *(note(t, 69, 0.001, 0.5) for t in ticks[14 * k:14 * k + 14])))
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

    def test_a_sound_other_than_sawtooth_is_silent_and_counted(self):
        x, counters = play("other_sound", [(START_MS, bundle(SESSION, 0, note(2000, 57, 0.3, 0.8, sound="triangle"),
                                                             note(2000, 57, 0.3, 0.8, part=0)))], ms=1000)
        self.assertEqual(max(map(abs, x)), 0)
        self.assertEqual(counted(counters), {"skipped": 2})

    def test_the_release_record_forgets_the_waiting_notes_and_releases_the_others(self):
        x, _ = play("release", [(START_MS, bundle(SESSION, 0, note(2000, 57, 1, 0.8), note(4000, 57, 1, 0.8))),
                                (700, bundle(SESSION, 1, release()))], ms=1500)
        self.assertEqual(len(onsets(x)), 1)
        self.assertLessEqual(abs(ends(x)[0] / RATE - 0.712), 0.008, "released within a block or two of the record")

    def test_a_bundle_from_another_session_is_refused(self):
        x, counters = play("refused", [(START_MS, bundle(1111, 0, note(2000, 57, 0.3, 0.8)))], ms=1000)
        self.assertEqual(max(map(abs, x)), 0)
        self.assertEqual(counted(counters), {"refused": 1})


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
                    self.assertLessEqual(abs(got["gain"] - want.get("controls", {}).get("gain", 0.8)), 1 / 4096)

    def test_the_damaged_notes_of_the_examples_are_not_read(self):
        for name, frame, meaning in examples("to device", "damaged"):
            if meaning["damaged"] in ("overrun", "controls"):
                with self.subTest(name):
                    self.assertEqual(self.read([frame]), [])

    def test_the_writer_of_these_tests_agrees_with_the_examples(self):
        first, meaning = example("the first note of stage 1: a sawtooth a2 of 0.25 s, all at defaults")
        n = meaning["records"][0]
        self.assertEqual(bundle(meaning["session"], meaning["seq"], note(n["time"], n["pitch"], n["duration"])), first)
        gain, meaning = example("a control of an unknown id is skipped, the others are used")
        self.assertEqual(note(4100, 45, 0.25, 0.5)[3:], list(gain[10:-5]), "a note with gain, without the unknown id")


if __name__ == "__main__":
    unittest.main()
