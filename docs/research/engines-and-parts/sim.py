"""Plays the events of corpus.py on a model of the Device's voices and prints the tables of the note.

python3 -I sim.py EVENTS.json [section ...]       sections: corpus need policy steal cost parts tempo
A model only: it knows loads and envelopes, not sound. Costs are in % of one core. SPDX-License-Identifier: GPL-3.0-or-later"""
import collections, json, math, re, statistics as st, sys

# --- measured on the Device in issue #8 (2x oversampling, filter C). Two and three saws had 0.4 points too much.
SAW, SAWS2, SAWS3, SUPER_MONO, SUPER_STEREO, LADDER = 5.8, 6.8, 7.8, 11.7, 17.5, .6
FIXED = 1.9 + 4.2 + 3.7 + 3 * 1.0      # no voices; delay and reverb; one fuzz; three more down-sampled channels (two sends, right side)
CEILING = 75.                          # highest clean USB recording was at 82 %
# --- measured on the Device with prototypes/drum-fm-cost. Three cases: all drums at 1x; hats and cymbals at 1x, the rest at 2x; all at 2x.
# FM with filter C: two sines, two sines, three sines
METAL, SNARE, CLAP, SKIN = (1.52, 1.52, 3.05), (2.44, 4.88, 4.88), (1.26, 2.52, 2.52), (1.50, 3.01, 3.01)
DRUM_COST = dict(hh=METAL, oh=METAL, cr=METAL, rd=METAL, sh=METAL, cb=METAL, tb=METAL, sd=SNARE, rim=SNARE, cp=CLAP)     # every other name: SKIN
CASES = ('drums at 1x, FM two sines', 'hats at 1x, FM two sines', 'drums at 2x, FM three sines')
GUESS = {'drum': (2.44, 3.01, 4.88), 'fm': (6.41, 6.41, 7.40)}      # 'drum' here only sizes the fixed policy
# natural length of a drum in seconds, our guess
DRUM = dict(bd=.35, sd=.22, hh=.07, oh=.35, cp=.25, rim=.06, lt=.4, mt=.35, ht=.3, cr=1.2, rd=.8, sh=.08, cb=.25, tb=.15, perc=.2, misc=.2, fx=.3, sbd=.5, goabd=.5)
SYNTH = {'sawtooth': 'saw', 'saw': 'saw', 'supersaw': 'super', 'triangle': 'tri', 'tri': 'tri', 'square': 'pulse', 'sqr': 'pulse', 'pulse': 'pulse', 'sine': 'sine', 'sin': 'sine',
         'white': 'noise', 'pink': 'noise', 'brown': 'noise', 'crackle': 'noise'}

def classify(e):
    """(kind, drum name): what the Device would do with this event's sound"""
    s = e.get('s')
    if s is None: return 'tri', None
    s = str(s); tail = s.lower().split('_')[-1].split(':')[0]
    if s.startswith('gm_'): return 'gm', None
    if tail in DRUM: return 'drum', tail
    if s in SYNTH: return ('fm' if num(e.get('fmi'), 0) else SYNTH[s]), None
    return ('gm' if s == 'piano' else 'sample'), None

def num(x, d):
    try: x = float(x); return x if math.isfinite(x) else d
    except (TypeError, ValueError): return d

class Model:
    def __init__(s, cores=2, stereo=False, guess=1, fallback=True, tail=1., ceiling=CEILING, drum1=True):
        s.cores, s.stereo, s.guess, s.fallback, s.tail, s.drum1 = cores, stereo, guess, fallback, tail, drum1
        s.room = [ceiling - FIXED] + [ceiling] * (cores - 1); s.ceiling = ceiling
    def cost(s, kind, e):
        if kind == 'drum': return DRUM_COST.get(classify(e)[1], SKIN)[s.guess]
        if kind in GUESS: return GUESS[kind][s.guess]
        c = {'super': SUPER_STEREO if s.stereo else SUPER_MONO, 'pulse': SAWS2, 'gm': SAWS2}.get(kind, SAW)     # sine, triangle and noise: assumed not above one saw
        if kind == 'super' and num(e.get('unison'), 5) <= 3: c = SAWS3
        return c + (LADDER if e.get('ftype') in ('ladder', 1) else 0)

