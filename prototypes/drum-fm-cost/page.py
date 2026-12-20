"""PROTOTYPE. One self-contained listening page. python page.py HOST OUT.html [RECORDINGS]   (RECORDINGS: from bench.py all or loops)"""
import sys, os, io, json, base64, random, subprocess, wave, numpy as np
import loops
from check import render, loud, FS
HOST, OUT = sys.argv[1:3]; REC = sys.argv[3] if len(sys.argv) > 3 else None
snd = {}
def put(key, x, lufs=None, gain=1.):
    """FLAC in the page. lufs: matched loudness; otherwise one gain, so that a kit keeps its balance"""
    x = x*(10**((lufs-loud(x))/20) if lufs is not None else gain); pk = abs(x).max()
    if pk > .99: print(f'{key}: peak {pk:.2f}, turned down {20*np.log10(pk/.99):.1f} dB'); x = x*.99/pk
    if np.allclose(x[:, 0], x[:, 1]): x = x[:, :1]
    b = io.BytesIO(); w = wave.open(b, 'wb'); w.setnchannels(x.shape[1]); w.setsampwidth(2); w.setframerate(44100)
    w.writeframes(np.round(x*32767+np.random.default_rng(0).triangular(-1, 0, 1, x.shape)).astype('<i2').tobytes()); w.close()
    snd[key] = base64.b64encode(subprocess.run(['ffmpeg', '-v', 'error', '-f', 'wav', '-i', '-', '-f', 'flac', '-compression_level', '8', '-'], input=b.getvalue(), capture_output=True, check=True).stdout).decode()
def looped(t, over=None, cut=lambda e: e):
    s, ev, L = t; x = render(HOST, [cut(e) for e in s]+loops.rep(ev, L, 2), 2*L+.01); return x[round(L*FS):round(2*L*FS)]
def rec(name, L):
    w = wave.open(f'{REC}/{name}.wav'); x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2)/32768.
    on = np.where(abs(x).max(1) > .01)[0][0]+round(L*44100); return x[on:on+round(L*44100)]
def play(key, label): return f'<button class="p" data-s="{key}">{label}</button>'
def verdict(key, name): return f'<span class="v" data-k="{key}" data-n="{name}"><button title="good">✓</button><button title="nearly">~</button><button title="no">✗</button><input placeholder="note"></span>'
T = {'techno': 'Techno', 'trance': 'Trance', 'garage': '2-step / garage', 'punk': 'Synth punk'}
WHAT = {'techno': ('techno line with fuzz', 'FM stab'), 'trance': ('supersaw chords', 'FM bell'), 'garage': ('garage bass', 'FM bass'), 'punk': ('punk bass', 'FM lead')}
h = '<h2>1. In context</h2><p>Start here. Versions of one row keep the place in the loop.</p>'
for k in loops.KITS:
    h += f'<div class="row"><b>{T[k]}</b>'
    for n, l in ((k, 'drums'), (k+'+synth', '+ '+WHAT[k][0]), (k+'+fm', '+ '+WHAT[k][1])):
        t = loops.loop(n); put(n, looped(t), -18); h += play(n, l)
        if REC and os.path.exists(f'{REC}/{n}.wav'): put(n+' FM-1', rec(n, t[2]), -18); h += play(n+' FM-1', l+' (FM-1)')
    h += verdict('kit '+k, T[k]+' kit')+'</div>'
for n, l in (('garage+organ', 'Garage, bass and FM organ'), ('trance+all', 'Trance, chords and FM bell')): put(n, looped(loops.loop(n)), -18); h += f'<div class="row"><b>{l}</b>{play(n, "play")}{verdict(n, l)}</div>'
h += '<h2>2. Each drum</h2><p>Four hits, the third one soft; crash and ride only two, soft then loud. Levels inside a kit are as in the loop.</p><table><tr><th></th>'+''.join(f'<th>{T[k]}</th>' for k in loops.KITS)+'</tr>'
NAME = dict(bd='bass drum', sd='snare', hh='closed hat', oh='open hat', cp='clap', rim='rimshot', lt='low tom', mt='mid tom', ht='high tom', cr='crash', rd='ride')
for s in loops.SOUNDS:
    h += f'<tr><th>{s}<small>{NAME[s]}</small></th>'
    for k in loops.KITS: key = f'{k} {s}'; _, ev, L = t = loops.shot(k, s); put(key, render(HOST, t[0]+[(a+.01, *b) for a, *b in ev], L+.3), gain=1.5); h += f'<td>{play(key, "play")}{verdict(key, key)}</td>'
    h += '</tr>'
