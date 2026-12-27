# SPDX-License-Identifier: GPL-3.0-or-later
"""What the Synth costs on the FM-1, against the table in firmware/costs.c, and its worst blocks when it is full.

    uv run --with mido --with python-rtmidi python bench/load.py costs OUT    every row of the table, on one core. A minute.
                                         What it found goes in OUT/table.json, as a table
    ... load.py set OUT                  from now on the budget counts with OUT/table.json, until power-off, so that the rest of a
                                         check needs no other install. `unset OUT` goes back to the table of costs.c
    ... load.py full OUT                 dense songs on one core and on two, some with everything on, without the guard of late
                                         blocks and with it, while the screen draws, the USB audio is recorded and 100 frames a
                                         second arrive. Six minutes
    ... load.py ceilings OUT             the hardest songs on two cores, with the budget at 75, 70 and 65 %. Two minutes
    ... load.py usb OUT                  is a frame of the USB recording ever lost? Dense songs again, on one core and on two, while
                                         the recording gets the number of each frame instead of the sound. Five minutes
    ... load.py fail OUT                 a dense song, recorded: after 8 s the second core stops in the middle of a voice. How long
                                         was the longest silence? Two cores again only after a power-off
    --sim                                the simulator instead: the table then says the same as the measures, or the script is wrong

It needs the package that `make package-bench` builds, and the session: close Strudel's tab. All but fail are silent: their notes
play at a postgain of 0.003, which costs the same as any other. fail is heard, if MASTER is not at zero: the recording does not
follow it.
The figures go in OUT/WHAT.json too. Shares of a core, or of a block, in %.
"""
import argparse
import array
import json
import math
import sys
import wave
from pathlib import Path

from device import COSTS, device
import dense_songs
from protocol import duck, knob, note

TABLE = {name: (int(cost), how) for name, cost, how in COSTS}


RATE = 44117.647                         # frames a second in the USB recording: the FM-1's own
SILENT = {"postgain": 0.003}               # (after the fuzz, which would make a low gain loud again)


class Bench:
    def __init__(self, d):
        self.d, self.wrong = d, []

    def drums(self, *sounds, secs=0.8, **more):
        """The average load while these drums sound, each hit five times a second: a hit ends just before the next. more: controls."""
        d = self.d
        at = d.ticks(0.35)
        r = self.measured([note(at + 800 * k, 0, 0, 0.03, 0, s, **SILENT, **more) for k in range(9) for s in sounds], at, " ".join(sounds), secs, 1.8)
        d.wait(3.5 if "cr" in sounds else 1)   # (the last ones ring on)
        return r

    def measure(self, notes, name="", secs=0.8, more=lambda at: [], turns=()):
        """The average load while these notes sound: a list of controls, one for each. more: other records, from when they start.
        turns: the two knob records that take turns meanwhile, 100 in a second."""
        d = self.d
        at = d.ticks(0.35)
        long = secs + 0.9
        return self.measured([note(at, c.get("pitch", 45 + k), long, c.get("gain", 0.03), c.get("part", 1), c.get("sound", "sawtooth"),
                     **{**SILENT, "attack": 0.01, "sustain": 1, "release": 0.01,
                        **{n: v for n, v in c.items() if n not in ("pitch", "gain", "part", "sound")}}) for k, c in enumerate(notes)] + more(at),
                             at, name, secs, long, turns)

    def measured(self, notes, at, name, secs, long, turns=()):
        d = self.d
        d.play(notes)
        while d.ticks(0) < at + 1200:    # (0.3 s after the first: the attack and what turns are over)
            d.wait(0.02)
        before = d.load()
        for k in range(round(100 * secs) if turns else 0):
            d.play([turns[k % 2]])       # (it waits for 10 ms)
        d.wait(0 if turns else secs)
        r = d.load()
        while d.ticks(0) < at + (long + 0.1) * 4000:
            d.wait(0.02)
        if any(r[k] != before[k] for k in ("late", "dropped")) or r["taken"] or before["taken"]:
            self.wrong.append(name)      # not all of them sounded, or not in time
        return r

    def each(self, controls, few=2, many=6, **more):
        """What one more such note costs, in hundredths of a percent."""
        a, b = (self.measure([{**controls, **more}] * n, str(controls))["avg"] for n in (few, many))
        return (b - a) / (many - few)


