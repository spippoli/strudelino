/* PROTOTYPE, throwaway. Everything decided for the sound, together: four synth Parts (Synth and FM), the drum Part, hpf, bpf
 * and distort per note, fuzz per Part, pan and sends per note, ducking, a 1-second delay, a reverb and a limiter, on one
 * core or two, with voices taken from one budget by cost. The voice, FM and drum loops are those already measured in
 * ../voice-cost and ../drum-fm-cost, unchanged. SPDX-License-Identifier: GPL-3.0-or-later */
#include "fx.h"
#include "plat.h"
#include "fastmath.h"
#define FS 44117.647f
#define FS2 (2.f * FS)
#define DROOP 1.2818e-3f
#define ROUND .47316f
#define INL static inline __attribute__((always_inline))
typedef struct { float G, D, a, b, v, dG, dD, da, db, dv, drv; } Ramp;
INL float clampx(float x) { return x < -3.f ? -3.f : x > 3.f ? 3.f : x; }
INL float satd(float x) { x = clampx(x); return x * (27.f + x * x) / (27.f + 9.f * x * x); }
/* a sine of an integer phase */
INL float sinp(uint32_t p)
{
    int32_t a = (int32_t)(p + 0x40000000u); uint32_t u = a < 0 ? 0u - (uint32_t)a : (uint32_t)a;
    float x = (float)(int32_t)(u - 0x40000000u) * 1.46291812e-9f, y = x * x;
    return x * (.999996616f + y * (-.166648284f + y * (.00830632511f + y * -.000183636509f)));
}
#define NOISE(r_) ((float)(int32_t)(r_) * 4.65661287e-10f)
typedef struct { uint32_t inc[6]; int32_t dinc; float a, da, n, dn, v, dv, G, D, K, b, w; } Dr;
typedef struct {
    uint32_t ph[6], rnd;
    float z[3], G, D, K, b, w, v, ve, e1, e2, ea, en, k1, k2, ka, kn, t;
    const struct Dp *p; uint8_t on, hold, cut, snd; uint32_t age;
    float hz[2];
} Drum;

#define KN(n) n##_d
#define KATTR PLAT_RAM_CODE __attribute__((noinline)) static
#define KSAT satd
#include "../voice-cost/kern.h"
#define KN(n) n##_d
#define KATTR PLAT_RAM_CODE __attribute__((noinline)) static
#include "../drum-fm-cost/kern.h"
#include "kern.h"
#include "avg.h"
#define CALL(f, args) PLAT_FAR(f##_d) args
#define KCALL CALL
#define XC(f, args) PLAT_FAR(f) args

static int kitn, sel;
#include "drums.h"

typedef struct {
    uint8_t osc, filt, stereo, fuzz;                     /* filt 0 C, 1 B, 2 none; fuzz 0, 2, 4 */
    float cut, res, env, fdec, a, d, s, r, sub, drv, low, tone, fgain, gain;
    float fmi, fmh, fmi2, fmh2;
    float hpf, bpf, dist, pan, dly, rev;                 /* Hz, Hz, amount; 0: off */
    float cutmod, cutnow, fk, dk, rk, ap, pre, post, mx[4], Gh, Dh, Gb, Db;
    uint8_t duck, sends, est;                            /* est: what one voice costs, in 0.1 % of a core */
    float dg[BLK * 2 / CH + 1], zf[12], fk75, punch, penv, pdec, fmenv;
} Part;
typedef struct {
    uint32_t ph[7], subph, rnd, age;
    float zl[8], zr[8], zh[4], zb[4], G, D, a, b, v, f0, vel, amp, ds, fe, tune, cutv, drift, target, t;
    float age2, zd[2][2]; int16_t note; uint8_t on, gate, fresh, part, hold;
} Voice;
static Part pt[NP];
static Voice vo[NV];
static float gbus[2][4][2 * BLK], fbus[2][NP][2 * BLK];   /* per core, at 2x: left, right, delay, reverb; and a mono bus for each fuzzed Part */
static float kb2[2][2][2 * BLK], kb1[2][4][BLK];          /* drums per core: at 2x left, right; at 1x left, right, delay, reverb */
static float one[4][BLK], kone[2][BLK], zdown[4][8], zk[2][8], kdc[2];
static float dpan, dhp, ddist, ddly, drev, dmx[4], dpre, dpost, dG[2], dD[2];
static uint8_t dmetal;
static uint32_t ages;
static int frames, nc = 1, fxon = 1, limon = 1, duckon, budget;
int cores2, two_now;
static int avg = 1, ofilt, ffilt, fzv = 1,   /* ffilt: the new filter C also before a fuzz */   /* ofilt: the old filter; fzv: 0 the old fuzz, 1 one clip, 2 two */
     truew, shared;                                /* shared: notes of a Part with the same pan and sends mixed once, not one by one */
