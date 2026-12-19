"""PROTOTYPE, throwaway. Second round: sources for the stab and the lead, and C with distort on the punk bass.
Run: uv run --with numpy python build2.py"""
import base64, itertools, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs('out2', exist_ok=True)
subprocess.run('gcc -O2 -fsingle-precision-constant -o render render.c -lm', shell=True, check=True)
FS = 44117.6
PATS = ['techno-line', 'techno-stab', 'trance-chords', 'garage-bass', 'punk-bass', 'punk-lead']

def run(*a):
    out = f"out2/{'_'.join(map(str, a))}.f32"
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
    open(f'out2/{key}.js', 'w').write(f'A["{key}"]="{base64.b64encode(flac).decode()}"')

BASS = [(0, 1, 0), (2, 0, .7), (2, 0, 1.5), (2, 1, 0), (2, 1, .7)]  # filter, saturation, distort
jobs = [(f'{p}{s}{f}{d}', (p, s, f, d, 0)) for p in (1, 5) for s in range(5) for f in (2, 1) for d in range(3)]
jobs += [(f'4{i}00', (4, 0, f, d, x)) for i, (f, d, x) in enumerate(BASS)]
def job(j):
    y = finish(run('play2', *j[1], 2), -23); emit(j[0], y); return abs(y).max()
with ThreadPoolExecutor() as ex: peaks = list(ex.map(job, jobs))
print('highest peak %.2f' % max(peaks), 'files', len(jobs))
for p in (1, 4, 5): emit(f'd{p}', finish(run('drums', p), -21))
open('out2/index.html', 'w').write(open('page2.html').read())
