/* PROTOTYPE, throwaway. The inner loops, included several times by dsp.c: from flash or from RAM, with two saturations.
 * KN(name) names this copy, KATTR places it, KSAT(x) is its saturation. CH samples at 2x a call.
 * SPDX-License-Identifier: GPL-3.0-or-later */

/* a saw with an integer phase: the wrap is free, and 1/dt is worked out once per chunk */
KATTR void KN(saw)(float *restrict o, uint32_t *ph, uint32_t inc, float rinc, float g)
{
    uint32_t p = *ph; int i;
    for (i = 0; i < CH; i++) {
        float s = (float)(int32_t)(p ^ 0x80000000u) * 4.65661287e-10f;
        if (p < inc) { float t = (float)(int32_t)p * rinc; s -= t + t - t * t - 1.f; }
        else if (p > 0u - inc) { float t = (float)(int32_t)p * rinc; s -= t * t + t + t + 1.f; }
        o[i] += g * s;
        p += inc;
    }
    *ph = p;
}
/* the same into two channels */
KATTR void KN(saw2)(float *restrict l, float *restrict r, uint32_t *ph, uint32_t inc, float rinc, float gl, float gr)
{
    uint32_t p = *ph; int i;
    for (i = 0; i < CH; i++) {
        float s = (float)(int32_t)(p ^ 0x80000000u) * 4.65661287e-10f;
        if (p < inc) { float t = (float)(int32_t)p * rinc; s -= t + t - t * t - 1.f; }
        else if (p > 0u - inc) { float t = (float)(int32_t)p * rinc; s -= t * t + t + t + 1.f; }
        l[i] += gl * s; r[i] += gr * s;
        p += inc;
    }
    *ph = p;
}
/* filter C: 12 dB, clipping inside the resonance. z[6] droop, z[4..5] rounding; mixes into the bus */
KATTR void KN(filtc)(const float *restrict x, float *restrict bus, float *z, const Ramp *c)
{
    float z0 = z[0], z1 = z[1], z2 = z[2], p0 = z[4], p1 = z[5], dc = z[6];
    float G = c->G, D = c->D, a1 = c->a, a2 = c->b, v = c->v, drv = c->drv; int i;
    for (i = 0; i < CH; i++) {
        float s = x[i], t, y, u, a, lim;
        dc += (s - dc) * DROOP; s -= dc;
        p0 += (s - p0) * ROUND; p1 += (p0 - p1) * ROUND;
        t = (drv * p1 - z0) * G; y = t + z0; z0 = y + t;
        u = (y + a1 * z1 - a2 * z2) * D;
        a = u < 0.f ? -u : u; lim = u > 0.f ? 1.f : .8f;
        if (a > .5f * lim) {
            float e = (u > 0.f ? a : 1.25f * a) - .5f;
            e = .5f + e / (1.f + e + e);
            u = u > 0.f ? e : -.8f * e;
        }
        t = (u - z1) * G; y = t + z1; z1 = y + t;
        t = (y - z2) * G; z2 = t + t + z2;
        bus[i] += v * KSAT(1.5f * y);
        G += c->dG; D += c->dD; a1 += c->da; a2 += c->db; v += c->dv;
    }
    z[0] = z0; z[1] = z1; z[2] = z2; z[4] = p0; z[5] = p1; z[6] = dc;
}
/* filter B: 24 dB ladder, saturating where the feedback meets the input */
KATTR void KN(filtb)(const float *restrict x, float *restrict bus, float *z, const Ramp *c)
{
    float z0 = z[0], z1 = z[1], z2 = z[2], z3 = z[3], p0 = z[4], p1 = z[5], dc = z[6];
    float G = c->G, D = c->D, a1 = c->a, v = c->v, drv = c->drv; int i;
    for (i = 0; i < CH; i++) {
        float s = x[i], t, y;
        dc += (s - dc) * DROOP; s -= dc;
        p0 += (s - p0) * ROUND; p1 += (p0 - p1) * ROUND;
        y = (drv * p1 - a1 * (((z0 * G + z1) * G + z2) * G + z3)) * D;
        y = KSAT(y + .12f) - .1194f;
        t = (y - z0) * G; y = t + z0; z0 = y + t;
        t = (y - z1) * G; y = t + z1; z1 = y + t;
        t = (y - z2) * G; y = t + z2; z2 = y + t;
        t = (y - z3) * G; y = t + z3; z3 = y + t;
        bus[i] += v * KSAT(1.2f * y);
        G += c->dG; D += c->dD; a1 += c->da; v += c->dv;
    }
    z[0] = z0; z[1] = z1; z[2] = z2; z[3] = z3; z[4] = p0; z[5] = p1; z[6] = dc;
}
/* 2x -> 1x: allpass halfband, five coefficients, -62 dB from 25.1 kHz. n outputs */
KATTR void KN(down2)(const float *restrict x, float *restrict o, float *z, int n)
{
    float a0 = z[0], a1 = z[1], a2 = z[2], b0 = z[3], b1 = z[4], a3 = z[5], a4 = z[6], b2 = z[7]; int i;
    for (i = 0; i < n; i++) {
        float p = x[2 * i + 1], q = x[2 * i], y, w;
        y = a0 + .0892072f * p; a0 = p - .0892072f * y;
        w = a1 + .5110321f * y; a1 = y - .5110321f * w;
        y = a2 + .8942371f * w; a2 = w - .8942371f * y;
        w = b0 + .2945254f * q; b0 = q - .2945254f * w;
        q = b1 + .7027594f * w; b1 = w - .7027594f * q;
        o[i] = .5f * (y + q);
    }
    z[0] = a0; z[1] = a1; z[2] = a2; z[3] = b0; z[4] = b1; z[5] = a3; z[6] = a4; z[7] = b2;
}
/* heavy fuzz on a whole Part, at 2x in place. Part of the lows goes around it */
KATTR void KN(fuzz2)(float *restrict x, float *z, int n, float g, float low, float tone)
{
    float lo = z[0], lo2 = z[1], p = z[2], dc = z[3], t1 = z[4], t2 = z[5]; int i;
    for (i = 0; i < n; i++) {
        float u = x[i] * g, y;
        lo += (u - lo) * .0078f; lo2 += (lo - lo2) * .0078f;
        p += (u - .8f * lo - p) * .3926f;
        y = KSAT(30.f * p + .35f) - .3363f;
        y = KSAT(2.5f * y);
        dc += (y - dc) * .00142f; y -= dc;
        t1 += (y - t1) * tone; t2 += (t1 - t2) * tone;
        x[i] = .28f * t2 + low * lo2;
    }
    z[0] = lo; z[1] = lo2; z[2] = p; z[3] = dc; z[4] = t1; z[5] = t2;
}
/* the same with only the clipping at 4x, between two three-coefficient halfbands */
KATTR void KN(fuzz4)(float *restrict x, float *z, int n, float g, float low, float tone)
{
    float lo = z[0], lo2 = z[1], p = z[2], dc = z[3], t1 = z[4], t2 = z[5];
    float a0 = z[6], a1 = z[7], b0 = z[8], c0 = z[9], c1 = z[10], d0 = z[11]; int i;
    for (i = 0; i < n; i++) {
        float u = x[i] * g, y, w, e, o;
        lo += (u - lo) * .0078f; lo2 += (lo - lo2) * .0078f;
        p += (u - .8f * lo - p) * .3926f;
        w = a0 + .0664831f * p; a0 = p - .0664831f * w; e = a1 + .6811337f * w; a1 = w - .6811337f * e;
        o = b0 + .2783436f * p; b0 = p - .2783436f * o;
        e = KSAT(30.f * e + .35f) - .3363f; e = KSAT(2.5f * e);
        o = KSAT(30.f * o + .35f) - .3363f; o = KSAT(2.5f * o);
        w = c0 + .0664831f * o; c0 = o - .0664831f * w; y = c1 + .6811337f * w; c1 = w - .6811337f * y;
        w = d0 + .2783436f * e; d0 = e - .2783436f * w;
        y = .5f * (y + w);
        dc += (y - dc) * .00142f; y -= dc;
        t1 += (y - t1) * tone; t2 += (t1 - t2) * tone;
        x[i] = .28f * t2 + low * lo2;
    }
    z[0] = lo; z[1] = lo2; z[2] = p; z[3] = dc; z[4] = t1; z[5] = t2;
    z[6] = a0; z[7] = a1; z[8] = b0; z[9] = c0; z[10] = c1; z[11] = d0;
}
/* saturation shared by a whole Part */
KATTR void KN(bussat)(float *restrict x, int n, float g)
{
    int i;
    for (i = 0; i < n; i++) x[i] = .4f * (KSAT(g * x[i] + .25f) - .2449f);
}
#undef KN
#undef KATTR
#undef KSAT
