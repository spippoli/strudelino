"""PROTOTYPE. onecore.py HOST RESULTS.json OUTDIR: what one core loses as decided (mono supersaws), and what gives voices back. Writes the sounds of the listening page."""
import sys; import model, songs, loops, subprocess, os, numpy as np
from songs import cc
host, out = sys.argv[1], sys.argv[3]
def variant(name, budget, mono, f2, env, path=model.T+'/v', two=0):
    st, ev, L = songs.song(name, budget, two); st = [cc(15, 64+i, w) for i, w in enumerate(model.W)]+st
    for k, (pat, _, _, fx) in enumerate(songs.SONGS[name][1]):
        if mono and pat in ('chords', 'stab'): st.append(cc(k, 23, 0))
        if f2 and (pat == 'lead' or fx.get('fuzz') == 4): st.append(cc(k, 24, 2))
    for k in ('TRUEW', 'SHARED'): os.environ.pop(k, None)
    os.environ.update({k: '1' for k in env}); import re
    r = songs.render(host, path, st, loops.rep(ev, L, 2), 2*L, two); return list(map(int, re.findall(r'\d+', r)))
def fix(name, f2, sh, fx=True):
    f, plain = model.fuzz(name, 0)
    if f2: f = sum(4.4 for pat, _, _, x in songs.SONGS[name][1] if x.get('fuzz', {'linefuzz': 2, 'garage': 2, 'punkbass': 2, 'lead': 4}.get(pat, 0)))
    return model.FIX[0]+f+(1.6*plain if sh else 0)
for label, mono, f2, sh, c in (('stereo, as measured', 0, 0, 0, 75), ('mono supersaws', 1, 0, 0, 75), ('+ shared mixing', 1, 0, 1, 75), ('+ fuzz always at 2x', 1, 1, 1, 75), ('+ ceiling 85', 1, 1, 1, 85)):
    o = []
    for n in songs.SONGS:
        r = variant(n, int(c-fix(n, f2, sh)), mono, f2, ('TRUEW', 'SHARED') if sh else ('TRUEW',)); o.append(f'{n} {r[2]/r[0]*100:3.0f} (tails {r[1]/r[0]*100:3.0f})')
    print(f'one core, {label:22} held notes cut %: '+'  '.join(o))
def mp3(n, tag):
    L = songs.song(n)[2]; x = np.fromfile(model.T+'/v', '<f4').reshape(-1, 2)[int(L*44117):]; x = x/1.4
    x.astype('<f4').tofile(model.T+'/x'); subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', '44117', '-ac', '2', '-i', model.T+'/x', f'{out}/{n}-{tag}.wav'], check=True)
for n in songs.SONGS:
    variant(n, 0, 0, 0, ('TRUEW',)); mp3(n, 'all')
    f = model.FIX[1]+model.fuzz(n, 1)[0]; r = variant(n, int((75-f)*2), 0, 0, ('TRUEW',), two=1); mp3(n, 'two'); a = r[2]/r[0]
    r = variant(n, int(75-fix(n, 0, 1)), 1, 0, ('TRUEW', 'SHARED')); mp3(n, 'one'); print(n, 'page: two cores cut %.0f %%, one core %.0f %%' % (a*100, r[2]/r[0]*100))
