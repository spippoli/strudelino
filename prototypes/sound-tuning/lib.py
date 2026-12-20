"""PROTOTYPE. Building and driving host.c, and the measurements."""
import os, subprocess, tempfile, numpy as np
H = os.path.dirname(os.path.abspath(__file__)); W = os.path.abspath(H+'/../../.work-sound-tuning'); FS = 44117.647
BASE = os.environ.get('BASE', H+'/../../.work-usb-proto/fm1-base')
def build():
    os.makedirs(W, exist_ok=True)
    subprocess.run(['gcc', '-O2', '-ffp-contract=off', f'-I{BASE}/include', H+'/host.c', '-o', W+'/host', '-lm'], check=True, stderr=subprocess.DEVNULL)
def play(ev, end):
    """ev: (seconds, command). Returns samples, (top cost in % of a core, notes, held notes cut)"""
    ev = sorted(ev, key=lambda e: (e[0], not e[1].startswith('off')) if e[0] > 0 else (0, -1)); fd, p = tempfile.mkstemp(dir=W); os.close(fd)
    r = subprocess.run([W+'/host', p], input=''.join(f'{t:.6f} {c}\n' for t, c in ev)+f'{end:.6f} end\n', text=True, capture_output=True, check=True)
    x = np.fromfile(p, '<f4').reshape(-1, 2).astype(float); os.remove(p); assert np.isfinite(x).all(); a = list(map(int, r.stdout.split())); return x, (a[0]/10, *a[1:])
def patch(k, osc, **f): return [(0., f'osc {k} {osc}')]+[(0., f'set {k} {n} {v}') for n, v in f.items()]
def kw(f): return (f**2/(f**2+38.**2))*(1+.585*f**2/(f**2+1500.**2))
def split(x, note):
    n = 65536; s = x[-n-2000:][:n]*np.kaiser(n, 18); P = abs(np.fft.rfft(s))**2; f = np.fft.rfftfreq(n, 1/FS); P = P*kw(f)**2; f0 = 440*2**((note-69)/12)
    k = np.round(f/f0); near = abs(f-k*f0) < 12; return P, f, near, k
def wrong(x, note, top=16000.):
    P, f, near, k = split(x, note); return 10*np.log10(P[~near & (f > 25) & (f < top)].sum()/P[near & (k > 0)].sum()+1e-20)
def harm(x, note, n=24):
    P, f, near, k = split(x, note); return np.array([10*np.log10(P[near & (k == i)].sum()+1e-20) for i in range(1, n+1)])
STILL = [(0., 'glob still 1'), (0., 'glob lim 0')]
def tone(note, avg, osc='saw', **f):
    p = dict(cut=9000, res=.5, env=0, fdec=1, a=.002, d=1, s=1, r=.05, drv=1.76, sub=0, gain=1)|f
    return play([*STILL, (0., f'glob avg {avg}'), *patch(0, osc, **p), (0.01, f'on 0 {note} 1')], 3)[0][:, 0]