def costs(b):
    d, rows, found = b.d, {}, {}

    def row(name, value, *parts):
        """parts: the rows of the table that this measure adds up, with how many times each."""
        want = sum(TABLE[p][0] * n for p, n in parts)
        how = "/".join(sorted({TABLE[p][1].lower() for p, _ in parts}))
        rows[name] = {"measured": round(value / 100, 2), "table": want / 100, "how": how}
        # What is off goes to the first part, the others stay as they are: only their sum is measured. One that was measured before
        # stays too, unless it is well off. Rounded up, and the dearer one if two rows measure the same
        first, times = parts[0]
        off = (value - want) / times
        if abs(off) > (2 if TABLE[first][1] == "ESTIMATED" else 10):
            found[first] = max(found.get(first, 0), 5, 5 * math.ceil((TABLE[first][0] + off - 1) / 5))
        print(f"  {name:44}{value / 100:7.2f}  table {want / 100:6.2f}  {(value - want) / 100:+6.2f}  {how}", flush=True)

    d.switch("one_core", 1)
    d.switch("ceiling", 16383)
    d.switch("guarded", 0)
    d.wait(0.3)
    print("one core, shares of it in %")
    d.load()                             # (what was counted before this check)
    # (a delay or a reverb of what played before may still be fading, which costs several times what is measured here)
    last, idle = None, b.measure([])["avg"]
    while last is None or abs(idle - last) > 5:
        last, idle = idle, b.measure([])["avg"]
    d.switch("limited", 0)
    d.wait(0.1)
    bare = b.measure([])["avg"]
    d.switch("limited", 1)
    d.wait(0.1)
    row("nothing playing, without the limiter", bare, ("FIXED", 1), ("BEFORE", 1))
    row("the limiter", idle - bare, ("LIMITER", 1))
    saw = b.each({}, 4, 20)
    two, seven = (b.each({"sound": "supersaw", "unison": n}, 1, 5) for n in (2, 7))
    one_saw = (seven - two) / 5
    voice = saw - one_saw
    row("a sawtooth", one_saw, ("SAWTOOTH", 1))
    row("a voice, whatever it plays", voice, ("VOICE", 1))
    for sound, name in (("triangle", "TRIANGLE"), ("square", "PULSE"), ("sine", "SINE"), ("white", "WHITE"), ("pink", "PINK"),
                        ("brown", "BROWN")):
        row(f"{sound}, without its voice", b.each({"sound": sound}, 4, 16) - voice, (name, 1))
    row("fm, without its voice", b.each({"sound": "fm", "fm": 2, "fmh": 2, "fmattack": 0.001, "fmdecay": 20, "fmsustain": 0.3}, 4, 16) - voice, ("FM", 1))
    slide = {"penv": 7, "pattack": 0, "pdecay": 20}
    more = {}
    for name, controls in (("SLIDE", slide), ("VIBRATO", {"vib": 5, "vibmod": 0.3})):
        plain = b.each(controls, 4, 16) - saw
        rich = b.each({"sound": "supersaw", "unison": 7, **controls}, 1, 5) - seven
        more[name] = (plain, (rich - plain) / 6)
    slid = (more["SLIDE"][1] + more["VIBRATO"][1]) / 2
    row("penv, for each sawtooth", more["SLIDE"][1], ("SLID_WAVE", 1))
    row("vib, for each sawtooth", more["VIBRATO"][1], ("SLID_WAVE", 1))
    row("penv", more["SLIDE"][0] - slid, ("SLIDE", 1))
    row("vib", more["VIBRATO"][0] - slid, ("VIBRATO", 1))
    low = b.each({"lpf": 900}) - saw
    row("lpf, all of it", low, ("LOWPASS", 1), ("TWICE", 1), ("CLIP", 2))
    row("lpf with ftype 1, all of it", b.each({"lpf": 900, "ftype": 1}) - saw, ("LADDER", 1), ("TWICE", 1), ("CLIP", 2))
    row("lpenv", b.each({"lpf": 900, "lpenv": 2, "lpattack": 0.01, "lpdecay": 20}) - saw - low, ("LOWPASS_ENV", 1))
    row("hpf", b.each({"hpf": 300}) - saw, ("HIGHPASS", 1))
    row("bpf", b.each({"bpf": 900}) - saw, ("BANDPASS", 1))
    row("distort, all of it", b.each({"distort": 1}) - saw, ("DISTORT", 1), ("TWICE", 1), ("CLIP", 1))
    gain = {"gain": 0.03, "follow": {"gain": 0}}
    few, many = (b.measure([gain] * n, "a knob", turns=[knob(0, "gain", v) for v in (0.02, 0.03)])["avg"] for n in (2, 6))
    row("a knob that turns gain, for each note", (many - few) / 4 - saw, ("FOLLOW", 1))
    high = {"hpf": 300, "follow": {"hpf": 0}}
    few, many = (b.measure([high] * n, "a knob", turns=[knob(0, "hpf", v) for v in (200, 300)])["avg"] for n in (2, 6))
    row("a knob that turns hpf, for each note", (many - few) / 4 - saw, ("FOLLOW", 1), ("HIGHPASS", 1))
    together, apart = (b.measure([{"pan": k / 16 if own else 0.3} for k in range(16)], "mix")["avg"] for own in (0, 1))
    mix = (apart - together) / 15
    row("a way into the mix", mix, ("MIX", 1))
    down = b.measure([{"pan": k / 16, "orbit": 2} for k in range(16)], "duck", more=lambda at: [duck(at + 100, 2, 3)])["avg"]
    row("an orbit that is turned down, for a way", (down - apart) / 16, ("DUCK", 1))
    d.switch("delay_move", 16383)        # (so that it goes on for as long as the measure)
    sent, all_sent = (b.measure([{"pan": k / 16, "delay": 0.01 if k < n else 0} for k in range(16)], "sends")["avg"] - apart for n in (1, 16))
    send = (all_sent - sent) / 15
    row("a send", send, ("SEND", 1))
    row("the delay", sent - send, ("DELAY", 1))
    moving = b.measure([{"pan": k / 16, "delay": 0.01 if k < 1 else 0, "delaytime": 0.3} for k in range(16)], "move")["avg"] - apart
    row("the delay, on its way to a new time", moving - sent, ("DELAY_MOVE", 1))
    d.switch("delay_move", 20)
    d.wait(1.5)                          # (it rests when the last second of it was silent)
    roomy = b.measure([{"pan": k / 16, **({} if k else {"room": 0.01, "roomsize": 0.1})} for k in range(16)], "room")["avg"] - apart
    row("the reverb", roomy - send, ("REVERB", 1))
    d.wait(0.5)
    parts = [{"part": p} for p in range(1, 5)]
    clean, fuzzed = (b.measure([{**c, **f} for c in parts], "fuzz")["avg"] for f in ({}, {"fuzz": 0.5}))
    # (its notes no longer have their own way into the mix)
    fuzz = (fuzzed - clean) / 4
    row("fuzz on a Part, all of it", fuzz + mix, ("FUZZ", 1), ("TWICE", 1), ("CLIP", 1))
    # (each drum has one voice)
    kick, kicks, snare, clap = (b.drums(*s)["avg"] for s in (["ht"], ["bd", "lt", "mt", "ht"], ["ht", "sd"], ["ht", "cp"]))
    one = (kicks - kick) / 3
    row("bd or a tom, all of it", one, ("KICK", 1), ("HIT", 1), ("ONCE", 1))
    row("sd or rim", snare - kick, ("SNARE", 1), ("HIT", 1), ("ONCE", 1))
    row("cp", clap - kick, ("CLAP", 1), ("HIT", 1), ("ONCE", 1))
    row("the drum Part", kick - idle - one - mix, ("DRUMS", 1))
    metal, metals = (b.drums(*s)["avg"] for s in (["rd"], ["oh", "cr", "rd"]))
    row("a hat or a cymbal", (metals - metal) / 2, ("METAL", 1), ("HIT", 1))
    for name, amount, cost in (("hpf", 300, "HIT_HIGHPASS"), ("distort", 1, "HIT_DISTORT")):
        row(f"{name} on a bd or a tom", (b.drums("bd", "lt", "mt", "ht", **{name: amount})["avg"] - kicks) / 4, (cost, 2))
        row(f"{name} on a hat or a cymbal", (b.drums("oh", "cr", "rd", **{name: amount})["avg"] - metals) / 3, (cost, 1))
    d.switch("one_core", 2)
    d.wait(0.1)
    wide = {"sound": "supersaw", "unison": 2}
    row("a supersaw's second side", b.each(wide, 1, 7) - two, ("SIDES", 1))
    together, apart = (b.measure([{**wide, "pan": k / 8 if own else 0.3} for k in range(8)], "mix")["avg"] for own in (0, 1))
    row("a way into the mix in stereo", (apart - together) / 7, ("MIX_WIDE", 1))
    d.switch("one_core", 0)
    d.wait(0.1)
    clean, fuzzed = (b.measure([{**c, **f} for c in parts], "fuzz")["avg"] for f in ({}, {"fuzz": 0.5}))
    row("a fuzz on two cores, more than on one", (fuzzed - clean) / 2 - fuzz, ("FUZZ_BOTH", 1))
    d.wait(0.5)
    r = b.measure([{"lpf": 900}] * 13, "two cores")
    each = TABLE["VOICE"][0] + TABLE["SAWTOOTH"][0] + TABLE["LOWPASS"][0] + TABLE["TWICE"][0] + 2 * TABLE["CLIP"][0]
    fixed = TABLE["FIXED"][0] + TABLE["BEFORE"][0] + TABLE["LIMITER"][0] + TABLE["SECOND"][0]
    first = round((r["cost"][0] - fixed - TABLE["MIX"][0]) / each)   # how many of the voices the first core had
    alone = max(idle + first * (saw + low), TABLE["BEFORE"][0] + TABLE["LIMITER"][0] + (13 - first) * (saw + low)) + mix
    row("working together, on each core", r["avg"] - alone, ("SECOND", 1))
    print(f"  before the first voice, with 13 of them: {r['plan'][0] / 100:.2f} on average, {r['plan'][1] / 100:.2f} at worst "
          f"(the front panel, which the table has at {TABLE['BEFORE'][0] / 100:.2f}, and the budget's own work)")
    print(f"  the second core's stack: {r['stack']} of 2816 bytes")
    if b.wrong:
        print("NOT VALID, as voices were left out or blocks late:", ", ".join(b.wrong))
    new = {name: cost for name, cost in found.items() if cost != TABLE[name][0]}
    print("the table would change:", ", ".join(f"{name} {TABLE[name][0]} to {cost}" for name, cost in new.items()) or "nowhere")
    return {"rows": rows, "not valid": b.wrong, "table": {**{name: cost for name, (cost, _) in TABLE.items()}, **new}}


