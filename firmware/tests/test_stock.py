# SPDX-License-Identifier: GPL-3.0-or-later
"""Notes without the Library (stock.c; protocol/protocol.md, section 11): what plain MIDI plays, when it ends, and that it disturbs nobody."""
import tempfile
import unittest
from pathlib import Path

import protocol
import sound
from protocol import bundle, goodbye, release
from test_keys import DRUMS, note, RATE, STEADY, window
from test_link import Device, HELLO, SESSION, sysex
from test_notes import a, counted, ends, onsets, run, START_MS
from test_simulator import BUILD

ON, OFF, AT = 0x90, 0x80, 1000                     # AT: when the notes begin, ms
BLOCK = 256


def midi(at, *message, port=""):
    return at, f"midi {port} {' '.join(f'{b:02X}' for b in message)}".replace("  ", " ")


def held(at=AT, stop=AT + 500, pitch=57, channel=0, velocity=127):
    return [midi(at, ON | channel, pitch, velocity), midi(stop, OFF | channel, pitch, 0)]


def play(name, lines, records=(), ms=2200, page=False, sent=(), before=(), cores=1):
    """Script lines, after the records of a page, which goes unless `page`. Both channels in 24 bits, and the counters."""
    path = (BUILD / "sim" / "stock" / f"{name}.wav").resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    sent = [*([(START_MS, bundle(SESSION, 0, *records))] if records else []), *([] if page else [(700, goodbye(SESSION))]), *sent]
    spent, during = 0, []
    for at, line in sorted(lines, key=lambda e: e[0]):
        during.append((at - spent, line))
        spent += {"midi": 2, "key": 2, "press": 2, "usb": 1, "spin": 1}.get(line.split()[0], 0)
    _, counters = run(f"stock_{name}", sent, ms, before=["stereo 1", f"record24 {path}", *before], cores=cores,
                      during=[*during, (ms - spent, "record stop")])
    assert set(counted(counters)) <= {"refused"}, counters
    left, right, _ = sound.read_stereo(path)
    return left, right


def tone(x, at, pitch, length=0.2):
    return abs(sound.tone(window(x, at, length)[0], RATE, a(pitch)))


def last(x):
    """When the last sound ends, in ms."""
    return ends(x[0])[-1] * 1000 / RATE


