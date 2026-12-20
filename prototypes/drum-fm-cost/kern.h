/* PROTOTYPE, throwaway. The inner loops of the drums and the FM voice, included twice by kit.c: from flash and from RAM.
 * KN(name) names this copy, KATTR places it. CH samples a call, at 1x or 2x. SPDX-License-Identifier: GPL-3.0-or-later */

/* bd and the toms: a falling sine into the saturation, and a burst of dull noise for the beater */
KATTR void KN(kick)(float *restrict bus, Drum *d, const Dr *c)
{
    uint32_t p = d->ph[0], in = c->inc[0], r = d->rnd; int32_t din = c->dinc;
    float a = c->a, k = c->n, v = c->v, lp = d->z[0]; int i;
    for (i = 0; i < CH; i++) {
        float x = a * sinp(p);
        p += in; in += (uint32_t)din; r = r * 1664525u + 1013904223u;
        lp += (k * NOISE(r) - lp) * c->G;
        bus[i] += v * satd(x + lp);
        a += c->da; k += c->dn; v += c->dv;
    }
    d->ph[0] = p; d->rnd = r; d->z[0] = lp;
}
/* sd and rim: two sines and filtered noise into one saturation */
KATTR void KN(snare)(float *restrict bus, Drum *d, const Dr *c)
{
    uint32_t p = d->ph[0], q = d->ph[1], ip = c->inc[0], iq = c->inc[1], r = d->rnd; int32_t din = c->dinc;
    float a = c->a, k = c->n, v = c->v, z0 = d->z[0], z1 = d->z[1], b2 = c->b, w = c->w, G = c->G, D = c->D, K = c->K; int i;
    for (i = 0; i < CH; i++) {
        float x = a * (sinp(p) + b2 * sinp(q)), h, b, l, t;
        p += ip; q += iq; ip += (uint32_t)din; r = r * 1664525u + 1013904223u;
        h = (NOISE(r) - (K + G) * z0 - z1) * D; t = h * G; b = t + z0; z0 = b + t; t = b * G; l = t + z1; z1 = l + t;
        bus[i] += v * satd(x + k * (K * b + w * h));
        a += c->da; k += c->dn; v += c->dv;
    }
    d->ph[0] = p; d->ph[1] = q; d->rnd = r; d->z[0] = z0; d->z[1] = z1;
}
/* cp: noise in a band. The envelope makes the several hands */
KATTR void KN(clap)(float *restrict bus, Drum *d, const Dr *c)
{
    uint32_t r = d->rnd; float k = c->n, v = c->v, z0 = d->z[0], z1 = d->z[1], G = c->G, D = c->D, K = c->K, w = c->b; int i;
    for (i = 0; i < CH; i++) {
        float h, b, l, t;
        r = r * 1664525u + 1013904223u;
        h = (NOISE(r) - (K + G) * z0 - z1) * D; t = h * G; b = t + z0; z0 = b + t; t = b * G; l = t + z1; z1 = l + t;
        bus[i] += v * satd(k * (K * b + w * h));
        k += c->dn; v += c->dv;
    }
    d->rnd = r; d->z[0] = z0; d->z[1] = z1;
}
/* hh, oh, cr and rd: six plain squares and noise, dulled above 9 kHz, through a 12 dB high-pass. The squares alias, on purpose: see the README */
KATTR void KN(metal)(float *restrict bus, Drum *d, const Dr *c)
{
    uint32_t p0 = d->ph[0], p1 = d->ph[1], p2 = d->ph[2], p3 = d->ph[3], p4 = d->ph[4], p5 = d->ph[5], r = d->rnd;
    float k = c->n, v = c->v, z0 = d->z[0], z1 = d->z[1], lp = d->z[2], G = c->G, D = c->D, K = c->K, w = c->b, T = c->w; int i;
    for (i = 0; i < CH; i++) {
        uint32_t s = (p0 >> 31) + (p1 >> 31) + (p2 >> 31) + (p3 >> 31) + (p4 >> 31) + (p5 >> 31);
        float h, b, l, t;
        p0 += c->inc[0]; p1 += c->inc[1]; p2 += c->inc[2]; p3 += c->inc[3]; p4 += c->inc[4]; p5 += c->inc[5];
        r = r * 1664525u + 1013904223u;
        lp += ((float)(int32_t)s * .3333333f - 1.f + w * NOISE(r) - lp) * T;
        h = (lp - (K + G) * z0 - z1) * D;
        t = h * G; b = t + z0; z0 = b + t; t = b * G; l = t + z1; z1 = l + t;
        bus[i] += v * k * h;
        k += c->dn; v += c->dv;
    }
    d->ph[0] = p0; d->ph[1] = p1; d->ph[2] = p2; d->ph[3] = p3; d->ph[4] = p4; d->ph[5] = p5; d->rnd = r; d->z[0] = z0; d->z[1] = z1; d->z[2] = lp;
}
/* a sine whose frequency is moved by another sine: Strudel's fm and fmh. dv is the deviation in phase steps a sample */
KATTR void KN(fm2)(float *restrict o, uint32_t *ph, uint32_t ic, uint32_t im, float dv, float ddv)
{
    uint32_t p = ph[0], m = ph[1]; int i;
    for (i = 0; i < CH; i++) {
        o[i] = sinp(p);
        p += ic + (uint32_t)(int32_t)(dv * sinp(m)); m += im;
        dv += ddv;
    }
    ph[0] = p; ph[1] = m;
}
/* and with fm2 and fmh2 moving the second one */
KATTR void KN(fm3)(float *restrict o, uint32_t *ph, uint32_t ic, uint32_t im, uint32_t in, float dv, float ddv, float dw)
{
    uint32_t p = ph[0], m = ph[1], q = ph[2]; int i;
    for (i = 0; i < CH; i++) {
        o[i] = sinp(p);
        p += ic + (uint32_t)(int32_t)(dv * sinp(m)); m += im + (uint32_t)(int32_t)(dw * sinp(q)); q += in;
        dv += ddv;
    }
    ph[0] = p; ph[1] = m; ph[2] = q;
}
#undef KN
#undef KATTR
