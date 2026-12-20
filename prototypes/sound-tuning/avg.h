/* PROTOTYPE, throwaway. The clips of filter C, filter B, distort and fuzz, rebuilt to alias less at the same 2x.
 * The curve is x / sqrt(1 + x*x). Its integral is sqrt(1 + x*x), so its average between two samples is
 * (x + x') / (sqrt(1 + x*x) + sqrt(1 + x'*x')): one square root and one division, and never 0/0.
 * SPDX-License-Identifier: GPL-3.0-or-later */
/* fastmath.h's 1/sqrt, forced inline: a loop in RAM cannot call a function in flash */
INL float rsq(float x) { union { float f; uint32_t u; } b; float h = .5f * x; b.f = x; b.u = 0x5F375A86u - (b.u >> 1); b.f *= 1.5f - h * b.f * b.f; b.f *= 1.5f - h * b.f * b.f; return b.f; }
#define AVG(y_, x_, px_, ps_) do { float q_ = (x_), s_ = 1.f + q_ * q_; s_ *= rsq(s_); (y_) = (q_ + (px_)) / (s_ + (ps_)); (px_) = q_; (ps_) = s_; } while (0)
/* the loop clip of filter C: +1 and -0.8 at its ends, gain 1 in the middle, as before */
static float CB = -.1118f, CA = 1.1319f, CC = .9f, CO = -.1111f;
static int two, simp;       /* two: the two-curve clip, dearer. Neither was kept */                                    /* 1: the old curve itself, averaged by Simpson's rule */
INL float oldc(float u) { float a = u < 0.f ? -u : u, l = u > 0.f ? 1.f : .8f, e; if (a <= .5f * l) return u; e = (u > 0.f ? a : 1.25f * a) - .5f; e = .5f + e / (1.f + e + e); return u > 0.f ? e : -.8f * e; }
static float zbx[NV][2][2];                          /* the filters' states have no room left */
RAMF void filtc_avg(const float *restrict x, float *restrict bus, float *z, const Ramp *c, float *q)
{
    float qx = q[0], qs = q[1];
    float z0 = z[0], z1 = z[1], z2 = z[2], p0 = z[4], p1 = z[5], dc = z[6], px = z[3], ps = z[7];
    float G = c->G, D = c->D, a1 = c->a, a2 = c->b, v = c->v, drv = c->drv; int i;
    if (ps < 1.f && !simp) ps = 1.f;
    if (qs < 1.f) qs = 1.f;
    for (i = 0; i < CH; i++) {
        float s = x[i], t, y, u;
        dc += (s - dc) * DROOP; s -= dc;
        p0 += (s - p0) * ROUND; p1 += (p0 - p1) * ROUND;
        t = (drv * p1 - z0) * G; y = t + z0; z0 = y + t;
        u = (y + a1 * z1 - a2 * z2) * D;
        if (simp) { float h = oldc(.5f * (u + px)), e = oldc(u); px = u; u = (e + ps + 4.f * h) * .16666667f; ps = e; }
        else if (two) { float w = u, y2; AVG(u, 1.34978f * w - .23228f, px, ps); AVG(y2, 5.54261f * w + 1.91716f, qx, qs); u = .08982f + .76082f * u + .09285f * y2; }
        else { AVG(u, CA * u + CB, px, ps); u = CC * (u - CO); }
        t = (u - z1) * G; y = t + z1; z1 = y + t;
        t = (y - z2) * G; z2 = t + t + z2;
        bus[i] += v * satd(1.5f * y);
        G += c->dG; D += c->dD; a1 += c->da; a2 += c->db; v += c->dv;
    }
    z[0] = z0; z[1] = z1; z[2] = z2; z[4] = p0; z[5] = p1; z[6] = dc; z[3] = px; z[7] = ps; q[0] = qx; q[1] = qs;
}
RAMF void filtb_avg(const float *restrict x, float *restrict bus, float *z, const Ramp *c, float *q)
{
    float z0 = z[0], z1 = z[1], z2 = z[2], z3 = z[3], p0 = z[4], p1 = z[5], dc = z[6], px = q[0], ps = q[1];
    float G = c->G, D = c->D, a1 = c->a, v = c->v, drv = c->drv; int i;
    if (ps < 1.f) ps = 1.f;
    for (i = 0; i < CH; i++) {
        float s = x[i], t, y;
        dc += (s - dc) * DROOP; s -= dc;
        p0 += (s - p0) * ROUND; p1 += (p0 - p1) * ROUND;
        y = (drv * p1 - a1 * (((z0 * G + z1) * G + z2) * G + z3)) * D;
        AVG(y, y + .12f, px, ps); y -= .1191f;
        t = (y - z0) * G; y = t + z0; z0 = y + t;
        t = (y - z1) * G; y = t + z1; z1 = y + t;
        t = (y - z2) * G; y = t + z2; z2 = y + t;
        t = (y - z3) * G; y = t + z3; z3 = y + t;
        bus[i] += v * satd(1.2f * y);
        G += c->dG; D += c->dD; a1 += c->da; v += c->dv;
    }
    z[0] = z0; z[1] = z1; z[2] = z2; z[3] = z3; z[4] = p0; z[5] = p1; z[6] = dc; q[0] = px; q[1] = ps;
}
RAMF void dist_avg(float *restrict x, float pre, float post, float *q)
{
    float px = q[0], ps = q[1]; int i;
    if (ps < 1.f) ps = 1.f;
    for (i = 0; i < CH; i++) { float y; AVG(y, pre * x[i], px, ps); x[i] = post * y; }
    q[0] = px; q[1] = ps;
}
/* the fuzz of a Part. g: level in, k: how hard */
RAMF void fuzz_avg(float *restrict x, float *z, int n, float g, float k, float low, float tone)
{
    float lo = z[0], lo2 = z[1], p = z[2], dc = z[3], t1 = z[4], t2 = z[5], px = z[6], ps = z[7]; int i;
    if (ps < 1.f) ps = 1.f;
    for (i = 0; i < n; i++) {
        float u = x[i] * g, y;
        lo += (u - lo) * .0078f; lo2 += (lo - lo2) * .0078f;
        p += (u - .8f * lo - p) * .3926f;
        AVG(y, k * p + .05f, px, ps);
        dc += (y - dc) * .00142f; y -= dc;
        t1 += (y - t1) * tone; t2 += (t1 - t2) * tone;
        x[i] = .28f * t2 + low * lo2;
    }
    z[0] = lo; z[1] = lo2; z[2] = p; z[3] = dc; z[4] = t1; z[5] = t2; z[6] = px; z[7] = ps;
}
/* the same with two clips in a row, as in the fuzz chosen by ear: g2 and the offset of the first one shape its top half */
static float fzk = .4f, fzb = .35f, fz2 = 2.5f, fzo = .3363f;
RAMF void fuzz_avg2(float *restrict x, float *z, int n, float g, float k, float low, float tone)
{
    float lo = z[0], lo2 = z[1], p = z[2], dc = z[3], t1 = z[4], t2 = z[5], px = z[6], ps = z[7], qx = z[8], qs = z[9], b = fzb, g2 = fz2, o = fzo; int i;
    if (ps < 1.f) ps = 1.f;
    if (qs < 1.f) qs = 1.f;
    k *= fzk;
    for (i = 0; i < n; i++) {
        float u = x[i] * g, y;
        lo += (u - lo) * .0078f; lo2 += (lo - lo2) * .0078f;
        p += (u - .8f * lo - p) * .3926f;
        AVG(y, k * p + b, px, ps);
        AVG(y, g2 * (y - o), qx, qs);
        dc += (y - dc) * .00142f; y -= dc;
        t1 += (y - t1) * tone; t2 += (t1 - t2) * tone;
        x[i] = .28f * t2 + low * lo2;
    }
    z[0] = lo; z[1] = lo2; z[2] = p; z[3] = dc; z[4] = t1; z[5] = t2; z[6] = px; z[7] = ps; z[8] = qx; z[9] = qs;
}
