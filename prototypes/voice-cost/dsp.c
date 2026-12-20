/* PROTOTYPE, throwaway. A voice of the sound chosen in "Find the sound character by ear", written to be cheap on the
 * FM-1 and to be measured there. Built for the device and, with PLAT_HOST, for the computer.
 * SPDX-License-Identifier: GPL-3.0-or-later */
#include "dsp.h"
#include "plat.h"
#include "fastmath.h"
#define FS 44117.647f
#define FS2 (2.f * FS)
#define DROOP 1.2818e-3f     /* 18 Hz */
#define ROUND .47316f        /* 9 kHz, twice */
#define INL static inline __attribute__((always_inline))

typedef struct { float G, D, a, b, v, dG, dD, da, db, dv, drv; } Ramp;

INL float clampx(float x) { return x < -3.f ? -3.f : x > 3.f ? 3.f : x; }
INL float satp(float x)      /* the prototype's curve without its division: 0.4 % off at most */
{
    float y; x = clampx(x); y = x * x;
    return x * (.98217237f + y * (-.24022098f + y * (.043632694f + y * (-.004216463f + y * .00016065957f))));
}
INL float satd(float x) { x = clampx(x); return x * (27.f + x * x) / (27.f + 9.f * x * x); }

#define KN(n) n##_x
#define KATTR __attribute__((noinline)) static
#define KSAT satp
#include "kern.h"
#define KN(n) n##_r
#define KATTR PLAT_RAM_CODE __attribute__((noinline)) static
#define KSAT satp
#include "kern.h"
#define KN(n) n##_d
#define KATTR PLAT_RAM_CODE __attribute__((noinline)) static
#define KSAT satd
#include "kern.h"
/* this copy of a loop, chosen at run time */
#define CALL(f, args) do { if (kern == K_XIP) f##_x args; else if (kern == K_RAM) PLAT_FAR(f##_r) args; \
                           else PLAT_FAR(f##_d) args; } while (0)

typedef struct {
    uint32_t ph[7], subph, rnd;
    float zl[8], zr[8], G, D, a, b, v;     /* where the ramps ended */
    float f0, vel, amp, ds, fe, tune, cutv, drift, target, t;
    int16_t note; uint8_t on, gate, fresh; uint32_t age;
} Voice;
static Voice vo[NV];
Patch patch;
float cutmod;
static float cutnow, driftk = 1.f;
int kern = K_RAMDIV, cores2, vmax = NV;
uint32_t stolen;
Cost cost;
uint32_t micro[NMICRO];
static uint32_t ages;
static float bus[2][2][2 * BLK];              /* per core, per channel, at 2x */
static float zdown[2][8], zfuzz[2][12];
static float fk, dk, rk, apc;

static const Patch PATCHES[] = {
    /* osc, filt, stereo, fuzz, sat, space, cut, res, env, fdec, a, d, s, r, sub, drv, low, tone, fgain, gain */
    {O_SAW, 0, 0, 0, 0, 0, 190, .84f, 2.6f, .09f, .002f, .30f, .25f, .03f, 0, .55f, 0, 0, 0, 1.f},              /* 0 techno line */
    {O_SAW, 0, 0, 2, 0, 0, 190, .84f, 2.6f, .09f, .002f, .30f, .25f, .03f, 0, .55f, .216f, .3706f, 3.f, 1.f},   /* 1 with fuzz */
    {O_REESE, 0, 0, 2, 0, 0, 260, .50f, 2.f, .12f, .003f, .6f, .75f, .05f, .7f, 5.5f, .216f, .3706f, 1.29f, 1.f},  /* 2 garage bass */
    {O_PULSE, 0, 0, 2, 0, 0, 650, .55f, 1.6f, .07f, .001f, .25f, .7f, .02f, 0, 1.76f, .216f, .3706f, 1.31f, 1.f},  /* 3 punk bass */
    {O_SUPER, 0, 1, 0, 0, 1, 700, .30f, .8f, .12f, .003f, .5f, .6f, .10f, 0, 1.76f, 0, 0, 0, .8f},               /* 4 trance chords */
    {O_SUPER, 0, 1, 0, 1, 1, 2600, .35f, 1.5f, .10f, .001f, .5f, .5f, .05f, .5f, 1.76f, 0, 0, 0, 1.f},           /* 5 techno stab */
    {O_PULSE, 0, 0, 4, 0, 1, 3200, .45f, 1.f, .20f, .001f, .6f, .85f, .05f, 0, 1.76f, .23f, .324f, .97f, 1.f},    /* 6 punk lead, 4x */
    {O_SAW, 1, 0, 0, 0, 0, 190, .84f, 2.6f, .09f, .002f, .30f, .25f, .03f, 0, 1.28f, 0, 0, 0, 1.f},              /* 7 line, ladder */
};
#define NPATCH ((int)(sizeof PATCHES / sizeof PATCHES[0]))

static void coefs(void)
{
    float c = CH / FS2;
    fk = fm_expf(-c / patch.fdec); dk = fm_expf(-c / (patch.d * .35f)); rk = fm_expf(-c / (patch.r * .3f));
    apc = c / patch.a; if (apc > 1.f) apc = 1.f;
}
void dsp_patch(int n)
{
    int i;
    patch = PATCHES[n < 0 || n >= NPATCH ? 0 : n]; coefs();
    for (i = 0; i < NV; i++) vo[i].on = 0;
    for (i = 0; i < 12; i++) zfuzz[0][i] = zfuzz[1][i] = 0;
}

static float rnd(Voice *v) { v->rnd = v->rnd * 1664525u + 1013904223u; return (float)(int32_t)v->rnd * 4.65661287e-10f; }
static void start(Voice *v, int note, float vel)
{
    int i;
    for (i = 0; i < 8; i++) v->zl[i] = v->zr[i] = 0;
    v->rnd += 0x9E3779B9u * (ages + 1u);
    for (i = 0; i < 7; i++) v->ph[i] = (v->rnd = v->rnd * 1664525u + 1013904223u);
    v->subph = 0; v->note = (int16_t)note; v->vel = vel; v->amp = 0; v->ds = 1.f; v->fe = 1.f; v->t = 0;
    v->f0 = 440.f * fm_exp2f((float)(note - 69) / 12.f);
    v->tune = rnd(v) * 5.f; v->cutv = 1.f + .05f * rnd(v); v->drift = v->target = 0;
    v->v = 0; v->age = ages++; v->gate = 1; v->fresh = 1; v->on = 1;
}
void dsp_on(int note, float vel)
{
    int i, b = -1; float q = 9.f;
    for (i = 0; i < vmax; i++) if (!vo[i].on) { start(&vo[i], note, vel); return; }
    for (i = 0; i < vmax; i++) if (!vo[i].gate && vo[i].amp < q) { q = vo[i].amp; b = i; }   /* the quietest one let go */
    if (b < 0) for (b = 0, i = 1; i < vmax; i++) if (vo[i].age < vo[b].age) b = i;            /* else the oldest */
    {   /* taken over without a click: filter and level go on from where they are */
        Voice o = vo[b]; Voice *v = &vo[b];
        start(v, note, vel); stolen++;
        for (i = 0; i < 8; i++) { v->zl[i] = o.zl[i]; v->zr[i] = o.zr[i]; }
        v->G = o.G; v->D = o.D; v->a = o.a; v->b = o.b; v->v = o.v; v->t = v->amp = o.amp; v->fresh = 0;
    }
}
void dsp_off(int note)
{
    int i;
    for (i = 0; i < NV; i++) if (vo[i].on && vo[i].gate && vo[i].note == note) vo[i].gate = 0;
}
void dsp_hold(int n)
{
    static const uint8_t N[8] = {45, 52, 57, 60, 64, 67, 69, 72};
    int i;
    for (i = 0; i < NV; i++) { vo[i].on = 0; if (i < n) start(&vo[i], N[i % 8], .5f); }
}
void dsp_init(void) { dsp_patch(0); }

INL uint32_t inc_of(float hz) { return (uint32_t)(int32_t)(hz * (4294967296.f / FS2)); }

/* one control step of one voice: 32 samples at 2x into its core's bus */
static void step(Voice *v, float *bl, float *br)
{
    float x[CH], y[CH], hz, g, G, D, k, e, rs;
    Ramp c;
    int i, st = patch.osc == O_SUPER && patch.stereo;
    for (i = 0; i < CH; i++) x[i] = 0;
    if (st) for (i = 0; i < CH; i++) y[i] = 0;
    /* drift */
    if ((v->rnd & 1u) || v->fresh) v->target = rnd(v) * 14.f; else rnd(v);
    v->drift += (v->target - v->drift) * .00435f;
    hz = v->f0 * (1.f + (v->tune + v->drift * 8.f) * 5.78e-4f * driftk);
#define SAW(i_, m_, g_) do { float h = hz * (m_); uint32_t q = inc_of(h); \
        CALL(saw, (x, &v->ph[i_], q, FS2 / (h * 4294967296.f), g_)); } while (0)
    switch (patch.osc) {
    case O_SAW: SAW(0, 1.f, 1.f); break;
    case O_REESE: SAW(0, .9935f, .6f); SAW(1, 1.0065f, .6f); break;
    case O_SAWS: SAW(0, .9945f, .5f); SAW(1, 1.f, .5f); SAW(2, 1.0055f, .5f); break;
    case O_PULSE: {                                       /* a pulse is two saws at a fixed distance */
        uint32_t q = v->ph[0] - (uint32_t)(.38f * 4294967296.f);
        float r = FS2 / (hz * 4294967296.f); uint32_t in = inc_of(hz);
        CALL(saw, (x, &v->ph[0], in, r, .6f)); CALL(saw, (x, &q, in, r, -.6f)); SAW(1, 1.004f, .5f); break; }
    default: {
        static const float det[7] = {-.0110f, -.0063f, -.0020f, 0, .0020f, .0062f, .0107f};
        for (i = 0; i < 7; i++) {
            float h = hz * (1.f + det[i]), r = FS2 / (h * 4294967296.f), p = i == 3 ? 0.f : i & 1 ? .6f : -.6f;
            if (st) CALL(saw2, (x, y, &v->ph[i], inc_of(h), r, .33f * (1.f - p), .33f * (1.f + p)));
            else CALL(saw, (x, &v->ph[i], inc_of(h), r, .33f));
        } }
    }
    if (patch.sub > 0.f) {                                /* the sine an octave down, straight lines between its steps */
        uint32_t q = inc_of(hz * .5f) * CH;
        float s0 = fm_sin_turns((float)v->subph * 2.3283064e-10f), s1, ds;
        v->subph += q; s1 = fm_sin_turns((float)v->subph * 2.3283064e-10f);
        ds = (s1 - s0) * (patch.sub / CH); s0 *= patch.sub;
        for (i = 0; i < CH; i++) { x[i] += s0; if (st) y[i] += s0; s0 += ds; }
    }
    /* envelopes */
    v->fe *= fk;
    if (v->gate) {
        if (v->t < 1.f) { v->t += apc; v->amp = v->t < 1.f ? v->t : 1.f; }
        else { v->ds *= dk; v->amp = patch.s + (1.f - patch.s) * v->ds; }
    } else v->amp *= rk;
    e = patch.cut * fm_exp2f(patch.env * v->fe * v->vel + cutnow) * (1.f + (v->cutv - 1.f) * driftk);
    g = fm_tanf(FM_PI * fm_clampf(e, 20.f, 17000.f) / FS2);
    rs = 1.f / (1.f + g); G = g * rs;
    if (patch.filt) { float G4 = G * G; G4 *= G4; k = 4.1f * patch.res; D = 1.f / (1.f + k * G4); c.a = k * rs; c.b = 0;
        c.drv = patch.drv * (1.f + .35f * k); }
    else { k = 2.15f * patch.res; D = 1.f / (1.f - k * G * rs); c.a = k * rs * rs; c.b = k * rs; c.drv = patch.drv; }
    e = v->amp * (.45f + .55f * v->vel) * .4f * patch.gain;
    if (v->fresh) { v->G = G; v->D = D; v->a = c.a; v->b = c.b; v->fresh = 0; }
    c.dG = (G - v->G) * (1.f / CH); c.dD = (D - v->D) * (1.f / CH); c.da = (c.a - v->a) * (1.f / CH);
    c.db = (c.b - v->b) * (1.f / CH); c.dv = (e - v->v) * (1.f / CH);
    { float na = c.a, nb = c.b; c.G = v->G; c.D = v->D; c.a = v->a; c.b = v->b; c.v = v->v;
      v->G = G; v->D = D; v->a = na; v->b = nb; v->v = e; }
    if (patch.filt) { CALL(filtb, (x, bl, v->zl, &c)); if (st) CALL(filtb, (y, br, v->zr, &c)); }
    else { CALL(filtc, (x, bl, v->zl, &c)); if (st) CALL(filtc, (y, br, v->zr, &c)); }
    if (!v->gate && v->amp < 1e-3f) v->on = 0;
}