# dense songs, each more than fits: (Part, sound, notes struck together, seconds between them, how long they last, controls)
SONGS = {
    "filtered saws": [(p, "sawtooth", 3, 0.11, 0.3, {"lpf": 1200, "lpenv": 1, "release": 0.4}) for p in (1, 2, 3, 4)],
    "supersaw gate": [(1, "supersaw", 4, 0.109, 0.076, {"lpf": 1800, "release": 0.3}), (2, "supersaw", 3, 0.217, 0.1, {"hpf": 300, "release": 0.4})],
    "four fuzzes": [(p, "square", 2, 0.12, 0.2, {"fuzz": 0.6, "lpf": 1500, "release": 0.3}) for p in (1, 2, 3, 4)],
    "every control": [(p, "supersaw", 2, 0.13, 0.25, {"lpf": 2000, "ftype": 1, "hpf": 200, "bpf": 900, "distort": 1, "vib": 5, "penv": 3,
                                                       "release": 0.3}) for p in (1, 2)],
    # everything on: drums, FM, effects, fuzz and ducking (firmware/tests/dense_songs.py)
    **{f"dense {name}": name for name in dense_songs.SONGS},
}


def coming(lines, level):
    """What plays, one record after the other, for ever: when, in ticks from the start, and the record for a Device time. lines: as
    above, or the name of a dense song."""
    turn = 0
    while isinstance(lines, str):
        for at, part, *n in dense_songs.SONGS[lines]:
            when = round(4000 * (turn * dense_songs.seconds(lines) + at))
            if part == "duck":
                yield when, lambda at, n=n: duck(at, *n)
            else:
                sound, pitch, duration, c = n
                c = {"gain": 0.8, **c, **level}
                yield when, lambda at, n=(pitch, duration), c={"part": part, "sound": sound, **c}: note(at, *n, **c)
        turn += 1
    turns = [0] * len(lines)
    while lines:
        k = min(range(len(lines)), key=lambda k: turns[k] * lines[k][3])
        part, sound, many, every, long, controls = lines[k]
        for n in range(many):
            pitch = 40 + (7 * turns[k]) % 24 + 4 * n
            yield round(turns[k] * every * 4000), lambda at, n=(pitch, long, 0.1, part, sound), c={**level, **controls}: note(at, *n, **c)
        turns[k] += 1


