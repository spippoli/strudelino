/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The fuzz of a synth Part (protocol/protocol.md, section 8): one for the sum of its notes, so that they grind together, at
 * twice the audio rate. Part of the lows goes around it. The sound was chosen in
 * https://github.com/spippoli/strudelino/issues/7 and tuned, with the averaged clip, in
 * https://github.com/spippoli/strudelino/issues/31.
 *
 * The Part follows its latest note: with `fuzz`, how much, pan, postgain, sends and orbit, and without it, no fuzz. While notes sound a
 * change takes FUZZ_TURN frames, in which the notes go from their own way into the mix to the fuzz, or back. A Part without
 * fuzz never comes here.
 *
 * With two cores (cores.c) each adds up the notes that it renders, and then one of them runs the fuzz on both sums.
 *
 * Included by app.c, after lowpass.c, whose clip and halfband filters it shares. */

enum { S_DELAY, S_ROOM, SENDS };         /* what a note or a Part sends to: the effects of the whole Device, also bits of a mask */
#define PARTS 5u                         /* 0 the drums, which have no fuzz, and four synth Parts */
#define FUZZ_TURN 256u                   /* frames, 6 ms: a change of the Part's fuzz, or of its pan and level */
#define FUZZ_IN 0.714f                   /* of a sawtooth at gain 1, into the fuzz */
#define FUZZ_LEAST 3.0f                  /* the drive just above fuzz 0, which is none, */
#define FUZZ_RANGE 25.0f                 /* and how many times that it is at fuzz 1 */
#define FUZZ_LOWS 0.0078f                /* two poles at 110 Hz: what goes around, */
#define FUZZ_LOWS_OUT 0.8f               /* and how much of it, after the first pole, does not go through */
#define FUZZ_ROUND 0.3926f               /* a pole at 7 kHz before the clip */
#define FUZZ_OFFSET 0.05f                /* into the clip, for a few even harmonics, and what it makes of it alone */
#define FUZZ_REST 0.0499376f
#define FUZZ_STILL 0.00142f              /* a high-pass at 20 Hz after it: what the offset leaves is not constant */
#define FUZZ_TONE 0.34f                  /* two poles at 5.8 kHz, */
#define FUZZ_OUT 0.56f                   /* and the level of the two ways: a loud one is as loud as without the fuzz */
#define FUZZ_LOWS_LEVEL 0.44f
#define FUZZ_LOUD 0.25f                  /* a Part as loud as this into the fuzz (rms) keeps its volume at any drive */
#define FUZZ_QUIET 8.0f                  /* where the envelope of every note is below 1 / 8 the output fades with the loudest,
                                          * as a note's distortion does (distort.c), and for the same reason */

/* what the Part takes from its latest note, worked out by the main loop */
struct fuzz_note {
    uint8_t on;
    uint8_t turns;                       /* a knob can turn it on and off */
    float drive, left, right;            /* and the level on each side, the volume kept, postgain and pan in it */
    float send[SENDS];                   /* and for each effect, without the pan */
    uint8_t orbit;                       /* what turns the Part down (duck.c) */
};

struct fuzz_place {
    float drive, left, right;
    float send[SENDS];                   /* what each effect gets */
    float wet;                           /* how much of the notes goes through the fuzz, 0..1 */
};

struct fuzz {
    struct fuzz_place from, to;          /* on its way from one to the other, */
    uint32_t turning, start;             /* for so many frames more, beginning at this one of the block; or there */
    float up[4][2], down[4][2];          /* the halfband filters' */
    float lows[2], round, still, tone[2];
    float x, s;                          /* the clip's last sample */
    uint8_t orbit, joins;                /* what turns it down. joins: it is another from this block on, */
    float ducked, apart;                 /* its level at the last frame, how far that was from the new orbit's, */
    uint32_t joining;                    /* and frames until it is there */
};

/* the notes of a Part that one core renders, a value a frame */
struct fuzz_bus {
    float sum[APP_BLOCK];                /* into the fuzz */
    float loud[APP_BLOCK];               /* how much of the output the loudest envelope lets through, 0..1 */
};

static struct fuzz fuzzes[PARTS];        /* the audio interrupt's own. While the voices render, both cores only read them */

/* --------------------------------------------------------------- main loop --- */
/* amount: the control, 0 for none. left, right: the level on each side after the fuzz, and `both` without the pan. send: how much of
 * that each effect gets */
