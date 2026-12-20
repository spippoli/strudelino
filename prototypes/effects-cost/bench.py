"""PROTOTYPE. Drives the effects benchmark on the FM-1 and prints its figures. Writes nothing to flash.
python bench.py all OUT            everything below; figures in OUT/results.json and OUT/log.txt
python bench.py cost | full | songs | usb   [OUT]
With --sim HOST as the first two arguments it talks to the simulator instead: that tests this script, its figures mean nothing."""
import sys, time, json, os, subprocess, wave
H = os.path.dirname(os.path.abspath(__file__)); sys.path.append(os.path.join(H, '..', 'drum-fm-cost'))
import numpy as np, songs, loops
from songs import cc, hz
B = 256/44117.647*1e6
KEYS = 'n us max min voices wait parts down space out shed xruns pct frames midi held active notes tails cut peak two gave_up bad stack underrun overrun missed khz ms'.split()
def decode(d): return dict(zip(KEYS, [sum(d[i+k] << 7*k for k in range(5)) & 0xFFFFFFFF for i in range(0, len(d)-4, 5)]))
class Usb:
    """the FM-1. Opens only a port called FXCOST, so another firmware is never driven by mistake"""
    def __init__(s):
        import mido
        s.m = mido; s.r = None
        def f(l):
            p = [x for x in l if 'FXCOST' in x]
            if not p: sys.exit('No FXCOST port: the benchmark is not running on a connected FM-1')
            return p[0]
        s.o = mido.open_output(f(mido.get_output_names())); s.i = mido.open_input(f(mido.get_input_names()), callback=s.got); time.sleep(.4)
    def got(s, m):
        if m.type == 'sysex' and m.data[:2] == (0x7E, 0x58): s.r = decode(m.data[2:])
    def send(s, st, a, b): s.o.send(s.m.Message.from_bytes([st, a] if st & 0xF0 == 0xC0 else [st, a, b]))
    def wait(s, t): time.sleep(max(0, t))
    def now(s): return time.time()
    def rec(s, path, secs):
        card = next(l.split()[0] for l in open('/proc/asound/cards') if 'FXCOST' in l)
        return subprocess.Popen(['arecord', '-D', f'hw:{card},0', '-f', 'S16_LE', '-r', '44100', '-c', '2', '-d', str(int(secs+.999)), path], stderr=subprocess.PIPE, text=True)