static float driftk = 1.f;                               /* 0 on the computer, to measure aliasing */
Cost cost;
Steal steal;
/* what one voice costs, in 0.1 % of a core: overhead, saw, filter C, filter B, hpf or bpf, distort, mix with sends, FM sine. CC 64 to 71 */
static uint8_t W[8] = {8, 10, 40, 46, 10, 8, 8, 8};
static const uint8_t WD[4] = {30, 49, 25, 15};           /* kick, snare, clap, metal, as measured */
static float duckt = 9.f, duckdepth = .8f, duckatt = .2f;

static const Part PATCHES[] = {
    /* 0 to 7 are voice-cost's, 8 to 12 drum-fm-cost's FM ones, without the envelope on fm */
    {O_SAW, 0, 0, 0, 190, .84f, 2.6f, .09f, .002f, .30f, .25f, .03f, 0, .55f, .216f, .3706f, 3.f, 1.f},
    {O_SAW, 0, 0, 2, 190, .84f, 2.6f, .09f, .002f, .30f, .25f, .03f, 0, .55f, .216f, .3706f, 3.f, 1.f},
    {O_REESE, 0, 0, 2, 260, .50f, 2.f, .12f, .003f, .6f, .75f, .05f, .7f, 5.5f, .216f, .3706f, 1.29f, 1.f},
    {O_PULSE, 0, 0, 2, 650, .55f, 1.6f, .07f, .001f, .25f, .7f, .02f, 0, 1.76f, .216f, .3706f, 1.31f, 1.f},
    {O_SUPER, 0, 1, 0, 700, .30f, .8f, .12f, .003f, .5f, .6f, .10f, 0, 1.76f, .2f, .37f, .9f, .8f},
    {O_SUPER, 0, 1, 0, 2600, .35f, 1.5f, .10f, .001f, .5f, .5f, .05f, .5f, 1.76f, .2f, .37f, .9f, 1.f},
    {O_PULSE, 0, 0, 4, 3200, .45f, 1.f, .20f, .001f, .6f, .85f, .05f, 0, 1.76f, .23f, .324f, .97f, 1.f},
    {O_SAW, 1, 0, 0, 190, .84f, 2.6f, .09f, .002f, .30f, .25f, .03f, 0, 1.28f, .2f, .37f, .9f, 1.f},
    {O_FM2, 0, 0, 0, 900, .35f, 1.5f, .12f, .002f, .5f, .6f, .05f, 0, 1.2f, .2f, .37f, .9f, 1.3f, 3, 1, 0, 1},
    {O_FM2, 2, 0, 0, 2000, 0, 0, 1, .002f, .4f, .7f, .05f, 0, 1, .2f, .37f, .9f, 1.f, 1.2f, 2, 0, 1},
    {O_FM2, 2, 0, 0, 2000, 0, 0, 1, .001f, .45f, 0, .25f, 0, 1, .2f, .37f, .9f, .8f, 1.2f, 3.5f, 0, 1},
    {O_FM2, 0, 0, 0, 1800, .45f, 1.5f, .10f, .001f, .3f, .15f, .08f, 0, 1.8f, .2f, .37f, .9f, 1.1f, 3, 1.41f, 0, 1},
    {O_FM3, 0, 0, 0, 2600, .5f, 1, .15f, .001f, .5f, .8f, .05f, 0, 3.f, .2f, .37f, .9f, .9f, 4, .5f, 1.5f, 3},
};
#define NPATCH ((int)(sizeof PATCHES / sizeof PATCHES[0]))
#define SQ2 .70710678f

static void svc(float hz, float fs, float K, float *G, float *D) { float g = fm_tanf(FM_PI * fm_clampf(hz, 20.f, 17000.f) / fs); *G = g; *D = 1.f / (1.f + g * (g + K)); }
/* equal power, 1 in the middle as Strudel's pan */
static void panof(float p, float g, float d, float r, float *m)
{
    m[0] = g * 1.41421356f * fm_sin_turns(.25f * (1.f - p)); m[1] = g * 1.41421356f * fm_sin_turns(.25f * p); m[2] = g * d; m[3] = g * r;
}
static void refresh(Part *p)
{
    float c = CH / FS2; int n;
    p->fk = fm_expf(-c / p->fdec); p->dk = fm_expf(-c / (p->d * .35f)); p->rk = fm_expf(-c / (p->r * .3f)); p->ap = c / p->a; if (p->ap > 1.f) p->ap = 1.f;
    p->pre = fm_expf(p->dist); p->post = 1.f / (1.f + .5f * (p->pre - 1.f) * .6f) + .12f;
    if (avg) { float a = .3f * p->pre; p->post = fm_sqrtf(1.f + a * a) / p->pre; }   /* a peak of 0.3 keeps its height */
    if (p->hpf > 0.f) svc(p->hpf, FS2, SQ2 * 2.f, &p->Gh, &p->Dh);
    if (p->bpf > 0.f) svc(p->bpf, FS2, 1.f, &p->Gb, &p->Db);
    panof(p->pan, 1.f, p->dly, p->rev, p->mx); p->sends = p->dly > 0.f || p->rev > 0.f;
    n = p->stereo && p->osc == O_SUPER ? 2 : 1;
    p->est = (uint8_t)(W[0] + (p->osc == O_FM2 ? 2 * W[7] : p->osc == O_FM3 ? 3 * W[7] : W[1] * (p->osc == O_SUPER ? 7 : p->osc == O_SAW ? 1 : p->osc == O_REESE ? 2 : 3))
        + n * ((p->filt == 0 ? W[2] : p->filt == 1 ? W[3] : 4) + (p->hpf > 0.f ? W[4] : 0) + (p->bpf > 0.f ? W[4] : 0) + (p->dist > 0.f ? W[5] : 0)) + (shared ? 0 : p->sends ? W[6] : W[6] / 2));
}
static void drefresh(void)
{
    if (dhp > 0.f) { svc(dhp, FS, SQ2 * 2.f, &dG[0], &dD[0]); svc(dhp, FS2, SQ2 * 2.f, &dG[1], &dD[1]); }
    dpre = fm_expf(ddist); dpost = 1.f / (1.f + .3f * (dpre - 1.f)) + .12f; panof(dpan, 1.f, ddly, drev, dmx);
}
static void patch(int k, int n)
{
    int i; Part *p = &pt[k]; *p = PATCHES[n < NPATCH ? n : 0]; p->pan = .5f; p->fk75 = 75.f; p->pdec = .05f;
    for (i = 0; i <= BLK * 2 / CH; i++) p->dg[i] = 1.f;
    refresh(p);
    for (i = 0; i < NV; i++) if (vo[i].part == k) vo[i].on = 0;
}

