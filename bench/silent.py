# SPDX-License-Identifier: GPL-3.0-or-later
"""Every measure that makes no sound, one after the other: about half an hour, and nobody needs to be there.

    uv run --with mido --with python-rtmidi --with numpy --with scipy python bench/silent.py OUT [--sim] [--only costs usb ...]

MASTER at zero, no headphones on, Strudel closed. The steps, in this order:
    costs    every row of the table of costs, on one core. From here on the budget counts with what was found
    full     dense songs with everything on: the worst blocks, on one core and on two, with the guard of late blocks and without
    ceilings the hardest songs on two cores, with the budget at 75, 70 and 65 %
    usb      is a frame of the USB recording ever lost?
    clicks   the notes on time under a dense song: from the live strudel.cc, from a heavy page, and on one core
    fail     the second core stops in the middle of a song: how long is it silent? The last one, as the FM-1 stays on one core until
             it is switched off
--only   some of them. --secs S: how long each recording of the clicks is (300)
--sim    the simulator instead of the FM-1, with short recordings, to try this script

What each step prints goes into OUT/STEP.txt too, and what they found into OUT/summary.txt.
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
STEPS = ["costs", "full", "ceilings", "usb", "clicks", "fail"]


def run(out, name, *command):
    """A script of this folder, its lines on the screen and in OUT/NAME.txt. Whether it ended well."""
    print(f"\n== {name}: {' '.join(map(str, command[1:]))}", flush=True)
    with open(out / f"{name}.txt", "a") as kept:
        p = subprocess.Popen([str(c) for c in command], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, cwd=HERE.parent)
        for line in p.stdout:
            print(line, end="", flush=True)
            kept.write(line)
    return p.wait() == 0


def summary(out, done):
    """What a person reads first, and which of the stage's limits it meets."""
    def found(name):
        return json.loads((out / f"{name}.json").read_text())

    for name in done:
        if name == "costs":
            c = found("costs")
            off = [f"{row} {r['table']} -> {r['measured']}" for row, r in c["rows"].items() if abs(r["measured"] - r["table"]) > 0.1]
            yield f"costs    {len(c['rows'])} rows, {len(off)} off by more than 0.1 %: " + "; ".join(off)
            if c["not valid"]:
                yield f"         NOT VALID: {c['not valid']}"
        elif name == "full":
            f = found("full")
            for guard in ("without", "with"):
                runs = {k: r for k, r in f.items() if k.endswith(f", {guard} the guard")}
                worst = max(runs, key=lambda k: runs[k]["worst"])
                yield (f"full     {guard} the guard: {sum(r['late'] for r in runs.values())} late blocks (0 is right), "
                       f"{sum(r['dropped'] for r in runs.values())} voices dropped, worst {runs[worst]['worst'] / 100:.1f} % ({worst})")
        elif name == "ceilings":
            f = found("ceilings")
            for ceiling in (7500, 7000, 6500):
                runs = [r for k, r in f.items() if k.endswith(f", {ceiling}")]
                yield (f"ceiling  {ceiling / 100:.0f} %: {sum(r['late'] for r in runs)} late blocks, worst "
                       f"{max(r['worst'] for r in runs) / 100:.1f} %, before the voices {max(r['plan'][1] for r in runs) / 100:.1f} %")
        elif name == "usb":
            u = found("usb")
            yield (f"usb      {sum(len(r['breaks']) for r in u.values())} breaks (0 is right) in {len(u)} recordings, "
                   f"{sum(r['seconds'] for r in u.values()):.0f} s: " + "; ".join(f"{k}: {r['breaks'][:4]} {r['computer']}"
                                                                                for k, r in u.items() if r["breaks"] or r["computer"]))
        elif name == "clicks":
            lines = [x.split(".wav: ")[1] for x in (out / "clicks.txt").read_text().splitlines() if "against the line" in x]
            for how, line in zip(("two cores", "a heavy page", "one core"), lines):
                yield f"clicks   {how}: {line}"
        else:
            f = found("fail")
            yield f"fail     on {f['cores']} core, {f['late']} late blocks, the longest silence {f['silence']} ms {f['computer']}"


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("out", type=Path)
    a.add_argument("--only", nargs="+", choices=STEPS, default=STEPS)
    a.add_argument("--secs", type=float)
    a.add_argument("--sim", action="store_true")
    o = a.parse_args()
    o.out.mkdir(parents=True, exist_ok=True)
    sim = ["--sim"] if o.sim else []
    py = sys.executable
    done, failed = [], []
    for name in [s for s in STEPS if s in o.only]:
        (o.out / f"{name}.txt").unlink(missing_ok=True)
        if name == "clicks":
            # (in the simulator each script has a Device of its own, so a switch or a table does not last)
            secs = o.secs or (10 if o.sim else 300)
            clicks = ["node", HERE / "strudel.ts", "clicks", o.out, "--dense", "--secs", f"{secs:g}", *sim]
            before = set(o.out.glob("clicks-*.wav"))
            good = run(o.out, name, *clicks) and run(o.out, name, *clicks, "--heavy")
            try:
                good = good and run(o.out, name, py, HERE / "tell.py", "set", "one_core", 1, *sim) and run(o.out, name, *clicks)
            finally:
                run(o.out, name, py, HERE / "tell.py", "set", "reset", *sim)
            new = sorted(set(o.out.glob("clicks-*.wav")) - before, key=lambda f: f.stat().st_mtime)
            good = bool(new) and run(o.out, name, py, HERE / "analyse.py", "clicks", *new) and good
        else:
            short = ["--secs", 2] if o.sim and name != "costs" else []
            good = run(o.out, name, py, HERE / "load.py", name, o.out, *short, *sim)
            if name == "costs" and good and not json.loads((o.out / "costs.json").read_text())["not valid"]:
                good = run(o.out, name, py, HERE / "load.py", "set", o.out, *sim)
        (done if good else failed).append(name)
    text = "\n".join([*summary(o.out, done), *(f"{name:8} FAILED: see {name}.txt" for name in failed)])
    (o.out / "summary.txt").write_text(text + "\n")
    print("\n" + text)
    if "fail" in done:
        print("\nThe FM-1 now plays with one core: switch it off and on before anything else. Then the table must be set again: "
              f"load.py set {o.out}")
    sys.exit(bool(failed))


if __name__ == "__main__":
    main()
