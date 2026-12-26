/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The low-passes and distortions that the voices use, one for each side of a sound, and the drums. They are the largest part of a voice's state, and
 * the budget lets far fewer sound than there are voices: so a voice takes them when it begins, and they are free again when it
 * has ended. If none is left, which takes many very short notes, the new note waits for the next block (begin_notes in notes.c).
 *
 * Nobody gives them back: those in use are the ones of the voices that sound, so none can be lost.
 *
 * Included by app.c, after costs.c. */

#define LOWPASSES 36u
#define DISTORTS 48u
#define HITS 16u                         /* the eleven drums, and those that fade out under a new hit */
#define NO_SIDE 0xFFu

/* What sounds at any one frame always has room, so a note never waits for held ones: a supersaw has two of each, also in mono, on
 * both cores. In one block a voice can end and another begin, which takes more. */
#define MOST_SIDES(cost) (2u * 2u * CEILING / ((uint32_t)COST_VOICE + COST_SAWTOOTH + (cost)))
#if !BENCH                               /* (there the costs can change) */
_Static_assert(MOST_SIDES(COST_LOWPASS + COST_TWICE) <= LOWPASSES, "low-passes for all that the budget lets sound");
_Static_assert(MOST_SIDES(COST_DISTORT + COST_TWICE + COST_CLIP) <= DISTORTS, "and distortions");
#endif

PLAT_POOL static struct lowpass lowpasses[LOWPASSES];   /* the audio interrupt's own, each its voice's core's */
PLAT_POOL static struct distort_side distorts[DISTORTS];
PLAT_POOL static struct drum hits[HITS];

struct sides { uint8_t lowpass[2], distort[2], hit; };  /* a voice's, by number, the left or only one first. NO_SIDE: none */
struct sides_used { uint8_t lowpass[LOWPASSES], distort[DISTORTS], hit[HITS]; };

static const struct sides no_sides = {{NO_SIDE, NO_SIDE}, {NO_SIDE, NO_SIDE}, NO_SIDE};

static void sides_seen(struct sides_used *u, const struct sides *s)   /* a voice that sounds has these */
{
    uint32_t i;
    for (i = 0; i < 2u; i++) {
        if (s->lowpass[i] != NO_SIDE)
            u->lowpass[s->lowpass[i]] = 1;
        if (s->distort[i] != NO_SIDE)
            u->distort[s->distort[i]] = 1;
    }
    if (s->hit != NO_SIDE)
        u->hit[s->hit] = 1;
}

static int sides_of(uint8_t *used, uint32_t all, uint8_t *mine, uint32_t n)
{
    uint32_t k, got = 0;
    for (k = 0; k < all && got < n; k++)
        if (!used[k])
            mine[got++] = (uint8_t)k;
    return got == n;
}

/* So many of each for a voice that begins, not yet started. 0: there are not enough, and it has none. */
static int sides_take(struct sides_used *u, struct sides *s, uint32_t low, uint32_t dirt, uint32_t hit)
{
    *s = no_sides;
    if (!sides_of(u->lowpass, LOWPASSES, s->lowpass, low) || !sides_of(u->distort, DISTORTS, s->distort, dirt) ||
        !sides_of(u->hit, HITS, &s->hit, hit)) {
        *s = no_sides;
        return 0;
    }
    sides_seen(u, s);
    return 1;
}
