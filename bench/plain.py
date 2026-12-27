# SPDX-License-Identifier: GPL-3.0-or-later
"""What the FM-1 does without the Library, measured: plain MIDI on its USB port, as Strudel's own .midi() sends it.

    uv run --with mido --with python-rtmidi python bench/plain.py OUT [--sim] [--only idle hard delay lost]

About a minute and a half, in this order:
    idle     what a block costs when nothing plays, with no page: alone, and while MIDI clock and control changes arrive
    hard     sounds with everything on, left by a page that has gone, played by plain MIDI on four channels and the drums, while
             their controls move: worst and late blocks, on two cores and on one. Silent: a postgain of 0.003
    delay    from a note on the computer to its sound: with the screen still, while the values of its four rows move as fast as the Library
             sends them, which is the most that happens in use, and while it is drawn whole at every frame, which no use does
    lost     sixty notes among as many control changes and clocks as USB takes: is one missing, and does the last control change count?

delay and lost need MASTER at a quarter or more, and are hardly heard: short high notes, very quiet. The recording is that of the USB
audio, which follows MASTER. It needs the package that `make package-bench` builds. Close Strudel's tab.
What it found goes into OUT/plain.json.
"""
import argparse
import json
import random
import statistics
import sys
import time
from pathlib import Path

from device import device, SESSION, Simulated     # (it finds firmware/tests)
from dense_songs import EVERYTHING
from load import frames, RATE, SILENT
from protocol import note, slider

STEPS = ["idle", "hard", "delay", "lost"]
ON, OFF, CC, CLOCK = 0x90, 0x80, 0xB0, 0xF8
DRUM_NOTES = (36, 38, 42, 46, 39, 49)
TICK = {"sound": "square", "attack": 0.001, "release": 0.005, "sustain": 1, "drift": 0, "gain": 0.5, "postgain": 0.06}
APART_S = 0.1


def leave(d, *notes):
    """A page that plays these notes, whose sounds stay on the Device, and goes."""
    d.connect()
    d.play([note(d.ticks(0.3), *n, **c) for n, c in notes])
    d.wait(1)
    d.close()
    d.wait(1.5)


def idle(d):
    """In hundredths of a percent of a block."""
    d.close()
    d.wait(1.5)
    before = d.load()                    # (late blocks count from power-on)
    d.wait(3)
    still = d.load()
    for k in range(1500):
        d.plain(CLOCK)
        d.plain(CC | k % 4, 74, k % 128)
        d.wait(0.002)
    busy = d.load()
    print(f"idle     {still['avg'] / 100:.1f} % of a block, {still['worst'] / 100:.1f} at worst (costs.c says 2.9 on one core and 4.9 on two); while MIDI "
          f"arrives {busy['avg'] / 100:.1f}, {busy['worst'] / 100:.1f}")
    return {"still": still, "busy": busy}, before["late"] == still["late"] == busy["late"]


def hard(d, secs):
    """The heaviest that somebody can do without the Library."""
    found, pick = {}, random.Random(5)
    waves = ("supersaw", "fm", "sawtooth", "square")
    d.switch("redraw", 1)
    for cores in (2, 1):
        d.switch("one_core", 2 - cores)
        leave(d, *(((57, 0.1), {"part": 1 + k, "sound": w, "fuzz": 0.6, "lpf": 2000, "release": 0.4, **EVERYTHING, **SILENT}) for k, w in enumerate(waves)),
              *(((0, 0), {"part": 0, "sound": s, "distort": 1, "room": 0.3, "delay": 0.2, **SILENT}) for s in ("bd", "sd", "hh", "oh", "cp", "cr")))
        before, down = d.load(), []
        end, k = d.now() + secs, 0
        while d.now() < end:
            for channel in range(4):
                d.plain(CC | channel, *pick.choice(((74, pick.randint(40, 127)), (91, pick.randint(1, 127)), (71, pick.randint(0, 90)))))
            if k % 6 == 0:
                new = (pick.randrange(4), pick.randint(40, 76))
                d.plain(ON | new[0], new[1], pick.randint(60, 127))
                down.append(new)
                d.plain(ON | 9, pick.choice(DRUM_NOTES), 110)
                if len(down) > 12:
                    old = down.pop(0)
                    d.plain(OFF | old[0], old[1])
            k += 1
            d.wait(0.01)
        r = d.load()
        for channel, n in down:
            d.plain(OFF | channel, n)
        d.wait(1)
        late = r["late"] - before["late"]
        found[cores] = {**r, "late": late, "dropped": r["dropped"] - before["dropped"]}
        print(f"hard     on {r['cores']} core{'s' if cores > 1 else ''}: {r['avg'] / 100:.1f} %, {r['worst'] / 100:.1f} at worst, {late} late blocks (0 is right), "
              f"{found[cores]['dropped']} voices dropped, {r['taken']} made way", flush=True)
    d.switch(reset=True)
    return found, all(r["late"] == 0 and r["cores"] == cores and r["taken"] for cores, r in found.items())


