# SPDX-License-Identifier: GPL-3.0-or-later
"""The voice budget (docs/adr/0002) in the simulator: that the sum of the costs never passes the ceiling, whose voice a new note
takes, that nothing about it clicks, and that notes mixed together sound as one by one.

The simulator counts what each frame really played, by the table of costs.c ("load"), and tells which voices were taken
("taken"). It says nothing about the FM-1's processor. The sounds here are triangles, or go through a low-pass: a click would
stand out."""
import functools
import random
import re
import subprocess
import unittest
from pathlib import Path

import protocol
import sound
from protocol import bundle
from test_link import HELLO, SESSION, sysex
from test_notes import BUILD, FULL, LOWEST, RATE, SIMULATOR, steps

CEILING = 7500                                     # 75 % of a core, as the spec has it
COSTS = {name: int(cost) for name, cost in re.findall(r"^    X\((\w+), (\d+), ", (Path(__file__).parent.parent / "costs.c").read_text(), re.M)}
ALWAYS = COSTS["FIXED"] + COSTS["BEFORE"] + COSTS["LIMITER"]            # what the first core pays with nothing playing
PLAIN = COSTS["VOICE"] + COSTS["TRIANGLE"]         # a triangle, without its way into the mix, which is
MIX = COSTS["MIX"]
WAY = MIX + COSTS["DUCK"]                          # and the budget plans it as if the orbit went down at any time
LOW = COSTS["LOWPASS"] + COSTS["TWICE"] + 2 * COSTS["CLIP"]   # the default low-pass, whole
START_MS = 500                                     # the notes' time 0
STEADY = {"drift": 0, "attack": 0.001, "decay": 0.001, "sustain": 1, "release": 0.01}
FADE_MS = 3


def note(ms, pitch, duration, gain=0.5, **controls):
    return ms, protocol.note(round(4 * (START_MS + ms)), pitch, duration, gain, **{**STEADY, **controls})


def play(name, notes, ms, before=(), lead=150, during=(), cores=1):
    """Plays notes, each sent `lead` ms before its time, and returns the recording (left, right, from time 0 on, in 24 bits), the
    most that a frame cost, and the voices taken: (Part, note, level, "released" or "held")."""
    heard, out = record(name, notes, ms, (f"cores {cores}", *before), lead, during)
    return heard, max(loads(out)[-1]), taken_in(out)


def loads(out):
    """What each "load" printed: the most that a frame cost the first core and the second."""
    return [(int(a), int(b)) for a, b in re.findall(r"^\s*load \d+ \d+ (\d+) (\d+)", out, re.M)]


def taken_in(out):
    found = re.findall(r"^\s*taken (\d+) (\S+) (\S+) (released|held)", out, re.M)
    return [(int(p), round(float(n)), float(v), how) for p, n, v, how in found]


def takes(line):
    """The ms that a script's line takes by itself."""
    what, *more = line.split()
    return {"master": 40, "key": 2, "turn": int(more[2]) if what == "turn" else 0}.get(what, 0)


def record(name, notes, ms, before=(), lead=150, during=(), end=()):
    """What play does, on both cores unless `before` says otherwise: returns the recording and what the script printed, with a
    "load" and a "taken" at its end, then the lines of `end`."""
    out = (BUILD / "sim" / "budget" / name).resolve()
    out.mkdir(parents=True, exist_ok=True)
    events = [(100, sysex(HELLO)), *((START_MS + at, line) for at, line in during)]
    events += [(t, sysex(protocol.answer(SESSION, 99, 0))) for t in range(2000, START_MS + ms, 2000)]
    fours = []                                     # (one bundle for four notes, or fewer long ones, sent for the first of them)
    for at, line in notes:
        if not fours or len(fours[-1][1]) == 4 or sum(map(len, fours[-1][1])) + len(line) > 230:
            fours.append((at, []))
        fours[-1][1].append(line)
    events += [(START_MS + max(-300, at - lead), sysex(bundle(SESSION, seq % 128, *four))) for seq, (at, four) in enumerate(fours)]
    began = sum(map(takes, before))
    lines, now = [*before, "record24 play.wav"], began
    for at, line in sorted(events, key=lambda e: e[0]):
        lines += [f"wait {round(at - now)}"] if at > now else []
        now = max(now, at)
        lines.append(line)
        now += takes(line)
    lines += [f"wait {START_MS + ms - now}", "record stop", "load", "taken", *end]
    (out / "play.txt").write_text("\n".join(lines) + "\n")
    r = subprocess.run([SIMULATOR, "play.txt", "."], cwd=out, capture_output=True, text=True, timeout=120)
    if r.returncode:
        raise AssertionError(f"{name} failed:\n{r.stdout}{r.stderr}")
    left, right, _ = sound.read_stereo(out / "play.wav")
    first = RATE * (START_MS - began) // 1000
    return (left[first:], right[first:]), r.stdout


