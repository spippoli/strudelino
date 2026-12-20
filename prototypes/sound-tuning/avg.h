/* PROTOTYPE, throwaway. The clips of filter C, filter B, distort and fuzz, rebuilt to alias less at the same 2x.
 * The curve is x / sqrt(1 + x*x). Its integral is sqrt(1 + x*x), so its average between two samples is
 * (x + x') / (sqrt(1 + x*x) + sqrt(1 + x'*x')): one square root and one division, and never 0/0.
 * SPDX-License-Identifier: GPL-3.0-or-later */
/* fastmath.h's 1/sqrt, forced inline: a loop in RAM cannot call a function in flash */
INL float rsq(float x) { union { float f; uint32_t u; } b; float h = .5f * x; b.f = x; b.u = 0x5F375A86u - (b.u >> 1); b.f *= 1.5f - h * b.f * b.f; b.f *= 1.5f - h * b.f * b.f; return b.f; }
#define AVG(y_, x_, px_, ps_) do { float q_ = (x_), s_ = 1.f + q_ * q_; s_ *= rsq(s_); (y_) = (q_ + (px_)) / (s_ + (ps_)); (px_) = q_; (ps_) = s_; } while (0)
/* the loop clip of filter C: +1 and -0.8 at its ends, gain 1 in the middle, as before */
#define CB -.1118f
#define CA 1.1319f
#define CC .9f
RAMF void filtc_avg(const float *restrict x, float *restrict bus, float *z, const Ramp *c)
{
    float z0 = z[0], z1 = z[1], z2 = z[2], p0 = z[4], p1 = z[5], dc = z[6], px = z[3], ps = z[7];
    float G = c->G, D = c->D, a1 = c->a, a2 = c->b, v = c->v, drv = c->drv; int i;
    if (ps < 1.f) ps = 1.f;
    for (i = 0; i < CH; i++) {
        float s = x[i], t, y, u;
        dc += (s - dc) * DROOP; s -= dc;
        p0 += (s - p0) * ROUND; p1 += (p0 - p1) * ROUND;
        t = (drv * p1 - z0) * G; y = t + z0; z0 = y + t;
        u = (y + a1 * z1 - a2 * z2) * D;
        AVG(u, CA * u + CB, px, ps); u = CC * (u + .1111f);
        t = (u - z1) * G; y = t + z1; z1 = y + t;
        t = (y - z2) * G; z2 = t + t + z2;
        bus[i] += v * satd(1.5f * y);
        G += c->dG; D += c->dD; a1 += c->da; a2 += c->db; v += c->dv;
    }
    z[0] = z0; z[1] = z1; z[2] = z2; z[4] = p0; z[5] = p1; z[6] = dc; z[3] = px; z[7] = ps;
}
static float zbx[NV][2][2];                          /* filter B has no room left in its state */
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
