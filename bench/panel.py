# SPDX-License-Identifier: GPL-3.0-or-later
"""The FM-1's panel, one thing at a time: keys, buttons, encoders, lights and screen. It makes hardly a sound: the keys play a
quiet sine. Close Strudel's tab first.

    uv run --with mido --with python-rtmidi python bench/panel.py touch OUT
        asks for every button, encoder and key in turn, and says what came. What does not come in 30 s is told as missing
    ... panel.py clicks OUT [--secs 20]
        with the whole screen drawn at every frame (the switch `redraw`): asks for 20 clicks counted by hand, then for all knobs turned
        fast, and once more without the redraws. How many clicks came, in how many messages, and whether any was lost on the way
    ... panel.py frames OUT [--secs 20]
        nobody is needed: 100 frames a second, the most that a page sends, two at a time, while the whole screen is drawn at every
        frame. How many the Device left out
    ... panel.py lights OUT, and panel.py screen OUT
        show each state for --secs seconds (6), and say what must be seen
--sim: the simulator, with hands of its own, to try this script. The answers go to OUT/panel-*.json."""
import argparse
import json
import sys
from pathlib import Path

from device import BUTTONS, device, ENCODERS, SESSION, Simulated  # (it finds firmware/tests)
import protocol

KEYS = range(53, 80)                     # F3 to G5, from the left
NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
ORDER = ["FX", "SEL", "ENV", "LFO", "EDIT", "GLO", "HOME", "SAVE", "PLAY", "ARP", "SEQ", "REC", "OCT-", "OCT+"]
assert sorted(ORDER) == sorted(BUTTONS)
QUIET = {"name": "check", "sound": "sine", "gain": 0.03, "attack": 0.01, "release": 0.05}
STATES = [
    ("the six top buttons full, all else dark", dict(playing=False, blocks=["sounds"] * 6)),
    ("the six top buttons dim, all else dark", dict(playing=False, blocks=["muted"] * 6)),
    ("FX, ENV and EDIT full, SEL, LFO and GLO dim", dict(playing=False, blocks=["sounds", "muted"] * 3)),
    ("PLAY green", dict(playing=True)),
    ("PLAY green, and SAVE lit", dict(playing=True, edited=True)),
    ("PLAY red, and SAVE lit", dict(playing=True, edited=True, mistake=True)),
    ("all dark", dict(playing=False)),
]
SCREENS = [
    ("four sliders, the first group of two", [
        dict(name="lpf", block="bass", value="800", position=8192), dict(name="gain", block="bass", value=".5", position=8192),
        dict(name="room", block="chords", value="0.35", position=5700), dict(name="lpf", block="lead", value="2000", position=12000)], 0, 2),
    # (12 letters, the most that the protocol has: the Library cuts them there)
    ("long names and numbers, and none of them cut off in the middle of a letter", [
        dict(name="delayfeedbac", block="averyverylon", value="0.123456", position=100), dict(name="distortvol", block="supersaw 2", value="-10.25", position=16383),
        dict(name="roomsize", block="", value="12000", position=9000), dict(name="lprelease", block="m", value=".05", position=1)], 1, 3),
    ("one slider, SOUND ONLY, and three empty rows", [dict(name="cut", block="$", value="500", position=8192, sound_only=True)] + [dict(empty=True)] * 3, 0, 1),
]


def key_name(note):
    return f"{NAMES[note % 12]}{note // 12 - 1}"


def share(e):
    """Of the clicks of an encoder, how many in a hundred had a message of their own."""
    return 100 * e["alone"] / (e["right"] + e["left"])


