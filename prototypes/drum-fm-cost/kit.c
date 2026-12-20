/* PROTOTYPE, throwaway. Synthesised drums and an FM voice, written to be measured on the FM-1 beside the voices of the
 * voice cost benchmark, whose code is taken in whole and unchanged. Built for the device and, with PLAT_HOST, for the
 * computer. SPDX-License-Identifier: GPL-3.0-or-later */
#include "../voice-cost/dsp.c"
#include "kit.h"

typedef struct { uint32_t inc[6]; int32_t dinc; float a, da, n, dn, v, dv, G, D, K, b, w; } Dr;
typedef struct {
    uint32_t ph[6], rnd;
    float z[3], G, D, K, b, w, v, ve;                       /* v where the level's ramp ended, ve where it goes */
    float e1, e2, ea, en, k1, k2, ka, kn, t;             /* pitch, body and noise envelopes and their step */
    const struct Dp *p; uint8_t on, hold, cut, snd; uint32_t age;
} Drum;

/* a sine of an integer phase: the wrap is free. Degree 7, 6e-7 off at most */
INL float sinp(uint32_t p)
{
    int32_t a = (int32_t)(p + 0x40000000u); uint32_t u = a < 0 ? 0u - (uint32_t)a : (uint32_t)a;
    float x = (float)(int32_t)(u - 0x40000000u) * 1.46291812e-9f, y = x * x;
    return x * (.999996616f + y * (-.166648284f + y * (.00830632511f + y * -.000183636509f)));
}
#define NOISE(r_) ((float)(int32_t)(r_) * 4.65661287e-10f)

#define KN(n) n##_x
#define KATTR __attribute__((noinline)) static
#include "kern.h"
#define KN(n) n##_r
#define KATTR PLAT_RAM_CODE __attribute__((noinline)) static
#include "kern.h"
#define KCALL(f, args) do { if (kern == K_XIP) f##_x args; else PLAT_FAR(f##_r) args; } while (0)

KitCost kcost;
uint8_t held_s, held_d, held_f;
static float kbus[2 * BLK], fbus[2 * BLK], zk[8], zf[8], kdc, fdc;
static int over = 2, ksat = 1, kitn, ffilt = -1, fops, sel;
static float gs = 1.f, gf = 1.f, gd = 1.f;

/* ---- drums ---- */
enum { M_KICK, M_SNARE, M_CLAP, M_METAL };
/* pitch f * (1 + p1 e^-t/t1 + p2 e^-t/t2); body level e^-t/ta after hold; noise level nl e^-t/tn through fc with
 * damping K. b: the second sine of sd and rim, the high-pass part of cp, the noise of the metal sounds */