h += '</table><h2>3. FM alone</h2>'
CODE = {'bass': 's("sine").fm(3).fmh(1).fmdecay(.18).fmsustain(.12), with the 12 dB filter', 'organ': 's("sine").fm(1.2).fmh(2).fmdecay(.05).fmsustain(.35)', 'bell': 's("sine").fm(2.5).fmh(3.5).fmdecay(.35).fmsustain(.05)',
        'stab': 's("sine").fm(5).fmh(1.41).fmdecay(.14).fmsustain(.1), with the 12 dB filter', 'lead': 's("sine").fm(6).fmh(.5).fm2(1.5).fmh2(3).fmdecay(.4).fmsustain(.5), with the 12 dB filter'}
for n in loops.FMP: put('fm '+n, looped(loops.fmsolo(n)), -18); h += f'<div class="row"><b>{n}</b>{play("fm "+n, "play")}{verdict("fm "+n, "FM "+n)}<code>{CODE[n]}</code></div>'
h += '<h2>4. Cheap or clean?</h2><p>The same drums with and without 2x oversampling, which should cost about twice as much. A and B are shuffled in each row; the copied text says which was which. "Same" is a useful answer.</p>'
rng = random.Random(9); AB = {}
for k, s, l in (('techno', 'hh', 'Techno closed hat'), ('trance', 'oh', 'Trance open hat'), ('techno', 'rd', 'Techno ride'), ('punk', 'sd', 'Punk snare'), ('techno', None, 'Techno drums'), ('trance', None, 'Trance drums')):
    key = f'{k} {s or "loop"}'; o = [1, 2]; rng.shuffle(o); AB[key] = dict(A=f'{o[0]}x', B=f'{o[1]}x'); h += f'<div class="row"><b>{l}</b>'
    for q, ov in zip('AB', o):
        if s: _, ev, L = t = loops.shot(k, s, ov); x = render(HOST, t[0]+[(a+.01, *b) for a, *b in ev], L+.3)
        else: x = looped(loops.loop(k, over=ov))
        put(f'ab {key} {q}', x, -20); h += play(f'ab {key} {q}', q)
    h += f'<span class="v ab" data-k="ab {key}" data-n="{l}, 1x against 2x"><button>A better</button><button>B better</button><button>same</button><input placeholder="note"></span></div>'
