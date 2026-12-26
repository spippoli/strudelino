# SPDX-License-Identifier: GPL-3.0-or-later
"""The keys (keys.c, front.c) in the simulator: they play the last sound of a Part, as a note of the pattern would, for as long as they are
down. PRESETS chooses the Part, OCT- and OCT+ move them, and their lights say what they can play."""
import unittest

import protocol
import sound
from protocol import bundle, goodbye, keys_sounds, knob, release
from test_link import Device, HELLO, of, SESSION
from test_notes import a, ends, onsets, RATE, run, START_MS
from test_simulator import BUILD, HERE

BLOCK = 256
KEY_A3 = 4                                         # MIDI note 57
STEADY = {"drift": 0, "attack": 0.001, "decay": 0.001, "sustain": 1, "release": 0.01, "gain": 0.5}
NOTE_MS = 500                                      # when the pattern's notes start: Device time 2000
KEY_MS = 1000                                      # when the key goes down
WHITE = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18]     # the first eleven white keys, from F
DRUMS = ["bd", "sd", "hh", "oh", "cp", "rim", "lt", "mt", "ht", "cr", "rd"]


def note(pitch, duration, at=NOTE_MS, **controls):
    return protocol.note(4 * at, pitch, duration, **{**STEADY, **controls})


def play(name, records, keys, ms=2000, sent=(), before=(), **more):
    """Records of a pattern, then keys: (ms, script line) pairs. Returns both channels, from the start, in 24 bits."""
    path = (BUILD / "sim" / "keys" / f"{name}.wav").resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    bundles = [(START_MS, bundle(SESSION, 0, *records))] if records else []
    lines, spent = [], 0                           # (each line about a key takes some time)
    for at, line in sorted(keys):
        lines.append((at - spent, line))
        spent += 90 if line.startswith("tapkey") else 2 if line.startswith("key") else 0
    run(f"keys_{name}", [*bundles, *sent], ms, before=["stereo 1", f"record24 {path}"], during=[*lines, (ms - spent, "record stop")], **more)
    left, right, _ = sound.read_stereo(path)
    return left, right


def held(key=KEY_A3, start=KEY_MS, stop=KEY_MS + 500):
    return [(start, f"key {key} down"), (stop, f"key {key} up")]


def window(x, ms, length=0.2):
    return tuple(side[int(ms * RATE / 1000):int(ms * RATE / 1000 + length * RATE)] for side in x)


def loud(x, ms, length=0.2):
    """In dB."""
    return sound.level(*window(x, ms, length))


