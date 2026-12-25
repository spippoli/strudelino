# SPDX-License-Identifier: GPL-3.0-or-later
"""Moves the switches of the package that `make package-bench` builds, while Strudel plays, and reads the load.

    uv run --with mido --with python-rtmidi python bench/tell.py show
    ... tell.py set take_oldest 1        one of the switches of firmware/bench.c. `set reset` puts them all back
    ... tell.py load [--secs 5]          the load, the worst block, late blocks and dropped voices of the next seconds
    ... tell.py blind take_oldest 0 1 [--secs 6] [--turns 6] [--key FILE]
                                         a blind comparison: the two values in turn, called A and B. Which is which goes only into
                                         FILE, to open after the answer. Afterwards the switch is as it was
It leaves the session to the page, which goes on playing.
"""
import argparse
import json
import random
from pathlib import Path

from device import device, SWITCHES


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("what", choices=["show", "set", "load", "blind"])
    a.add_argument("switch", nargs="?", choices=[name for name, *_ in SWITCHES] + ["reset"])
    a.add_argument("values", nargs="*", type=int)
    a.add_argument("--secs", type=float, default=6)
    a.add_argument("--turns", type=int, default=6)
    a.add_argument("--key", type=Path, default=Path("blind-key.json"))
    a.add_argument("--sim", action="store_true", help="the simulator, to try this script")
    o = a.parse_args()
    if (o.what == "set" and not o.switch) or (o.what == "set" and o.switch != "reset" and len(o.values) != 1) or \
            (o.what == "blind" and (not o.switch or o.switch == "reset" or len(o.values) != 2)):
        a.error("set takes a switch and a value, or reset; blind a switch and two values")
    if any(not 0 <= v <= 16383 for v in o.values):
        a.error("a value goes from 0 to 16383")
    d = device(o.sim)
    if o.what == "load":
        d.load()
        d.wait(o.secs)
        for name, v in d.load().items():
            print(f"{name:8} {v}")
        return
    if o.what == "blind":
        was = d.switch()[o.switch]
        values = random.sample(o.values, 2)
        o.key.write_text(json.dumps({"switch": o.switch, "A": values[0], "B": values[1]}) + "\n")
        try:
            for turn in range(o.turns):
                print("AB"[turn % 2], flush=True)
                d.switch(o.switch, values[turn % 2])
                d.wait(o.secs)
        finally:
            d.switch(o.switch, was)
        print(f"done: which is which is in {o.key}")
        return
    now = d.switch(reset=True) if o.switch == "reset" else d.switch(o.switch, *o.values) if o.what == "set" else d.switch()
    for name, first, what in SWITCHES:
        print(f"{name:12} {now[name]:5} {'' if now[name] == int(first) else f'(at the start {first}) '} {what}")


if __name__ == "__main__":
    main()
