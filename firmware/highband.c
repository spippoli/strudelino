/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The high-pass and the band-pass, in this order after the low-pass (notes.c). A note goes through each only when it has
 * its frequency, hpf or bpf.
 *
 * They let through what Strudel's do, which are Web Audio's biquad filters: 12 dB an octave, or 6 on each side of the
 * band. They are linear, so they add no harmonics and run at the audio rate. Nothing holds back a strong hpq: it is as
 * loud as in Strudel. Both are the same loop of two integrators (trapezoidal), which keeps its precision also at 20 Hz.
 *
 * A knob can move them while the note sounds. Whatever the frequency and the damping, the loop never holds more than it is given,
 * so it stays bounded however fast they move.
 *
 * Included by app.c, after link.c. */

struct two_poles { float k, a1, a2, a3; };         /* the damping, and the loop worked out for one sample */

/* what the filters need of their note, worked out by the main loop */
struct highband_note {
    uint8_t high, band;                  /* which of them the note goes through */
    struct two_poles high_at, band_at;
};

#define BAND_LEAST (1.0f / 256.0f)                 /* bpq: the smallest step that a record has */

struct highband { float high[2], band[2]; };       /* the integrators */

/* --------------------------------------------------------------- main loop --- */
/* k: 1 over the resonance, as a ratio */
static struct two_poles two_poles(float hz, float k, float rate)
{
    float g = fm_tanf(FM_PI * hz / rate), a1 = 1.0f / (1.0f + g * (g + k));
    return (struct two_poles){k, a1, g * a1, g * g * a1};
}

static void highband_note(struct highband_note *s, const struct controls *c)
{
    s->high = c->hpf > 0.0f || FOLLOWS(c, hpf);
    s->band = (c->bpf > 0.0f || FOLLOWS(c, bpf)) && (c->bpq > 0.0f || FOLLOWS(c, bpq));
    if (s->high)
        s->high_at = two_poles(fm_maxf(c->hpf, 20.0f), fm_db2lin(-c->hpq), AUDIO_RATE);   /* (Web Audio takes this one in dB, */
    if (s->band)                         /* (at bpq 0 Web Audio's band is everything, and at the least of a knob nearly so) */
        s->band_at = two_poles(fm_maxf(c->bpf, 20.0f), 1.0f / fm_maxf(c->bpq, BAND_LEAST), AUDIO_RATE);   /* and this one as a ratio) */
}

/* --------------------------------------------------------- audio interrupt --- */
static inline int highband_on(const struct highband_note *s) { return s->high || s->band; }

/* a sample into the loop: what comes out in the middle, and below the frequency in *low */
static inline float two_poles_run(const struct two_poles *c, float z[2], float x, float *low)
{
    float in = x - z[1], middle = c->a1 * z[0] + c->a2 * in;
    *low = z[1] + c->a2 * z[0] + c->a3 * in;
    z[0] = 2.0f * middle - z[0];
    z[1] = 2.0f * *low - z[1];
    return middle;
}

/* n frames of a wave, in place */
static void highband_run(struct highband *f, const struct highband_note *s, float *wave, uint32_t n)
{
    uint32_t i;
    float low, middle;
    if (s->high)
        for (i = 0; i < n; i++) {
            middle = two_poles_run(&s->high_at, f->high, wave[i], &low);
            wave[i] -= s->high_at.k * middle + low;
        }
    if (s->band)
        for (i = 0; i < n; i++)
            wave[i] = s->band_at.k * two_poles_run(&s->band_at, f->band, wave[i], &low);
}

/* While a knob moves the note from one sound to another. Each frame has the filter that it asks for: between the numbers of two, the level
 * would jump. */
struct poles_way {
    const float *way;
    float g, g_by;                       /* the frequency goes in straight lines, */
    float from, more;                    /* the resonance with the knob: 1 / Q, or in the band-pass, where it can be next to 0, Q's root */
};

static struct poles_way poles_way(const struct two_poles *from, const struct two_poles *to, int band, const float *way, uint32_t n)
{
    float g = fm_log2f(from->a2 / from->a1), more = fm_log2f(to->a2 / to->a1) - g;
    struct poles_way w = {way, fm_exp2f(g + more * way[0]), 0.0f, band ? fm_sqrtf(1.0f / from->k) : from->k, 0.0f};
    w.g_by = (fm_exp2f(g + more * way[n]) - w.g) / (float)n;
    w.more = (band ? fm_sqrtf(1.0f / to->k) : to->k) - w.from;
    return w;
}

static inline struct two_poles poles_at(const struct poles_way *w, int band, uint32_t i)
{
    float g = w->g + w->g_by * (float)i, q = w->from + w->more * w->way[i], k = band ? 1.0f / (q * q) : q;
    float a1 = 1.0f / (1.0f + g * (g + k));
    return (struct two_poles){k, a1, g * a1, g * g * a1};
}

/* way: how much of the way from one note to the other it is, at each of the n frames and after them */
__attribute__((noinline, cold)) static void highband_moves(struct highband *f, const struct highband_note *from, const struct highband_note *to, const float *way,
                           float *wave, uint32_t n)
{
    uint32_t i;
    float low, middle;
    if (to->high) {
        struct poles_way w = poles_way(&from->high_at, &to->high_at, 0, way, n);
        for (i = 0; i < n; i++) {
            struct two_poles c = poles_at(&w, 0, i);
            middle = two_poles_run(&c, f->high, wave[i], &low);
            wave[i] -= c.k * middle + low;
        }
    }
    if (to->band) {
        struct poles_way w = poles_way(&from->band_at, &to->band_at, 1, way, n);
        for (i = 0; i < n; i++) {
            struct two_poles c = poles_at(&w, 1, i);
            wave[i] = c.k * two_poles_run(&c, f->band, wave[i], &low);
        }
    }
}