def table():
    out = BUILD / "sim" / "budget"
    out.mkdir(parents=True, exist_ok=True)
    (out / "costs.txt").write_text("costs\n")
    r = subprocess.run([SIMULATOR, "costs.txt", "."], cwd=out, capture_output=True, text=True, timeout=60)
    return {name: (int(cost), how) for name, cost, how in re.findall(r"cost (\w+) (\d+) (\w+)", r.stdout)}


@functools.lru_cache
def cost(before=(), **controls):
    """The most that one note costs, with all that always runs."""
    return play("one", [note(0, 57, 0.1, **controls)], 200, before)[1]


class Costs(unittest.TestCase):
    def test_every_cost_says_whether_it_was_measured(self):
        costs = table()
        self.assertGreater(len(costs), 20)
        for name, (value, how) in costs.items():
            with self.subTest(name):
                self.assertGreater(value, 0)
                self.assertIn(how, ("MEASURED", "ESTIMATED"))
        for name in ("CLIP", "TWICE", "SECOND"):
            self.assertEqual(costs[name][1], "ESTIMATED", f"{name} was never measured on the FM-1 by itself")

    def test_a_note_costs_what_the_fm1_measured(self):
        # issue 122, on 2026-12-26: always, the limiter, a voice, its sawtooth, the default low-pass, into the mix. Always had 100 for a
        # sawtooth of the keys' own then, as costs.c guesses
        self.assertAlmostEqual(cost(lpf=800), 359 - 100 + 43 + 82 + 152 + 702 + 57, delta=20)

    def test_every_sound_costs(self):
        for name in ("sawtooth", "supersaw", "triangle", "square", "pulse", "sine", "white", "pink", "brown"):
            with self.subTest(name):
                self.assertGreater(cost(sound=name), ALWAYS + MIX + COSTS["VOICE"])

    def test_every_filter_and_stage_costs(self):
        low = {"lpf": 800}
        for name, without, controls in (
                ("low-pass", {}, low), ("its envelope", low, {**low, "lpenv": 2}), ("ladder", low, {**low, "ftype": 1}),
                ("high-pass", {}, {"hpf": 200}), ("band-pass", {}, {"bpf": 900}), ("distort", {}, {"distort": 1}),
                ("shape", {}, {"shape": 0.5}), ("fuzz", {}, {"fuzz": 0.5}), ("slide", {}, {"penv": 12}), ("vibrato", {}, {"vib": 5}),
                ("both", {"vib": 5}, {"vib": 5, "penv": 12}), ("unison", {"sound": "supersaw"}, {"sound": "supersaw", "unison": 7})):
            with self.subTest(name):
                self.assertGreater(cost(**controls), cost(**without))
        self.assertGreater(cost(("stereo 1",), sound="supersaw", lpf=800), cost(sound="supersaw", lpf=800) + LOW)

    def test_a_supersaw_without_spread_costs_on_two_cores_what_it_costs_in_mono(self):
        narrow = {"sound": "supersaw", "lpf": 800, "distort": 1, "spread": 0}
        self.assertEqual(cost(("stereo 1",), **narrow), cost(**narrow))
        self.assertGreater(cost(("stereo 1",), **{**narrow, "spread": 0.1}), cost(**narrow) + LOW)

    def test_notes_of_a_part_with_the_same_pan_go_into_the_mix_once(self):
        two = lambda name, one, other: play(name, [note(0, 57, 0.1, **one), note(0, 64, 0.1, **other)], 200)[1]
        apart = two("pans", {"pan": 0.2}, {"pan": 0.3})
        self.assertEqual(two("same_pan", {"pan": 0.2}, {"pan": 0.2}), apart - MIX)
        self.assertEqual(two("two_parts", {"pan": 0.2}, {"pan": 0.2, "part": 2}), apart)