typedef struct Dp { uint8_t m; float f, p1, t1, p2, t2, hold, ta, drv, f2, b, nl, tn, fc, K, gain; } Dp;
static const Dp KITS[NKIT][NSOUND] = {
 {  /* techno: long low bd into the saturation, dry sd, bright hats */
  {M_KICK, 48, 4.5f, .006f, 1.3f, .035f, .03f, .14f, 2.4f, 0, 0, 1.2f, .004f, 2500, 0, .62f},
  {M_SNARE, 185, 1.2f, .008f, 0, 1, 0, .050f, 1.0f, 1.75f, .6f, .8f, .075f, 2400, 1.0f, .42f},
  {M_METAL, 1, 0, 1, 0, 1, 0, 1, 0, 0, .55f, 1, .022f, 8200, .9f, 1.00f},
  {M_METAL, 1, 0, 1, 0, 1, 0, 1, 0, 0, .55f, 1, .130f, 7600, .9f, .84f},
  {M_CLAP, 0, 0, 1, 0, 1, .010f, 1, 0, 0, .08f, 2.2f, .070f, 1150, .55f, .68f},
  {M_SNARE, 480, .5f, .003f, 0, 1, 0, .014f, 2.2f, 3.55f, .7f, .25f, .004f, 3000, 1.f, .36f},
  {M_KICK, 82, 1.0f, .010f, .35f, .070f, .01f, .130f, 1.5f, 0, 0, .7f, .006f, 2000, 0, .48f},
  {M_KICK, 123, 1.0f, .009f, .35f, .060f, .01f, .105f, 1.5f, 0, 0, .7f, .006f, 2200, 0, .45f},
  {M_KICK, 174, 1.0f, .008f, .35f, .050f, .01f, .085f, 1.5f, 0, 0, .7f, .006f, 2500, 0, .42f},
  {M_METAL, 1.31f, 0, 1, 0, 1, 0, 1, 0, 0, 1.4f, 1, .420f, 5200, 1.1f, .60f},
  {M_METAL, 1.62f, 0, 1, 0, 1, 0, 1, 0, 0, .18f, 1, .300f, 6000, .7f, .68f}},
 {  /* trance: tighter, higher bd with a sharp front, big sd and open hats */
  {M_KICK, 52, 6.5f, .005f, 2.0f, .028f, .02f, .10f, 2.0f, 0, 0, 1.8f, .003f, 5000, 0, .62f},
  {M_SNARE, 205, 1.0f, .007f, 0, 1, 0, .060f, .9f, 1.62f, .6f, 1.0f, .110f, 2000, .9f, .42f},
  {M_METAL, 1.08f, 0, 1, 0, 1, 0, 1, 0, 0, .8f, 1, .018f, 9000, .9f, 1.00f},
  {M_METAL, 1.08f, 0, 1, 0, 1, 0, 1, 0, 0, .8f, 1, .160f, 8000, .9f, .84f},
  {M_CLAP, 0, 0, 1, 0, 1, .011f, 1, 0, 0, .12f, 2.2f, .110f, 1300, .6f, .68f},
  {M_SNARE, 520, .5f, .003f, 0, 1, 0, .012f, 2.0f, 3.4f, .7f, .25f, .004f, 3000, 1.f, .36f},
  {M_KICK, 92, 1.1f, .010f, .35f, .070f, .01f, .130f, 1.4f, 0, 0, .7f, .006f, 2500, 0, .48f},
  {M_KICK, 138, 1.1f, .009f, .35f, .060f, .01f, .105f, 1.4f, 0, 0, .7f, .006f, 2700, 0, .45f},
  {M_KICK, 196, 1.1f, .008f, .35f, .050f, .01f, .085f, 1.4f, 0, 0, .7f, .006f, 3000, 0, .42f},
  {M_METAL, 1.4f, 0, 1, 0, 1, 0, 1, 0, 0, 1.6f, 1, .500f, 5600, 1.1f, .60f},
  {M_METAL, 1.7f, 0, 1, 0, 1, 0, 1, 0, 0, .2f, 1, .300f, 6500, .7f, .68f}},
 {  /* garage: short round bd, thin snappy sd with a ring, ticking hats */
  {M_KICK, 56, 3.2f, .006f, .8f, .025f, .01f, .075f, 1.5f, 0, 0, .9f, .003f, 3500, 0, .64f},
  {M_SNARE, 235, .9f, .006f, 0, 1, 0, .034f, 1.3f, 1.50f, .8f, .65f, .048f, 3400, .8f, .44f},
  {M_METAL, 1.2f, 0, 1, 0, 1, 0, 1, 0, 0, .35f, 1, .013f, 9500, .8f, 1.10f},
  {M_METAL, 1.2f, 0, 1, 0, 1, 0, 1, 0, 0, .35f, 1, .085f, 8800, .8f, .90f},
  {M_CLAP, 0, 0, 1, 0, 1, .008f, 1, 0, 0, .10f, 2.2f, .050f, 1600, .6f, .68f},
  {M_SNARE, 640, .4f, .002f, 0, 1, 0, .011f, 2.0f, 2.9f, .7f, .2f, .003f, 4000, 1.f, .36f},
  {M_KICK, 98, .8f, .010f, .25f, .060f, .01f, .100f, 1.3f, 0, 0, .5f, .005f, 2500, 0, .48f},
  {M_KICK, 147, .8f, .009f, .25f, .050f, .01f, .085f, 1.3f, 0, 0, .5f, .005f, 2700, 0, .45f},
  {M_KICK, 208, .8f, .008f, .25f, .045f, .01f, .070f, 1.3f, 0, 0, .5f, .005f, 3000, 0, .42f},
  {M_METAL, 1.5f, 0, 1, 0, 1, 0, 1, 0, 0, 1.0f, 1, .350f, 6200, 1.0f, .60f},
  {M_METAL, 1.8f, 0, 1, 0, 1, 0, 1, 0, 0, .12f, 1, .240f, 7000, .7f, .68f}},
 {  /* punk: hard, dirty, close */
  {M_KICK, 62, 4.0f, .005f, 1.1f, .020f, .015f, .065f, 4.5f, 0, 0, 2.6f, .006f, 4500, 0, .56f},
  {M_SNARE, 170, 1.6f, .010f, 0, 1, .01f, .070f, 2.6f, 1.83f, .5f, 1.9f, .095f, 1500, 1.0f, .44f},
  {M_METAL, .82f, 0, 1, 0, 1, 0, 1, 0, 0, .7f, 1, .030f, 6000, .8f, .84f},
  {M_METAL, .82f, 0, 1, 0, 1, 0, 1, 0, 0, .7f, 1, .190f, 5400, .8f, .72f},
  {M_CLAP, 0, 0, 1, 0, 1, .009f, 1, 0, 0, .20f, 3.5f, .060f, 950, .7f, .63f},
  {M_SNARE, 400, .5f, .003f, 0, 1, 0, .018f, 3.5f, 4.1f, .7f, .6f, .006f, 2500, 1.f, .34f},
  {M_KICK, 88, 1.5f, .010f, .4f, .060f, .01f, .120f, 3.0f, 0, 0, 1.4f, .008f, 3000, 0, .44f},
  {M_KICK, 131, 1.5f, .009f, .4f, .050f, .01f, .100f, 3.0f, 0, 0, 1.4f, .008f, 3200, 0, .42f},
  {M_KICK, 185, 1.5f, .008f, .4f, .045f, .01f, .085f, 3.0f, 0, 0, 1.4f, .008f, 3500, 0, .40f},
  {M_METAL, 1.1f, 0, 1, 0, 1, 0, 1, 0, 0, 1.8f, 1, .450f, 4000, 1.1f, .60f},
  {M_METAL, 1.4f, 0, 1, 0, 1, 0, 1, 0, 0, .3f, 1, .280f, 5000, .8f, .64f}},
};
static const float METAL[6] = {317.f, 431.f, 563.f, 618.f, 827.f, 1061.f};   /* chosen here: no simple ratio between any two */
static Drum dr[ND];
static uint32_t dage;

