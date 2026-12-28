# SPDX-License-Identifier: GPL-3.0-or-later
"""What is to be heard at the check of stage 3, step by step, on the FM-1. Before each sound it says what comes and for how long.

    uv run --with mido --with python-rtmidi python bench/listen.py list
    ... listen.py play STEP OUT          one step, by name or number: its sounds, then its question
    ... listen.py key STEP OUT           after the answer: which one was A and which one was B
    --computer 0.2                       through the computer too, from the USB recording, at this share of its volume, about 0.2 s
                                         late: for who has no lead for the FM-1's socket. MASTER does not change it
    --sim, --tape FILE                   the simulator instead, and what the FM-1 plays into a WAV, to try this script

Start with `level` and MASTER at zero: it begins 30 dB down, and its last sound is as loud as the loudest of the others.
If OUT/table.json is there (silent.py), the budget counts with it. Close Strudel's tab.
"""
import argparse
import json
import random
import subprocess
import sys
from pathlib import Path
from typing import NamedTuple

from device import device, SWITCHES
import dense_songs
from protocol import duck, note
from reference_sounds import REFERENCES

LOOPS = {r.name.removeprefix("drums_"): r for r in REFERENCES if r.name.startswith("drums_")}


class Sound(NamedTuple):
    says: str
    seconds: float
    plays: list                          # (seconds, part, sound, pitch, duration, controls) or (seconds, "duck", orbit, attack, depth)
    switches: dict = {}


class Step(NamedTuple):
    name: str
    about: str
    sounds: list
    asks: str
    blind: tuple = ()                    # two lists of sounds: which is A is drawn, and both are heard twice


def changed(plays, **controls):
    return [n if n[1] == "duck" else (*n[:5], {**n[5], **controls}) for n in plays]


def louder(plays, by):
    return [n if n[1] == "duck" else (*n[:5], {**n[5], "postgain": by * n[5].get("postgain", 1)}) for n in plays]


def whole(name):
    w = dense_songs.WHOLE[name]
    return Sound(name.replace("_", " "), w["seconds"], [tuple(n) for n in w["notes"]])


def loop(name, seconds=None, says=None, **controls):
    r = LOOPS[name]
    seconds = seconds or r.seconds
    return Sound(says or f"the {name} Kit", seconds, [(at, 0, own["sound"], 0, 0, {**{k: v for k, v in r.controls.items() if k != "part"},
                                                      "gain": gain, **controls}) for at, _, _, gain, own in r.phrase if at < seconds])


def dense(name, one_core=0):
    return Sound(f"{name}, everything on", dense_songs.seconds(name), dense_songs.SONGS[name], {"one_core": one_core})


def hits(sound, says, times=4, every=0.45, clip=0, **controls):
    """clip: in seconds, as the Library sends it: the hit's duration."""
    return Sound(says, times * every + 0.3, [(k * every, 0, sound, 0, clip, {"gain": 0.8, **controls}) for k in range(times)])


def chord(says, at=(0,), seconds=4, pitches=(57, 64, 67), length=0.12, **controls):
    c = {"gain": 0.7, "lpf": 2600, "release": 0.05, "unison": 3, "spread": 0, **controls}
    return Sound(says, seconds, [(t, 1, "supersaw", p, length, c) for t in at for p in pitches])


def crossfade(ms):
    """Echoes of a chord that rings on, whose time changes every second."""
    times = (0.3, 0.4, 0.25, 0.36, 0.2, 0.3)
    return Sound("", 7, [(k, 1, "supersaw", p, 0.8, {"gain": 0.5, "lpf": 1500, "attack": 0.05, "release": 0.2, "unison": 3, "spread": 0,
                                                       "delay": 0.8, "delaytime": t, "delayfeedback": 0.6})
                         for k, t in enumerate(times) for p in (57, 60, 64)], {"delay_move": ms})


def ducked(depth):
    chords = [(k * 1.739, 1, "supersaw", p, 1.7, {"gain": 0.35, "lpf": 2200, "orbit": 2, "room": 0.3, "spread": 0})
              for k, four in enumerate(((57, 60, 64), (53, 57, 60), (55, 60, 64), (55, 59, 62))) for p in four]
    beats = [k * 60 / 138 for k in range(16)]
    return sorted(chords + [(t, 0, "bd", 0, 0, {"gain": 1}) for t in beats] +
                  ([(t, "duck", 2, 0.25, depth) for t in beats] if depth else []), key=lambda n: n[0])


