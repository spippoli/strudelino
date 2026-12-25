/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Ducking (protocol/protocol.md, section 7): a duck record turns down every note of an orbit, as Strudel's duckorbit. An orbit is only
 * a number on each note, whatever its Part (docs/adr/0004). What its notes send to the delay and the reverb goes down with
 * them, and what already sounds there does not.
 *
 * The shape is Strudel's (Orbit.duck in superdough's superdoughoutput.mjs): down in the last 10 ms before the event, there at its
 * time, and back over its attack, both in straight lines in dB. An event that comes during another starts from the level it
 * finds. Notes come early enough for the 10 ms before; if a record does not, the orbit goes down in 3 ms from then.
 *
 * Only the first core changes this, before a block's voices and after them. While they render both cores read it, and each
 * works out the levels that it needs. Included by app.c, after costs.c. */

#define DUCKS 8u                         /* orbits that are down at once: another is not turned down */
#define DUCK_FALL 441u                   /* frames, 10 ms: how early it begins to go down */
#define DUCK_LEAST 128u                  /* frames, 3 ms: it never goes down faster, and so it does not click */
#define DUCK_SHORTEST 0.002f             /* s: the shortest attack, and */
#define DUCK_LOWEST 0.01f                /* the lowest level: both Strudel's */
#define DUCK_BACK 2205u                  /* frames, 50 ms: back up after a stop, at the latest */
#define DUCK_LINES 6u                    /* two events that end and begin in one block need five */

/* what a duck record says, worked out by the main loop */
struct duck_note {
    uint8_t orbit;
    float low;                           /* the level it goes down to, */
    float attack;                        /* and frames back from it */
};

/* An orbit's level from this block's first frame on, as lines in log2 of it, one after the other. After the last it is 1. */
struct duck {
    uint8_t orbit, lines;                /* lines: 0 for a free one */
    struct { float from, slope; uint32_t frames; } line[DUCK_LINES];
};
static struct duck ducks[DUCKS];

/* --------------------------------------------------------------- main loop --- */
static struct duck_note duck_note(uint32_t orbit, float attack, float depth)
{
    struct duck_note n = {(uint8_t)orbit, fm_log2f(fm_maxf(1.0f - fm_sqrtf(fm_minf(depth, 1.0f)), DUCK_LOWEST)),
                          fm_maxf(attack, DUCK_SHORTEST) * AUDIO_RATE};
    return n;
}

/* --------------------------------------------------------- audio interrupt --- */
static const struct duck *duck_of(uint32_t orbit)   /* 0: it is not turned down */
{
    uint32_t k;
    for (k = 0; k < DUCKS; k++)
        if (ducks[k].lines && ducks[k].orbit == orbit)
            return &ducks[k];
    return 0;
}

static float duck_level(const struct duck *d, uint32_t at)   /* log2, at a frame from this block's first */
{
    uint32_t k;
    for (k = 0; k < d->lines; at -= d->line[k++].frames)
        if (at < d->line[k].frames)
            return d->line[k].from + d->line[k].slope * (float)at;
    return 0.0f;
}

static void duck_line(struct duck *d, float from, float to, uint32_t frames)
{
    d->line[d->lines].from = from, d->line[d->lines].slope = (to - from) / (float)frames, d->line[d->lines++].frames = frames;
}

static void duck_cut(struct duck *d, uint32_t at)   /* only what comes before that frame stays, and at 1 up to there if need be */
{
    uint32_t k;
    for (k = 0; k < d->lines && at; k++) {
        d->line[k].frames = d->line[k].frames < at ? d->line[k].frames : at;
        at -= d->line[k].frames;
    }
    d->lines = (uint8_t)k;
    if (at)
        duck_line(d, 0.0f, 0.0f, at);
}

