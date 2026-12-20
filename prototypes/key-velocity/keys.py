#!/usr/bin/env python3
"""PROTOTYPE. keys.py record FILE: what the KEYVEL app sends, raw, until Ctrl+C. keys.py report FILE: the figures."""
import os, statistics as S, sys
NAMES = ["F", "F#", "G", "G#", "A", "A#", "B", "C", "C#", "D", "D#", "E"]
PH = ["PLAY", "SOFT", "NORMAL", "HARD", "FAST"]
name = lambda k: NAMES[k % 12] + str(3 + (k + 5) // 12)
MS = 24000.0

def record(path):
    card = next((l.split()[0] for l in open("/proc/asound/cards") if "KEYVEL" in l and "[" in l), None)
    if card is None: sys.exit("KEYVEL is not running on a connected FM-1")
    fd, n = os.open(f"/dev/snd/midiC{card}D0", os.O_RDONLY), 0
    with open(path, "ab", buffering=0) as f:
        while True:
            b = os.read(fd, 4096)
            if not b: break
            f.write(b)

def num(b): return sum(x << 7 * i for i, x in enumerate(b))

def parse(path):
    raw, press, caps, states = open(path, "rb").read(), [], [], []
    for fr in raw.split(b"\xf0")[1:]:
        b = fr.split(b"\xf7")[0]
        if b[:2] != b"\x7d\x57": continue
        t, b = b[2], b[3:]
        if t == 1 and len(b) == 45:
            fl = b[3]; tm = lambda o: (num(b[o:o + 5]) - (1 << 27)) / MS
            press.append(dict(phase=b[0], key=b[1], vel=b[2], graze=fl & 1, scan=fl >> 1 & 1, touch=fl >> 2 & 1, on=fl >> 3 & 1, off=fl >> 4 & 1, land=num(b[4:6]),
                              t_touch=tm(6), t_on=tm(11), t_off=tm(16), pk=[(b[21 + 6 * i], num(b[22 + 6 * i:27 + 6 * i]) / MS) for i in range(4)], at=len(states)))
        elif t == 1: print("bad press frame", len(b))
        elif t == 2: caps.append(dict(phase=b[0], key=b[1], vel=b[2], v=[num(b[3 + 2 * i:5 + 2 * i]) for i in range(48)]))
        elif t == 3:
            states.append(dict(tag=b[0], phase=b[1], fixed=b[2], cost=num(b[3:8]), ticks=num(b[8:13]), lost=num(b[13:16]), xruns=num(b[16:19]), cpu=num(b[19:21]), curve=b[21] - 64))
            if b[0] == 2: press = [p for p in press if p["phase"] != b[1]]; caps = [c for c in caps if c["phase"] != b[1]]
    return press, caps, states

def q(v, p): v = sorted(v); return v[min(len(v) - 1, int(p * len(v)))] if v else float("nan")
def line(v): return f"min {min(v):6.1f}  p10 {q(v,.1):6.1f}  median {q(v,.5):6.1f}  p90 {q(v,.9):6.1f}  max {max(v):6.1f}  n {len(v)}" if v else "none"

def report(path):
    press, caps, st = parse(path)
    low, top = [p for p in press if p["key"] < 20], [p for p in press if p["key"] >= 20]
    print("states", len(st), "records lost", st[-1]["lost"] if st else "?", "late blocks", st[-1]["xruns"] if st else "?")
    for tag, n in ((0, "without touch"), (1, "with touch")):
        s = [x for x in st if x["tag"] == tag]
        if len(s) > 1:
            c, t = (s[-1]["cost"] - s[0]["cost"]) % 2**32, (s[-1]["ticks"] - s[0]["ticks"]) % 2**32
            if t: print(f"key scan {n}: {c / t / 24:.2f} us a tick, {c / t / 2400 * 100:.1f} % of the core")
    print("\nlow 20 keys: delay of the note after the plain scan's press, ms\n ", line([p["t_on"] for p in low if p["scan"] and p["on"]]))
    print("  first contact seen by touch, against the plain scan\n ", line([p["t_touch"] for p in low if p["scan"] and p["touch"]]))
    for i, n in enumerate((1, 2, 3, 8)): print(f"top 7 keys: reading {n} after the plain scan's press, ms\n ", line([p["pk"][i][1] for p in top if p["pk"][i][1]]))
    print("\nmisses on the low 20 keys (the plain scan heard it, touch did not) and the opposite")
    for ph in range(5):
        l = [p for p in low if p["phase"] == ph]; m = [p for p in l if p["scan"] and not p["on"]]
        print(f"  {PH[ph]:7} presses {sum(p['scan'] for p in l):4}  missed {len(m):3}  {' '.join(name(p['key']) + ('' if p['off'] == 0 else '(%d ms)' % p['t_off']) for p in m)}   touch only: {sum(1 for p in l if p['on'] and not p['scan'])}  grazes without either: {sum(1 for p in l if not p['on'] and not p['scan'])}")
    t = [p for p in top if p["scan"]]; print(f"  top 7: presses {len(t)}, without a reading {sum(1 for p in t if not p['pk'][0][1])}")
    print("\nvelocity by key: median (min-max)"); groups = {}
    for p in press:
        if p["phase"] in (1, 2, 3) and p["vel"]: groups.setdefault((p["key"], p["phase"]), []).append(p["vel"])
    bad = []
    for k in range(27):
        c = [groups.get((k, ph), []) for ph in (1, 2, 3)]; s = "  ".join(f"{S.median(v):5.0f} ({min(v):3}-{max(v):3})" if v else "      -        " for v in c)
        sep = bool(c[0] and c[2]) and max(c[0]) < min(c[2]); print(f"  {name(k):4} {s}  {'' if sep else 'soft and hard overlap'}"); bad += [] if sep else [name(k)]
    for nm, ks in (("low 20", range(20)), ("top 7", range(20, 27))):
        for ph in (1, 2, 3):
            med = [S.median(groups[k, ph]) for k in ks if (k, ph) in groups]; al = [v for k in ks for v in groups.get((k, ph), [])]
            if med: print(f"  {nm:7}{PH[ph]:7} key medians {min(med):.0f} to {max(med):.0f}, spread {S.pstdev(med):.0f}; all presses p10 {q(al,.1)} median {q(al,.5)} p90 {q(al,.9)}")
        a, b = ([v for k in ks for v in groups.get((k, ph), [])] for ph in (1, 3))
        if a and b: print(f"  {nm}: a hard press reads above a soft one {100 * sum((x < y) + (x == y) / 2 for x in a for y in b) / len(a) / len(b):.1f} % of the time (any two keys)")
    print("overlap on", len(bad), "of 27:", " ".join(bad)); print("captures", len(caps))

{"record": record, "report": report}[sys.argv[1]](sys.argv[2])
