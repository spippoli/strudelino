# SPDX-License-Identifier: GPL-3.0-or-later
"""The frames of protocol/protocol.md that the tests send to the Device and read from it, and the shared examples.

For the tests only: the firmware has its own code (link.c), and both are checked against protocol/examples.json.
"""
import json
import math
from pathlib import Path

EXAMPLES_FILE = Path(__file__).resolve().parents[2] / "protocol" / "examples.json"
EXAMPLES = json.loads(EXAMPLES_FILE.read_text())["examples"]
ID = bytes([0xF0, 0x7D, 0x55])
NONE = 16383
COUNTERS = ["damaged", "lost", "late", "too late", "full", "refused", "skipped", "dropped voices", "late blocks", "queued"]
HELLO, GOODBYE, ANSWER, BUNDLE, WELCOME, QUESTION, STATUS = 0x01, 0x02, 0x03, 0x10, 0x41, 0x42, 0x43
NOTE, RELEASE = 0x01, 0x05
SOUNDS = {"sawtooth": 1, "supersaw": 2, "triangle": 3, "square": 4, "pulse": 5, "sine": 6, "white": 7, "pink": 8,
          "brown": 9, "fm": 16, "bd": 32, "sd": 33, "hh": 34, "oh": 35, "cp": 36, "rim": 37, "lt": 38, "mt": 39,
          "ht": 40, "cr": 41, "rd": 42}
GAIN = 1                                           # the control id of gain


def clamp14(v):
    return min(16383, max(0, v))


# the kinds of section 3 that notes use: to their 14-bit number, and back
def to_small(x):
    return clamp14(math.floor(128 * x + 0.5))


def from_small(v):
    return v / 128


def to_gain(x):
    return clamp14(math.floor(4096 * x + 0.5))


def from_gain(v):
    return v / 4096


def to_time(t):
    return 0 if t <= 0 else clamp14(max(1, math.floor(1024 * math.log2(t / 0.0005) + 0.5) + 1))


def from_time(v):
    return 0 if v == 0 else 0.0005 * 2 ** ((v - 1) / 1024)


def example(name):
    """The example of examples.json with this name: (bytes, meaning)."""
    for e in EXAMPLES:
        if e["name"] == name:
            return bytes.fromhex(e["bytes"]), e["meaning"]
    raise KeyError(name)


def examples(direction, *types):
    """Every example in that direction whose meaning has one of these types, or is damaged when "damaged" is one."""
    kind = lambda meaning: "damaged" if "damaged" in meaning else meaning["type"]
    return [(e["name"], bytes.fromhex(e["bytes"]), e["meaning"]) for e in EXAMPLES
            if e["direction"] == direction and kind(e["meaning"]) in types]


def u14(v):
    return [v >> 7 & 127, v & 127]


def frame(kind, *fields):
    body = [kind, *fields]
    return ID + bytes([*body, (128 - sum(body) % 128) % 128, 0xF7])


def hello(major, minor, session):
    return frame(HELLO, major, minor, *u14(session))


def goodbye(session):
    return frame(GOODBYE, *u14(session))


def answer(session, question, held):
    return frame(ANSWER, *u14(session), question, *u14(min(held, NONE)))


def note(time, pitch, duration, gain=None, part=1, sound="sawtooth"):
    """A note record: time is the low 14 bits of its Device time, pitch a MIDI note, duration in seconds."""
    controls = [] if gain is None else [GAIN, *u14(to_gain(gain))]
    payload = [part, *u14(time & 16383), SOUNDS[sound], *u14(to_small(pitch)), *u14(to_time(duration)), *controls]
    return [NOTE, *u14(len(payload)), *payload]


def release():
    return [RELEASE, 0, 0]


def bundle(session, seq, *records):
    return frame(BUNDLE, *u14(session), seq & 127, *[b for r in records for b in r])


def note_read(line):
    """The meaning of a simulator's "note part time sound pitch duration gain" line, as examples.json gives a note."""
    part, time, sound, pitch, duration, gain = (int(x) for x in line.split()[1:])
    names = {v: k for k, v in SOUNDS.items()}
    return {"record": "note", "part": part, "time": time, "sound": names.get(sound, sound), "pitch": from_small(pitch),
            "duration": from_time(duration), "gain": from_gain(gain)}


def write(meaning):
    """A frame towards the Device from its meaning in examples.json."""
    kind = meaning["type"]
    if kind == "hello":
        return hello(meaning["major"], meaning["minor"], meaning["session"])
    if kind == "goodbye":
        return goodbye(meaning["session"])
    if kind == "answer":
        return answer(meaning["session"], meaning["question"], meaning["held"])
    raise ValueError(kind)


def read(b):
    """The meaning of a frame towards the page, as examples.json gives it."""
    b = bytes(b)
    if b[:3] != ID or b[-1] != 0xF7:
        raise ValueError(f"not a frame of ours: {b.hex(' ')}")
    if sum(b[3:-1]) % 128:
        return {"damaged": "check"}
    kind, f = b[3], b[4:-2]
    n14 = lambda i: f[i] << 7 | f[i + 1]
    n28 = lambda i: n14(i) << 14 | n14(i + 2)
    if kind == WELCOME:
        return {"type": "welcome", "major": f[0], "minor": f[1], "session": n14(2), "firmware": list(f[4:7]),
                "question": f[7], "time": n28(8), "encoders": list(f[12:19])}
    if kind == QUESTION:
        roundtrip = n14(7)
        return {"type": "question", "session": n14(0), "question": f[2], "time": n28(3),
                "roundtrip": None if roundtrip == NONE else roundtrip, "encoders": list(f[9:16])}
    if kind == STATUS:
        values = [n14(4 + 2 * k) for k in range(f[3])]
        meaning = {"type": "status", "session": n14(0), "cores": f[2], "counters": dict(zip(COUNTERS, values))}
        if len(values) > len(COUNTERS):
            meaning["extra"] = values[len(COUNTERS):]
        return meaning
    return {"type": "unknown", "code": kind}