static int share, frames;                                /* voices i with i % share == core */
static void voices(uint32_t core)
{
    float *l = bus[core][0], *r = bus[core][1]; int i, k;
    for (i = 0; i < 2 * frames; i++) l[i] = r[i] = 0;
    for (i = (int)core; i < NV; i += share)
        for (k = 0; k < 2 * frames && vo[i].on; k += CH) step(&vo[i], l + k, r + k);
}

/* ping-pong delay and a four-line reverb at the base rate, as in the sound prototype */
#define DLY 14848
static PLAT_POOL float da[DLY], db[DLY];
static PLAT_POOL float rz0[1423], rz1[1777], rz2[2137], rz3[2557];
static float pre0[512], pre1[256], rc[4], ha, hb, la, lb, hp;
static uint32_t dp, r0, r1, r2, r3, pp;
static __attribute__((noinline)) void space(float *l, float *r, int n)
{
    int i;
    for (i = 0; i < n; i++) {
        float a = da[dp], b = db[dp], L, R, in, d, w, o0, o1, o2, o3, s;
        la += (a - la) * .38f; lb += (b - lb) * .38f; ha += (la - ha) * .03f; hb += (lb - hb) * .03f;
        da[dp] = .5f * (l[i] + r[i]) + .5f * (lb - hb); db[dp] = .55f * (la - ha);
        if (++dp == DLY) dp = 0;
        L = l[i] + .35f * a; R = r[i] + .35f * b; in = .5f * (L + R); hp += (in - hp) * .03f; in -= hp;
        d = pre0[(pp + 512u - 431u) & 511u]; w = in + .6f * d; pre0[pp & 511u] = w; in = d - .6f * w;
        d = pre1[(pp + 256u - 223u) & 255u]; w = in + .6f * d; pre1[pp & 255u] = w; in = d - .6f * w; pp++;
        o0 = rz0[r0]; o1 = rz1[r1]; o2 = rz2[r2]; o3 = rz3[r3];
        rc[0] += (o0 - rc[0]) * .45f; rc[1] += (o1 - rc[1]) * .45f; rc[2] += (o2 - rc[2]) * .45f; rc[3] += (o3 - rc[3]) * .45f;
        s = .5f * (rc[0] + rc[1] + rc[2] + rc[3]); in *= .5f;
        rz0[r0] = in + .86f * (rc[0] - s); rz1[r1] = in + .86f * (rc[1] - s);
        rz2[r2] = in + .86f * (rc[2] - s); rz3[r3] = in + .86f * (rc[3] - s);
        if (++r0 == 1423u) r0 = 0; if (++r1 == 1777u) r1 = 0; if (++r2 == 2137u) r2 = 0; if (++r3 == 2557u) r3 = 0;
        l[i] = L + .22f * (o0 + o2); r[i] = R + .22f * (o1 - o3);
    }
}