/* ---- voices ---- */
static float rnd(Voice *v) { v->rnd = v->rnd * 1664525u + 1013904223u; return (float)(int32_t)v->rnd * 4.65661287e-10f; }
static void start(Voice *v, int part, int note, float vel, int taken)
{
    Voice o = *v; int i;
    *v = (Voice){.rnd = o.rnd + 0x9E3779B9u * (ages + 1u), .note = (int16_t)note, .part = (uint8_t)part, .vel = vel, .ds = 1.f, .fe = 1.f, .gate = 1, .fresh = 1, .on = 1};
    for (i = 0; i < 7; i++) v->ph[i] = pt[part].osc >= O_FM2 ? 0 : (v->rnd = v->rnd * 1664525u + 1013904223u);
    v->f0 = 440.f * fm_exp2f((float)(note - 69) / 12.f); v->tune = rnd(v) * 5.f; v->cutv = 1.f + .05f * rnd(v); v->age = ages++;
    if (taken && o.part == part) {                       /* the same sound goes on from where the filter and level are */
        for (i = 0; i < 8; i++) { v->zl[i] = o.zl[i]; v->zr[i] = o.zr[i]; }
        for (i = 0; i < 4; i++) { v->zh[i] = o.zh[i]; v->zb[i] = o.zb[i]; }
        v->G = o.G; v->D = o.D; v->a = o.a; v->b = o.b; v->v = o.v; v->t = v->amp = o.amp; v->fresh = 0;
    }
}
/* what a drum voice really costs, as measured with its way into the mix and its own effects. Used by host.c, and by the budget with truew */
static uint32_t drumw(int m)
{
    static const uint8_t T[4] = {45, 63, 39, 23}, S[4] = {15, 14, 14, 8};
    uint32_t one_ = m == M_METAL ? 5u : 10u;
    if (!truew) return WD[m];
    return T[m] - (shared ? S[m] : 0u) + (dhp > 0.f && (!dmetal || m == M_METAL) ? one_ : 0u) + (ddist > 0.f ? one_ : 0u);
}
static uint32_t load(void)
{
    uint32_t s = 0; int i;
    for (i = 0; i < NV; i++) if (vo[i].on) s += pt[vo[i].part].est;
    for (i = 0; i < ND; i++) if (dr[i].on) s += drumw(dr[i].p->m);
    return s;
}
/* which voice gives way: the quietest one let go, else the oldest of the Part that uses most */
static int victim(void)
{
    uint32_t use[NP] = {0}; int i, b = -1, m = 0; float q = 9.f;
    for (i = 0; i < NV; i++) if (vo[i].on) { use[vo[i].part] += pt[vo[i].part].est; if (!vo[i].gate && vo[i].amp < q) { q = vo[i].amp; b = i; } }
    if (b >= 0) { steal.tails++; return b; }
    for (i = 1; i < NP; i++) if (use[i] > use[m]) m = i;
    for (i = 0; i < NV; i++) if (vo[i].on && vo[i].part == m && (b < 0 || vo[i].age < vo[b].age)) b = i;
    if (b >= 0) steal.held++;
    return b;
}
static void make_room(uint32_t want, int *slot)
{
    uint32_t l = load(); int i, b;
    while (budget && l + want > (uint32_t)budget * 10u && (b = victim()) >= 0) { l -= pt[vo[b].part].est; vo[b].on = 0; if (slot) *slot = b; }
    if (slot && *slot < 0) { for (i = 0; i < NV; i++) if (!vo[i].on) { *slot = i; break; } if (*slot < 0) *slot = victim(); }
    if (l + want > steal.peak) steal.peak = l + want;
}
static void note_on(int part, int note, float vel)
{
    int b = -1; uint32_t t = steal.tails + steal.held;
    steal.notes++; make_room(pt[part].est, &b); start(&vo[b], part, note, vel, steal.tails + steal.held != t);
}
static void drum_on(int snd, float vel) { steal.notes++; make_room(drumw(KITS[kitn][snd].m), 0); hit(snd, vel, 0); if (snd == BD && duckon) duckt = 0.f; }
static void hold(int part, int n)
{
    static const uint8_t N[8] = {45, 52, 57, 60, 64, 67, 69, 72}; int i, k = 0;
    for (i = 0; i < NV; i++) if (vo[i].on && vo[i].part == part) vo[i].on = 0;
    for (i = 0; i < NV && k < n; i++) if (!vo[i].on) { start(&vo[i], part, N[k++ % 8], .5f, 0); vo[i].hold = 1; }
}
int fx_held(void) { int i, n = 0; for (i = 0; i < NV; i++) n += vo[i].on && vo[i].hold; for (i = 0; i < ND; i++) n += dr[i].on && dr[i].hold; return n; }
int fx_active(void) { int i, n = 0; for (i = 0; i < NV; i++) n += vo[i].on; for (i = 0; i < ND; i++) n += dr[i].on; return n; }

