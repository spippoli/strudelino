"""PROTOTYPE, throwaway. Third round: four ways to hit harder.
Run: uv run --with numpy python build3.py"""
import base64, itertools, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs('out3', exist_ok=True)
subprocess.run('gcc -O2 -fsingle-precision-constant -o render render.c -lm', shell=True, check=True)
FS = 44117.6
PATS = ['techno-line', 'techno-stab', 'trance-chords', 'garage-bass', 'punk-bass', 'punk-lead']

def run(*a):
    out = f"out3/{'_'.join(map(str, a))}.f32"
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
    open(f'out3/{key}.js', 'w').write(f'A["{key}"]="{base64.b64encode(flac).decode()}"')

PAT = {1: (0, 2, 4), 5: (0, 2, 3), 4: (0,)}
jobs = [(p, s, v) for p in PAT for s in PAT[p] for v in range(6)]
def job(j):
    p, s, v = j; y = finish(run('play2', p, s, 2, 1, 0, 2, v), -19); emit(f'{p}{s}{v}', y)
    m = y.mean(1); f = np.fft.rfftfreq(len(m), 1 / FS); P = abs(np.fft.rfft(m)) ** 2
    e = np.sqrt(np.convolve(m ** 2, np.ones(220) / 220, 'same'))
    return abs(y).max(), (f * P).sum() / P.sum(), 10 * np.log10(P[f > 2000].sum() / P.sum()), 20 * np.log10(e.max() / np.sqrt((m ** 2).mean()))
with ThreadPoolExecutor() as ex: r = list(ex.map(job, jobs))
print('pattern source version | peak, centroid Hz, energy over 2 kHz dB, loudest 5 ms over average dB')
for j, x in zip(jobs, r): print(*j, '| %.2f %5.0f %6.1f %5.1f' % x)
for p in PAT: emit(f'd{p}', finish(run("drums", p), -19))
open('out3/index.html', 'w').write(open('page3.html').read())
