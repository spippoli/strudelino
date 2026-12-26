/* SPDX-License-Identifier: GPL-3.0-or-later */
/* A note's way into the mix: its level, then its place, what each side gets of it. The notes of a Part with the same place are
 * added together at their levels, and go to their place once (render_voices in notes.c). The same pan and sends are the same
 * place, but for a panned supersaw: its place depends on its spread and sawtooths too. Included by app.c, after costs.c. */

/* what the left and the right get */
struct place {
    float left, right;                   /* of a mono sound */
    float own[2], other[2];              /* of a stereo one: how much of its own side, and of the other side, each one gets */
    float send[SENDS];                   /* and what each effect gets, which is mono: pan does not move it */
    float both;                          /* of the two sides of a stereo sound, so that it gets as much as from a mono one */
    uint8_t sends;                       /* a mask: which effects get any */
    uint8_t orbit;                       /* what turns it down (duck.c) */
};

/* A knob moves a note from one sound to another in one block, slowly at both ends: how much of the way it is at each frame, 0 to 1.
 * (With its second slope at 0 there too, nothing of it is heard above 2 kHz.) */
static float move_way[APP_BLOCK + 1u];

static void mix_init(void)
{
    uint32_t i;
    for (i = 0; i <= APP_BLOCK; i++) {
        float t = (float)i / (float)APP_BLOCK;
        move_way[i] = t * t * t * (10.0f + t * (6.0f * t - 15.0f));
    }
}

struct mix_bus {                         /* the notes of one Part with one place, a value a frame. Zero between them */
    float mono[APP_BLOCK], sides[2][APP_BLOCK];
    struct mix_filled {
        uint16_t from, to;               /* the frames that notes reached, if any */
        uint8_t has_mono, has_sides;
    } filled;
};

#ifdef PLAT_HOST
enum { LAST_DRUMS = SENDS, LASTS };      /* (the effects come first) */
#endif

/* What a core writes while it renders its share of a block (cores.c): each has its own, and the first adds them up. */
struct desk {
    float *left, *right;                 /* its mix */
    float drums[2][APP_BLOCK];           /* and that of the drum Part, before its saturation */
    float sends[SENDS][APP_BLOCK];       /* for the effects that run in this block (block.effects in notes.c) */
    struct mix_bus mix;
    struct fuzz_bus fuzz[PARTS];         /* its notes of the Parts with a fuzz */
    float duck[APP_BLOCK];               /* how much an orbit is turned down, while it is used */
    union {                              /* room for one of them while it works: nobody reads it after */
        float lines[REVERB_LINES][LINE_SPAN];   /* the reverb's */
        struct fuzz_room fuzz;
    } room;
#ifdef PLAT_HOST
    uint32_t spent[APP_BLOCK];           /* what each frame of its share really cost by costs.c, counted where the sound is */
    uint8_t spent_once[APP_BLOCK];       /* made and not where the budget plans it. What is shared counted here: SHARED_* */
    uint8_t fuzzes[APP_BLOCK];           /* how many it ran that send to an effect, */
    uint8_t dry[APP_BLOCK];              /* and how many that do not, */
    uint16_t last[LASTS][APP_BLOCK];     /* with what else is shared out then */
    uint32_t later[2];                   /* over the block: what came after the voices, which the other core waits for */
#endif
};

/* ----------------------------------------------------------- simulator only --- */
/* A voice's own cost is the one number that both the budget and this count use, from voice_cost(): test_budget.py checks it by
 * itself. */
#ifdef PLAT_HOST
enum { SHARED_MONO = 1, SHARED_SIDES = 2 };

static void spend(struct desk *d, uint32_t at, uint32_t n, uint32_t cost)
{
    while (n--)
        d->spent[at++] += cost;
}

static void spend_once(struct desk *d, uint32_t at, uint32_t n, uint8_t what, uint32_t cost)
{
    for (; n--; at++)
        if (!(d->spent_once[at] & what))
            d->spent_once[at] |= what, d->spent[at] += cost;
}

enum { LATER_FUZZES, LATER_LAST };
/* rest: its sends and its duck. last: it is among the last things of this block */
static void spend_fuzz(struct desk *d, uint32_t at, int dry, int last, uint32_t rest)
{
    ++*(dry ? &d->dry[at] : &d->fuzzes[at]);
    if (!last)
        d->spent[at] += rest, d->later[LATER_FUZZES] += rest;
    else
        d->later[LATER_LAST] += COST_WHOLE_FUZZ + rest;
}

static void spend_last(struct desk *d, uint32_t what, uint32_t at, uint32_t n, uint32_t cost)
{
    d->later[LATER_LAST] += n * cost;
    while (n--)
        d->last[what][at++] = (uint16_t)cost;
}

