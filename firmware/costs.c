/* SPDX-License-Identifier: GPL-3.0-or-later */
/* What everything that sounds costs the processor, for the one budget that all the Parts share (docs/adr/0002).
 *
 * In hundredths of a percent of one core, for as long as a block lasts. MEASURED: by bench/load.py on an FM-1 with this
 * firmware, on 2026-12-26 (https://github.com/spippoli/strudelino/issues/134), rounded. It measures the low-passes, the
 * distortion, the fuzz and the drums whole, with TWICE, CLIP, HIT and ONCE in them: only those sums are certain, and how they are
 * shared out is ESTIMATED. Some rows stay above what the last measure gave: REVERB 860, FUZZ 700, DISTORT 155, HIT_DISTORT 95,
 * FOLLOW 20. One stays below: SECOND 220 to 270. With that the Reference page's techno stab would lose held notes, and no block of the dense
 * songs needs it. With the firmware of stage 5, on 2026-12-27 (https://github.com/spippoli/strudelino/issues/176), more stay below: FOLLOW 55,
 * DELAY_MOVE 145, REVERB 950, CLAP 325, SECOND 245. With them a filtered supersaw chord would lose a note, and again no block was late without.
 *
 * What the budget itself takes to make room for new notes is not here: it comes in bursts, when many start together.
 *
 * Included by app.c, after fuzz.c. */

#define COSTS(X) \
    X(FIXED, 95, MEASURED)        /* on the first core, after the voices, with what interrupts it: the screen and USB */ \
    X(SECOND, 195, ESTIMATED)     /* on each core while both render: the hand-over, the copies kept, the adding up, and what they slow each other down: what was left over with 13 filtered voices */ \
    X(BEFORE, 150, ESTIMATED)     /* before the voices, and the second core waits for it: the front panel, the budget at rest. It was 250, MEASURED, with a sawtooth of the keys' own that is gone: a cautious guess of what that took */ \
    X(LIMITER, 45, MEASURED)      /* on the first core, after all the rest */ \
    X(VOICE, 85, MEASURED)        /* a voice whatever it plays: its envelope, its level, its drift */ \
    X(SAWTOOTH, 150, MEASURED)    /* and each one of a supersaw */ \
    X(TRIANGLE, 190, MEASURED) \
    X(PULSE, 270, MEASURED)       /* two sawtooths; the square too */ \
    X(SINE, 100, MEASURED) \
    X(FM, 295, MEASURED)          /* two sines, and the envelope of the one that moves the other */ \
    X(WHITE, 30, MEASURED) \
    X(PINK, 200, MEASURED) \
    X(BROWN, 40, MEASURED) \
    X(KICK, 360, MEASURED)        /* bd and the toms: a whole voice, as each drum */ \
    X(SNARE, 545, MEASURED)       /* sd and rim */ \
    X(CLAP, 310, MEASURED)        /* cp */ \
    X(METAL, 280, MEASURED)       /* hh, oh, cr and rd */ \
    X(HIT, 40, ESTIMATED)         /* and of every one, the envelope of decay and clip */ \
    X(ONCE, 80, ESTIMATED)        /* back from twice the rate: not the metal ones */ \
    X(HIT_HIGHPASS, 65, MEASURED) /* hpf on a drum, at its own rate: twice this for those at 2x, as the next */ \
    X(HIT_DISTORT, 110, MEASURED) /* and distort */ \
    X(DRUMS, 200, MEASURED)       /* the drum Part's saturation, on both sides */ \
    X(SIDES, 65, MEASURED)        /* a supersaw's second side, without its filters: the same for any unison */ \
    X(SLIDE, 45, MEASURED)        /* penv: the pitch's shorter lines */ \
    X(VIBRATO, 10, MEASURED)      /* vib: the same, and a sine */ \
    X(SLID_WAVE, 60, MEASURED)    /* and with either, each sawtooth's own */ \
    X(LOWPASS, 425, MEASURED)     /* on each side, as all the filters and the distortion */ \
    X(LADDER, 435, MEASURED) \
    X(LOWPASS_ENV, 10, MEASURED)  /* lpenv */ \
    X(HIGHPASS, 70, MEASURED) \
    X(BANDPASS, 60, MEASURED) \
    X(DISTORT, 170, MEASURED) \
    X(FUZZ, 710, MEASURED)        /* on a whole Part, once */ \
    X(FUZZ_BOTH, 165, MEASURED)   /* and more for each on two cores: both desks go into it, and they slow each other down */ \
    X(TWICE, 160, ESTIMATED)      /* to twice the rate and back, for each low-pass, distortion and fuzz */ \
    X(CLIP, 60, ESTIMATED)        /* what the averaged clip adds to the measured one. A low-pass has two */ \
    X(MIX, 60, MEASURED)          /* level and pan into the mix: once for the notes of a Part with the same pan */ \
    X(MIX_WIDE, 80, MEASURED)     /* the same in stereo */ \
    X(SEND, 45, MEASURED)         /* what those notes, or a Part's fuzz, send to an effect */ \
    X(FOLLOW, 30, MEASURED)       /* a note that a knob can move, whether it moves or not: what goes from one sound to the other while it does */ \
    X(DUCK, 35, MEASURED)         /* an orbit that is turned down, for each way into the mix of its notes, and for a fuzz: the budget always counts it */ \
    X(DELAY, 275, MEASURED)       /* while it runs */ \
    X(DELAY_MOVE, 130, MEASURED)  /* its second place while it goes over to a new time: the budget always counts it */ \
    X(REVERB, 910, MEASURED)      /* while it runs */