HARDEST = ("filtered saws", "dense everything", "dense punk", "dense trance")
NOTHING = (float("inf"), None)             # no more records


def song(b, lines, secs, level=SILENT, then=None):
    """Plays it for secs, and says what the FM-1 measured after the first half second. then: (after so many seconds, do this)."""
    d = b.d
    base = d.ticks(0.4)
    records = coming(lines, level)
    after, record = next(records, NOTHING)
    started = None
    while d.ticks(0) < base + secs * 4000:
        now, due = d.ticks(0.25), []
        while base + after <= now:
            due.append(record(base + after))
            after, record = next(records, NOTHING)
        d.play(due)
        d.wait(0.01)
        if then and d.ticks(0) > base + then[0] * 4000:
            then[1]()
            then = None
        if started is None and d.ticks(0) > base + 2000:
            started = d.load()
    r = d.load()
    d.wait(0.9)
    return {**r, "late": r["late"] - started["late"], "dropped": r["dropped"] - started["dropped"]}


def full(b, secs):
    d, found = b.d, {}
    stop = d.record("/dev/null")         # (the FM-1 sends its USB audio only when a computer reads it)
    d.switch("redraw", 1)
    print("each song: the average and the worst block, late blocks and dropped voices\n"
          f"  {'':18}{'':10}{'without the guard':>26}{'with it':>30}")
    try:
        for cores in (1, 2):
            d.switch("one_core", 2 - cores)
            for name, lines in SONGS.items():
                text = f"  {name:18}{cores} core{'s' if cores > 1 else ' '}  "
                for guarded in (0, 1):
                    d.switch("guarded", guarded)
                    r = song(b, lines, secs)
                    found[f"{name}, {cores}, {'with' if guarded else 'without'} the guard"] = r
                    text += f"{r['avg'] / 100:8.1f} {r['worst'] / 100:6.1f}  late {r['late']:<3} dropped {r['dropped']:<3}"
                    if r["cores"] != cores:
                        text += f" (ran on {r['cores']})"
                    if r["blocks"] < 0.7 * (secs - 0.5) * 172:
                        text += " (too few blocks)"
                print(text + f"  taken {r['taken']}, costs said {max(r['cost']) / 100:.1f}", flush=True)
    finally:
        wrong = stop()
    if wrong:
        print(f"the recording: {wrong}")
    return {**found, "recording": wrong}


