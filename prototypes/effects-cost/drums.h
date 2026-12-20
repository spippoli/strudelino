/* PROTOTYPE, throwaway. The drum sounds of ../drum-fm-cost/kit.c, copied; only the oversampling differs: 1x for the
 * metal sounds, 2x for the rest. SPDX-License-Identifier: GPL-3.0-or-later */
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
#define OVER(p_) ((p_)->m == M_METAL ? 1 : 2)   /* hats and cymbals at 1x, as decided */
static Drum dr[ND];
static uint32_t dage;

static Drum *hit(int snd, float vel, int hold)
{
    const Dp *p = &KITS[kitn][snd]; Drum *d; int i, b = -1, over = OVER(p); uint32_t r;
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
    return d;
}
static void dstep(Drum *d, float *o)
{
    const Dp *p = d->p; Dr c; int i, over = OVER(p); float w = 4294967296.f / (FS * (float)over), dt = CH / (FS * (float)over);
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