static void spend_again(struct desk *d, uint8_t what)   /* the next to share it is another one */
{
    uint32_t i;
    for (i = 0; i < APP_BLOCK; i++)
        d->spent_once[i] &= (uint8_t)~what;
}
#else
#define spend(d, at, n, cost) ((void)0)
#define spend_once(d, at, n, what, cost) ((void)0)
#define spend_fuzz(d, at, dry, last, rest) ((void)0)
#define spend_last(d, what, at, n, cost) ((void)0)
#define spend_again(d, what) ((void)0)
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

/* The two sides of a stereo sound added up are as loud as it is in mono when each gets this much. */
static float both_sides(float spread) { return 1.0f / fm_sqrtf(2.0f + 2.0f * fm_sqrtf(1.0f - spread * spread)); }

/* spread: a stereo sound's. send: how much of the note each effect gets */
/* may: a mask of the effects that a knob can make it send to, although it sends nothing now */
static struct place place_for(float pan, int sides, float spread, const float *send, float orbit, uint32_t may)
{
    struct place p = {.orbit = (uint8_t)fm_minf(orbit, 255.0f), .sends = (uint8_t)may};   /* (a record can only name those up to 127) */
    uint32_t e;
    for (e = 0; e < SENDS; e++)
        p.send[e] = send[e], p.sends |= (uint8_t)((send[e] > 0.0f) << e);
    p.both = sides && p.sends ? both_sides(spread) : 0.0f;
    if (sides)
        pan_sides(&p, pan, spread);
    else
        pan_mono(pan, &p.left, &p.right);
    return p;
}

/* The place between two that a knob moves it from and to: the same but for how much each side and each effect gets. */
static struct place place_between(const struct place *from, const struct place *to, float way)
{
    struct place p = *to;
    uint32_t k;
    p.left = blend(from->left, to->left, way), p.right = blend(from->right, to->right, way);
    p.both = blend(from->both, to->both, way);
    for (k = 0; k < 2u; k++)
        p.own[k] = blend(from->own[k], to->own[k], way), p.other[k] = blend(from->other[k], to->other[k], way);
    for (k = 0; k < SENDS; k++)
        p.send[k] = blend(from->send[k], to->send[k], way);
    return p;
}

static int same_place(const struct place *a, const struct place *b)
{
    uint32_t e;
    for (e = 0; e < SENDS; e++)
        if (a->send[e] != b->send[e])
            return 0;
    return a->orbit == b->orbit && a->both == b->both && a->left == b->left && a->right == b->right && a->own[0] == b->own[0] && a->own[1] == b->own[1] &&
           a->other[0] == b->other[0] && a->other[1] == b->other[1];
}

/* --------------------------------------------------------- audio interrupt --- */
/* What a way into the mix costs: once for the notes that share it. ducked: its orbit is turned down, or can be. */
static inline uint32_t way_cost(const struct place *p, int wide, int ducked)
{
    return (wide ? COST_MIX_WIDE : COST_MIX) + (p->sends ? sends_cost(p->sends) : 0u) + (ducked ? COST_DUCK : 0u);
}

/* and in this block */
static uint32_t way_costs(const struct place *p, int wide) { return way_cost(p, wide, duck_of(p->orbit) != 0); }

static void mix_fill(struct mix_filled *f, uint8_t *has, uint32_t from, uint32_t to)
{
    int any = f->has_mono || f->has_sides;
    f->from = (uint16_t)(any && f->from < from ? f->from : from);
    f->to = (uint16_t)(any && f->to > to ? f->to : to);
    *has = 1;
}

/* n frames of a note into the bus, from frame `at` on: x alone in mono, else its left side and y its right one. wide: how
 * stereo it is at the first, and widen by a frame. On its way between mono and stereo it goes into the mix by itself. */
