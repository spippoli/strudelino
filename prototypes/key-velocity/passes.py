"""PROTOTYPE. passes.py FILE SOFT NORMAL HARD: each time a phase was played, then the figures of the three chosen runs.
Velocities are also worked out again from fewer or more readings."""
import math, os, sys
FILE, LAST = sys.argv[1], [int(x) for x in sys.argv[2:5]]
src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'keys.py')).read().rsplit('\n{"record"',1)[0]; exec(src)
raw=open(FILE,'rb').read(); seq=[];
press,caps,st=parse(FILE)
# passes: ordered frames, phase run number
run=0;last=None;rows=[]
for fr in raw.split(b'\xf0')[1:]:
    b=fr.split(b'\xf7')[0]
    if b[:2]!=b'\x7d\x57': continue
    t,b=b[2],b[3:]
    if t==3:
        if b[1]!=last or b[0]==2: run+=1; last=b[1]; rows.append([run,b[1],b[0]==2,0,[],[],[]])
        rows[-1][3]+=1
    elif t==1 and rows: rows[-1][4 if b[1]<20 else 5].append((b[1],b[2],b[0]))
    elif t==2 and rows: rows[-1][6].append((b[0],b[1],b[2],[num(b[3+2*i:5+2*i]) for i in range(48)]))
for r in rows:
    a=[v for _,v,_ in r[4]];c=[v for _,v,_ in r[5]]
    print(f"run {r[0]:2} {PH[r[1]]:7}{'restart' if r[2] else '':8} ~{2*r[3]:4}s low n {len(a):3} med {q(a,.5)} p10 {q(a,.1)} p90 {q(a,.9)} | top n {len(c):3} med {q(c,.5)} p10 {q(c,.1)} p90 {q(c,.9)} | caps {len(r[6])}")
def vel(d,fl=530,cl=896,c=.7):
    if d<=fl:return 127
    if d>=cl:return 1
    t=math.log(max(d-185,1)/(fl-185))/math.log((cl-185)/(fl-185)); return round(1+126*(1-t)**c)
def auc(a,b): return 100*sum((x<y)+(x==y)/2 for x in a for y in b)/len(a)/len(b) if a and b else float('nan')
print('\ncapture examples (after touch; D=driven)')
for r in rows:
    if r[1] in(1,3):
        for c in r[6][:5]: print(PH[r[1]],name(c[1]),c[2],' '.join(('D%d'%(x&1023)) if x&1024 else str(x) for x in c[3][8:26]))
print('\nsoft vs hard separation, by run and number of driven readings used (min of them)')
S1=[r for r in rows if r[1]==1 and len(r[6])>10];S3=[r for r in rows if r[1]==3 and len(r[6])>10]
def dr(c): return [x&1023 for x in c[3][8:] if x&1024]
for s in S1:
  for h in S3:
    out=[]
    for n in(1,2,3,4,6,10):
        A=[vel(min(dr(c)[:n])) for c in s[6] if len(dr(c))>=n];B=[vel(min(dr(c)[:n])) for c in h[6] if len(dr(c))>=n]
        out.append(f"n={n}: {auc(A,B):.0f}% soft {q(A,.1)}/{q(A,.5)}/{q(A,.9)} hard {q(B,.1)}/{q(B,.5)}/{q(B,.9)}")
    print('run',s[0],'vs',h[0],*out,sep='\n   ')
    tA=[v for _,v,_ in s[5]];tB=[v for _,v,_ in h[5]];print('   top 7',f"{auc(tA,tB):.0f}%")
print('\n==== chosen runs')
R={r[1]:r for r in rows if r[0] in LAST}
ok=0;L=[]
for k in range(27):
    g=[[v for kk,v,_ in R[p][4]+R[p][5] if kk==k] for p in(1,2,3)]
    f=g[0] and g[2] and max(g[0])<min(g[2]); ok+=bool(f)
    mono=S.median(g[0])<S.median(g[1])<S.median(g[2]); L.append((name(k),mono))
    print(f"{name(k):4}",*[f"{str(sorted(x)):24}" for x in g],'clean' if f else '', '' if mono else 'medians not rising')
print('clean keys',ok,'rising medians',sum(m for _,m in L))
for nm,i in(('low',4),('top',5)):
    a,n_,h=([v for _,v,_ in R[p][i]] for p in(1,2,3))
    print(nm,'soft<normal',round(auc(a,n_)),'normal<hard',round(auc(n_,h)),'soft<hard',round(auc(a,h)),'hard presses under 40:',sum(v<40 for v in h),'/',len(h),'soft over 90:',sum(v>90 for v in a),'/',len(a))
same=[auc([v for kk,v,_ in R[1][4]+R[1][5] if kk==k],[v for kk,v,_ in R[3][4]+R[3][5] if kk==k]) for k in range(27)]
print('same-key soft<hard mean',round(S.mean(same)))
fast=[p for p in press if p['phase']==4]
for lo,hi in((0,15),(15,25),(25,50),(50,1e9)):
    z=[p for p in fast if p['key']<20 and p['off'] and lo<=p['t_off']<hi]; print('FAST low, held',lo,hi,'ms:',len(z),'missed',sum(not p['on'] for p in z))
z=[p for p in fast if p['key']>19];print('FAST top',len(z),'no reading before release',sum(not p['vel'] for p in z))
