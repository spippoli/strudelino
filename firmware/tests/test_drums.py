# SPDX-License-Identifier: GPL-3.0-or-later
"""The Drums Engine (drums.c) in the simulator: its sounds against the levels of the prototype that the user chose, what ends a hit,
and its place in the budget."""
import itertools
import math
import random
import unittest
from concurrent.futures import ProcessPoolExecutor

import limits
import protocol
import sound
from reference_sounds import DRUM_LOOPS, FIRST, play_phrase
from test_budget import ALWAYS, CEILING, COSTS, MIX, START_MS, WAY, loads, note, taken_in
from test_delay import at, bundle, OPEN, play, RATE

SOUNDS = "bd sd hh oh cp rim lt mt ht cr rd".split()
MODEL = {**dict.fromkeys(("bd", "lt", "mt", "ht"), "KICK"), **dict.fromkeys(("sd", "rim"), "SNARE"), "cp": "CLAP",
         **dict.fromkeys(("hh", "oh", "cr", "rd"), "METAL")}
# The energy of each hit at gain 1 and at 52/127 in the prototype of https://github.com/spippoli/strudelino/issues/9 (kit.c), in dB
# of a second at full scale. There a note of the Synth at full gain goes to 0.4, and here to 0.25.
ENERGY = {                                          # (in the order of SOUNDS)
    "techno": ((-16.57, -22.31), (-27.52, -34.58), (-39.09, -46.61), (-32.33, -39.90), (-30.07, -37.41), (-30.53, -37.50),
               (-20.67, -27.46), (-21.92, -28.80), (-23.19, -30.16), (-22.43, -29.65), (-32.42, -40.10)),
    "trance": ((-18.65, -24.55), (-26.75, -33.82), (-37.64, -44.99), (-28.82, -36.25), (-26.99, -34.20), (-31.59, -38.58),
               (-21.01, -27.85), (-22.27, -29.20), (-23.54, -30.55), (-20.92, -28.03), (-32.65, -40.34)),
    "garage": ((-21.11, -27.28), (-27.41, -34.22), (-43.86, -51.49), (-36.77, -44.42), (-29.58, -36.68), (-31.87, -38.84),
               (-22.42, -29.31), (-23.46, -30.43), (-24.66, -31.71), (-25.82, -33.27), (-35.02, -42.73)),
    "punk": ((-18.56, -24.29), (-21.41, -27.92), (-35.96, -43.39), (-28.52, -36.00), (-26.34, -32.96), (-28.23, -35.17),
             (-18.71, -25.24), (-19.71, -26.34), (-20.66, -27.37), (-19.72, -26.58), (-31.63, -39.29)),
}
KITS = list(ENERGY)
# and of its loops, in dB (rms). That of garage was played 84/64 louder there, after the saturation of the Part
LOOPS = {"techno": -13.11, "trance": -14.97, "garage": -17.09 - 20 * math.log10(84 / 64), "punk": -13.34}
SYNTH = 20 * math.log10(0.25 / 0.4)


EVERY = list(itertools.product(range(4), SOUNDS))


def hit(ms, name, gain=1, duration=0, **controls):
    return ms, protocol.note(round(4 * (START_MS + ms)), 0, duration, gain, sound=name, part=0, **controls)


def volumes(job):
    """How far from its own volume, in dB, distort takes a hit."""
    kit, name, gain = job
    plain, *dirty = (energy(play(f"drum_volume_{kit}_{name}_{gain}", [hit(0, name, gain, kit=kit, **c)], 3900)[0])
                     for c in ({}, *({"distort": d} for d in (0, 1, 2, 3))))
    return [e - plain for e in dirty]


def energy(x):
    return 10 * math.log10(sum(s * s for s in x) / 44100 + 1e-20)


def highs(x):
    """What is left of x after three differences: a click stands out, and a kick does not."""
    for _ in range(3):
        x = [b - a for a, b in zip(x, x[1:])]
    return max(map(abs, x))