page = '''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Drums and FM</title><style>
:root{color-scheme:light dark;--l:#8886;--on:#b4521a}body{font:16px/1.5 system-ui,sans-serif;max-width:70em;margin:2em auto 6em;padding:0 1em}h1{font-size:1.5em;margin:0}h2{font-size:1.15em;margin:2em 0 .2em}p{margin:.2em 0 .8em;max-width:46em}
button,input{font:inherit;color:inherit;background:none;border:1px solid var(--l);border-radius:5px;padding:.25em .6em}button{cursor:pointer}button:hover{border-color:currentColor}.p.on{background:var(--on);border-color:var(--on);color:#fff}
.row{display:flex;flex-wrap:wrap;gap:.4em;align-items:center;padding:.5em 0;border-top:1px solid var(--l)}.row>b{min-width:11em}.v{display:inline-flex;gap:.2em;margin-left:auto}.v button{padding:.25em .5em}.v button.on{background:#2b7a4b;border-color:#2b7a4b;color:#fff}.v button.on:nth-of-type(2){background:#8a6a10;border-color:#8a6a10}.v button.on:nth-of-type(3){background:#a32c2c;border-color:#a32c2c}.v.ab button.on{background:#2b5f8a!important;border-color:#2b5f8a!important}
.v input{width:9em}code{flex-basis:100%;font-size:.82em;opacity:.75}table{border-collapse:collapse;width:100%}td,th{border-top:1px solid var(--l);padding:.35em .3em;text-align:left;vertical-align:top}th small{display:block;font-weight:400;opacity:.7}td .v{margin:.25em 0 0;display:flex}td .v input{width:4.5em;min-width:0;flex:1}
#bar{position:fixed;bottom:0;left:0;right:0;padding:.6em 1em;background:Canvas;border-top:1px solid var(--l);display:flex;gap:.6em;align-items:center;justify-content:center;flex-wrap:wrap}textarea{width:100%;height:12em;font:13px monospace;display:none;margin-top:1em}kbd{border:1px solid var(--l);border-radius:3px;padding:0 .3em;font-size:.85em}.wrap{overflow-x:auto}</style>
<h1>Drums and FM: what stays?</h1><p>Rendered on the computer by the code that will be measured on the FM-1; nothing here was recorded from it yet. Click to play, click again to stop. Keys: <kbd>space</kbd> stop or replay, <kbd>→</kbd> next, <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> good, nearly, no. Answers stay in this browser.</p>BODY
<div id="bar"><span id="n"></span><button id="copy">Copy my answers</button><button id="clear">Clear</button></div><textarea id="out" readonly aria-label="answers"></textarea>
<script>const S=SOUNDS,AB=KEY,K="strudelino-drum-fm";let C,G,src,cur,t0=0,buf={},tok=0,V={};try{V=JSON.parse(localStorage[K]||"{}")}catch(e){}
const P=[...document.querySelectorAll(".p")],row=b=>b.closest("td,.row"),vs=[...document.querySelectorAll(".v")];
function stop(){tok++;if(src){try{src.stop()}catch(e){}src=null}P.forEach(b=>b.classList.remove("on"))}
async function play(b){C=C||new AudioContext;const same=cur&&src&&row(cur)==row(b)&&row(b).tagName=="DIV",at=same?C.currentTime-t0:0;stop();const my=tok;cur=b;b.classList.add("on");C.resume();const k=b.dataset.s;
if(!buf[k]){const s=atob(S[k]),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);buf[k]=await C.decodeAudioData(u.buffer)}if(my!=tok)return;
src=C.createBufferSource();src.buffer=buf[k];src.loop=true;src.connect(C.destination);const o=at%src.buffer.duration;src.start(0,o);t0=C.currentTime-o}
P.forEach(b=>b.onclick=()=>b==cur&&src?stop():play(b));
function show(){vs.forEach(v=>{const a=V[v.dataset.k]||{};[...v.querySelectorAll("button")].forEach((b,i)=>b.classList.toggle("on",a.v===i));const n=v.querySelector("input");if(n!=document.activeElement)n.value=a.t||""});document.getElementById("n").textContent=vs.filter(v=>(V[v.dataset.k]||{}).v!=null).length+" of "+vs.length+" judged";try{localStorage[K]=JSON.stringify(V)}catch(e){}}
function set(v,i){const a=V[v.dataset.k]=V[v.dataset.k]||{};a.v=a.v===i?null:i;show()}
vs.forEach(v=>{[...v.querySelectorAll("button")].forEach((b,i)=>b.onclick=()=>set(v,i));v.querySelector("input").oninput=e=>{(V[v.dataset.k]=V[v.dataset.k]||{}).t=e.target.value;show()}});
onkeydown=e=>{if(e.target.tagName=="INPUT"||e.target.tagName=="TEXTAREA"||e.ctrlKey||e.metaKey||e.altKey)return;if(e.key==" "){e.preventDefault();src?stop():play(cur||P[0])}else if(e.key=="ArrowRight"||e.key=="ArrowLeft"){e.preventDefault();const i=P.indexOf(cur)+(e.key=="ArrowRight"?1:-1);if(P[i]){play(P[i]);P[i].scrollIntoView({block:"center"})}}else if("123".includes(e.key)&&cur)set(row(cur).querySelector(".v"),+e.key-1)};
function text(){return vs.filter(v=>{const a=V[v.dataset.k];return a&&(a.v!=null||a.t)}).map(v=>{const a=V[v.dataset.k],ab=v.classList.contains("ab"),k=AB[v.dataset.k.slice(3)];return v.dataset.n+": "+(a.v==null?"-":ab?(a.v==2?"same":k["AB"[a.v]]+" better"):["good","nearly","no"][a.v])+(a.t?" ("+a.t+")":"")}).join("\\n")}
document.getElementById("copy").onclick=async e=>{const o=document.getElementById("out");o.style.display="block";o.value=text()||"nothing judged yet";o.select();try{await navigator.clipboard.writeText(o.value);e.target.textContent="Copied"}catch(x){document.execCommand("copy")}o.scrollIntoView()};
document.getElementById("clear").onclick=()=>{if(confirm("Clear every answer?")){V={};show()}};show()</script></html>'''
page = page.replace('BODY', h.replace('<table>', '<div class="wrap"><table>').replace('</table>', '</table></div>')).replace('AB=KEY', 'AB='+json.dumps(AB)).replace('SOUNDS', json.dumps(snd))
if REC: page = page.replace('; nothing here was recorded from it yet', ', beside recordings from it')
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True); open(OUT, 'w').write(page); print(OUT, f'{len(page)/1e6:.1f} MB, {len(snd)} sounds')