static void fuzz_note(struct fuzz_note *s, float amount, float left, float right, float both, const float *send)
{
    float loud, level;
    uint32_t e;
    s->on = amount > 0.0f;
    if (!s->on)
        return;
    s->drive = FUZZ_LEAST * fm_powf(FUZZ_RANGE, fm_minf(amount, 1.0f));
    loud = s->drive * FUZZ_LOUD;
    level = fm_sqrtf(1.0f + loud * loud) / loud;
    s->left = left * level;
    s->right = right * level;
    for (e = 0; e < SENDS; e++)
        s->send[e] = both * level * send[e];
}

/* --------------------------------------------------------- audio interrupt --- */
static inline int fuzz_runs(const struct fuzz *f) { return f->to.wet > 0.0f || f->turning; }

/* do all its notes go through it, and none also by its own way into the mix? */
static inline int fuzz_whole(const struct fuzz *f) { return f->to.wet > 0.0f && !f->turning; }

static inline float fuzz_at(float from, float to, float way) { return from + (to - from) * way; }

static inline float fuzz_way(uint32_t turning)   /* 0..1, slow at both ends, with so many frames to go */
{
    float way = (float)(FUZZ_TURN - turning) * (1.0f / (float)FUZZ_TURN);
    return way * way * (3.0f - 2.0f * way);
}

/* The Part's latest note, at frame `at` of this block. sounding: others of its notes still do; if none does, nothing is
 * heard of a change, and it is made at once. */
static void fuzz_follow(struct fuzz *f, const struct fuzz_note *note, uint32_t at, int sounding)
{
    struct fuzz_place to = f->to;        /* (without a fuzz, its sound stays while it goes) */
    uint32_t e;
    if (!note->on && !fuzz_runs(f))
        return;
    if (note->on) {
        to.drive = note->drive, to.left = note->left, to.right = note->right, to.wet = 1.0f;
        for (e = 0; e < SENDS; e++)
            to.send[e] = note->send[e];
    } else
        to.wet = 0.0f;
    if (!sounding || !fuzz_runs(f)) {    /* from rest: where the filters and the clip are in silence */
        *f = (struct fuzz){.from = to, .still = FUZZ_REST, .x = FUZZ_OFFSET, .s = 1.0f + 0.5f * FUZZ_OFFSET * FUZZ_OFFSET,
                           .orbit = note->orbit, .ducked = 1.0f};
        if (sounding)
            f->from.wet = 0.0f;
    } else if (f->turning) {             /* another change on the way: from where it is now */
        float way = fuzz_way(f->turning);
        f->from.drive = fuzz_at(f->from.drive, f->to.drive, way);
        f->from.left = fuzz_at(f->from.left, f->to.left, way);
        f->from.right = fuzz_at(f->from.right, f->to.right, way);
        f->from.wet = fuzz_at(f->from.wet, f->to.wet, way);
        for (e = 0; e < SENDS; e++)
            f->from.send[e] = fuzz_at(f->from.send[e], f->to.send[e], way);
    }
    f->to = to;
    if (note->on && note->orbit != f->orbit)
        f->orbit = note->orbit, f->joins = 1;
    f->turning = sounding ? FUZZ_TURN : 0u;
    f->start = at;
}

/* how far `from` is behind at a frame of this block, 0..1 */
static inline float fuzz_way_at(const struct fuzz *f, uint32_t frame)
{
    uint32_t gone = frame > f->start ? frame - f->start : 0u;
    return gone < f->turning ? fuzz_way(f->turning - gone) : 1.0f;
}

/* and how much of the notes goes through it there */
static inline float fuzz_wet_at(const struct fuzz *f, uint32_t frame)
{
    return f->turning ? fuzz_at(f->from.wet, f->to.wet, fuzz_way_at(f, frame)) : f->to.wet;
}

/* which effects get any of it: a mask */
static uint32_t fuzz_sends(const struct fuzz *f)
{
    uint32_t e, mask = 0;
    for (e = 0; e < SENDS && fuzz_runs(f); e++)
        mask |= (uint32_t)(f->to.send[e] > 0.0f || (f->turning && f->from.send[e] > 0.0f)) << e;
    return mask;
}

/* The parts of the fuzz, in place on n samples at twice the rate. low: the lows that go around the clip. */
INNER_LOOP void fuzz_lows(struct fuzz *restrict f, float *restrict x, float *restrict low, uint32_t n)
{
    float lo0 = f->lows[0], lo1 = f->lows[1], p = f->round;
    uint32_t i;
    for (i = 0; i < n; i++) {
        lo0 += (x[i] - lo0) * FUZZ_LOWS, lo1 += (lo0 - lo1) * FUZZ_LOWS;
        p += (x[i] - FUZZ_LOWS_OUT * lo0 - p) * FUZZ_ROUND;
        x[i] = p, low[i] = lo1;
    }
    f->lows[0] = lo0, f->lows[1] = lo1, f->round = p;
}