class V:
    __slots__ = 't gate end a d s r amp cost part note key'.split()
    def level(v, t):
        x = t - v.t
        if v.a < 0: return v.amp * math.exp(-6.9 * x / v.d)                  # a drum: -60 dB at its length
        def env(x): return x / v.a if x < v.a else 1 + (v.s - 1) * (x - v.a) / v.d if x < v.a + v.d else v.s
        if t < v.gate: return v.amp * env(x)
        return v.amp * env(v.gate - v.t) * max(0., 1 - (t - v.gate) / v.r)

def voices(p, m):
    """events -> voices in time order, release included"""
    out = []
    for e in p['events']:
        kind, drum = classify(e)
        if kind == 'sample' or (kind == 'gm' and not m.fallback): continue
        v = V(); v.t = e['t']; v.cost = m.cost(kind, e); v.note = e.get('note')
        v.amp = max(0., num(e.get('gain'), .8)) * max(0., num(e.get('velocity'), 1)) * num(e.get('postgain'), 1)
        if kind == 'drum':
            v.a, v.d, v.s, v.r = -1, DRUM[drum], 0, 0; v.gate = v.t + .3 * v.d; v.end = v.t + v.d; v.part = 'drums'; v.key = drum
        else:
            A, D, S, R = (e.get(k) for k in ('attack', 'decay', 'sustain', 'release'))
            if (A, D, S, R) == (None,) * 4: A, D, S, R = .001, .05, .6, .01
            v.a = max(.001, num(A, .001)); v.d = max(.001, num(D, .001)); v.r = max(.01, num(R, .01)) * m.tail
            v.s = min(1., num(S, .001 if D is not None else 1.))
            v.gate = v.t + max(.001, e['d']); v.end = v.gate + v.r
            if v.s <= .001: v.end = min(v.end, v.t + v.a + v.d); v.gate = min(v.gate, v.end)       # silent before its end: give it back
            v.part = line(e, kind); v.key = None
        if v.amp > 0: out.append(v)
    out.sort(key=lambda v: v.t)
    return out

def line(e, kind):
    """one musical line: the `$:` line if there is one, the sound, the orbit and which controls are set"""
    return (e.get('_line'), e.get('s'), e.get('orbit'), e['keys'])

def fits(costs, room):
    """can the two cores share these voices? largest first, into the emptier core"""
    if sum(costs) > sum(room): return False
    if len(room) == 1: return True
    left = list(room)
    for c in sorted(costs, reverse=True):
        i = 0 if left[0] >= left[1] else 1
        if left[i] < c: return False
        left[i] -= c
    return True

# --- stealing: which of the candidates goes. Released voices always before held ones, except in 'oldest' and 'quietest'
def pick(rule, c, v, t):
    rel = [o for o in c if t >= o.gate]; same = [o for o in c if o.part == v.part]
    if rule == 'oldest': return min(c, key=lambda o: o.t)
    if rule == 'quietest': return min(c, key=lambda o: o.level(t))
    if rule == 'released, oldest first': return min(rel or c, key=lambda o: o.t)
    if rule == 'same Part first':
        srel = [o for o in same if t >= o.gate]
        return min(srel or same or rel or c, key=lambda o: o.t)
    if rel: return min(rel, key=lambda o: o.level(t))
    if rule == 'released, quietest first; then oldest': return min(c, key=lambda o: o.t)
    use = collections.Counter()                                     # 'released, quietest first; then largest Part'
    for o in c: use[o.part] += o.cost
    use[v.part] += v.cost
    top = max((o.part for o in c), key=lambda p: use[p])
    return min((o for o in c if o.part == top), key=lambda o: o.t)
RULES = ['oldest', 'quietest', 'released, oldest first', 'same Part first', 'released, quietest first; then oldest', 'released, quietest first; then largest Part']
BEST = RULES[-1]