class Notes(unittest.TestCase):
    def test_a_channel_plays_the_last_sound_of_its_part_as_loud_as_its_velocity(self):
        sounds = {1: {"sound": "square"}, 2: {"sound": "sawtooth", "lpf": 700, "lpq": 8}, 3: {"sound": "fm", "fm": 2}, 4: {"sound": "supersaw", "unison": 1, "room": 0.3}}
        records = [protocol.note(2000, 57, 0.05, **{**STEADY, "gain": 0.9, "velocity": 0.5, **s}, part=part) for part, s in sounds.items()]
        for part, controls in sounds.items():
            for velocity in 127, 32:
                with self.subTest(part=part, velocity=velocity):
                    x = play(f"part_{part}_{velocity}", held(channel=part - 1, velocity=velocity), records)
                    y = play(f"part_{part}_{velocity}_said", [], [*records, note(57, 0.5, at=AT, **{**controls, "gain": velocity / 127}, part=part)], page=True)
                    for mine, its in zip(window(x, AT + 200), window(y, AT + 200)):
                        self.assertAlmostEqual(sound.db(sound.rms(mine) / sound.rms(its)), 0, delta=0.3)

    def test_with_nothing_said_it_is_a_sawtooth(self):
        for channel in range(4):
            tones = window(play(f"nothing_{channel}", held(channel=channel)), AT + 200, 0.05)[0]
            self.assertLess(abs(abs(sound.tone(tones, RATE, a(57))) / sound.rms(tones) - 1.10), 0.05)

    def test_it_lasts_until_its_note_off_of_either_kind(self):
        for name, off in ("off", (OFF, 57, 64)), ("on_without_velocity", (ON, 57, 0)):
            x = play(name, [midi(AT, ON, 57, 100), midi(AT + 700, *off)], [note(57, 0.05)])
            self.assertAlmostEqual(last(x) - AT, 720, delta=12, msg="700 ms, 10 of release, and two blocks at most from the message")

    def test_from_the_message_to_its_sound_two_blocks_at_most_also_while_the_screen_is_drawn(self):
        for busy in (), ("pass_every 5",):         # (what a piece of the screen takes at most on the FM-1, worked out from its clock)
            waits = []
            for k in range(7):
                x = play(f"latency_{k}_{len(busy)}", held(AT + k), [note(57, 0.05)], before=busy)[0]
                sent = RATE * (AT + k) // 1000
                waits.append(next(i for i in range(sent - 200, len(x)) if x[i]) - sent)
            with self.subTest(busy=busy):
                self.assertLessEqual(max(waits), 2 * BLOCK + 176, waits)   # (and the limiter's look ahead, and the ms of the script)

    def test_the_general_midi_drums(self):
        said = [(m["sound"], f) for name, f, m in protocol.examples("to device", "stock") if m.get("part") == 0 and m["action"] == "note on"]
        self.assertGreaterEqual(len({s for s, _ in said}), 11)
        hits = {d: window(play(f"gm_{d}", [], [protocol.note(4 * AT, 0, 0, 1, part=0, sound=d)], page=True), AT - 5, 0.2) for d in DRUMS}
        for drum, frame in said:
            with self.subTest(drum, note=frame[1]):
                x = window(play(f"gm_{frame[1]}", [midi(AT, *frame), midi(AT + 10, 0x89, frame[1], 0)]), AT - 5, 0.2)
                level = lambda s: [sound.db(e) for e in (sound.rms(s[0]),)]
                for mine, its in zip(sound.octaves(x[0], RATE), sound.octaves(hits[drum][0], RATE)):
                    if its > max(sound.octaves(hits[drum][0], RATE)) - 25:
                        self.assertLess(abs(mine - its), 3)
                self.assertAlmostEqual(level(x)[0], level(hits[drum])[0], delta=0.6)

    def test_the_drums_play_in_the_kit_of_the_code_with_the_controls_of_each(self):
        struck = [protocol.note(2000, 0, 0, 0.5, part=0, sound="cp", kit=2, hpf=900), protocol.note(2000, 0, 0, 0.5, part=0, sound="hh", kit=2)]
        x = play("kit", [midi(AT, 0x99, 39, 127)], struck)
        y = play("kit_said", [], [*struck, protocol.note(4 * AT, 0, 0, 1, part=0, sound="cp", kit=2, hpf=900)], page=True)
        self.assertAlmostEqual(sound.db(sound.rms(window(x, AT)[0]) / sound.rms(window(y, AT)[0])), 0, delta=0.4)

    def test_what_says_nothing_to_it_is_silent(self):
        for name, message in (("other channel", (0x94, 57, 127)), ("channel 16", (0x9F, 57, 127)), ("other drum", (0x99, 34, 127)), ("cowbell", (0x99, 56, 127)),
                              ("maracas", (0x99, 70, 127)), ("start", (0xFA, 0, 0)), ("continue", (0xFB, 0, 0)), ("clock", (0xF8, 0, 0)), ("sense", (0xFE, 0, 0)),
                              ("bend", (0xE0, 0, 100)), ("program", (0xC0, 5, 0)), ("pressure", (0xD0, 90, 0)), ("other cc", (0xB0, 1, 90))):
            with self.subTest(name):
                self.assertEqual(sound.peak(play(f"nothing_{message[0]}_{message[1]}", [midi(AT, *message)])[0]), 0)


