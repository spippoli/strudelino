"""PROTOTYPE. Every sound of the page, held without drift, against the proposed limits: wrong energy over the notes it may play. Supersaws are measured as one saw through the same path."""
from lib import *; from sounds import *
import sys
build(); N = (45, 57, 69, 76, 81, 88, 93)
def held(v, n, avg):
    osc, f = v[6], dict(v[7]); f.update(env=0, s=1, dly=0, rev=0, penv=0, fmenv=0, stereo=0); f['cut'] = min(9000, f['cut']*2**(v[7]['env']/2)); osc = {'super': 'saw', 'saws': 'saw', 'pulse': 'square'}.get(osc, osc)
    if osc == 'saw' and v[6] != 'saw': f['drv'] = f['drv']*1.0
    x = play([*STILL, (0., f'glob avg {avg}'), *patch(0, osc, **f), (.01, f'on 0 {n} 1')], 3)[0][:, 0]; return x
def wrong2(x, n, half): return wrong(x, n-12 if half else n)
print('sound, before/after at note', *N)
for g in (STABS, LEADS):
    for k, v in g.items(): print(f'{k:8}', *('%4.0f/%-4.0f' % tuple(wrong2(held(v, n, a), n, k == 'metal') for a in (0, 1)) for n in N))
print('\nzipper: noise above 2 kHz when the cutoff jumps every 10 ms, against a still cutoff, dB of the whole')
for name, f in (('C', {}), ('B', dict(filt=1, drv=1.28))):
    e = []
    for steps in (0, 1):
        ev = [*STILL, *patch(0, 'fm', **(dict(cut=400, res=.6, env=0, fdec=1, a=.002, d=1, s=1, r=.05, drv=.55, fmi=0, fmh=1)|f)), (.01, 'on 0 45 1')]
        if steps: ev += [(.2+i*.01, f'cut 0 {4*(1-abs((i/32)%2-1)):.3f}') for i in range(280)]
        x = play(ev, 3)[0][13000:130000, 0]; P = abs(np.fft.rfft(x*np.hanning(len(x))))**2; q = np.fft.rfftfreq(len(x), 1/FS); e.append(10*np.log10(P[q > 2000].sum()/P.sum()))
    print(name, 'still %.0f, moving %.0f' % tuple(e))
x = play([*STILL, *patch(0, 'saw', cut=1000, res=.5, env=0, fdec=1, a=.002, d=1, s=1, r=.05, drv=1.76, sub=0, gain=1), (.01, 'on 0 45 1')], 3)[0][:, 0]
P, f, near, k = split(x, 45); print('noise between the harmonics, 45, cutoff 1 kHz: %.0f dB' % wrong(x, 45))
