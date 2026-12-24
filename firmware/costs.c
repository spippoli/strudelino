/* SPDX-License-Identifier: GPL-3.0-or-later */
/* What everything that sounds costs the processor, for the one budget that all the Parts share (docs/adr/0002). The simulator
 * says nothing about the FM-1's load: these are the numbers to correct when it is measured there.
 *
 * In hundredths of a percent of one core, for as long as a block lasts. MEASURED: on the FM-1, in the prototypes of
 * https://github.com/spippoli/strudelino/issues/8 (voices) and https://github.com/spippoli/strudelino/issues/30 (the rest),
 * whose loops do the same work as ours. ESTIMATED: worked out from those, or from what the code does. A voice there was
 * measured whole, 5.8 with a sawtooth and the default low-pass, so VOICE and LOWPASS share out one measure: only their sum is
 * certain. Other MEASURED ones, as LADDER and SIDES, are the difference between two measures. What the budget itself takes to
 * plan a note was never measured, and is not here.
 *
 * Included by app.c, after fuzz.c. */

#define COSTS(X) \
    X(FIXED, 810, MEASURED)       /* nothing playing, screen and USB on: 15.9 without the sends, delay, reverb and limiter */ \
    X(SECOND, 40, ESTIMATED)      /* on each core while both render: the hand-over, the copies kept of its voices, the adding up */ \
    X(KEYS, 100, ESTIMATED)       /* the keys' own sawtooth, which always runs */ \
    X(VOICE, 100, ESTIMATED)      /* a voice whatever it plays: its envelope, its level, its drift */ \
    X(SAWTOOTH, 100, MEASURED)    /* and each one of a supersaw */ \
    X(TRIANGLE, 150, ESTIMATED) \
    X(PULSE, 200, MEASURED)       /* two sawtooths; the square too */ \
    X(SINE, 100, ESTIMATED) \
    X(WHITE, 50, ESTIMATED) \
    X(PINK, 150, ESTIMATED) \
    X(BROWN, 60, ESTIMATED) \
    X(SIDES, 190, MEASURED)       /* a supersaw's second side, without its filters */ \
    X(SLIDE, 60, ESTIMATED)       /* penv: the pitch's shorter lines */ \
    X(VIBRATO, 60, ESTIMATED)     /* vib: the same, and a sine */ \
    X(SLID_WAVE, 20, ESTIMATED)   /* and with either, each sawtooth's own */ \
    X(LOWPASS, 380, MEASURED)     /* on each side, as all the filters and the distortion; its older clip costs the same */ \
    X(LADDER, 440, MEASURED) \
    X(LOWPASS_ENV, 30, ESTIMATED) /* lpenv */ \
    X(HIGHPASS, 110, MEASURED) \
    X(BANDPASS, 110, MEASURED) \
    X(DISTORT, 110, MEASURED) \
    X(FUZZ, 440, MEASURED)        /* on a whole Part, once */ \
    X(TWICE, 160, ESTIMATED)      /* to twice the rate and back, for each low-pass, distortion and fuzz */ \
    X(CLIP, 60, ESTIMATED)        /* what the averaged clip adds to the measured one. A low-pass has two */ \
    X(MIX, 90, MEASURED)          /* level and pan into the mix: once for the notes of a Part with the same pan */ \
    X(MIX_WIDE, 130, MEASURED)    /* the same in stereo */

enum {
#define X(name, cost, from) COST_##name = cost,
    COSTS(X)
#undef X
};

#define CEILING 7500u                    /* the most that all of it may cost: 75 % of a core, on each core */
#define COST_ALWAYS ((uint32_t)COST_FIXED + COST_KEYS)
#define COST_WHOLE_FUZZ ((uint32_t)COST_FUZZ + COST_TWICE + COST_CLIP)

/* The cheapest voice, that shares its mix, and the dearest with its own. */
#define COST_LEAST ((uint32_t)COST_VOICE + COST_WHITE)
#define COST_MOST ((uint32_t)COST_VOICE + SAWS * (COST_SAWTOOTH + COST_SLID_WAVE) + COST_SIDES + COST_SLIDE + COST_VIBRATO + \
                   COST_LOWPASS_ENV + 2u * (COST_LADDER + COST_HIGHPASS + COST_BANDPASS + COST_DISTORT + 2u * COST_TWICE + \
                   3u * COST_CLIP) + COST_MIX_WIDE)

static const uint16_t wave_cost[WAVES] = {
    [W_SAWTOOTH] = COST_SAWTOOTH, [W_SUPERSAW] = COST_SAWTOOTH, [W_TRIANGLE] = COST_TRIANGLE, [W_SQUARE] = COST_PULSE,
    [W_PULSE] = COST_PULSE, [W_SINE] = COST_SINE, [W_WHITE] = COST_WHITE, [W_PINK] = COST_PINK, [W_BROWN] = COST_BROWN,
};

/* A voice's cost without its way into the mix or the fuzz, which it may share. wide: in stereo. For the main loop. */
static uint32_t voice_cost(uint8_t wave, uint32_t saws, const struct slide *slide, const struct lowpass_note *low,
                           const struct highband_note *high, const struct distort_note *dirt, int wide)
{
    uint32_t cost = COST_VOICE, waves = wave == W_SUPERSAW ? saws : 1u, side = 0;
    cost += waves * wave_cost[wave];
    if (slide->on) {
        cost += waves * COST_SLID_WAVE;
        cost += slide->env != 0.0f ? COST_SLIDE : 0u;
        cost += slide->depth > 0.0f ? COST_VIBRATO : 0u;
    }
    if (low->on) {
        side += (low->ladder ? COST_LADDER : COST_LOWPASS) + COST_TWICE + (low->old ? 0u : 2u * COST_CLIP);
        cost += low->env != 0.0f ? COST_LOWPASS_ENV : 0u;
    }
    side += high->high ? COST_HIGHPASS : 0u;
    side += high->band ? COST_BANDPASS : 0u;
    side += dirt->on ? COST_DISTORT + COST_TWICE + COST_CLIP : 0u;
    return cost + (wide ? COST_SIDES + 2u * side : side);
}
