/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The memory of the Device's one delay and one reverb (docs/adr/0004), the largest things it has: together almost half of its RAM.
 *
 * A line is a ring of 16-bit samples, written LINE_SPAN at a time. Each span has its own scale, a power of two, so what 16 bits add
 * is always about 95 dB below the span itself: a tail gets quieter without getting noisier, and nothing is too loud for a line.
 * All zeros, as at power-on, it is silent.
 *
 * Included by app.c, after costs.c. */

#define LINE_SPAN 32u
#define DELAY_SPANS 1387u                /* on each side: 1 second at the FM-1's rate, and a block (notes.c, render_effects) */
#define REVERB_SPANS 600u                /* all of the reverb's lines */

PLAT_POOL static int16_t delay_memory[2][DELAY_SPANS * LINE_SPAN];
PLAT_POOL static int16_t reverb_memory[REVERB_SPANS * LINE_SPAN];
static uint8_t delay_scales[2][DELAY_SPANS], reverb_scales[REVERB_SPANS];

struct line {
    int16_t *samples;
    uint8_t *scales;                     /* a span's: 0 when it is silent */
    uint32_t spans;
};

/* The scale is where the peak's power of two is: 1 for 0.5, below which there is only silence. These are samples of 24 bits. */
union bits { float f; uint32_t u; };
static inline float line_unit(uint32_t scale) { union bits b = {.u = (scale + 111u) << 23}; return b.f; }   /* of a 16-bit step */

/* the loudest of a span */
INNER_LOOP float span_most(const float *x)
{
    float most = 0.0f;
    uint32_t i;
    for (i = 0; i < LINE_SPAN; i += 4u)
        FOUR(most = fm_maxf(most, fm_fabsf(x[i + k])));
    return most;
}

/* A span as 16-bit steps, `by` for each 1. A float this large has steps of 1, so adding it rounds, and its lowest 16 bits are the number. */
INNER_LOOP void span_pack(int16_t *restrict to, const float *restrict x, float by)
{
    uint32_t i;
    for (i = 0; i < LINE_SPAN; i += 4u)
        FOUR(union bits b = {.f = x[i + k] * by + 12582912.0f}; to[i + k] = (int16_t)b.u);
}

INNER_LOOP void span_unpack(float *restrict x, const int16_t *restrict s, float unit, uint32_t n)
{
    uint32_t i;
    for (i = 0; i + 4u <= n; i += 4u)
        FOUR(x[i + k] = (float)s[i + k] * unit);
    for (; i < n; i++)
        x[i] = (float)s[i] * unit;
}

/* A span of samples into the line. 0: they are silent. */
static int line_write(const struct line *l, uint32_t span, const float *x)
{
    int16_t *to = l->samples + span * LINE_SPAN;
    union bits most = {.f = 0.0f}, by;
    most.f = span_most(x) * 1.0001f;                   /* (so that none is rounded past the largest number) */
    if (!(most.f >= 0.5f && most.f < 1e30f)) {   /* (a broken number too: it would stay for ever) */
        l->scales[span] = 0;
        return 0;
    }
    l->scales[span] = (uint8_t)((most.u >> 23) - 125u);
    by.u = (268u - (most.u >> 23)) << 23;        /* 1 / line_unit */
    span_pack(to, x, by.f);
    return 1;
}

/* LINE_SPAN samples from the one that was written `back` before the first of `span`, which can be any number of them. */
static void line_read(const struct line *l, uint32_t span, uint32_t back, float *x)
{
    uint32_t all = l->spans * LINE_SPAN, from = span * LINE_SPAN + all - back, i = 0;
    from -= from >= all ? all : 0u;
    while (i < LINE_SPAN) {
        uint32_t at = from / LINE_SPAN, in = from % LINE_SPAN, n;
        const int16_t *s = l->samples + from;
        uint32_t scale = l->scales[at], k;
        n = LINE_SPAN - in < LINE_SPAN - i ? LINE_SPAN - in : LINE_SPAN - i;
        if (scale)
            span_unpack(x + i, s, line_unit(scale), n);
        else
            for (k = 0; k < n; k++)
                x[i + k] = 0.0f;
        i += n;
        from = from + n == all ? 0u : from + n;
    }
}

static void line_wipe(const struct line *l) { memset(l->scales, 0, l->spans); }
