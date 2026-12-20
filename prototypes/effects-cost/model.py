"""PROTOTYPE. model.py HOST RESULTS.json: does the cost model predict the loads measured on the FM-1, and what would a corrected budget and shared mixing give?"""
import sys, os, json, re, tempfile, songs, loops
from songs import cc
host, res = sys.argv[1], json.load(open(sys.argv[2])); T = tempfile.mkdtemp(); p = lambda g, n: res[g][n]['pct']
W = [13, 10, 40, 47, 10, 10, 9, 8]; FIX = (p('fixed', 'all: buses, down-sampling, effects, limiter'), p('fixed', 'all, on two cores'))
def fuzz(name, two):
    l = []
    for pat, _, _, fx in songs.SONGS[name][1]:
        f = fx.get('fuzz', {'linefuzz': 2, 'garage': 2, 'punkbass': 2, 'lead': 4}.get(pat, 0)); l += [p('fuzz', f'{f}x on 4 Parts, each')] if f else []
    return max(sum(l[0::2]), sum(l[1::2])) if two else sum(l), 4-len(l)
def run(name, budget, two, **env):
    st, ev, L = songs.song(name, budget, two); st = [cc(15, 64+i, w) for i, w in enumerate(W)]+st
    for k in ('TRUEW', 'SHARED'): os.environ.pop(k, None)
    os.environ.update({k: '1' for k in env}); r = songs.render(host, T+'/m', st, loops.rep(ev, L, 2), 2*L, two)
    return dict(zip(('notes', 'tails', 'held', 'peak', 'avg', 'max'), map(int, re.findall(r'\d+', r))))
if __name__ == '__main__':
    print('model against the FM-1: average and worst load, %')
    for two in (0, 1):
        for n in songs.SONGS:
            m = res['songs'][f'{n} {two+1} core, ceiling 75']; r = run(n, m['budget'], two); f = FIX[two]+fuzz(n, two)[0]
            print(f"  {two+1} core {n:8} model {f+r['avg']/10/(1+two):5.1f} {f+r['max']/10/(1+two):5.1f}   FM-1 {m['avg']:5.1f} {m['worst']:5.1f}")
    print('held notes cut, % of notes (model\'s worst load), with a budget that counts drums right')
    for sh in (0, 1):
        for two, c in ((0, 75), (0, 85), (1, 75), (1, 85)):
            o = []
            for n in songs.SONGS:
                fz, plain = fuzz(n, two); f = FIX[two]+fz+(1.6*plain/(1+two) if sh else 0); b = int((c-f)*(1+two))
                r = run(n, b, two, TRUEW=1, **({'SHARED': 1} if sh else {})); o.append(f"{n} {r['held']/r['notes']*100:3.0f} ({f+r['max']/10/(1+two):.0f})")
            print(f"  {'shared mixing  ' if sh else 'each note mixed'} {two+1} core ceiling {c}: "+'  '.join(o))