INL uint32_t inc_of(float hz) { return (uint32_t)(int32_t)(hz * (4294967296.f / FS2)); }
INL float devc(float hz) { return (hz > .49f * FS2 ? .49f * FS2 : hz) * (4294967296.f / FS2); }
static void clr(float *b, int n) { int i; for (i = 0; i < n; i++) b[i] = 0; }

/* one control step of one voice: 32 samples at 2x into its core's buses */
static void step(Voice *v, uint32_t core, int at)
{
    Part *p = &pt[v->part]; float x[CH], y[CH], o[2][CH], hz, pk, fi, g, G, D, k, e, rs; Ramp c; int i, q, st = p->osc == O_SUPER && p->stereo;
    clr(x, CH); if (st) clr(y, CH);
    if ((v->rnd & 1u) || v->fresh) v->target = rnd(v) * 14.f; else rnd(v);
    v->drift += (v->target - v->drift) * .00435f;
    v->age2 += CH / FS2; pk = p->punch > 0.f ? fm_expf(-v->age2 / .013f) * p->punch : 0.f;
    hz = v->f0 * (1.f + (p->punch > 0.f ? 1.2f * p->punch * fm_expf(-v->age2 / .006f) : 0.f)) * (p->penv != 0.f ? fm_exp2f(p->penv / 12.f * fm_expf(-v->age2 / p->pdec)) : 1.f) * (1.f + (p->osc >= O_FM2 ? 0.f : (v->tune + v->drift * 8.f) * 5.78e-4f * driftk));
#define SAW(i_, m_, g_) do { float h = hz * (m_); CALL(saw, (x, &v->ph[i_], inc_of(h), FS2 / (h * 4294967296.f), g_)); } while (0)
    switch (p->osc) {
    case O_SAW: SAW(0, 1.f, 1.f); break;
    case O_SQUARE: { uint32_t w = v->ph[0] - 0x80000000u, in = inc_of(hz); float r = FS2 / (hz * 4294967296.f);
        CALL(saw, (x, &v->ph[0], in, r, .8f)); CALL(saw, (x, &w, in, r, -.8f)); break; }
    case O_REESE: SAW(0, .9935f, .6f); SAW(1, 1.0065f, .6f); break;
    case O_SAWS: SAW(0, .9945f, .5f); SAW(1, 1.f, .5f); SAW(2, 1.0055f, .5f); break;
    case O_PULSE: {
        uint32_t w = v->ph[0] - (uint32_t)(.38f * 4294967296.f), in = inc_of(hz); float r = FS2 / (hz * 4294967296.f);
        CALL(saw, (x, &v->ph[0], in, r, .6f)); CALL(saw, (x, &w, in, r, -.6f)); SAW(1, 1.004f, .5f); break; }
    fi = p->fmi * (1.f + p->fmenv * fm_expf(-v->age2 / .09f)); (void)fi;
    case O_FM2: fi = p->fmi * (1.f + p->fmenv * fm_expf(-v->age2 / .08f)); CALL(fm2, (x, v->ph, inc_of(hz), inc_of(hz * p->fmh), devc(fi * hz * p->fmh), 0.f)); break;
    case O_FM3: CALL(fm3, (x, v->ph, inc_of(hz), inc_of(hz * p->fmh), inc_of(hz * p->fmh2), devc(p->fmi * hz * p->fmh), 0.f, devc(p->fmi2 * hz * p->fmh2))); break;
    default: {
        static const float det[7] = {-.0110f, -.0063f, -.0020f, 0, .0020f, .0062f, .0107f};
        for (i = 0; i < 7; i++) {
            float h = hz * (1.f + det[i]), r = FS2 / (h * 4294967296.f), w = i == 3 ? 0.f : i & 1 ? .6f : -.6f;
            if (st) CALL(saw2, (x, y, &v->ph[i], inc_of(h), r, .33f * (1.f - w), .33f * (1.f + w)));
            else CALL(saw, (x, &v->ph[i], inc_of(h), r, .33f));
        } }
    }
    if (p->sub > 0.f) {
        uint32_t w = inc_of(hz * .5f) * CH; float s0 = fm_sin_turns((float)v->subph * 2.3283064e-10f), s1, ds;
        v->subph += w; s1 = fm_sin_turns((float)v->subph * 2.3283064e-10f); ds = (s1 - s0) * (p->sub / CH); s0 *= p->sub;
        for (i = 0; i < CH; i++) { x[i] += s0; if (st) y[i] += s0; s0 += ds; }
    }
    v->fe *= p->fk;
    if (v->gate) {
        if (v->t < 1.f) { v->t += p->ap; v->amp = v->t < 1.f ? v->t : 1.f; }
        else { v->ds *= p->dk; v->amp = p->s + (1.f - p->s) * v->ds; }
    } else v->amp *= p->rk;
    e = v->amp * (.45f + .55f * v->vel) * .4f * p->gain * (1.f + 1.3f * pk);
    if (p->filt == 2) {
        float d = (e - v->v) * (1.f / CH); g = v->v;
        for (i = 0; i < CH; i++) { o[0][i] = g * x[i]; if (st) o[1][i] = g * y[i]; g += d; }
        v->fresh = 0;
    } else {
        float na, nb;
        g = p->cut * fm_exp2f(p->env * v->fe * v->vel + p->cutnow + 1.5f * pk) * (1.f + (v->cutv - 1.f) * driftk); g = fm_tanf(FM_PI * fm_clampf(g, 20.f, 17000.f) / FS2);
        rs = 1.f / (1.f + g); G = g * rs;
        if (p->filt) { float G4 = G * G; G4 *= G4; k = 4.1f * p->res; D = 1.f / (1.f + k * G4); na = k * rs; nb = 0; c.drv = p->drv * (1.f + .35f * k); }
        else { k = 2.15f * p->res; D = 1.f / (1.f - k * G * rs); na = k * rs * rs; nb = k * rs; c.drv = p->drv; }
        if (v->fresh) { v->G = G; v->D = D; v->a = na; v->b = nb; v->fresh = 0; }
        c.dG = (G - v->G) * (1.f / CH); c.dD = (D - v->D) * (1.f / CH); c.da = (na - v->a) * (1.f / CH); c.db = (nb - v->b) * (1.f / CH); c.dv = (e - v->v) * (1.f / CH);
        c.G = v->G; c.D = v->D; c.a = v->a; c.b = v->b; c.v = v->v; v->G = G; v->D = D; v->a = na; v->b = nb;
        for (q = 0; q <= st; q++) { float *z = q ? v->zr : v->zl, *in = q ? y : x; clr(o[q], CH); if (avg && !ofilt && (!p->fuzz || p->filt || ffilt)) { if (p->filt) XC(filtb_avg, (in, o[q], z, &c, zbx[v - vo][q])); else XC(filtc_avg, (in, o[q], z, &c, zbx[v - vo][q])); } else if (p->filt) CALL(filtb, (in, o[q], z, &c)); else CALL(filtc, (in, o[q], z, &c)); }
    }
    v->v = e;
    for (q = 0; q <= st; q++) {
        Svr s = {0};
        if (p->hpf > 0.f) { s.G = p->Gh; s.D = p->Dh; s.K = SQ2 * 2.f; XC(svf_hp, (o[q], v->zh + 2 * q, &s)); }
        if (p->bpf > 0.f) { s.G = p->Gb; s.D = p->Db; s.K = 1.f; XC(svf_bp, (o[q], v->zb + 2 * q, &s)); }
        if (p->dist > 0.f) { if (avg) XC(dist_avg, (o[q], p->pre, p->post, v->zd[q])); else XC(dist, (o[q], p->pre, p->post)); }
    }
    if (p->fuzz) { for (q = 0; q <= st; q++) XC(mix1, (o[q], fbus[core][v->part] + at)); }   /* the fuzz is mono: pan, sends and ducking come after it */
    else {
        float (*b)[2 * BLK] = gbus[core], a = p->dg[at / CH], da = (p->dg[at / CH + 1] - a) * (1.f / CH);
        if (st) XC(mix4s, (o[0], o[1], b[0] + at, b[1] + at, b[2] + at, b[3] + at, p->mx, a, da));
        else if (p->sends) XC(mix4, (o[0], b[0] + at, b[1] + at, b[2] + at, b[3] + at, p->mx, a, da));
        else XC(mix2, (o[0], b[0] + at, b[1] + at, p->mx, a, da));
    }
    if ((!v->gate || p->s <= 0.f) && v->t >= 1.f && v->amp < 1e-3f) v->on = 0;
}
static void drum(Drum *d, uint32_t core)
{
    int x2 = OVER(d->p) == 2, k, n = x2 ? 2 * frames : frames, hp = dhp > 0.f && (!dmetal || d->p->m == M_METAL);
    for (k = 0; k < n && d->on; k += CH) {
        float o[CH]; clr(o, CH); dstep(d, o);
        if (hp) { Svr s = {dG[x2], dD[x2], SQ2 * 2.f, 0, 0}; XC(svf_hp, (o, d->hz, &s)); }
        if (ddist > 0.f) XC(dist, (o, dpre, dpost));
        if (x2) XC(mix4, (o, kb2[core][0] + k, kb2[core][1] + k, gbus[core][2] + k, gbus[core][3] + k, dmx, 1.f, 0.f));
        else XC(mix4, (o, kb1[core][0] + k, kb1[core][1] + k, kb1[core][2] + k, kb1[core][3] + k, dmx, 1.f, 0.f));
    }
}

