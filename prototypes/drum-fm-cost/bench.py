"""PROTOTYPE. Drives the drum and FM benchmark on the FM-1 and prints its figures. Writes nothing to flash.
python bench.py all OUT            everything below, about 8 minutes; figures in OUT/results.json and OUT/log.txt
python bench.py cost | loops [OUT] | full
With --sim HOST as the first two arguments it talks to the simulator instead: that tests this script, its figures mean nothing."""
import sys, time, json, os, subprocess, threading
import loops
BLOCK = 256/44117.647; BUDGET = BLOCK*1e6
KEYS = 'n us max min synth drums fm parts space shed xruns pct frames midi held_s held_d held_f khz ms'.split()
def decode(d): return dict(zip(KEYS, [sum(d[i+k] << 7*k for k in range(5)) & 0xFFFFFFFF for i in range(0, len(d)-4, 5)]))
class Usb:
    """the FM-1. Opens only a port called DRUMFMCOST, so another firmware is never driven by mistake"""
    sim = False
    def __init__(s):
        import mido
        s.m = mido; s.r = None
        def f(l):
            p = [x for x in l if 'DRUMFMCOST' in x]
            if not p: sys.exit('No DRUMFMCOST port: the benchmark is not running on a connected FM-1')
            return p[0]
        s.o = mido.open_output(f(mido.get_output_names())); s.i = mido.open_input(f(mido.get_input_names()), callback=s.got); time.sleep(.4)
    def got(s, m):
        if m.type == 'sysex' and m.data[:2] == (0x7E, 0x57): s.r = decode(m.data[2:])
    def send(s, st, a, b): s.o.send(s.m.Message.from_bytes([st, a] if st & 0xF0 == 0xC0 else [st, a, b]))
    def wait(s, t): time.sleep(max(0, t))
    def now(s): return time.time()
    def rec(s, path, secs):
        card = next(l.split()[0] for l in open('/proc/asound/cards') if 'DRUMFMCOST' in l)
        return subprocess.Popen(['arecord', '-q', '-D', f'hw:{card},0', '-f', 'S16_LE', '-r', '44100', '-c', '2', '-d', str(int(secs+.999)), path], stderr=subprocess.PIPE)
