# SPDX-License-Identifier: GPL-3.0-or-later
"""Plays the reference sounds of firmware/tests/reference_sounds.py on the FM-1, to hear them there: the same notes as the approved
renders in firmware/tests/approved/, without Strudel.

    uv run --with mido --with python-rtmidi python bench/phrases.py list
    ... phrases.py play rave_stab trance_lead [--times 4] [--gain 0.6]      in turn, each so many times
    ... phrases.py blind punk_bass old_fuzz 0 1 [--times 6] [--key FILE]    a blind comparison: a switch of bench/tell.py changes at
                                                                            each repetition, A and B in turn. Which is which goes
                                                                            only into FILE, to open after the answer
It needs the session: close Strudel's tab. play works with the released package too, blind with the one of `make package-bench`.
"""
import argparse
import json
import random
import sys
from pathlib import Path

from device import device, SWITCHES
from protocol import note
from reference_sounds import REFERENCES

PHRASES = {r.name: r for r in REFERENCES}


def play(d, r, gain):
    """Once, with a second of silence after it."""
    base, notes = d.ticks(0.4), sorted(r.phrase, key=lambda n: n[0])
    for start, pitch, duration, level, *own in notes:
        at = base + round(start * 4000)
        while d.ticks(0.3) < at:
            d.wait(0.005)
        d.play([note(at, pitch, duration, level * gain, **{**r.controls, **(own[0] if own else {})})])
    end = base + round((max(n[0] + n[2] for n in notes) + 1) * 4000)
    while d.ticks(0) < end:
        d.wait(0.02)


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["list", "play", "blind"])
    a.add_argument("names", nargs="*", help="phrases; or, for blind, a phrase, a switch and its two values")
    a.add_argument("--times", type=int)
    a.add_argument("--gain", type=float, default=0.6)
    a.add_argument("--key", type=Path, default=Path("blind-key.json"))
    a.add_argument("--sim", action="store_true", help="the simulator, to try this script")
    o = a.parse_args()
    if o.what == "list":
        for name, r in PHRASES.items():
            print(f"{name:22} {r.controls.get('sound', 'sawtooth'):9} {len(r.phrase)} notes")
        return
    phrases = o.names[:1] if o.what == "blind" else o.names
    if not phrases or any(n not in PHRASES for n in phrases):
        a.error("name one or more of the phrases that `list` gives")
    if o.what == "blind" and (len(o.names) != 4 or o.names[1] not in [s[0] for s in SWITCHES] or
                              not all(v.isdigit() and int(v) < 16384 for v in o.names[2:])):
        a.error("blind takes a phrase, a switch and its two values")
    d = device(o.sim)
    if o.what == "blind":
        switch = o.names[1]
        was = d.switch()[switch]
        values = random.sample([int(v) for v in o.names[2:]], 2)
        o.key.write_text(json.dumps({"switch": switch, "A": values[0], "B": values[1]}) + "\n")
    d.connect()
    try:
        for name in phrases:
            for k in range(o.times or (6 if o.what == "blind" else 4)):
                if o.what == "blind":
                    d.switch(switch, values[k % 2])
                print("AB"[k % 2] if o.what == "blind" else f"{name} {k + 1}", flush=True)
                play(d, PHRASES[name], o.gain)
    except KeyboardInterrupt:
        sys.exit(1)
    finally:
        if o.what == "blind":
            d.switch(switch, was)
        d.close()
    if o.what == "blind":
        print(f"done: which is which is in {o.key}")


if __name__ == "__main__":
    main()
