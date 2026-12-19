"""PROTOTYPE. The reference patterns as events: (seconds, 'on'|'off'|'cut', value, velocity), for the device and for host.c."""
import math
NAMES = {'line': 0, 'linefuzz': 1, 'garage': 2, 'punkbass': 3, 'chords': 4, 'stab': 5, 'lead': 6, 'ladder': 7}
def events(name, loops=1):
    ev, bars, sw = [], 4, 0.
    bpm = {'garage': 132, 'punkbass': 176, 'lead': 176, 'chords': 138}.get(name, 134); s = 60/bpm/4
    def on(i, l, n, v):
        t = i*s + (sw*s if int(i) % 2 else 0); ev.append((t, 'on', n, v)); ev.append((t+l*s, 'off', n, 0))
    sweep = None
    if name in ('line', 'linefuzz', 'ladder'):
        n = [33,33,45,33,36,33,33,48,33,45,33,31,33,36,43,45]; a = [1,0,1,0,0,0,1,0,0,1,0,0,1,0,0,1]
        for b in range(4):
            for i in range(16): on(b*16+i, .6, n[i], 1. if a[i] else .45)
        sweep = lambda x: 3*(.5-.5*math.cos(2*math.pi*x))
    if name == 'garage':
        bars, sw = 2, .3
        for i, (p, l, n) in enumerate(zip([0,3,6,11,14,16,19,22,25,27,30], [2,1,3,1.5,1.5,2,1,2,1,2,1.5], [41,41,44,39,41,37,37,41,44,39,36])): on(p, l, n, .6 if i % 3 else 1.)
    if name == 'punkbass':
        for b, r in enumerate((28,28,31,33)):
            for i in range(8): on(b*16+i*2, 1.5, r+(12 if i == 7 else 0), .6 if i % 2 else 1.)
    if name == 'chords':
        g = [1,0,1,1,0,1,1,0,1,0,1,1,0,1,1,1]
        for b, c in enumerate(([57,60,64,69],[53,60,65,69],[55,60,64,67],[55,59,62,67])):
            for i in range(16):
                if g[i]:
                    for n in c: on(b*16+i, .75, n, .7 if i % 4 else 1.)
        sweep = lambda x: 3.6*x
    if name == 'stab':
        bars = 2
        for i, t in enumerate((0,3,6,10,16,19,22,27)):
            for n in (45,57,60,64,69): on(t, 1.1, n+(3 if i >= 6 else 0), .75 if i % 2 else 1.)
    if name == 'lead':
        m = [52,0,52,55,0,52,50,0,52,0,52,58,0,57,55,0,52,0,52,55,0,52,50,0,47,0,50,52,0,64,62,59]
        for i, n in enumerate(m):
            if n: on(i*2, 3.8 if i % 8 == 6 else 1.9, n, .85 if i % 4 else 1.)
    L = bars*16*s; out = []
    for k in range(loops):
        out += [(t+k*L, *e) for t, *e in ev]
        if sweep: out += [(k*L+i*.01, 'cut', sweep(i*.01/L), 0) for i in range(int(L/.01))]
    return sorted(out, key=lambda e: (e[0], e[1] == 'on')), loops*L
if __name__ == '__main__':
    import sys
    ev, L = events(sys.argv[1], int(sys.argv[2]))
    for t, w, a, v in ev: print(f'{t:.5f} {w} {a} {v}')
    print(f'{L:.5f} end 0 0')
