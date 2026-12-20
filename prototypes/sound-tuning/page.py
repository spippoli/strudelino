"""PROTOTYPE. Renders the listening page. Run: uv run --with numpy python page.py, then open ../../.work-sound-tuning/page/index.html"""
import base64, json, random, sys
from concurrent.futures import ThreadPoolExecutor
from lib import *; from sounds import *
sys.path.append(H+'/../drum-fm-cost'); import loops; from patterns import events
OUT = W+'/page'; os.makedirs(OUT, exist_ok=True); build()
PROG = {'line': 0, 'linefuzz': 1, 'garage': 2, 'punkbass': 3}; GM = {v: i for i, v in enumerate((36, 38, 42, 46, 39, 37, 45, 47, 50, 49, 51))}
def seq(part, pat, s=None):
    ev, L = events(pat); return [(t, {'cut': f'cut {part} {a:.3f}', 'on': f'on {part} {a} {v}', 'off': f'off {part} {a}'}[w]) for t, w, a, v in ev], L
def loopit(st, ev, l, L):
    """three passes, the third kept, its end faded into what comes before it"""
    n = round(L/l); x, c = play(st+[(t+k*l+1e-4, e) for k in range(3*n) for t, e in ev], 3*L+.05); a, m, f = round(2*L*FS), round(L*FS), 900
    y = x[a:a+m].copy(); w = np.linspace(0, 1, f)[:, None]; y[-f:] = y[-f:]*(1-w)+x[a-f:a]*w; return y, c
def loud(x, lufs):
    f = np.fft.rfftfreq(len(x), 1/FS); w = np.fft.irfft(np.fft.rfft(x, axis=0)*kw(f)[:, None], len(x), axis=0); return x*10**((lufs+.691-10*np.log10((w**2).mean(0).sum()))/20)
def emit(k, x):
    p = abs(x).max(); raw = (np.clip(x, -1, 1)*32767+np.random.uniform(-.5, .5, x.shape)).round().clip(-32768, 32767).astype('<i2').tobytes()
    d = subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', '44100', '-ac', '2', '-i', '-', '-f', 'flac', '-'], input=raw, capture_output=True, check=True).stdout
    open(f'{OUT}/{k}.js', 'w').write(f'A["{k}"]="{base64.b64encode(d).decode()}"'); return p
def sound(k, v, punch, dry):
    title, hint, kit, bass, bars, s, osc, f, notes, sp, code = v; sw = .3 if kit == 'garage' else 0; ev = []
    st = [*patch(0, osc, **f, punch=punch, dly=0 if dry else sp[0], rev=0 if dry else sp[1]), (0., f'glob dtime {sp[2]*s}'), (0., f'glob dfb {sp[3]}'), (0., f'glob rfb {sp[4]}')]
    for t, l, c, vel in notes:
        t = (t+(sw if int(t) % 2 else 0))*s
        for n in c: ev += [(t, f'on 0 {n} {vel}'), (t+l*s, f'off 0 {n}')]
    x, c = loopit(st, ev, bars*16*s, bars*16*s); y = loud(x, -20); return emit(f'{k}{punch}{int(dry)}', y), c
def backing(kit, bass, bars, s):
    d, l = loops.drums(kit); L = max(bars*16*s, l if kit != 'punk' else 0); L = bars*16*s
    ev = [(t, f'drum {GM[a]} {v/127:.3f}') for t, _, a, v in d if t < L-1e-6]; return loud(loopit([(0., f'kit {loops.KITS.index(kit)}')], ev, L, L)[0], -19), L
def bassline(bass, s, L):
    ev, l = seq(1, bass); k = s/(60/{'garage': 132, 'punkbass': 176}.get(bass, 134)/4); ev = [(t*k, e) for t, e in ev if t*k < L-1e-6]; return loud(loopit([(0., f'prog 1 {PROG[bass]}'), (0., 'set 1 fk75 75')], ev, L, L)[0], -22)
def ab(pat, avg):
    ev, L = seq(0, pat); p = {'lead': 6}.get(pat, PROG.get(pat)); return emit(f'ab_{pat}{avg}', loud(loopit([(0., f'glob avg {avg}'), (0., f'prog 0 {p}')]+([(0., 'set 0 fuzz 2')] if pat == 'lead' else []), ev, L, L)[0], -20))
if __name__ == '__main__':
    jobs = [(k, v, p, d) for g in (STABS, LEADS) for k, v in g.items() for p in (0, 1) for d in (False, True)]
    with ThreadPoolExecutor() as ex: r = list(ex.map(lambda j: sound(*j), jobs))
    for (k, v, p, d), (pk, c) in zip(jobs, r):
        if not d: print(f'{k:8} punch {p} peak {pk:.2f}  voices cost at most {c[0]:.0f} % of a core')
    for g in (STABS, LEADS):
        for k, v in g.items():
            x, L = backing(v[2], v[3], v[4], v[5]); x = x if not v[3] else x+bassline(v[3], v[5], L)[:len(x)]; print(k, 'backing peak %.2f' % emit('b_'+k, x))
    for p in ('line', 'punkbass', 'lead'): ab(p, 0); ab(p, 1)
    D = {n: [dict(k=k, t=v[0], h=v[1], c=v[10]) for k, v in g.items()] for n, g in (('stab', STABS), ('lead', LEADS))}
    open(OUT+'/index.html', 'w').write(open(H+'/page.html').read().replace('/*DATA*/', 'const D='+json.dumps(D)))
    h = open(H+'/page.html').read().replace('/*DATA*/', 'const D={}').replace("[['line','Linea techno'],['punkbass','Basso punk con fuzz'],['lead','Lead punk con fuzz']]", "[['punkbass','Basso punk con fuzz'],['line','Linea techno']]")
    a, b = h.index('<h2>2. Stab'), h.index('<h2>Risposte'); h = h[:a]+h[b:]; h = h.replace('Stab e lead, e il nuovo clipping', 'Secondo confronto: il basso punk').replace('<h2>1. ', '<h2>')
    open(OUT+'/round2.html', 'w').write(h)
