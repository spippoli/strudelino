"""PROTOTYPE. Drives the voice cost benchmark on the FM-1 and prints its figures. Writes nothing to flash.
python bench.py cost | full | soak SECONDS | micro | play NAME [LOOPS] [wav]"""
import sys, time, json, subprocess, threading, mido
from patterns import events, NAMES
BUDGET = 256/44117.647*1e6
class Dev:
    KEYS = 'n us max min voices part space shed xruns pct frames midi held cpu2 gave_up bad khz ms busy'.split()
    def __init__(s):
        f = lambda l: next(x for x in l if 'VOICECOST' in x)
        s.o = mido.open_output(f(mido.get_output_names())); s.r = None; s.i = mido.open_input(f(mido.get_input_names()), callback=s.got)
    def got(s, m):
        if m.type == 'sysex' and m.data[:2] == (0x7E, 0x56):
            d = m.data[2:]; s.r = [sum(d[i+k] << 7*k for k in range(5)) & 0xFFFFFFFF for i in range(0, len(d)-4, 5)]
    def cc(s, c, v): s.o.send(mido.Message('control_change', control=c, value=int(v))); time.sleep(.002)
    def prog(s, p): s.o.send(mido.Message('program_change', program=p)); time.sleep(.02)
    def read(s, wait=.35):
        time.sleep(wait); r = s.r; d = dict(zip(s.KEYS, r)); n = max(d['n'], 1)
        for k in ('us', 'voices', 'part', 'space'): d[k] = d[k]*4/24/n
        d['max'] /= 24; d['min'] /= 24; d['micro'] = r[len(s.KEYS):]; return d
    def measure(s, secs=1.0):
        time.sleep(.12); s.cc(30, 0); r = s.read(secs)
        r['dropped'] = r['held'] != s.want  # the firmware sheds every voice on overload, maybe before the figures were cleared
        return r
    def setup(s, osc=0, filt=0, st=0, fuzz=0, sat=0, space=0, kern=1, cores=0, screen=0, halves=0, voices=0):
        s.want = voices; s.prog(0); s.cc(74, 100)
        for c, v in ((21, osc), (22, filt), (23, st), (24, fuzz), (25, sat), (26, space), (27, kern), (28, cores), (29, screen), (33, halves), (20, voices)): s.cc(c, v)
OSC = ['saw', '2 saws', '3 saws', 'supersaw 7', 'pulse+saw']
def slope(d, **k):
    a = d.setup(voices=1, **k) or d.measure(); lo = a['voices']
    n = 4
    d.setup(voices=n, **k); b = d.measure()
    return (b['voices']-lo)/(n-1), a, b
def cost(d):
    out = []
    print(f'budget {BUDGET:.0f} us a block. us per voice and % of the block')
    for kern, kn in ((0, 'flash'), (1, 'RAM'), (2, 'RAM, divisions')):
        for filt in (0, 1):
            for osc, st in ((0, 0), (1, 0), (2, 0), (4, 0), (3, 0), (3, 1)):
                if kern != 1 and osc not in (0, 3): continue
                v, a, b = slope(d, osc=osc, filt=filt, st=st, kern=kern); out.append((kn, 'CB'[filt], OSC[osc], st, v))
                print(f"{kn:15} filter {'CB'[filt]} {OSC[osc]:11}{' stereo' if st else '       '} {v:7.1f} us {v/BUDGET*100:5.1f} %  shed {b['shed']} late {b['xruns']}{'  INVALID, voices dropped' if a['dropped'] or b['dropped'] else ''}", flush=True)
    d.setup(); z = d.measure(); print('no voices:', {k: round(z[k], 1) for k in ('us', 'max', 'voices', 'part')})
    for nm, k in (('fuzz 2x', dict(fuzz=2)), ('fuzz 4x', dict(fuzz=4)), ('shared saturation', dict(sat=1)), ('delay+reverb', dict(space=1)), ('halves of 128', dict(halves=1))):
        for kern in (0, 1):
            d.setup(kern=kern, voices=1, **k); r = d.measure(); d.setup(kern=kern, voices=1, halves=k.get('halves', 0)); r0 = d.measure()
            d.setup(kern=kern, voices=1); r1 = d.measure()
            e = r['us']-(r1['us'] if 'halves' in k else r0['us']); print(f"{nm:18} {'flash' if not kern else 'RAM':6} {e:7.1f} us {e/BUDGET*100:5.1f} %  (part {r['part']:.1f} space {r['space']:.1f})", flush=True)
    return out
def flood(d, stop, rate=1000):
    t = time.time(); i = 0
    while not stop.is_set():
        d.o.send(mido.Message('control_change', control=74, value=96+(i >> 5) % 8)); i += 1; time.sleep(max(0, t+i/rate-time.time()))
def card():
    for l in open('/proc/asound/cards'):
        if 'VOICECOST' in l: return l.split()[0]
