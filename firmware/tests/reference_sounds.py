# SPDX-License-Identifier: GPL-3.0-or-later
"""The reference sounds: what test_sound.py measures and compares with the approved renders in approved/.

A new sound of the Synth is one more entry in REFERENCES. Run as a program, by `make approve-sounds`, it renders them and
puts those that changed in approved/: only once the maintainer has heard and approved them.
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import NamedTuple

import limits
import protocol
import sound

HERE = Path(__file__).resolve().parent
APPROVED = HERE / "approved"
SIMULATOR = HERE.parent / "build" / "host" / "strudelino_host"
OUT = HERE.parent / "build" / "sim"
SESSION = 4660
FIRST = 0.25                                       # s: when the first note starts, after the hello


class Reference(NamedTuple):
    name: str                                      # of its files too
    aliasing: str | None                           # its kind in limits.ALIASING. None: a noise, in limits.SLOPES, or drums
    lowest: int                                    # the MIDI notes it is used for, up to the limit's highest
    phrase: tuple                                  # the approved render: (start in s, MIDI note, duration, gain), and
                                                   # the controls of that note alone, if it has any
    controls: dict                                 # what protocol.note() needs to play it
    before: tuple = ()                             # script lines at the start
    # The semitones of each oscillator from the note, when there are several. They beat, so the level of a short stretch
    # says little, and their aliases do not fall on each other's harmonics: noise and level are measured with detune 0.
    detuned: tuple = ()
    held: dict = {}                                # the controls that differ in the notes measured: a filter held open
    highest: int = 127                             # the last MIDI note it is used for, if before the limit's
    # Every note is as loud. Not after a high-pass or a band-pass, which take a part away from each one that depends on its
    # pitch: how much is measured in test_highband.py.
    even: bool = True
    seconds: float = 0                             # a drum loop's length
    root: float = 0                                # semitones from the note to the pitch whose harmonics its partials are


LOW_TO_HIGH = ((0, 33, 0.2, 0.8), (0.25, 45, 0.2, 0.8), (0.5, 57, 0.2, 0.8), (0.75, 69, 0.2, 0.8), (1, 88, 0.2, 0.8))
STILL = {"drift": 0}                               # what is off the harmonics is then aliasing, not drift

SUPERSAW = tuple(0.18 * (k / 4 - 0.5) for k in range(5))   # Strudel's 5 sawtooths over 0.18 semitones


# ------------------------------------------------------------------ through the low-pass ---
# The patterns of https://github.com/spippoli/strudelino/issues/7 that need the filter, as far as today's controls play
# them, with the numbers of their prototypes in Strudel's units. Sawtooths stand in for the supersaws, and what no
# control plays yet is left out: the stab's delay and reverb, and the garage bass's heavier drive. Measured on held
# notes with the filter as open as the pattern opens it, where it aliases most.
def steps(bpm, notes):
    """A phrase from (step, MIDI note, length in steps, gain, the note's own controls): 16 steps a bar."""
    step = 60 / bpm / 4
    return tuple((round(at * step, 6), pitch, round(length * step, 6), gain, own) for at, pitch, length, gain, own in notes)


def acidenv(x):
    """What acidenv(x), of https://github.com/switchangel/strudel-scripts, asks for: only its values, as it has no licence."""
    return {"lpf": 100, "lpenv": 9 * x, "lpsustain": 0.2, "lpdecay": 0.12, "lpq": 2, "lpattack": 0.001, "lprelease": 0.01}


LINE = (33, 33, 45, 33, 36, 33, 33, 48, 33, 45, 33, 31, 33, 36, 43, 45)
SCREAM = (57, 57, 69, 57, 60, 57, 57, 67, 57, 69, 57, 55, 57, 60, 67, 69)
SCREAM_ACCENTS = (0, 3, 8, 11, 14, 19, 24, 27)
ACCENTS = (0, 2, 6, 9, 12, 15)
STILL_FILTER = {**STILL, "lpenv": 0, "attack": 0.001, "decay": 0.001, "sustain": 1, "release": 0.01}


def filtered(name, bpm, notes, controls, opened, highest=127, **held):
    return Reference(name, "without fuzz", 33, steps(bpm, notes), {"sound": "sawtooth", **controls},
                     held={**STILL_FILTER, "lpf": opened, **held}, highest=highest)


LOW_PASS = [
    filtered("lowpass", 120, [(2 * k, 33, 2, 0.8, {}) for k in range(8)],     # note("a1*8").lpf(800).lpq(8).lpenv(3)
             {"lpf": 800, "lpq": 8, "lpenv": 3, "lpattack": 0.005, "lpdecay": 0.14, "lpsustain": 0, "lprelease": 0.1, **STILL},
             6400),
    filtered("acid", 130, [(k, p, 1, 0.8, acidenv((k + 1) / 16)) for k, p in enumerate(LINE)], STILL, 20000),
    filtered("techno_line", 134, [(k, p, 0.6, 0.8 if k in ACCENTS else 0.5, {"lpf": 190 * 2 ** (3 * k / 15)})
                                  for k, p in enumerate(LINE)],
             {"lpq": 14, "lpenv": 2.6, "lpattack": 0.001, "lpdecay": 0.2, "lpsustain": 0, "lprelease": 0.05,
              "attack": 0.002, "decay": 0.3, "sustain": 0.25, "release": 0.03}, 9216),
    filtered("techno_stab", 134, [(at, p, 1.1, 0.3, {}) for at in (0, 3, 6, 10) for p in (45, 57, 60, 64, 69)],
             {"lpf": 2600, "lpq": 0, "lpenv": 1.5, "lpattack": 0.001, "lpdecay": 0.22, "lpsustain": 0, "lprelease": 0.05,
              "attack": 0.001, "decay": 0.5, "sustain": 0.5, "release": 0.05}, 7354),
    filtered("trance_chords", 138, [(k, p, 0.75, 0.25, {"lpf": 700 * 2 ** (3.6 * k / 15)})
                                    for k in (0, 2, 3, 5, 6, 8, 10, 11, 13, 14, 15) for p in (57, 60, 64, 69)],
             {"lpq": 0, "lpenv": 0.8, "lpattack": 0.003, "lpdecay": 0.26, "lpsustain": 0, "lprelease": 0.1,
              "attack": 0.003, "decay": 0.5, "sustain": 0.6, "release": 0.1}, 14776),
    # two sawtooths 22 cents apart, and a second line with the sine an octave below
    filtered("garage_bass", 132, [(at + (0.3 if at % 2 else 0), p + shift, length, gain, own)
                                  for at, length, p in ((0, 2, 41), (3, 1, 41), (6, 3, 44), (11, 1.5, 39), (14, 1.5, 41))
                                  for shift, gain, own in ((-0.11, 0.35, {}), (0.11, 0.35, {}), (-12, 0.4, {"sound": "sine"}))],
             {"lpf": 260, "lpq": 1, "lpenv": 2, "lpattack": 0.003, "lpdecay": 0.26, "lpsustain": 0, "lprelease": 0.05,
              "attack": 0.003, "decay": 0.6, "sustain": 0.75, "release": 0.05}, 1040, 57),
    # the lead of https://github.com/spippoli/strudelino/issues/31, without its delay and reverb. An accent also
    # opens the filter more
    filtered("screaming_ladder", 134, [(k, p, 0.8 if k % 3 else 1.7,
                                        *((0.8, {}) if k in SCREAM_ACCENTS else (0.624, {"lpenv": 1.56})))
                                       for k, p in enumerate(SCREAM * 2)],
             {"ftype": 1, "drive": 0.7, "lpf": 900, "lpq": 28, "lpenv": 2.6, "lpattack": 0.001, "lpdecay": 0.286, "lpsustain": 0,
              "lprelease": 0.05, "attack": 0.001, "decay": 0.5, "sustain": 0.7, "release": 0.05, "distort": 1.6}, 5457),
    # the Hoover of the same issue, without its distort, delay and reverb. Its prototype falls towards the note as an
    # exponential, of 45 ms: this line, 2.2 times as long, stays closest to it, as those of the filters do. Measured with
    # detune 0, after the slide: the clip of the filter mixes detuned sawtooths into tones between their harmonics, which
    # belong to the sound but would count as aliasing
    filtered("hoover", 134, [(at, p - (2 if at >= 22 else 0), 2.6, 0.35 if k % 2 == 0 else 0.2625, {})
                             for k, at in enumerate((0, 6, 10, 16, 22, 27)) for p in (45, 57, 64)],
             {"sound": "supersaw", "lpf": 2200, "lpq": 1, "lpenv": 1, "lpattack": 0.001, "lpdecay": 0.66, "lpsustain": 0,
              "lprelease": 0.05, "attack": 0.002, "decay": 0.6, "sustain": 0.8, "release": 0.12,
              "penv": -7, "pattack": 0.001, "pdecay": 0.099}, 4400, detune=0)._replace(before=("stereo 1",)),
]

# ------------------------------------------------- through the high-pass and the band-pass ---
# The rave stab and the trance lead of https://github.com/spippoli/strudelino/issues/31, in stereo and without their delay
# and reverb, and a line through the band-pass. The sawtooths of a supersaw mix inside the low-pass's clip, which makes
# sounds that are not on a harmonic of any of them: they are measured with detune 0.
STAB_TIMES = (0, 3, 6, 10, 16, 19, 22, 27)
LEAD = (69, 72, 76, 81, 76, 72, 69, 76, 69, 72, 77, 81, 77, 72, 69, 77)


def high_band(name, bpm, notes, controls, lowest, before=(), **opened):
    return Reference(name, "without fuzz", lowest, steps(bpm, notes), controls, before,
                     held={**STILL_FILTER, **opened}, even=False)


HIGH_BAND = [
    high_band("rave_stab", 134, [(at, p + (3 if at >= 22 else 0), 1.1, 0.225 if k % 2 else 0.3, {})
                                 for k, at in enumerate(STAB_TIMES) for p in (45, 57, 60, 64, 69)],
              {"sound": "supersaw", "lpf": 2600, "lpq": 0, "lpenv": 1.5, "lpattack": 0.001, "lpdecay": 0.22, "lpsustain": 0,
               "lprelease": 0.05, "hpf": 160, "attack": 0.001, "decay": 0.5, "sustain": 0.5, "release": 0.05}, 45,
              ("stereo 1",), lpf=7354, detune=0),
    high_band("trance_lead", 138, [(2 * k, p, 1.7, 0.68 if k % 4 else 0.8, {}) for k, p in enumerate(LEAD)],
              {"sound": "supersaw", "lpf": 4200, "lpq": 0, "lpenv": 0.8, "lpattack": 0.001, "lpdecay": 0.44, "lpsustain": 0,
               "lprelease": 0.1, "hpf": 250, "attack": 0.001, "decay": 0.5, "sustain": 0.6, "release": 0.1}, 57,
              ("stereo 1",), lpf=7313, detune=0),
    high_band("band_pass_line", 130, [(k, p, 0.8, 0.8, {"bpf": 300 * 2 ** (3.5 * k / 15)}) for k, p in enumerate(LINE)],
              {"sound": "sawtooth", "bpq": 5, "attack": 0.001, "decay": 0.3, "sustain": 0.5, "release": 0.05}, 33, bpf=3394),
]

# ------------------------------------------------------------------ distorted ---
# Measured without a filter and at distort 2, or a shape of nearly the same drive: where they alias most, from 0 to 3. The
# limits are those without fuzz, which is a sound of its own.
DISTORTED = [
    # note("a1 a1 a2 a1 c2 a1 a1 g2").fast(2).distort("<0 1 2 3>") on a sawtooth
    Reference("distort", "without fuzz", 33,
              steps(134, [(k, p, 0.8, 0.8, {"distort": k // 8}) for k, p in enumerate((33, 33, 45, 33, 36, 33, 33, 43) * 4)]),
              {"sound": "sawtooth", **STILL}, held={"distort": 2}),
    # chords, which stay clear: each of their notes is distorted by itself
    Reference("shape", "without fuzz", 33,
              steps(134, [(8 * k + at, p, 1.5, 0.3, {"shape": s}) for k, s in enumerate((0.3, 0.6, 0.9)) for at in (0, 3, 6)
                          for p in (45, 52, 57, 60)]), {"sound": "square", **STILL}, held={"shape": 0.75}),
]

# ------------------------------------------------------------------ through a fuzz ---
# The punk bass and lead of https://github.com/spippoli/strudelino/issues/7, and the two stabs and the two leads with fuzz of
# https://github.com/spippoli/strudelino/issues/31, without their delay and reverb. Their prototypes' accents make a note
# louder and open its filter more. The prototype's pulse is a pulse with a sawtooth 7 cents above: two notes here. Measured
# on one note, with the filter as open as the loudest note opens it.
RIFF = (52, 0, 52, 55, 0, 52, 50, 0, 47, 0, 50, 52, 0, 64, 62, 59)
RIFF_STEPS = tuple((2 * k, 3.8 if k % 8 == 6 else 1.9, p, 0.85 if k % 4 else 1) for k, p in enumerate(RIFF) if p)
PUNK_BASS = tuple((16 * bar + 2 * k, 1.5, root + (12 if k == 7 else 0), 0.6 if k % 2 else 1)
                  for bar, root in enumerate((28, 31, 33)) for k in range(8))


def accents(notes, lpenv, level=0.8, voices=((0, 1, {}),)):
    """steps() from (step, length, MIDI note, accent). voices: what plays each note, (semitones above it, level, controls)."""
    return [(at, p + above, length, level * each * (0.45 + 0.55 * accent), {"lpenv": lpenv * accent, **own})
            for at, length, p, accent in notes for above, each, own in voices]


PULSE_AND_SAW = ((0, 1.2, {}), (0.07, 0.5, {"sound": "sawtooth"}))


def fuzzed(name, bpm, notes, lowest, controls):
    opened = controls["lpf"] * 2 ** max(own["lpenv"] for *_, own in notes)
    return Reference(name, "with fuzz", lowest, steps(bpm, notes), {"lpattack": 0.001, "lpsustain": 0, "attack": 0.001, **controls},
                     held={**STILL_FILTER, "lpf": opened, "detune": 0}, even=False)


FUZZED = [
    fuzzed("punk_bass", 176, accents(PUNK_BASS, 1.6, voices=PULSE_AND_SAW), 28,
           {"sound": "pulse", "pw": 0.24, "lpf": 650, "lpq": 1.76, "lpdecay": 0.154, "lprelease": 0.02,
            "decay": 0.25, "sustain": 0.7, "release": 0.02, "fuzz": 1}),
    fuzzed("punk_lead", 176, accents(RIFF_STEPS, 1, 0.6, PULSE_AND_SAW), 45,
           {"sound": "pulse", "pw": 0.24, "lpf": 3200, "lpq": 0, "lpdecay": 0.44, "lprelease": 0.05,
            "decay": 0.6, "sustain": 0.85, "release": 0.05, "fuzz": 1}),
    fuzzed("grinding_stab", 134, accents([(at, 1.1, p - (2 if at >= 24 else 0), 0.75 if k % 2 else 1)
                                          for k, at in enumerate((2, 5, 8, 11, 14, 18, 21, 24, 27, 30)) for p in (45, 57, 64, 67)], 1.8), 43,
           {"sound": "supersaw", "unison": 3, "lpf": 1700, "lpq": 0, "lpdecay": 0.198, "lprelease": 0.06,
            "decay": 0.4, "sustain": 0.2, "release": 0.06, "fuzz": 0.35}),
    fuzzed("wrecked_stab", 176, accents([(at, 1.8, p + up, 0.75 if k % 2 else 1) for k, (at, up) in enumerate(
        ((0, 0), (3, 0), (6, 0), (8, 0), (12, 0), (16, 3), (19, 3), (22, 3), (26, 5), (28, -2))) for p in (40, 47, 52)], 1.2), 38,
           {"sound": "supersaw", "unison": 3, "lpf": 2400, "lpq": 0.68, "lpdecay": 0.264, "lprelease": 0.05,
            "decay": 0.5, "sustain": 0.6, "release": 0.05, "fuzz": 0.85}),
    fuzzed("fuzz_saw_lead", 176, accents(RIFF_STEPS, 1), 45,
           {"sound": "sawtooth", "lpf": 3200, "lpq": 0, "lpdecay": 0.44, "lprelease": 0.05,
            "decay": 0.6, "sustain": 0.85, "release": 0.05, "fuzz": 0.8}),
    fuzzed("fuzz_pulse_lead", 176, accents(RIFF_STEPS, 1.4, voices=PULSE_AND_SAW), 45,
           {"sound": "pulse", "pw": 0.24, "lpf": 2600, "lpq": 2.97, "lpdecay": 0.352, "lprelease": 0.05,
            "decay": 0.6, "sustain": 0.8, "release": 0.05, "fuzz": 0.45}),
]

# ------------------------------------------------------------------------ FM ---
# The Organ stab and the FM lead of https://github.com/spippoli/strudelino/issues/31, without their delay and reverb. In the
# prototype the fm falls towards its own value with an exponential of 80 ms, from 1 + fmenv times as much: Strudel's envelope, which falls
# by the same ratio in the same time, stays closest to it when it is about twice as long. Measured where it starts, the strongest.
ORGAN = ((2, (53, 56, 60, 63)), (5, (53, 56, 60, 63)), (10, (53, 56, 60, 63)), (13, (51, 55, 58, 62)),
         (18, (49, 53, 56, 60)), (21, (49, 53, 56, 60)), (26, (51, 55, 58, 62)), (29, (51, 55, 58, 62)))
STRONGEST = {**STILL_FILTER, "fmattack": 0.001, "fmdecay": 0.001, "fmsustain": 1}

FM = [
    # note(...).fm(2.88).fmh(2).fmdecay(.17).fmsustain(.31).lpf(2600).lpenv(1.4).lpd(.154).hpf(150).decay(.35).sustain(.12).release(.08).distort(.6)
    Reference("organ_stab", "FM", 45, steps(132, [(at, p, 1.2, 0.24 if k % 2 else 0.3, {}) for k, (at, chord) in enumerate(ORGAN) for p in chord]),
              {"sound": "fm", "fm": 2.88, "fmh": 2, "fmenv": 0, "fmattack": 0.001, "fmdecay": 0.17, "fmsustain": 0.31,
               "lpf": 2600, "lpq": 0, "lpenv": 1.4, "lpattack": 0.001, "lpdecay": 0.154, "lpsustain": 0, "lprelease": 0.08, "hpf": 150,
               "attack": 0.001, "decay": 0.35, "sustain": 0.12, "release": 0.08, "distort": 0.6, **STILL},
              held={**STRONGEST, "lpf": 6861}, even=False),
    # note(...).fm(4.84).fmh(.5).fmdecay(.15).fmsustain(.45).lpf(3800).lpenv(.8).lpd(.44).decay(.5).sustain(.8).release(.05).distort(1)
    Reference("fm_lead", "FM", 45, steps(134, [(at, p + 5, length, 0.8 * (0.45 + 0.55 * accent), {}) for at, length, p, accent in RIFF_STEPS]),
              {"sound": "fm", "fm": 4.84, "fmh": 0.5, "fmenv": 0, "fmattack": 0.001, "fmdecay": 0.15, "fmsustain": 0.45,
               "lpf": 3800, "lpq": 1, "lpenv": 0.8, "lpattack": 0.001, "lpdecay": 0.44, "lpsustain": 0, "lprelease": 0.05,
               "attack": 0.001, "decay": 0.5, "sustain": 0.8, "release": 0.05, "distort": 1, **STILL},
              held={**STRONGEST, "lpf": 6616}, even=False, root=-12),
]

# --------------------------------------------------------------------- drums ---
# The loops of the prototype in https://github.com/spippoli/strudelino/issues/9. One character a step: X loud, x medium, o soft; bars
# are separated by spaces, and repeat. The hats alias on purpose, and no hit has a pitch to measure it on: what is checked of them, in
# test_drums.py, is their level, that nothing clips, that they end in silence, and that nothing is left at 0 Hz.
HITS = {"X": 1, "x": 92 / 127, "o": 52 / 127}


def drum_loop(name, bpm, bars, swing, lines, **controls):
    step = 60 / bpm / 4
    hits = [((16 * bar + k + (swing if k % 2 else 0)) * step, 0, 0, HITS[c], {"sound": sound})
            for sound, line in lines.items() for bar in range(bars) for k, c in enumerate(line.split()[bar % len(line.split())]) if c != "."]
    return Reference(f"drums_{name}", None, 0, tuple(sorted(hits, key=lambda h: h[0])), {"part": 0, **controls}, seconds=16 * bars * step)


DRUM_LOOPS = [
    drum_loop("techno", 134, 4, 0, {
              "bd": "X...X...X...X...",
              "oh": "..x...x...x...x.",
              "hh": "o.ooo.ooo.ooo.oo",
              "cp": "....x.......x...",
              "rim": "...o..o....o..o. ...o..o....o.oo."}),
    drum_loop("trance", 138, 4, 0, {
              "bd": "X...X...X...X...",
              "oh": "..X...X...X...X.",
              "hh": "ooxoooxoooxoooxo",
              "sd": "....x.......x... ....x.......x... ....x.......x... ....x.......x.xx",
              "cp": "....o.......o...",
              "cr": "x............... ................ ................ ................"}, kit=1),
    drum_loop("garage", 132, 2, 0.3, {
              "bd": "X.........X..... X......o..X.....",
              "sd": "....X.......X... ....X.......X..o",
              "hh": "o.x.o.xoo.x.oox.",
              "oh": "..............o. ......o.........",
              "rim": ".......o.o...... ...o.....o.....o"}, kit=2),
    drum_loop("punk", 176, 4, 0, {
              "bd": "X.....X.X....... X.....X.X.X..... X.....X.X....... X...X...........",
              "sd": "....X.......X... ....X.......X... ....X.......X... ....X...........",
              "hh": "x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x. x.x.x.x.........",
              "ht": "................ ................ ................ ........XX......",
              "mt": "................ ................ ................ ..........XX....",
              "lt": "................ ................ ................ ............X.X.",
              "cr": "x............... ................ ................ ................"}, kit=3),
]

# --------------------------------------------------------------------- whole ---
# The six patterns, the six stabs and the five leads that were chosen in the two issues above, with their drums, delay and
# reverb, as section 17 of docs/usage.md writes them: whole.json is what strudel.cc and the Library make of those lines. What
# is approved is their first half: two bars.
WHOLE = json.loads((HERE / "whole.json").read_text())
WHOLE_KINDS = {"fuzz": "with fuzz", "fm": "FM"}
NOT_MEASURED = {"gain", "postgain", "pan", "lpf", "lpenv", "penv", "pattack", "pdecay", "delay", "delaytime", "delayfeedback",
                "room", "roomsize"}


def whole_phrase(notes, seconds):
    return tuple((at, pitch, duration, c["gain"], {"part": part, "sound": name, **{k: x for k, x in c.items() if k != "gain"}})
                 for at, part, name, pitch, duration, c in notes if at < seconds)


def whole_voices(name, notes):
    """Each synth sound of a whole one, to be measured on the notes it plays there, with its filter as open as it gets."""
    found = {}
    for _, part, wave, pitch, _, c in notes:
        if not part:
            continue
        held = {k: x for k, x in c.items() if k not in NOT_MEASURED}
        pitches, opened, _ = found.setdefault((wave, *sorted(held.items())), ([], [], held))
        pitches.append(pitch)
        opened.append(c["lpf"] * 2 ** max(c.get("lpenv", 0), 0) if "lpf" in c else None)
    for (wave, *_), (pitches, opened, held) in found.items():
        kind = next((WHOLE_KINDS[k] for k in WHOLE_KINDS if held.get(k)), "without fuzz")
        still = {**STILL_FILTER, "detune": 0, **({"lpf": min(20000, max(opened))} if opened[0] else {})}
        if kind == "FM":
            still.update(STRONGEST, lpf=still["lpf"])
        yield Reference(f"whole_{name}, {wave}" + (", mono" if held.get("spread") == 0 else ""), kind, round(min(pitches)), (),
                        {"sound": wave, **held}, ("stereo 1",), held=still, highest=round(max(pitches)), even=False,
                        root=-12 if held.get("fmh") == 0.5 else 0)


WHOLE_SOUNDS = [Reference(f"whole_{name}", None, 0, whole_phrase(whole["notes"], whole["seconds"] / 2), {}, ("stereo 1",),
                          seconds=whole["seconds"] / 2) for name, whole in WHOLE.items()]
WHOLE_VOICES = [voice for name, whole in WHOLE.items() for voice in whole_voices(name, whole["notes"])]

REFERENCES = [
    *(Reference(name, "without fuzz", 33, LOW_TO_HIGH, {"sound": name, **STILL})
      for name in ("sawtooth", "triangle", "square", "pulse", "sine")),
    *(Reference(name, "without fuzz", 33, LOW_TO_HIGH, {"sound": "supersaw", **STILL}, before, SUPERSAW)
      for name, before in (("supersaw", ()), ("supersaw_stereo", ("stereo 1",)))),
    *(Reference(name, None, 60, ((0, 60, 0.5, 0.8),), {"sound": name}) for name in limits.SLOPES),
    *LOW_PASS,
    *HIGH_BAND,
    *DISTORTED,
    *FUZZED,
    *FM,
    *DRUM_LOOPS,
    *WHOLE_SOUNDS,
]


# (what a sound is judged on is not who gives way to it: the budget has tests of its own, in test_budget.py)
FREE = ("cores 1", "ceiling 100000", "guard 0")


def render(path, notes, controls, seconds, bits=24, before=(), budget=FREE, end=()):
    """Records `seconds` of the Device playing notes, as in a Reference's phrase, into a WAV. before: script lines at the
    start. end: at the end, and what the simulator answers is left beside the WAV, in a .log."""
    path.parent.mkdir(parents=True, exist_ok=True)
    now, events = 0, [(100, protocol.hello(0, 1, SESSION))]
    events += [(t, protocol.answer(SESSION, 99, 0)) for t in range(2000, int(1000 * seconds), 2000)]
    # (a negative wait would never end)
    assert all(FIRST + start <= seconds for start, *_ in notes), "a note after the end of the recording"
    # The notes go together, every fifth of a second, as each wait of a script takes a little more than it says: hundreds of them
    # would bring the last notes too late
    together = {}
    for start, pitch, duration, gain, *own in notes:
        at = round(1000 * (FIRST + start))
        record = protocol.note(4 * at, pitch, duration, gain, **{**controls, **(own[0] if own else {})})
        together.setdefault(max(150, at // 200 * 200 - 200), []).append(record)
    bundles = []
    for at, records in together.items():
        for record in records:                     # a frame has 240 bytes at most, and the Device keeps few that it has not read
            if not bundles or bundles[-1][0] < at or sum(map(len, bundles[-1][1])) + len(record) > 230:
                bundles.append((max(at, bundles[-1][0] + 1 if bundles else 0), []))
            bundles[-1][1].append(record)
    events += [(at, protocol.bundle(SESSION, seq, *records)) for seq, (at, records) in enumerate(bundles)]
    lines = [*budget, *before, "master 4096", f"{'record24' if bits == 24 else 'record'} {path.name}"]
    for at, frame in sorted(events, key=lambda e: e[0]):
        if at > now:
            lines.append(f"wait {at - now}")
            now = at
        lines.append("sysex " + " ".join(f"{b:02X}" for b in frame))
    lines += [f"wait {round(1000 * seconds) - now}", *end, "record stop"]
    script = path.with_suffix(".txt")
    script.write_text("\n".join(lines) + "\n")
    r = subprocess.run([SIMULATOR, script.name, "."], cwd=path.parent, capture_output=True, text=True, timeout=120)
    if r.returncode or not path.exists():
        raise AssertionError(f"{script} failed:\n{r.stdout}{r.stderr}")
    path.with_suffix(".log").write_text(r.stdout)
    return path


def held(reference, pitch):
    """A steady stretch of one long note at full gain, (left, right, rate): sound.WINDOW samples, after its decay."""
    path = OUT / "measured" / reference.name / f"{pitch:.3f}.wav"
    left, right, rate = sound.read_stereo(render(path, [(0, pitch, 0.9, 1)], {**reference.controls, **reference.held},
                                                 FIRST + 1, before=reference.before))
    first = round((FIRST + 0.12) * rate)
    left, right = left[first:first + sound.WINDOW], right[first:first + sound.WINDOW]
    assert len(left) == sound.WINDOW
    return left, right, rate


def measure(left, right, rate, pitch, detuned=(0,)):
    """What a held note is judged on. Energy off the harmonics is aliasing on any note, and noise on a noise_pitch()."""
    return {"off": sound.off_harmonics(left, right, rate, *(sound.frequency(pitch + d) for d in detuned)),
            "level": sound.level(left, right), "clipped": sound.clipped(left, right)}


def measure_held(reference, pitch, noise=False):
    """measure() of a held note, for a pool of processes. noise: at a noise_pitch(), so with every oscillator on it."""
    if reference.detuned and noise:
        reference = reference._replace(controls={**reference.controls, "detune": 0}, detuned=())
    return measure(*held(reference, pitch), pitch + reference.root, reference.detuned or (0,))


def measure_noise(reference):
    """What a noise sound is judged on: the slope of its spectrum, and the worst octave's distance from it."""
    path = OUT / "measured" / reference.name / "held.wav"
    left, right, rate = sound.read_stereo(render(path, [(0, reference.lowest, 4.7, 1)], reference.controls, FIRST + 5))
    first = round((FIRST + 0.12) * rate)
    left, right = left[first:first + 6 * sound.WINDOW], right[first:first + 6 * sound.WINDOW]
    fall, off = sound.slope(sound.octaves(left, rate))
    return {"slope": fall, "off": off, "level": sound.level(left, right), "clipped": sound.clipped(left, right)}


def noise_misses(name, m):
    """The limits that a noise sound misses, in words. m is its measure_noise()."""
    found, wanted = [], limits.SLOPES[name]
    if abs(m["slope"] - wanted) > limits.SLOPE_OFF:
        found.append(f"{m['slope']:.2f} dB an octave, not {wanted}")
    if m["off"] > limits.BAND_OFF:
        found.append(f"an octave {m['off']:.1f} dB from the line, limit {limits.BAND_OFF}")
    if m["clipped"]:
        found.append(f"{m['clipped']} samples at full scale")
    return found


def misses(kind, aliasing, noise, detuned=(), even=True):
    """The limits that a sound misses, in words. aliasing and noise are {MIDI note: measure()}, detuned and even the
    reference's."""
    limit, highest = limits.ALIASING[kind]
    both = [*aliasing.items(), *noise.items()]
    found = [f"aliasing {m['off']:.1f} dB on note {pitch}, limit {limit}" for pitch, m in aliasing.items()
             if pitch <= highest and m["off"] > limit]
    found += [f"noise {m['off']:.1f} dB on note {pitch:.2f}, limit {limits.NOISE}" for pitch, m in noise.items()
              if m["off"] > limits.NOISE]
    found += [f"{m['clipped']} samples at full scale on note {pitch:.2f}" for pitch, m in both if m["clipped"]]
    levels = [m["level"] for _, m in (noise.items() if detuned else both)]
    if even and levels and max(levels) - min(levels) > limits.LEVEL_SPREAD:
        found.append(f"levels from {min(levels):.1f} to {max(levels):.1f} dB, limit {limits.LEVEL_SPREAD} dB apart")
    return found


def play_phrase(reference):
    """The render to compare with the approved one."""
    end = reference.seconds or max(start + duration for start, _, duration, *_ in reference.phrase)
    return render(OUT / "sounds" / f"{reference.name}.wav", reference.phrase, reference.controls, FIRST + end + 0.1, 16,
                  reference.before)


def change(reference):
    """How far the render is from the approved one, in dB; None if no render was approved yet."""
    new, old = play_phrase(reference), APPROVED / f"{reference.name}.wav"
    if not old.exists():
        return None
    a, b = sound.read_stereo(new), sound.read_stereo(old)
    assert a[2] == b[2], "another sample rate"
    return sound.difference(a[:2], b[:2], a[2])


def approve():
    for reference in REFERENCES:
        apart = change(reference)
        if apart is not None and apart <= limits.SAME:
            print(f"{reference.name}: unchanged")
            continue
        shutil.copyfile(OUT / "sounds" / f"{reference.name}.wav", APPROVED / f"{reference.name}.wav")
        print(f"{reference.name}: approved. Commit {APPROVED / reference.name}.wav")


if __name__ == "__main__":
    sys.exit(approve() if sys.argv[1:] == ["approve"] else "usage: reference_sounds.py approve")
