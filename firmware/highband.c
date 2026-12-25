/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The high-pass and the band-pass, in this order after the low-pass (notes.c). A note goes through each only when it has
 * its frequency, hpf or bpf.
 *
 * They let through what Strudel's do, which are Web Audio's biquad filters: 12 dB an octave, or 6 on each side of the
 * band. They are linear, so they add no harmonics and run at the audio rate. Nothing holds back a strong hpq: it is as
 * loud as in Strudel. Both are the same loop of two integrators (trapezoidal), which keeps its precision also at 20 Hz.
 *
 * No knob and no envelope moves them yet, so a note's coefficients never change while it sounds.
 *
 * Included by app.c, after link.c. */

struct two_poles { float k, a1, a2, a3; };         /* the damping, and the loop worked out for one sample */

/* what the filters need of their note, worked out by the main loop */
struct highband_note {
    uint8_t high, band;                  /* which of them the note goes through */
    struct two_poles high_at, band_at;
};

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
    s->high = c->hpf > 0.0f;
    s->band = c->bpf > 0.0f && c->bpq > 0.0f;      /* at bpq 0 Web Audio's band is everything */
    if (s->high)
        s->high_at = two_poles(c->hpf, fm_db2lin(-c->hpq), AUDIO_RATE);   /* (Web Audio takes this one in dB, */
    if (s->band)
        s->band_at = two_poles(c->bpf, 1.0f / c->bpq, AUDIO_RATE);        /* and this one as a ratio) */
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