class Sounds(unittest.TestCase):
    def test_each_is_as_loud_as_in_the_prototype(self):
        for (kit, energies), (k, name), (i, gain) in itertools.product(enumerate(ENERGY.values()), enumerate(SOUNDS), enumerate((1, 52 / 127))):
            with self.subTest(name, kit=KITS[kit], gain=gain):
                left, right, _ = play("drum_level", [hit(0, name, gain, kit=kit)], 3900)
                self.assertEqual(left, right)
                self.assertAlmostEqual(energy(left), energies[k][i] + SYNTH, delta=1)

    def test_each_begins_at_its_time_and_ends_by_itself_in_silence(self):
        for kit, name in EVERY:
            with self.subTest(name, kit=kit):
                left, right, _ = play("drum_ends", [hit(0, name, kit=kit)], 4500)
                self.assertEqual(sound.clipped(left, right), 0)
                self.assertGreater(sound.peak(left[:100]), 0.1 * sound.peak(left))
                self.assertEqual(sound.peak(left[round(4.4 * RATE):]), 0)
                last = max(i for i, s in enumerate(left) if abs(s) > 1e-5)
                self.assertLess(highs(left[last - 1000:last + 100]), 1.2 * highs(left[last - 3000:last - 1000]) + 1e-6, "no click")

    def test_nothing_is_left_at_0_hz(self):
        for kit, name in EVERY:
            with self.subTest(name, kit=kit):
                left, _, _ = play("drum_dc", [hit(50, name, kit=kit)], 1500)
                self.assertLess(abs(sum(left)) / RATE, 2e-5)

    def test_two_hits_are_not_the_same_noise(self):
        left, _, _ = play("drum_twice", [hit(0, "hh"), hit(300, "hh")], 600)
        a, b = at(left, 0), at(left, 0.3)
        self.assertGreater(sound.rms([p - q for p, q in zip(a, b)]), 0.5 * sound.rms(a))
        self.assertAlmostEqual(energy(a), energy(b), delta=1.5)

    def test_the_loop_is_as_loud_as_the_prototypes_and_never_clips(self):
        for reference in DRUM_LOOPS:
            kit = reference.name.removeprefix("drums_")
            with self.subTest(kit):
                left, right, rate = sound.read_stereo(play_phrase(reference))
                loop = left[round(FIRST * rate):][:round(reference.seconds * rate)]
                self.assertEqual(sound.clipped(left, right), 0)
                self.assertAlmostEqual(20 * math.log10(sound.rms(loop)), LOOPS[kit] + SYNTH, delta=limits.DRUM_LEVEL_OFF)

    def test_each_hit_has_its_own_kit(self):
        kits = (0, 3, 1, 2)
        together, _, _ = play("drum_kits", [hit(600 * k, "sd", kit=kit) for k, kit in enumerate(kits)], 2400)
        for k, kit in enumerate(kits):
            alone = energy(at(play("drum_kit", [hit(0, "sd", kit=kit)], 600)[0], 0, 0.5))
            self.assertAlmostEqual(energy(at(together, 0.6 * k, 0.5)), alone, delta=0.5)
        techno = play("drum_techno", [hit(0, "bd")], 300)[0]
        for kit in (0, 4, 99):               # (a Kit that is not there is the first)
            self.assertEqual(play("drum_kit", [hit(0, "bd", kit=kit)], 300)[0], techno)

    def test_between_far_hits_the_noise_is_under_the_limit(self):
        left, _, _ = play("drum_noise", [hit(0, n) for n in SOUNDS] + [hit(4300, "bd")], 4400)
        self.assertLess(20 * math.log10(sound.rms(at(left, 4)) + 1e-9), limits.NOISE)