BELL = {"gain": 0.4, "fm": 1.2, "fmh": 3.5, "decay": 0.5, "sustain": 0, "release": 0.3}
PATTERNS = ("techno_line", "techno_stab", "trance_chords", "garage_bass", "punk_bass", "punk_lead")
STABS = ("rave_stab", "grinding_stab", "wrecked_stab", "dub_chord", "organ_stab", "hoover")
LEADS = ("fuzz_saw", "fuzz_pulse", "screaming_ladder", "trance_lead", "fm_lead")
LOUDEST = dense("punk")              # (test_bench.py checks that it is)

STEPS = [
    Step("level", "MASTER at zero before it starts. Turn it up slowly, and stop where the last sound is comfortable: nothing after it is louder",
         [Sound(f"a dense punk song, {says}", LOUDEST.seconds, louder(LOUDEST.plays, by))
          for says, by in (("very quiet", 0.03), ("quiet", 0.1), ("louder", 0.3), ("as loud as it gets", 1))],
         "Is the last one comfortable?"),
    Step("sides", "Is the lead good? A bell on one side, then on the other, then on both",
         [Sound(says, 1.5, [(0, 1, "fm", 76, 0.5, {**BELL, "pan": pan})]) for says, pan in (("left", 0), ("right", 1), ("both", 0.5))],
         "Left, then right, then both? If all three come from both sides, the lead is bad: go on through the computer"),
    Step("patterns", "The six patterns with their drums, as on the Reference page", [whole(n) for n in PATTERNS],
         "Is each one good? Which one is not?"),
    Step("stabs", "The six stabs", [whole(n) for n in STABS], "Is each one good? Which one is not?"),
    Step("leads", "The five leads", [whole(n) for n in LEADS], "Is each one good? Which one is not?"),
    Step("kits", "The four Kits", [loop(n) for n in LOOPS], "Is each Kit good? Which drum is not?"),
    Step("garage_level", "The garage Kit after the techno one, at two levels", [], "Which one fits better after the techno Kit: A, B, or the same?",
         ([loop("techno", 3.6), loop("garage", 3.6)], [loop("techno", 3.6), loop("garage", 3.6, postgain=1.32)])),
    Step("drum_controls", "Each time a drum as it is, then the same with one control",
         [hits("oh", "an open hat"), hits("oh", "decay .08: shorter", decay=0.08),
          hits("cr", "a cymbal", 2, 1.2), hits("cr", "clip: cut after a fifth of a second", 2, 1.2, clip=0.2),
          hits("bd", "a kick"), hits("bd", "hpf 200: its lows gone", hpf=200),
          hits("bd", "a kick again"), hits("bd", "distort 2: dirty, not much louder", distort=2),
          hits("cp", "a clap"), hits("cp", "room .5: in a room", room=0.5, roomsize=2)],
         "Does each control do what its name says, without a click?"),
    Step("delay", "One short chord and its echoes", [chord("the first echo on the left, the next on the right, and so on", delay=0.7, delaytime=0.35, delayfeedback=0.6)],
         "Do the echoes change side, and do they fall evenly?"),
    Step("crossfade_short", "Echoes whose time changes every second", [], "At the changes, which one is smoother: A, B, or the same?",
         ([crossfade(20)], [crossfade(5)])),
    Step("crossfade_long", "The same, with two other lengths", [], "At the changes, which one is smoother: A, B, or the same?",
         ([crossfade(20)], [crossfade(80)])),
    Step("reverb", "A short chord in three rooms", [chord(f"{s} seconds", seconds=min(s, 5) + 1, room=0.6, roomsize=s) for s in (0.5, 2, 6)],
         "Is each tail even, without a metal ring or a flutter?"),
    Step("ducking", "Chords and a kick", [Sound("nothing goes down", 7, ducked(0)), Sound("the chords go down at each kick", 7, ducked(0.9))],
         "Does the second one pump well, without clicks?"),
    Step("dense", "The four densest songs, and one with every control on every Part. Some long notes end early, to make room",
         [dense(n) for n in dense_songs.SONGS], "Is anything missing that bothers you? In which one?"),
    Step("dense_one_core", "Two of them as an FM-1 with one working core plays them, in mono", [dense(n, 1) for n in ("techno", "trance")],
         "Is it good enough for an FM-1 with a faulty core?"),
    Step("noise", "Only with a good lead. Nothing plays: turn MASTER up to the top, listen, and back to where it was before the time is over. Then a soft tone",
         [Sound("silence: MASTER up, and back", 20, []), Sound("a soft tone", 3, [(0, 1, "sine", 57, 2.5, {"gain": 0.1})])],
         "Any hum, hiss or whistle?"),
]


