"""PROTOTYPE. Everything that is played, as MIDI events (seconds, status, data 1, data 2): the same list drives the FM-1 and host.c."""
import os, sys
sys.path.append(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'voice-cost'))
from patterns import events
SOUNDS = 'bd sd hh oh cp rim lt mt ht cr rd'.split()
KITS = ['techno', 'trance', 'garage', 'punk']
GM = dict(zip(SOUNDS, (36, 38, 42, 46, 39, 37, 45, 47, 50, 49, 51)))
SYNTH = {'line': 0, 'linefuzz': 1, 'garage': 2, 'punkbass': 3, 'chords': 4, 'stab': 5, 'lead': 6}   # voice-cost's patches
FM = ['steady', 'bass', 'organ', 'bell', 'stab', 'lead']
def cc(c, v, t=0.): return (t, 0xB0, c, v)
# one character a 16th: X loud, x medium, o soft. Bars are separated by spaces and repeat until the loop is full
DRUMS = {
 'techno': (134, 4, 0, {'bd': 'X...X...X...X...', 'oh': '..x...x...x...x.', 'hh': 'o.ooo.ooo.ooo.oo', 'cp': '....x.......x...', 'rim': '...o..o....o..o. ...o..o....o.oo.'}),
 'trance': (138, 4, 0, {'bd': 'X...X...X...X...', 'oh': '..X...X...X...X.', 'hh': 'ooxoooxoooxoooxo', 'sd': '....x.......x... ....x.......x... ....x.......x... ....x.......x.xx', 'cp': '....o.......o...', 'cr': 'x............... ................ ................ ................'}),
 'garage': (132, 2, .3, {'bd': 'X.........X..... X......o..X.....', 'sd': '....X.......X... ....X.......X..o', 'hh': 'o.x.o.xoo.x.oox.', 'oh': '..............o. ......o.........', 'rim': '.......o.o...... ...o.....o.....o'}),
 'punk': (176, 4, 0, {'bd': 'X.....X.X....... X.....X.X.X..... X.....X.X....... X...X...........', 'sd': '....X.......X... ....X.......X... ....X.......X... ....X...........', 'hh': 'x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x. x.x.x.x.x.x.x.x. x.x.x.x.........', 'ht': '................ ................ ................ ........XX......', 'mt': '................ ................ ................ ..........XX....', 'lt': '................ ................ ................ ............X.X.', 'cr': 'x............... ................ ................ ................'}),
}
V = {'X': 127, 'x': 92, 'o': 52}
def drums(kit, only=None):
    bpm, bars, sw, p = DRUMS[kit]; s = 60/bpm/4; ev = []
    for n, g in p.items():
        if only and n not in only: continue
        b = g.split()
        for k in range(bars):
            for i, c in enumerate(b[k % len(b)]):
                if c != '.': ev.append(((k*16+i+(sw if i % 2 else 0))*s, 0x99, GM[n], V[c]))
    return ev, bars*16*s
def synth(name):
    ev, L = events(name); o = [(0., 0xC0, SYNTH[name], 0)]
    for t, w, a, v in ev: o.append((t, 0xB0, 74, max(0, min(127, round(64+16*a)))) if w == 'cut' else (t, 0x90, a, round(127*v)) if w == 'on' else (t, 0x80, a, 0))
    return o, L
def fm(name, notes, s, sw=0, vel=100):
    """notes: (16th, length in 16ths, note or chord)"""
    o = [(0., 0xC1, FM.index(name), 0)]
    for i, l, n in notes:
        t = (i+(sw if int(i) % 2 else 0))*s
        for k in (n if isinstance(n, tuple) else (n,)): o += [(t, 0x91, k, vel), (t+l*s, 0x81, k, 0)]
    return o