class Ends(unittest.TestCase):
    """Whatever gets lost, nothing hangs that a release cannot reach."""

    LOW, HIGH = 45, 64

    def two(self, name, *more, stop=AT + 700, page=False, sent=()):
        """Two notes that nobody ends, on channels 1 and 2, and what may."""
        return play(name, [midi(AT, ON, self.LOW, 100), midi(AT, ON | 1, self.HIGH, 100), *more], [note(57, 0.05, sound="sine", part=p) for p in (1, 2)],
                    page=page, sent=sent)

    def sounds(self, x, at=AT + 900):
        return [tone(x, at, p) > 1e-3 for p in (self.LOW, self.HIGH)]

    def test_nobody_ends_them(self):
        self.assertEqual(self.sounds(self.two("nobody")), [True, True])

    def test_what_releases_them_all(self):
        at = AT + 700
        ways = {"play": ((at, "press PLAY"),), "stop": (midi(at, 0xFC, 0, 0),), "panic": ((at, "panic"),), "cable": ((at, "usb unplug"),)}
        for name, lines in ways.items():
            with self.subTest(name):
                self.assertEqual(self.sounds(self.two(name, *lines)), [False, False])
        for name, more in ("page_release", {"sent": [(at, bundle(SESSION, 1, release()))]}), ("page_play", {"sent": []}):
            with self.subTest(name):
                lines = [(at, "press PLAY")] if name == "page_play" else []
                self.assertEqual(self.sounds(self.two(name, *lines, page=True, **more)), [False, False])

    def test_the_two_ccs_release_their_channel_only(self):
        for cc in 120, 123:
            self.assertEqual(self.sounds(self.two(f"cc_{cc}", midi(AT + 700, 0xB1, cc, 0))), [True, False])

    def test_a_note_from_the_jack_outlives_the_usb_cable(self):
        x = play("jack", [midi(AT, ON, self.LOW, 100, port="TRS"), midi(AT, ON | 1, self.HIGH, 100), (AT + 700, "usb unplug")], [note(57, 0.05, sound="sine", part=p) for p in (1, 2)])
        self.assertEqual(self.sounds(x), [True, False])

    def test_the_same_note_again_begins_anew_and_one_note_off_ends_it(self):
        x = play("again", [midi(AT, ON, 57, 100), midi(AT + 300, ON, 57, 100), *held(AT + 600, AT + 900)], [note(57, 0.05, attack=0.02)])
        self.assertAlmostEqual(last(x) - AT, 920, delta=12)
        dip = min(sound.rms(window(x, AT + 300 + ms, 0.005)[0]) for ms in range(30))
        self.assertLess(dip, 0.7 * sound.rms(window(x, AT + 200, 0.05)[0]), "it began again")

    def test_a_note_off_at_once_still_lets_it_sound(self):
        x = play("tap", [midi(AT, ON, 57, 127), midi(AT, OFF, 57, 0)], [note(57, 0.05)])
        self.assertGreater(sound.peak(x[0][RATE * AT // 1000:]), 0.02)
        self.assertLess(last(x), AT + 40)

    def test_more_than_there_is_room_for_and_none_hangs(self):
        many = [midi(AT + 3 * k, ON | k % 4, 30 + k, 60) for k in range(80)]
        x = play("many", [*many, midi(AT + 700, 0xFC, 0, 0)], [note(57, 0.05, sound="supersaw", lpf=2000)], cores=2)
        self.assertGreater(sound.peak(x[0][RATE * (AT + 500) // 1000:]), 0.01)
        self.assertLess(last(x), AT + 730)
        off = [midi(AT + 500 + k, OFF | k % 4, 30 + k, 0) for k in range(80)]
        self.assertLess(last(play("many_off", [*many, *off], [note(57, 0.05, sound="sine")], cores=2)), AT + 620)

    def test_stop_then_a_note_at_once_plays_that_note(self):
        x = self.two("stop_then", midi(AT + 700, 0xFC, 0, 0), midi(AT + 703, ON | 1, self.HIGH, 100))
        self.assertEqual(self.sounds(x), [False, True])


class Together(unittest.TestCase):
    def test_a_page_in_control_and_plain_notes_do_not_disturb_each_other(self):
        pattern = [note(45 + k, 0.1, at=AT + 100 * k, sound="sine") for k in range(6)]
        alone = play("page_alone", [], pattern, page=True)
        both = play("page_both", [*held(AT, AT + 600, 76), (AT + 200, "key 11 down"), (AT + 400, "key 11 up")], pattern, page=True)
        for k in range(6):
            mine, its = (tone(x, AT + 100 * k + 20, 45 + k, 0.07) for x in (both, alone))
            self.assertAlmostEqual(sound.db(mine / its), 0, delta=1)
        self.assertGreater(tone(both, AT + 100, 76, 0.4), 0.01)

    def test_dense_clock_and_ccs_hold_up_neither_notes_nor_blocks(self):
        path = Path(tempfile.mkdtemp()) / "flood.wav"   # (--serve takes a short path only)
        device = Device("stock_flood")
        send = lambda *m: device.command(f"midi {m[0] >> 4 | m[0] << 8 | m[1] << 16 | m[2] << 24:08X}", lambda line: line == "ok")
        try:
            device.run(100)
            device.command(f"expect record24 {path}", lambda line: line == "ok")
            for ms in range(700):                  # four messages a ms, as many as MIDI over USB has room for
                for k in range(3):
                    send(0xB0 | k, 1 if ms < 300 else 11, (ms + k) % 128)
                send(0xF8, 0, 0) if ms not in (100, 400) else send(ON if ms == 100 else OFF, 57, 100)
                device.run(1)
            device.command("expect record stop", lambda line: line == "ok")
        finally:
            device.close()
        x = sound.read_stereo(path)[0]
        self.assertLess(onsets(x, 1000)[0] * 1000 / RATE - 100, 15)
        self.assertAlmostEqual(ends(x)[-1] * 1000 / RATE, 420, delta=12)


class Panel(unittest.TestCase):
    def test_a_part_that_plain_notes_play_can_be_chosen(self):
        device = Device("stock_choice")
        try:
            device.run(100)
            for channel in 2, 9:
                device.command(f"midi {0x0 | (0x90 | channel) << 8 | 57 << 16 | 100 << 24 | 9:08X}", lambda line: line == "ok")
                device.run(50)
            says = lambda: device.command("expect keys", lambda line: line == "ok")[0]
            self.assertEqual(says(), ["keys Part 3, sawtooth"])
            device.turn("PRESETS", 1)
            device.run(50)
            self.assertEqual(says(), ["keys Drums"])
        finally:
            device.close()


if __name__ == "__main__":
    unittest.main()