/* ---- the three jobs of a render. Each runs on both cores, or twice on one ---- */
static uint8_t job[2][NV + ND]; static int njob[2];
static void share(void)                                  /* the dearest first would be better; in order is good enough */
{
    uint32_t s[2] = {0, 0}; int i; njob[0] = njob[1] = 0;
    for (i = 0; i < NV + ND; i++) {
        uint32_t w; int c;
        if (i < NV ? !vo[i].on : !dr[i - NV].on) continue;
        w = i < NV ? pt[vo[i].part].est : drumw(dr[i - NV].p->m); c = nc == 2 && s[1] < s[0]; s[c] += w; job[c][njob[c]++] = (uint8_t)i;
    }
}
static void ja(uint32_t core)
{
    int i, k;
    for (i = 0; i < 4; i++) { clr(gbus[core][i], 2 * frames); clr(kb1[core][i], frames); }
    for (i = 0; i < 2; i++) clr(kb2[core][i], 2 * frames);
    for (i = 0; i < NP; i++) if (pt[i].fuzz) clr(fbus[core][i], 2 * frames);
    for (i = 0; i < njob[core]; i++) {
        int j = job[core][i];
        if (j >= NV) drum(&dr[j - NV], core);
        else for (k = 0; k < 2 * frames && vo[j].on; k += CH) step(&vo[j], core, k);
    }
}
static void jb(uint32_t core)                            /* fuzz: the first Part on this core, the next on the other */
{
    int i, k, n = 0;
    for (i = 0; i < NP; i++) if (pt[i].fuzz && (nc == 1 || (n++ & 1) == (int)core)) {
        Part *p = &pt[i]; float *b = fbus[core][i], (*g)[2 * BLK] = gbus[core];
        if (nc == 2) XC(addn, (fbus[!core][i], b, 2 * frames));
        if (avg && fzv == 2) XC(fuzz_avg2, (b, p->zf, 2 * frames, p->fgain, p->fk75, p->low, p->tone));
        else if (avg && fzv) XC(fuzz_avg, (b, p->zf, 2 * frames, p->fgain, p->fk75, p->low, p->tone));
        else if (p->fuzz == 2) CALL(fuzz2, (b, p->zf, 2 * frames, p->fgain, p->low, p->tone));
        else CALL(fuzz4, (b, p->zf, 2 * frames, p->fgain, p->low, p->tone));
        for (k = 0; k < 2 * frames; k += CH) { float a = p->dg[k / CH], da = (p->dg[k / CH + 1] - a) * (1.f / CH);
            XC(mix4, (b + k, g[0] + k, g[1] + k, g[2] + k, g[3] + k, p->mx, a, da)); }
    }
}
#define DLY 44118
#define DQ 8192.f                                        /* 16 bits, 12 dB above full scale */
static PLAT_POOL int16_t da[DLY], db[DLY];
static PLAT_POOL int16_t rz0[1423], rz1[1777], rz2[2137], rz3[2557];
static float pre0[512], pre1[256], rc[4], ha, hb, la, lb, hp, dfb = .55f, rfb = .86f;
static uint32_t dp, r0, r1, r2, r3, pp, dlen = DLY;
INL int16_t st16(float x) { int32_t v = (int32_t)(x * DQ); return (int16_t)(v > 32767 ? 32767 : v < -32768 ? -32768 : v); }
static __attribute__((noinline)) void space(const float *sd, const float *sr, float *l, float *r, int n)
{
    int i; const float Q = 1.f / DQ;
    for (i = 0; i < n; i++) {
        float a = Q * (float)da[dp], b = Q * (float)db[dp], in = sr[i], d, w, o0, o1, o2, o3, s;
        la += (a - la) * .38f; lb += (b - lb) * .38f; ha += (la - ha) * .03f; hb += (lb - hb) * .03f;
        da[dp] = st16(sd[i] + dfb * (lb - hb)); db[dp] = st16(dfb * (la - ha)); if (++dp >= dlen) dp = 0;
        hp += (in - hp) * .03f; in -= hp;
        d = pre0[(pp + 512u - 431u) & 511u]; w = in + .6f * d; pre0[pp & 511u] = w; in = d - .6f * w;
        d = pre1[(pp + 256u - 223u) & 255u]; w = in + .6f * d; pre1[pp & 255u] = w; in = d - .6f * w; pp++;
        o0 = Q * (float)rz0[r0]; o1 = Q * (float)rz1[r1]; o2 = Q * (float)rz2[r2]; o3 = Q * (float)rz3[r3];
        rc[0] += (o0 - rc[0]) * .45f; rc[1] += (o1 - rc[1]) * .45f; rc[2] += (o2 - rc[2]) * .45f; rc[3] += (o3 - rc[3]) * .45f;
        s = .5f * (rc[0] + rc[1] + rc[2] + rc[3]); in *= .5f;
        rz0[r0] = st16(in + rfb * (rc[0] - s)); rz1[r1] = st16(in + rfb * (rc[1] - s)); rz2[r2] = st16(in + rfb * (rc[2] - s)); rz3[r3] = st16(in + rfb * (rc[3] - s));
        if (++r0 == 1423u) r0 = 0; if (++r1 == 1777u) r1 = 0; if (++r2 == 2137u) r2 = 0; if (++r3 == 2557u) r3 = 0;
        l[i] += a + .6f * (o0 + o2); r[i] += b + .6f * (o1 - o3);
    }
}
static float wet[2][BLK];
static void down4(int c)
{
    if (nc == 2) XC(addn, (gbus[1][c], gbus[0][c], 2 * frames));
    CALL(down2, (gbus[0][c], one[c], zdown[c], frames));
    if (c >= 2) { XC(addn, (kb1[0][c], one[c], frames)); if (nc == 2) XC(addn, (kb1[1][c], one[c], frames)); }
}
static void jc(uint32_t core)                            /* 1: the sends, then delay and reverb. 0: left, right and the drum Part */
{
    int c, i;
    if (core) { if (fxon) { down4(2); down4(3); space(one[2], one[3], wet[0], wet[1], frames); } return; }
    for (c = 0; c < 2; c++) {
        float y = kdc[c], *o = kone[c];
        down4(c);
        if (nc == 2) { XC(addn, (kb2[1][c], kb2[0][c], 2 * frames)); XC(addn, (kb1[1][c], kb1[0][c], frames)); }
        CALL(down2, (kb2[0][c], o, zk[c], frames)); XC(addn, (kb1[0][c], o, frames));
        CALL(bussat, (o, frames, 2.5f));                 /* the drum Part's saturation, at 1x so that hats share it */
        for (i = 0; i < frames; i++) { y += (o[i] - y) * .0014f; one[c][i] += o[i] - y; }
        kdc[c] = y;
    }
}
/* a limiter that looks 16 samples ahead: the gain is already down when the peak comes out */
#define LIM 1.35f
static float lh[2][16], lg = 1.f, lt = 1.f;
static __attribute__((noinline)) void limit(float *l, float *r, int n)
{
    int k, i;
    for (k = 0; k < n; k += 16) {
        float m = 0.f, t, e, g = lg, dgn;
        for (i = 0; i < 16; i++) { float a = fm_fabsf(l[k + i]), b = fm_fabsf(r[k + i]); if (a > m) m = a; if (b > m) m = b; }
        t = m > LIM ? LIM / m : 1.f;                     /* what the chunk coming in needs; lt: what the one going out needs */
        e = g + (1.f - g) * .0045f; if (t < e) e = t; if (lt < e) e = lt;
        lt = t; dgn = (e - g) * (1.f / 16.f); lg = e;
        for (i = 0; i < 16; i++) { float a = lh[0][i], b = lh[1][i]; lh[0][i] = l[k + i]; lh[1][i] = r[k + i]; g += dgn; l[k + i] = g * a; r[k + i] = g * b; }
    }
}

