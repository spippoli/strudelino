"""PROTOTYPE, throwaway. Renders everything, matches loudness, measures, writes out/index.html.
Run: uv run --with numpy python build.py"""
import base64, itertools, json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
os.chdir(os.path.dirname(os.path.abspath(__file__))); os.makedirs('out', exist_ok=True)
subprocess.run('gcc -O2 -fsingle-precision-constant -o render render.c -lm', shell=True, check=True)
FS = 44117.6
PATS = ['techno-line', 'techno-stab', 'trance-chords', 'garage-bass', 'punk-bass', 'punk-lead']

def run(*a):
    out = f"out/{'_'.join(map(str, a))}.f32"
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
    open(f'out/{key}.js', 'w').write(f'A["{key}"]="{base64.b64encode(flac).decode()}"')

def job(a):
    p, f, d, o = a; y = finish(run('play', p, f, d, o, 2), -23); emit(f'{p}{f}{d}{o}', y); return abs(y).max()

combos = list(itertools.product(range(6), range(4), range(3), range(2)))
with ThreadPoolExecutor() as ex: peaks = list(ex.map(job, combos))
print('highest peak after loudness matching: %.2f' % max(peaks), [c for c, p in zip(combos, peaks) if p > 1])
for p in range(6): emit(f'd{p}', finish(run('drums', p), -21))

# ---- measurements ----
def spectrum(x):
    x = x[:, 0]; n = 32768; s = x[len(x) // 2 - n // 2:][:n]
    w = np.kaiser(n, 18); return abs(np.fft.rfft(s * w)) ** 2, np.fft.rfftfreq(n, 1 / FS)
def inharmonic(x, f0, kw=True):
    P, f = spectrum(x); P = P * (kweight(f) ** 2 if kw else 1)
    k = np.round(f / f0); near = abs(f - k * f0) < 12
    return 10 * np.log10(P[~near & (f > 25)].sum() / P[near & (k > 0)].sum() + 1e-20)
F = 'ABCD'; res = {'alias': {}, 'zip': {}, 'noise': {}}
for note in (76, 88, 96):
    f0 = 440 * 2 ** ((note - 69) / 12)
    for f, d, os_ in itertools.product(range(4), range(3), (1, 2, 4)):
        res['alias'][f'{note} {F[f]}{d} {os_}x'] = inharmonic(run('tone', 0, f, d, os_, note, 9000, .5, 2, 1.8), f0)
for f in range(4):
    ref = run('zip', f, 0, 0)[2000:, 0]
    for ms in (0, 2, 5, 10, 20):
        y = run('zip', f, 1, ms)[2000:, 0]; fr = np.fft.rfftfreq(len(y), 1 / FS); hp = fr > 2000
        e = lambda s: (abs(np.fft.rfft(s * np.hanning(len(s))))[hp] ** 2).sum()
        tot = (abs(np.fft.rfft(ref * np.hanning(len(ref)))) ** 2).sum()
        res['zip'][f'{F[f]} {ms}ms'] = 10 * np.log10(e(y) / tot); res['zip'][f'{F[f]} no steps'] = 10 * np.log10(e(ref) / tot)
    res['noise'][F[f]] = inharmonic(run('tone', 6, f, 0, 2, 45, 200, .5, 2, 1.8), 110.)
json.dump(res, open('out/metrics.json', 'w'), indent=1)
open('out/index.html', 'w').write(open('page.html').read())
for note in (76, 88, 96):
    print(f'inharmonic energy dB, saw note {note}, cutoff 9 kHz   1x / 2x / 4x')
    for f, d in itertools.product(range(4), range(3)): print('  ', F[f], 'drive', d, *('%7.1f' % res['alias'][f'{note} {F[f]}{d} {o}x'] for o in (1, 2, 4)))
for k in ('zip', 'noise'): print(k, {a: round(float(b), 1) for a, b in res[k].items()})
