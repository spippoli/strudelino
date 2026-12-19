"""PROTOTYPE. The cheap DSP against the chosen sound prototype, on steady saws.
uv run --with numpy python compare.py HOST REF   (host: built from host.c; ref: sound-character's render)"""
import sys, os, subprocess, tempfile, numpy as np
HOST, REF = sys.argv[1:3]; FS = 44117.647
def rd(cmd, env=None):
    p = tempfile.mktemp('.f32'); subprocess.run([*map(str, cmd), p], check=True, env={**os.environ, **(env or {})})
    x = np.fromfile(p, 'f4').reshape(-1, 2)[:, 0].astype(float); os.remove(p); assert np.isfinite(x).all(); return x
kw = lambda f: (f**2 / (f**2 + 38.**2)) * (1 + 0.585 * f**2 / (f**2 + 1500.**2))
def ana(x, f0):
    n = 32768; s = x[len(x)//2 - n//2:][:n]; P = abs(np.fft.rfft(s*np.kaiser(n, 18)))**2; f = np.fft.rfftfreq(n, 1/FS)
    Q = P*kw(f)**2; k = np.round(f/f0); near = abs(f-k*f0) < 12
    inh = 10*np.log10(Q[~near & (f > 25)].sum()/Q[near & (k > 0)].sum())
    h = np.array([10*np.log10(P[near & (k == i)].sum()+1e-20) for i in range(1, int(16000/f0))]); return inh, h
print('aliasing dB: prototype, cheap (polynomial), cheap (division) | harmonics above -40 dB: largest difference after level, level')
for note, cut in ((45, 1500), (64, 4000), (76, 9000), (88, 9000)):
    f0 = 440*2**((note-69)/12)
    for flt, nm, k in ((2, 'C', 1.1), (1, 'B', .8)):
        for d, D in enumerate((.5, 1.6, 5.)):
            a, ha = ana(rd((REF, 'tone', 0, flt, d, 2, note, cut, .5, 2, 1.8)), f0)
            r = [ana(rd((HOST, 'tone', 0, 0, int(flt == 1), k*D, 0, note, cut, .5, 2), {'KERN': q}), f0) for q in '12']
            m = ha > ha.max()-40; df = r[0][1][m]-ha[m]; lv = np.median(df)
            print(f'{nm} drive {d} note {note}  {a:6.1f} {r[0][0]:6.1f} {r[1][0]:6.1f} | {abs(df-lv).max():5.2f} dB  {lv:5.2f} dB')
print('heavy fuzz: prototype 2x, 4x | cheap 2x, 4x')
for note, cut in ((33, 1500), (45, 1500), (52, 4000), (64, 4000), (76, 4000)):
    f0 = 440*2**((note-69)/12)
    a = [ana(rd((REF, 'tone', 0, 2, 1, o, note, cut, .5, 3, 2.9, 2)), f0)[0] for o in (2, 4)]
    b = [ana(rd((HOST, 'tone', 0, 0, 0, 1.76, o, note, cut, .5, 3)), f0)[0] for o in (2, 4)]
    print(f'note {note}', *('%6.1f' % v for v in a), '|', *('%6.1f' % v for v in b))