static void hit(int snd, float vel, int hold)
{
    const Dp *p = &KITS[kitn][snd]; Drum *d; int i, b = -1; uint32_t r;
    float fs = FS * (float)over, dt = CH / fs, g;
    for (i = 0; i < ND; i++) {                           /* the same sound again, or hh after oh: the old one fades in 3 ms */
        if (dr[i].on && !hold && !dr[i].hold && (dr[i].snd == snd || (snd == HH && dr[i].snd == OH))) dr[i].cut = 1;
        if (b < 0 && !dr[i].on) b = i;
    }
    if (b < 0) for (b = 0, i = 1; i < ND; i++) if (dr[i].age < dr[b].age) b = i;
    d = &dr[b]; r = d->rnd + 0x9E3779B9u * (dage + 1u);
    *d = (Drum){.rnd = r, .p = p, .snd = (uint8_t)snd, .hold = (uint8_t)hold, .age = dage++, .e1 = 1, .e2 = 1, .ea = 1, .en = 1};
    if (p->m == M_METAL) for (i = 0; i < 6; i++) d->ph[i] = (r = r * 1664525u + 1013904223u);
    d->k1 = fm_expf(-dt / p->t1); d->k2 = fm_expf(-dt / p->t2); d->ka = fm_expf(-dt / p->ta); d->kn = fm_expf(-dt / p->tn);
    g = fm_tanf(FM_PI * p->fc / fs); d->K = p->K; d->D = 1.f / (1.f + g * (g + p->K)); d->b = p->b; d->w = .55f;
    if (p->m == M_METAL) { float q = fm_tanf(FM_PI * 9000.f / fs); d->w = q / (1.f + q) * 1.1f; if (over == 2) d->b *= 1.4142136f; }
    d->G = p->m == M_KICK ? g / (1.f + g) : g;
    d->ve = d->v = p->gain * vel; d->on = 1;
}
static void dstep(Drum *d, float *o)
{
    const Dp *p = d->p; Dr c; int i; float w = 4294967296.f / (FS * (float)over), dt = CH / (FS * (float)over);
    float f = p->f * (1.f + p->p1 * d->e1 + p->p2 * d->e2), a = d->ea, n = d->en, nl = p->nl * (over == 2 && p->m != M_METAL ? 1.4142136f : 1.f), f1;
    c.G = d->G; c.D = d->D; c.K = d->K; c.b = d->b; c.w = d->w; c.v = d->v;
    if (!d->hold) {
        d->t += dt; d->e1 *= d->k1; d->e2 *= d->k2;
        if (p->m == M_CLAP) {                            /* three short bursts hold apart, then the tail */
            float g = p->hold, t = d->t;
            if (t < 3.f * g) { while (t >= g) t -= g; d->en = fm_expf(-t / (.3f * g)); d->ea = 1.f; }
            else { if (d->ea == 1.f) { d->en = 1.f; d->ea = 0; } else d->en *= d->kn; }
        } else { d->en *= d->kn; if (d->t > p->hold) d->ea *= d->ka; }
        if (d->cut) d->ve = d->ve > 1e-3f ? d->ve * (over == 2 ? .88f : .774f) - 1e-4f : 0;
    }
    c.a = a * p->drv; c.da = (d->ea - a) * p->drv * (1.f / CH); c.n = n * nl; c.dn = (d->en - n) * nl * (1.f / CH);
    c.dv = (d->ve - d->v) * (1.f / CH); d->v = d->ve;
    if (p->m == M_METAL) for (i = 0; i < 6; i++) c.inc[i] = (uint32_t)(int32_t)(METAL[i] * p->f * w);
    else {
        f1 = p->f * (1.f + p->p1 * d->e1 + p->p2 * d->e2);
        c.inc[0] = (uint32_t)(int32_t)(f * w); c.dinc = (int32_t)((f1 - f) * w * (1.f / CH)); c.inc[1] = (uint32_t)(int32_t)(f * p->f2 * w);
    }
    switch (p->m) {
    case M_KICK: KCALL(kick, (o, d, &c)); break;
    case M_SNARE: KCALL(snare, (o, d, &c)); break;
    case M_CLAP: KCALL(clap, (o, d, &c)); break;
    default: KCALL(metal, (o, d, &c));
    }
    {   /* gone at -66 dB */
        float l = p->m == M_KICK ? d->ea : p->m == M_SNARE ? (d->ea > d->en ? d->ea : d->en) : p->m == M_CLAP ? (d->ea == 1.f ? 1.f : d->en) : d->en;
        if (!d->hold && (l < 5e-4f || (d->cut && d->v == 0.f))) d->on = 0;
    }
}