def play(d, sound):
    """Its notes, on time, and the tail."""
    for name, value in sound.switches.items():
        d.switch(name, value)
    d.wait(0.05)
    base, k = d.ticks(0.4), 0
    plays = sorted(sound.plays, key=lambda n: n[0])
    while k < len(plays) or d.ticks(0) < base + (sound.seconds + 1) * 4000:
        due = []
        while k < len(plays) and (at := base + round(plays[k][0] * 4000)) <= d.ticks(0.3):
            _, part, *n = plays[k]
            if part == "duck":
                due.append(duck(at, *n))
            else:
                due.append(note(at, n[1], n[2], n[3].get("gain", 0.8), part, n[0], **{c: v for c, v in n[3].items() if c != "gain"}))
            k += 1
        d.play(due)
        d.wait(0.01)
    firsts = {name: int(first) for name, first, _ in SWITCHES}
    for name in sound.switches:
        d.switch(name, firsts[name])


def through_computer(share):
    """The USB recording to the computer's output, until the function that this returns is called."""
    tape = subprocess.Popen(["arecord", "-q", "-D", "hw:CARD=FM1,DEV=0", "-f", "S16_LE", "-r", "44100", "-c", "2", "-t", "raw",
                             "--buffer-time=200000"], stdout=subprocess.PIPE)
    out = subprocess.Popen(["pacat", "--playback", "--raw", "--rate=44100", "--channels=2", "--format=s16le", "--latency-msec=150",
                            f"--volume={round(65536 * share)}"], stdin=tape.stdout)

    def stop():
        tape.terminate()
        out.terminate()
    return stop


def lasts(step):
    return sum(s.seconds + 1.5 for s in step.sounds) + 2 * sum(s.seconds + 1.5 for one in step.blind for s in one)


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["list", "play", "key"])
    a.add_argument("step", nargs="?", choices=[s.name for s in STEPS] + [str(k + 1) for k in range(len(STEPS))])
    a.add_argument("out", nargs="?", type=Path)
    a.add_argument("--computer", type=float)
    a.add_argument("--sim", action="store_true")
    a.add_argument("--tape", type=Path)
    o = a.parse_args()
    if o.what == "list":
        for k, s in enumerate(STEPS):
            print(f"{k + 1:2} {s.name:16}{lasts(s):4.0f} s  {'A or B  ' if s.blind else '        '}{s.about}")
        return
    if not o.step or not o.out:
        a.error("name a step and the folder OUT")
    if o.computer is not None and not 0 < o.computer <= 1:
        a.error("--computer takes a share of the volume, up to 1")
    step = STEPS[int(o.step) - 1] if o.step.isdigit() else next(s for s in STEPS if s.name == o.step)
    key = o.out / f"key-{step.name}.json"
    if o.what == "key":
        print(key.read_text() if key.exists() else "this step is not blind, or was not played yet")
        return
    o.out.mkdir(parents=True, exist_ok=True)
    d = device(o.sim)
    table = o.out / "table.json"
    d.table(json.loads(table.read_text()) if table.exists() else {})
    d.switch(reset=True)
    d.connect()
    turns = [("", s) for s in step.sounds]
    if step.blind:
        first = random.randrange(2)
        both = {"A": step.blind[first], "B": step.blind[1 - first]}
        turns = [(letter, s) for _ in range(2) for letter in "AB" for s in both[letter]]
        key.write_text(json.dumps({letter: [{"what": s.says, "switches": s.switches, "postgain": s.plays[0][5].get("postgain", 1)} for s in sounds]
                                   for letter, sounds in both.items()}, indent=1) + "\n")
    print(f"{step.about}. {lasts(step):.0f} s", flush=True)
    stop = d.record(o.tape) if o.tape else through_computer(o.computer) if o.computer else None
    try:
        for letter, s in turns:
            print(f"  {letter + ': ' if letter else ''}{s.says or 'now'}, {s.seconds:.0f} s", flush=True)
            play(d, s)
    except KeyboardInterrupt:
        sys.exit(1)
    finally:
        if stop:
            stop()
        d.switch(reset=True)
        d.close()
    print(step.asks)


if __name__ == "__main__":
    main()