class Panel:
    def __init__(self, simulated):
        self.d = device(simulated)
        self.sim = isinstance(self.d, Simulated)
        self.seen = []                   # what the simulator's screen held at each state
        self.d.connect()

    def next(self, s):
        """The next thing that a hand does in `s` seconds, or None."""
        end = self.d.now() + s
        while not self.d.touched:
            if self.d.now() >= end:
                return None
            self.d.wait(0.01)
        return self.d.touched.pop(0)[0]

    def ask(self, what, name, moves, says):
        """Asks for one thing, and waits for both of its messages. moves: what the simulator's hand does. Returns what is wrong, or ""."""
        print(says, flush=True)
        if self.sim:
            for down in moves:
                self.d.hand(what, name if what != "key" else name - KEYS[0], down)
                self.d.wait(0.05)
        want = ["down", "up"] if what != "encoder" else ["right", "left"]
        others = []
        while want:
            m = self.next(30)
            if m is None:
                return f"missing: {' and '.join(want)}" + (f", but {', '.join(others)} came" if others else "")
            its = m.get("button", m.get("encoder", m.get("note")))
            if m["type"] == "encoder":
                step = (m["count"] - self.counts[its] + 64) % 128 - 64
                self.counts[its] = m["count"]
                way = "right" if step > 0 else "left"
            else:
                way = "down" if m.get("pressed") else "up"
            if m["type"] == what and its == name:
                want = [w for w in want if w != way]
            elif (label := key_name(its) if m["type"] == "key" else its or m["what"]) not in others:
                others.append(label)
                print(f"  that was {label}", flush=True)
        return f"{', '.join(others)} came too" if others else ""

    def touch(self):
        for frame in protocol.keys_sounds(SESSION, QUIET):
            self.d.send(frame)
        self.d.wait(0.2)
        self.counts, self.d.touched = dict(self.d.counts), []
        found = {}
        for name in ORDER:
            found[name] = self.ask("button", name, (1, 0), f"press {name}")
        for name in ENCODERS:
            found[name] = self.ask("encoder", name, (3, -3), f"turn {name} three clicks to the right, then three to the left")
        for note in KEYS:
            found[key_name(note)] = self.ask("key", note, (1, 0), "press every key from the left, one at a time" if note == KEYS[0] else f"  {key_name(note)}")
        wrong = {name: what for name, what in found.items() if what}
        print("\n".join(f"{name}: {what}" for name, what in wrong.items()) or f"all {len(found)} work")
        return found, not any(what.startswith("missing") for what in wrong.values())

    def turned(self, s, script=()):
        """What the encoders say for `s` seconds: clicks both ways, messages, and the clicks that the messages do not account for."""
        self.d.wait(1.2)                 # (a question has come, with the counts)
        self.d.touched = []
        before, end = dict(self.d.counts), self.d.now() + s
        while self.d.now() < end:
            for name, clicks in script:
                self.d.hand("encoder", name, clicks)
            self.d.wait(0.02)
        print("stop", flush=True)
        # Hands go on for a moment. Once they have been still for longer than a question takes to come, it has the counts of the end.
        seen, still = len(self.d.touched), self.d.now()
        while self.d.now() < still + 1.5:
            self.d.wait(0.02)
            if len(self.d.touched) != seen:
                seen, still = len(self.d.touched), self.d.now()
        last, found = dict(before), {}
        for m, _ in self.d.touched:
            if m["type"] != "encoder":
                continue
            e = found.setdefault(m["encoder"], {"right": 0, "left": 0, "messages": 0, "alone": 0})
            step = (m["count"] - last[m["encoder"]] + 64) % 128 - 64
            last[m["encoder"]] = m["count"]
            e["right" if step > 0 else "left"] += abs(step)
            e["messages"] += 1
            e["alone"] += abs(step) == 1
        for name, e in found.items():
            e["lost"] = (self.d.counts[name] - last[name] + 64) % 128 - 64
        return found

    def clicks(self, s):
        self.d.switch("redraw", 1)
        try:
            print("turn KNOB 1 by 20 clicks to the right, counted, at any speed. 15 seconds", flush=True)
            counted = self.turned(15 if not self.sim else 1, [("KNOB 1", 1)] if self.sim else ())
            right = sum(e["right"] - e["left"] for e in counted.values())
            print(f"{right} clicks came")
            fast = self.fast(s, "")
        finally:
            self.d.switch("redraw", 0)
        still = self.fast(s, " again, with the screen still")
        return {"counted": right, "fast": fast, "still": still}, bool(fast) and all(e["lost"] == 0 and share(e) >= 95 for e in fast.values())

    def fast(self, s, how):
        print(f"now turn all the knobs as fast as you can, both ways, for {s:.0f} seconds{how}. Stop when it says so", flush=True)
        found = self.turned(s, [("KNOB 1", 1), ("KNOB 3", -1)] if self.sim else ())
        for name, e in sorted(found.items()):
            print(f"{name:9} {e['right'] + e['left']:5} clicks in {e['messages']:5} messages, {share(e):.0f} % of the clicks alone in theirs (95 wanted), {e['lost']} lost")
        return found

    def frames(self, s):
        def counts():
            self.d.wait(1.2)             # (a status comes with the welcome, and a second at most after a count has changed)
            return self.d.status[-1]["counters"]
        before, sent = counts(), 0
        self.d.switch("redraw", 1)
        try:
            end = self.d.now() + s
            while self.d.now() < end:
                at = self.d.now()
                for _ in range(2):
                    self.d.send(protocol.bundle(SESSION, self.d.seq))
                    self.d.seq, sent = self.d.seq + 1, sent + 1
                self.d.wait(max(0.001, at + 0.02 - self.d.now()))
        finally:
            self.d.switch("redraw", 0)
        after = counts()
        grown = {name: after[name] - before[name] for name in ("damaged", "lost", "full", "queued")}
        print(f"{sent} frames sent, left out: " + ", ".join(f"{name} {n}" for name, n in grown.items()))
        return {"sent": sent, **grown}, not any(grown.values())

    def show(self, states, send, s):
        for what, state in states:
            print(what, flush=True)
            for frame in send(state):
                self.d.send(frame)
            self.d.wait(s)
            if self.sim:
                self.seen.append(self.d.ask("rows"))
        return [what for what, _ in states], True

    def lights(self, s):
        return self.show(STATES, lambda state: [protocol.page(SESSION, **state)], s)

    def screen(self, s):
        return self.show([(what, state) for what, *state in SCREENS],
                         lambda state: [protocol.slider(SESSION, k, group=state[1], groups=state[2], **row) for k, row in enumerate(state[0])], s)


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["touch", "clicks", "frames", "lights", "screen"])
    a.add_argument("out", type=Path)
    a.add_argument("--secs", type=float)
    a.add_argument("--sim", action="store_true")
    o = a.parse_args()
    o.out.mkdir(parents=True, exist_ok=True)
    p = Panel(o.sim)
    try:
        found, good = p.touch() if o.what == "touch" else getattr(p, o.what)(o.secs or 20) if o.what in ("clicks", "frames") else getattr(p, o.what)(o.secs or 6)
    finally:
        p.d.close()
    (o.out / f"panel-{o.what}.json").write_text(json.dumps(found, indent=1) + "\n")
    if p.sim:
        p.d.end()
    sys.exit(not good)


if __name__ == "__main__":
    main()
