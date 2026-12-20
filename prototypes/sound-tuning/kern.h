/* PROTOTYPE, throwaway. The loops that the decided effects add, all from RAM. CH samples a call, at 1x or 2x.
 * SPDX-License-Identifier: GPL-3.0-or-later */
#define RAMF PLAT_RAM_CODE __attribute__((noinline)) static
typedef struct { float G, D, K, dG, dD; } Svr;

/* hpf: a clean 12 dB high-pass, in place. A low-pass would cost the same (it is l) */
RAMF void svf_hp(float *restrict x, float *z, const Svr *c)
{
    float z0 = z[0], z1 = z[1], G = c->G, D = c->D, K = c->K; int i;
    for (i = 0; i < CH; i++) {
        float h = (x[i] - (K + G) * z0 - z1) * D, t = h * G, b = t + z0, l;
        z0 = b + t; t = b * G; l = t + z1; z1 = l + t;
        x[i] = h; G += c->dG; D += c->dD;
    }
    z[0] = z0; z[1] = z1;
}
/* bpf: 0 dB at its centre */
RAMF void svf_bp(float *restrict x, float *z, const Svr *c)
{
    float z0 = z[0], z1 = z[1], G = c->G, D = c->D, K = c->K; int i;
    for (i = 0; i < CH; i++) {
        float h = (x[i] - (K + G) * z0 - z1) * D, t = h * G, b = t + z0, l;
        z0 = b + t; t = b * G; l = t + z1; z1 = l + t;
        x[i] = K * b; G += c->dG; D += c->dD;
    }
    z[0] = z0; z[1] = z1;
}
/* distort: the project's saturation on one note */
RAMF void dist(float *restrict x, float pre, float post)
{
    int i;
    for (i = 0; i < CH; i++) x[i] = post * satd(pre * x[i]);
}
/* one note into left, right, delay send and reverb send. g is the Part's ducking, moving inside the chunk */
RAMF void mix4(const float *restrict x, float *restrict l, float *restrict r, float *restrict d, float *restrict v, const float *a, float g, float dg)
{
    float al = a[0], ar = a[1], ad = a[2], av = a[3]; int i;
    for (i = 0; i < CH; i++) { float s = g * x[i]; l[i] += al * s; r[i] += ar * s; d[i] += ad * s; v[i] += av * s; g += dg; }
}
RAMF void mix2(const float *restrict x, float *restrict l, float *restrict r, const float *a, float g, float dg)
{
    float al = a[0], ar = a[1]; int i;
    for (i = 0; i < CH; i++) { float s = g * x[i]; l[i] += al * s; r[i] += ar * s; g += dg; }
}
/* the same for a stereo note */
RAMF void mix4s(const float *restrict x, const float *restrict y, float *restrict l, float *restrict r, float *restrict d, float *restrict v, const float *a, float g, float dg)
{
    float al = a[0], ar = a[1], ad = .5f * a[2], av = .5f * a[3]; int i;
    for (i = 0; i < CH; i++) { float s = g * x[i], t = g * y[i], m = s + t; l[i] += al * s; r[i] += ar * t; d[i] += ad * m; v[i] += av * m; g += dg; }
}
RAMF void mix1(const float *restrict x, float *restrict b)
{
    int i;
    for (i = 0; i < CH; i++) b[i] += x[i];
}
RAMF void addn(const float *restrict x, float *restrict b, int n)
{
    int i;
    for (i = 0; i < n; i++) b[i] += x[i];
}