/* An event at a frame from this block's first, which can be in a later block: at most DUCK_FALL frames after this one. */
static void duck_start(const struct duck_note *n, uint32_t at)
{
    uint32_t k, gone = 0, begins = at > DUCK_FALL ? at - DUCK_FALL : 0u;
    struct duck *d = (struct duck *)duck_of(n->orbit);
    float now, low = n->low;
    for (k = 0; !d && k < DUCKS; k++)
        if (!ducks[k].lines)
            d = &ducks[k], d->orbit = n->orbit;
    if (!d)
        return;
    for (k = 0; k < d->lines; gone += d->line[k++].frames)   /* two almost together: down to the lower one */
        if (d->line[k].slope < 0.0f && gone + d->line[k].frames > begins)
            low = fm_minf(low, d->line[k].from + d->line[k].slope * (float)d->line[k].frames);
    now = duck_level(d, begins);
    low = fm_minf(low, now);
    duck_cut(d, begins);
    if (d->lines > DUCK_LINES - 2u)
        return;                          /* (never: events that begin apart are DUCK_FALL apart) */
    duck_line(d, now, low, at - begins < DUCK_LEAST ? DUCK_LEAST : at - begins);
    duck_line(d, low, 0.0f, (uint32_t)(n->attack + 0.5f));
}

static void ducks_back(void)             /* on a stop */
{
    uint32_t k, i, left;
    for (k = 0; k < DUCKS; k++) {
        struct duck *d = &ducks[k];
        float now = duck_level(d, 0);
        for (left = 0, i = 0; i < d->lines; i++)
            left += d->line[i].frames;
        d->lines = 0;
        if (left && now < 0.0f)
            duck_line(d, now, 0.0f, left < DUCK_BACK ? left : DUCK_BACK);
    }
}

static void ducks_end(uint32_t frames)   /* the block is over */
{
    uint32_t k, i, n, gone;
    for (k = 0; k < DUCKS; k++) {
        struct duck *d = &ducks[k];
        for (gone = 0, i = frames; gone < d->lines && d->line[gone].frames <= i; gone++)
            i -= d->line[gone].frames;
        d->lines = (uint8_t)(d->lines - gone);
        for (n = 0; gone && n < d->lines; n++)
            d->line[n] = d->line[gone + n];
        if (d->lines)
            d->line[0].from += d->line[0].slope * (float)i, d->line[0].frames -= i;
    }
}

/* the levels of an orbit for n frames of this block, from frame `at` on. 0: it is not turned down, and they are not written */
static int duck_levels(uint32_t orbit, uint32_t at, uint32_t n, float *levels)
{
    const struct duck *d = duck_of(orbit);
    uint32_t k, i = 0, m;
    if (!d)
        return 0;
    for (k = 0; i < n && k < d->lines; k++) {
        float level, by;
        if (at >= d->line[k].frames) {
            at -= d->line[k].frames;
            continue;
        }
        m = d->line[k].frames - at < n - i ? d->line[k].frames - at : n - i;
        level = fm_exp2f(d->line[k].from + d->line[k].slope * (float)at), by = fm_exp2f(d->line[k].slope);
        for (at = 0; m--; level *= by)
            levels[i++] = level;
    }
    while (i < n)
        levels[i++] = 1.0f;
    return 1;
}

/* The same of a Part's fuzz, which follows the orbit of its latest note: to another one in FUZZ_TURN frames, from the level it finds. */
static int fuzz_ducked(struct fuzz *f, float *levels, uint32_t n)
{
    int ducked = duck_levels(f->orbit, 0, n, levels);
    uint32_t i;
    if (f->joins)
        f->apart = f->ducked - (ducked ? levels[0] : 1.0f), f->joining = f->apart != 0.0f ? FUZZ_TURN : 0u, f->joins = 0;
    for (i = 0; !ducked && f->joining && i < n; i++)
        levels[i] = 1.0f;
    ducked |= f->joining > 0u;
    for (i = 0; i < n && f->joining; i++, f->joining--)
        levels[i] += f->apart * (float)f->joining * (1.0f / (float)FUZZ_TURN);
    f->ducked = ducked ? levels[n - 1u] : 1.0f;
    return ducked;
}