/* ---- FM: true frequency modulation as Strudel does it, then the project's filter C ---- */
typedef struct { float fmi, fmh, fmi2, fmh2, fa, fd, fs, a, d, s, r, cut, res, env, fdec, drv, gain; } Fp;
static const Fp FPS[] = {
    /* fmi fmh fmi2 fmh2 | fmattack fmdecay fmsustain (fa < 0: no envelope) | a d s r | cut (0: no filter) res env fdec drv | gain */
    {4, 1, 0, 1, -1, 0, 1, .002f, .3f, 1, .05f, 0, 0, 0, 1, 1, 1},                              /* 0 steady: for measuring */
    {3, 1, 0, 1, .001f, .18f, .12f, .002f, .5f, .6f, .05f, 900, .35f, 1.5f, .12f, 1.2f, 1.3f},  /* 1 garage bass */
    {1.2f, 2, 0, 1, .001f, .05f, .35f, .002f, .4f, .7f, .05f, 0, 0, 0, 1, 1, 1},                /* 2 garage organ */
    {2.5f, 3.5f, 0, 1, .001f, .35f, .05f, .001f, .45f, 0, .25f, 0, 0, 0, 1, 1, .8f},             /* 3 trance bell */
    {5, 1.41f, 0, 1, .001f, .14f, .1f, .001f, .3f, .15f, .08f, 1800, .45f, 1.5f, .10f, 1.8f, 1.1f}, /* 4 techno stab */
    {6, .5f, 1.5f, 3, .001f, .4f, .5f, .001f, .5f, .8f, .05f, 2600, .5f, 1, .15f, 3.f, .9f},    /* 5 punk lead, three sines */
};
#define NFP ((int)(sizeof FPS / sizeof FPS[0]))
typedef struct { uint32_t ph[3], age; float z[8], G, D, a, b, v, f0, vel, amp, ds, fe, t, ie; uint8_t on, gate, fresh, dec; int16_t note; } Fv;
static Fv fv[NFM];
static Fp fp;
static float fka, fkd, fkr, ffk, fdk, frk, fap;
static uint32_t fage;
static void fcoefs(void)
{
    float c = CH / FS2, s = fp.fs < .001f ? .001f : fp.fs, d = fp.fd < .001f ? .001f : fp.fd, a = fp.fa < .001f ? .001f : fp.fa;
    fka = fm_powf(1000.f, c / a); fkd = fm_powf(s, c / d); fkr = fm_powf(.001f, c / (fp.r < .01f ? .01f : fp.r));
    ffk = fm_expf(-c / fp.fdec); fdk = fm_expf(-c / (fp.d * .35f)); frk = fm_expf(-c / (fp.r * .3f)); fap = c / fp.a; if (fap > 1.f) fap = 1.f;
}
static void fpatch(int n) { int i; fp = FPS[n < NFP ? n : 0]; ffilt = -1; fops = fp.fmi2 > 0.f ? 3 : 2; fcoefs(); for (i = 0; i < NFM; i++) fv[i].on = 0; held_f = 0; }
static void fon(int note, float vel)
{
    int i, b = -1; Fv *v;
    for (i = 0; i < NFM; i++) if (!fv[i].on) { b = i; break; }
    if (b < 0) for (b = 0, i = 1; i < NFM; i++) if (fv[i].age < fv[b].age) b = i;
    v = &fv[b]; *v = (Fv){.f0 = 440.f * fm_exp2f((float)(note - 69) / 12.f), .vel = vel, .ds = 1, .fe = 1, .on = 1, .gate = 1, .fresh = 1, .note = (int16_t)note, .age = fage++};
    v->ie = fp.fa < 0.f ? 1.f : .001f;
}
static void foff(int note) { int i; for (i = 0; i < NFM; i++) if (fv[i].on && fv[i].gate && fv[i].note == note) fv[i].gate = 0; }
INL float devc(float hz) { return (hz > .49f * FS2 ? .49f * FS2 : hz) * (4294967296.f / FS2); }
static void fstep(Fv *v, float *o)
{
    float x[CH], i0 = v->ie, i1, d0, d1, hz = v->f0, hm = hz * fp.fmh, e; uint32_t im = inc_of(hm > .49f * FS2 ? .49f * FS2 : hm); int i;
    if (fp.fa >= 0.f) {
        if (!v->gate) v->ie *= fkr;
        else if (!v->dec) { v->ie *= fka; if (v->ie >= 1.f) { v->ie = 1.f; v->dec = 1; } }
        else { v->ie *= fkd; if (v->ie < fp.fs) v->ie = fp.fs; if (v->ie < .001f) v->ie = .001f; }
    }
    i1 = v->ie; d0 = devc(fp.fmi * i0 * hm); d1 = devc(fp.fmi * i1 * hm);
    if (fops == 3) { float h2 = hz * fp.fmh2; KCALL(fm3, (x, v->ph, inc_of(hz), im, inc_of(h2), d0, (d1 - d0) * (1.f / CH), devc(fp.fmi2 * h2))); }
    else KCALL(fm2, (x, v->ph, inc_of(hz), im, d0, (d1 - d0) * (1.f / CH)));
    v->fe *= ffk;
    if (v->gate) {
        if (v->t < 1.f) { v->t += fap; v->amp = v->t < 1.f ? v->t : 1.f; }
        else { v->ds *= fdk; v->amp = fp.s + (1.f - fp.s) * v->ds; }
    } else v->amp *= frk;
    e = v->amp * (.45f + .55f * v->vel) * .4f * fp.gain;
    if (ffilt < 0 ? fp.cut > 0.f : ffilt) {              /* as in the voice cost benchmark's step() */
        Ramp c; float fc = (fp.cut > 0.f ? fp.cut : 2000.f) * fm_exp2f(fp.env * v->fe * v->vel), g = fm_tanf(FM_PI * fm_clampf(fc, 20.f, 17000.f) / FS2);
        float rs = 1.f / (1.f + g), G = g * rs, k = 2.15f * fp.res, D = 1.f / (1.f - k * G * rs), a = k * rs * rs, b = k * rs;
        if (v->fresh) { v->G = G; v->D = D; v->a = a; v->b = b; }
        c.drv = fp.drv; c.G = v->G; c.D = v->D; c.a = v->a; c.b = v->b; c.v = v->v;
        c.dG = (G - v->G) * (1.f / CH); c.dD = (D - v->D) * (1.f / CH); c.da = (a - v->a) * (1.f / CH); c.db = (b - v->b) * (1.f / CH);
        c.dv = (e - v->v) * (1.f / CH); v->G = G; v->D = D; v->a = a; v->b = b;
        CALL(filtc, (x, o, v->z, &c));
    } else { float g = v->v, dg = (e - g) * (1.f / CH); for (i = 0; i < CH; i++) { o[i] += g * x[i]; g += dg; } }
    v->v = e; v->fresh = 0;
    if ((!v->gate || fp.s <= 0.f) && v->t >= 1.f && v->amp < 1e-3f) v->on = 0;
}