class Sim:
    """host/plat_host.c --serve, built with companion = true"""
    def __init__(s, host):
        s.t = 0.; s.f = 0.; s.r = None; s.p = subprocess.Popen([host, '--serve', os.environ.get('TMPDIR', '/tmp')], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
    def do(s, l):
        s.p.stdin.write(l+'\n')
        while True:
            a = s.p.stdout.readline()
            if not a: sys.exit('the simulator stopped')
            if a.startswith('sx F07E58'): s.r = decode(bytes.fromhex(a[3:].strip())[3:-1])
            if a.startswith(('ok', 'fail')): return
    def send(s, st, a, b): s.do(f'midi {st >> 4 | st << 8 | a << 16 | b << 24:08X}')
    def wait(s, t):
        s.f += max(0, t)*1000; n = int(s.f)
        if n: s.do(f'run {n}'); s.f -= n; s.t += n/1000
    def now(s): return s.t+s.f/1000
    def rec(s, path, secs): return None
P = dict(osc=21, filt=22, stereo=23, fuzz=24, hpf=12, bpf=13, dist=14, pan=10, dly=94, rev=91, duck=16)
KIT5 = (('bd', 1), ('sd', 1), ('oh', 1), ('hh', 1), ('cp', 1))
FX = dict(hpf=40, bpf=80, dist=16, dly=64, rev=64, duck=1)                 # all that one note can ask for
class Bench:
    def __init__(s, d): s.d = d; s.out = {}; s.log = None; s.want = 0
    def say(s, *a):
        t = ' '.join(map(str, a)); print(t, flush=True)
        if s.log: print(t, file=s.log, flush=True)
    def cc(s, ch, c, v): s.d.send(0xB0 | ch, c, int(v)); s.d.wait(.002)
    def read(s, wait=.3):
        s.d.r = None; s.d.wait(wait)
        for _ in range(20):
            if s.d.r: break
            s.d.wait(.1)
        if not s.d.r: sys.exit('No report from the FM-1')
        r = dict(s.d.r); n = max(r['n'], 1)
        for k in ('us', 'voices', 'wait', 'parts', 'down', 'space', 'out'): r[k] = r[k]*4/24/n
        r['max'] /= 24; r['min'] /= 24; return r
    def setup(s, parts=(), drums=(), dfx={}, cores=0, space=1, lim=1, screen=0, tone=0):
        """parts: up to four of (voices held, {control: value}); drums: (sound, how many)"""
        for c, v in ((120, 0), (28, cores), (26, space), (17, lim), (18, 0), (35, 0), (29, screen), (37, tone), (15, 127)): s.cc(15, c, v)
        s.d.send(0xC9, 0, 0)
        for c, v in ((11, 0), (12, dfx.get('hpf', 0)), (14, dfx.get('dist', 0)), (10, 64), (94, dfx.get('dly', 0)), (91, dfx.get('rev', 0))): s.cc(9, c, v)
        for k in range(4):
            n, o = parts[k] if k < len(parts) else (0, {}); s.d.send(0xC0 | k, 0, 0); s.d.wait(.002)
            for a, v in {**dict(pan=64), **o}.items(): s.cc(k, P[a], v)
            s.cc(k, 7, 8)
            if n: s.cc(k, 20, n)
        for snd, n in drums: s.cc(9, 40, loops.SOUNDS.index(snd)); s.cc(9, 41, n)
        s.want = sum(p[0] for p in parts)+sum(n for _, n in drums)
    def measure(s, secs=.6, **k):
        s.setup(**k); s.d.wait(.12); s.cc(15, 30, 0); r = s.read(secs); r['bad_run'] = r['held'] != s.want or r['shed'] > 0; return r
    def put(s, group, name, us, bad=False):
        s.out.setdefault(group, {})[name] = dict(us=round(us, 2), pct=round(us/B*100, 2), valid=not bad)
        s.say(f'  {name:44}{us:8.1f} us {us/B*100:6.2f} %' + ('   INVALID: voices were dropped' if bad else ''))
    def slope(s, o, n=5, field='us', **k):
        a, b = s.measure(parts=[(1, o)], **k), s.measure(parts=[(n, o)], **k); return (b[field]-a[field])/(n-1), a['bad_run'] or b['bad_run']
    def dslope(s, snd, dfx={}, n=5):
        a, b = s.measure(drums=((snd, 1),), dfx=dfx), s.measure(drums=((snd, n),), dfx=dfx); return (b['us']-a['us'])/(n-1), a['bad_run'] or b['bad_run']
    def cost(s):
        z = s.measure(); s.say(f"budget {B:.0f} us a block, CPU {z['khz']/1000:.0f} MHz, second core {'given up: '+str(z['gave_up']) if z['gave_up'] else 'ok'}. Shares of one core")
        s.say('fixed, nothing playing'); s.put('fixed', 'all: buses, down-sampling, effects, limiter', z['us'])
        a = s.measure(space=0); s.put('fixed', 'sends, delay of 1 s and reverb', z['us']-a['us']); b = s.measure(lim=0); s.put('fixed', 'limiter', z['us']-b['us'])
        c = s.measure(cores=1); s.put('fixed', 'all, on two cores', c['us'])
        s.say('per voice, one core')
        rows = (('1 saw, filter C (was 5.8)', {}), ('1 saw, filter B (was 6.4)', dict(filt=1)), ('supersaw mono, filter C (was 11.6)', dict(osc=3, stereo=0)), ('supersaw stereo, filter C (was 17.5)', dict(osc=3, stereo=1)),
                ('FM two sines, no filter (was 2.4)', dict(osc=5, filt=2)), ('FM two sines, filter C (was 6.4)', dict(osc=5)))
        for n, o in rows: v, bad = s.slope(o, 4); s.put('voice', n, v, bad)
        base, _ = s.slope({}); s.say('what each effect adds to a mono saw voice')
        for n, o in (('sends (delay, room)', dict(dly=64)), ('hpf', dict(hpf=40)), ('bpf', dict(bpf=80)), ('distort', dict(dist=16)), ('ducking', dict(duck=1)), ('all of these', FX)):
            v, bad = s.slope(o); s.put('effect', n, v-base, bad)
        ss, _ = s.slope(dict(osc=3, stereo=1), 4); v, bad = s.slope(dict(osc=3, stereo=1, **FX), 4); s.put('effect', 'all of these, on a stereo supersaw', v-ss, bad)
        s.say('fuzz, for each Part that has it')
        o0 = s.measure(parts=[(1, {})]*4)
        for f in (2, 4):
            for k in (1, 4):
                r = s.measure(parts=[(1, dict(fuzz=f) if i < k else {}) for i in range(4)]); s.put('fuzz', f'{f}x on {k} Parts, each', (r['us']-o0['us'])/k, r['bad_run'])
            r = s.measure(parts=[(1, dict(fuzz=f))]*4, cores=1); q = s.measure(parts=[(1, {})]*4, cores=1); s.put('fuzz', f'{f}x on 4 Parts, all, on two cores', r['us']-q['us'], r['bad_run'])
        s.say('drums, per voice')
        for snd in ('bd', 'sd', 'cp', 'hh'):
            v, bad = s.dslope(snd); s.put('drums', snd, v, bad)
            for n, f in (('hpf', dict(hpf=40)), ('distort', dict(dist=16))): w, bad = s.dslope(snd, f); s.put('drums', f'{snd}, {n} adds', w-v, bad)
        s.setup()
    RECIPES = {
     'saws, no effects of their own': lambda n: [(n, {})],
     'saws, sends and hpf': lambda n: [(n, dict(hpf=40, dly=64, rev=64))],
     'saws, every effect': lambda n: [(n, FX)],
     'supersaw mono, sends and hpf': lambda n: [(n, dict(osc=3, stereo=0, hpf=40, dly=64, rev=64))],
     'supersaw stereo, sends and hpf': lambda n: [(n, dict(osc=3, stereo=1, hpf=40, dly=64, rev=64))],
     'FM with filter, sends and hpf': lambda n: [(n, dict(osc=5, hpf=40, dly=64, rev=64))],
     'worst: 4 Parts, all fuzz 4x, every effect': lambda n: [((n+3-i)//4, {**FX, 'fuzz': 4, 'osc': o}) for i, o in enumerate((0, 1, 5, 4))],
    }
    def flood(s, secs):
        t0 = s.d.now(); i = 0
        while s.d.now()-t0 < secs: s.d.send(0xB0, 74, 60+(i >> 5) % 8); i += 1; s.d.wait(t0+i/1000-s.d.now())
    def full(s):
        s.say('most voices under 97 % and under 75 %, beside five drums, with delay, reverb, limiter, screen, USB recording and 1,000 messages a second')
        for two in (0, 1):
            for name, f in s.RECIPES.items():
                dfx = dict(hpf=40, dist=8, dly=30, rev=30) if 'every' in name else {}; best = {}; n = 1
                while n <= 27:
                    rec = s.d.rec('/dev/null', 2); s.setup(parts=f(n), drums=KIT5, dfx=dfx, cores=two, screen=1); r0 = s.read(.2); s.cc(15, 30, 0); s.flood(.9); r = s.read(0)
                    if rec: rec.wait()
                    if r['shed'] or r['xruns'] != r0['xruns'] or r['held'] != s.want: break
                    q = (n, round(r['us']/B*100, 1), round(r['max']/B*100, 1), round(r['frames']*1e6/(r['n']*B), 1), round(r['wait']/B*100, 1))
                    if q[2] <= 75: best['75'] = q
                    best['max'] = q; n += 1
                s.out.setdefault('full', {}).setdefault(f'{two+1} cores', {})[name] = {**best, 'limit': n > 27}; a, b = best.get('75', (0, 0, 0)), best.get('max', (0, 0, 0, 0, 0))
                s.say(f"  {two+1} core{'s' if two else ' '} {name:44} 75 %: {a[0]:2}   most: {b[0]:2}{'+' if n > 27 else ' '} at {b[1]:.0f} % average, {b[2]:.0f} % worst, {b[3]:.0f} redraws a second")
        s.setup()
    def songs(s, out=None):
        s.say('songs: four Parts and drums, with the screen redrawing and USB recording. Second pass only')
        c = lambda g, n, d: s.out[g][n]['pct'] if g in s.out and s.out[g][n]['valid'] else d
        if 'voice' in s.out:                             # the budget counts with the costs just measured
            saw, hp, ds, sn = c('voice', '1 saw, filter C (was 5.8)', 5.8), c('effect', 'hpf', 1), c('effect', 'distort', .8), c('effect', 'sends (delay, room)', .4)
            w = [0, 10, 40, 40+round(10*(c('voice', '1 saw, filter B (was 6.4)', 6.4)-saw)), round(10*hp), round(10*ds), max(1, round(20*sn)), 8]; w[0] = max(0, round(10*saw)-50-w[6]//2); s.say('  weights', w)
            for i, v in enumerate(w): s.cc(15, 64+i, v)
        f2, f4 = c('fuzz', '2x on 4 Parts, each', 3.7), c('fuzz', '4x on 4 Parts, each', 8)
        for two in (0, 1):
            fx = s.measure(cores=two)['us']/B*100
            for bud in ((75,) if not two else (75, 90)):
                # the budget counts voices only: a ceiling less what is fixed, for each core
                for name in songs.SONGS:
                    fz = sum(1 for p in songs.SONGS[name][1] if p[0] in ('linefuzz', 'garage', 'punkbass') and p[3].get('fuzz', 2))*f2+sum(1 for p in songs.SONGS[name][1] if p[0] == 'lead' or p[3].get('fuzz') == 4)*f4
                    b = int((bud-fx-fz/(1+two))*(1+two)); st, ev, L = songs.song(name, b, two)
                    for t, *e in st: s.d.send(*e); s.d.wait(.002)
                    s.cc(15, 29, 1); rec = s.d.rec(f'{out}/{name}-{two+1}-{bud}.wav', 2*L+1.5) if out else None; s.d.wait(.5); t0 = s.d.now(); x0 = None
                    for t, *e in loops.rep(ev, L, 2):
                        s.d.wait(t0+t-s.d.now())
                        if x0 is None and t >= L-1e-6: x0 = s.d.r['xruns']; s.d.send(0xBF, 30, 0)
                        s.d.send(*e)
                    s.d.wait(t0+2*L-s.d.now()); r = s.read(0)
                    q = dict(budget=b, avg=round(r['us']/B*100, 1), worst=round(r['max']/B*100, 1), wait=round(r['wait']/B*100, 1), late=r['xruns']-x0, shed=r['shed'], notes=r['notes'], tails=r['tails'], held=r['cut'])
                    s.out.setdefault('songs', {})[f'{name} {two+1} core, ceiling {bud}'] = q
                    s.say(f"  {two+1} core{'s' if two else ' '} ceiling {bud} % {name:8} voice budget {b:3} | average {q['avg']:5.1f} % worst {q['worst']:5.1f} % waiting {q['wait']:4.1f} % | of {q['notes']} notes, cut while held {q['held']} ({q['held']/max(1, q['notes'])*100:.0f} %), tails {q['tails']} | late {q['late']} shed {q['shed']}")
                    if rec and rec.wait(): s.say('  recording failed:', rec.stderr.read().strip())
                    s.cc(15, 120, 0); s.cc(15, 29, 0)
    def usb(s, out=None):
        """a steady tone goes out in place of the sound while the voices still run: any sample lost, doubled or late breaks its phase"""
        s.say('USB recording of a steady tone, with screen and 1,000 messages a second')
        out = out or os.environ.get('TMPDIR', '/tmp'); f = s.RECIPES['worst: 4 Parts, all fuzz 4x, every effect']; g = s.RECIPES['saws, every effect']
        for two in (0, 1):
            for goal in (0, 75, 85, 92):
                n = 0; mk = (lambda n: g(n)) if not two else f
                while goal and n < 27:
                    r = s.measure(.25, parts=mk(n+1), drums=KIT5, cores=two, screen=1)
                    if r['bad_run'] or r['max']/B*100 > goal: break
                    n += 1
                s.setup(parts=mk(n) if n else [], drums=KIT5 if goal else (), cores=two, screen=1, tone=1); s.d.wait(.3); r0 = s.read(.2); s.cc(15, 30, 0)
                p = f'{out}/tone.wav'; rec = s.d.rec(p, 30)
                if not rec: continue
                s.flood(29.); err = rec.communicate()[1]; r = s.read(0); w = wave.open(p); x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2)[:, 0].astype(float)
                # the tone repeats every 50 samples exactly: compare each one with the one 50 before
                d = abs(x[50:]-x[:-50]); t = np.where(d > 60)[0]; t = t[t > 2205]; ev = t[np.insert(np.diff(t) > 400, 0, True)] if len(t) else t
                q = dict(voices=n, avg=round(r['us']/B*100, 1), worst=round(r['max']/B*100, 1), late=r['xruns']-r0['xruns'], breaks=len(ev), first=[round(e/44100, 2) for e in ev[:6]], overrun_host=err.count('overrun'), underrun=r['underrun']-r0['underrun'], overrun=r['overrun']-r0['overrun'], missed=r['missed']-r0['missed'], shed=r['shed'], held_ok=r['held'] == s.want, rms=round(float(x.std())))
                s.out.setdefault('usb', {})[f'{two+1} core, goal {goal}'] = q; s.say(f"  {two+1} core{'s' if two else ' '} {n:2} voices, load {q['avg']:.0f} % worst {q['worst']:.0f} %: breaks {q['breaks']} in 30 s {q['first']} | {({k: q[k] for k in ('late', 'underrun', 'overrun', 'missed', 'overrun_host', 'shed', 'held_ok', 'rms')})}")
        s.setup()
        r = s.read(); s.say(f"second core: gave up {r['gave_up']}, misread {r['bad']}, stack {r['stack']} of 2816 bytes")
        s.out['core2'] = {k: r[k] for k in ('gave_up', 'bad', 'stack')}
if __name__ == '__main__':
    a = sys.argv[1:]; sim = None
    if a[:1] == ['--sim']: sim, a = a[1], a[2:]
    if not a or a[0] not in ('all', 'cost', 'full', 'songs', 'usb') or (a[0] == 'all' and len(a) < 2): sys.exit(__doc__)
    out = a[1] if len(a) > 1 else None
    if out: os.makedirs(out, exist_ok=True)
    b = Bench(Sim(sim) if sim else Usb()); t = time.time()
    if out: b.log = open(f'{out}/{"log" if a[0] == "all" else a[0]}.txt', 'w')
    if sim: b.say('SIMULATOR: the figures below mean nothing')
    try:
        for w in (('cost', 'full', 'songs', 'usb') if a[0] == 'all' else a[:1]): getattr(b, w)(*([out] if w in ('songs', 'usb') else []))
        b.say(f'done in {time.time()-t:.0f} s')
    finally:
        b.d.send(0xBF, 120, 0); b.d.send(0xBF, 29, 0); b.d.send(0xBF, 37, 0)
        if out: json.dump(dict(simulator=bool(sim), **b.out), open(f'{out}/{"results" if a[0] == "all" else a[0]}.json', 'w'), indent=1)
    sys.stdout.flush(); os._exit(0)
