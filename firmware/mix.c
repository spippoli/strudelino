/* SPDX-License-Identifier: GPL-3.0-or-later */
/* A note's way into the mix: its level, then its place, what each side gets of it. The notes of a Part with the same place are
 * added together at their levels, and go to their place once (render_part in notes.c). The same pan is the same place, but for
 * a panned supersaw: its place depends on its spread and sawtooths too. Included by app.c, after costs.c. */

#define NOTE_LEVEL (0.25f * 8388607.0f)  /* a note at gain 1, before MASTER: no limiter yet */

/* what the left and the right get */
struct place {
    float left, right;                   /* of a mono sound */
    float own[2], other[2];              /* of a stereo one: how much of its own side, and of the other side, each one gets */
};

struct mix_bus {                         /* the notes of one Part with one place, a value a frame. Zero between them */
    float mono[APP_BLOCK], sides[2][APP_BLOCK];
    uint8_t has_mono, has_sides;
};
static struct mix_bus mix_bus;           /* the audio interrupt's own */

/* ----------------------------------------------------------- simulator only --- */
/* What each frame of this block really cost by costs.c, counted where the sound is made and not where the budget plans it, and
 * the most since the "load" command last asked (notes_host_cmd in notes.c). A voice's own cost is the one number that both
 * use, from voice_cost(): test_budget.py checks it by itself. */
#ifdef PLAT_HOST
static uint32_t spent[APP_BLOCK], spent_most;
static uint8_t spent_once[APP_BLOCK];    /* what is shared has counted here: SHARED_* */
enum { SHARED_MONO = 1, SHARED_SIDES = 2, SHARED_FUZZ = 4 };

static void spend(uint32_t at, uint32_t n, uint32_t cost)
{
    while (n--)
        spent[at++] += cost;
}

static void spend_once(uint32_t at, uint32_t n, uint8_t what, uint32_t cost)
{
    for (; n--; at++)
        if (!(spent_once[at] & what))
            spent_once[at] |= what, spent[at] += cost;
}

static void spend_again(uint8_t what)    /* the next to share it is another one */
{
    uint32_t i;
    for (i = 0; i < APP_BLOCK; i++)
        spent_once[i] &= (uint8_t)~what;
}

static void spend_block(uint32_t frames)
{
    uint32_t i;
    for (i = 0; i < frames; i++) {
        spent[i] += COST_ALWAYS;
        spent_most = spent[i] > spent_most ? spent[i] : spent_most;
        spent[i] = 0;
    }
}
#else
#define spend(at, n, cost) ((void)0)
#define spend_once(at, n, what, cost) ((void)0)
#define spend_again(what) ((void)0)
#define spend_block(frames) ((void)0)
#endif

/* --------------------------------------------------------------- main loop --- */
/* What each side gets of a mono sound. Without pan all of it, as Strudel's mono sounds; with it, Web Audio's equal-power law,
 * so that the centre is 3 dB down on each side (protocol.md, section 8). */
static void pan_mono(float pan, float *left, float *right)
{
    float turn = fm_minf(pan, 1.0f) * 0.5f * FM_PI;
    *left = *right = 1.0f;
    if (pan == PAN_NONE)
        return;
    *left = fm_cosf(turn);
    *right = fm_sinf(turn);
}

/* The same of a supersaw, which has sides of its own: Web Audio's law for a stereo sound, whose centre is as loud as no pan
 * (protocol.md, section 8). While it plays in mono, each side is as loud as it would be in stereo. */
static void pan_sides(struct place *p, float pan, float spread)
{
    float alike = fm_sqrtf(1.0f - spread * spread), turn, mono[2];
    uint32_t to, k;
    pan = pan == PAN_NONE ? 0.5f : fm_minf(pan, 1.0f);
    turn = fm_minf(pan, 1.0f - pan) * FM_PI;
    to = pan > 0.5f;                     /* the side it goes towards, which gets some of the other */
    p->own[to] = 1.0f, p->other[to] = pan == 0.5f ? 0.0f : fm_cosf(turn);
    p->own[!to] = pan == 0.5f ? 1.0f : fm_sinf(turn), p->other[!to] = 0.0f;
    for (k = 0; k < 2u; k++) {
        float a = p->own[k], b = p->other[k];
        mono[k] = fm_sqrtf(a * a + b * b + 2.0f * a * b * alike);   /* (the two sides share some of their sound) */
    }
    p->left = mono[0], p->right = mono[1];
}

/* spread: a stereo sound's */
static struct place place_for(float pan, int sides, float spread)
{
    struct place p = {0};
    if (sides)
        pan_sides(&p, pan, spread);
    else
        pan_mono(pan, &p.left, &p.right);
    return p;
}

static int same_place(const struct place *a, const struct place *b)
{
    return a->left == b->left && a->right == b->right && a->own[0] == b->own[0] && a->own[1] == b->own[1] &&
           a->other[0] == b->other[0] && a->other[1] == b->other[1];
}

/* --------------------------------------------------------- audio interrupt --- */
/* n frames of a note into the bus, from frame `at` on: x alone in mono, else its left side and y its right one. wide: how
 * stereo it is at the first, and widen by a frame. On its way between mono and stereo it goes into the mix by itself. */
static void mix_note(const struct place *p, const float *x, const float *y, const float *levels, uint32_t at, uint32_t n,
                     float wide, float widen, float *left, float *right)
{
    struct mix_bus *b = &mix_bus;
    uint32_t k;
    if (!y) {
        b->has_mono = 1;
        spend_once(at, n, SHARED_MONO, COST_MIX);
        for (k = 0; k < n; k++)
            b->mono[at + k] += x[k] * levels[k];
    } else if (wide == 1.0f && widen == 0.0f) {
        b->has_sides = 1;
        spend_once(at, n, SHARED_SIDES, COST_MIX_WIDE);
        for (k = 0; k < n; k++)
            b->sides[0][at + k] += x[k] * levels[k], b->sides[1][at + k] += y[k] * levels[k];
    } else {
        spend(at, n, COST_MIX_WIDE);
        for (k = 0; k < n; k++) {        /* (also between their levels) */
            float l = x[k] * levels[k], r = y[k] * levels[k], w = wide + widen * (float)k;
            left[at + k] += l * (p->left + (p->own[0] - p->left) * w) + r * p->other[0] * w;
            right[at + k] += r * (p->right + (p->own[1] - p->right) * w) + l * p->other[1] * w;
        }
    }
}

/* the bus to its place, and empty again */
static void mix_out(const struct place *p, float *left, float *right, uint32_t frames)
{
    struct mix_bus *b = &mix_bus;
    uint32_t i;
    if (b->has_mono)
        for (i = 0; i < frames; i++) {
            left[i] += b->mono[i] * p->left;
            right[i] += b->mono[i] * p->right;
            b->mono[i] = 0.0f;
        }
    if (b->has_sides)
        for (i = 0; i < frames; i++) {
            float l = b->sides[0][i], r = b->sides[1][i];
            left[i] += l * p->own[0] + r * p->other[0];
            right[i] += r * p->own[1] + l * p->other[1];
            b->sides[0][i] = b->sides[1][i] = 0.0f;
        }
    b->has_mono = b->has_sides = 0;
    spend_again(SHARED_MONO | SHARED_SIDES);
}
