"""PROTOTYPE. Records smooth low notes over USB at several loads and counts jumps a smooth sound cannot have."""
import sys, time, wave, subprocess, threading, numpy as np
from bench import Dev, BUDGET, card, flood
d = Dev(); time.sleep(.4)
for cores, n, secs in ((0, 5, 20), (0, 8, 20), (0, 13, 60), (1, 26, 120)):
    d.setup(osc=0, space=1, kern=2, cores=cores, screen=1, voices=n); d.cc(74, 64); time.sleep(.5)
    x0 = d.read()['xruns']; d.cc(30, 0)
    p = subprocess.run(['arecord', '-D', f'hw:{card()},0', '-f', 'S16_LE', '-r', '44100', '-c', '2', '-d', str(secs), '/tmp/voicecost-u.wav'], capture_output=True, text=True)
    r = d.read(); w = wave.open('/tmp/voicecost-u.wav'); x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2)[:, 0].astype(float)
    j = abs(np.diff(x, 3)); t = np.where(j > 12*np.median(j)+6)[0]; ev = t[np.insert(np.diff(t) > 200, 0, True)] if len(t) else t
    print(f"cores {cores+1} voices {n:2} held {r['held']} load {r['us']/BUDGET*100:.0f} % worst {r['max']/BUDGET*100:.0f} % late {r['xruns']-x0} rms {x.std():.0f} jumps {len(ev)} in {secs} s, at s {np.round(ev[:8]/44100, 1).tolist()} host overruns {p.stderr.count('overrun')}; misread {r['bad']} gave up {r['gave_up']} core2 {r['cpu2']}", flush=True)
d.setup(); sys.stdout.flush(); import os; os._exit(0)