void dsp_render(float *l, float *r, int n)
{
    uint32_t t0 = plat_ticks24(), t1, t2; int c, i, st = patch.osc == O_SUPER && patch.stereo, two;
    cutnow += (cutmod - cutnow) * .65f;                  /* a block is 5.8 ms: the ramps inside it do the rest */
    frames = n; two = cores2 && plat_cpu2_on(); share = two ? 2 : 1;
    if (two) {
        plat_cpu2_sync();
        two = plat_cpu2_run(voices, 1);
        voices(0);
        if (!two || plat_cpu2_wait() != 0) voices(1);
        for (c = 0; c <= st; c++) for (i = 0; i < 2 * n; i++) bus[0][c][i] += bus[1][c][i];
    } else voices(0);
    t1 = plat_ticks24();
    for (c = 0; c <= st; c++) {
        float *b = bus[0][c], *o = c ? r : l;
        if (patch.sat) CALL(bussat, (b, 2 * n, 2.5f));
        if (patch.fuzz == 2) CALL(fuzz2, (b, zfuzz[c], 2 * n, patch.fgain, patch.low, patch.tone));
        if (patch.fuzz == 4) CALL(fuzz4, (b, zfuzz[c], 2 * n, patch.fgain, patch.low, patch.tone));
        CALL(down2, (b, o, zdown[c], n));
    }
    if (!st) for (i = 0; i < n; i++) r[i] = l[i];
    t2 = plat_ticks24();
    if (patch.space) space(l, r, n);
    cost.voices = t1 - t0; cost.part = t2 - t1; cost.space = plat_ticks24() - t2; cost.total = plat_ticks24() - t0;
}

