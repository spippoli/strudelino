"""PROTOTYPE. Whole songs: four synth Parts and drums, with everything decided. MIDI events (seconds, status, data 1, data 2); the same
list drives the FM-1 and host.c. Run as: songs.py HOST OUTDIR [BUDGET [TWO]] to render them on the computer."""
import os, sys, importlib.util, subprocess
H = os.path.dirname(os.path.abspath(__file__))
sys.path.append(os.path.join(H, '..', 'drum-fm-cost')); import loops
from patterns import events
def cc(ch, c, v, t=0.): return (t, 0xB0 | ch, c, int(v))
def hz(f):
    import math
    return max(1, round(12.8*math.log2(f/20)))
FMN = {'bass': 8, 'organ': 9, 'bell': 10, 'fstab': 11, 'flead': 12}
# Part: pattern, octave shift in semitones, level (64 is the patch's), controls
SONGS = {
 'techno': ('techno', [('linefuzz', 0, 36, {}), ('stab', 0, 20, dict(hpf=250, dly=45, rev=50, duck=1, pan=50)), ('line', 12, 22, dict(dist=24, dly=40, pan=84)), ('fstab', 0, 24, dict(bpf=1200, rev=60, duck=1))]),
 'trance': ('trance', [('chords', 0, 14, dict(hpf=180, rev=60, dly=35, duck=1)), ('bell', 0, 22, dict(dly=70, rev=70, pan=40)), ('line', 12, 18, dict(dist=16, dly=45, hpf=300, pan=90)), ('garage', 0, 22, dict(duck=1, fuzz=0))]),
 'garage': ('garage', [('garage', 0, 30, {}), ('organ', 0, 18, dict(dly=50, rev=50, hpf=200, duck=1)), ('bell', 0, 14, dict(dly=70, rev=80, pan=100)), ('chords', 12, 8, dict(bpf=900, rev=70, duck=1))]),
 'punk':   ('punk', [('punkbass', 0, 44, {}), ('lead', 0, 34, dict(dly=25, rev=20)), ('flead', 12, 22, dict(dist=32, pan=90)), ('stab', -12, 14, dict(fuzz=4, pan=30))]),
 # the worst we could write: chords everywhere, long tails, every effect on every Part
 'worst':  ('trance', [('chords', 0, 12, dict(hpf=180, bpf=0, dist=16, rev=80, dly=60, duck=1)), ('stab', 0, 14, dict(fuzz=4, dly=60, rev=60, duck=1)), ('organ', 0, 14, dict(hpf=200, dist=24, dly=60, rev=60)), ('lead', 0, 20, dict(fuzz=4, hpf=200, dist=8, dly=50))]),
}
CC = dict(dly=94, rev=91, duck=16, pan=10, fuzz=24)
def pattern(name):
    if name in FMN:
        f = {'fstab': 'stab', 'flead': 'lead'}.get(name, name); kit, bars, notes = loops.FMP[f]; s = loops.S[kit]; sw = loops.DRUMS[kit][2]; ev = []
        for i, l, n in notes:
            t = (i+(sw if int(i) % 2 else 0))*s
            for k in (n if isinstance(n, tuple) else (n,)): ev += [(t, 'on', k, .8), (t+l*s, 'off', k, 0)]
        return ev, bars*16, s
    ev, L = events(name); s = 60/{'garage': 132, 'punkbass': 176, 'lead': 176, 'chords': 138}.get(name, 134)/4
    return ev, round(L/s), s
def song(name, budget=0, cores=0, drumfx=True):
    """start events, loop events, seconds. Every pattern is played at the song's tempo"""
    kit, parts = SONGS[name]; s = loops.S[kit]; steps = 64; L = steps*s
    st = [cc(15, 120, 0), cc(15, 28, cores), cc(15, 26, 1), cc(15, 17, 1), cc(15, 18, 1), cc(15, 36 if budget > 99 else 35, budget-100 if budget > 99 else budget), cc(15, 15, min(127, round(127*3*s))), (0., 0xC9, loops.KITS.index(kit), 0)]
    st += [cc(9, 11, 1), cc(9, 12, hz(700) if drumfx else 0), cc(9, 14, 6 if drumfx and kit == 'punk' else 0), cc(9, 10, 64), cc(9, 94, 0), cc(9, 91, 10)]
    if name == 'worst': st += [cc(9, 11, 0), cc(9, 12, hz(30)), cc(9, 14, 8), cc(9, 91, 25), cc(9, 94, 10)]
    ev, _ = loops.drums(kit); d = loops.DRUMS[kit]; l = d[1]*16*s; ev = loops.rep(ev, l, round(L/l))
    for k, (pat, shift, lv, fx) in enumerate(parts):
        prog = loops.SYNTH.get(pat, FMN.get(pat)); st += [(0., 0xC0 | k, prog, 0), cc(k, 7, lv)]
        for a, v in fx.items(): st.append(cc(k, {'hpf': 12, 'bpf': 13, 'dist': 14}[a], (hz(v) if v else 0) if a != 'dist' else v) if a in ('hpf', 'bpf', 'dist') else cc(k, CC[a], v))
        e, n, ps = pattern(pat); e = loops.rep([(t/ps*s, *x) for t, *x in e], n*s, round(steps/n))
        ev += [(t, 0xB0 | k, 74, max(0, min(127, round(64+16*a)))) if w == 'cut' else (t, 0x90 | k, a+shift, max(1, round(127*v))) if w == 'on' else (t, 0x80 | k, a+shift, 0) for t, w, a, v in e]
    # cutoff moves: one in three is enough
    c = 0; out = []
    for e in sorted(ev, key=lambda e: (e[0], e[1] & 0xF0 == 0x90)):
        if e[1] & 0xF0 == 0xB0:
            c += 1
            if c % 3: continue
        out.append(e)
    return st, out, L
def render(host, path, st, ev, end, two=False):
    t = ''.join(f'{t:.5f} {a} {b} {c}\n' for t, a, b, c in [*st, *ev])+f'{end:.5f} end\n'
    return subprocess.run([host, path], input=t, text=True, capture_output=True, check=True, env={**os.environ, **({'TWO': '1'} if two else {})}).stdout.strip()
if __name__ == '__main__':
    import numpy as np
    host, out = sys.argv[1:3]; b = int(sys.argv[3]) if len(sys.argv) > 3 else 0; os.makedirs(out, exist_ok=True)
    for n in SONGS:
        st, ev, L = song(n, b); p = f'{out}/{n}.f32'; r = render(host, p, st, ev, L, len(sys.argv) > 4); x = np.fromfile(p, '<f4').reshape(-1, 2)
        print(f'{n:8} {L:5.1f} s  peak {abs(x).max():.2f} rms {20*np.log10(x.std()):.1f} dB finite {np.isfinite(x).all()} | {r}')