class NeverPastTheCeiling(unittest.TestCase):
    def assert_within(self, most):
        self.assertLessEqual(most, CEILING)
        self.assertGreater(most, 0.8 * CEILING, "and the budget is used")

    def test_chords_of_supersaws_and_fuzz_on_four_parts(self):
        notes = [note(125 * k + 3 * part, 45 + 5 * part + p, 0.12, 0.3, part=part, sound="supersaw", unison=7, lpf=1500, lpenv=2,
                      release=0.5, fuzz=0.6) for k in range(8) for part in (1, 2, 3, 4) for p in (0, 3, 7, 10)]
        for stereo in (0, 1):
            with self.subTest(stereo=stereo):
                _, most, taken = play(f"four_parts_{stereo}", notes, 1300, (f"stereo {stereo}",))
                self.assert_within(most)
                self.assertTrue(taken)

    def test_whatever_comes_and_however_late(self):
        def one(dice, ms):
            kind = dice.choice(("sawtooth", "supersaw", "supersaw", "square", "sine", "white"))
            some = {k: v for k, v in (("lpf", 900), ("hpf", 200), ("distort", 1), ("vib", 5), ("penv", 7), ("fuzz", 0.4),
                                      ("pan", dice.random()), ("ftype", 1), ("bpf", 700)) if dice.random() < 0.35}
            return note(ms, dice.randrange(33, 80), dice.choice((0.004, 0.05, 0.2, 0.6)), 0.2, part=dice.randrange(1, 5), sound=kind,
                        release=dice.choice((0.002, 0.05, 0.8)), decay=0.05, sustain=dice.choice((0, 0.5)), **some)
        for seed in range(16):
            dice = random.Random(seed)
            times = sorted(dice.choice((dice.uniform(0, 1000), 125 * dice.randrange(8))) for _ in range(120))
            # (sent long before, or just before or after their time)
            lead = (150, 6, 2, -10)[seed % 4]
            with self.subTest(seed=seed, lead=lead):
                _, most, _ = play(f"random_{seed}", [one(dice, ms) for ms in times], 1200, (f"stereo {seed // 4 % 2}",), lead)
                self.assert_within(most)

    def test_the_dearest_note_plays_and_takes_everyone(self):
        low = [note(0, LOWEST, 1, 0.3, sound="triangle", part=1 + k % 4) for k in range(24)]
        dear = note(300, 57, 0.3, 0.5, part=4, sound="supersaw", unison=7, ftype=1, lpf=2000, lpenv=1, hpf=100, bpf=900, bpq=0.5,
                    distort=1, vib=5, penv=1, pan=0)
        for name, more in (("mix", {}), ("fuzz", {"fuzz": 0.5})):
            with self.subTest(name):
                _, most, taken = play(f"dearest_{name}", [*low, dear], 700, ("stereo 1",))
                self.assertLessEqual(most, CEILING)
                self.assertTrue(taken)


# The ceiling at which so many triangles of one Part and place fit
def room_for(voices, places=1):
    return (f"ceiling {ALWAYS + PLAIN * voices + WAY * places}",)


tri = functools.partial(note, sound="triangle")