/* ---- single operations, float against fixed point: 256 turns each, the best of several runs ---- */
static float mf[256]; static int32_t mi[256];
static float mz[4]; static int32_t mq[4];
#define M PLAT_RAM_CODE __attribute__((noinline)) static void
M m_empty(void) { int i; float a = 0; for (i = 0; i < 256; i++) a = mf[i]; *(volatile float *)&mz[0] = a;
                  for (i = 0; i < 256; i++) *(volatile float *)&mf[i] = mf[i]; }
M m_mac(void) { int i; float a = 0; for (i = 0; i < 256; i++) a = a * .5f + mf[i]; mz[0] = a * 1e-6f; }
M m_div(void) { int i; float a = 1.f; for (i = 0; i < 256; i++) a = mf[i] / (a + 3.f); mz[0] = a * 1e-6f; }
M m_satp(void) { int i; float a = 0; for (i = 0; i < 256; i++) a = satp(a + mf[i]); mz[0] = a * 1e-6f; }
M m_satd(void) { int i; float a = 0; for (i = 0; i < 256; i++) a = satd(a + mf[i]); mz[0] = a * 1e-6f; }
/* four one-pole stages, the body of filter B: float, 32-bit fixed point, and fixed point with 16-bit coefficients */
M m_lpf(void) { float a = mz[0], b = mz[1], c = mz[2], d = mz[3], G = .3f, t, y; int i;
    for (i = 0; i < 256; i++) { y = mf[i]; t = (y - a) * G; y = t + a; a = y + t; t = (y - b) * G; y = t + b; b = y + t;
        t = (y - c) * G; y = t + c; c = y + t; t = (y - d) * G; y = t + d; d = y + t; mf[i] = y; }
    mz[0] = a; mz[1] = b; mz[2] = c; mz[3] = d; }
