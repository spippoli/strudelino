/* SPDX-License-Identifier: GPL-3.0-or-later */
/* A note's distortion, distort and shape (protocol/protocol.md, section 8): the averaged clip at twice the audio rate. As in
 * Strudel, the note goes into it after its filters, with its envelope and its gain, which decide how hard it clips, and
 * distortvol, postgain and pan come after. Each note has its own, so a chord stays clear. The volume stays that of the note
 * without it, whatever the drive, as tuned in https://github.com/spippoli/strudelino/issues/31.
 *
 * shape and distort are one clip, as their drives multiply: Strudel's two curves in a row make the same curve again.
 *
 * Included by app.c, after lowpass.c, whose clip and halfband filters it shares. */

#define DISTORT_FULL 0.3f                /* Strudel's level of a sawtooth at gain 1, whose level here is 1 */
#define DISTORT_DRIVE_MOST 2000.0f       /* distort(7.6): any more and only a square is left */
#define DISTORT_KEPT 1.1f                /* a peak this many times the note's own level (rms) keeps its height */
#define DISTORT_ROUND 0.8f               /* two poles round the wave before the clip, by this power of how hard it clips: it */
#define DISTORT_ROUND_LEAST 0.15f        /* aliases less, and the clip makes the highs anew. 1: not at all */
#define DISTORT_QUIET 8.0f               /* where the envelope is below 1 / 8 the output fades with it: a clip driven hard
                                          * would hold it up to the last moment, and then click */

/* what the distortion needs of its note, worked out by the main loop */
struct distort_note {
    uint8_t on;
    float drive, round, level;
};

struct distort_side {                    /* a voice's, one for each side of its sound (sides.c) */
    float up[4][2], down[4][2];          /* the halfband filters' */
    float round[2];
    float x, s;                          /* the clip's last sample */
};

/* How loud each wave is by itself (rms), and a supersaw each side of it. The square's and the pulse's follow from their
 * width. */
static const float wave_rms[WAVES] = {
    [W_SAWTOOTH] = 0.577f, [W_SUPERSAW] = 0.408f, [W_TRIANGLE] = 0.577f, [W_SINE] = 0.707f, [W_FM] = 0.707f, [W_WHITE] = 0.577f,
    [W_PINK] = 0.197f, [W_BROWN] = 0.057f,
};

/* --------------------------------------------------------------- main loop --- */
static float wave_loud(uint8_t wave, float width)
{
    return wave == W_SQUARE || wave == W_PULSE ? 2.0f * fm_sqrtf(width * (1.0f - width)) : wave_rms[wave];
}

/* What distort and shape multiply the note by before the clip. 0: it has neither. */
static float distort_drive(const struct controls *c)
{
    float shape = fm_minf(c->shape, 0.9999f), drive = 1.0f;
    if (shape < 0.0f && c->distort < 0.0f)
        return 0.0f;
    if (shape >= 0.0f)
        drive = (1.0f + shape) / (1.0f - shape);
    if (c->distort >= 0.0f)
        drive *= fm_expf(fm_minf(c->distort, 10.0f));
    return fm_minf(drive, DISTORT_DRIVE_MOST);
}

/* level: the wave's, and `in` what of it is still to be applied: 1 after a filter, which has it already. gain is applied
 * here, before the clip and, in the volume that is kept, after it. */
static void distort_note(struct distort_note *s, const struct controls *c, uint8_t wave, float width, float level, float in)
{
    float drive = distort_drive(c), loud = wave_loud(wave, width), hard, into, kept;
    s->on = drive > 0.0f;
    if (!s->on)
        return;
    hard = loud;
    if (wave == W_SQUARE || wave == W_PULSE)
        hard = fm_maxf(loud, 1.155f * (1.0f - width));   /* (a narrow one is quiet, but its peaks are not) */
    into = DISTORT_KEPT * DISTORT_FULL * c->gain * level * drive;
    kept = into * loud;
    s->drive = DISTORT_FULL * c->gain * in * drive;
    s->round = has_pitch(wave) ? fm_maxf(fm_powf(1.0f + into * hard, -DISTORT_ROUND), DISTORT_ROUND_LEAST) : 1.0f;
    s->level = c->distortvol * fm_sqrtf(1.0f + kept * kept) / (DISTORT_FULL * drive);
}

/* --------------------------------------------------------- audio interrupt --- */
static void distort_start(struct distort_side *d) { *d = (struct distort_side){.s = 1.0f}; }

static void distort_run(struct distort_side *d, const struct distort_note *s, float *wave, const float *envelope, uint32_t n)
{
    float p0 = d->round[0], p1 = d->round[1], round = s->round, level = 0.5f * s->level;
    uint32_t i, j;
    for (i = 0; i < n; i++) {
        float two[2];
        twice(d->up, s->drive * wave[i] * envelope[i], two);
        for (j = 0; j < 2; j++) {
            p0 += (two[j] - p0) * round;
            p1 += (p0 - p1) * round;
            two[j] = clip(p1, &d->x, &d->s);
        }
        wave[i] = level * once(d->down, two);
    }
    d->round[0] = p0, d->round[1] = p1;
}

/* n frames of a note, in place, y and right 0 in mono: its envelope goes into the clip, and what is left of it to apply after comes
 * back in its place. Between mono and stereo the two sides do as in the low-pass (voice_filters in notes.c). opens: the right side
 * was not in use before. */
static void distort(struct distort_side *left, struct distort_side *right, int opens, const struct distort_note *s, float *x,
                    float *y, float *envelope, uint32_t n, float wide, float widen)
{
    uint32_t i;
    if (y) {
        if (opens)
            *right = *left;
        distort_run(right, s, y, envelope, n);
    }
    distort_run(left, s, x, envelope, n);
    if (y)
        join_sides(x, y, n, wide, widen);
    for (i = 0; i < n; i++)
        envelope[i] = fm_minf(DISTORT_QUIET * envelope[i], 1.0f);
}
