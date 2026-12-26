/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The Device's one reverb (docs/adr/0004): eight lines that feed each other through a Hadamard matrix, after two short all-passes
 * that turn a hit into many. It follows the latest note that uses it, which says in how many seconds the sound falls by
 * 60 dB. The highs fall sooner. The delay's repeats do not come here.
 *
 * Its sound comes from the prototype chosen in https://github.com/spippoli/strudelino/issues/7, as loud and with the same
 * damping at 2 seconds. That had four lines; with eight, longer in all, it is dense twice as soon and more even. The order of the
 * lines, and which ones take the sound upside down, are the most even of 120 that were tried.
 *
 * It rests when its lines are silent. Included by app.c, after space.c. */

#define REVERB_LINES 8u
#define REVERB_PASSES 2u                 /* the all-passes: the last two of its rings */
#define REVERB_RINGS (REVERB_LINES + REVERB_PASSES)
#define REVERB_LEAST 0.1f                /* s to -60 dB */
#define REVERB_MOST 20.0f
#define REVERB_MATRIX 0.35355339f        /* so that the matrix, and the sound into eight lines, keep the energy */
#define REVERB_LOWS 0.03f                /* a high-pass at 210 Hz before it */
#define REVERB_PASS 0.6f
#define REVERB_OUT 0.6f
#define REVERB_FALL 9.17f                /* what the lines lose in the time to -60 dB, as a power of two: 55 dB. At 700 Hz the */
                                         /* damping has the rest */
#define REVERB_DARK 2.716f               /* the damping up to 2 seconds, as pole / (1 - pole)^2: a pole of 0.55 */
#define REVERB_WIPE 4u                   /* spans, 3 ms: how it ends on a panic */

/* the samples in each ring, and its spans: a block more than that, as in the delay's */
static const uint16_t reverb_long[REVERB_RINGS] = {2477, 1439, 1657, 2767, 2069, 1867, 1249, 2273, 431, 223};
#define SPANS_FOR(n) (((n) + APP_BLOCK + LINE_SPAN - 1u) / LINE_SPAN)
static const uint8_t reverb_spans[REVERB_RINGS] = {SPANS_FOR(2477), SPANS_FOR(1439), SPANS_FOR(1657), SPANS_FOR(2767), SPANS_FOR(2069),
                                                   SPANS_FOR(1867), SPANS_FOR(1249), SPANS_FOR(2273), SPANS_FOR(431), SPANS_FOR(223)};
#define REVERB_LONGEST SPANS_FOR(2767)
_Static_assert(SPANS_FOR(2477) + SPANS_FOR(1439) + SPANS_FOR(1657) + SPANS_FOR(2767) + SPANS_FOR(2069) + SPANS_FOR(1867) + SPANS_FOR(1249) +
               SPANS_FOR(2273) + SPANS_FOR(431) + SPANS_FOR(223) <= REVERB_SPANS, "its rings fit in its memory");

struct reverb {                          /* the audio interrupt's own */
    uint8_t runs;
    uint8_t wiping;                      /* so many spans more, and it is empty */
    uint8_t at[REVERB_RINGS];            /* the span of each ring that it writes next */
    uint32_t silent;                     /* the spans in a row that were written silent */
    float seconds;                       /* to -60 dB, as the latest note wants it */
    float lows;
    float damped[REVERB_LINES];          /* the damping filters' */
    float keep[REVERB_LINES], to_keep[REVERB_LINES];   /* what comes back of each line: now, and where it goes */
    float dark[REVERB_LINES], to_dark[REVERB_LINES];   /* and its damping */
};
static struct reverb reverb = {.seconds = 2.0f};

/* --------------------------------------------------------- audio interrupt --- */
/* seconds: below 0 for the time as it is */
static void reverb_ask(struct reverb *r, float seconds)
{
    uint32_t k;
    seconds = seconds < 0.0f ? r->seconds : fm_clampf(seconds, REVERB_LEAST, REVERB_MOST);
    if (seconds == r->seconds && r->to_keep[0] != 0.0f)
        return;
    r->seconds = seconds;
    for (k = 0; k < REVERB_LINES; k++) {
        float around = (float)reverb_long[k] / (AUDIO_RATE * seconds);
        /* what a damping filter takes from the highs, in dB, goes about with pole / (1 - pole)^2: as here with the time around
         * the line, and the inverse of the seconds, so that they fall in proportion. 2000 samples and 2 seconds are the prototype's */
        float q = fm_minf(REVERB_DARK * around * (AUDIO_RATE * 2.0f / 2000.0f), REVERB_DARK);
        r->to_keep[k] = REVERB_MATRIX * fm_exp2f(-REVERB_FALL * around);
        r->to_dark[k] = 1.0f - (2.0f * q + 1.0f - fm_sqrtf(4.0f * q + 1.0f)) / (2.0f * q);
    }
}