#if BENCH
/* The package for the checks on the FM-1 can change them (bench.c): F0 7D 43 WHICH HIGH LOW F7, in the order of the table, or with
 * WHICH 0 none and with 127 all as they are here. The answer is F0 7D 43 and all of them, HIGH LOW each. */
#define X(name, cost, from) static uint16_t COST_##name = cost;
COSTS(X)
#undef X

static int costs_frame(const uint8_t *p, uint32_t n)       /* main loop, as bench_frame() */
{
#define X(name, cost, from) &COST_##name,
    static uint16_t *const all[] = {COSTS(X)};
#undef X
#define X(name, cost, from) cost,
    static const uint16_t firsts[] = {COSTS(X)};
#undef X
    uint8_t f[4u + 2u * (sizeof all / sizeof all[0])] = {0xF0u, 0x7Du, 0x43u};
    uint32_t k, length = 3;
    if (n != 5u || p[0] != 0x7Du || p[1] != 0x43u)
        return 0;
    if (p[2] >= 1u && p[2] <= sizeof all / sizeof all[0])
        *all[p[2] - 1u] = (uint16_t)(p[3] << 7 | p[4]);
    for (k = 0; k < sizeof all / sizeof all[0]; k++) {
        if (p[2] == 127u)
            *all[k] = firsts[k];
        f[length++] = (uint8_t)(*all[k] >> 7 & 127u), f[length++] = (uint8_t)(*all[k] & 127u);
    }
    f[length++] = 0xF7u;
    (void)plat_sysex_send(f, length);
    return 1;
}
#else
enum {
#define X(name, cost, from) COST_##name = cost,
    COSTS(X)
#undef X
};
#endif

#define CEILING 7500u                    /* the most that all of it may cost: 75 % of a core, on each core */
#define COST_ALWAYS ((uint32_t)COST_FIXED + COST_BEFORE + COST_LIMITER)
#define COST_FUZZ_ALONE ((uint32_t)COST_FUZZ + COST_TWICE + COST_CLIP)
#define COST_WHOLE_FUZZ (COST_FUZZ_ALONE + (cores == 2u ? COST_FUZZ_BOTH : 0u))   /* as it is rendered now */
static volatile uint8_t cores;           /* (cores.c) */

static uint32_t effect_cost(uint32_t e) { return e == S_DELAY ? (uint32_t)COST_DELAY + COST_DELAY_MOVE : COST_REVERB; }
#define COST_EFFECTS ((uint32_t)COST_DELAY + COST_DELAY_MOVE + COST_REVERB)   /* all of them, on one core */

static uint32_t sends_cost(uint32_t mask)
{
    uint32_t e, cost = 0;
    for (e = 0; e < SENDS; e++)
        cost += mask >> e & 1u ? COST_SEND : 0u;
    return cost;
}

/* The last things that two cores share out: the fuzzes that no effect waits for, as they send nothing, the effects, and the drum
 * Part's saturation, which stays on the first. The least that the core with more of them can have: neither waits long for the
 * other. fuzz: what each of the `dry` ones costs. */
static uint32_t last_cost(uint32_t dry, uint32_t fuzz, uint32_t drums, const uint32_t *effect)
{
    uint32_t best = 0xFFFFFFFFu, mine, mask, e;
    for (mine = 0; mine <= dry; mine++)
        for (mask = 0; mask < 1u << SENDS; mask++) {
            uint32_t one = drums + (dry - mine) * fuzz, two = mine * fuzz;
            for (e = 0; e < SENDS; e++)
                *(mask >> e & 1u ? &two : &one) += effect[e];
            one = one > two ? one : two;
            best = one < best ? one : best;
        }
    return best;
}