/* ---- control and mix ---- */
void kit_off(void) { int i; dsp_hold(0); for (i = 0; i < ND; i++) dr[i].on = 0; for (i = 0; i < NFM; i++) fv[i].on = 0; held_s = held_d = held_f = 0; }
void kit_init(void) { dsp_init(); fpatch(0); kit_off(); }
void kit_midi(uint32_t st, uint32_t a, uint32_t v)
{
    static const uint8_t GM[NSOUND] = {36, 38, 42, 46, 39, 37, 45, 47, 50, 49, 51};
    uint32_t ch = st & 15u, i; float x = (float)v / 127.f;
    switch (st & 0xF0u) {
    case 0x90: if (v) { if (ch == 9u) { for (i = 0; i < NSOUND; i++) if (GM[i] == a) hit((int)i, x, 0); }
            else if (ch == 1u) fon((int)a, x); else dsp_on((int)a, x); break; } /* fall through */
    case 0x80: if (ch == 1u) foff((int)a); else if (ch != 9u) dsp_off((int)a); break;
    case 0xC0: if (ch == 9u) kitn = a < NKIT ? (int)a : 0; else if (ch == 1u) fpatch((int)a); else { dsp_patch((int)a); held_s = 0; } break;
    case 0xB0: switch (a) {
        case 20: dsp_hold((int)v); held_s = (uint8_t)v; break;
        case 21: patch.osc = (uint8_t)(v < NOSC ? v : 0); break;
        case 22: patch.filt = v != 0; patch.drv = v ? 1.28f : 1.76f; break;
        case 23: patch.stereo = v != 0; break;
        case 24: patch.fuzz = (uint8_t)v; if (v && patch.fgain == 0.f) { patch.fgain = .9f; patch.low = .2f; patch.tone = .37f; } break;
        case 25: patch.sat = v != 0; break;
        case 26: patch.space = v != 0; break;
        case 27: kern = (int)(v < NKERN ? v : 1); break;
        case 34: vmax = v < 1u ? 1 : v > NV ? NV : (int)v; dsp_hold(0); held_s = 0; break;
        case 40: sel = v < NSOUND ? (int)v : 0; break;
        case 41: for (i = 0; i < v && held_d < ND; i++) { hit(sel, .5f, 1); held_d++; } break;
        case 42: over = v == 1u ? 1 : 2; for (i = 0; i < ND; i++) dr[i].on = 0; held_d = 0; break;
        case 43: ksat = v != 0; break;
        case 44: for (i = 0; i < NFM; i++) fv[i].on = 0; for (i = 0; i < v && i < NFM; i++) fon(45 + 3 * (int)(i % 8u), .5f); held_f = (uint8_t)i; break;
        case 45: ffilt = v != 0; break;
        case 46: fops = v == 3u ? 3 : 2; if (v == 3u && fp.fmi2 <= 0.f) { fp.fmi2 = 1.5f; fp.fmh2 = 3.f; } break;
        case 47: fp.fmi = (float)v / 8.f; break;
        case 48: fp.fmh = (float)v / 8.f; break;
        case 50: gs = (float)v / 64.f; break;
        case 51: gf = (float)v / 64.f; break;
        case 52: gd = (float)v / 64.f; break;
        case 74: cutmod = ((float)v - 64.f) / 16.f; break;
        case 120: kit_off(); break;
        default: break; } break;
    default: break;
    }
}