#define Q(x_) (int32_t)(((int64_t)(x_) * G) >> 31)
M m_lpq(void) { int32_t a = mq[0], b = mq[1], c = mq[2], d = mq[3], G = 644245094, t, y; int i;
    for (i = 0; i < 256; i++) { y = mi[i]; t = Q(y - a); y = t + a; a = y + t; t = Q(y - b); y = t + b; b = y + t;
        t = Q(y - c); y = t + c; c = y + t; t = Q(y - d); y = t + d; d = y + t; mi[i] = y; }
    mq[0] = a; mq[1] = b; mq[2] = c; mq[3] = d; }
#undef Q
#define Q(x_) ((((x_) >> 8) * G) >> 7)
M m_lps(void) { int32_t a = mq[0], b = mq[1], c = mq[2], d = mq[3], G = 9830, t, y; int i;   /* coarse: 16-bit signal */
    for (i = 0; i < 256; i++) { y = mi[i] >> 8; t = Q(y - a); y = t + a; a = y + t; t = Q(y - b); y = t + b; b = y + t;
        t = Q(y - c); y = t + c; c = y + t; t = Q(y - d); y = t + d; d = y + t; mi[i] = y; }
    mq[0] = a; mq[1] = b; mq[2] = c; mq[3] = d; }
#undef Q
/* a saw: integer phase against a float phase that has to be wrapped by hand */
M m_sawi(void) { uint32_t p = 1u; saw_r(mf, &p, 10000000u, 1e-7f, 1.f); }
M m_sawf(void) { float p = .1f, dt = .0023f; int i;
    for (i = 0; i < CH; i++) { float s = p + p - 1.f, t;
        if (p < dt) { t = p / dt; s -= t + t - t * t - 1.f; } else if (p > 1.f - dt) { t = (p - 1.f) / dt; s -= t * t + t + t + 1.f; }
        mf[i] += s; p += dt; if (p >= 1.f) p -= 1.f; } }
void dsp_micro(void)                                     /* in the render, so only the faster interrupts cut in */
{
    static void (*const F[NMICRO])(void) = {m_empty, m_mac, m_div, m_satp, m_satd, m_lpf, m_lpq, m_lps, m_sawi, m_sawf, 0, 0};
    int i, k, j;
    for (i = 0; i < NMICRO && F[i]; i++) {
        uint32_t best = ~0u;
        for (k = 0; k < 12; k++) { uint32_t t;
            for (j = 0; j < 256; j++) { mf[j] = .001f * (float)(j - 128); mi[j] = (j - 128) << 20; }
            for (j = 0; j < 4; j++) { mz[j] = 0; mq[j] = 0; }
            t = plat_ticks24(); F[i](); t = plat_ticks24() - t; if (t < best) best = t; }
        micro[i] = best;
    }
}
