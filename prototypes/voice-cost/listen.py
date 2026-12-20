"""PROTOTYPE. Listening page: the chosen prototype on the computer against recordings from the FM-1.
python listen.py WORK   (WORK/rec: bench.py listen; WORK/ref/render: the sound-character renderer)"""
import sys, subprocess, wave, os, numpy as np
from patterns import events
W = sys.argv[1]; os.makedirs(W+'/page', exist_ok=True)
REF = {'line': 'play4 0 0 0', 'linefuzz': 'play4 0 2 0', 'garage': 'play4 3 2 0', 'punkbass': 'play4 4 2 0', 'chords': 'play 2 2 1 1 2', 'stab': 'play4 1 1 1'}
TXT = {'line': 'Linea techno', 'linefuzz': 'Linea techno con fuzz', 'garage': 'Basso garage', 'punkbass': 'Basso punk', 'ladder': 'Linea techno, secondo filtro',
       'lead': 'Lead punk, fuzz 4x', 'chords': 'Accordi trance', 'stab': 'Stab techno'}
def loud(x):
    f = np.fft.rfftfreq(len(x), 1/44100); k = (f**2/(f**2+38.**2))*(1+.585*f**2/(f**2+1500.**2))
    w = np.fft.irfft(np.fft.rfft(x, axis=0)*k[:, None], len(x), axis=0); return -0.691+10*np.log10((w**2).mean(0).sum())
def put(name, x):
    x = x*10**((-20-loud(x))/20); pk = abs(x).max(); x = np.tanh(x) if pk > 1 else x
    w = wave.open(f'{W}/page/{name}.wav', 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(44100)
    w.writeframes((x*32767).astype('<i2').tobytes()); w.close(); return pk
rows = ''
for n in TXT:
    L = events(n)[1]; m = int(L*44100); v = []
    if n in REF: subprocess.run([W+'/ref/render', *REF[n].split(), W+'/t.f32'], check=True); put(n+'-ref', np.fromfile(W+'/t.f32', 'f4').reshape(-1, 2)); v.append((n+'-ref', 'Prototipo sul computer'))
    for s, t in (('', 'FM-1'+(', stereo, 2 core, 8 voci' if n in ('chords', 'stab') else '')), ('-mono', 'FM-1, un filtro per voce, 1 core, 6 voci')):
        p = f'{W}/rec/{n}{s}.wav'
        if not os.path.exists(p): continue
        w = wave.open(p); x = np.frombuffer(w.readframes(w.getnframes()), '<i2').reshape(-1, 2)/32768.
        on = np.where(abs(x).max(1) > .01)[0]; on = on[on > 22050*0][0]; y = x[on+m:on+2*m]; pk = put(f'{n}{s}-dev', y); v.append((f'{n}{s}-dev', t)); print(n, s, 'recorded peak %.2f' % abs(x).max(), 'length', len(y)/m)
    rows += f'<h2>{TXT[n]}</h2><p>' + ''.join(f'<button data-g="{n}" data-s="{a}.wav">{t}</button>' for a, t in v) + '</p>'
open(W+'/page/index.html', 'w').write('''<!doctype html><html lang="it"><meta charset="utf-8"><title>Il suono sull'FM-1</title><style>
body{font:17px/1.5 system-ui;max-width:46em;margin:2em auto;padding:0 1em;color-scheme:light dark}h2{font-size:1.1em;margin:1.4em 0 .3em}
button{font:inherit;padding:.5em .9em;margin:0 .5em .5em 0;border:1px solid #8888;border-radius:6px;background:none;color:inherit;cursor:pointer}button.on{background:#2a7;color:#fff}</style>
<h1>Il suono sull'FM-1</h1><p>Clic per ascoltare, clic di nuovo per fermare. Dentro lo stesso brano il passaggio da una versione all'altra mantiene il punto. Volumi pareggiati.</p>'''+rows+'''
<script>let a=new Audio,c=null;a.loop=true;document.querySelectorAll("button").forEach(b=>b.onclick=()=>{let t=c&&c.dataset.g==b.dataset.g?a.currentTime:0;if(c)c.className="";if(c==b){a.pause();c=null;return}
c=b;b.className="on";a.src=b.dataset.s;a.onloadedmetadata=()=>{a.currentTime=Math.min(t,a.duration-.1);a.play()}})</script></html>''')