class Ends(unittest.TestCase):
    def test_a_new_hit_ends_the_one_before(self):
        for kit, name in EVERY:
            for ms in (30, 71, 150):
                with self.subTest(name, kit=kit, ms=ms):
                    # (the first of each pair is silent, so that the last sounds the same alone)
                    both, _, _ = play("drum_choke", [hit(0, name, kit=kit), hit(ms, name, 0.8, kit=(kit + 1) % 4)], ms + 400)
                    alone, _, _ = play("drum_alone", [hit(0, name, 0, kit=kit), hit(ms, name, 0.8, kit=(kit + 1) % 4)], ms + 400)
                    old, _, _ = play("drum_old", [hit(0, name, kit=kit)], ms + 400)
                    k = round(ms * RATE / 1000)
                    left = [p - q for p, q in zip(both, alone)]
                    self.assertEqual(both[:k - 200], old[:k - 200])
                    # (what is left is the slow way back of the Part's lows, below 10 Hz)
                    self.assertLess(highs(left[k + 40:]), 1e-4)
                    self.assertLess(highs(left[k - 200:k + 40]), max(1.1 * highs(old[k - 400:k + 40]), 0.003))

    def test_hh_ends_oh_and_nothing_else_does(self):
        for first, last, ends in (("oh", "hh", True), ("hh", "oh", False), ("cr", "hh", False), ("oh", "cr", False), ("lt", "mt", False)):
            # (in another Kit too)
            with self.subTest(first, last=last):
                _, _, out = play("drum_hats", [hit(0, first), hit(30, last, kit=2)], 100, (*OPEN, "cores 1"),
                                 during=((20, "load"), (60, "load")))
                own = lambda n: COSTS[MODEL[n]] + COSTS["HIT"] + (MODEL[n] != "METAL") * COSTS["ONCE"]
                self.assertEqual(loads(out)[-1][0], ALWAYS + COSTS["DRUMS"] + MIX + own(last) + (0 if ends else own(first)))

    def test_decay_takes_a_hit_to_nothing_in_a_line(self):
        for name in ("oh", "cr", "lt"):
            whole, _, _ = play("drum_whole", [hit(0, name, 0.1)], 400)
            for decay in (0.1, 0.3):
                with self.subTest(name, decay=decay):
                    x, _, _ = play("drum_decay", [hit(0, name, 0.1, decay=decay)], 500)
                    for part in (0.2, 0.5, 0.8):
                        t = part * decay
                        found = sound.rms(at(x, t - 0.005, 0.01)) / sound.rms(at(whole, t - 0.005, 0.01))
                        self.assertAlmostEqual(found, 1 - part, delta=0.05)
                    self.assertLess(sound.peak(at(x, decay + 0.001, 0.1)), 0.002)

    def test_with_clip_a_hit_ends_at_the_shorter_of_the_two(self):
        for duration, decay, end in ((0.1, None, 0.1), (0.1, 0.3, 0.1), (0.3, 0.1, 0.1), (0, 0.1, 0.1), (5, None, None)):
            with self.subTest(duration=duration, decay=decay):
                x, _, _ = play("drum_clip", [hit(0, "cr", 1, duration, **({} if decay is None else {"decay": decay}))], 500)
                x = [b - a for a, b in zip(x, x[1:])]   # (without the slow way back of the Part's lows)
                self.assertGreater(sound.peak(at(x, 0.09, 0.008)), 0.003)
                after = sound.peak(at(x, 0.112, 0.3))
                (self.assertLess if end else self.assertGreater)(after, 1e-3)
        whole, _, _ = play("drum_long", [hit(0, "cr", 1, 5)], 3500)
        self.assertEqual(whole, play("drum_whole", [hit(0, "cr")], 3500)[0])

    def test_a_stop_ends_them(self):
        for name in ("bd", "cr"):
            x, _, _ = play("drum_stop", [hit(0, name), hit(400, "sd")], 600, during=((100, bundle(protocol.release())),))
            y = [b - a for a, b in zip(x, x[1:])]   # (without the Part's slow lows)
            self.assertGreater(sound.peak(at(y, 0.09, 0.01)), 0.0005)
            self.assertLess(sound.peak(at(y, 0.125, 0.4)), 1e-4)