/* a job on both cores at once, or one after the other on this one */
static uint32_t waited;
static void both(void (*f)(uint32_t), int always)
{
    uint32_t t;
    if (nc == 2) {
        int ok; plat_cpu2_sync(); ok = plat_cpu2_run(f, 1); f(0); t = plat_ticks24();
        if (!ok || plat_cpu2_wait() != 0) f(1);
        waited += plat_ticks24() - t; plat_cpu2_sync();
    } else { f(0); if (always) f(1); }
}
void fx_render(float *l, float *r, int n)
{
    uint32_t t0 = plat_ticks24(), t1; int i, k, f = 0;
    frames = n; waited = 0; nc = cores2 && plat_cpu2_on() ? 2 : 1; two_now = nc;
    for (i = 0; i < NP; i++) { Part *p = &pt[i]; p->cutnow += (p->cutmod - p->cutnow) * .65f; f += p->fuzz != 0; }
    for (k = 0; k <= 2 * n / CH; k++) {                  /* ducking: down in 3 ms, back over duckatt */
        float t = duckt + (float)k * (CH / FS2), g = 1.f;
        if (t < .003f) g = 1.f - duckdepth * t / .003f; else if (t < .003f + duckatt) g = 1.f - duckdepth * (1.f - (t - .003f) / duckatt);
        for (i = 0; i < NP; i++) pt[i].dg[k] = pt[i].duck ? g : 1.f;
    }
    duckt += (float)n / FS; if (duckt > 9.f) duckt = 9.f;
    share();
    both(ja, 0); t1 = plat_ticks24(); cost.voices = t1 - t0; t0 = t1;
    if (f) both(jb, 0);
    t1 = plat_ticks24(); cost.parts = t1 - t0; t0 = t1;
    for (i = 0; i < n; i++) wet[0][i] = wet[1][i] = 0;
    if (nc == 2) both(jc, 1); else { jc(0); t1 = plat_ticks24(); cost.down = t1 - t0; t0 = t1; jc(1); }
    t1 = plat_ticks24(); cost.space = t1 - t0; if (nc == 2) cost.down = 0; t0 = t1;
    for (i = 0; i < n; i++) { l[i] = one[0][i] + wet[0][i]; r[i] = one[1][i] + wet[1][i]; }
    if (limon) limit(l, r, n);
    cost.out = plat_ticks24() - t0; cost.wait = waited;
}