class Sim:
    """host/plat_host.c --serve, built with companion = true"""
    sim = True
    def __init__(s, host):
        s.t = 0.; s.f = 0.; s.r = None; s.p = subprocess.Popen([host, '--serve', '/tmp'], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
    def do(s, l):
        s.p.stdin.write(l+'\n')
        while True:
            a = s.p.stdout.readline()
            if not a: sys.exit('the simulator stopped')
            if a.startswith('sx F07E57'): s.r = decode(bytes.fromhex(a[3:].strip())[3:-1])
            if a.startswith(('ok', 'fail')): return
    def send(s, st, a, b): s.do(f'midi {st >> 4 | st << 8 | a << 16 | b << 24:08X}')
    def wait(s, t):
        s.f += max(0, t)*1000; n = int(s.f)
        if n: s.do(f'run {n}'); s.f -= n; s.t += n/1000
    def now(s): return s.t+s.f/1000
    def rec(s, path, secs): return None
class Bench:
    def __init__(s, d): s.d = d; s.out = {}; s.want = (0, 0, 0); s.log = None
    def say(s, *a):
        t = ' '.join(map(str, a)); print(t, flush=True)
        if s.log: print(t, file=s.log, flush=True)
    def cc(s, c, v): s.d.send(0xB0, c, int(v)); s.d.wait(.002)
    def read(s, wait=.3):
        s.d.r = None; s.d.wait(wait)
        for _ in range(20):
            if s.d.r: break
            s.d.wait(.1)
        if not s.d.r: sys.exit('No report from the FM-1')
        r = dict(s.d.r); n = max(r['n'], 1)
        for k in ('us', 'synth', 'drums', 'fm', 'parts', 'space'): r[k] = r[k]*4/24/n
        r['max'] /= 24; r['min'] /= 24; return r
    def measure(s, secs=.8):
        s.d.wait(.12); s.cc(30, 0); r = s.read(secs); r['dropped'] = (r['held_s'], r['held_d'], r['held_f']) != s.want; return r
    def setup(s, synth=0, osc=0, filt=0, fuzz=0, space=0, drums=(), over=2, ksat=1, fm=0, ops=2, ffilt=1, kern=2, screen=0):
        """drums: (sound, how many)"""
        s.want = (synth, sum(n for _, n in drums), fm)
        s.cc(120, 0); s.d.send(0xC0, 0, 0); s.d.send(0xC1, 0, 0); s.d.send(0xC9, 0, 0)
        for c, v in ((21, osc), (22, filt), (24, fuzz), (26, space), (27, kern), (29, screen), (42, over), (43, ksat), (45, ffilt), (46, ops), (50, 64), (51, 64), (52, 64), (74, 64), (20, synth)): s.cc(c, v)
        for snd, n in drums: s.cc(40, loops.SOUNDS.index(snd)); s.cc(41, n)
        s.cc(44, fm)
    def slope(s, key, field, n, **k):
        a, b = [(s.setup(**k, **mk), s.measure())[1] for mk in (key(1), key(n))]
        bad = a['dropped'] or b['dropped'] or a['shed'] or b['shed']
        return (b[field]-a[field])/(n-1), (b['us']-a['us'])/(n-1), bad
    def put(s, group, name, us, bad=False):
        s.out.setdefault(group, {})[name] = dict(us=round(us, 2), pct=round(us/BUDGET*100, 2), valid=not bad)
        s.say(f'  {name:34}{us:8.1f} us {us/BUDGET*100:6.2f} %' + ('   INVALID: voices were dropped' if bad else ''))
    def cost(s):
        s.setup(); z = s.measure(); s.say(f"budget {BUDGET:.0f} us a block, CPU {z['khz']/1000:.0f} MHz. Shares of one core")
        s.say('fixed, nothing playing (three Parts)'); s.put('fixed', 'all', z['us']); s.put('fixed', 'Parts only', z['parts'])
        s.say('anchor: voice cost measured 5.8, 6.4 and 11.7 % for these')
        for n, k in (('1 saw, filter C', dict(osc=0)), ('1 saw, filter B', dict(osc=0, filt=1)), ('supersaw mono, filter C', dict(osc=3))):
            _, v, bad = s.slope(lambda n: dict(synth=n), 'synth', 4, **k); s.put('anchor', n, v, bad)
        for over in (2, 1):
            s.say(f'drums, per voice sounding, at {over}x')
            for snd in loops.SOUNDS:
                v, _, bad = s.slope(lambda n: dict(drums=((snd, n),)), 'drums', 5, over=over); s.put(f'drums {over}x', snd, v, bad)
        s.say('the same loops from flash, at 2x')
        for snd in ('bd', 'sd', 'cp', 'hh'):
            v, _, bad = s.slope(lambda n: dict(drums=((snd, n),)), 'drums', 5, kern=0); s.put('drums flash', snd, v, bad)
        s.say('the drum Part: saturation, down-sampling, mixing')
        r = {(o, q): (s.setup(drums=(('bd', 1),), over=o, ksat=q), s.measure())[1]['parts'] for o in (2, 1) for q in (1, 0)}
        s.put('drum Part', 'saturation at 2x', r[2, 1]-r[2, 0]); s.put('drum Part', 'saturation at 1x', r[1, 1]-r[1, 0]); s.put('drum Part', 'down-sampling', r[2, 0]-r[1, 0])
        s.say('FM, per voice, at 2x')
        for n, k in (('two sines', dict(ops=2, ffilt=0)), ('two sines, filter C', dict(ops=2)), ('three sines', dict(ops=3, ffilt=0)), ('three sines, filter C', dict(ops=3)), ('two sines, filter C, from flash', dict(ops=2, kern=0))):
            v, _, bad = s.slope(lambda n: dict(fm=n), 'fm', 4, **k); s.put('fm', n, v, bad)
        s.setup()
    def play(s, start, ev, L, name, out=None, passes=2):
        """the figures cover the second pass only, so that tails and effects are running"""
        for t, *e in start: s.d.send(*e); s.d.wait(.002)
        s.cc(29, 1); rec = s.d.rec(f'{out}/{name}.wav', passes*L+1.5) if out else None
        s.d.wait(.5); t0 = s.d.now(); x0 = None
        for t, *e in loops.rep(ev, L, passes):
            s.d.wait(t0+t-s.d.now())
            if x0 is None and t >= (passes-1)*L-1e-6: x0 = s.d.r['xruns']; s.d.send(0xB0, 30, 0)
            s.d.send(*e)
        s.d.wait(t0+passes*L-s.d.now()); r = s.read(.0)
        s.out.setdefault('loops', {})[name] = q = {k: round(r[k]/BUDGET*100, 2) for k in ('us', 'max', 'synth', 'drums', 'fm', 'parts', 'space')}; q.update(late=r['xruns']-x0, shed=r['shed'])
        s.say(f"  {name:14} average {q['us']:5.1f} %  worst {q['max']:5.1f} % | synth {q['synth']:5.1f} drums {q['drums']:5.1f} FM {q['fm']:5.1f} Parts {q['parts']:4.1f} space {q['space']:4.1f} | late {q['late']} shed {q['shed']}")
        if rec and rec.wait(): s.say('  recording failed:', rec.stderr.read().decode().strip())
        s.cc(120, 0); s.cc(29, 0)
    def loops(s, out=None):
        s.say('loops, one core, with the screen redrawing' + (' and USB recording' if out else '') + '. Shares of a block')
        for n in loops.LOOPS: s.play(*loops.loop(n), n, out)
        for n in loops.FMP: s.play(*loops.fmsolo(n), 'fm-'+n, out)
    def full(s):
        """voices added until blocks come late or the benchmark stops itself at 97 %"""
        s.say('most voices on one core, with fuzz, delay and reverb, screen, USB recording and 1,000 messages a second')
        kit = (('bd', 1), ('sd', 1), ('oh', 1), ('hh', 1), ('cp', 1))
        for name, key, per, k in (
                ('saw voices, no drums', lambda n: dict(synth=n), 5.9, {}), ('saw voices beside 5 drums', lambda n: dict(synth=n), 5.9, dict(drums=kit)),
                ('supersaw mono beside 5 drums', lambda n: dict(synth=n), 11.9, dict(osc=3, drums=kit)),
                ('FM voices, filter C', lambda n: dict(fm=n), 6.6, {}), ('FM voices beside 5 drums', lambda n: dict(fm=n), 6.6, dict(drums=kit))):
            base = dict(fuzz=2, space=1, screen=1); base.update(k); top = 16 if 'FM' in name else 32
            s.setup(**base, **key(1)); n = max(2, int((90-s.measure()['us']/BUDGET*100)/per)-1); best = None; tries = 0
            while 1 <= n <= top and tries < 24:
                tries += 1; rec = s.d.rec('/dev/null', 3); s.setup(**base, **key(n)); r0 = s.read(.3); s.cc(30, 0); t0 = s.d.now(); i = 0
                while s.d.now()-t0 < 1.8: s.d.send(0xB0, 74, 60+(i >> 5) % 8); i += 1; s.d.wait(t0+i/1000-s.d.now())
                r = s.read(.0)
                if rec: rec.wait()
                ok = r['xruns'] == r0['xruns'] and not r['shed'] and (r['held_s'], r['held_d'], r['held_f']) == s.want
                if ok: best = (n, r); n += 1
                elif best: break
                else: n -= 1
            if best: s.out.setdefault('full', {})[name] = dict(voices=best[0], avg=round(best[1]['us']/BUDGET*100, 1), worst=round(best[1]['max']/BUDGET*100, 1), limit=n > top); s.say(f"  {name:30} {best[0]:3}{' or more' if n > top else ''}  at {best[1]['us']/BUDGET*100:.0f} % average, {best[1]['max']/BUDGET*100:.0f} % worst")
            else: s.say(f'  {name:30} none')
        s.setup()
if __name__ == '__main__':
    a = sys.argv[1:]; sim = None
    if a[:1] == ['--sim']: sim, a = a[1], a[2:]
    if not a or a[0] not in ('all', 'cost', 'loops', 'full') or (a[0] == 'all' and len(a) < 2): sys.exit(__doc__)
    out = a[1] if len(a) > 1 else None
    if out: os.makedirs(out, exist_ok=True)
    b = Bench(Sim(sim) if sim else Usb())
    if out: b.log = open(out+'/log.txt', 'w')
    if sim: b.say('SIMULATOR: the figures below mean nothing')
    try:
        for w in (('cost', 'full', 'loops') if a[0] == 'all' else a[:1]): getattr(b, w)(*([out] if w == 'loops' else []))
    finally:
        b.d.send(0xB0, 120, 0); b.d.send(0xB0, 29, 0)
        if out: json.dump(dict(simulator=bool(sim), **b.out), open(out+'/results.json', 'w'), indent=1)
    sys.stdout.flush(); os._exit(0)
