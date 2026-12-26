# SPDX-License-Identifier: GPL-3.0-or-later
"""The Device's half of the protocol (link.c) in the simulator, against protocol/protocol.md and its shared examples.

Session tests drive the simulator's --serve mode, as a computer drives an FM-1 over USB, so that they can answer the
Device's questions. Frame tests run scripts, whose "sysex" hands the bytes over one by one as the USB interrupt does.
The simulator must be built first: `make test` does both.
"""
import random
import subprocess
import unittest

import protocol
from protocol import answer, BUTTONS, ENCODERS, example, examples, goodbye, hello, read, read_plain
from test_simulator import BUILD, SIMULATOR

SESSION = 4660
HELLO = example("hello from a page with session 4660, protocol 0.1")[0]
TICKS_PER_MS = 4
BLOCK_MS = 256 / 44.1
# the simulator's own numbers for them (plat.h's EN_* and B_*)
TURNED = {"SELECT": 0, "ALGORITHM": 1, "PRESETS": 2, "KNOB 1": 3, "KNOB 2": 4, "KNOB 3": 5, "KNOB 4": 6}
PRESSED = ["FX", "SEL", "ENV", "LFO", "EDIT", "GLO", "HOME", "SAVE", "ARP", "SEQ", "PLAY", "REC", "OCT-", "OCT+"]


class Device:
    """The firmware in the simulator's --serve mode. Time moves only in run()."""

    def __init__(self, name):
        out = BUILD / "sim" / name
        out.mkdir(parents=True, exist_ok=True)
        self.p = subprocess.Popen([SIMULATOR, "--serve", out], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  text=True, bufsize=1)
        self.ms = 0

    def command(self, line, done):
        """Sends a line and returns the lines printed until the one that done() accepts."""
        self.p.stdin.write(line + "\n")
        self.p.stdin.flush()
        lines = []
        while True:
            reply = self.p.stdout.readline()
            if not reply:
                raise AssertionError(f"the simulator ended after: {line}")
            if done(reply.strip()):
                return lines, reply.strip()
            if reply.lower().startswith("fail"):
                raise AssertionError(f"{line}: {reply}")
            lines.append(reply.strip())

    def send(self, frame):
        self.p.stdin.write(f"sx {bytes(frame).hex().upper()}\n")

    def run(self, ms):
        """Runs ms of Device time and returns the frames of ours it sent meanwhile, read."""
        lines, last = self.command(f"run {ms}", lambda line: line.startswith("ok "))
        self.ms = int(last.split()[1])
        return [read(bytes.fromhex(line[3:])) for line in lines if line.startswith("sx F07D55")]

    def key(self, k, velocity):
        self.command(f"key {k} {velocity}", lambda line: line == "ok")

    def turn(self, encoder, clicks):
        self.command(f"turn {TURNED[encoder]} {clicks}", lambda line: line == "ok")

    def hold(self, *buttons):
        """Holds these buttons and lets go of the others."""
        self.command(f"buttons {sum(1 << PRESSED.index(b) for b in buttons)}", lambda line: line == "ok")

    def plain(self):
        """The plain MIDI messages sent since the last call, read."""
        lines, _ = self.command("expect plain_out", lambda line: line == "ok")
        return [read_plain(bytes.fromhex(line[3:])) for line in lines]

    def close(self):
        self.p.stdin.write("quit\n")
        self.p.stdin.close()
        self.p.wait(10)


def of(frames, kind):
    return [f for f in frames if f.get("type") == kind]


