"""PROTOTYPE. Constants for dsp: allpass halfband and a division-free saturation. uv run --with numpy --with scipy python design.py"""
import numpy as np
from scipy.optimize import minimize
w = np.linspace(0, np.pi, 4001); z1 = np.exp(-1j*w)
def H(a):  # two allpass branches, alternate coefficients, in z^-2
    A = np.ones_like(z1); B = z1.copy(); z2 = z1*z1
    for i, c in enumerate(a):
        s = (c + z2)/(1 + c*z2)
        if i % 2: B = B*s
        else: A = A*s
    return np.abs(A + B)/2
for n, edge in ((4, 25.1), (5, 25.1), (6, 24.6), (2, 64.), (3, 64.)):
    fs = 88.235 if edge < 30 else 176.47
    sb = w >= 2*np.pi*edge/fs
    best = None
    for seed in range(12):
        r = np.random.default_rng(seed)
        x0 = np.sort(r.uniform(.05, .95, n))
        f = lambda x: 20*np.log10(H(1/(1+np.exp(-x)))[sb].max()+1e-12)
        q = minimize(f, np.log(x0/(1-x0)), method='Nelder-Mead', options=dict(maxiter=20000, maxfev=20000, xatol=1e-7, fatol=1e-5))
        if best is None or q.fun < best.fun: best = q
    print(n, 'edge kHz', edge, 'stop dB %.1f' % best.fun, [round(float(v), 7) for v in 1/(1+np.exp(-best.x))])
x = np.linspace(-3, 3, 6001); t = x*(27+x*x)/(27+9*x*x)
for d in (4, 5, 6):
    M = np.stack([x**(2*k+1) for k in range(d)], 1); W = np.ones_like(x)
    for _ in range(60):
        c = np.linalg.lstsq(M*W[:, None], t*W, rcond=None)[0]; e = abs(M@c-t); W *= (1e-4+e/e.max())**.2
    print('sat', d, 'max err %.5f' % e.max(), [float('%.8g' % v) for v in c], 'end', (M@c)[-1])