class Sound(unittest.TestCase):
    def assert_as_the_pattern(self, name, controls, within=0.3, at=KEY_MS + 250):
        """A key plays what a note of the pattern with this sound plays: the same in level and in each side, `at` a time after its start."""
        x = play(name, [note(57, 0.1, **controls)], held())
        y = play(f"{name}_pattern", [note(57, 0.5, at=KEY_MS, **controls)], [])
        for side in 0, 1:
            mine, its = (sound.rms(window(z, at)[side]) for z in (x, y))
            self.assertGreater(its, 1e-4)
            self.assertLess(abs(sound.db(mine / its)), within, f"side {side}")
        first, tenth = ([abs(sound.tone(window(z, at)[0], RATE, h * a(57))) for h in (1, 5)] for z in (x, y))
        for mine, its in zip(first, tenth):
            if its > 1e-4:
                self.assertLess(abs(sound.db(mine / its)), 2 * within)

    def test_a_key_plays_the_last_sound_with_all_its_controls(self):
        for name, controls in (("plain", {}), ("filtered", {"lpf": 700, "lpq": 8, "lpenv": 2, "lpdecay": 0.1, "lpsustain": 0.5}),
                               ("ladder", {"lpf": 500, "ftype": 1, "drive": 1, "lpq": 5}), ("panned", {"pan": 0.2, "gain": 0.2}),
                               ("fm", {"sound": "fm", "fm": 2, "fmh": 2, "fmdecay": 0.1, "fmsustain": 0.4}),
                               ("distorted", {"distort": 1.5, "hpf": 200}), ("fuzzed", {"fuzz": 0.3}), ("quiet", {"gain": 0.05}),
                               ("supersaw", {"sound": "supersaw", "unison": 1}), ("sends", {"delay": 0.6, "delaytime": 0.05, "room": 0.4})):
            with self.subTest(name):
                self.assert_as_the_pattern(name, controls)

    def test_with_nothing_played_it_is_a_sawtooth(self):
        x = play("nothing", [], held())
        tone = window(x, KEY_MS + 250, 0.05)[0]
        self.assertLess(abs(abs(sound.tone(tone, RATE, a(57))) / sound.rms(tone) - 1.10), 0.05)

    def test_it_follows_the_sound_as_the_pattern_changes(self):
        def heard(name, *records):
            return loud(play(name, records, held()), KEY_MS + 250)
        quiet, both = note(57, 0.1, gain=0.1), note(57, 0.1, at=NOTE_MS + 150, gain=0.4)
        self.assertAlmostEqual(heard("changed", quiet, both) - heard("unchanged", quiet), 12.04, delta=0.3)

    def test_a_silent_step_is_not_the_last_sound(self):
        alone = loud(play("not_silent", [note(57, 0.1)], held()), KEY_MS + 250)
        after = loud(play("after_silent", [note(57, 0.1), note(57, 0.1, at=NOTE_MS + 150, gain=0)], held()), KEY_MS + 250)
        self.assertAlmostEqual(after, alone, delta=0.1)

    def test_a_knob_moves_the_key_that_is_held_and_the_one_that_comes_next(self):
        followed = protocol.note(4 * NOTE_MS, 57, 0.1, **{**STEADY, "gain": 0.1}, follow={"gain": 3})
        turn = (KEY_MS + 200, bundle(SESSION, 1, knob(3, "gain", 0.4)))
        keys = [*held(stop=KEY_MS + 500), *held(start=KEY_MS + 700, stop=KEY_MS + 1000)]
        x = play("knob", [followed], keys, ms=2500, sent=[turn])
        before, after, again = (loud(x, KEY_MS + at, 0.1) for at in (80, 350, 850))
        self.assertAlmostEqual(after - before, 12.04, delta=0.3)
        self.assertAlmostEqual(again - before, 12.04, delta=0.3)

    def test_the_delay_of_the_keys_follows_the_tempo(self):
        def echo(name, *sent):
            x = play(name, [note(57, 0.05, delay=1, delaytime=0.2, delayfeedback=0)], held(stop=KEY_MS + 50), ms=2200, sent=sent)[0]
            starts = onsets(x[RATE * (KEY_MS - 50) // 1000:], 1000)
            return (starts[1] - starts[0]) / RATE
        self.assertAlmostEqual(echo("no_tempo"), 0.2, delta=0.002)
        tempo = (KEY_MS - 200, bundle(SESSION, 1, protocol.settings(4 * (KEY_MS - 150), delaytime=0.3)))
        self.assertAlmostEqual(echo("tempo", tempo), 0.3, delta=0.002)

    def test_the_note_lasts_while_the_key_is_down_then_releases_as_its_sound_says(self):
        for name, seconds in ("short_release", 0.01), ("long_release", 0.4):
            with self.subTest(name):
                x = play(name, [note(57, 0.1, release=seconds)], held(stop=KEY_MS + 500))[0]
                at = RATE * (KEY_MS - 50) // 1000
                start, stop = onsets(x[at:])[0] + at, ends(x[at:])[-1] + at
                self.assertAlmostEqual((stop - start) / RATE, 0.5 + seconds, delta=0.02)

    def test_the_envelopes_of_filter_and_fm_are_released_as_in_a_note_of_the_pattern(self):
        def bright(x, at):
            tones = [abs(sound.tone(window(x, KEY_MS + at, 0.05)[0], RATE, h * a(57))) for h in (5, 1)]
            return sound.db(tones[0] / tones[1])
        for name, sounds in (("filter", {"lpf": 100, "lpenv": 5, "lpattack": 0.001, "lpdecay": 0.001, "lpsustain": 1, "lprelease": 0.05}),
                             ("fm", {"sound": "fm", "fm": 6, "fmh": 1, "fmattack": 0.001, "fmdecay": 2, "fmsustain": 0.5})):
            with self.subTest(name):
                x = play(f"release_{name}", [note(57, 0.1, **sounds, release=1)], held(stop=KEY_MS + 300), ms=2600)
                y = play(f"release_{name}_pattern", [note(57, 0.3, at=KEY_MS, **sounds, release=1)], [], ms=2600)
                self.assertAlmostEqual(bright(x, 200), bright(y, 200), delta=1)
                self.assertAlmostEqual(bright(x, 500), bright(y, 500), delta=2)
                self.assertLess(bright(x, 500) - bright(x, 200), -10, "it closed when the key went up")

    def test_a_short_tap_sounds(self):
        x = play("tap", [note(57, 0.1)], [(KEY_MS, "tapkey 4")])[0]
        at = RATE * (KEY_MS - 50) // 1000
        self.assertEqual(len(onsets(x[at:])), 1)
        self.assertGreater(sound.peak(x[at:]), 0.02)

    def test_a_key_pressed_again_at_once_begins_another_note(self):
        x = play("again", [note(57, 0.1)], [*held(stop=KEY_MS + 200), *held(start=KEY_MS + 260, stop=KEY_MS + 460)])[0]
        at = RATE * (KEY_MS - 50) // 1000
        self.assertEqual(len(onsets(x[at:])), 2)
        self.assertEqual(sound.peak(x[RATE * (KEY_MS + 520) // 1000:]), 0, "nothing hangs")

    def test_many_keys_at_once_and_none_hangs(self):
        keys = [e for k in range(27) for e in held(k, KEY_MS + 7 * k, KEY_MS + 700 - 11 * k)]
        x = play("many", [note(57, 0.1, sound="sine", gain=0.05)], keys)
        for k in range(27):
            tone = abs(sound.tone(window(x, KEY_MS + 250, 0.15)[0], RATE, a(53 + k)))
            self.assertGreater(tone, 0.0003, f"key {k}")
        self.assertEqual(sound.peak(x[0][RATE * (KEY_MS + 760) // 1000:]), 0)

    def test_too_many_rich_ones_give_way_within_the_budget(self):
        keys = [e for k in range(27) for e in held(k, KEY_MS + 7 * k, KEY_MS + 700)]
        x = play("too_many", [note(57, 0.1, sound="supersaw", lpf=900, unison=7, gain=0.1)], keys, cores=2)
        self.assertGreater(loud(x, KEY_MS + 400), -50)
        self.assertEqual(sound.peak(x[0][RATE * (KEY_MS + 760) // 1000:]), 0)

    def test_from_the_key_to_its_sound_two_blocks_at_most(self):
        waits = []
        for k in range(7):                         # (at other places in a block)
            x = play(f"latency_{k}", [note(57, 0.1, attack=0.001)], held(start=KEY_MS + k))[0]
            pressed = RATE * (KEY_MS + k) // 1000
            waits.append(next(i for i in range(pressed - 200, len(x)) if x[i]) - pressed)
        self.assertGreater(min(waits), 0)
        self.assertLessEqual(max(waits), 2 * BLOCK + 128, waits)   # (and the limiter's look ahead)


class Own(unittest.TestCase):
    """The sounds that the code gives to the keys alone, with .keys()."""

    def heard(self, name, slots, keys=None, records=None, sent=()):
        frames = [(START_MS + 50, f) for f in keys_sounds(SESSION, *slots)]
        return play(name, records or [note(57, 0.1, gain=0.1)], keys or held(), sent=[*frames, *sent])

    def test_a_key_plays_it_with_its_controls(self):
        sounds = {"sound": "supersaw", "unison": 3, "spread": 0, "lpf": 900, "lpq": 5}
        x = self.heard("own", [dict(name="lead", part=2, **{**STEADY, **sounds})])
        y = play("own_pattern", [note(57, 0.5, at=KEY_MS, **sounds)], [])
        self.assertAlmostEqual(loud(x, KEY_MS + 100), loud(y, KEY_MS + 100), delta=0.3)

    def test_a_knob_moves_it_while_a_key_is_held_and_for_the_next(self):
        lead = dict(name="lead", part=2, follow={"gain": 3}, **{**STEADY, "gain": 0.1})
        keys = [*held(stop=KEY_MS + 400), *held(start=KEY_MS + 600, stop=KEY_MS + 900)]
        x = self.heard("own_knob", [lead], keys, sent=[(KEY_MS + 150, bundle(SESSION, 1, knob(3, "gain", 0.4)))])
        before, after, again = (loud(x, KEY_MS + at, 0.1) for at in (40, 250, 750))
        self.assertAlmostEqual(after - before, 12.04, delta=0.3)
        self.assertAlmostEqual(again - before, 12.04, delta=0.3)

    def test_a_held_key_ends_its_note_after_the_sound_has_gone(self):
        lead = dict(name="lead", part=2, **STEADY)
        x = self.heard("own_goes", [lead], sent=[(KEY_MS + 200, f) for f in keys_sounds(SESSION)])
        self.assertAlmostEqual(loud(x, KEY_MS + 100, 0.09), loud(x, KEY_MS + 350, 0.09), delta=0.1)
        self.assertEqual(sound.peak(x[0][RATE * (KEY_MS + 560) // 1000:]), 0)

    def test_with_drums_in_it_the_keys_play_the_drums_of_that_kit_with_those_controls(self):
        x = self.heard("own_drums", [dict(name="kit", part=0, sound="bd", kit=3, gain=0.4, hpf=300)], held(WHITE[1], stop=KEY_MS + 20))
        hit = protocol.note(4 * KEY_MS, 60, 0.0, part=0, sound="sd", kit=3, gain=0.4, hpf=300)
        y = play("own_drums_pattern", [note(57, 0.1, gain=0.1), hit], [])
        self.assertAlmostEqual(loud(x, KEY_MS, 0.3), loud(y, KEY_MS, 0.3), delta=0.3)


class Goes(unittest.TestCase):
    """What ends the notes of a pattern does not end those under a finger."""

    def test_a_stop_releases_the_pattern_and_not_the_keys(self):
        x = play("stop", [note(33, 3, gain=0.3, sound="sine")], held(stop=KEY_MS + 700), ms=2500, sent=[(KEY_MS + 200, bundle(SESSION, 1, release()))])
        low, high = ([abs(sound.tone(window(x, at, 0.1)[0], RATE, a(p))) for at in (KEY_MS + 90, KEY_MS + 400)] for p in (33, 57))
        self.assertLess(low[1], low[0] / 100)
        self.assertAlmostEqual(sound.db(high[1] / high[0]), 0, delta=0.5)
        self.assertEqual(sound.peak(x[0][RATE * (KEY_MS + 760) // 1000:]), 0)

    def test_a_page_that_goes_does_not_touch_them(self):
        x = play("page_goes", [note(57, 0.1)], [*held(stop=KEY_MS + 700), *held(key=0, start=KEY_MS + 900, stop=KEY_MS + 1200)], ms=2500,
                 sent=[(KEY_MS + 200, goodbye(SESSION))])
        self.assertAlmostEqual(loud(x, KEY_MS + 100, 0.09), loud(x, KEY_MS + 500, 0.09), delta=0.1)
        self.assertAlmostEqual(loud(x, KEY_MS + 1000, 0.1), loud(x, KEY_MS + 500, 0.1), delta=0.3, msg="and the sound stays")

    def test_the_panic_ends_them(self):
        x = play("panic", [note(57, 0.1)], [*held(stop=KEY_MS + 700), (KEY_MS + 200, "panic")])
        self.assertEqual(sound.peak(x[0][RATE * (KEY_MS + 260) // 1000:]), 0)


class Drums(unittest.TestCase):
    def test_the_first_white_keys_play_the_drums_of_the_last_kit(self):
        for k, (key, drum) in enumerate(zip(WHITE, DRUMS)):
            with self.subTest(drum):
                struck = protocol.note(4 * NOTE_MS, 60, 0.0, part=0, sound="hh", gain=0.8, kit=2)
                x = play(f"drum_{drum}", [struck], held(key, stop=KEY_MS + 20), ms=2600)
                kit = protocol.note(4 * KEY_MS, 60, 0.0, part=0, sound=drum, kit=2, **({"gain": 0.8} if drum == "hh" else {}))
                y = play(f"drum_{drum}_pattern", [struck, kit], [], ms=2600)
                self.assertLess(abs(loud(x, KEY_MS, 0.15) - loud(y, KEY_MS, 0.15)), 0.6)

    def test_the_other_keys_are_silent(self):
        struck = protocol.note(4 * NOTE_MS, 60, 0.0, part=0, sound="hh", gain=0.8)
        for key in 1, 19, 26:
            x = play(f"silent_{key}", [struck], held(key), ms=2000)
            self.assertEqual(sound.peak(x[0][RATE * (KEY_MS + 20) // 1000:]), 0)


class Panel(unittest.TestCase):
    """The choice, the octave, the lights and the screen."""

    def setUp(self):
        self.device = Device(self.id().split(".")[-1])
        self.device.run(100)
        self.device.send(HELLO)
        self.device.run(20)
        self.device.plain()
        self.seq = 0

    def tearDown(self):
        self.device.close()

    def used(self, **parts):
        """Notes that have come, for Parts by name: p0 the drums, p1 to p4."""
        records = [protocol.note(0, 60, 0.05, gain=0.01, part=int(part[1]), sound=what) for part, what in parts.items()]
        self.device.send(bundle(SESSION, self.seq, *records))
        self.seq += 1
        self.device.run(50)

    def says(self):
        lines, _ = self.device.command("expect keys", lambda line: line == "ok")
        return lines[0].split(" ", 1)[1]

    def lights(self, what="key_lights"):
        self.device.run(20)
        lines, _ = self.device.command(f"expect {what}", lambda line: line == "ok")
        return lines[0].split()[1:]

    def presets(self, clicks):
        self.device.turn("PRESETS", clicks)
        self.device.run(20)
        return self.says()

    def notes(self, key=KEY_A3):
        """The MIDI notes of the messages for one press."""
        self.device.key(key, 100)
        self.device.run(20)
        self.device.key(key, 0)
        self.device.run(20)
        return [m["note"] for m in self.device.plain() if m["type"] == "key"]

    def test_by_itself_the_first_synth_part_that_was_used_then_the_drums(self):
        self.assertEqual(self.says(), "Part 1, sawtooth")
        self.used(p0="bd")
        self.assertEqual(self.says(), "Drums")
        self.used(p3="supersaw")
        self.assertEqual(self.says(), "Part 3, supersaw")
        self.used(p2="fm")
        self.assertEqual(self.says(), "Part 2, fm")

    def test_presets_goes_through_the_parts_that_were_used(self):
        self.used(p0="bd", p1="square", p3="pink", p4="sine")
        self.assertEqual([self.presets(1) for _ in range(5)], ["Part 3, pink", "Part 4, sine", "Drums", "Drums", "Drums"])
        self.assertEqual([self.presets(-1) for _ in range(4)], ["Part 4, sine", "Part 3, pink", "Part 1, square", "Part 1, square"])

    def test_a_choice_stays_when_other_parts_come(self):
        self.used(p2="fm", p3="pink")
        self.assertEqual(self.presets(1), "Part 3, pink")
        self.used(p1="square", p2="sine", p3="pulse")
        self.assertEqual(self.says(), "Part 3, pulse")

    def own(self, *names, **more):
        for frame in keys_sounds(SESSION, *(dict(name=name, **more) for name in names)):
            self.device.send(frame)
        self.device.run(20)
        return self.says()

    def test_a_sound_of_the_codes_own_is_chosen_when_it_appears_and_then_only_by_hand(self):
        self.used(p0="bd", p2="fm")
        self.assertEqual(self.own("lead"), "lead")
        self.assertEqual(self.presets(-1), "Drums")
        self.assertEqual(self.own("lead", lpf=500), "Drums", "evaluated again")
        self.assertEqual(self.own("lead", "pad"), "pad", "a new one")
        self.assertEqual([self.presets(-1) for _ in range(4)], ["lead", "Drums", "Part 2, fm", "Part 2, fm"])
        self.assertEqual(self.presets(9), "pad")

    def test_without_it_the_keys_go_back_to_what_they_played(self):
        self.used(p1="square", p3="pink", p4="sine")
        self.presets(1)
        self.assertEqual(self.own("lead", "pad"), "lead")
        self.assertEqual(self.own("pad"), "Part 3, pink")
        self.assertEqual(self.own(), "Part 3, pink")
        self.assertEqual(self.own("lead"), "lead")

    def test_the_choice_follows_its_sound_when_others_come_and_go(self):
        self.own("a", "b", "c")
        self.assertEqual(self.presets(2), "c")
        self.assertEqual(self.own("c", "a"), "c")
        self.assertEqual(self.own("a", "c"), "c")
        self.assertEqual(self.own("a"), "Part 1, sawtooth")

    def test_the_sounds_of_the_examples_and_damaged_ones(self):
        for name, frame, meaning in protocol.examples("to device", "keys"):
            with self.subTest(name):
                self.device.send(protocol.hello(0, 1, meaning["session"]))
                self.device.run(20)
                self.device.send(frame)
                self.device.run(20)
                self.assertEqual(self.says(), meaning["name"] if meaning["total"] else "Part 1, sawtooth")
        fields = list(keys_sounds(SESSION, dict(name="lead", gain=0.5))[0][4:-2])
        for short in fields[:4], fields[:7], fields[:9], fields[:10], fields[:-1]:   # (within the name, after it, within a control)
            self.device.send(protocol.frame(protocol.KEYS, *short))
        counters = of(self.device.run(1100), "status")[-1]["counters"]
        self.assertEqual(counters["damaged"], 5)
        self.assertEqual(self.says(), "Part 1, sawtooth")

    def test_they_stay_without_a_page_and_do_not_move_the_choice_when_it_is_back(self):
        self.used(p2="fm")
        self.own("lead")
        self.presets(-1)
        self.device.send(goodbye(SESSION))
        self.device.run(20)
        self.assertEqual(self.presets(1), "lead")
        self.presets(-1)
        self.device.send(HELLO)
        self.device.run(20)
        self.assertEqual(self.own("lead"), "Part 2, fm")

    def test_the_octave_moves_and_comes_back(self):
        self.assertEqual(self.notes(), [57, 57])
        for button, note, light in (("OCT+", 69, "OCT+"), ("OCT+", 81, "OCT+"), ("OCT-", 69, "OCT+"), ("OCT-", 57, None), ("OCT-", 45, "OCT-")):
            self.press(button)
            with self.subTest(button, note=note):
                self.assertEqual(self.notes(), [note, note])
                self.assertEqual([n for n in self.lights("lights") if n.startswith("OCT")], [light] if light else [])
        self.device.hold("OCT-")
        self.device.run(20)
        self.device.hold("OCT-", "OCT+")
        self.device.run(20)
        self.device.hold()
        self.device.run(20)
        self.assertEqual(self.notes(), [57, 57])

    def press(self, button):
        self.device.hold(button)
        self.device.run(20)
        self.device.hold()
        self.device.run(20)

    def test_the_octave_stops_where_midi_does(self):
        for button, note in ("OCT+", 105), ("OCT-", 9):
            for _ in range(9):
                self.press(button)
            self.assertEqual(self.notes(), [note, note])
        self.assertEqual(self.notes(0), [5, 5])

    def test_a_key_held_while_the_octave_moves_ends_the_note_that_it_began(self):
        self.device.key(KEY_A3, 100)
        self.device.run(20)
        self.press("OCT+")
        self.device.key(KEY_A3, 0)
        self.device.run(20)
        self.assertEqual([(m["note"], m["pressed"]) for m in self.device.plain() if m["type"] == "key"], [(57, True), (57, False)])

    def test_the_octave_does_nothing_on_the_drums(self):
        self.used(p0="bd")
        self.press("OCT+")
        self.assertEqual(self.notes(), [57, 57])
        self.assertEqual(self.lights("lights"), [])

    def test_the_screen_names_the_choice_for_a_while(self):
        def drawn(ms):
            self.device.run(ms)
            lines, _ = self.device.command("expect drawn", lambda line: line == "ok")
            return int(lines[0].split()[1])
        self.used(p2="fm", p3="pink")
        drawn(500)
        self.presets(1)
        self.assertGreater(drawn(1900), 0)
        self.assertEqual(drawn(50), 0)
        self.assertGreater(drawn(300), 0, "it goes after two seconds")
        self.assertEqual(drawn(3000), 0)

    def test_the_lights_say_what_the_keys_can_play(self):
        self.assertEqual(self.lights(), ["7-dim", "19-dim"])
        self.device.key(3, 100)
        self.device.key(7, 100)
        self.assertEqual(self.lights(), ["3", "7", "19-dim"])
        self.device.key(3, 0)
        self.device.key(7, 0)
        self.used(p0="bd")
        self.assertEqual(self.lights(), [f"{k}-dim" for k in WHITE])
        self.device.key(0, 100)
        self.device.key(1, 100)
        self.assertEqual(self.lights(), ["0", *(f"{k}-dim" for k in WHITE[1:])], "a key without a drum stays dark")


if __name__ == "__main__":
    unittest.main()
