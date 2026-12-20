"""PROTOTYPE. python analyse.py OUT : evenness of the recorded clicks, and the shared clock against a straight line."""
import sys, glob, json, wave, numpy as np
from pathlib import Path
out = sys.argv[1]
FS = 44117.647
def onsets(x):
    x = abs(x.astype(float)); th = max(x.max()*.25, 200); i = np.where(x > th)[0]
    return i[np.insert(np.diff(i) > 1500, 0, True)] if len(i) else i
for f in sorted(glob.glob(out+'/*.wav')):
    w = wave.open(f); x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2)
    for c, how in ((0, 'timed'), (1, 'on arrival')):
        t = onsets(x[:, c])/FS*1000
        if len(t) < 20: continue
        k = np.round((t-t[0])/125); p = np.polyfit(k, t, 1)
        for _ in range(3): r = t-np.polyval(p, k); g = abs(r-np.median(r)) < 4*max(np.std(r), .05); p = np.polyfit(k[g], t[g], 1)
        r = t-np.polyval(p, k); r -= np.median(r); d = np.diff(t)[np.diff(k) == 1]-p[0]
        print(f'{Path(f).stem:22} {how:10} n {len(t):3} missing {int(k[-1]+1-len(t)):2}  sd {r.std():5.2f}  p95 {np.percentile(abs(r), 95):5.2f}  worst {abs(r).max():6.2f} ms | gap sd {d.std():5.2f} | every {p[0]:.4f} ms')
for f in sorted(glob.glob(out+'/clock-*.json')):
    p = json.load(open(f)); s, r, a, b, off, rtt = (np.array([q[k] for q in p]) for k in ('s', 'r', 'a', 'b', 'off', 'rtt'))
    m = (s+r)/2; lo = b-r*1000; hi = a-s*1000            # the true offset lies between these two
    t0 = m[0]; best = None
    # the line with the most room on both sides: maximise e with lo+e <= line <= hi-e
    from scipy.optimize import linprog
    x = (m-t0)/1000; base = np.median((lo+hi)/2); n = len(x)
    A = np.r_[np.c_[-np.ones(n), -x, np.ones(n)], np.c_[np.ones(n), x, np.ones(n)]]; B = np.r_[-(lo-base), hi-base]
    l = linprog([0, 0, -1], A_ub=A, b_ub=B, bounds=[(None, None)]*3); o, k, e = l.x
    err = (off-(base+o+k*x))/1000; err = err[8:]
    print(f'{Path(f).stem:14} {n} pings over {x[-1]/60:.1f} min  drift {k:.2f} ppm  round trip median {np.median(rtt):.2f} worst {rtt.max():.1f} ms | line uncertain by {e/1000:.2f} ms | clock error: mean {err.mean():+.3f}  sd {err.std():.3f}  worst {abs(err).max():.2f}  worst against its own mean {abs(err-err.mean()).max():.2f} ms')