def frames(path):
    """A WAV as two lists, left and right, of whole numbers."""
    with wave.open(str(path)) as w:
        x = array.array("h", w.readframes(w.getnframes()))
    return x[::2], x[1::2]


ROUND = (251, 241)                        # what number_frames() in speaker.c counts to, on each side


def numbers(left, right):
    """Which frame each one is, up to 60,491, from the two remainders. None: no number, as in silence."""
    # (one number leaves both remainders: left + 251 k, and 251 is 10 more than 241)
    tenth = pow(10, -1, 241)
    for p, q in zip(left, right):
        yield p + 251 * ((q - p) * tenth % 241) if 0 <= p < 251 and 0 <= q < 241 else None


def breaks(path):
    """Where a recording of numbered frames does not go on: (second, frames lost; below 0 so many came twice). It is looked at from the
    first 100 frames in a row that go on: before, while its USB audio starts, the FM-1 repeats a frame."""
    all_of_them, n = 251 * 241, list(numbers(*frames(path)))
    ahead = [None if p is None or q is None else (q - p - 1 + 30000) % all_of_them - 30000 for p, q in zip(n, n[1:])]
    row = 0
    for begin, lost in enumerate(ahead):
        row = row + 1 if lost == 0 else 0
        if row == 100:
            break
    else:
        return [(0.0, None)]                 # no numbers at all
    found, last = [], None
    for k in range(begin, len(ahead)):
        if ahead[k] == -1 and last == k - 1 and found[-1][1] is not None and found[-1][1] < 0:
            found[-1] = (found[-1][0], found[-1][1] - 1)   # (the same frame once more)
        elif ahead[k] != 0:
            found.append((round((k + 1) / RATE, 2), ahead[k]))
        last = k if ahead[k] != 0 else last
    return found


