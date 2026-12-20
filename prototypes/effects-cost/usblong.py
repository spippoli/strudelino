"""PROTOTYPE. usblong.py OUT [SECONDS]: the steady tone recorded for longer, idle and loaded, and what each break looks like."""
import sys, os, wave, numpy as np
from bench import Bench, Usb, B, KIT5
b = Bench(Usb()); out = sys.argv[1]; secs = int(sys.argv[2]) if len(sys.argv) > 2 else 180; b.log = open(out+'/usblong.txt', 'w')
saws, worst = b.RECIPES['saws, every effect'], b.RECIPES['worst: 4 Parts, all fuzz 4x, every effect']
for name, cores, parts, drums, screen, fl in (('idle, no screen, no messages', 0, [], (), 0, 0), ('idle, screen and messages', 0, [], (), 1, 1), ('1 core, 3 voices and drums', 0, saws(3), KIT5, 1, 1), ('2 cores, 7 voices and drums, fuzz 4x', 1, worst(7), KIT5, 1, 1)):
    b.setup(parts=parts, drums=drums, cores=cores, screen=screen, tone=1); b.d.wait(.3); b.cc(15, 30, 0)
    p = out+'/tonelong.wav'; rec = b.d.rec(p, secs); b.d.wait(2); r0 = b.read(.2)
    (b.flood if fl else b.d.wait)(secs-4); r = b.read(0); err = rec.communicate()[1]
    w = wave.open(p); x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2)[:, 0].astype(float)
    d = abs(x[50:]-x[:-50]); t = np.where(d > 60)[0]; t = t[t > 2*44100]; ev = t[np.insert(np.diff(t) > 400, 0, True)] if len(t) else t
    def slip(i):                                         # how far the tone jumped, in samples of its 50-sample period
        f = lambda s: np.angle(np.sum(s*np.exp(-2j*np.pi*np.arange(len(s))/50)))
        return round(((f(x[i+400:i+900])-f(x[i-600:i-100])-2*np.pi*1000/50)/2/np.pi*50) % 50, 1)
    b.say(f"{name:40} load {r['us']/B*100:.0f} % | {len(ev)} breaks in {secs-2} s at {[round(float(e)/44100, 1) for e in ev[:12]]} slips {[slip(e) for e in ev[:12] if e+900 < len(x)]} | late {r['xruns']-r0['xruns']} dry {r['underrun']-r0['underrun']} full {r['overrun']-r0['overrun']} missed {r['missed']-r0['missed']} host {err.count('overrun')} held {r['held'] == b.want}")
b.setup(); b.cc(15, 120, 0); sys.stdout.flush(); os._exit(0)