static void reverb_starts(struct reverb *r)
{
    uint32_t k;
    reverb_ask(r, -1.0f);
    for (k = 0; k < REVERB_LINES; k++)
        r->keep[k] = r->to_keep[k], r->dark[k] = r->to_dark[k], r->damped[k] = 0.0f;
    r->lows = 0.0f, r->silent = 0, r->runs = 1;
}

/* LINE_SPAN frames: what the notes send, and the reverb into the mix. x: room to work. It writes one span of each ring, which it does
 * not need again until a block later. */
static void reverb_run(struct reverb *r, const float *send, float *left, float *right, float x[REVERB_LINES][LINE_SPAN])
{
    float in[LINE_SPAN], old[LINE_SPAN], low = r->lows;
    int16_t *memory = reverb_memory;
    uint8_t *scales = reverb_scales;
    struct line ring[REVERB_RINGS];
    uint32_t i, k, h, sounds = 0;
    for (k = 0; k < REVERB_RINGS; k++) {
        ring[k] = (struct line){memory, scales, reverb_spans[k]};
        memory += reverb_spans[k] * LINE_SPAN, scales += reverb_spans[k];
    }
    for (i = 0; i < LINE_SPAN; i++)
        low += (send[i] - low) * REVERB_LOWS, in[i] = send[i] - low;
    r->lows = low;
    for (k = REVERB_LINES; k < REVERB_RINGS; k++) {
        line_read(&ring[k], r->at[k], reverb_long[k], old);
        for (i = 0; i < LINE_SPAN; i++) {
            float into = in[i] + REVERB_PASS * old[i];
            in[i] = old[i] - REVERB_PASS * into;
            old[i] = into;
        }
        sounds |= (uint32_t)line_write(&ring[k], r->at[k], old);
    }
    for (k = 0; k < REVERB_LINES; k++)
        line_read(&ring[k], r->at[k], reverb_long[k], x[k]);
    if (r->wiping)
        for (k = 0; k < REVERB_LINES; k++)
            for (i = 0; i < LINE_SPAN; i++)
                x[k][i] *= ((float)r->wiping - (float)i * (1.0f / (float)LINE_SPAN)) * (1.0f / (float)REVERB_WIPE);
    for (i = 0; i < LINE_SPAN; i++) {
        left[i] += REVERB_OUT * (x[0][i] + x[2][i] + x[4][i] + x[6][i]);
        right[i] += REVERB_OUT * (x[1][i] - x[3][i] + x[5][i] - x[7][i]);
    }
    for (k = 0; k < REVERB_LINES; k++) {
        float damped = r->damped[k], keep = r->keep[k], dark = r->dark[k];
        float keeps = (r->to_keep[k] - keep) * (1.0f / 8.0f / (float)LINE_SPAN), darks = (r->to_dark[k] - dark) * (1.0f / 8.0f / (float)LINE_SPAN);
        for (i = 0; i < LINE_SPAN; i++) {
            damped += (x[k][i] - damped) * dark;
            x[k][i] = damped * keep;
            keep += keeps, dark += darks;
        }
        r->damped[k] = damped, r->keep[k] = keep, r->dark[k] = dark;
    }
    for (h = 1; h < REVERB_LINES; h *= 2u)
        for (k = 0; k < REVERB_LINES; k++)
            for (i = 0; !(k & h) && i < LINE_SPAN; i++) {
                float a = x[k][i], b = x[k | h][i];
                x[k][i] = a + b, x[k | h][i] = a - b;
            }
    for (k = 0; k < REVERB_LINES; k++) {
        float level = k == 0u || k == 6u ? -REVERB_MATRIX : REVERB_MATRIX;
        for (i = 0; i < LINE_SPAN; i++)
            x[k][i] += in[i] * level;
        sounds |= (uint32_t)line_write(&ring[k], r->at[k], x[k]);
    }
    for (k = 0; k < REVERB_RINGS; k++)
        r->at[k] = r->at[k] + 1u == reverb_spans[k] ? 0u : (uint8_t)(r->at[k] + 1u);
    r->silent = sounds ? 0u : r->silent + 1u;
    if (r->wiping && !--r->wiping)
        memset(reverb_scales, 0, sizeof reverb_scales), r->silent = REVERB_LONGEST;
    if (r->silent >= REVERB_LONGEST)
        r->runs = 0;
}