def play(vs, m, policy=('cost',), rule=BEST):
    """policy: ('none',) | ('cost',) | ('pool', voices) | ('fixed', drum voices, [voices per other Part])"""
    on, r = [], collections.Counter(); peak = 0.; parts = {}
    for v in vs:
        t = v.t; on = [o for o in on if o.end > t + 1e-9]
        if m.drum1 and v.key: on = [o for o in on if o.key != v.key]           # one voice per drum name: a new hit takes over
        r['notes'] += 1
        if policy[0] == 'fixed':
            n = len(policy[2]); slot = -1 if v.part == 'drums' else parts.setdefault(v.part, len(parts) % n)   # more lines than Parts: they share
            mine = lambda o: (-1 if o.part == 'drums' else parts[o.part]) == slot
            full = lambda: sum(map(mine, on)) >= (policy[1] if slot < 0 else policy[2][slot])
        elif policy[0] == 'pool': mine = lambda o: True; full = lambda: len(on) >= policy[1]
        elif policy[0] == 'cost': mine = lambda o: True; full = lambda: not fits([o.cost for o in on] + [v.cost], m.room)
        else: full = lambda: False
        while full():
            o = pick(rule, [o for o in on if mine(o)], v, t); loud = max(x.level(t) for x in on)
            r['stolen'] += 1; r['held'] += t < o.gate; r['held drums'] += t < o.gate and o.part == 'drums'
            r['audible'] += o.level(t) > .1 * loud and o.level(t) > 0
            r['alone'] += t < o.gate and o.part != 'drums' and not any(x is not o and x.part == o.part for x in on)     # a whole line falls silent
            on.remove(o)
        on.append(v); r['most'] = max(r['most'], len(on)); peak = max(peak, sum(o.cost for o in on))
    r['peak'] = (peak + FIXED) / m.cores
    return r

# --- tables
def q(xs, f): xs = sorted(xs); return xs[min(len(xs) - 1, int(f * len(xs)))] if xs else float('nan')
def groups(ps):
    pub = [p for p in ps if p['group'] != 'G' and p['events']]
    syn = [p for p in pub if (k := collections.Counter(classify(e)[0] for e in p['events'])) and not k['gm'] and not k['sample'] and sum(k.values()) > k['drum']]
    ours = [p for p in ps if p['group'] == 'G']
    return [('published', pub), ('published, synths and drums only', syn), ('ours, sparse', [p for p in ours if 'sparse' in p['name']]), ('ours, dense', [p for p in ours if 'dense' in p['name']])]
def table(head, rows):
    print('| ' + ' | '.join(head) + ' |\n|' + '---|' + '--:|' * (len(head) - 1))
    for r in rows: print('| ' + ' | '.join(str(x) for x in r) + ' |')
    print()
def summary(ps, m, policy, rule=BEST):
    rs = [r for p in ps if (vs := voices(p, m)) and (r := play(vs, m, policy, rule))]
    n = sum(r['notes'] for r in rs); pc = lambda k: f"{100 * sum(r[k] for r in rs) / n:.1f}"
    bad = sum(1 for r in rs if r['held'] > .01 * r['notes'])
    return rs, dict(stolen=pc('stolen'), held=pc('held'), audible=pc('audible'), alone=pc('alone'), bad=f'{bad} of {len(rs)}', peak=f"{max(r['peak'] for r in rs):.0f}")

def s_corpus(ps):
    rows = []
    for g in 'SEO':
        a = [p for p in ps if p['group'] == g]; x = [p for p in a if p['events']]
        kinds = [collections.Counter(classify(e)[0] for e in p['events']) for p in x]
        rows.append([g, len(a), len(x)] + [sum(1 for k in kinds if k[z]) for z in ('drum', 'gm', 'super', 'fm', 'sample')])
    table(['Group', 'Patterns', 'Ran', 'with drum names', 'with `gm_*` or piano', 'with `supersaw`', 'with FM', 'with other samples'], rows)
    c = collections.Counter(); tot = collections.Counter()
    for p in ps:
        if p['group'] == 'G': continue
        for k in {classify(e)[0] for e in p['events']}: c[k] += 1
        for e in p['events']: tot[classify(e)[0]] += 1
    cover = collections.Counter()
    for p in ps:
        if p['group'] == 'G' or not p['events']: continue
        k = {classify(e)[0] for e in p['events']}
        cover['some other samples' if 'sample' in k else 'all, if gm_* and piano get a fallback' if 'gm' in k else 'all, without any fallback'] += 1
    table(['Sounds the Device could play', 'Patterns'], [[a, b] for a, b in cover.most_common()])
    print('patterns / events by kind', dict(c), dict(tot), '\n')
    # event overlap of Strudel's tunes over the whole extract. Issue #4 used the test's own lengths, mostly one cycle
    for rel in (0, 1):
        pk = []
        for p in [p for p in ps if p['coll'] == 'strudel' and not p['name'].startswith('examples')]:
            x = sorted([(e['t'], 1) for e in p['events']] + [(e['t'] + e['d'] + rel * num(e.get('release'), .01) - 1e-9, -1) for e in p['events']])
            n = top = 0
            for _, d in x: n += d; top = max(top, n)
            pk.append(top)
        print('tunes', len(pk), 'release' if rel else 'plain', 'median', st.median(pk), '<=8:', sum(x <= 8 for x in pk), '<=16:', sum(x <= 16 for x in pk), 'max', max(pk))
    print()

