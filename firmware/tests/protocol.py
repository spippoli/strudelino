# SPDX-License-Identifier: GPL-3.0-or-later
"""The frames of protocol/protocol.md that the tests send to the Device and read from it, and the shared examples.

For the tests only: the firmware has its own code (link.c), and both are checked against protocol/examples.json.
"""
import json
import math
import re
from pathlib import Path

EXAMPLES_FILE = Path(__file__).resolve().parents[2] / "protocol" / "examples.json"
EXAMPLES = json.loads(EXAMPLES_FILE.read_text())["examples"]
ID = bytes([0xF0, 0x7D, 0x55])
NONE = 16383
COUNTERS = ["damaged", "lost", "late", "too late", "full", "refused", "skipped", "dropped voices", "late blocks", "queued"]
HELLO, GOODBYE, ANSWER, BUNDLE, SLIDER, PAGE, KEYS, WELCOME, QUESTION, STATUS = 0x01, 0x02, 0x03, 0x10, 0x20, 0x21, 0x22, 0x41, 0x42, 0x43
NOTE, KNOB, RELEASE = 0x01, 0x04, 0x05
BLOCKS = ["none", "sounds", "muted"]
SOUNDS = {"sawtooth": 1, "supersaw": 2, "triangle": 3, "square": 4, "pulse": 5, "sine": 6, "white": 7, "pink": 8,
          "brown": 9, "fm": 16, "bd": 32, "sd": 33, "hh": 34, "oh": 35, "cp": 36, "rim": 37, "lt": 38, "mt": 39,
          "ht": 40, "cr": 41, "rd": 42}
# the controls of section 8 in the order of their ids, each with its kind
CONTROLS = [("gain", "gain"), ("postgain", "gain"), ("pan", "pan"), ("orbit", "int"),
            ("attack", "time"), ("decay", "time"), ("sustain", "level"), ("release", "time"),
            ("lpf", "freq"), ("lpq", "q"), ("lpenv", "octaves"), ("lpattack", "time"), ("lpdecay", "time"),
            ("lpsustain", "level"), ("lprelease", "time"), ("ftype", "int"), ("drive", "small"),
            ("hpf", "freq"), ("hpq", "q"), ("bpf", "freq"), ("bpq", "q"),
            ("penv", "semitones"), ("pattack", "time"), ("pdecay", "time"), ("vib", "small"), ("vibmod", "small"),
            ("unison", "int"), ("detune", "small"), ("spread", "level"), ("pw", "level"), ("drift", "small"),
            ("fm", "small"), ("fmh", "small"), ("fmenv", "int"), ("fmattack", "time"), ("fmdecay", "time"),
            ("fmsustain", "level"), ("distort", "small"), ("distortvol", "level"), ("shape", "level"),
            ("fuzz", "level"), ("delay", "level"), ("room", "level"),
            ("delaytime", "time"), ("delayfeedback", "level"), ("roomsize", "time"), ("kit", "int"),
            ("velocity", "gain")]
# those that a knob moves on a note that sounds or waits, as section 7 lists them
MOVED = [name for line in re.search(r"^These controls follow a knob:\n\n(.*?)\n\n", (EXAMPLES_FILE.parent / "protocol.md").read_text(), re.M | re.S)[1]
         .replace("\n  ", " ").splitlines() for name in re.findall(r"`(\w+)`", line)]


def clamp14(v):
    return min(16383, max(0, v))


# the kinds of section 3 to their 14-bit numbers
def linear(scale, offset=0):
    return lambda x: clamp14(math.floor(scale * x + 0.5) + offset)


KINDS = {
    "freq": lambda f: clamp14(math.floor(16383 * math.log2(max(f, 20) / 20) / 10 + 0.5)),
    "time": lambda t: 0 if t <= 0 else clamp14(max(1, math.floor(1024 * math.log2(t / 0.0005) + 0.5) + 1)),
    "gain": linear(4096), "level": linear(8191), "pan": linear(16382), "q": linear(256),
    "octaves": linear(1024, 8192), "semitones": linear(128, 8192), "small": linear(128), "int": linear(1),
}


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


def controls_bytes(controls):
    """Controls by name, in their units, as a record ends with them."""
    ids = {name: (i + 1, kind) for i, (name, kind) in enumerate(CONTROLS)}
    return [b for name, x in controls.items() for b in (ids[name][0], *u14(KINDS[ids[name][1]](x)))]


def note(time, pitch, duration, gain=None, part=1, sound="sawtooth", follow=None, **controls):
    """A note record: time is the low 14 bits of its Device time, pitch a MIDI note, duration in seconds. Controls by
    name, in their units. follow: {control: the Binding whose knob moves it}."""
    if gain is not None:
        controls = {"gain": gain, **controls}
    payload = [part, *u14(time & 16383), SOUNDS[sound], *u14(KINDS["small"](pitch)), *u14(KINDS["time"](duration)),
               *controls_bytes(controls), *follow_bytes(follow)]
    return [NOTE, *u14(len(payload)), *payload]