def full(d):
    """voices until blocks come late, with screen, USB audio and 1000 messages a second"""
    for cores in ((0,) if 'one' in sys.argv else (0, 1)):
        for osc, filt, st in ((0, 0, 0), (0, 1, 0), (4, 0, 0), (3, 0, 0), (3, 0, 1)):
            best = None
            for n in range(*((12, 33) if osc == 0 else (8, 33) if osc == 4 else (3, 33)) if not cores else ((20, 33) if osc in (0, 4) else (6, 33))):
                rec = subprocess.Popen(['arecord', '-q', '-D', f'hw:{card()},0', '-f', 'S16_LE', '-r', '44100', '-c', '2', '-d', '3', '/dev/null'], stderr=subprocess.PIPE)
                stop = threading.Event(); th = threading.Thread(target=flood, args=(d, stop))
                d.setup(osc=osc, filt=filt, st=st, fuzz=2, space=1, cores=cores, screen=1, voices=n, kern=2); th.start(); time.sleep(.6)
                x0 = d.read(.15)['xruns']; r = d.measure(1.8); stop.set(); th.join(); rec.wait()
                late = r['xruns']-x0
                if late or r['shed'] or r['dropped']: break
                late = 'not reached'
                best = (n, r)
            if best: r = best[1]; print(f"cores {cores+1} {OSC[osc]:11} filter {'CB'[filt]}{' stereo' if st else ''}: {best[0]} voices, {r['us']/BUDGET*100:.0f} % avg {r['max']/BUDGET*100:.0f} % worst, screen {r['frames']/(r['n']*BUDGET/1e6):.0f}/s; next: late {late}; core 2 on {r['cpu2']} gave up {r['gave_up']} misread {r['bad']}", flush=True)
            else: print(cores, OSC[osc], 'none')
            d.setup(); time.sleep(.3)
def micro(d):
    d.setup(); d.cc(31, 1); time.sleep(.6); m = d.read()['micro']; mhz = d.read()['khz']/1000
    N = 'empty mac div satp satd lp4_float lp4_q31 lp4_16bit saw_int saw_float'.split()
    base = m[0]/24/2
    for n, t in zip(N, m):
        k = 32 if n.startswith('saw') else 256; print(f'{n:10} {t/24*1000/k:7.1f} ns a turn  {t/24*mhz/k:6.1f} cycles')
def play(d, name, loops=2, wav=None, cores=0, vmax=8, stereo=None):
    d.cc(27, 2); d.cc(28, cores); d.cc(29, 0); d.cc(34, vmax); d.prog(NAMES[name])
    if stereo is not None: d.cc(23, stereo)
    d.cc(74, 64); ev, L = events(name, loops); rec = None
    if wav: rec = subprocess.Popen(['arecord', '-q', '-D', f'hw:{card()},0', '-f', 'S16_LE', '-r', '44100', '-c', '2', '-d', str(int(L+2)), wav]); time.sleep(.5)
    x0 = d.read()['xruns']; d.cc(30, 0); t0 = time.time()
    for t, w, a, v in ev:
        x = t0+t-time.time()
        if x > 0: time.sleep(x)
        if w == 'cut': d.o.send(mido.Message('control_change', control=74, value=min(127, round(64+16*a))))
        else: d.o.send(mido.Message('note_on' if w == 'on' else 'note_off', note=a, velocity=round(127*v)))
    d.cc(74, 64); r = d.read(.5); print(name, {k: round(r[k]/BUDGET*100, 1) for k in ('us', 'max', 'voices', 'part', 'space')}, '% of a block; late', r['xruns'], 'shed', r['shed'])
    if rec: rec.wait()
SET = {  # what each pattern runs with: cores, voices, stereo
    'line': (0, 4, 0), 'linefuzz': (0, 4, 0), 'ladder': (0, 4, 0), 'garage': (0, 4, 0), 'punkbass': (0, 4, 0), 'lead': (0, 4, 0),
    'chords': (1, 8, 1), 'stab': (1, 8, 1)}
def listen(d, out):
    import os
    os.makedirs(out, exist_ok=True)
    for n, (c, v, st) in SET.items(): play(d, n, 2, f'{out}/{n}.wav', c, v, st)
    for n in ('chords', 'stab'): play(d, n, 2, f'{out}/{n}-mono.wav', 0, 6, 0)
if __name__ == '__main__':
    import os
    d = Dev(); time.sleep(.4); a = sys.argv[1:]
    if a[0] == 'listen': listen(d, a[1]); sys.stdout.flush(); os._exit(0)
    if a[0] == 'play': play(d, a[1], int(a[2]) if len(a) > 2 else 2, a[3] if len(a) > 3 else None)
    elif a[0] == 'soak':
        for cores in (0, 1):
            d.setup(osc=3, st=0, fuzz=2, space=1, cores=cores, screen=1, voices=int(a[2+cores])); x0 = d.read()['xruns']; r = d.measure(float(a[1])); print('cores', cores+1, r, 'late', r['xruns']-x0)
        d.setup()
    else: {'cost': cost, 'full': full, 'micro': micro}[a[0]](d)