class Notes(unittest.TestCase):
    def test_gain_and_postgain_are_one_level(self):
        a, b = (play("drum_gain", [hit(0, "sd", g, postgain=p)], 300)[0] for g, p in ((0.8, 0.5), (0.4, 1)))
        self.assertLess(max(abs(p - q) for p, q in zip(a, b)), 2e-4)

    def test_pan_is_that_of_every_mono_sound(self):
        for pan in (0, 0.2, 0.5, 1):
            left, right, _ = play("drum_pan", [hit(0, "hh", 0.1, pan=pan)], 100)
            whole = play("drum_middle", [hit(0, "hh", 0.1)], 100)[0]
            for x, share in ((left, math.cos(pan * math.pi / 2)), (right, math.sin(pan * math.pi / 2))):
                self.assertAlmostEqual(sound.rms(x) / sound.rms(whole), share, delta=0.02)

    def test_the_high_pass_is_strudels_at_the_rate_of_each_drum(self):
        # (quiet, so that the Part's saturation adds nothing. An hpq is not a drum's)
        for name, hz in (("sd", 3000), ("cp", 1200), ("cr", 7000)):
            plain, high = sound.spectra(*(play("drum_hpf", [hit(0, name, 0.02, **c)], 250)[0][:8192] for c in ({}, {"hpf": hz, "hpq": 20})))
            for f in (hz / 2, hz / 1.4, hz, 2 * hz):
                with self.subTest(name, f=f):
                    w, w0, q = 2 * math.pi * f / RATE, 2 * math.pi * hz / RATE, 10 ** (1 / 20)
                    z, alpha, c = complex(math.cos(w), -math.sin(w)), math.sin(w0) / (2 * q), math.cos(w0)
                    want = abs((1 + c) / 2 * (1 - z) ** 2 / (1 + alpha - 2 * c * z + (1 - alpha) * z * z))
                    a, b = (sum(x[round(0.97 * f / RATE * 8192):round(1.03 * f / RATE * 8192) + 1]) for x in (plain, high))
                    found = math.sqrt(b / a)
                    self.assertAlmostEqual(20 * math.log10(found / want), 0, delta=1)

    def test_delay_and_room_take_a_hit_after_its_postgain_wherever_its_pan_is(self):
        def sent(name, **c):
            left, right, _ = play("drum_send", [hit(0, "rim", 0.3, delaytime=0.3, delayfeedback=0, roomsize=1, **c)], 700)
            return [p - q for p, q in zip(left, play("drum_unsent", [hit(0, "rim", 0.3, **{k: v for k, v in c.items() if k in ("pan", "postgain")})], 700)[0])]
        dry = at(play("drum_unsent", [hit(0, "rim", 0.3)], 100)[0], 0)
        whole = sent("delay", delay=0.5)
        self.assertAlmostEqual(sound.rms(at(whole, 0.3)) / sound.rms(dry), 0.5, delta=0.06)
        self.assertAlmostEqual(sound.rms(at(sent("delay", delay=0.5, postgain=0.5), 0.3)) / sound.rms(at(whole, 0.3)), 0.5, delta=0.02)
        self.assertAlmostEqual(sound.rms(at(sent("delay", delay=0.5, pan=1), 0.3)) / sound.rms(at(whole, 0.3)), 1, delta=0.02)
        rooms = [sound.rms(at(sent("room", room=r), 0.1, 0.3)) for r in (0.8, 0.4)]
        self.assertGreater(rooms[0], 1e-4)
        self.assertAlmostEqual(rooms[1] / rooms[0], 0.5, delta=0.01)

    def test_what_drums_do_not_have_is_ignored(self):
        whole = play("drum_plain", [hit(0, "sd")], 300)[:2]
        ignored = {"attack": 0.1, "sustain": 0.1, "release": 1, "lpf": 300, "bpf": 300, "fuzz": 1, "vib": 5, "penv": 12, "fm": 3, "drift": 50, "unison": 7,
                   "pw": 0.9}
        self.assertEqual(whole, play("drum_ignores", [hit(0, "sd", **ignored)], 300)[:2])
        higher = START_MS, protocol.note(4 * START_MS, 72, 0, 1, sound="sd", part=0)
        self.assertEqual(whole, play("drum_pitch", [(0, higher[1])], 300)[:2])

    def test_only_on_the_drum_part_and_nothing_else_there(self):
        for name, part in (("bd", 1), ("sd", 4), ("sawtooth", 0), ("fm", 0)):
            with self.subTest(name, part=part):
                x = play("drum_part", [(0, protocol.note(4 * START_MS, 57, 0.2, 1, sound=name, part=part))], 300)[0]
                self.assertEqual(sound.peak(x), 0)

    def test_the_shared_example_of_the_controls(self):
        frame, meaning = protocol.example("a distorted kick, a hat through the high-pass, a clap into the delay and the reverb")
        mine = [hit(0, r["sound"], None, **r["controls"]) for r in meaning["records"]]
        records, k = [], 7
        while k < len(frame) - 2:
            length = 3 + (frame[k + 1] << 7 | frame[k + 2])
            records.append([*frame[k:k + 4], *protocol.u14(4 * START_MS), *frame[k + 6:k + length]])
            k += length
        self.assertEqual(len(records), 3)
        self.assertEqual(play("drum_shared", [(0, r) for r in records], 900)[:2], play("drum_shared_mine", mine, 900)[:2])

    def test_the_shared_example_plays_every_sound(self):
        records = protocol.example("every drum sound once, in the four Kits; natural length unless decay or clip")[1]["records"]
        self.assertEqual([r["sound"] for r in records], SOUNDS)
        first = records[0]["time"]
        times = [(r["time"] - first) / 4 for r in records]
        notes = [hit(ms, r["sound"], duration=r["duration"], **r["controls"]) for ms, r in zip(times, records)]
        x, _, _ = play("drum_example", notes, 500)
        silent, _, _ = play("drum_example_first", notes[:1], 500)
        for ms in times:
            with self.subTest(ms):
                self.assertGreater(sound.peak(at(x, ms / 1000, 0.02)), 0.005)
        self.assertGreater(sound.rms(x), sound.rms(silent))


