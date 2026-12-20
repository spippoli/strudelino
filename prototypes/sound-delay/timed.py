"""PROTOTYPE. python timed.py DIR : the same clicks by time stamp (left) and on arrival (right), from the USB protocol test."""
import sys,glob,wave,numpy as np
# same clicks: left by time stamp, right sent by Chrome at the same due time and played on arrival
for f in sorted(glob.glob(sys.argv[1]+'/run[23]/clicks-*.wav')):
    w=wave.open(f);x=np.abs(np.frombuffer(w.readframes(w.getnframes()),'<i2').reshape(-1,2).astype(float))
    def on(y):
        i=np.where(y>max(y.max()*.25,200))[0]; return i[np.insert(np.diff(i)>1500,0,True)]/44.117647
    a,b=on(x[:,0]),on(x[:,1]); d=np.array([b[np.argmin(abs(b-t))]-t for t in a])
    print(f.split('/')[-2:],len(a),'arrival minus timed: mean %.2f median %.2f 5-95%% %.2f %.2f'%(d.mean(),np.median(d),*np.percentile(d,[5,95])))
