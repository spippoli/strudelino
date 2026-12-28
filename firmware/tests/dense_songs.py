# SPDX-License-Identifier: GPL-3.0-or-later
"""Five dense songs, four bars each: drums and four Parts, with everything the Device has. The four of the prototype in
https://github.com/spippoli/strudelino/issues/30 play the same patterns, with the sounds as the Reference page has them
(whole.json); the last one puts every control on every Part. For the budget's tests, and for bench/load.py on the FM-1.

A song is a list of (seconds, part, sound, pitch, duration, controls), and of (seconds, "duck", orbit, attack, depth)."""
import json
from pathlib import Path

WHOLE = json.loads((Path(__file__).parent / "whole.json").read_text())
TEMPO = {"techno": 134, "trance": 138, "garage": 132, "punk": 176}
WRITTEN = {"techno_line": 134, "techno_stab": 134, "trance_chords": 138, "garage_bass": 132, "organ_stab": 132, "punk_bass": 176, "punk_lead": 176}
KICKS = {"techno": "techno_line", "trance": "trance_chords", "garage": "garage_bass", "punk": "punk_bass"}   # whose drums
BARS = 4
FM = {"attack": 0.001, "decay": 0.45, "sustain": 0, "release": 0.25, "fmattack": 0.001, "fmdecay": 0.2, "fmsustain": 0.3}
BELL = [(16 * bar + 2 * k, 1.5, p) for bar, four in enumerate(((69, 76, 72, 81), (69, 77, 72, 81), (67, 76, 72, 79), (67, 74, 71, 79)))
        for k, p in enumerate(four + four)]
METAL = [(32 * twice + at, 1.1, p + (3 if at > 20 else 0)) for twice in (0, 1) for at in (0, 3, 6, 10, 16, 19, 22, 27) for p in (45, 52, 57, 60)]

LEAD = [(2 * k, 1.9, p) for k, p in enumerate((52, 0, 52, 55, 0, 52, 50, 0, 52, 0, 52, 58, 0, 57, 55, 0,
                                               52, 0, 52, 55, 0, 52, 50, 0, 47, 0, 50, 52, 0, 64, 62, 59)) if p]


def pattern(song, name, part, up=0, **controls):
    """The synth notes of a whole sound at the song's tempo. A control that is None is taken away."""
    ratio = WRITTEN[name] / TEMPO[song]
    for at, own, sound, pitch, duration, c in WHOLE[name]["notes"]:
        if own:
            merged = {k: v for k, v in {**c, **controls}.items() if v is not None}
            yield at * ratio, part, sound, pitch + up, duration * ratio, merged


def played(song, notes, part, up=0, **controls):
    step = 15 / TEMPO[song]
    for at, length, pitch in notes:
        yield at * step, part, "fm", pitch + up, length * step, {**FM, **controls}


def drums(song, **controls):
    """The drums, and a duck of orbit 2 at each kick."""
    for at, part, sound, _, duration, c in WHOLE[KICKS[song]]["notes"]:
        if not part:
            yield at, 0, sound, 0, duration, {**c, **controls, **({"hpf": 700} if sound in ("hh", "oh", "cr") else {})}
            if sound == "bd":
                yield at, "duck", 2, 0.2, 0.8


def echo(delay, room, **more):
    return {"delay": delay, "room": room, "delaytime": 0.336, "delayfeedback": 0.4, **more}


EVERYTHING = {"hpf": 200, "bpf": 1500, "bpq": 0.5, "distort": 0.8, "vib": 5, "vibmod": 0.1, "penv": 3, "pdecay": 0.05, "ftype": 1,
              **echo(0.4, 0.5)}

SONGS = {name: sorted(lines, key=lambda n: n[0]) for name, lines in {
    "techno": [
        *drums("techno", room=0.08),
        *pattern("techno", "techno_line", 1),
        *pattern("techno", "techno_stab", 2, hpf=250, pan=0.4, orbit=2, **echo(0.35, 0.4)),
        *pattern("techno", "techno_line", 3, 12, fuzz=None, distort=1.5, pan=0.66, gain=0.35, **echo(0.3, 0)),
        *played("techno", METAL, 4, fm=3, fmh=1.41, lpf=1800, lpenv=1.5, bpf=1200, gain=0.3, orbit=2, room=0.47)],
    "trance": [
        *drums("trance", room=0.08),
        *pattern("trance", "trance_chords", 1, hpf=180, orbit=2, **echo(0.28, 0.47)),
        *played("trance", BELL, 2, fm=1.2, fmh=3.5, gain=0.35, pan=0.31, **echo(0.55, 0.55)),
        *pattern("trance", "techno_line", 3, 12, fuzz=None, distort=1, hpf=300, pan=0.7, gain=0.3, **echo(0.35, 0)),
        *pattern("trance", "garage_bass", 4, fuzz=None, orbit=2)],
    "garage": [
        *drums("garage", room=0.08),
        *pattern("garage", "garage_bass", 1),
        *pattern("garage", "organ_stab", 2, orbit=2, **echo(0.4, 0.4)),
        *played("garage", BELL, 3, fm=1.2, fmh=3.5, gain=0.25, pan=0.8, **echo(0.55, 0.63)),
        *pattern("garage", "trance_chords", 4, 12, bpf=900, gain=0.2, orbit=2, room=0.55)],
    "punk": [
        *drums("punk", room=0.08, distort=0.4),
        *pattern("punk", "punk_bass", 1),
        *pattern("punk", "punk_lead", 2, **echo(0.2, 0.16)),
        *played("punk", LEAD, 3, 12, fm=4, fmh=0.5, lpf=2600, lpenv=1, distort=2, decay=0.5, sustain=0.8, release=0.05, pan=0.7, gain=0.3),
        *pattern("punk", "techno_stab", 4, -12, fuzz=0.85, pan=0.24, gain=0.2)],
    "everything": [
        *drums("trance", distort=0.5, delay=0.08, room=0.2),
        *pattern("trance", "trance_chords", 1, orbit=2, **EVERYTHING),
        *pattern("trance", "techno_stab", 2, fuzz=0.85, orbit=2, **EVERYTHING),
        *pattern("trance", "organ_stab", 3, vib=5, penv=3, bpf=1500, **echo(0.47, 0.47)),
        *pattern("trance", "punk_lead", 4, **{**EVERYTHING, "fuzz": 1})],
}.items()}


def seconds(name):
    return 60 / TEMPO.get(name, TEMPO["trance"]) * 4 * BARS