def ceilings(b, secs):
    """The dense songs that are the hardest for two cores, with the budget at three ceilings."""
    d, found = b.d, {}
    stop = d.record("/dev/null")
    d.switch("redraw", 1)
    print("on two cores, with the guard: the average and the worst block, what comes before the voices at worst, late blocks, and voices "
          "that notes took")
    try:
        for name in HARDEST:
            text = f"  {name:18}"
            for ceiling in (7500, 7000, 6500):
                d.switch("ceiling", ceiling)
                r = found[f"{name}, {ceiling}"] = song(b, SONGS[name], secs)
                text += (f" | {ceiling // 100} %: {r['avg'] / 100:5.1f} {r['worst'] / 100:6.1f} {r['plan'][1] / 100:5.1f}  late {r['late']:<3}"
                         f"taken {r['taken']:<4}")
            print(text, flush=True)
    finally:
        wrong = stop()
    if wrong:
        print(f"the recording: {wrong}")
    return found


def usb(b, secs, out):
    d, found = b.d, {}
    d.switch("numbered", 1)
    d.wait(0.3)
    print("a recording of each song: what the load was, and the frames that were lost")
    for name, cores in (("nothing playing", 2), *((n, c) for c in (1, 2) for n in ("dense trance", "dense punk", "dense everything"))):
        d.switch("one_core", 2 - cores)
        d.switch("redraw", int(name != "nothing playing"))
        for turn in (1, 2):
            path = out / "usb.wav"
            stop = d.record(path)
            r = song(b, SONGS.get(name, []), secs)
            wrong = stop()
            lost = breaks(path)
            seconds = len(frames(path)[0]) / RATE
            path.unlink()                # (only what was found is kept: a song's is 5 MB)
            if seconds < secs:
                wrong = f"{wrong} only {seconds:.0f} s were recorded".strip()
            found[f"{name}, {cores}, {turn}"] = {**r, "breaks": lost, "seconds": seconds, "computer": wrong}
            print(f"  {name:18}{cores} core{'s' if cores > 1 else ' '} {r['avg'] / 100:6.1f} {r['worst'] / 100:6.1f}  late {r['late']:<3}"
                  f"{seconds:5.0f} s, {len(lost)} breaks {lost[:6] or ''}  {wrong}", flush=True)
    return found


