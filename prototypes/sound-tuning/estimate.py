"""PROTOTYPE. Estimated device cost of the new loops, from the instructions in the builds. The old loops are only in the older builds, so pass them too:
python estimate.py NEW.dis EFFECTS-COST.dis VOICE-COST.dis"""
import re, sys, numpy as np
txt = open(sys.argv[1]).read().split('\n'); TX = [open(a).read().split('\n') for a in sys.argv[1:]]; PCT = 360e6*256/44117.647/512/100   # cycles a 2x sample in 1 % of a block
def body(fn):
    txt = next(t for t in TX if fn+':' in t)
    i = next(k for k, l in enumerate(txt) if l == fn+':'); L = []
    for l in txt[i+1:]:
        m = re.match(r'\s*([0-9a-f]+):\s+((?:[0-9a-f]{2} )+)\s*(\t?.*)$', l)
        if not m:
            if l.strip() == '' or l.endswith(':'): break
            continue
        L.append((int(m[1], 16), m[3].strip()))
    best = None
    for a, s in L:                                           # the loop is the widest backward branch
        g = re.search(r'goto -\d+ <.*: ([0-9a-f]+) >', s)
        if g and (best is None or a-int(g[1], 16) > best[1]-best[0]): best = (int(g[1], 16), a)
    return [s for a, s in L if best[0] <= a <= best[1]]
def feat(fn):
    b = body(fn); fp = sum('(f)' in s or 'itof' in s or 'ftoi' in s for s in b); div = sum(' / ' in s for s in b); pair = sum(s.rstrip().endswith('#') for s in b)
    return fp-div, len(b)-fp-pair, div
# measured on the device, % of a block: issue 8's answer. The filters: one voice less one saw and less 0.4 for its control step (assumed)
KNOWN = {'saw_d': (1.0, 1), 'filtc_d': (5.8-1.0-.4, 1), 'filtb_d': (6.4-1.0-.4, 1), 'fuzz2_d': (3.7, 1), 'fuzz4_d': (8.0, 1), 'bussat_d': (1.2, 1), 'down2_d': (1.0, .5)}
A = np.array([[c*r for c in feat(f)] for f, (p, r) in KNOWN.items()]); y = np.array([p*PCT for p, _ in KNOWN.values()])
def fit(A, y):                                               # cycles a float operation, another instruction, a division. Relative errors count
    from scipy.optimize import nnls
    return nnls(A/y[:, None], np.ones(len(y)))[0]
c = fit(A, y); print('cycles: float %.2f, other %.2f, division %.1f' % tuple(c)); err = []
print('loop      float other div | measured  fitted  left out, then predicted')
for i, f in enumerate(KNOWN):
    k = np.arange(len(y)) != i; p = A[i]@fit(A[k], y[k]); err.append(p/y[i]-1); print(f'{f:9} {feat(f)} | {y[i]/PCT:5.1f} %  {A[i]@c/PCT:5.1f} %  {p/PCT:5.1f} %  {err[-1]*100:+.0f} %')
print('ESTIMATES, % of a block on one core: the loop, and with 0.3 (drums) or 0.5 (FM) for the control step, assumed')
for f, n, o in () and (('kick', 'bd, lt, mt, ht', .3), ('snare', 'sd, rim', .3), ('clap', 'cp', .3), ('metal', 'hh, oh, cr, rd', .3), ('fm2', 'FM, two sines', .5), ('fm3', 'FM, three sines', .5)):
    p = np.array(feat(f+'_r'))@c/PCT; s = f'  {n:18}{feat(f+"_r")}  loop {p:4.1f}  voice at 2x {p+o:4.1f}'
    if f[0] != 'f' or f == 'f': s += f'  at 1x {(p+o)/2:4.1f}'
    else: s += f'  with filter C {p+o+4.4:4.1f}'
    print(s)
print('--- new loops')
for f, o in (('filtc_avg', 'filtc_d'), ('filtb_avg', 'filtb_d'), ('fuzz_avg', 'fuzz2_d'), ('dist_avg', 'dist')):
    try: a, b = (np.array(feat(g))@c/PCT for g in (f, o)); print(f'{f:10}{feat(f)} {a:4.1f} %   {o:8}{feat(o)} {b:4.1f} %   difference {a-b:+.1f}')
    except (StopIteration, KeyError): print('missing', f, o)
