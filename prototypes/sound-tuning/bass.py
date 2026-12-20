"""PROTOTYPE. Why the old clipping was preferred on the punk bass (it was the filter, not the fuzz), and a loop clip that keeps its tone.
Run: uv run --with numpy --with scipy python bass.py"""
from lib import *
from scipy.optimize import minimize
build(); Z = (1,2,3,4,5,6,7,8,9,10,12,14,16,20,24); FZ = dict(fuzz=2, fgain=1.31, low=.216, tone=.3706)
CASES = [(28, 1., dict(cut=700, res=.55)|FZ), (31, 1., dict(cut=1500, res=.55)|FZ), (28, .6, dict(cut=1900, res=.55)|FZ), (33, 1., dict(cut=700, res=.84, drv=.55)), (45, 1., dict(cut=2500, res=.45)), (41, 1., dict(cut=800, res=.5, drv=5.5))]
BASE_ = dict(env=0, fdec=1, a=.001, d=1, s=1, r=.05, drv=1.76, sub=0, gain=1)
def x(note, vel, f, g): return play([*STILL, *[(0., f'glob {k} {v}') for k, v in g.items()], *patch(0, 'saw', **(BASE_|f)), (.01, f'on 0 {note} {vel}')], 2.2)[0][:, 0]
def h(g): return np.array([[harm(x(n, v, f, g), n)[i-1] for i in Z] for n, v, f in CASES])
ref = h({'avg': 0}); w = 10**((ref-ref.max(1, keepdims=True))/40)
def d(g): e = h(g)-ref; return e-(e*w).sum(1, keepdims=True)/w.sum(1, keepdims=True)
def rms(e, w=w): return np.sqrt((e**2*w).sum()/w.sum())
def show(n, g):
    e = d(g); print(f'{n:30} off by {rms(e):.2f} dB; each case', *('%.2f' % rms(e[i:i+1], w[i:i+1]) for i in range(len(CASES))), '| wrong energy C 9 kHz notes 45 69 88, drive 1.76:', *('%.0f' % wrong(x(k, 1, dict(cut=9000, res=.5), g), k) for k in (45, 69, 88)), ' 5.5:', *('%.0f' % wrong(x(k, 1, dict(cut=9000, res=.5, drv=5.5), g), k) for k in (45, 69, 88)), '| fuzz:', *('%.0f' % wrong(x(k, 1, dict(cut=4000, res=.5)|FZ, g), k) for k in (45, 69, 88)), flush=True)
if __name__ == '__main__':
    show('kept: new filter, old before fuzz', {}); show('new filter everywhere', dict(ffilt=1)); show('two curves everywhere', dict(ffilt=1, two=1)); show('old curve by Simpson', dict(ffilt=1, simp=1))
    print('fuzz at its worst, wrong energy at notes 33 45 57 69 76 88: kept / new filter everywhere')
    for dr in (.55, 1.76, 5.5):
        for cut in (2000, 4000, 9000):
            for k in (15, 75): print(f'drive {dr} cutoff {cut} fuzz x{k}:', *('%.0f/%.0f' % tuple(wrong(x(n, 1, dict(cut=cut, res=.5, drv=dr, fk75=k)|FZ, g), n) for g in ({}, dict(ffilt=1))) for n in (33, 45, 57, 69, 76, 88)))
