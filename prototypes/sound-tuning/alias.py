"""PROTOTYPE. Aliasing of filter C and of the fuzz, for several ways of clipping. Run: uv run --with numpy python alias.py"""
import subprocess, numpy as np, os, sys
W = os.path.abspath('../../.work-sound-tuning'); FS = 44117.647
subprocess.run(['gcc', '-O2', '-fsingle-precision-constant', '-o', W+'/alias', 'alias.c', '-lm'], check=True)
def kw(f): return (f**2/(f**2+38.**2))*(1+.585*f**2/(f**2+1500.**2))
def run(V, F, os_, note, cut, res=.5, drv=1.76):
    subprocess.run([W+'/alias', *map(str, (V, F, os_, note, cut, res, drv)), W+'/a.f32'], check=True)
    return np.fromfile(W+'/a.f32', '<f4').astype(float)
def wrong(x, os_, note, top=16000.):
    """energy off the harmonics against energy on them, weighted for hearing, 25 Hz to top, after ideal down-sampling"""
    n = 32768*os_; s = x[-n-1000:][:n]*np.kaiser(n, 18); P = abs(np.fft.rfft(s))**2; f = np.fft.rfftfreq(n, 1/FS/os_)
    P = P[f < FS/2]; f = f[f < FS/2]; P *= kw(f)**2; f0 = 440*2**((note-69)/12); k = np.round(f/f0); near = abs(f-k*f0) < 12
    return 10*np.log10(P[~near & (f > 25) & (f < top)].sum()/P[near & (k > 0)].sum()+1e-20)
def table(name, rows, notes, f):
    print(f'\n{name:46}', *(f'{n:>6}' for n in notes))
    for r, a in rows: print(f'{r:46}', *('%6.0f' % f(*a, n) for n in notes))
if __name__ == '__main__':
    N = (45, 57, 64, 69, 76, 81, 88, 93, 100)
    for drv in (.55, 1.76, 5.5):
        table(f'filter C, cutoff 9 kHz, drive {drv}, no fuzz', [('now 2x', (0, 2)), ('now 4x', (0, 4)), ('output averaged', (1, 2)), ('loop averaged', (2, 2)), ('both averaged', (3, 2)), ('rounding 5.5k', (4, 2)), ('rounding 5.5k, output avg', (5, 2)), ('no output clip', (16, 2))],
              N, lambda V, o, n: wrong(run(V, 0, o, n, 9000, .5, drv), o, n))
    table('fuzz, cutoff 4 kHz', [('now 2x', (0, 1, 2)), ('now 4x', (0, 1, 4)), ('averaged 2x', (0, 2, 2)), ('averaged 2x, output averaged', (1, 2, 2)), ('averaged 4x', (0, 2, 4))], N, lambda V, F, o, n: wrong(run(V, F, o, n, 4000), o, n))