def silences(path, quiet=0.001):
    """The longest stretch of a recording in which both sides stay below `quiet`, from the first sound to the last: (ms, second)."""
    left, right = frames(path)
    longest, at, last = 0, 0, None
    for k, (p, q) in enumerate(zip(left, right)):
        if abs(p) > 32768 * quiet or abs(q) > 32768 * quiet:
            if last is not None and k - last > longest:
                longest, at = k - last, last
            last = k
    return round(1000 * longest / RATE, 1), round(at / RATE, 2)


def fail(b, secs, out):
    d = b.d
    if d.load()["cores"] != 2:
        sys.exit("The FM-1 already renders on one core: switch it off and on first")
    print(f"a dense song on both cores, in stereo. After {secs:g} s the second core stops", flush=True)
    stop = d.record(out / "fail.wav")
    r = song(b, SONGS["dense trance"], 2 * secs, {}, (secs, lambda: (print("now it stops", flush=True), d.switch("fail_second", 1))))
    wrong = stop()
    ms, at = silences(out / "fail.wav")
    print(f"cores {r['cores']}, why {r['why']} (2: it was late), late blocks {r['late']}, worst block {r['worst'] / 100:.1f} %, voices "
          f"dropped {r['dropped']}. The longest silence: {ms} ms, {at} s into OUT/fail.wav. {wrong}")
    return {**r, "silence": ms, "computer": wrong}


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["costs", "set", "unset", "full", "ceilings", "usb", "fail"])
    a.add_argument("out", type=Path)
    a.add_argument("--secs", type=float, help="how long each song is: 8 for full, before and after for fail; 20 for usb")
    a.add_argument("--sim", action="store_true", help="the simulator, to try this script")
    a.add_argument("--slow", type=int, default=100, help="with --sim: its processor takes this many percent of what costs.c says")
    o = a.parse_args()
    o.out.mkdir(parents=True, exist_ok=True)
    d = device(o.sim, o.slow)
    if o.what in ("set", "unset"):
        table = json.loads((o.out / "table.json").read_text()) if o.what == "set" else {}
        now = d.table(table)
        print("the budget counts with", ", ".join(f"{name} {now[name]}" for name, (cost, _) in TABLE.items() if now[name] != cost) or
              "the table of costs.c")
        return
    d.switch(reset=True)
    if o.what == "costs":
        d.table({})
    d.connect()
    b = Bench(d)
    try:
        found = costs(b) if o.what == "costs" else full(b, o.secs or 8) if o.what == "full" else \
            ceilings(b, o.secs or 10) if o.what == "ceilings" else \
            usb(b, o.secs or 20, o.out) if o.what == "usb" else fail(b, o.secs or 8, o.out)
    finally:
        d.switch(reset=True)
        d.close()
    if o.what == "costs":
        (o.out / "table.json").write_text(json.dumps(found.pop("table"), indent=1) + "\n")
    (o.out / f"{o.what}.json").write_text(json.dumps(found, indent=1) + "\n")


if __name__ == "__main__":
    main()
