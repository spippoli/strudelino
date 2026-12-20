"""PROTOTYPE. Host only: levels, DC, clicks, tails and aliasing of every sound. python check.py HOST"""
import sys, subprocess, tempfile, os, numpy as np
import loops
FS = 44117.647
def render(host, ev, secs):
    ev = sorted(enumerate(ev), key=lambda e: (e[1][0], e[0])); p = tempfile.mktemp('.f32')
    txt = ''.join(f'{t:.5f} {s} {a} {b}\n' for _, (t, s, a, b) in ev)+f'{secs:.5f} end\n'
    subprocess.run([host, p], input=txt, text=True, check=True); x = np.fromfile(p, 'f4').reshape(-1, 2).astype(float); os.remove(p)
    assert np.isfinite(x).all(); return x
kw = lambda f: (f**2/(f**2+38.**2))*(1+.585*f**2/(f**2+1500.**2))
def loud(x):
    f = np.fft.rfftfreq(len(x), 1/FS); w = np.fft.irfft(np.fft.rfft(x, axis=0)*kw(f)[:, None], len(x), axis=0); return -.691+10*np.log10((w**2).mean(0).sum()+1e-12)
db = lambda v: 20*np.log10(max(v, 1e-9))
def hits(h):
    print('one hit at full velocity. end: the level in the last 2 ms before it is switched off, dB below the peak')
    print('kit    sound  peak   DC/peak  to -40 dB  ends     end  centroid  | 1x: peak, centroid')
    for k in loops.KITS:
        for s in loops.SOUNDS:
            r = []
            for o in (2, 1):
                x = render(h, loops.head(k, o)+[(.05, 0x99, loops.GM[s], 127)], 4.)[:, 0]; pk = abs(x).max(); on = np.where(abs(x) > pk*1e-5)[0]; a = on[0]
                env = np.array([abs(x[i:i+441]).max() for i in range(a, len(x)-441, 441)]); t40 = np.where(env > pk*.01)[0][-1]*.01
                L = np.where(abs(x) > 1e-5)[0][-1]; click = abs(x[max(a, L-88):L+1]).max()
                f = np.fft.rfftfreq(16384, 1/FS); P = abs(np.fft.rfft(x[a:a+16384]))**2; r.append((pk, x[a:L].mean()/pk, t40, (L-a)/FS, db(click/pk), (P*f).sum()/P.sum()))
            a, b = r; print(f'{k:7}{s:5} {a[0]:5.2f}  {a[1]*100:6.2f} %  {a[2]*1000:5.0f} ms {a[3]*1000:6.0f} ms {a[4]:6.1f} {a[5]:7.0f} Hz | {b[0]:5.2f} {b[5]:6.0f} Hz')
def cuts(h):
    print('\nclicks when a sound is cut short: energy above 3 kHz in the 10 ms after the cut, against the cut sound in the 10 ms before, dB')
    def hi(x, a): w = x[a:a+441]*np.hanning(441); P = abs(np.fft.rfft(w, 4096))**2; f = np.fft.rfftfreq(4096, 1/FS); return P[f > 3000].sum(), P.sum()
    for n, ev, t in (('bd over a ringing bd', [(.05, 0x99, 36, 127), (.15, 0x99, 36, 1)], .15), ('lt over a ringing lt', [(.05, 0x99, 45, 127), (.12, 0x99, 45, 1)], .12),
                     ('FM note off, no filter', [(0, 0xC1, 0, 0), loops.cc(47, 0), (.05, 0x91, 33, 127), (.4, 0x81, 33, 0)], .4), ('FM note on, no filter', [(0, 0xC1, 0, 0), loops.cc(47, 0), (.05, 0x91, 33, 127)], .05)):
        x = render(h, loops.head()+ev, .8)[:, 0]; a = int(np.ceil(t*FS/256)*256); print(f'  {n:26}{10*np.log10(hi(x, a)[0]/max(hi(x, a-460)[1], hi(x, a+200)[1])):6.1f}')
def bessel(h):
    """a steady FM tone against theory: Strudel's oscillators give sidebands at f + k fmh f with levels J_k(fm).
    The part at 0 Hz is left out: with a whole fmh Strudel has one too, and the Part's DC blocker removes it here"""
    from scipy.special import jv
    print('\nFM against theory, steady, no filter: largest sideband error above -50 dB')
    for note, I, R in ((45, 2, 1), (57, 4, 2), (57, 6, 3.5), (69, 1, 1.5)):
        x = render(h, loops.head()+[loops.cc(47, I*8), loops.cc(48, R*8), (.0, 0x91, note, 127)], 3.)[:, 0]
        n = 65536; y = x[60000:60000+n]*np.blackman(n); X = np.fft.rfft(y); f0 = 440*2**((note-69)/12); fm = f0*R
        # Web Audio's own order: the carrier's frequency is moved by a sine that starts at 0, so the phase moves by -cos
        t = np.arange(200000)/FS; ph = np.cumsum(2*np.pi*(f0+I*fm*np.sin(2*np.pi*fm*t))/FS); z = np.sin(ph)[60000:60000+n]*np.blackman(n); Z = np.fft.rfft(z)
        g = abs(X).max()/abs(Z).max(); m = [int(round(abs(f0+k*fm)*n/FS)) for k in range(-40, 41) if abs(f0+k*fm) < 18000]
        pk = lambda A, i: abs(A[max(0, i-2):i+3]).max()
        e = [db(pk(X, i)/g/pk(Z, i)) for i in m if i > 8 and pk(Z, i) > abs(Z).max()*10**-2.5]; print(f'  note {note} fm {I} fmh {R}: {max(map(abs, e)):.2f} dB over {len(e)} partials')