static void mix_note(struct desk *d, const struct place *p, const float *x, const float *y, const float *levels, uint32_t at,
                     uint32_t n, float wide, float widen)
{
    struct mix_bus *b = &d->mix;
    uint32_t k, e;
    if (!y) {
        mix_fill(&b->filled, &b->filled.has_mono, at, at + n);
        spend_once(d, at, n, SHARED_MONO, way_costs(p, 0));
        for (k = 0; k < n; k++)
            b->mono[at + k] += x[k] * levels[k];
    } else if (wide == 1.0f && widen == 0.0f) {
        mix_fill(&b->filled, &b->filled.has_sides, at, at + n);
        spend_once(d, at, n, SHARED_SIDES, way_costs(p, 1));
        for (k = 0; k < n; k++)
            b->sides[0][at + k] += x[k] * levels[k], b->sides[1][at + k] += y[k] * levels[k];
    } else {
        spend(d, at, n, way_costs(p, 1));
        if (duck_levels(p->orbit, at, n, d->duck)) {
            for (k = 0; k < n; k++)
                d->duck[k] *= levels[k];
            levels = d->duck;
        }
        for (k = 0; k < n; k++) {        /* (also between their levels) */
            float l = x[k] * levels[k], r = y[k] * levels[k], w = wide + widen * (float)k;
            d->left[at + k] += l * (p->left + (p->own[0] - p->left) * w) + r * p->other[0] * w;
            d->right[at + k] += r * (p->right + (p->own[1] - p->right) * w) + l * p->other[1] * w;
        }
        for (e = 0; e < SENDS && p->sends; e++)
            for (k = 0; k < n; k++)
                d->sends[e][at + k] += (x[k] + y[k]) * levels[k] * p->send[e] *
                                      (0.5f + (p->both - 0.5f) * (wide + widen * (float)k));
    }
}

/* What of `in` a knob moves from one level to another, frames `at` to `to` of the block */
INNER_LOOP void add_moving(float *restrict out, const float *restrict in, float from, float goal, uint32_t at, uint32_t to)
{
    uint32_t i;
    for (i = at; i < to; i++)
        out[i] += in[i] * (from + (goal - from) * move_way[i]);
}

/* What mix_out() does once the orbit is turned down, for a note that a knob moves from the place `was` to `p`: it has the bus for
 * itself (together_with in notes.c). */
static void mix_moves(struct desk *d, const struct place *was, const struct place *p, float *left, float *right)
{
    struct mix_bus *b = &d->mix;
    uint32_t e, at = b->filled.from, to = b->filled.to;
    if (b->filled.has_mono) {
        add_moving(left, b->mono, was->left, p->left, at, to);
        add_moving(right, b->mono, was->right, p->right, at, to);
    }
    if (b->filled.has_sides) {
        add_moving(left, b->sides[0], was->own[0], p->own[0], at, to);
        add_moving(left, b->sides[1], was->other[0], p->other[0], at, to);
        add_moving(right, b->sides[1], was->own[1], p->own[1], at, to);
        add_moving(right, b->sides[0], was->other[1], p->other[1], at, to);
    }
    for (e = 0; e < SENDS && p->sends; e++) {
        if (b->filled.has_mono)
            add_moving(d->sends[e], b->mono, was->send[e], p->send[e], at, to);
        if (b->filled.has_sides) {
            add_moving(d->sends[e], b->sides[0], was->send[e] * was->both, p->send[e] * p->both, at, to);
            add_moving(d->sends[e], b->sides[1], was->send[e] * was->both, p->send[e] * p->both, at, to);
        }
    }
}

/* the bus to its place, in left and right and in what the effects get, as its orbit is turned down, and empty again. was: where it
 * is at the first frame of the block, if a knob moves it, or 0 */
static void mix_out(struct desk *d, const struct place *was, const struct place *p, float *left, float *right)
{
    struct mix_bus *b = &d->mix;
    uint32_t i, e, from = b->filled.from, to = b->filled.to;
    int has_mono = b->filled.has_mono, has_sides = b->filled.has_sides;
    if ((has_mono || has_sides) && duck_levels(p->orbit, from, to - from, d->duck)) {
        for (i = from; has_mono && i < to; i++)
            b->mono[i] *= d->duck[i - from];
        for (i = from; has_sides && i < to; i++)
            b->sides[0][i] *= d->duck[i - from], b->sides[1][i] *= d->duck[i - from];
    }
    if (was)
        mix_moves(d, was, p, left, right);
    for (e = 0; !was && e < SENDS && p->sends; e++) {
        float *out = d->sends[e], send = p->send[e], both = send * p->both;
        for (i = from; has_mono && i < to; i++)
            out[i] += b->mono[i] * send;
        for (i = from; has_sides && i < to; i++)
            out[i] += (b->sides[0][i] + b->sides[1][i]) * both;
    }
    for (i = from; !was && has_mono && i < to; i++) {
        left[i] += b->mono[i] * p->left;
        right[i] += b->mono[i] * p->right;
    }
    for (i = from; has_mono && i < to; i++)
        b->mono[i] = 0.0f;
    for (i = from; !was && has_sides && i < to; i++) {
        float l = b->sides[0][i], r = b->sides[1][i];
        left[i] += l * p->own[0] + r * p->other[0];
        right[i] += r * p->own[1] + l * p->other[1];
    }
    for (i = from; has_sides && i < to; i++)
        b->sides[0][i] = b->sides[1][i] = 0.0f;
    b->filled.has_mono = b->filled.has_sides = 0;
    spend_again(d, SHARED_MONO | SHARED_SIDES);
}