def s_tempo(ps):
    """how much of the corpus looks like our genres"""
    rows = []
    for name, f in (('kick on all four beats, 120 to 150', lambda b, four, sk: four and 120 <= b <= 150), ('broken kick with a backbeat, 125 to 140', lambda b, four, sk: sk and 125 <= b <= 140), ('160 to 200, any kick', lambda b, four, sk: (four or sk) and 160 <= b <= 200)):
        hit = []
        for p in groups(ps)[0][1]:
            bd = collections.Counter(); sn = collections.Counter(); bars = p['cycles']; bar = 1 / p['cps']
            for e in p['events']:
                k = classify(e)[1]; x = round((e['t'] / bar % 1) * 16) % 16
                if k == 'bd': bd[x] += 1
                if k in ('sd', 'cp', 'rim'): sn[x] += 1
            four = all(bd[x] > .4 * bars for x in (0, 4, 8, 12)); sk = bd[0] > .4 * bars and not four and sn[4] > .4 * bars and sn[12] > .4 * bars
            if f(240 * p['cps'], four, sk): hit.append(p)
        rows.append([name, len(hit), sum(1 for p in hit if any(classify(e)[0] == 'super' for e in p['events'])), sum(1 for p in hit if any(classify(e)[0] == 'gm' for e in p['events'])), ', '.join(p['coll'].split('__')[0] + '/' + p['name'] for p in hit[:40])])
    table(['Looks like (4 beats a cycle assumed)', 'Patterns', 'with supersaw', 'with `gm_*`', 'names'], rows)

def s_need(ps):
    rows = []
    for name, g in groups(ps):
        for st_ in (False, True):
            m = Model(stereo=st_); rs = [play(vs, m, ('none',)) for p in g if (vs := voices(p, m))]
            mv = [r['most'] for r in rs]; load = [r['peak'] * 2 for r in rs]
            one, two = CEILING, 2 * CEILING
            rows.append([name, 'stereo' if st_ else 'mono', len(rs), f'{st.median(mv):.0f} / {q(mv, .9)} / {max(mv)}', f'{st.median(load):.0f} / {q(load, .9):.0f} / {max(load):.0f}', f'{100 * sum(x <= one for x in load) / len(load):.0f} %', f'{100 * sum(x <= two for x in load) / len(load):.0f} %'])
    table(['Patterns', 'Supersaw', 'Count', 'Voices at the peak: median / p90 / max', 'Load at the peak, % of one core', 'Never over one core', 'Never over two cores'], rows)