def starts(x, apart_s=0.05):
    """When each sound of one side of a recording starts, in seconds."""
    loudest = max(map(abs, x), default=0)
    if loudest < 20:
        return []
    found, last = [], -RATE
    for k, v in enumerate(x):
        if abs(v) > 0.3 * loudest:
            if k - last > apart_s * RATE:
                found.append(k / RATE)
            last = k
    return found


def delay(d, out, times):
    """A note of the shared clock, on the right, tells where the Device's time is in the recording. One of plain MIDI, on the left, is sent then."""
    found, good, pick = {}, True, random.Random(1)
    d.connect()

    def rows():
        for k in range(4) if name == "moving" else ():
            d.send(slider(SESSION, k, "lpf", "bass", str(pick.randint(1000, 9999)), pick.randrange(16384)))

    tick = {**TICK, "pan": 0}
    d.play([note(d.ticks(0.3), 88, 0.02, part=1, **tick)])      # (what channel 1 plays from now on)
    d.wait(1)
    for name in ("still", "moving", "whole"):
        d.switch("redraw", name == "whole")
        path = out / f"delay-{name}.wav"
        stop, sent = d.record(path), []
        d.wait(1)
        for _ in range(times):
            rows()
            at = d.ticks(0.15)
            d.play([note(at, 88, 0.02, part=2, **{**TICK, "pan": 1})])
            for _ in range(3):
                d.wait(0.05)
                rows()
            d.wait(pick.uniform(0, 0.02))
            sent.append((d.ticks(0) - at) / 4)
            d.plain(ON, 88, 64)
            d.wait(0.02)
            d.plain(OFF, 88)
            for _ in range(3):
                rows()
                d.wait(0.05)
        d.wait(0.3)
        wrong = stop()
        plain, timed = (starts(x) for x in frames(path))
        if len(plain) != times or len(timed) != times:
            print(f"delay    {name:6} screen: {len(plain)} and {len(timed)} notes in the recording, not {times}: is MASTER at a quarter? {wrong}")
            found[name], good = None, False
            continue
        ms = sorted(1000 * (p - t) - s for p, t, s in zip(plain, timed, sent))
        found[name] = {"median": round(statistics.median(ms), 2), "most": round(ms[-1], 2), "least": round(ms[0], 2)}
        good = good and (name == "whole" or ms[-1] < 20)
        print(f"delay    {name:6} screen: {found[name]['median']:.1f} ms usually, from {ms[0]:.1f} to {ms[-1]:.1f} (up to 2 ms of it may be the clock's) {wrong}", flush=True)
    d.switch(reset=True)
    d.close()
    return found, good


def lost(d, out, times):
    leave(d, ((88, 0.02), {**TICK, "part": 1, "pan": 0}), ((88, 0.02), {**TICK, "part": 2}))
    d.switch("redraw", 1)
    path, pick, others = out / "lost.wav", random.Random(2), 0
    stop = d.record(path)
    d.wait(1)
    for _ in range(times):
        d.plain(ON, 88, 64)
        end, off = d.now() + APART_S, d.now() + 0.02
        while d.now() < end:
            for _ in range(2):
                d.plain(CC | 1, 10, pick.randrange(128))
                d.plain(CLOCK)
                others += 2
            if off and d.now() >= off:
                d.plain(OFF, 88)
                off = None
            d.wait(0.002)
    d.plain(CC | 1, 10, 127)             # (the last one: all to the right)
    d.wait(0.5)
    for _ in range(3):
        d.plain(ON | 1, 88, 64)
        d.wait(0.02)
        d.plain(OFF | 1, 88)
        d.wait(0.2)
    d.wait(0.3)
    wrong = stop()
    d.switch(reset=True)
    left, right = (starts(x) for x in frames(path))
    good = (len(left), len(right)) == (times, 3)
    print(f"lost     {len(left)} of {times} notes among {others} other messages, and the last control change {'counts' if len(right) == 3 else 'does NOT count'} {wrong}")
    return {"notes": len(left), "of": times, "others": others, "last": len(right)}, good


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("out", type=Path)
    a.add_argument("--only", nargs="+", choices=STEPS, default=STEPS)
    a.add_argument("--sim", action="store_true", help="the simulator, to try this script")
    o = a.parse_args()
    o.out.mkdir(parents=True, exist_ok=True)
    d = device(o.sim)
    if not isinstance(d, Simulated) and {"delay", "lost"} & set(o.only):
        print("MASTER at a quarter, and headphones off. In five seconds it starts: very quiet clicks for about half a minute", flush=True)
        time.sleep(5)
    d.switch(reset=True)
    d.connect()                          # (and its clock)
    found, failed = {}, []
    try:
        for name in [s for s in STEPS if s in o.only]:
            r, good = idle(d) if name == "idle" else hard(d, 2 if o.sim else 10) if name == "hard" else \
                delay(d, o.out, 10 if o.sim else 25) if name == "delay" else lost(d, o.out, 15 if o.sim else 60)
            found[name] = r
            failed += [] if good else [name]
    finally:
        d.switch(reset=True)
        d.close()
    (o.out / "plain.json").write_text(json.dumps(found, indent=1) + "\n")
    print(f"NOT as it should be: {', '.join(failed)}" if failed else "all as it should be")
    sys.exit(bool(failed))


if __name__ == "__main__":
    main()