INNER_LOOP void fuzz_clip(struct fuzz *restrict f, float *restrict x, const float *restrict drive, uint32_t n)
{
    float last = f->x, s = f->s;
    uint32_t i;
    for (i = 0; i < n; i++)
        x[i] = clip(drive[i / 2u] * x[i] + FUZZ_OFFSET, &last, &s);
    f->x = last, f->s = s;
}

INNER_LOOP void fuzz_tone(struct fuzz *restrict f, float *restrict x, const float *restrict low, uint32_t n)
{
    float still = f->still, t0 = f->tone[0], t1 = f->tone[1];
    uint32_t i;
    for (i = 0; i < n; i++) {
        still += (x[i] - still) * FUZZ_STILL;
        t0 += (x[i] - still - t0) * FUZZ_TONE, t1 += (t0 - t1) * FUZZ_TONE;
        x[i] = FUZZ_OUT * t1 + FUZZ_LOWS_LEVEL * low[i];
    }
    f->still = still, f->tone[0] = t0, f->tone[1] = t1;
}

#define FUZZ_FRAMES 32u                  /* it works on so many at a time */
struct fuzz_room {                       /* room to work */
    float two[2u * FUZZ_FRAMES], low[2u * FUZZ_FRAMES];
    float wave[FUZZ_FRAMES], gain[FUZZ_FRAMES], drive[FUZZ_FRAMES], way[FUZZ_FRAMES];
    uint8_t at[FUZZ_FRAMES];             /* their frames of the block */
};
_Static_assert(APP_BLOCK <= 256u, "a frame's number fits");

/* the Part's notes, in the first core's bus and the second's, into the mix and the sends. more: 0 with one core. ducked: how much its
 * orbit is turned down, or 0 */
static void fuzz_run(struct fuzz *f, const struct fuzz_bus *b, const struct fuzz_bus *more, float *left, float *right,
                     float (*sends)[APP_BLOCK], const float *ducked, struct fuzz_room *r, uint32_t frames)
{
    const uint32_t mask = fuzz_sends(f);
    uint32_t i = 0, k, n, e, turned = frames > f->start ? frames - f->start : 0u;
    while (i < frames) {
        for (n = 0; i < frames && n < FUZZ_FRAMES; i++) {
            float loud = more ? fm_maxf(b->loud[i], more->loud[i]) : b->loud[i], wet = fuzz_wet_at(f, i);
            if (loud <= 0.0f || wet <= 0.0f)
                continue;                /* none of its notes sounds here, or goes through it yet: no work */
            r->way[n] = fuzz_way_at(f, i);
            r->drive[n] = fuzz_at(f->from.drive, f->to.drive, r->way[n]);
            r->wave[n] = more ? b->sum[i] + more->sum[i] : b->sum[i];
            r->gain[n] = wet * loud * (ducked ? ducked[i] : 1.0f);
            r->at[n++] = (uint8_t)i;
        }
        twice_run(f->up, r->wave, r->two, n);
        fuzz_lows(f, r->two, r->low, 2u * n);
        if (old_fuzz)                    /* (bench.c) */
            for (k = 0; k < 2u * n; k++)
                r->two[k] = old_fuzz_clip(r->drive[k / 2u] * r->two[k]);
        else
            fuzz_clip(f, r->two, r->drive, 2u * n);
        fuzz_tone(f, r->two, r->low, 2u * n);
        once_run(f->down, r->two, 0.5f, r->wave, n);
        for (k = 0; k < n; k++) {
            float out = r->wave[k] *= r->gain[k];
            left[r->at[k]] += out * fuzz_at(f->from.left, f->to.left, r->way[k]);
            right[r->at[k]] += out * fuzz_at(f->from.right, f->to.right, r->way[k]);
        }
        for (e = 0; e < SENDS; e++)
            for (k = 0; k < n && mask >> e & 1u; k++)
                sends[e][r->at[k]] += r->wave[k] * fuzz_at(f->from.send[e], f->to.send[e], r->way[k]);
    }
    f->turning = f->turning > turned ? f->turning - turned : 0u;
    f->start = 0;
    if (!f->turning)
        f->from = f->to;
}
