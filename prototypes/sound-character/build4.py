"""PROTOTYPE, throwaway. Fourth round: fuzz on the basses, rebuilt stabs and leads.
Run: uv run --with numpy python build4.py"""
import base64, itertools, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs('out4', exist_ok=True)
subprocess.run('gcc -O2 -fsingle-precision-constant -o render render.c -lm', shell=True, check=True)
FS = 44117.6
PATS = ['techno-line', 'techno-stab', 'trance-chords', 'garage-bass', 'punk-bass', 'punk-lead']

def run(*a):
    out = f"out4/{'_'.join(map(str, a))}.f32"
    subprocess.run(['./render', *map(str, a), out], check=True)
    x = np.fromfile(out, 'f4').reshape(-1, 2).astype(float); os.remove(out)
    assert np.isfinite(x).all(), a
    return x

def kweight(f):  # approximate BS.1770 weighting, as a magnitude curve
    return (f**2 / (f**2 + 38.**2)) * (1 + 0.585 * f**2 / (f**2 + 1500.**2))

def finish(x, lufs):  # circular, so the loop stays seamless
    f = np.fft.rfftfreq(len(x), 1 / FS); X = np.fft.rfft(x, axis=0) * (f**2 / (f**2 + 12.**2))[:, None]
    y = np.fft.irfft(X, len(x), axis=0); w = np.fft.irfft(X * kweight(f)[:, None], len(x), axis=0)
    L = -0.691 + 10 * np.log10((w**2).mean(0).sum())
    y *= 10 ** ((lufs - L) / 20)
    return y

def emit(key, y):
    raw = (np.clip(y, -1, 1) * 32767 + np.random.uniform(-.5, .5, y.shape)).round().clip(-32768, 32767).astype('<i2').tobytes()
    flac = subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', '44100', '-ac', '2', '-i', '-', '-f', 'flac', '-'],
                          input=raw, capture_output=True, check=True).stdout
    open(f'out4/{key}.js', 'w').write(f'A["{key}"]="{base64.b64encode(flac).decode()}"')

jobs = [(p, q, 0) for p in (4, 3, 0) for q in range(5)] + [(p, q, s) for p in (1, 5) for q in range(5) for s in (0, 1)]
def job(j):
    y = finish(run('play4', *j), -19); emit(''.join(map(str, j)), y); m = y.mean(1)
    f = np.fft.rfftfreq(len(m), 1 / FS); P = abs(np.fft.rfft(m)) ** 2; db = lambda k: 10 * np.log10(P[k].sum() / P.sum())
    return abs(y).max(), db(f < 120), db((f > 300) & (f < 2000)), db(f > 2000)
with ThreadPoolExecutor() as ex: r = list(ex.map(job, jobs))
print('pattern recipe space | peak, below 120 Hz dB, 300-2000 Hz dB, above 2 kHz dB')
for j, x in zip(jobs, r): print(*j, '| %.2f %6.1f %6.1f %6.1f' % x)
for p in (0, 1, 3, 4, 5): emit(f'd{p}', finish(run("drums", p), -19))
open('out4/index.html', 'w').write(open('page4.html').read())