class Distortion(unittest.TestCase):
    def test_it_keeps_the_volume(self):
        jobs = [(kit, name, gain) for kit, name in EVERY for gain in (0.4, 0.8)]
        with ProcessPoolExecutor() as pool:
            for job, off in zip(jobs, pool.map(volumes, jobs)):
                with self.subTest(job):
                    self.assertLess(max(map(abs, off)), 2.2)

    def test_it_acts_on_its_hit_only(self):
        # the hat on the other side is the same to the bit
        hats = [hit(125 * k, "hh", 0.5, pan=1) for k in range(1, 5)]
        kick = lambda **c: [hit(0, "bd", pan=0, **c), hit(250, "bd", pan=0, **c)]
        (soft, plain), (hard, beside) = (play("drum_beside", sorted(hats + kick(**c), key=lambda n: n[0]), 700)[:2] for c in ({}, {"distort": 3}))
        self.assertGreater(max(abs(p - q) for p, q in zip(soft, hard)), 0.02)
        self.assertLess(max(abs(p - q) for p, q in zip(plain, beside)), 1e-6)

    def test_its_volume_and_shape(self):
        base = play("drum_dirt", [hit(0, "sd", 0.2, distort=2)], 300)[0]
        half = play("drum_dirt", [hit(0, "sd", 0.2, distort=2, distortvol=0.5)], 300)[0]
        self.assertAlmostEqual(energy(half) - energy(base), 20 * math.log10(0.5), delta=0.2)
        shape = play("drum_dirt", [hit(0, "sd", 0.2, shape=math.tanh(1))], 300)[0]   # (a drive of exp(2))
        self.assertAlmostEqual(energy(shape), energy(base), delta=0.05)

    def test_it_neither_clicks_nor_leaves_anything_at_0_hz(self):
        for kit, name in EVERY:
            for more in ({}, {"decay": 0.08}, {"decay": 0.3, "hpf": 200}):
                with self.subTest(name, kit=kit, **more):
                    left, right, _ = play("drum_dirty", [hit(50, name, distort=3, kit=kit, **more)], 4300)
                    self.assertEqual(sound.clipped(left, right), 0)
                    first, last = (f(i for i, s in enumerate(left) if abs(s) > 1e-5) for f in (min, max))
                    loud = highs(left[first:last])
                    self.assertLess(highs(left[last - 1000:last + 100]), 0.05 * loud, "at the end")
                    self.assertLess(highs(left[first - 100:first + 20]), 1.05 * highs(left[first:first + 2000]), "at the start")
                    self.assertLess(abs(sum(left)) / RATE, 1e-4)