/* How many of the dry fuzzes go with the ones that send, before the rest: one, when else a core would do nothing meanwhile. All of
 * them if nothing comes after. */
static uint32_t dry_before(uint32_t wet, uint32_t dry, uint32_t effects, int drums)
{
    return !effects && !drums ? dry : (wet & 1u) && dry ? 1u : 0u;
}

/* What a core does after the voices, or waits for: `wet` fuzzes that send, `dry` ones that do not, the effects of a mask and the
 * drum Part. out: what the dearest fuzz costs after it, its sends and its duck. */
static uint32_t after_voices(uint32_t wet, uint32_t dry, uint32_t out, uint32_t effects, int drums, int two)
{
    uint32_t e, before, effect[SENDS], all = 0;
    for (e = 0; e < SENDS; e++)
        all += effect[e] = effects >> e & 1u ? effect_cost(e) : 0u;
    if (!two)
        return (wet + dry) * (COST_WHOLE_FUZZ + out) + all + (drums ? COST_DRUMS : 0u);
    before = dry_before(wet, dry, effects, drums);
    return (wet + before + 1u) / 2u * (COST_WHOLE_FUZZ + out) +
           last_cost(dry - before, COST_WHOLE_FUZZ + COST_DUCK, drums ? COST_DRUMS : 0u, effect);
}

/* the dearest voice, with its own way into the mix */
#define COST_MOST ((uint32_t)COST_VOICE + SAWS * (COST_SAWTOOTH + COST_SLID_WAVE) + COST_SIDES + COST_SLIDE + COST_VIBRATO + \
                   COST_LOWPASS_ENV + 2u * (COST_LADDER + COST_HIGHPASS + COST_BANDPASS + COST_DISTORT + 2u * COST_TWICE + \
                   3u * COST_CLIP) + COST_FOLLOW + COST_MIX_WIDE + SENDS * COST_SEND + COST_DUCK)

static uint32_t wave_cost(uint8_t wave)
{
    switch (wave) {
    case W_TRIANGLE: return COST_TRIANGLE;
    case W_SQUARE: case W_PULSE: return COST_PULSE;
    case W_SINE: return COST_SINE;
    case W_FM: return COST_FM;
    case W_WHITE: return COST_WHITE;
    case W_PINK: return COST_PINK;
    case W_BROWN: return COST_BROWN;
    default: return COST_SAWTOOTH;       /* and each one of a supersaw */
    }
}

static uint32_t drum_cost(uint8_t wave, int high, int dirt)   /* a hit's, without its way into the mix */
{
    const uint16_t models[] = {[D_KICK] = COST_KICK, [D_SNARE] = COST_SNARE, [D_CLAP] = COST_CLAP, [D_METAL] = COST_METAL};
    const struct drum_sound *s = drum_of(wave);
    return models[s->model] + COST_HIT + (drum_rate(s) == 2u ? COST_ONCE : 0u) +
           drum_rate(s) * ((high ? COST_HIT_HIGHPASS : 0u) + (dirt ? COST_HIT_DISTORT : 0u));
}

/* A voice's cost without its way into the mix or the fuzz, which it may share. wide: in stereo. For the main loop. */
static uint32_t voice_cost(uint8_t wave, uint32_t saws, const struct slide *slide, const struct lowpass_note *low,
                           const struct highband_note *high, const struct distort_note *dirt, int wide)
{
    uint32_t cost = COST_VOICE, waves = wave == W_SUPERSAW ? saws : 1u, side = 0;
    cost += waves * wave_cost(wave);
    if (slide->on) {
        cost += waves * COST_SLID_WAVE;
        cost += slide->env_on ? COST_SLIDE : 0u;
        cost += slide->vib_on ? COST_VIBRATO : 0u;
    }
    if (low->on) {
        side += (low->ladder ? COST_LADDER : COST_LOWPASS) + COST_TWICE + (low->old ? 0u : 2u * COST_CLIP);
        cost += low->env_on ? COST_LOWPASS_ENV : 0u;
    }
    side += high->high ? COST_HIGHPASS : 0u;
    side += high->band ? COST_BANDPASS : 0u;
    side += dirt->on ? (uint32_t)COST_DISTORT + COST_TWICE + COST_CLIP : 0u;
    return cost + (wide ? COST_SIDES + 2u * side : side);
}