class Session(unittest.TestCase):
    def setUp(self):
        self.device = Device(self.id().split(".")[-1])
        self.device.run(100)

    def tearDown(self):
        self.device.close()

    def connect(self, session=SESSION):
        """A hello and the answer to its welcome: returns the question that follows at once."""
        self.device.send(hello(0, 1, session))
        welcome = of(self.device.run(2), "welcome")[0]
        self.device.send(answer(session, welcome["question"], 0))
        return of(self.device.run(2), "question")[0]

    def test_a_hello_gets_a_welcome_with_the_versions_then_a_status(self):
        self.device.send(HELLO)
        frames = self.device.run(2)
        self.assertEqual([f["type"] for f in frames], ["welcome", "status"])
        welcome, status = frames
        self.assertEqual((welcome["major"], welcome["minor"], welcome["session"]), (0, 1, SESSION))
        self.assertEqual(welcome["firmware"], [0, 0, 0], "a development build")
        self.assertEqual(welcome["encoders"], [0] * 7)
        self.assertLessEqual(abs(welcome["time"] - 100 * TICKS_PER_MS), TICKS_PER_MS)
        self.assertEqual((status["session"], status["cores"]), (SESSION, 2))
        self.assertEqual(set(status["counters"].values()), {0})

    def test_the_answer_to_the_welcome_brings_a_question_at_once(self):
        question = self.connect()
        self.assertEqual(question["session"], SESSION)
        self.assertLessEqual(question["roundtrip"], 2 * TICKS_PER_MS)

    def test_a_question_every_second_while_the_page_answers(self):
        first = self.connect()
        self.device.send(answer(SESSION, first["question"], 0))
        times = []
        for _ in range(400):                           # 10 s, in steps of 25 ms
            for q in of(self.device.run(25), "question"):
                self.assertEqual(q["session"], SESSION)
                self.assertIsNotNone(q["roundtrip"], "the previous question was answered")
                times.append(q["time"])
                self.device.send(answer(SESSION, q["question"], 0))
        self.assertEqual(len(times), 10)
        for a, b in zip(times, times[1:]):
            self.assertLessEqual(abs(b - a - 1000 * TICKS_PER_MS), TICKS_PER_MS)

    def test_the_round_trip_leaves_out_the_time_the_page_held_the_question(self):
        self.connect()
        q = None
        while not q:
            q = next(iter(of(self.device.run(1), "question")), None)
        self.device.run(7)
        self.device.send(answer(SESSION, q["question"], 12))
        arrived = self.device.ms * TICKS_PER_MS
        nxt = None
        while not nxt:
            nxt = next(iter(of(self.device.run(50), "question")), None)
        self.assertLessEqual(abs(nxt["roundtrip"] - (arrived - q["time"] - 12)), 1)

    def test_five_seconds_without_answers_end_the_session(self):
        self.connect()
        start = self.device.ms
        sessions = [(q["time"] // TICKS_PER_MS - start, q["session"])
                    for _ in range(70) for q in of(self.device.run(100), "question")]
        self.assertEqual([s for after, s in sessions if after < 4900], [SESSION] * 4)
        self.assertEqual({s for after, s in sessions if after > 5100}, {0})

    def test_a_page_that_is_let_go_is_told_at_once(self):
        """What the hands do from then on is the Device's: a page that slept, and reads it all later, must see where that begins."""
        self.connect()
        question = [q for _ in range(110) for q in of(self.device.run(10), "question")][-1]
        self.device.run(400)                           # (so that the five seconds end between two questions)
        self.device.send(answer(SESSION, question["question"], 0))
        self.device.send(protocol.page(SESSION, True))
        self.device.run(100)
        start, told, alone = self.device.ms, None, None
        while alone is None or told is None:
            asked = [q["session"] for q in of(self.device.run(5), "question")]
            told = self.device.ms if told is None and 0 in asked else told
            lights = self.device.command("expect lights", lambda line: line == "ok")[0]
            alone = self.device.ms if alone is None and "PLAY-green" not in lights[0] else alone
            self.assertLess(self.device.ms - start, 6500)
        self.assertLess(abs(told - start - 4900), 15)
        self.assertLessEqual(told, alone)

    def test_a_millisecond_that_passes_while_a_frame_is_read_does_not_end_the_session(self):
        """On the FM-1 the timer interrupt may move plat_ms at any point of the main loop's pass, also between the
        moment link_poll reads it and the moment an answer counts."""
        first = self.connect()
        self.device.command("expect pass_ms 1", lambda line: line == "ok")
        self.device.send(answer(SESSION, first["question"], 0))
        sessions = []
        for _ in range(80):                            # 8 s, in steps of 100 ms
            for q in of(self.device.run(100), "question"):
                sessions.append(q["session"])
                self.device.send(answer(SESSION, q["question"], 0))
        self.assertEqual(sessions, [SESSION] * len(sessions))
        self.assertGreaterEqual(len(sessions), 7)

    def test_a_millisecond_that_passes_while_a_hello_is_read_does_not_end_its_session(self):
        self.device.command("expect pass_ms 1", lambda line: line == "ok")
        self.assertEqual(self.connect()["session"], SESSION)

    def test_a_goodbye_ends_the_session(self):
        self.connect()
        self.device.send(example("goodbye on pagehide")[0])
        self.assertEqual({q["session"] for q in of(self.device.run(1100), "question")}, {0})

    def test_the_last_hello_wins_and_the_other_page_is_refused(self):
        self.connect()
        self.connect(1111)
        self.device.send(answer(SESSION, 0, 0))
        frames = self.device.run(1100)
        self.assertEqual({q["session"] for q in of(frames, "question")}, {1111})
        self.assertEqual(of(frames, "status")[-1]["counters"]["refused"], 1)

    def test_another_protocol_gets_a_welcome_but_not_the_session(self):
        for major, minor in ((0, 2), (0, 0), (1, 1)):
            self.device.send(hello(major, minor, 999))
            welcome = of(self.device.run(2), "welcome")[0]
            self.assertEqual((welcome["major"], welcome["minor"], welcome["session"]), (0, 1, 0))
        self.connect()
        self.device.send(hello(0, 2, 999))
        self.assertEqual(of(self.device.run(2), "welcome")[0]["session"], SESSION)

    def test_keys_go_to_the_page_as_plain_midi_on_channel_16(self):
        self.device.plain()
        self.device.key(4, 100)
        self.device.run(20)
        self.device.key(4, 0)
        self.device.run(20)
        self.assertEqual(self.device.plain(), [{"type": "key", "note": 57, "pressed": pressed} for pressed in (True, False)])

    def test_every_encoder_sends_its_running_count_and_the_questions_repeat_them(self):
        self.device.plain()
        for k, encoder in enumerate(ENCODERS):
            self.device.turn(encoder, k + 1)
            self.device.run(10)
            self.device.turn(encoder, -2 * (k + 1))
            self.device.run(10)
            self.assertEqual(self.device.plain(), [{"type": "encoder", "encoder": encoder, "count": count}
                                                   for count in (k + 1, 128 - (k + 1))])
        question = self.connect()
        self.assertEqual(question["encoders"], [127 - k for k in range(7)])
        self.device.send(hello(0, 1, 1111))
        self.assertEqual(of(self.device.run(2), "welcome")[0]["encoders"], [127 - k for k in range(7)])

    def test_a_count_goes_round_at_128(self):
        self.device.plain()
        for _ in range(5):
            self.device.turn("SELECT", 60)
            self.device.run(10)
        self.assertEqual([m["count"] for m in self.device.plain()], [60, 120, 52, 112, 44])

    def test_an_encoder_sends_at_most_one_message_a_block(self):
        self.device.plain()
        for _ in range(500):                           # a click a ms, faster than a hand
            self.device.turn("KNOB 2", 1)
            self.device.run(1)
        self.device.run(10)
        messages = self.device.plain()
        self.assertLessEqual(len(messages), 500 / BLOCK_MS + 2)
        self.assertEqual(messages[-1]["count"], 500 % 128)

    def test_a_screen_drawn_at_every_pass_does_not_join_clicks(self):
        """A whole screen keeps the FM-1's main loop for about 87 ms, in which a hand turns many clicks."""
        self.device.command("expect pass_every 87", lambda line: line == "ok")
        self.device.plain()
        for _ in range(200):                           # 140 clicks a second
            self.device.turn("KNOB 1", 1)
            self.device.run(7)
        counts = [m["count"] for m in self.device.plain()]
        self.assertGreaterEqual(sum((b - a) % 128 == 1 for a, b in zip(counts, counts[1:])), 0.95 * 199)

    def test_no_frame_is_left_out_while_the_screen_is_drawn(self):
        """100 frames a second, the most that a page sends, in pairs, with a main loop that comes round every 87 ms."""
        self.connect()
        self.device.command("expect pass_every 87", lambda line: line == "ok")
        heard = []
        for k in range(100):
            for i in range(2):
                self.device.send(protocol.bundle(SESSION, (2 * k + i) % 128))
            heard += self.device.run(20)
        heard += self.device.run(2500)
        # (a status comes only when a count has changed)
        self.assertEqual([(s["counters"]["full"], s["counters"]["lost"]) for s in of(heard, "status")], [])
        lines, _ = self.device.command("expect fullest", lambda line: line == "ok")
        self.assertGreater(int(lines[0].split()[6]), 8)

    def test_every_button_sends_its_press_and_its_release(self):
        self.device.plain()
        for button in BUTTONS:
            self.device.hold(button)
            self.device.run(10)
            self.device.hold()
            self.device.run(10)
            self.assertEqual(self.device.plain(), [{"type": "button", "button": button, "pressed": p} for p in (True, False)])

    def test_any_set_of_buttons_sends_its_messages_and_nothing_else_happens(self):
        """No update, calibration or save: those start only while the FM-1 is switched on."""
        self.connect()
        self.device.plain()
        held, now = set(), random.Random(123)
        sets = [{"OCT-", "OCT+"}, {"REC"}, {"SEL", "HOME"}, set(BUTTONS), set()]
        for buttons in sets + [{b for b in BUTTONS if now.random() < 0.5} for _ in range(60)]:
            self.device.hold(*buttons)
            frames = self.device.run(50)               # (and held for a while: nothing starts by itself)
            messages = self.device.plain()
            self.assertEqual(messages, [{"type": "button", "button": b, "pressed": b in buttons}
                                        for b in BUTTONS if (b in buttons) != (b in held)])
            held = buttons
            for q in of(frames, "question"):
                self.device.send(answer(SESSION, q["question"], 0))
        self.device.hold(*BUTTONS)
        for _ in range(40):
            for q in of(self.device.run(100), "question"):
                self.assertEqual(q["session"], SESSION, "it goes on as before")
                self.device.send(answer(SESSION, q["question"], 0))
        for what in ("store_tries", "restarts"):
            self.assertIn("ok", self.device.command(f"expect {what} 0", lambda line: True)[1])


def script(name, lines):
    """Runs a script and returns the frames of ours the Device sent, read, in order."""
    out = BUILD / "sim" / name
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"{name}.txt"
    path.write_text("\n".join(lines) + "\nsysex_out\n")
    r = subprocess.run([SIMULATOR, path, out], capture_output=True, text=True, timeout=60)
    if r.returncode:
        raise AssertionError(f"{name} failed:\n{r.stdout}{r.stderr}")
    sent = [bytes.fromhex(line.split("<", 1)[1]) for line in r.stdout.splitlines() if line.strip().startswith("sysex<")]
    return [read(f) for f in sent if f.startswith(protocol.ID)], sent


def sysex(frame):
    return f"sysex {bytes(frame).hex(' ').upper()}"


class FramesInTheInterrupt(unittest.TestCase):
    def counted(self, name, frame):
        """The counters in the status after a hello, then this frame, then a frame of ours that changes nothing."""
        frames, _ = script(name, ["wait 100", sysex(HELLO), "wait 10", sysex(frame), sysex(answer(SESSION, 99, 0)),
                                  "wait 600"])
        return of(frames, "status")[-1]["counters"]

    def test_damaged_frames_are_dropped_and_counted(self):
        for name, frame, meaning in examples("to device", "damaged"):
            with self.subTest(name):
                if frame[-1] != 0xF7:
                    frame += bytes([0xF7])             # (cut by a note on: a script's frame still ends with F7)
                counters = self.counted("damaged", frame)
                self.assertEqual(counters["damaged"], 1)
                self.assertEqual(sum(counters.values()), 1)

    def test_an_unknown_frame_is_skipped_and_counted(self):
        counters = self.counted("unknown", example("a frame of an unknown type is ignored")[0])
        self.assertEqual((counters["skipped"], sum(counters.values())), (1, 1))

    def test_a_frame_of_ours_in_the_platforms_queue_is_dropped_and_counted(self):
        """On the FM-1 none gets there: the counter shows when an update of fm1-base breaks keeping them out."""
        queued = f"queue {bytes(answer(SESSION, 99, 0)).hex().upper()}"   # as the platform would hand it over, whole
        frames, _ = script("queued", ["wait 100", sysex(HELLO), "wait 10", queued, "wait 600"])
        counters = of(frames, "status")[-1]["counters"]
        self.assertEqual((counters["queued"], sum(counters.values())), (1, 1))

    def test_the_platforms_own_frames_still_reach_it(self):
        frames, sent = script("platform", [
            "wait 100", sysex(HELLO), "wait 10",
            "sysex F0 7D 4C 48 F7",                    # the crash history, which fm1-base answers
            "sysex F0 22 24 35 7F F7",                 # the update's request
            "sysex F0 7D 46 4C 01 F7", "sysex F0 00 32 45 01 F7", "wait 600"])
        self.assertTrue(any(f.startswith(bytes([0xF0, 0x7D, 0x4C, 0x48])) for f in sent), "the crash history answers")
        self.assertEqual(set(of(frames, "status")[-1]["counters"].values()), {0})

    def test_a_new_usb_connection_ends_the_session(self):
        frames, _ = script("usb", ["wait 100", sysex(HELLO), "wait 10", "usb unplug", "wait 10", "usb plug",
                                   "wait 1100"])
        self.assertEqual(of(frames, "question")[-1]["session"], 0)


class Examples(unittest.TestCase):
    """The reader and writer above agree with protocol/examples.json, so the tests above read the protocol right."""

    def test_frames_towards_the_page(self):
        for name, frame, meaning in examples("to page", "welcome", "question", "status", "damaged"):
            with self.subTest(name):
                self.assertEqual(read(frame), meaning)

    def test_encoders_buttons_and_keys(self):
        for name, message, meaning in examples("to page", "encoder", "button", "key"):
            with self.subTest(name):
                self.assertEqual(read_plain(message), meaning)

    def test_frames_towards_the_device(self):
        for name, frame, meaning in examples("to device", "hello", "goodbye", "answer", "slider", "page"):
            with self.subTest(name):
                self.assertEqual(protocol.write(meaning), frame)


if __name__ == "__main__":
    unittest.main()