class WhoGivesWay(unittest.TestCase):
    def test_nobody_when_there_is_room(self):
        _, most, taken = play("room", [tri(100 * k, 50 + k, 1) for k in range(4)], 600, room_for(4))
        self.assertEqual(taken, [])
        self.assertEqual(most, ALWAYS + 4 * PLAIN + MIX)

    def test_a_released_voice_first_the_quietest(self):
        # by its level now: 50 is the oldest and held, 52 the first released but loud, 54 the quietest, 56 as far in its release
        # as 54 but louder
        notes = [tri(0, 50, 1, 0.1), tri(10, 52, 0.05, 1, release=1), tri(20, 54, 0.05, 0.2, release=1),
                 tri(30, 56, 0.04, 0.6, release=1), tri(200, 60, 0.3)]
        self.assertEqual([t[1] for t in play("quietest", notes, 600, room_for(4))[2]], [54])
        self.assertEqual([t[1] for t in play("oldest", notes, 600, (*room_for(4), "take oldest"))[2]], [52])

    def test_then_the_oldest_of_the_part_that_uses_most(self):
        notes = [tri(0, 40, 1, part=2), tri(10, 51, 1), tri(20, 52, 1), tri(30, 53, 1), tri(40, 41, 1, part=2), tri(200, 60, 0.3, part=3)]
        self.assertEqual(play("largest", notes, 600, room_for(5, 2))[2][0][:2], (1, 51))

    def test_most_is_by_cost_not_by_number(self):
        # two filtered supersaws cost more than four triangles
        notes = [*(tri(k, 50 + k, 1) for k in range(4)), *(note(10 + k, 40 + k, 1, part=2, sound="supersaw", lpf=900) for k in range(2)),
                 tri(200, 60, 0.3, part=3)]
        taken = play("by_cost", notes, 600, (f"ceiling {ALWAYS + 4 * PLAIN + 2 * (COSTS["VOICE"] + 5 * COSTS["SAWTOOTH"] + LOW) + 2 * WAY}",))[2]
        self.assertEqual([t[:2] for t in taken], [(2, 40)])

    def test_a_note_that_ends_as_the_new_one_starts_counts_as_released(self):
        # a line without gaps beside older held notes
        held = [tri(0, 40 + k, 1.2, part=2) for k in range(3)]
        line = [tri(100 + 125 * k, 60 + k, 0.125, release=0.3) for k in range(8)]
        taken = play("line", [*held, *line], 1300, room_for(4, 2))[2]
        self.assertEqual([t[1] for t in taken], [60 + k for k in range(7)])
        self.assertEqual({t[3] for t in taken}, {"released"})

    def test_the_notes_of_a_very_short_chord_do_not_take_each_other(self):
        # each ends less than a fade after it starts, in the same chord or right after it: still not a released voice
        tails = [tri(10 * k, 50 + k, 0.05, 0.5, release=1) for k in range(4)]
        for ms in (0, 1, 2):                       # between one note and the next
            with self.subTest(ms):
                chord = [tri(300 + ms * k, 60 + k, 0.002, 0.5, release=0.05) for k in range(4)]
                taken = play(f"short_chord_{ms}", [*tails, *chord], 600, room_for(4))[2]
                self.assertEqual(sorted(t[1] for t in taken), [50, 51, 52, 53])

    def test_only_as_many_as_needed(self):
        notes = [*(tri(k, 50 + k, 1) for k in range(6)), note(200, 60, 0.3, part=2, sound="sawtooth", lpf=900)]
        # a filtered note and its way into the mix, for some of six triangles
        needs = COSTS["VOICE"] + COSTS["SAWTOOTH"] + LOW + WAY
        taken = play("needed", notes, 600, (f"ceiling {ALWAYS + 6 * PLAIN + WAY}",))[2]
        self.assertEqual([t[1] for t in taken], [50, 51, 52, 53, 54][:-(-needs // PLAIN)])

    def test_a_voice_already_silent_takes_no_room(self):
        # each ends right before the next begins
        notes = [tri(100 * k, 50 + k, 0.08, release=0.015) for k in range(6)]
        self.assertEqual(play("silent", notes, 800, room_for(1))[2], [])


class ANewNoteAlwaysPlays(unittest.TestCase):
    def test_at_its_time_when_the_budget_is_full(self):
        # the held notes are on the left, the new ones on the right
        held = [tri(0, LOWEST, 1.5, 0.1, part=1, pan=0) for _ in range(8)]
        new = [tri(200 + 100 * k, 69, 0.05, 1, part=2, pan=1) for k in range(5)]
        (_, right), most, taken = play("always", [*held, *new], 900, room_for(8))
        self.assertLessEqual(most, ALWAYS + 8 * PLAIN + MIX)
        self.assertTrue(taken)
        for k in range(5):
            at = RATE * (200 + 100 * k) // 1000
            with self.subTest(k):
                self.assertEqual(max(map(abs, right[at - 200:at - 50])), 0)
                self.assertGreater(sound.rms(right[at + 100:at + 2000]), 0.01)
                first = next(i for i in range(at - 100, len(right)) if right[i])
                self.assertLess(abs(first - at), RATE // 1000 + 2)

    def test_within_a_few_ms_when_it_comes_too_late_for_the_fade(self):
        held = [tri(0, LOWEST, 1.5, 0.1, pan=0) for _ in range(8)]
        late = tri(300, 69, 0.05, 1, part=2, pan=1)
        (_, right), most, _ = play("late", held, 900, room_for(8), during=[(300, sysex(bundle(SESSION, 9, late[1])))])
        self.assertLessEqual(most, ALWAYS + 8 * PLAIN + MIX)
        first = next(i for i, v in enumerate(right) if v)
        self.assertLess(first / RATE, 0.300 + 0.012 + FADE_MS / 1000)

    def test_many_more_at_once_than_fit(self):
        # the last of them play, to the ceiling
        (left, _), most, _ = play("crowd", [note(0, 40 + k % 40, 0.5, 0.1, sound="sine", part=1 + k % 4) for k in range(60)], 700)
        self.assertLessEqual(most, CEILING)
        self.assertGreater(most, 0.95 * CEILING)
        self.assertGreater(sound.rms(left), 0.002)


class NoClicks(unittest.TestCase):
    def test_a_voice_taken_at_any_point_of_its_wave(self):
        level = 1.18 * FULL * 0.5                  # a triangle's peak at gain 0.5
        own = 4 * level * 8.18 / RATE              # its steps
        for ms in (200, 215, 233, 250, 271):
            with self.subTest(ms):
                # (the new note is silent)
                (x, _), _, taken = play(f"click_{ms}", [tri(0, LOWEST, 1), tri(ms, 60, 0.1, 0, part=2)], 600, room_for(1))
                self.assertEqual(len(taken), 1)
                at = RATE * ms // 1000
                self.assertEqual(max(map(abs, x[at + 100:])), 0, "it is gone")
                self.assertLess(steps(x, at - 400, at + 200), own + 1.2 * level / 128)

    def test_a_chord_that_takes_a_chord(self):
        # all of eight voices at once, and once more while they are young
        level = 1.18 * FULL * 0.1
        notes = [tri(ms, LOWEST, 1, 0.1, attack=0.01, part=1 + part) for part, ms in enumerate((0, 230, 236)) for _ in range(8)]
        (x, _), most, taken = play("chords", notes, 600, room_for(8))
        self.assertLessEqual(most, ALWAYS + 8 * PLAIN + MIX)
        self.assertGreaterEqual(len(taken), 16)
        self.assertLess(steps(x, 1000, RATE // 2), 8 * (4 * level * 8.18 / RATE + 1.2 * level / 128))

    def test_a_gated_supersaw_chord_loses_only_its_tails(self):
        # as a trance gate plays it: every note struck again at each open sixteenth, for 0.7 of it
        sixteenth = 60000 / 138 / 4
        gate = (1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 0, 1)
        chord = functools.partial(note, sound="supersaw", lpf=700, attack=0.004, release=0.4)
        ms = round(16 * sixteenth) + 100
        for stereo, pitches in ((0, (45, 57, 60, 64)), (1, (45, 60))):   # (each as many as fit)
            with self.subTest(stereo=stereo):
                notes = [chord(sixteenth * k, p, 0.7 * sixteenth / 1000, 0.3) for k, on in enumerate(gate) if on for p in pitches]
                before = (f"stereo {stereo}",)
                (x, _), most, taken = play(f"gate_{stereo}", notes, ms, before)
                (free, _), _, none = play(f"gate_free_{stereo}", notes, ms, (*before, "ceiling 100000", "guard 0"))
                self.assertLessEqual(most, CEILING)
                self.assertEqual(none, [])
                self.assertGreater(len(taken), 5 * len(pitches))
                self.assertEqual({t[3] for t in taken}, {"released"})
                # what is missing is the tails that were taken: smooth too, where a cut would leave an edge
                gone = [p - q for p, q in zip(free, x)]
                self.assertGreater(sound.peak(gone), 0.005)
                self.assertLess(steps(x, 0, len(x)), 1.1 * steps(free, 0, len(free)))
                self.assertLess(steps(gone, 0, len(gone)), 1.1 * steps(free, 0, len(free)))


class MixedTogether(unittest.TestCase):
    """The notes of a Part with the same pan are added before they go to their place."""

    def test_it_sounds_as_one_by_one(self):
        for name, before, controls in (
                ("plain", (), {}), ("pan", (), {"pan": 0.3}), ("supersaw", (), {"sound": "supersaw", "pan": 0.8}),
                ("stereo", ("stereo 1",), {"sound": "supersaw", "pan": 0.8}),
                ("filtered", (), {"lpf": 900, "lpq": 9, "distort": 1, "pan": 0.6, "postgain": 0.7})):
            with self.subTest(name):
                notes = [note(37 * k, p, 0.3, 0.2, **controls) for k, p in enumerate((45, 52, 57, 61))]
                both, most, _ = play(f"mix_{name}", notes, 600, before)
                alone = [play(f"mix_{name}_{k}", [n], 600, before)[0] for k, n in enumerate(notes)]
                for side in (0, 1):
                    self.assertGreater(sound.peak(both[side]), 0.005)
                    worst = max(abs(v - sum(parts)) for v, *parts in zip(both[side], *(a[side] for a in alone)))
                    # (each recording is rounded to 24 bits)
                    self.assertLess(worst, 6 / 2 ** 23)


class Sides(unittest.TestCase):
    """The low-passes and distortions that voices take when they begin (sides.c), fewer than the voices. FREE lifts the ceiling, below
    which held notes never use them all."""
    FREE = ("ceiling 100000", "guard 0")

    def held(self, control, voices, wave="sine", **more):
        """So many held notes, and a last one at 200 ms, heard on the right only: where it begins, in frames from its time."""
        some = {"lpf": {"lpf": 3000}, "distort": {"distort": 0.5}}[control]
        crowd = [note(k, 40, 0.4, 0.01, sound=wave, part=1, pan=0, **some, **more) for k in range(voices)]
        last = note(200, 69, 0.1, 0.5, sound="sine", part=2, pan=1, **some)
        (_, right), _, _ = play(f"sides_{control}_{voices}_{wave}", [*crowd, last], 700, self.FREE)
        return next((k for k, x in enumerate(right) if abs(x) > 1e-4), None) - RATE * 200 // 1000

    def test_the_last_one_free_is_used(self):
        self.assertLess(self.held("lpf", 35), 50)
        self.assertLess(self.held("lpf", 17, "supersaw"), 50)   # (two each)

    def test_a_note_waits_for_one_and_then_plays(self):
        # the held ones begin a millisecond apart and end from 400 ms on, with a release of 10 ms at least
        for control, voices, wave in (("lpf", 36, "sine"), ("lpf", 18, "supersaw"), ("distort", 24, "supersaw")):
            with self.subTest(control, wave=wave):
                waited = self.held(control, voices, wave, release=0.01)
                self.assertGreater(waited, RATE * 200 // 1000)
                self.assertLess(waited, RATE * 225 // 1000)

    def test_bursts_of_short_notes_all_play(self):
        # more in one block than there are low-passes: each is heard, some a block or two later
        notes = [note(300 + 100 * k + 0.2 * j, 60 + j % 12, 0.002, 0.05, sound="sine", part=1 + j % 4, lpf=4000, release=0.001, decay=0.001)
                 for k in range(3) for j in range(40)]
        (x, _), _, taken = play("sides_burst", notes, 700, self.FREE)
        self.assertEqual(taken, [])
        # (what 40 notes add up to is not 40 times one: their energy is, about)
        one = play("sides_one", notes[:1], 400, self.FREE)[0][0]
        for k in range(3):
            energy = sum(v * v for v in x[RATE * (298 + 100 * k) // 1000:RATE * (390 + 100 * k) // 1000])
            self.assertGreater(energy, 20 * sum(v * v for v in one))


if __name__ == "__main__":
    unittest.main()