/* ---- control ---- */
void fx_off(void) { int i; for (i = 0; i < NV; i++) vo[i].on = 0; for (i = 0; i < ND; i++) dr[i].on = 0; }
void fx_init(void) { int i; for (i = 0; i < NP; i++) patch(i, 0); dpan = .5f; drefresh(); }
static float hzof(uint32_t v) { return v ? 20.f * fm_exp2f((float)v / 12.8f) : 0.f; }
void fx_midi(uint32_t st, uint32_t a, uint32_t v)
{
    static const uint8_t GM[NSOUND] = {36, 38, 42, 46, 39, 37, 45, 47, 50, 49, 51};
    uint32_t ch = st & 15u, i; float x = (float)v / 127.f; Part *p = &pt[ch & 3u];
    switch (st & 0xF0u) {
    case 0x90: if (v) { if (ch == 9u) { for (i = 0; i < NSOUND; i++) if (GM[i] == a) drum_on((int)i, x); } else if (ch < NP) note_on((int)ch, (int)a, x); break; } /* fall through */
    case 0x80: if (ch < NP) for (i = 0; i < NV; i++) if (vo[i].on && vo[i].gate && !vo[i].hold && vo[i].part == ch && vo[i].note == (int)a) vo[i].gate = 0; break;
    case 0xC0: if (ch == 9u) kitn = a < NKIT ? (int)a : 0; else if (ch < NP) patch((int)ch, (int)a); break;
    case 0xB0:
        if (ch < NP) {
            switch (a) {
            case 20: hold((int)ch, (int)v); break;
            case 21: p->osc = (uint8_t)(v < NOSC ? v : 0); break;
            case 22: p->filt = (uint8_t)(v < 3u ? v : 0); p->drv = v == 1u ? 1.28f : 1.76f; break;
            case 23: p->stereo = v != 0; break;
            case 24: p->fuzz = (uint8_t)(v == 2u || v == 4u ? v : 0); break;
            case 12: p->hpf = hzof(v); break;
            case 13: p->bpf = hzof(v); break;
            case 14: p->dist = (float)v / 16.f; break;
            case 10: p->pan = x; break;
            case 94: p->dly = x; break;
            case 91: p->rev = x; break;
            case 16: p->duck = v != 0; break;
            case 7: p->gain = (float)v / 64.f; break;
            case 74: p->cutmod = ((float)v - 64.f) / 16.f; return;
            default: return;
            }
            refresh(p);
        } else if (ch == 9u) {
            switch (a) {
            case 40: sel = v < NSOUND ? (int)v : 0; break;
            case 41: for (i = 0; i < v; i++) hit(sel, .5f, 1); break;
            case 12: dhp = hzof(v); break;
            case 11: dmetal = v != 0; break;
            case 14: ddist = (float)v / 16.f; break;
            case 10: dpan = x; break;
            case 94: ddly = x; break;
            case 91: drev = x; break;
            default: return;
            }
            drefresh();
        } else if (ch == 15u) {
            if (a >= 64u && a < 72u) { W[a - 64u] = (uint8_t)v; for (i = 0; i < NP; i++) refresh(&pt[i]); return; }
            switch (a) {
            case 26: fxon = v != 0; break;
            case 17: limon = v != 0; break;
            case 18: duckon = v != 0; break;
            case 28: cores2 = v != 0; break;
            case 30: steal = (Steal){0}; break;
            case 35: budget = (int)v; break;             /* % of a core for voices; 0: no limit */
            case 36: budget = 100 + (int)v; break;
            case 15: dlen = 441u + (uint32_t)(x * (DLY - 441)); if (dp >= dlen) dp = 0; break;
            case 120: fx_off(); break;
            default: break;
            }
        }
        break;
    default: break;
    }
}
