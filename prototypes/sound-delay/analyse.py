"""PROTOTYPE. python analyse.py OUT : how much later than the browser's click the Device's hat is heard, from the microphone."""
import sys, glob, json, wave, numpy as np
from pathlib import Path
from scipy.signal import butter, sosfiltfilt
def onsets(x, fs):
    x = sosfiltfilt(butter(4, 4000, 'high', fs=fs, output='sos'), x); e = np.abs(x)
    k = int(fs*.0005); e = np.convolve(e, np.ones(k)/k, 'same'); n = np.median(e); out = []
    # the loudest 1 ms in each half second, then back to where it first rises past a quarter of that
    i = 0; w = int(.25*fs)
    while i < len(e):
        s = e[i:i+w]
        if len(s) < w: break
        j = i+int(np.argmax(s > 8*n)) if (s > 8*n).any() else -1
        if j < 0: i += w; continue
        seg = e[j:j+int(.03*fs)]; pk = seg.max(); a = j+int(np.argmax(seg > pk*.25)); out.append((a/fs*1000, pk/n)); i = a+w
    return np.array(out)
for f in sorted(glob.glob(sys.argv[1]+'/*.wav')):
    w = wave.open(f); fs = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, w.getnchannels())[:, 0].astype(float)
    o = onsets(x[fs:], fs)
    if len(o) < 10: print(Path(f).stem, 'only', len(o), 'onsets'); continue
    t, snr = o[:, 0], o[:, 1]
    # the browser's beats sit on a 1000 ms grid of the recording: take the phase most onsets with a partner share
    ph = t % 1000; best = max(ph, key=lambda p: (np.abs((ph-p+500) % 1000-500) < 4).sum()+(np.abs((ph-p-333.3+500) % 1000-500) < 60).sum())
    near = lambda c, w: [(q, t[q]-c) for q in [np.argmin(abs(t-c))] if abs(t[q]-c) < w]
    b, v, sn = [], [], []
    for c in np.arange(best, t[-1], 1000):
        p = near(c, 8); r = near(c+1000/3, 70)
        if p and r: b.append(t[p[0][0]]); v.append(t[r[0][0]]); sn.append((snr[p[0][0]], snr[r[0][0]]))
    b, v = np.array(b), np.array(v); late = v-b-1000/3; m = np.median(late); th = len(late)//3; q = len(late)//2
    L = json.load(open(f[:-3]+'json')); out = np.median([z['out'] for z in L])*1000
    sm = np.array([z['due']-z['target']*1000 for z in L]); raw = np.array([z['raw'] for z in L])
    w = [late[j:j+10].mean() for j in range(0, len(late)-9, 10)]; wr = [(raw-sm)[j:j+10].mean() for j in range(0, len(raw)-9, 10)]
    print(f'{Path(f).stem:13} n {len(late):3} median {m:+6.2f} ms  5-95 % {np.percentile(late,5):+6.2f} {np.percentile(late,95):+6.2f} | every 10 s', ' '.join(f'{z:+.1f}' for z in w), f'| browser beat sd {np.std(b-np.round((b-b[0])/1000)*1000):.2f}', f'| Chrome: output {out:.0f} ms; raw - smoothed offset', ' '.join(f'{z:+.1f}' for z in wr), f'raw sd {raw.std():.2f}')
    # the same notes, if the Library had averaged Chrome's readings itself (all so far, at most 60) instead of Strudel's smoothing
    k = min(len(late), len(raw)); own = np.array([raw[max(0, j-60):j+1].mean() for j in range(len(raw))]); r = late[:k]+(own-sm)[:k]
    print(f'{"":13} with our own average: median {np.median(r):+6.2f}, every 10 s', ' '.join(f'{r[j:j+10].mean():+.1f}' for j in range(0, k-9, 10)))