void kit_render(float *l, float *r, int n)
{
    uint32_t t0 = plat_ticks24(), t1, t2, t3, t4; static float tmp[BLK]; float *b;
    int c, i, k, st = patch.osc == O_SUPER && patch.stereo, fany = 0, dn = over * n;
    cutnow += (cutmod - cutnow) * .65f; frames = n; share = 1;
    voices(0);                                           /* the voice cost benchmark's, one core */
    t1 = plat_ticks24();
    for (i = 0; i < dn; i++) kbus[i] = 0;
    for (i = 0; i < ND; i++) for (k = 0; k < dn && dr[i].on; k += CH) dstep(&dr[i], kbus + k);
    t2 = plat_ticks24();
    for (i = 0; i < 2 * n; i++) fbus[i] = 0;
    for (i = 0; i < NFM; i++) for (k = 0; k < 2 * n && fv[i].on; k += CH) { fstep(&fv[i], fbus + k); fany = 1; }
    t3 = plat_ticks24();
    for (c = 0; c <= st; c++) {                          /* the synth Part, as in dsp_render */
        float *o = c ? r : l; b = bus[0][c];
        if (patch.sat) CALL(bussat, (b, 2 * n, 2.5f));
        if (patch.fuzz == 2) CALL(fuzz2, (b, zfuzz[c], 2 * n, patch.fgain, patch.low, patch.tone));
        if (patch.fuzz == 4) CALL(fuzz4, (b, zfuzz[c], 2 * n, patch.fgain, patch.low, patch.tone));
        CALL(down2, (b, o, zdown[c], n));
        for (i = 0; i < n; i++) o[i] *= gs;
    }
    if (!st) for (i = 0; i < n; i++) r[i] = l[i];
    (void)fany;                                          /* the FM Part always costs its down-sampling, as a Part would */
    CALL(down2, (fbus, tmp, zf, n));
    for (i = 0; i < n; i++) { float y = tmp[i]; fdc += (y - fdc) * .0014f; y = gf * (y - fdc); l[i] += y; r[i] += y; }
    t4 = plat_ticks24();
    if (patch.space) space(l, r, n);
    kcost.space = plat_ticks24() - t4; t4 -= t3;
    t3 -= t2; kcost.fm = t3; kcost.drums = t2 - t1; kcost.synth = t1 - t0;
    t0 = plat_ticks24();                                 /* the drum Part goes around the delay and the reverb */
    if (ksat) CALL(bussat, (kbus, dn, 2.5f));
    b = kbus; if (over == 2) { CALL(down2, (kbus, tmp, zk, n)); b = tmp; }
    for (i = 0; i < n; i++) { float y = b[i]; kdc += (y - kdc) * .0014f; y = gd * (y - kdc); l[i] += y; r[i] += y; }
    kcost.parts = t4 + (plat_ticks24() - t0);
}