def policies(cores, stereo):
    w = SUPER_STEREO if stereo else SUPER_MONO; m = Model(cores, stereo)
    safe = sum(int(r / w) for r in m.room); d = 3 if cores == 1 else 4
    left = int((m.room[0] - d * GUESS['drum'][1]) / w) + (int(m.room[1] / w) if cores == 2 else 0)
    per = [left // 3 + (i < left % 3) for i in range(3)] if left >= 3 else [1] * max(1, left)
    sawn = sum(int(r / SAW) for r in m.room)
    return [(f'fixed: {d} drums + {" + ".join(map(str, per))}', ('fixed', d, per)), (f'pool of {safe}, safe for supersaws', ('pool', safe)), (f'pool of {sawn}, right for saws', ('pool', sawn)), ('budget by cost', ('cost',))]
def s_policy(ps):
    for cores, stereo in ((1, False), (1, True), (2, False), (2, True)):
        print(f'**{cores} core{"s" * (cores - 1)}, {"stereo" if stereo else "mono"} supersaw**\n'); rows = []
        for pn, pol in policies(cores, stereo):
            row = [pn]; pk = 0
            for name, g in groups(ps):
                _, s = summary(g, Model(cores, stereo), pol); row.append(f"{s['stolen']} / {s['held']}"); pk = max(pk, int(s['peak']))
                if name.startswith('published,'): bad = s['bad']
            rows.append(row + [bad, f'{pk} %'])
        table(['Policy'] + [f'{n}' for n, _ in groups(ps)] + ['Synth patterns losing over 1 % held', 'Peak load per core'], rows)

def s_steal(ps):
    for cores in (1, 2):
        print(f'**{cores} core{"s" * (cores - 1)}, mono supersaw, budget by cost**: stolen / while held / stolen above -20 dB of the loudest voice / last voice of its line, % of notes\n')
        table(['Rule'] + [n for n, _ in groups(ps)], [[r] + ['{stolen} / {held} / {audible} / {alone}'.format(**summary(g, Model(cores), ('cost',), r)[1]) for _, g in groups(ps)] for r in RULES])

def s_cost(ps):
    rows = []
    G = groups(ps)
    cases = [('base case', {})] + [(CASES[i], dict(guess=i)) for i in (0, 2)] + [
        ('`gm_*` and piano silent', dict(fallback=False)), ('tails twice as long', dict(tail=2.07)), ('every drum hit its own voice', dict(drum1=False)), ('ceiling 82 %', dict(ceiling=82.)), ('ceiling 65 %', dict(ceiling=65.))]
    for cn, kw in cases:
        row = [cn]
        for cores in (1, 2):
            for _, g in (G[1], G[2], G[3]): row.append('{held}'.format(**summary(g, Model(cores, **kw), ('cost',))[1]))
        rows.append(row)
    table(['Case: held voices stolen, % of notes'] + [f'{c} core{"s" * (c - 1)}: {n}' for c in (1, 2) for n in ('published synths', 'sparse', 'dense')], rows)
    print('does the order of the policies change? held stolen on the dense patterns and on published synth patterns\n'); rows = []
    for cores in (1, 2):
        for pn, pol in policies(cores, False):
            row = [f'{cores}: {pn}']
            for i in range(3):
                a = [summary(G[k][1], Model(cores, guess=i), pol)[1] for k in (1, 3)]
                row.append(f"{a[0]['held']} / {a[1]['held']}, peak {max(int(x['peak']) for x in a)} %")
            rows.append(row)
    table(['Cores: policy', 'drums and FM cheap', 'middle', 'expensive'], rows)

def s_parts(ps):
    rows = []
    for name, g in groups(ps):
        for what, f in (('sound names, no drums', lambda e, k: None if k in ('drum', 'sample') else str(e.get('s'))), ('lines, no drums', lambda e, k: None if k in ('drum', 'sample') else line(e, k)), ('lines, synths only', lambda e, k: None if k in ('drum', 'sample', 'gm') else line(e, k)), ('Engines', lambda e, k: {'drum': 'D', 'fm': 'F', 'sample': None}.get(k, 'S')), ('drum names', lambda e, k: classify(e)[1])):
            peak = []
            for p in g:
                by = collections.defaultdict(set)
                for e in p['events']:
                    x = f(e, classify(e)[0])
                    if x is None: continue
                    a = int(e['t'] * p['cps'] + 1e-6)
                    for c in range(a, max(a + 1, math.ceil((e['t'] + e['d']) * p['cps'] - 1e-6))): by[c].add(x)
                if by: peak.append(max(map(len, by.values())))
            if peak: rows.append([name, what, len(peak), st.median(peak), q(peak, .9), max(peak)] + [f'{100 * sum(x <= n for x in peak) / len(peak):.0f} %' for n in (2, 3, 4, 6, 8)])
    table(['Patterns', 'Counted in one cycle', 'Count', 'median', 'p90', 'max', 'at most 2', '3', '4', '6', '8'], rows)
    orb = [len({e.get('orbit', 1) for e in p['events']}) for p in groups(ps)[0][1]]; print('orbits per published pattern', sorted(collections.Counter(orb).items()))

if __name__ == '__main__':
    ps = json.load(open(sys.argv[1]))
    print(f'fixed load {FIXED:.1f} %, room for voices: one core {Model(1).room}, two cores {Model(2).room}\n')
    for s in sys.argv[2:] or ['corpus', 'tempo', 'need', 'parts', 'policy', 'steal', 'cost']:
        print(f'### {s}\n'); globals()['s_' + s](ps)
