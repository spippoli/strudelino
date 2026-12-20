"""PROTOTYPE. The old fuzz against the averaged ones behind the old filter, on the punk bass. Run: uv run --with numpy --with scipy python fuzz.py"""
from bass import *; import page
V = {'old': dict(avg=0), 'one clip': {}, 'two clips, same numbers': dict(fzv=2), 'two clips, steeper': dict(fzv=2, fzk=.5, fzb=.4375, fzo=.4009, fz2=2.8)}
def tune(g):
    ev, L = page.seq(0, 'punkbass'); return page.loopit([*[(0., f'glob {k} {v}') for k, v in g.items()], (0., 'glob still 1'), (0., 'prog 0 3')], ev, L, L)[0][:, 0]
def bands(x):
    P = abs(np.fft.rfft(x))**2; f = np.fft.rfftfreq(len(x), 1/FS); return [10*np.log10(P[(f >= a) & (f < b)].sum()) for a, b in ((30, 60), (60, 120), (120, 250), (250, 500), (500, 1000), (1000, 2000), (2000, 4000), (4000, 8000), (8000, 16000))]
o = tune({}|V['old']); bo = np.array(bands(o))
print('bands from 30 60 120 250 500 1k 2k 4k 8k Hz, dB against the old one')
for n, g in V.items():
    y = tune(g); e = d(g)[:3]
    print(f'{n:26}', *('%5.1f' % a for a in np.array(bands(y))-bo), '| level %.1f crest %.1f dB' % (20*np.log10(y.std()/o.std()), 20*np.log10(abs(y).max()/y.std())), '| tone off %.2f' % rms(e, w[:3]), '| wrong energy', *('%.0f' % wrong(x(k, 1, dict(cut=c, res=.55)|FZ, g), k) for k, c in ((28, 700), (28, 1900), (40, 1900), (45, 4000), (69, 4000), (88, 4000))))
