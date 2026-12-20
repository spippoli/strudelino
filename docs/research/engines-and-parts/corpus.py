"""Collects the patterns of issue #4, plus ours in genres/, and turns each into a list of events.

python3 -I corpus.py STRUDEL EXTERNAL OUT.json [CYCLES]
  STRUDEL   checkout of codeberg.org/uzu/strudel at 226316f, after `pnpm install`
  EXTERNAL  folder with the public collections, one checkout each, named owner__repo (commits: see the note of issue #4)

The published patterns are untrusted JavaScript, so each one runs in a bubblewrap sandbox with no network, no home
folder and a read-only system. SPDX-License-Identifier: GPL-3.0-or-later"""
import concurrent.futures as cf, json, os, re, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
rd = lambda p: open(p, encoding='utf8', errors='replace').read()

def unescape(t):
    """the text of a JavaScript template literal"""
    return re.sub(r'\\(.)', lambda m: {'n': '\n', 't': '\t'}.get(m[1], m[1]), t, flags=re.S)

def collect(strudel, ext):
    """the same selection as issue #4: (group, collection, name, code)"""
    out = []
    for m in re.finditer(r'export const (\w+) = `(.*?)`;', rd(strudel + '/website/src/repl/tunes.mjs'), re.S):
        out.append(('S', 'strudel', m[1], unescape(m[2])))
    for i, m in enumerate(re.finditer(r'`((?:\\.|[^`\\])*)`', rd(strudel + '/website/src/examples.mjs'), re.S)):
        out.append(('S', 'strudel', f'examples{i}', unescape(m[1])))
    for c in sorted(os.listdir(ext)):
        if c.startswith(('MikkoNumminen', 'terryds')): continue      # left out by issue #4
        for d, _, fs in os.walk(f'{ext}/{c}'):
            if '/.git' in d or '/functions' in d: continue
            for f in sorted(fs):
                if f.startswith('.') or re.search(r'(README\.md|\.(json|png|html|ya?ml|mp3|gitignore)|LICENSE|utils\.js|_Funcs\.js)$', f, re.I): continue
                t = rd(f'{d}/{f}')
                if re.search(r'\b(s|sound|note|n)\s*\(', t): out.append(('E' if c.startswith('eefano') else 'O', c, f, t))
    seen, uniq = set(), []
    for g, c, n, t in out:
        k = (g, re.sub(r'\s+', '', t))
        if k not in seen: seen.add(k); uniq.append((g, c, n, t))
    for f in sorted(os.listdir(HERE + '/genres')):
        uniq.append(('G', 'ours', f, rd(f'{HERE}/genres/{f}')))
    return uniq

def run(strudel, code, cycles):
    strudel = os.path.realpath(strudel)
    cmd = ['bwrap', '--unshare-all', '--die-with-parent', '--clearenv', '--ro-bind', '/usr', '/usr', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
           '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--ro-bind', strudel, strudel, '--ro-bind', HERE, '/x',
           '/usr/bin/node', '--max-old-space-size=3000', '/x/extract.mjs', strudel, str(cycles)]
    try: p = subprocess.run(cmd, input=code.encode(), capture_output=True, timeout=90)
    except subprocess.TimeoutExpired: return {'error': 'timeout', 'events': []}
    try: return json.loads(p.stdout)
    except ValueError: return {'error': 'no output: ' + p.stderr.decode()[-300:], 'events': []}

if __name__ == '__main__':
    strudel, ext, dst = sys.argv[1:4]; cycles = int(sys.argv[4]) if len(sys.argv) > 4 else 64
    ps = collect(strudel, ext)
    with cf.ThreadPoolExecutor(max(1, os.cpu_count() // 2)) as ex:
        res = list(ex.map(lambda p: run(strudel, p[3], cycles), ps))
    json.dump([dict(group=p[0], coll=p[1], name=p[2], **r) for p, r in zip(ps, res)], open(dst, 'w'))
    for g in 'SEOG':
        r = [x for p, x in zip(ps, res) if p[0] == g]
        print(g, len(r), 'patterns;', sum(1 for x in r if x['events']), 'gave events;', sum(len(x['events']) for x in r), 'events')
    for p, x in zip(ps, res):
        if x.get('error') or not x['events']: print('  ', p[0], p[1], p[2], '|', len(x['events']), x.get('error'))