def follow_bytes(follow):
    ids = [name for name, _ in CONTROLS]
    return [b for name, binding in (follow or {}).items() for b in (0x7F, ids.index(name) + 1, binding)]


def follows(meaning):
    """What `follow` of note() is for a note of examples.json."""
    return {f["control"]: f["binding"] for f in meaning.get("follow", [])}


def knob(binding, control, value):
    """A knob record: that Binding's slider moved to a value of the control, in its unit."""
    return [KNOB, 0, 4, binding, *controls_bytes({control: value})]


def settings(time, **controls):
    body = [*u14(time & 0x3FFF), *controls_bytes(controls)]
    return [0x03, *u14(len(body)), *body]


def duck(time, orbit, attack=0.1, depth=1):
    """a duck record, timed: section 7"""
    payload = u14(time & 16383) + [orbit] + u14(KINDS["time"](attack)) + u14(KINDS["level"](depth))
    return [0x02] + u14(len(payload)) + payload


def release():
    return [RELEASE, 0, 0]


def bundle(session, seq, *records):
    return frame(BUNDLE, *u14(session), seq & 127, *[b for r in records for b in r])


def slider(session, row, name="", block="", value="", position=0, group=0, groups=1, empty=False, sound_only=False):
    """A slider row, section 7. Its texts go as they are, to test long ones too."""
    texts = b"".join(t.encode("latin-1") + b"\0" for t in (name, block, value))
    return frame(SLIDER, *u14(session), row, empty + 2 * sound_only, group, groups, *u14(position), *texts)


def page(session, playing, edited=False, mistake=False, blocks=()):
    """A page state, section 7. blocks: "none", "sounds" or "muted" for each of the first Blocks."""
    states = [BLOCKS.index(b) for b in blocks]
    return frame(PAGE, *u14(session), int(playing), edited + 2 * mistake, *states, *[0] * (6 - len(states)))


def keys_sounds(session, *sounds):
    """The keys sounds of a code, section 7, one frame each: dicts with name, sound, part, follow, and controls."""
    def one(slot, name, sound="sawtooth", part=1, follow=None, **controls):
        return frame(KEYS, *u14(session), len(sounds), slot, part, *name.encode("latin-1"), 0, SOUNDS[sound], *controls_bytes(controls),
                     *follow_bytes(follow))
    return [one(k, **s) for k, s in enumerate(sounds)] or [frame(KEYS, *u14(session), 0)]


def note_read(line):
    """The meaning of a simulator's "note part time sound pitch duration id=value..." line, as examples.json gives it."""
    part, time, sound, pitch, duration, *controls = line.split()[1:]
    names = {v: k for k, v in SOUNDS.items()}
    pairs = (c.split("=") for c in controls)
    return {"record": "note", "part": int(part), "time": int(time), "sound": names.get(int(sound), int(sound)),
            "pitch": float(pitch), "duration": float(duration),
            "controls": {CONTROLS[int(i) - 1][0]: float(x) for i, x in pairs}}


def write(meaning):
    """A frame towards the Device from its meaning in examples.json."""
    kind = meaning["type"]
    if kind == "hello":
        return hello(meaning["major"], meaning["minor"], meaning["session"])
    if kind == "goodbye":
        return goodbye(meaning["session"])
    if kind == "answer":
        return answer(meaning["session"], meaning["question"], meaning["held"])
    if kind == "slider":
        fields = {k: v for k, v in meaning.items() if k not in ("type", "session", "row", "soundOnly")}
        return slider(meaning["session"], meaning["row"], sound_only=meaning["soundOnly"], **fields)
    if kind == "page":
        return page(**{k: v for k, v in meaning.items() if k != "type"})
    raise ValueError(kind)


ENCODERS = ["KNOB 1", "KNOB 2", "KNOB 3", "KNOB 4", "SELECT", "ALGORITHM", "PRESETS"]   # cc 20 to 26
BUTTONS = ["PLAY", "SAVE", "HOME", "FX", "SEL", "ENV", "LFO", "EDIT", "GLO", "OCT-", "OCT+", "ARP", "SEQ", "REC"]   # cc 102 to 115


def read_plain(b):
    """The meaning of a plain MIDI message towards the page (section 9), as examples.json gives it."""
    status, d1, d2 = b
    if status == 0xBF and 20 <= d1 < 20 + len(ENCODERS):
        return {"type": "encoder", "encoder": ENCODERS[d1 - 20], "count": d2}
    if status == 0xBF and 102 <= d1 < 102 + len(BUTTONS):
        return {"type": "button", "button": BUTTONS[d1 - 102], "pressed": {127: True, 0: False}[d2]}
    if (status, d2) in ((0x9F, 0x64), (0x8F, 0)):
        return {"type": "key", "note": d1, "pressed": status == 0x9F}
    raise ValueError(f"not a message of ours: {bytes(b).hex(' ')}")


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
