# SPDX-License-Identifier: GPL-3.0-or-later
"""The reference sounds: what test_sound.py measures and compares with the approved renders in approved/.

A new sound of the Synth is one more entry in REFERENCES. Run as a program, by `make approve-sounds`, it renders them and
puts those that changed in approved/: only once the maintainer has heard and approved them.
"""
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
    aliasing: str | None                           # its kind in limits.ALIASING. None: a noise, in limits.SLOPES
    lowest: int                                    # the MIDI notes it is used for, up to the limit's highest
    phrase: tuple                                  # the approved render: (start in s, MIDI note, duration, gain)
    controls: dict                                 # what protocol.note() needs to play it
    before: tuple = ()                             # script lines at the start
    # The semitones of each oscillator from the note, when there are several. They beat, so the level of a short stretch
    # says little, and their aliases do not fall on each other's harmonics: noise and level are measured with detune 0.
    detuned: tuple = ()


LOW_TO_HIGH = ((0, 33, 0.2, 0.8), (0.25, 45, 0.2, 0.8), (0.5, 57, 0.2, 0.8), (0.75, 69, 0.2, 0.8), (1, 88, 0.2, 0.8))
STILL = {"drift": 0}                               # what is off the harmonics is then aliasing, not drift

SUPERSAW = tuple(0.18 * (k / 4 - 0.5) for k in range(5))   # Strudel's 5 sawtooths over 0.18 semitones

REFERENCES = [
    *(Reference(name, "without fuzz", 33, LOW_TO_HIGH, {"sound": name, **STILL})
      for name in ("sawtooth", "triangle", "square", "pulse", "sine")),
    *(Reference(name, "without fuzz", 33, LOW_TO_HIGH, {"sound": "supersaw", **STILL}, before, SUPERSAW)
      for name, before in (("supersaw", ()), ("supersaw_stereo", ("stereo 1",)))),
    *(Reference(name, None, 60, ((0, 60, 0.5, 0.8),), {"sound": name}) for name in limits.SLOPES),
]


def render(path, notes, controls, seconds, bits=24, before=()):
    """Records `seconds` of the Device playing notes, (start, MIDI note, duration, gain), into a WAV. before: script lines
    at the start."""
    path.parent.mkdir(parents=True, exist_ok=True)
    now, events = 0, [(100, protocol.hello(0, 1, SESSION))]
    events += [(t, protocol.answer(SESSION, 99, 0)) for t in range(2000, int(1000 * seconds), 2000)]
    for seq, (start, pitch, duration, gain) in enumerate(notes):
        at = round(1000 * (FIRST + start))
        record = protocol.note(4 * at, pitch, duration, gain, **controls)
        events.append((at - 100, protocol.bundle(SESSION, seq, record)))
    lines = [*before, "master 4096", f"{'record24' if bits == 24 else 'record'} {path.name}"]
    for at, frame in sorted(events, key=lambda e: e[0]):
        if at > now:
            lines.append(f"wait {at - now}")
            now = at
        lines.append("sysex " + " ".join(f"{b:02X}" for b in frame))
    lines += [f"wait {round(1000 * seconds) - now}", "record stop"]
    script = path.with_suffix(".txt")
    script.write_text("\n".join(lines) + "\n")
    r = subprocess.run([SIMULATOR, script.name, "."], cwd=path.parent, capture_output=True, text=True, timeout=120)
    if r.returncode or not path.exists():
        raise AssertionError(f"{script} failed:\n{r.stdout}{r.stderr}")
    return path


def held(reference, pitch):
    """A steady stretch of one long note at full gain, (left, right, rate): sound.WINDOW samples, after its decay."""
    path = OUT / "measured" / reference.name / f"{pitch:.3f}.wav"
    left, right, rate = sound.read_stereo(render(path, [(0, pitch, 0.9, 1)], reference.controls, FIRST + 1,
                                                 before=reference.before))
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
    return measure(*held(reference, pitch), pitch, reference.detuned or (0,))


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


def misses(kind, aliasing, noise, detuned=()):
    """The limits that a sound misses, in words. aliasing and noise are {MIDI note: measure()}, detuned the reference's."""
    limit, highest = limits.ALIASING[kind]
    both = [*aliasing.items(), *noise.items()]
    found = [f"aliasing {m['off']:.1f} dB on note {pitch}, limit {limit}" for pitch, m in aliasing.items()
             if pitch <= highest and m["off"] > limit]
    found += [f"noise {m['off']:.1f} dB on note {pitch:.2f}, limit {limits.NOISE}" for pitch, m in noise.items()
              if m["off"] > limits.NOISE]
    found += [f"{m['clipped']} samples at full scale on note {pitch:.2f}" for pitch, m in both if m["clipped"]]
    levels = [m["level"] for _, m in (noise.items() if detuned else both)]
    if levels and max(levels) - min(levels) > limits.LEVEL_SPREAD:
        found.append(f"levels from {min(levels):.1f} to {max(levels):.1f} dB, limit {limits.LEVEL_SPREAD} dB apart")
    return found


def play_phrase(reference):
    """The render to compare with the approved one."""
    end = max(start + duration for start, _, duration, _ in reference.phrase)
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
