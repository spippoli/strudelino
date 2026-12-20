"""PROTOTYPE. The averaged clips inside the whole mix: aliasing, and how far the tone moved from what the user chose. Run: uv run --with numpy python check.py"""
from lib import *
build(); N = (33, 45, 57, 64, 69, 76, 81, 88, 93)
def row(n, **f): print(f'{n:34}', *('%4.0f/%-4.0f' % (wrong(tone(k, 0, **f), k), wrong(tone(k, 1, **f), k)) for k in N))
print('wrong energy, dB, before/after at note', *N)
for d in (.55, 1.76, 5.5): row(f'C 9 kHz drive {d}', drv=d)
row('C 2 kHz res .84', cut=2000, res=.84); row('C 4 kHz res .84 drive 5.5', cut=4000, res=.84, drv=5.5)
for d in (.4, 1.28, 4): row(f'B 9 kHz drive {d}', filt=1, drv=d)
for d in (1, 2, 3): row(f'C 4 kHz, distort {d}', cut=4000, dist=d)
row('C 4 kHz, fuzz', cut=4000, fuzz=2, fgain=1.31, low=.216, tone=.3706)
row('square 9 kHz', osc='square'); row('super 9 kHz (all detuned)', osc='saws')
print('\ntone: dB change of harmonics 1 2 3 4 6 8 12 16 24, level matched; then level change')
for n, k, f in (('C 1 kHz res .84 d .55', 33, dict(cut=1000, res=.84, drv=.55)), ('C 1 kHz res .5 d 1.76', 45, dict(cut=1000)), ('C 4 kHz res .45 d 1.76', 57, dict(cut=4000, res=.45)), ('C 1 kHz res .5 d 5.5', 41, dict(cut=1000, drv=5.5)), ('C 3 kHz res .9 d 1.76', 45, dict(cut=3000, res=.9)),
        ('B 1 kHz res .84 d 1.28', 33, dict(cut=1000, res=.84, filt=1, drv=1.28)), ('fuzz bass', 33, dict(cut=1000, fuzz=2, fgain=1.31, low=.216, tone=.3706)), ('fuzz lead', 57, dict(cut=4000, fuzz=2, fgain=1.31, low=.23, tone=.324)), ('distort 2', 57, dict(cut=4000, dist=2))):
    a, b = tone(k, 0, **f), tone(k, 1, **f); d = harm(b, k)-harm(a, k); l = 10*np.log10((10**(harm(b, k)/10)).sum()/(10**(harm(a, k)/10)).sum())
    print(f'{n:26}', *('%5.1f' % (d[i-1]-l) for i in (1, 2, 3, 4, 6, 8, 12, 16, 24)), '   %5.1f' % l)
print('\nlevel of distort 0 .5 1 1.5 2 2.5 3, dB, before then after')
for a in (0, 1): print(*('%5.1f' % (20*np.log10(tone(57, a, cut=4000, dist=d).std())) for d in (0, .5, 1, 1.5, 2, 2.5, 3)))