S = {k: 60/v[0]/4 for k, v in DRUMS.items()}
FMP = {  # the FM patterns: patch, kit whose tempo they use, bars, notes
 'bass': ('garage', 2, [(0, 2, 41), (3, 1, 41), (6, 2.5, 44), (11, 1.5, 39), (14, 1.5, 41), (16, 2, 37), (19, 1, 37), (22, 2, 41), (25, 1, 44), (27, 2, 39), (30, 1.5, 36)]),
 'organ': ('garage', 2, [(t, 1.2, c) for t, c in ((2, (53, 56, 60, 63)), (5, (53, 56, 60, 63)), (10, (53, 56, 60, 63)), (13, (51, 55, 58, 62)), (18, (49, 53, 56, 60)), (21, (49, 53, 56, 60)), (26, (51, 55, 58, 62)), (29, (51, 55, 58, 62)))]),
 'bell': ('trance', 4, [(b*16+i*2, 1.5, n) for b, c in enumerate(((69, 76, 72, 81), (69, 77, 72, 81), (67, 76, 72, 79), (67, 74, 71, 79))) for i, n in enumerate(c+c)]),
 'stab': ('techno', 2, [(t, 1.1, tuple(n+(3 if t > 20 else 0) for n in (45, 52, 57, 60))) for t in (0, 3, 6, 10, 16, 19, 22, 27)]),
 'lead': ('punk', 4, [(i*2, 1.9, n) for i, n in enumerate((52, 0, 52, 55, 0, 52, 50, 0, 52, 0, 52, 58, 0, 57, 55, 0, 52, 0, 52, 55, 0, 52, 50, 0, 47, 0, 50, 52, 0, 64, 62, 59)) if n]),
}
OVER, KERN = 2, 2
def head(kit='techno', over=None, lv=(64, 64, 64)):
    return [cc(120, 0), cc(27, KERN), cc(42, over or OVER), cc(43, 1), cc(20, 0), (0., 0xC9, KITS.index(kit), 0), (0., 0xC0, 0, 0), (0., 0xC1, 0, 0), cc(74, 64), cc(50, lv[0]), cc(51, lv[1]), cc(52, lv[2])]
def rep(ev, L, n): return [(t+k*L, *e) for k in range(n) for t, *e in ev]
# name: kit, synth pattern, FM pattern, levels (synth, FM, drums; 64 is 1)
LOOPS = {
 'techno': ('techno', None, None, (64, 64, 64)), 'trance': ('trance', None, None, (64, 64, 64)), 'garage': ('garage', None, None, (64, 64, 84)), 'punk': ('punk', None, None, (64, 64, 64)),
 'techno+synth': ('techno', 'linefuzz', None, (42, 64, 64)), 'trance+synth': ('trance', 'chords', None, (22, 64, 64)), 'garage+synth': ('garage', 'garage', None, (32, 64, 84)), 'punk+synth': ('punk', 'punkbass', None, (49, 64, 64)),
 'techno+fm': ('techno', None, 'stab', (64, 30, 64)), 'trance+fm': ('trance', None, 'bell', (64, 31, 64)), 'garage+fm': ('garage', None, 'bass', (64, 35, 84)), 'punk+fm': ('punk', None, 'lead', (64, 42, 64)),
 'garage+organ': ('garage', 'garage', 'organ', (32, 16, 84)), 'trance+all': ('trance', 'chords', 'bell', (22, 24, 64)),
}
def loop(name, times=1, over=None):
    kit, sy, f, lv = LOOPS[name]; ev, L = drums(kit); start = head(kit, over, lv); n = 1
    if sy:
        e, l = synth(sy); start += [x for x in e if x[1] == 0xC0]; start.append(cc(34, (4 if f else 5) if sy == 'chords' else 4))   # voices at most: what one core should hold
        start.append(cc(23, 0))
        ev += rep([x for x in e if x[1] != 0xC0], l, round(L/l))
    if f:
        k, bars, notes = FMP[f]; s = S[kit]; e = fm(f, notes, s, DRUMS[kit][2] if f != 'bell' else 0); start += e[:1]; l = bars*16*s; ev += rep(e[1:], l, round(L/l))
    return start, sorted(ev, key=lambda e: (e[0], e[1] & 0xF0 == 0x90)), L
def fmsolo(name):
    kit, bars, notes = FMP[name]; s = S[kit]; e = fm(name, notes, s, DRUMS[kit][2] if kit == 'garage' else 0)
    return head(kit)+e[:1], sorted(e[1:], key=lambda e: (e[0], e[1] == 0x91)), bars*16*s
def shot(kit, snd, over=None):
    """four hits, the third one soft; the long ones have room to ring"""
    s = 1.2 if snd in ('cr', 'rd') else .5
    n = 2 if snd in ('cr', 'rd') else 4
    return head(kit, over), [(i*s, 0x99, GM[snd], 60 if i == n-2 else 127) for i in range(n)], n*s
