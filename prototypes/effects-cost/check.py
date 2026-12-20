"""PROTOTYPE. check.py HOST: are the effects right? Filters against theory, distortion aliasing, the 16-bit tails, ducking, limiter, one core against two."""
import sys, numpy as np, tempfile, os
import songs
from songs import cc, hz
host = sys.argv[1]; T = tempfile.mkdtemp(); FS = 44117.647
def run(st, ev, end, two=False):
    songs.render(host, T+'/a', st, ev, end, two); return np.fromfile(T+'/a', '<f4').reshape(-1, 2).astype(float)
def spec(x):
    x = x[8192:8192+65536]; return 20*np.log10(abs(np.fft.rfft(x*np.blackman(len(x))))/len(x)*4.76+1e-12)
base = [cc(15, 120, 0), cc(15, 17, 0), cc(15, 26, 0), (0., 0xC0, 9, 0), cc(0, 21, 0), cc(0, 22, 2), cc(0, 7, 64)]
note = lambda n: [(0.01, 0x90, n, 127)]
f0 = lambda n: 440*2**((n-69)/12)
a = spec(run(base, note(45), 2)[:, 0]); f = np.arange(len(a))*FS/65536
def at(s, hz_): i = int(hz_*65536/FS); return s[max(0, i-40):i+40].max()
for name, c, fc, th in (('hpf', 12, 1000., lambda r: -10*np.log10(1+r**-4)), ('bpf', 13, 1000., lambda r: -10*np.log10(1+(r-1/r)**2))):
    b = spec(run([*base, cc(0, c, hz(fc))], note(45), 2)[:, 0]); real = 20*2**(hz(fc)/12.8)
    print(name, f'{real:.0f} Hz: dB off theory at harmonics', [round(at(b, 110*k)-at(a, 110*k)-th(110*k/real), 1) for k in (1, 2, 5, 9, 18, 36, 72)])
def alias(st, n):
    os.environ['STILL'] = '1'; s = spec(run(st, note(n), 2)[:, 0]); del os.environ['STILL']; g = f0(n); ok = np.zeros(len(s), bool)
    for k in range(1, int(20000/g*1.03)+1): ok |= abs(f-k*g) < 12
    band = (f > 60) & (f < 16000); return s[band & ~ok].max()-s[band].max()
print('distort, loudest wrong partial, dB below the strongest (the rest of the voice alone in brackets)')
for n in (45, 57, 69, 76, 88):
    sb = [*base[:4], cc(0, 21, 0), cc(0, 22, 0), cc(0, 74, 90)]
    print(f'  note {n}:', ' '.join(f'd={d}: {alias([*sb, cc(0, 14, d*16)], n):.0f}' for d in (1, 2, 3)), f'({alias(sb, n):.0f})')
st = [*base[:2], cc(15, 26, 1), cc(15, 15, 127), (0., 0xC0, 9, 0), cc(0, 22, 2), cc(0, 94, 90), cc(0, 91, 90)]
x = run(st, [(0.01, 0x90, 60, 127), (0.1, 0x80, 60, 0)], 30)
print('tails, dB RMS each 3 s:', [round(20*np.log10(x[int(i*FS):int((i+1)*FS)].std()+1e-9)) for i in range(0, 30, 3)], '; delay peaks (s, side):', [(round((i := int(k*FS*1.0+.005*FS)+int(abs(x[int(k*FS):int((k+.2)*FS)]).max(1).argmax()))/FS, 2), 'LR'[int(x[int(k*FS):int((k+.2)*FS), 1].std() > x[int(k*FS):int((k+.2)*FS), 0].std())]) for k in (1, 2, 3)])
st, ev, L = songs.song('worst'); a, b = run(st, ev, L), run(st, ev, L, True)
print(f'worst song: two cores against one, largest difference {abs(a-b).max():.1e}; limiter peak {abs(a).max():.4f} of 1.35')