def alias(h):
    print('\naliasing of pitched sounds: energy off the harmonics, weighted for hearing, dB below the harmonics (floor proposed: -55)')
    def run(note, I, R, filt, over=2, ops=2):
        x = render(h, loops.head()+[loops.cc(47, I*8), loops.cc(48, R*8), loops.cc(45, filt), loops.cc(46, ops), (0, 0x91, note, 127)], 3.)[:, 0]
        n = 65536; P = abs(np.fft.rfft(x[60000:60000+n]*np.kaiser(n, 18)))**2; f = np.fft.rfftfreq(n, 1/FS); P = P*kw(f)**2
        f0 = 440*2**((note-69)/12)*(.5 if R % 1 else 1); k = np.round(f/f0); near = abs(f-k*f0) < 6; return 10*np.log10(P[~near & (f > 25)].sum()/P[near & (k > 0)].sum())
    def web(note, I, R):                                 # Strudel itself: the same oscillators at 48 kHz, nothing oversampled
        n = 65536; f0 = 440*2**((note-69)/12); t = np.arange(n+9000)/48000; z = np.sin(np.cumsum(2*np.pi*(f0+I*f0*R*np.sin(2*np.pi*f0*R*t))/48000))[9000:]
        P = abs(np.fft.rfft(z*np.kaiser(n, 18)))**2; f = np.fft.rfftfreq(n, 1/48000); P = P*kw(f)**2; f0 *= .5 if R % 1 else 1; k = np.round(f/f0); near = abs(f-k*f0) < 6
        return 10*np.log10(P[~near & (f > 25)].sum()/P[near & (k > 0)].sum())
    print('  fm  fmh  filter C |' + ''.join(f' note {n}' for n in (45, 57, 69, 81, 93)))
    for I, R in ((1, 1), (4, 1), (8, 1), (4, 3.5), (8, 2), (8, 7)):
        print(f'  {I:2} {R:4} Strudel    |' + ''.join(f'{web(n, I, R):8.0f}' for n in (45, 57, 69, 81, 93)))
        for filt in (0, 1): print(f'  {I:2} {R:4}   {"on " if filt else "off"}     |' + ''.join(f'{run(n, I, R, filt):8.0f}' for n in (45, 57, 69, 81, 93)))
def metal(h):
    """the squares of the metal sounds without the noise cannot be told from aliasing by position: compare with a band-limited sum"""
    M = np.array([317., 431, 563, 618, 827, 1061])
    print('\nmetal sounds: folded energy above 5 kHz against the wanted partials (from the Fourier series, no noise, before the filter)')
    for o in (1, 2, 4):
        F = FS*o; N = 1 << 18; t = np.arange(N*1)/F; rng = np.random.default_rng(1); ph = rng.uniform(0, 1, 6)
        x = sum(np.where((m*t+p) % 1 >= .5, 1., -1.) for m, p in zip(M, ph)); n = np.arange(1, 3000, 2)
        y = sum((-4/np.pi/k)*np.sin(2*np.pi*k*(m*t+p)) for m, p in zip(M, ph) for k in n if k*m < min(20000, F/2)); w = np.hanning(N); f = np.fft.rfftfreq(N, 1/F); b = (f > 5000) & (f < 18000)
        X, Y = np.fft.rfft(x*w), np.fft.rfft(y*w); print(f'  {o}x: {10*np.log10((abs(X-Y)[b]**2).sum()/(abs(Y)[b]**2).sum()):.1f} dB')
def mixes(h):
    print('\nloops: peak, DC, loudness of the whole and of its Parts')
    for n in loops.LOOPS:
        s, ev, L = loops.loop(n); e = s+loops.rep(ev, L, 2); x = render(h, e, 2*L); x = x[int(L*FS):]; p = []
        for lv in ((0, 0, 64), (64, 0, 0), (0, 64, 0)):
            q = [(t, a, b, (round(c*lv[b-50]/64) if a == 0xB0 and 50 <= b <= 52 else c)) for t, a, b, c in e]; p.append(loud(render(h, q, 2*L)[int(L*FS):]))
        print(f'  {n:14} peak {abs(x).max():.2f} DC {abs(x.mean(0)).max():.5f} {loud(x):6.1f} LUFS | drums {p[0]:6.1f} synth {p[1]:6.1f} FM {p[2]:6.1f}')
    for n in loops.FMP:
        s, ev, L = loops.fmsolo(n); x = render(h, s+loops.rep(ev, L, 2), 2*L)[int(L*FS):]; print(f'  FM {n:11} peak {abs(x).max():.2f} DC {abs(x.mean(0)).max():.5f} {loud(x):6.1f} LUFS')
def balance(h):
    print('\neach sound alone inside its loop, LU against all the drums')
    for k in loops.KITS:
        ev, L = loops.drums(k); a = loud(render(h, loops.head(k)+loops.rep(ev, L, 2), 2*L)); o = []
        for s in loops.DRUMS[k][3]: e, _ = loops.drums(k, [s]); o.append(f'{s} {loud(render(h, loops.head(k)+loops.rep(e, L, 2), 2*L))-a:.1f}')
        print(f'  {k:7}', '  '.join(o))
if __name__ == '__main__':
    h = sys.argv[1]; w = sys.argv[2:] or ['hits', 'cuts', 'bessel', 'alias', 'metal', 'balance', 'mixes']
    for k in w: globals()[k](h)
