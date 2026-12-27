# SPDX-License-Identifier: GPL-3.0-or-later
"""What the time of the notes does when the computer sleeps and wakes up, from what `strudel.ts hands OUT --trace` kept.

    python bench/woke.py OUT/trace-....jsonl

For every second, of the hi-hat (eight in a cycle): how far each stands from the one before, less what it should, on the Device's clock;
how much later than the browser's sound of the same moment it is heard, by Chrome's answer; and how long before its time it was sent.
It says when the wall clock and the page's went apart, which is a sleep, and what the audio clock did then.
"""
import json
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "firmware/tests"))
from protocol import read, SOUNDS  # noqa: E402

EVERY_MS = 60 / (124 / 4) * 1000 / 8         # between two hats of the song
NAMES = {v: k for k, v in SOUNDS.items()}


def hats(data):
    """The Device times, 14 bits, of the hats in a bundle."""
    body, k = data[7:-2], 0
    while k + 3 <= len(body):
        size = body[k + 1] << 7 | body[k + 2]
        if body[k] == 1 and NAMES.get(body[k + 6]) == "hh":
            yield body[k + 4] << 7 | body[k + 5]
        k += 3 + size


def main():
    lines = [json.loads(x) for x in open(sys.argv[1])]
    looks = [x for x in lines if "look" in x]
    asked, last = [], None                   # (page ms, Device ms minus page ms), of each question
    for x in lines:
        if "in" in x:
            m = read(bytes(x["data"]))
            if m.get("type") in ("welcome", "question"):
                if last and m["type"] == "question" and m.get("roundtrip") is not None:
                    asked.append((last[0], last[1] / 4 - last[0] + m["roundtrip"] / 8, m["roundtrip"] / 8))
                last = (x["stamp"], m["time"])
    events = []
    for a, b in zip(looks, looks[1:]):
        away = (b["wall"] - a["wall"]) - (b["look"] - a["look"])
        if abs(away) > 50 or b["look"] - a["look"] > 1000 or a["state"] != b["state"] or a["hidden"] != b["hidden"]:
            events.append((b["look"], f"wall {b['wall'] - a['wall']} ms, page {b['look'] - a['look']:.0f} ms, audio {1000 * (b['current'] - a['current']):.0f} ms, "
                                      f"heard {1000 * (b['heard'] - a['heard']):.0f} ms, {b['state']}, {'hidden' if b['hidden'] else 'seen'}"))
    found, before = {}, None
    for x in lines:
        if "out" not in x or x["data"][3] != 0x10:
            continue
        near = [o for at, o, doubt in asked if abs(at - x["out"]) < 6000 and doubt < 4]
        if not near:
            continue
        offset = statistics.median(near)
        now = (x["out"] + offset) * 4
        for low in hats(x["data"]):
            t = now + ((low - now) % 16384 + 8192) % 16384 - 8192
            page = t / 4 - offset
            close = [w["heardAt"] - 1000 * w["heard"] for w in looks if abs(w["look"] - page) < 500 and w["heard"]]
            audio = page - statistics.median(close) if close else None
            step = (t - before) / 4 if before is not None else None
            if step == 0:
                continue
            found.setdefault(int(page // 1000), []).append((None if step is None else step - EVERY_MS, None if audio is None else audio, page - x["out"]))
            before = t
    base = None
    for second in sorted(found):
        for at, what in [e for e in events if e[0] // 1000 <= second]:
            print(f"{at / 1000:8.1f} s  *** {what}")
            events.remove((at, what))
        steps = [s for s, _, _ in found[second] if s is not None]
        phases = [a for _, a, _ in found[second] if a is not None]
        # (against the first one: a whole number of hats from it is no difference)
        base = phases[0] if base is None and phases else base
        off = [(a - base + EVERY_MS / 2) % EVERY_MS - EVERY_MS / 2 for a in phases]
        print(f"{second:6} s  steps off by {' '.join(f'{s:+7.1f}' for s in steps):40}  against the browser {' '.join(f'{o:+6.1f}' for o in off):36}"
              f"  sent {min(p for _, _, p in found[second]):5.0f} ms before")


if __name__ == "__main__":
    main()