class Budget(unittest.TestCase):
    def test_each_costs_what_the_table_says(self):
        for kit, name in EVERY:
            with self.subTest(name, kit=kit):
                out = play("drum_cost", [hit(0, name, kit=kit)], 40, (*OPEN, "cores 1"))[2]
                own = COSTS[MODEL[name]] + COSTS["HIT"] + (0 if MODEL[name] == "METAL" else COSTS["ONCE"])
                self.assertEqual(loads(out)[-1][0], ALWAYS + COSTS["DRUMS"] + MIX + own)

    def test_its_filters_cost_twice_as_much_at_twice_the_rate(self):
        for name in ("lt", "rim", "cp", "oh"):
            loads_with = [loads(play("drum_filters", [hit(0, name, **c)], 40, (*OPEN, "cores 1"))[2])[-1][0]
                          for c in ({}, {"hpf": 300}, {"distort": 1}, {"shape": 0.2, "hpf": 300})]
            high, dirt = COSTS["HIT_HIGHPASS"], COSTS["HIT_DISTORT"]
            rate = 1 if name == "oh" else 2
            self.assertEqual([n - loads_with[0] for n in loads_with], [0, rate * high, rate * dirt, rate * (high + dirt)], name)

    def test_with_the_same_pan_and_sends_they_are_mixed_once(self):
        def many(**c):
            return loads(play("drum_sends", [hit(0, n, delay=0.2, room=0.1, **{k: v * i for k, v in c.items()}) for i, n in enumerate(SOUNDS)], 20,
                              (*OPEN, "cores 1", "ceiling 16383", "guard 0"))[2])[-1][0]
        self.assertEqual(many(pan=0.1) - many(), 10 * (MIX + 2 * COSTS["SEND"]))

    def test_with_the_same_pan_they_are_mixed_once(self):
        same, apart = (loads(play("drum_mix", [hit(0, n, pan=p * k) for k, n in enumerate(SOUNDS)], 20, (*OPEN, "cores 1", "ceiling 16383", "guard 0"))[2])[-1][0]
                       for p in (0, 0.1))
        self.assertEqual(apart - same, 10 * MIX)

    def test_the_ceiling_is_never_passed_whatever_comes(self):
        for seed in range(12):
            dice = random.Random(seed)

            def one(ms):
                if dice.random() < 0.6:
                    return hit(ms, dice.choice(SOUNDS), 0.3, dice.choice((0, 0, 0.05)), pan=dice.choice((0.5, dice.random())),
                               **({"distort": 2, "hpf": 100} if dice.random() < 0.3 else {}), **({"delay": 0.2} if dice.random() < 0.2 else {}))
                return note(ms, dice.randrange(33, 80), dice.choice((0.05, 0.4)), 0.2, part=dice.randrange(1, 5), lpf=900,
                            sound=dice.choice(("sawtooth", "supersaw", "fm")), release=dice.choice((0.01, 0.6)), fm=2,
                            **({"fuzz": 0.4} if dice.random() < 0.1 else {}))
            notes = [one(ms) for ms in sorted(dice.choice((dice.uniform(0, 1000), 125 * dice.randrange(8))) for _ in range(150))]
            with self.subTest(seed=seed):
                out = play(f"drum_random_{seed}", notes, 1200, (*OPEN, f"cores {1 + seed % 2}", "guard 0"), lead=(150, 6, 2)[seed % 3])[2]
                self.assertLessEqual(max(loads(out)[-1]), CEILING)

    def test_a_tail_goes_before_a_held_note_and_a_drum_like_any_voice(self):
        held = [note(k, 40 + k, 1.5, 0.1) for k in range(3)]
        room = f"ceiling {ALWAYS + COSTS['DRUMS'] + 2 * WAY + 3 * (COSTS['VOICE'] + COSTS['SAWTOOTH']) + COSTS['METAL'] + COSTS['HIT']}"
        # after a second the cymbal is a tail; before, it is a voice, of the Part that uses least
        for ms, who in ((1100, 0), (100, 1)):
            with self.subTest(ms):
                out = play("drum_taken", [*held, hit(5, "cr"), note(ms, 70, 0.1, 0.1)], ms + 100, (*OPEN, "cores 1", room, "guard 0"))[2]
                self.assertEqual(taken_in(out)[0][0], who)
        alone = f"ceiling {ALWAYS + COSTS['DRUMS'] + WAY + COSTS['KICK'] + COSTS['HIT'] + COSTS['ONCE'] + 100}"
        out = play("drum_takes", [hit(0, "bd"), hit(100, "sd")], 200, (*OPEN, "cores 1", f"ceiling {int(alone.split()[1]) + 200}", "guard 0"))[2]
        self.assertEqual([t[0] for t in taken_in(out)], [0])

    def test_more_hits_in_a_moment_than_there_is_room_for_all_play(self):
        notes = [hit(k * 2, SOUNDS[k % 11], 0.3) for k in range(66)]
        x, _, out = play("drum_rush", [*notes, hit(300, "sd")], 500, (*OPEN, "guard 0"))
        self.assertLessEqual(max(loads(out)[-1]), CEILING)
        self.assertGreater(sound.peak(at(x, 0.3, 0.01)), 0.05)


if __name__ == "__main__":
    unittest.main()
