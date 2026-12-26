/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Timed notes (protocol/protocol.md, section 7; docs/adr/0005): the waiting room, where the main loop leaves the notes
 * of the Library's bundles, and the voices, which the audio interrupt starts at the sample of each note's time. Every
 * note has its own oscillator (oscillators.c), filters (lowpass.c, highband.c), envelope and level (controls.c). Those of a
 * Part go to their place in the mix together (mix.c), as their orbit is turned down (duck.c), or into its fuzz (fuzz.c). All Parts share one budget, counted by
 * cost (costs.c), on each core (cores.c): a note that does not fit takes the voices of others. Included by app.c, after link.c,
 * whose clock24 it shares.
 *
 * The waiting room has no lock. A slot with `full` 0 belongs to the main loop, which fills it, then sets `full`; one with
 * `full` 1 belongs to the audio interrupt, which reads it, then clears `full`. The audio interrupt never waits for the
 * main loop, and on the FM-1 the main loop never runs inside it. */

#define WAITING_ROOM 64u                 /* timed records waiting for their time: at least 64 (protocol.md, section 10) */
#define VOICES 48u                       /* more than the budget lets sound at once, so that the others can fade meanwhile */
#define CLOCK_PER_FRAME ((float)PLAT_TICKS_PER_US * 1000000.0f / AUDIO_RATE)   /* clock24 counts in one frame */
#define MOST_SOUNDING 44u                /* of them. The budget has room for more of the cheapest */
#define SHORTEST 0.001f                  /* s: no part of an envelope is shorter, so that none clicks */
#define FADE 128u                        /* frames, 3 ms: how a voice ends when another note takes it, or on a panic */
#define SNAP_CLOCK (20u * 1000u * PLAT_TICKS_PER_US)   /* a block this far from where it was expected: start again */
#define LOCKING_BLOCKS 64u               /* the first blocks follow clock24 fast, the rest slowly: an even timeline */

/* what a note, or a settings record, wants of the effects of the whole Device */
struct effects_note {
    struct delay_note delay;
    float roomsize;                      /* below 0 for that as it is */
    uint8_t size_binding;                /* as those of the delay */
};

#define NO_NOTE 0xFFu
#define KEY_HOLD 20000.0f                /* s: how long the note of a key lasts, until that goes up */
#define NO_MOVE 0xFFu

/* what a voice needs of its note, worked out by the main loop */
struct sound {
    uint8_t part, wave;
    uint8_t from;                        /* what it was made from, for when a knob moves it (knobs.c), or NO_NOTE */
    uint8_t alone;                       /* a knob can move its place: it never shares its way into the mix */
    uint8_t wide;                        /* in stereo by itself, or a knob can make it so */
    uint8_t saws;                        /* a supersaw's */
    float step;                          /* phase a frame (pitch) */
    float width;                         /* a pulse's, as a part of its cycle */
    struct osc_note osc;
    float level;                         /* the wave's, gain and postgain */
    struct place place;
    float loud;                          /* about how loud it is at its full envelope (rms) */
    uint16_t cost[2];                    /* its voice's in mono and in stereo, without what it shares: */
    uint16_t way[2];                     /* its way into the mix, whose orbit can be turned down at any time */
    float attack, decay, release;        /* frames */
    float sustain;                       /* level, 0..1 */
    uint16_t key;                        /* whose it is: the key's number + 1, and 256 times its press (front.c). 0: a pattern's */
    uint32_t hold;                       /* frames from the start to the release. A key's is known when the key goes up */
    struct lowpass_note lowpass;
    struct highband_note highband;
    struct distort_note distort;
    struct fuzz_note fuzz;               /* what its Part takes from it, */
    float into, into_wide;               /* and its own level into the fuzz: in mono, and of each side in stereo */
    struct effects_note effects;         /* what those it sends to take from it */
};

enum { A_NOTE, A_SETTING, A_DUCK };
struct waiting {
    volatile uint8_t full;
    uint8_t generation;                  /* the release count when it came: an older one is forgotten */
    uint8_t at_once;                     /* late: the next block's first frame */
    uint8_t kind;                        /* A_NOTE, or another record: */
    uint32_t clock;                      /* clock24 at which it starts */
    uint32_t number;                     /* the order the notes came in */
    union {
        struct sound sound;
        struct effects_note settings;
        struct duck_note duck;
    };
};
static struct waiting room[WAITING_ROOM];
static volatile uint8_t generation;      /* counts release records: the main loop's, read by the audio interrupt */
static volatile uint8_t panics;          /* counts app_panic, in the same way */

enum { V_FREE, V_ATTACK, V_DECAY, V_SUSTAIN, V_RELEASE };
struct voice {
    uint8_t stage;
    uint8_t ahead;                       /* it starts in a later block, or in this one, not yet begun */
    uint8_t cutting;                     /* from frame `cut` of this block on, `fade` goes to 0 and the voice ends */
    uint8_t core;                        /* which one renders it, 0 or 1 */
    uint8_t moving;                      /* in this block a knob moves it from the sound in this one of `moves` to its own, or NO_MOVE */
    uint8_t together;                    /* the same number: the same Part and place, mixed as one */
    uint32_t delay;                      /* frames before it starts, from this block's first */
    uint32_t soonest;                    /* and the least that the timeline can make of them: what it takes fades until then */
    uint32_t clock;                      /* clock24 at which its note starts */
    uint8_t moved;                       /* it does not start by that: the note came late, or a voice still fades */
    uint32_t cut;
    uint32_t held;                       /* frames since it started */
    uint32_t serial;                     /* the order it started in: the oldest is taken first */
    float env, fade;
    float from, slope, to, at, length;   /* the line that env follows in this stage: at counts its frames */
    struct oscillator osc;
    struct sides sides;                  /* its low-passes and distortions */
    struct highband highband, highband_right;   /* (the second, of a stereo sound only) */
    uint8_t two_sides;                   /* the second ones are in use, of all of them */
    struct sound sound;                  /* last: rendering changes only what is before it (keep_voice) */
};
PLAT_POOL static struct voice voices[VOICES];   /* the audio interrupt's own, as everything below */

/* What a knob has made of a note, from the main loop to the audio interrupt (knobs.c), which then keeps here what the voice was, for as
 * long as the block that takes it from there. */
enum { M_FREE, M_READY, M_MOVING };
#define MOVES 16u                        /* notes that a knob can move in one block: more take the next ones */
PLAT_POOL static struct moved { volatile uint8_t state; struct sound sound; } moves[MOVES];
static uint32_t serial;
static uint8_t generation_seen, panics_seen;
static uint32_t block_clock;             /* clock24 at the start of this block, as the timeline has it */
static float block_frac;                 /* and the fraction of a count */
static uint32_t blocks_locked;           /* 0: no timeline yet */

/* ------------------------------------------------------------- main loop --- */
static float frames_of(float seconds) { return fm_maxf(seconds, SHORTEST) * AUDIO_RATE; }

/* A sound that is in stereo by itself. One without spread has equal sides: it is computed once, and costs half. */
static int goes_wide(const struct sound *s) { return s->wide; }

/* The note into its Part's fuzz, at `level`; pan and postgain then belong to the Part, after the fuzz. The fuzz is mono: a
 * stereo sound goes in as loud as it is in mono. */
static void place_in_part(struct sound *s, const struct controls *c, float level, const float *send)
{
    float left, right, both = c->postgain * NOTE_LEVEL;
    pan_mono(c->pan, &left, &right);
    fuzz_note(&s->fuzz, c->fuzz, left * both, right * both, both, send);
    s->fuzz.turns = FOLLOWS(c, fuzz);
    s->into = level * FUZZ_IN;
    s->into_wide = goes_wide(s) ? s->into * both_sides(s->osc.spread) : 0.0f;
}

static struct effects_note effects_note(const struct controls *c)
{
    struct effects_note n = {delay_note(c->delaytime, c->delayfeedback), c->roomsize, NO_BINDING};
    n.delay.time_binding = c->binding[CTL_delaytime], n.delay.feedback_binding = c->binding[CTL_delayfeedback];
    n.size_binding = c->binding[CTL_roomsize];
    return n;
}

static uint32_t may_send(const struct controls *c)   /* a mask */
{
    return (FOLLOWS(c, delay) ? 1u << S_DELAY : 0u) | (FOLLOWS(c, room) ? 1u << S_ROOM : 0u);
}

#define DECAY 0.05f                      /* s: a note's of the Synth, when it does not say it. A drum's is then the whole hit */

/* A drum hit: its envelope is that of a sample in Strudel. It is there at once, so that its attack stays sharp; `decay` takes it to
 * nothing in a straight line; and it ends after `duration`, if there is one, or by itself. */
static void drum_note(struct sound *s, const struct controls *c, uint8_t wave, float duration)
{
    const float send[SENDS] = {[S_DELAY] = c->delay, [S_ROOM] = c->room};
    const struct drum_sound *drum;
    float length;
    wave = drum_wave(wave, (uint32_t)c->kit);
    drum = drum_of(wave), length = drum_length(drum);
    *s = (struct sound){.wave = wave, .step = 440.0f / AUDIO_RATE, .release = frames_of(0.01f)};
    s->hold = (uint32_t)((duration > 0.0f ? fm_minf(duration, length) : length) * AUDIO_RATE + 0.5f);
    s->decay = c->decay >= 0.0f ? frames_of(c->decay) : 0.0f;
    s->highband.high = c->hpf > 0.0f || FOLLOWS(c, hpf);
    if (s->highband.high)                /* (at its own rate, and without hpq) */
        s->highband.high_at = two_poles(fm_maxf(c->hpf, 20.0f), fm_db2lin(-1.0f), AUDIO_RATE * (float)drum_rate(drum));
    drum_distort(&s->distort, c, drum);
    s->level = (s->distort.on ? 1.0f : c->gain) * c->postgain * DRUM_UNIT;   /* (the distortion has applied the gain) */
    s->loud = 0.75f * c->gain * c->postgain * drum->level;   /* (about, beside a note of the Synth) */
    s->place = place_for(c->pan, 0, 0.0f, send, c->orbit, may_send(c));
    s->effects = effects_note(c);
    s->cost[0] = s->cost[1] = (uint16_t)drum_cost(wave, s->highband.high, s->distort.on);
    s->way[0] = s->way[1] = (uint16_t)way_cost(&s->place, 0, 1);
}

static void slide_note(struct slide *s, const struct controls *c, uint8_t wave)
{
    s->env = c->penv;
    s->attack = frames_of(c->pattack);
    s->decay = c->pdecay > 0.0f ? frames_of(c->pdecay) : 0.0f;
    s->vib = c->vib / AUDIO_RATE;
    s->depth = c->vib > 0.0f ? c->vibmod : 0.0f;
    s->env_on = s->env != 0.0f || FOLLOWS(c, penv);
    s->vib_on = s->depth > 0.0f || FOLLOWS(c, vib) || (c->vib > 0.0f && FOLLOWS(c, vibmod));
    /* (the width of a pulse that a knob moves changes as that of one that slides) */
    s->on = has_pitch(wave) && (s->env_on || s->vib_on || (wave == W_PULSE && FOLLOWS(c, pw)));
}

static void fm_note(struct fm_note *n, const struct controls *c, uint32_t hold)
{
    n->index = c->fm * (1.0f / (2.0f * FM_PI));
    n->ratio = c->fmh;
    n->linear = c->fmenv != 0.0f;
    n->shaped = c->fmattack >= 0.0f || c->fmdecay >= 0.0f || c->fmsustain >= 0.0f;
    n->attack = frames_of(c->fmattack);
    n->decay = frames_of(c->fmdecay);
    n->sustain = c->fmsustain >= 0.0f ? fm_minf(c->fmsustain, 1.0f) : 1.0f;
    n->hold = fm_maxf((float)hold, 1.0f);
}

#ifdef PLAT_HOST
static uint32_t room_most;               /* the most places that were ever taken at once, for `expect fullest` */
#endif

/* A place in the waiting room for a timed record, or 0 when it is full, and the record is dropped. */
static struct waiting *wait_place(uint32_t clock, int at_once)
{
    static uint32_t number;
    uint32_t k;
#ifdef PLAT_HOST
    uint32_t taken = 1;                  /* (with this one: past WAITING_ROOM, it did not fit) */
    for (k = 0; k < WAITING_ROOM; k++)
        taken += room[k].full != 0;
    if (taken > room_most)
        room_most = taken;
#endif
    for (k = 0; k < WAITING_ROOM && room[k].full; k++)
        ;
    if (k == WAITING_ROOM)
        return 0;
    room[k].generation = generation;
    room[k].at_once = (uint8_t)at_once;
    room[k].kind = A_NOTE;
    room[k].clock = clock;
    room[k].number = number++;
    return &room[k];
}

/* The controls of the whole Device in a settings record: only those that it has change. 0: the room is full. */
static int settings_wait(uint32_t clock, int at_once, const struct controls *c)
{
    struct waiting *w = wait_place(clock, at_once);
    if (!w)
        return 0;
    w->kind = A_SETTING;
    w->settings = effects_note(c);
    PUBLISH();
    w->full = 1;
    return 1;
}

/* An event that turns an orbit down (duck.c). 0: the room is full. */
static int duck_wait(uint32_t clock, int at_once, uint32_t orbit, float attack, float depth)
{
    struct waiting *w = wait_place(clock, at_once);
    if (!w)
        return 0;
    w->kind = A_DUCK;
    w->duck = duck_note(orbit, attack, depth);
    PUBLISH();
    w->full = 1;
    return 1;
}

/* What the voices need of a note. The same again when a knob moves one of its controls (knobs.c), so that it goes where the next note
 * begins: only what the knob moves then differs, and never what it costs. fuzzed: it had a fuzz when it came. */
static void make_sound(struct sound *s, uint32_t part, uint8_t wave, float pitch, float duration, const struct controls *said, int fuzzed)
{
    struct controls own_controls = *said;
    const struct controls *c = &own_controls;
    const float send[SENDS] = {[S_DELAY] = c->delay, [S_ROOM] = c->room};
    float level = wave_level[wave], own = 1.0f, in;
    uint32_t k;
    own_controls.gain *= c->velocity;
    if (is_drum(wave)) {
        drum_note(s, c, wave, duration);
        s->alone = may_send(c) || FOLLOWS(c, pan);
        return;
    }
    *s = (struct sound){.part = (uint8_t)part, .wave = wave};
    s->osc.drift = c->drift;
    s->step = 440.0f * fm_exp2f((pitch - 69.0f) / 12.0f) / AUDIO_RATE;
    s->width = 0.5f;                     /* a square's */
    s->osc.pw = c->pw;
    slide_note(&s->osc.slide, c, wave);
    if (wave == W_PULSE)                 /* (one that slides works out its own level as it goes) */
        s->width = pulse_width(c->pw, s->step, s->osc.slide.on ? &own : &level);
    s->saws = (uint8_t)fm_clampf(c->unison, 1.0f, (float)SAWS);
    s->osc.detune = c->detune;
    s->osc.spread = s->saws > 1u ? fm_minf(c->spread, 1.0f) : 0.0f;
    s->wide = has_sides(wave) && s->saws > 1u && (s->osc.spread > 0.0f || FOLLOWS(c, spread));
    s->alone = may_send(c) || FOLLOWS(c, pan) || (s->wide && FOLLOWS(c, spread));
    s->hold = (uint32_t)(duration * AUDIO_RATE + 0.5f);
    if (wave == W_FM)
        fm_note(&s->osc.fm, c, s->hold);
    s->attack = frames_of(c->attack);
    s->decay = frames_of(c->decay >= 0.0f ? c->decay : DECAY);
    s->sustain = fm_minf(c->sustain, 1.0f);
    s->release = frames_of(c->release);
    lowpass_note(&s->lowpass, c, level, (float)s->hold, fuzzed);
    highband_note(&s->highband, c);
    in = s->lowpass.on ? 1.0f : level;   /* (the filter has the wave's level already) */
    distort_note(&s->distort, c, wave, s->width, level * own, in);
    s->loud = level * own * wave_loud(wave, s->width) * c->gain * c->postgain;
    in = s->distort.on ? 1.0f : in * c->gain;   /* (the distortion has applied the wave's level and the gain) */
    s->level = in * c->postgain * NOTE_LEVEL;
    s->place = place_for(c->pan, goes_wide(s), s->osc.spread, send, c->orbit, may_send(c));
    s->effects = effects_note(c);
    place_in_part(s, c, in, send);
    s->fuzz.orbit = s->place.orbit;
    for (k = 0; k < 2u; k++)
        s->cost[k] = (uint16_t)voice_cost(wave, s->saws, &s->osc.slide, &s->lowpass, &s->highband, &s->distort, k && goes_wide(s)),
        s->way[k] = (uint16_t)way_cost(&s->place, (int)k, 1);
}

static uint8_t note_keep(uint32_t part, uint8_t wave, float pitch, float duration, const struct carried *r, int fuzzed,
                         uint32_t key);   /* knobs.c's, */
static void knobs_take(void), knobs_moved(void);           /* as these */

/* What it was made from is kept, if a knob can move it: it costs more. */
static void follow_knobs(struct sound *s, uint8_t from)
{
    s->from = from;
    if (from == NO_NOTE || is_drum(s->wave))   /* (a hit that sounds does not move) */
        return;
    s->osc.follows = 1;
    s->cost[0] = (uint16_t)(s->cost[0] + COST_FOLLOW), s->cost[1] = (uint16_t)(s->cost[1] + COST_FOLLOW);
}

/* A note into the waiting room. key: as in struct sound. 0: the room is full. */
static int notes_wait(uint32_t clock, int at_once, uint32_t part, uint8_t wave, float pitch, float duration, const struct carried *r,
                      uint32_t key)
{
    struct waiting *w = wait_place(clock, at_once);
    struct controls c;
    if (!w)
        return 0;
    controls_of(&c, r);
    make_sound(&w->sound, part, wave, pitch, duration, &c, c.fuzz > 0.0f);
    follow_knobs(&w->sound, note_keep(part, wave, pitch, duration, r, c.fuzz > 0.0f, key));
    w->sound.key = (uint16_t)key;
    if (key)
        w->generation = panics;          /* (a stop does not reach it) */
    PUBLISH();
    w->full = 1;
    return 1;
}

/* Forgets every waiting note and releases every sounding one, at the next block (the release record). */
static void notes_release(void)
{
    PUBLISH();
    generation++;
}

/* The same, but every note ends in FADE frames, whatever its release. */
static void notes_panic(void)
{
    notes_release();
    panics++;
}

/* ------------------------------------------------------- audio interrupt --- */
/* Where this block starts on clock24: the last block's start plus its length, pulled gently towards clock24 as read
 * now, so that the frames of the timeline stay evenly spaced although the interrupt comes a little early or late. */
static void timeline(uint32_t frames)
{
    uint32_t now = clock24(), whole;
    float ahead, pull;
    int32_t off;
    if (!blocks_locked) {
        block_clock = now, block_frac = 0.0f, blocks_locked = 1;
        return;
    }
    ahead = (float)frames * CLOCK_PER_FRAME + block_frac;
    whole = (uint32_t)ahead;
    block_clock += whole;
    off = (int32_t)(now - block_clock);
    if (off > (int32_t)SNAP_CLOCK || off < -(int32_t)SNAP_CLOCK) {
        block_clock = now, block_frac = 0.0f, blocks_locked = 1;
        return;
    }
    pull = ahead - (float)whole + (float)off / (blocks_locked < LOCKING_BLOCKS ? 8.0f : 256.0f);
    whole = (uint32_t)(int32_t)fm_floorf(pull);
    block_clock += whole;
    block_frac = pull - (float)(int32_t)whole;
    if (blocks_locked < LOCKING_BLOCKS)
        blocks_locked++;
}

/* a stage of the envelope: a line from where it is to `to` */
static void go(struct voice *v, uint8_t stage, float to, float frames)
{
    v->stage = stage;
    v->from = v->env;
    v->to = to;
    v->slope = (to - v->env) / frames;
    v->at = 0.0f;
    v->length = frames;
}

static void release_voice(struct voice *v)
{
    if (v->stage != V_FREE && v->stage != V_RELEASE)
        go(v, V_RELEASE, 0.0f, v->sound.release);
}

/* the voice fades to its end from this frame of the block on */
static void cut_voice(struct voice *v, uint32_t frame)
{
    if (v->stage == V_FREE)
        return;
    if (v->ahead && frame <= v->delay) {
        v->stage = V_FREE;               /* nothing of it was heard, and nothing will be */
        return;
    }
    if (!v->cutting || frame < v->cut)
        v->cut = frame;
    v->cutting = 1;
}

/* does any note of this Part sound? */
static int part_sounds(uint32_t part)
{
    uint32_t k;
    for (k = 0; k < VOICES; k++)
        if (voices[k].stage != V_FREE && !voices[k].ahead && voices[k].sound.part == part)
            return 1;
    return 0;
}

/* -------------------------------------------- audio interrupt: the budget --- */
/* The voices of all Parts share one budget (docs/adr/0002): what sounds at any frame never costs a core more than CEILING. With
 * two cores a voice belongs to one of them, the one with more room when it starts. The fuzzes, the effects and the drum Part's
 * saturation are shared out when all the voices are ready, so both cores are charged for the one that has more to do: they wait
 * for each other. A new note always plays. When it does not fit, it takes the quietest released voice, then the oldest of the Part that uses most, until
 * it does. A voice that is taken fades out in the FADE frames before the new note, which are known in time as notes come early:
 * the two never sound together, so the budget holds during the fade too. A note that comes with less notice starts when the
 * fade ends, up to those 3 ms late. Only when all VOICES sound or fade do the notes that are left wait for one to end, a
 * block at a time: a few ms more. */
#define NOTICE (FADE + SHIFT)            /* frames before a note at which the voices it takes begin to fade */
#define SHIFT 1u                         /* the timeline can still move a note by this, until it starts */
#define AHEAD (2u * APP_BLOCK)           /* frames before that at which a note can already come in, once the timeline is steady, */
#define STARTS 4u                        /* while no more than these do in a block: each takes half a hundredth of it, and twelve struck
                                          * together made the second core wait for a fifth of a block */
#define SPARE 8u                         /* and only if more voices than these are free, for notes that come with less notice */
_Static_assert(CEILING == 7500u, "the switch in bench.c starts there too");
#if !BENCH                               /* (there they can change) */
_Static_assert(COST_SECOND <= COST_ALWAYS, "the first core has the least room");
_Static_assert(COST_MOST + COST_FUZZ_ALONE + COST_DUCK + COST_DRUMS + COST_EFFECTS <= CEILING - COST_ALWAYS, "the dearest note fits, alone");
_Static_assert(COST_MOST + COST_FUZZ_ALONE + COST_FUZZ_BOTH + COST_DUCK + COST_DRUMS + COST_REVERB <= CEILING - COST_ALWAYS - COST_SECOND &&
               COST_DELAY + COST_DELAY_MOVE <= COST_REVERB, "and with two cores, where one has the reverb and the other the delay");
#endif
_Static_assert(VOICES <= 256u, "voice.together counts them");

#ifdef PLAT_HOST
static char taken_kept[1024][48];        /* the simulator tells which voices were taken */
static uint32_t taken_n;
static void taken(const struct voice *v, int released)
{
    if (taken_n < sizeof taken_kept / sizeof taken_kept[0])
        snprintf(taken_kept[taken_n++], sizeof taken_kept[0], "taken %u %.2f %.4f %s", v->sound.part,
                 69.0 + 12.0 * log2((double)v->sound.step * (double)AUDIO_RATE / 440.0),
                 (double)(v->env * v->sound.loud), released ? "released" : "held");
}
#else
#define taken(v, released) ((void)(released))
#endif

static uint32_t effects_running(void)    /* a mask */
{
    return (delay.runs ? 1u << S_DELAY : 0u) | (reverb.runs ? 1u << S_ROOM : 0u);
}

/* A block, as the audio interrupt plans it.
What both cores read while they render it. Only the first writes here, before it hands a job over. */
#define NEVER 0xFFFFFFFFu
static struct {
    uint32_t frames;
    uint8_t fuzzed[PARTS];               /* the Part's fuzz runs, and a note of it sounds */
    uint8_t fuzz_last[PARTS];            /* with the effects, as none of them waits for it; or before */
    uint8_t fuzz_core[PARTS];            /* and who runs it */
    uint8_t drums;                       /* the drum Part runs */
    uint8_t effects[SENDS];              /* the effect runs: a note or a Part sends to it, or it still sounds */
    uint8_t effect_core[SENDS];          /* and where */
    struct effects_note settings;        /* the settings record that comes in this block, */
    uint32_t settings_at;                /* and its frame, or NEVER */
    uint32_t part[PARTS];                /* what each Part's voices cost, */
    float cost[CORES];                   /* and each core's in this block */
    uint8_t last[CORES];                 /* its weakest voice, which it renders last: if one must go, it can. VOICES: none */
    uint32_t took[CORES];                /* clock24 counts of its share of a job: each core writes its own */
} block;

static inline uint32_t least(uint32_t a, uint32_t b) { return a < b ? a : b; }

static uint32_t whole_frames(float x)    /* rounded up */
{
    uint32_t n = (uint32_t)x;
    return (float)n < x ? n + 1u : n;
}

/* frames from this block's first to the voice's release, if it is not released yet */
static uint32_t release_in(const struct voice *v)
{
    return v->delay + (v->sound.hold > v->held ? v->sound.hold - v->held : 1u);
}

/* frames from this block's first after which the voice is silent for certain */
static uint32_t silent_in(const struct voice *v)
{
    uint32_t end = v->delay + whole_frames(v->length - v->at), cut;   /* of this stage of its envelope */
    if (v->stage != V_RELEASE && !(v->stage == V_DECAY && v->to <= 0.0f && end <= release_in(v)))
        end = release_in(v) + whole_frames(v->sound.release);
    cut = v->cut + (uint32_t)(v->fade * (float)FADE);
    return v->cutting && cut < end ? cut : end;
}

/* What the budget asks of every voice, over and over while it makes room for a note: worked out once for all the notes of a block,
 * and again only for a voice that starts or is cut. Few bytes each, one after the other: with the voices themselves, which are large,
 * twelve notes struck together took a fifth of a block, for which the second core waits. */
enum { SEEN_THERE = 1, SEEN_AHEAD = 2, SEEN_SIDES = 8, SEEN_FUZZ = 16, SEEN_MONO = 32, SEEN_WIDE = 64, SEEN_DRUM = 128,
       SEEN_TAIL = 256, SEEN_TURNS = 512 };
struct seen_voice {
    uint32_t silent, release, delay;     /* its silent_in() and release_in(), and when it begins */
    uint16_t cost[2], way[2];            /* as its sound's */
    uint8_t part, core, together, sends;
    uint16_t is;                         /* there: not free. mono, wide: all the way there. tail: what is
                                          * left of a drum, which nobody misses. turns: a knob can give its Part a fuzz, or take it */
    float level;                         /* about how loud it is now */
};
static struct {
    uint32_t n;                          /* the voices that were not free: */
    uint8_t slot[VOICES];
    struct seen_voice voice[VOICES];     /* by slot */
    uint32_t news;                       /* the voices seen since load_at() last looked: */
    uint8_t new_slot[VOICES], is_new[VOICES];
    uint8_t all_new;                     /* another block: time has moved for all of them */
} seen;

/* What is left of a drum hit now, 1 at its start: it falls by itself. Always 1 for the other sounds. */
static float left_of(const struct voice *v)
{
    return v->sides.hit != NO_SIDE ? drum_left(&hits[v->sides.hit]) : 1.0f;
}

static void see_voice(const struct voice *v)
{
    struct seen_voice *o = &seen.voice[v - voices];
    const struct sound *s = &v->sound;
    uint32_t k;
    float left;
    if (!seen.is_new[v - voices])
        seen.is_new[v - voices] = 1, seen.new_slot[seen.news++] = (uint8_t)(v - voices);
    if (v->stage == V_FREE) {
        o->is = 0, o->silent = 0;
        return;
    }
    o->silent = silent_in(v), o->release = release_in(v), o->delay = v->delay;
    left = left_of(v), o->level = v->env * s->loud * left;
    for (k = 0; k < 2u; k++)
        o->cost[k] = s->cost[k], o->way[k] = s->way[k];
    o->part = s->part, o->core = v->core, o->together = v->together, o->sends = s->place.sends;
    o->is = (uint16_t)(SEEN_THERE | (left < DRUM_TAIL ? SEEN_TAIL : 0u) | (v->ahead ? SEEN_AHEAD : 0u) |
                      (goes_wide(s) ? SEEN_SIDES : 0u) | (s->fuzz.on ? SEEN_FUZZ : 0u) | (s->fuzz.turns ? SEEN_TURNS : 0u) | (is_drum(s->wave) ? SEEN_DRUM : 0u) |
                      (v->osc.widen != 0.0f ? 0u : !v->osc.widened ? SEEN_MONO : v->osc.widened == WIDENING ? SEEN_WIDE : 0u));
}

static void see_voices(void)             /* before load_at(), weakest_of() and what calls them */
{
    uint32_t k;
    seen.n = 0;
    seen.all_new = 1;
    for (k = 0; k < VOICES; k++)
        if (voices[k].stage != V_FREE)
            seen.slot[seen.n++] = (uint8_t)k, see_voice(&voices[k]);
}

static void see_new_voice(const struct voice *v)
{
    uint32_t i, k = (uint32_t)(v - voices);
    for (i = 0; i < seen.n && seen.slot[i] != k; i++)
        ;                                /* (its slot can be there: of a note that was taken before it began) */
    if (i == seen.n)
        seen.slot[seen.n++] = (uint8_t)k;
    see_voice(v);
}

struct load {
    uint32_t core[CORES];                /* without the new note's own cost, */
    uint32_t own[CORES];                 /* which depends on what it would share there */
    uint32_t part[PARTS];                /* on both cores */
    uint32_t sounding;
};

/* What sounds at frame `at`, of this block or the next, costs: every voice that is not silent by then, also those that start
 * later, with what they share. What changes on the way there counts as both, before and after. mine: the new note, which is
 * among the voices already but has no core yet, or 0.
 *
 * It is asked again and again while notes make room, and little changes in between: one voice cut, or one begun. So the sum
 * is kept, and only the voices that changed go out of it and in again, as long as nothing changed of what the Parts do. The
 * simulator works it out whole too, each time, and stops if the two differ. */
struct part_load {                       /* what a Part does at that frame */
    uint8_t asks, clean;                 /* it has notes ahead with a fuzz, and without */
    uint8_t near;                        /* one is ahead in a block before that of `at` */
    uint8_t now, then;                   /* a note sounds in this block, and still when `at`'s begins */
    uint8_t fuzz_on, by_itself, sends;   /* its fuzz stays, its notes go into the mix, and the effects that they or it send to */
    uint8_t fuzzed;                      /* its fuzz runs, if a note of it does not end before */
};
struct counted {                         /* a voice, in the sum */
    uint16_t cost, way;                  /* its own, and its way into the mix, which it may share: */
    uint8_t runs, sounds;                /* it reaches the block of `at`, and `at` */
    uint8_t part, core, together, as;    /* as: 0 the way is its own, 1 shared in mono, 2 in stereo */
};
struct tally {
    uint32_t at;
    uint8_t whole;                       /* 0: to be worked out from the start */
    uint8_t wide;                        /* supersaws_wide, then */
    struct part_load part[PARTS];
    uint32_t core[CORES], cost[PARTS], sounding;
    uint8_t running[PARTS];              /* voices that reach the block of `at` */
    uint8_t shared[CORES][VOICES][2];    /* how many share that way */
    struct counted voice[VOICES];        /* by slot */
};
static struct tally tally;

/* What one voice costs there, as its Part is. */
static struct counted count_voice(const struct seen_voice *v, const struct part_load *part, uint32_t at)
{
    struct counted c = {0};
    const uint32_t begins = at / APP_BLOCK * APP_BLOCK;
    int wide = 0, turns = 0;
    if (v->silent <= begins)             /* (a free one too) */
        return c;
    part += v->part;
    c.runs = 1, c.part = v->part, c.core = v->core, c.together = v->together;
    if (v->silent + SHIFT <= at)
        return c;                        /* (over by then, but its fuzz runs to the end of the block) */
    if (v->is & SEEN_SIDES) {
        if (supersaws_wide) {            /* (a note ahead can still turn it, either way) */
            int goes = v->is & SEEN_AHEAD ? v->is & SEEN_FUZZ : part->fuzz_on;
            wide = part->clean || !goes;
            turns = wide && (part->asks || goes);
        }
        if (!(v->is & SEEN_AHEAD))
            turns |= !(v->is & (wide ? SEEN_WIDE : SEEN_MONO));
    }
    c.sounds = 1, c.cost = v->cost[wide || turns];
    if (part->by_itself)                 /* it goes into the mix by itself, or with those like it */
        c.way = v->way[wide || turns], c.as = turns ? 0u : wide ? 2u : 1u;
    return c;
}

static void tally_voice(struct tally *t, const struct counted *c, int in)
{
    uint32_t cost = c->cost;
    if (!c->runs)
        return;
    t->running[c->part] = (uint8_t)(in ? t->running[c->part] + 1u : t->running[c->part] - 1u);
    if (!c->sounds)
        return;
    if (c->way && !c->as)
        cost += c->way;
    else if (c->way) {
        uint8_t *n = &t->shared[c->core][c->together][c->as - 1u];
        cost += (in ? *n == 0u : *n == 1u) ? c->way : 0u;
        *n = (uint8_t)(in ? *n + 1u : *n - 1u);
    }
    if (in)
        t->core[c->core] += cost, t->cost[c->part] += cost, t->sounding++;
    else
        t->core[c->core] -= cost, t->cost[c->part] -= cost, t->sounding--;
}

static struct load load_from(struct tally *t, uint32_t at, const struct voice *mine)
{
    struct load l = {{COST_ALWAYS, COST_BEFORE}, {0}, {0}, 0};   /* (the second waits for what comes before the voices) */
    const uint32_t begins = at / APP_BLOCK * APP_BLOCK;        /* the block's first frame */
    const uint32_t own = mine ? (uint32_t)(mine - voices) : VOICES;
    struct part_load part[PARTS];
    uint32_t i, p, c, wet = 0, dry = 0, dearest = COST_DUCK, effects = effects_running(), drums = drum_part.runs;
    memset(part, 0, sizeof part);
    for (i = 0; i < seen.n; i++) {
        const struct seen_voice *v = &seen.voice[seen.slot[i]];
        if (!(v->is & SEEN_THERE))
            continue;
        p = v->part;
        part[p].sends |= v->sends;       /* (also of a note that ends before: its effect goes on, */
        drums |= v->is & SEEN_DRUM;      /* and the drum Part for a moment) */
        if (v->is & SEEN_TURNS)          /* (its Part can be with a fuzz, without, or on the way, at any time) */
            part[p].asks = part[p].clean = 1;
        if (v->is & SEEN_AHEAD)
            *(v->is & SEEN_FUZZ ? &part[p].asks : &part[p].clean) = 1, part[p].near |= v->delay < begins;
        else
            part[p].now |= v->silent > 0u, part[p].then |= v->silent > begins;
    }
    for (p = 0; p < PARTS; p++) {        /* (a Part that is silent when a block begins has its new fuzz, or none, at once) */
        const struct fuzz *f = &fuzzes[p];
        int sounds = part[p].near ? part[p].now : part[p].then;
        effects |= part[p].sends;
        part[p].fuzz_on = f->to.wet > 0.0f;
        part[p].by_itself = part[p].clean || (sounds && !fuzz_whole(f));
        part[p].fuzzed = part[p].asks || (sounds && fuzz_runs(f));
    }
    if (!t->whole || t->at != at || t->wide != supersaws_wide || memcmp(t->part, part, sizeof part)) {
        memset(t, 0, sizeof *t);
        t->whole = 1, t->at = at, t->wide = supersaws_wide;
        memcpy(t->part, part, sizeof part);
        for (i = 0; i < seen.n; i++)
            if (seen.slot[i] != own) {
                struct counted *o = &t->voice[seen.slot[i]];
                *o = count_voice(&seen.voice[seen.slot[i]], part, at);
                tally_voice(t, o, 1);
            }
    } else
        for (i = 0; i < seen.news; i++) {
            struct counted *o = &t->voice[seen.new_slot[i]];
            tally_voice(t, o, 0);
            *o = seen.new_slot[i] == own ? (struct counted){0} : count_voice(&seen.voice[seen.new_slot[i]], part, at);
            tally_voice(t, o, 1);
        }
    l.core[0] += t->core[0], l.core[1] += t->core[1], l.sounding = t->sounding;
    for (p = 0; p < PARTS; p++)
        l.part[p] = t->cost[p];
    if (mine) {                          /* (last, when it is known what it can share) */
        struct counted o = count_voice(&seen.voice[own], part, at);
        l.sounding += o.sounds;
        for (c = 0; c < CORES && o.sounds; c++)
            l.own[c] = o.cost + (o.way && (!o.as || !t->shared[c][o.together][o.as - 1u]) ? o.way : 0u);
        l.part[o.part] += l.own[0];
        if (o.runs && !t->running[o.part])
            part[o.part].near = 2;       /* (only its own note keeps the Part's fuzz running) */
    }
    for (p = 0; p < PARTS; p++)
        if (part[p].fuzzed && (t->running[p] || part[p].near == 2u)) {
            uint32_t mask = fuzz_sends(&fuzzes[p]), out = COST_DUCK + sends_cost(part[p].sends | mask);
            l.part[p] += COST_WHOLE_FUZZ + out;
            *(out > COST_DUCK ? &wet : &dry) += 1u;
            dearest = out > dearest ? out : dearest;
            effects |= mask;
        }
    c = after_voices(wet, dry, dearest, effects, drums != 0u, cores == 2u);
    if (cores == 2u)                     /* (they share it out, and each waits for the other) */
        c += COST_SECOND, l.core[1] += c;
    l.core[0] += c;
    return l;
}

static struct load load_at(uint32_t at, const struct voice *mine)
{
    struct load l;
    tally.whole &= !seen.all_new;
    l = load_from(&tally, at, mine);
#ifdef PLAT_HOST
    static struct tally other;
    struct load whole;
    other.whole = 0, whole = load_from(&other, at, mine);
    if (memcmp(&l, &whole, sizeof l)) {
        fprintf(stderr, "load_at: what was kept differs from what there is\n");
        abort();
    }
#endif
    seen.all_new = 0;
    while (seen.news)
        seen.is_new[seen.new_slot[--seen.news]] = 0;
    return l;
}

/* the frame at which a voice begins to fade for a note at `at` */
static uint32_t cut_for(uint32_t at) { return at > NOTICE ? at - NOTICE : 0u; }

/* Is it released at frame `at`? Also one that another note takes, but later. Also one whose note ends about then, as the note before in a line does, but not one that has
 * hardly begun: the notes of a very short chord would take each other. And the tail of a drum, which nobody misses. */
static int released_by(const struct voice *v, uint32_t at)
{
    return v->cutting || (seen.voice[v - voices].is & SEEN_TAIL) || v->stage == V_RELEASE || (!v->ahead && v->held > FADE && seen.voice[v - voices].release <= at + FADE);
}

/* The voice to take at frame `at` among those of one core, or of ANY. mine: the new note, which is not one of them, or 0.
 * at 0, of a block that has begun: only those that sound in it. part: what each Part uses. not: voices, by number, that cannot be taken, or 0. */
#define ANY CORES
static struct voice *weakest_of(const struct voice *mine, uint32_t at, const uint32_t *part, uint32_t core, const uint8_t *not)
{
    struct voice *best = 0;
    uint32_t i, best_cost = 0;
    int best_released = 0;
    float best_level = 0.0f;
    for (i = 0; i < seen.n; i++) {
        uint32_t k = seen.slot[i];
        struct voice *v = &voices[k];
        uint32_t cost;
        int released, older;
        float level;
        if ((core != ANY && v->core != core) || v->stage == V_FREE || v == mine || (!at && v->ahead) ||
            (v->cutting && v->cut <= (at ? cut_for(at) : APP_BLOCK - 1u)) || (not && not[k]) ||
            seen.voice[k].silent + SHIFT <= at)
            continue;
        released = released_by(v, at);
        level = v->cutting ? -1.0f : seen.voice[k].level, cost = part[v->sound.part];
        if (best) {
            older = (int32_t)(v->serial - best->serial) < 0;
            if (released != best_released ? !released
                : released ? (take_oldest ? !older : level > best_level || (level == best_level && !older))
                : cost != best_cost ? cost < best_cost : !older)
                continue;
        }
        best = v, best_released = released, best_level = level, best_cost = cost;
    }
    return best;
}

static struct voice *weakest(const struct voice *mine, uint32_t at, const struct load *l, uint32_t core)
{
    return weakest_of(mine, at, l->part, core, 0);
}

/* The next voice to take for a new note. Room on one core is enough for it, so after the first one those of the same core come
 * first, `from`; but released ones of the other core before any that is still held. */
static struct voice *next_to_take(const struct voice *mine, const struct load *l, uint32_t from)
{
    struct voice *v, *other;
    uint32_t k;
    for (k = 0; k < CORES; k++)          /* (a core that is past the ceiling without the note: a fuzz more) */
        if (l->core[k] > ceiling && (v = weakest(mine, mine->delay, l, k)) != 0)
            return v;
    v = weakest(mine, mine->delay, l, from);
    if (from == ANY || (v && released_by(v, mine->delay)))
        return v;
    other = weakest(mine, mine->delay, l, ANY);
    return !v || (other && released_by(other, mine->delay)) ? other : v;
}

/* The core for a new note: of those on which it fits, the one that is left with more room. ANY: it fits on none. */
static uint32_t core_for(const struct load *l)
{
    uint32_t first = l->core[0] + l->own[0], second = l->core[1] + l->own[1];
    if (l->sounding > MOST_SOUNDING || l->core[0] > ceiling || l->core[1] > ceiling)
        return ANY;
    if (cores == 2u && second <= ceiling && second <= first)
        return 1;
    return first <= ceiling ? 0u : ANY;
}

/* Makes room for a new note, which is among the voices already, and gives it to a core. Each turn takes a voice or moves the
 * note to the end of the fades, so two for each voice are enough. */
static void make_room(struct voice *mine)
{
    uint32_t turn, from = ANY;
    mine->core = 0;
    for (turn = 0; turn < 2u * VOICES; turn++) {
        struct load l = load_at(mine->delay, mine);
        struct voice *v;
        uint32_t k, faded = 0, core = core_for(&l);
        if (core != ANY) {
            mine->core = (uint8_t)core;
            see_voice(mine);
            return;
        }
        for (k = 0; k < seen.n; k++) {
            const struct voice *o = &voices[seen.slot[k]];
            if (o->stage != V_FREE && o->cutting && o->cut <= cut_for(mine->delay) && seen.voice[seen.slot[k]].silent > faded)
                faded = seen.voice[seen.slot[k]].silent;
        }
        if (faded + SHIFT > mine->delay) {
            mine->delay = faded + SHIFT, mine->moved = 1;
            see_voice(mine);
            continue;
        }
        v = next_to_take(mine, &l, from);
        if (!v)
            return;                      /* (never: the dearest note fits alone) */
        from = v->core;
        if (!v->cutting) {
            figures.taken++;
            taken(v, released_by(v, mine->delay));
        }
        cut_voice(v, cut_for(mine->delay));
        see_voice(v);
    }
}

/* The second core has failed: everything goes to the first one. What does not fit there fades out at once, by the same rules, so
 * the load is past the ceiling for one fade. Supersaws go to mono, and cost as much as in stereo until they are there. */
static void lose_core(void)
{
    uint32_t k;
    cores = 1;
    supersaws_wide = 0;
    for (k = 0; k < VOICES; k++)
        voices[k].core = 0;
    see_voices();
    for (k = 0; k < VOICES; k++) {
        struct load l = load_at(NOTICE, 0);
        struct voice *v = l.core[0] > ceiling ? weakest(0, NOTICE, &l, 0) : 0;
        if (!v)
            return;
        taken(v, released_by(v, NOTICE));
        cut_voice(v, 0);
        see_voice(v);
    }
}

/* ------------------------------------------------- audio interrupt: notes --- */
/* the number of the voices that v is mixed with, or one that none has */
static uint8_t together_with(const struct voice *v)
{
    uint8_t used[VOICES] = {0};
    uint32_t k;
    for (k = 0; k < VOICES; k++) {
        const struct voice *o = &voices[k];
        if (o == v || o->stage == V_FREE)
            continue;
        if (o->sound.part == v->sound.part && !o->sound.alone && !v->sound.alone && same_place(&o->sound.place, &v->sound.place))
            return o->together;
        used[o->together] = 1;
    }
    for (k = 0; used[k]; k++)            /* (v is not counted, so one is left) */
        ;
    return (uint8_t)k;
}

/* A new hit of a drum ends the one before, and hh also oh, as on a real pair of hats: in the FADE frames before it, as the voices that
 * a note takes. */
static void choke(const struct voice *mine)
{
    uint8_t name = drum_name(mine->sound.wave), its;
    uint32_t i;
    for (i = 0; i < seen.n; i++) {
        struct voice *v = &voices[seen.slot[i]];
        if (v == mine || v->stage == V_FREE || !is_drum(v->sound.wave))
            continue;
        its = drum_name(v->sound.wave);
        if (its != name && !(its == W_OH && name == W_HH))
            continue;
        cut_voice(v, cut_for(mine->delay));
        see_voice(v);
    }
}

/* The oscillator of a note that has not begun. */
static void ready_voice(struct voice *v)
{
    v->env = is_drum(v->sound.wave) ? 1.0f : 0.0f;
    v->osc.wave = v->sound.wave;
    v->osc.pitch = v->sound.step;
    v->osc.width = v->sound.width;
    v->osc.follows = v->sound.osc.follows;
    v->osc.pw = v->sound.osc.pw;
    v->osc.slide = v->sound.osc.slide;
    v->osc.fm = v->sound.osc.fm;
    v->osc.drift = v->sound.osc.drift;
    v->osc.saws = v->sound.saws;
    v->osc.detune = v->sound.osc.detune;
    v->osc.spread = v->sound.osc.spread;
    v->osc.mono = v->sound.fuzz.on || !goes_wide(&v->sound);
    oscillator_start(&v->osc, v->serial);
}

/* A voice for a waiting note that starts `at` frames from now. 0: all are taken by voices that fade, and it waits a block. */
static int start_voice(const struct waiting *w, uint32_t at)
{
    struct voice *v;
    uint32_t k;
    for (k = 0; k < VOICES && voices[k].stage != V_FREE; k++)
        ;
    if (k == VOICES)
        return 0;
    v = &voices[k];
    v->sound = w->sound;
    v->clock = w->clock;
    v->moved = w->at_once;
    v->ahead = 1;
    v->delay = at;
    v->soonest = at > SHIFT ? at - SHIFT : 0u;
    v->cut = 0;
    v->held = 0;
    v->serial = serial++;
    v->moving = NO_MOVE;
    ready_voice(v);
    v->sides = no_sides;                 /* (until it begins) */
    v->highband = (struct highband){{0}, {0}};
    v->two_sides = 0;
    v->cutting = 0;
    v->fade = 1.0f;
    if (!is_drum(v->sound.wave))
        go(v, V_ATTACK, 1.0f, v->sound.attack);
    else if (v->sound.decay > 0.0f)
        go(v, V_DECAY, 0.0f, v->sound.decay);
    else
        go(v, V_SUSTAIN, 1.0f, 1.0f);
    v->together = together_with(v);
    see_new_voice(v);
    if (is_drum(v->sound.wave))
        choke(v);
    make_room(v);
    return 1;
}

static void obey_releases(void)          /* the release record and the panic */
{
    uint32_t k;
    uint8_t g = generation;
    if (g != generation_seen) {
        generation_seen = g;
        for (k = 0; k < VOICES; k++) {
            if (voices[k].sound.key)
                continue;                /* (under a finger or of a MIDI note, which stock.c releases, or released already) */
            if (voices[k].ahead)
                voices[k].stage = V_FREE;   /* a waiting note still */
            release_voice(&voices[k]);
        }
        ducks_back();
    }
    g = panics;
    if (g != panics_seen) {
        panics_seen = g;
        for (k = 0; k < VOICES; k++)
            cut_voice(&voices[k], 0);
        delay.wiping = delay.runs ? DELAY_WIPE : 0u;
        reverb.wiping = reverb.runs ? REVERB_WIPE : 0u;
    }
}

/* The notes whose key has gone up end when they have lasted as long as it was down, so that a short tap sounds too. */
static void obey_keys(void)
{
    uint32_t k;
    for (k = 0; k < VOICES; k++) {
        struct voice *v = &voices[k];
        uint32_t key = v->sound.key & 255u, frames;
        if (!key || v->stage == V_FREE || v->stage == V_RELEASE)
            continue;
        frames = key_state[key - 1u].press == v->sound.key >> 8 ? key_state[key - 1u].frames : 0u;   /* (0: it is down again already) */
        if (!frames || !key_is_down(key - 1u))
            v->sound.hold = frames > v->held ? frames : v->held + 1u;
    }
}

/* Frames from this block's first to the one that is heard at a clock24, below 0 before it: the limiter lets it out LIMIT_SPAN frames
 * later. */
static float frames_to(uint32_t clock) { return (float)(int32_t)(clock - block_clock) / CLOCK_PER_FRAME - (float)LIMIT_SPAN; }

/* the voices that are ahead, where the timeline has their notes now */
static void place_ahead(uint32_t frames)
{
    uint32_t k, at;
    for (k = 0; k < VOICES; k++) {
        struct voice *v = &voices[k];
        float in = frames_to(v->clock);
        if (v->stage == V_FREE || !v->ahead || v->moved)
            continue;
        at = in > 0.0f ? (uint32_t)(in + 0.5f) : 0u;
        if (in < (float)frames && at >= frames)
            at = frames - 1u;
        v->delay = at > v->soonest ? at : v->soonest;
    }
}

static void settings_add(const struct effects_note *more, uint32_t at)   /* (each only what its record had) */
{
    struct effects_note *s = &block.settings;
    if (block.settings_at == NEVER)
        s->delay.time = 0, s->delay.feedback = s->roomsize = -1.0f;
    s->delay.time = more->delay.time ? more->delay.time : s->delay.time;
    s->delay.feedback = more->delay.feedback >= 0.0f ? more->delay.feedback : s->delay.feedback;
    s->roomsize = more->roomsize >= 0.0f ? more->roomsize : s->roomsize;
    block.settings_at = at;
}

#ifdef PLAT_HOST
static uint32_t starts_most;             /* notes that came in in one block, since the simulator was last asked */
#endif

/* The notes that start in this block of `frames`, or so soon after it that the voices they take must fade in it, into voices,
 * and a few of those of the next two blocks, so that a chord does not come in all at once:
 * in the order they start, those together in the order they came. The settings of this block too, and the events that turn an orbit
 * down, which begin before their time. */
static void take_in_notes(uint32_t frames)
{
    struct { uint32_t at, slot; } due[WAITING_ROOM];
    uint32_t k, j, n = 0, starts = 0, spare = 0;
    block.settings_at = NEVER;
    for (k = 0; k < WAITING_ROOM; k++) {
        struct waiting *w = &room[k];
        float in;
        uint32_t at, early;
        if (!w->full)
            continue;
        PUBLISH();
        if (w->generation != (w->kind == A_NOTE && w->sound.key ? panics_seen : generation_seen)) {
            w->full = 0;                 /* forgotten by a release */
            continue;
        }
        early = w->kind == A_DUCK ? DUCK_FALL : w->kind == A_NOTE && blocks_locked >= LOCKING_BLOCKS ? NOTICE + AHEAD : NOTICE;
        in = w->at_once ? 0.0f : frames_to(w->clock);
        if (in >= (float)(frames + early))
            continue;                    /* a later block's */
        at = in > 0.0f ? (uint32_t)(in + 0.5f) : 0u;
        if (at >= frames + early)
            continue;
        if (in < (float)frames && at >= frames)
            at = frames - 1u;
        for (j = n++; j && (due[j - 1u].at > at ||
                            (due[j - 1u].at == at && (int32_t)(room[due[j - 1u].slot].number - w->number) > 0)); j--)
            due[j] = due[j - 1u];
        due[j].at = at, due[j].slot = k;
    }
    if (n)
        see_voices(), spare = VOICES - seen.n;
    for (k = 0; k < n; k++) {
        struct waiting *w = &room[due[k].slot];
        if (w->kind == A_NOTE && due[k].at >= frames + NOTICE && (starts >= STARTS || starts + SPARE >= spare))
            continue;                    /* (there is time) */
        starts += w->kind == A_NOTE;
        if (w->kind == A_SETTING) {
            if (due[k].at >= frames)
                continue;                /* (it has nobody to take) */
            settings_add(&w->settings, due[k].at);
        } else if (w->kind == A_DUCK)
            duck_start(&w->duck, due[k].at);
        else if (!start_voice(w, due[k].at))
            break;                       /* (those after it wait too, and keep their order) */
#ifdef PLAT_HOST
        starts_most = starts > starts_most ? starts : starts_most;
#endif
        PUBLISH();
        w->full = 0;
    }
}

/* does a start after b, or at the same frame but having come later? */
static int follows(const struct voice *a, const struct voice *b)
{
    return a->delay != b->delay ? a->delay > b->delay : (int32_t)(a->serial - b->serial) > 0;
}

/* A low-pass and a distortion for each side of a voice that begins, if its note has them, or what a drum needs. 0: there are not enough. */
static int take_sides(struct sides_used *used, struct voice *v)
{
    const struct sound *s = &v->sound;
    uint32_t n = goes_wide(s) ? 2u : 1u;   /* (one in mono can go to stereo at any time) */
    int drum = is_drum(s->wave);          /* (its filters are in its hit) */
    if (!sides_take(used, &v->sides, s->lowpass.on ? n : 0u, s->distort.on && !drum ? n : 0u, drum))
        return 0;
    if (s->lowpass.on)
        lowpass_start(&lowpasses[v->sides.lowpass[0]], &s->lowpass);
    if (s->distort.on && !drum)
        distort_start(&distorts[v->sides.distort[0]]);
    if (drum)
        drum_start(&hits[v->sides.hit], s->wave, v->serial);
    return 1;
}

static void effect_ask(uint32_t which, const struct effects_note *note)
{
    if (which == S_DELAY)
        delay_ask(&delay, &note->delay);
    else
        reverb_ask(&reverb, note->roomsize);
}

/* Whose knobs move the effects of the whole Device: those of the latest note that uses each. Read by the main loop (knobs.c). */
static volatile uint8_t time_binding = NO_BINDING, feedback_binding = NO_BINDING, size_binding = NO_BINDING;

static void effect_follows(uint32_t which, const struct effects_note *note)
{
    if (which == S_DELAY)
        time_binding = note->delay.time_binding, feedback_binding = note->delay.feedback_binding;
    else
        size_binding = note->size_binding;
}

/* The voices whose first frame is in this block begin. Each Part's fuzz follows its latest note, and an effect the latest that
 * sends to it: of those at the same frame, the last that came. A Part that was silent starts as its first one asks, and goes on
 * from there to the latest. */
static void begin_notes(uint32_t frames)
{
    const struct voice *first[PARTS] = {0}, *latest[PARTS] = {0}, *sends[SENDS] = {0};
    struct sides_used used = {{0}, {0}, {0}};
    uint8_t sounded[PARTS];
    uint32_t k, e;
    for (k = 0; k < PARTS; k++)
        sounded[k] = (uint8_t)part_sounds(k);
    for (k = 0; k < VOICES; k++)
        if (voices[k].stage != V_FREE && !voices[k].ahead)
            sides_seen(&used, &voices[k].sides);
    for (k = 0; k < VOICES; k++) {
        struct voice *v = &voices[k];
        uint32_t p = v->sound.part;
        if (v->stage == V_FREE)
            continue;
        if (!v->ahead)                   /* (as its Part was when the block began: a change may come only later in it) */
            v->osc.mono = fuzzes[p].to.wet > 0.0f || !goes_wide(&v->sound);
        if (!v->ahead || v->delay >= frames)
            continue;
        if (!take_sides(&used, v)) {
            v->delay = frames, v->moved = 1;   /* it waits for the next block */
            continue;
        }
        v->ahead = 0;
        if (!first[p] || v->delay < first[p]->delay || (v->delay == first[p]->delay && follows(v, first[p])))
            first[p] = v;
        if (!latest[p] || follows(v, latest[p]))
            latest[p] = v;
        for (e = 0; e < SENDS; e++)
            if ((v->sound.place.sends >> e & 1u) && (!sends[e] || follows(v, sends[e])))
                sends[e] = v;
    }
    for (e = 0; e < SENDS; e++) {        /* (what the settings do not say is as that note wants it) */
        const struct voice *v = sends[e];
        int settled = block.settings_at != NEVER && v && v->delay >= block.settings_at;
        if (settled)
            effect_ask(e, &block.settings);
        if (v)
            effect_ask(e, &v->sound.effects), effect_follows(e, &v->sound.effects);
        if (block.settings_at != NEVER && !settled)
            effect_ask(e, &block.settings);
    }
    for (k = 0; k < PARTS; k++) {
        if (first[k] && first[k] != latest[k] && !sounded[k])
            fuzz_follow(&fuzzes[k], &first[k]->sound.fuzz, first[k]->delay, 0), sounded[k] = 1;
        if (latest[k])
            fuzz_follow(&fuzzes[k], &latest[k]->sound.fuzz, latest[k]->delay, sounded[k]);
    }
}

/* The envelope one frame on: linear segments, as Strudel's synths. Each is worked out from its start, so that a long one
 * does not gather rounding errors. */
static float envelope(struct voice *v)
{
    if (v->stage != V_SUSTAIN) {
        v->at += 1.0f;
        v->env = v->from + v->slope * v->at;
        if (v->at >= v->length) {
            v->env = v->to;
            if (v->stage == V_ATTACK)
                go(v, V_DECAY, v->sound.sustain, v->sound.decay);
            else if (v->stage == V_DECAY && v->env > 0.0f)
                v->stage = V_SUSTAIN;
            else
                v->stage = V_FREE;       /* released, or decayed to nothing */
        }
    }
    if (v->stage != V_RELEASE && v->stage != V_FREE && ++v->held >= v->sound.hold)
        release_voice(v);                /* (a note shorter than its attack is released from where it got to) */
    return v->env;
}

/* While a knob moves a voice: from which sound, and how much of the way it is at each of the next frames, and after them. */
struct move { const struct sound *from; const float *way; };

/* What only a knob on the move needs is apart: most blocks go without, and the less code a voice goes through, the more of it stays in
 * the FM-1's cache. */
#define SELDOM __attribute__((noinline, cold)) static

/* A level at the k-th of those frames. m: 0 if nothing moves */
static inline float moving(const struct move *m, float from, float to, uint32_t k)
{
    return m ? blend(from, to, m->way[k]) : to;
}

SELDOM void moving_level(float *x, const struct move *m, float from, float to, uint32_t n)
{
    uint32_t k;
    for (k = 0; k < n; k++)
        x[k] *= blend(from, to, m->way[k]);
}

static void change_level(float *x, const struct move *m, float from, float to, uint32_t n)
{
    uint32_t k;
    if (m)
        moving_level(x, m, from, to, n);
    for (k = 0; !m && k < n; k++)
        x[k] *= to;
}

static void change_levels(float *x, float *y, const struct move *m, float from, float to, uint32_t n)   /* y: 0 in mono */
{
    change_level(x, m, from, to, n);
    if (y)
        change_level(y, m, from, to, n);
}

/* What came out of a low-pass that is not heard, or not yet, or not any more: `plain` is what went in. */
SELDOM void without_filter(float *x, const float *plain, const struct move *m, float from, float to, uint32_t n)
{
    uint32_t k;
    for (k = 0; k < n; k++)
        x[k] = x[k] * moving(m, from > 0.0f ? 0.0f : 1.0f, to > 0.0f ? 0.0f : 1.0f, k) + plain[k] * moving(m, from, to, k);
}

/* The next n frames through the note's filters: in stereo each side has its own, and y is 0 in mono. The right ones
 * start as a copy of the left ones, as both sides are the same until then. On the way back to mono the two sides' may
 * still differ when the sides no longer do, so the right side also moves over to the left one: neither way clicks. */
static void voice_filters(struct voice *v, const struct move *m, float *x, float *y, uint32_t n, float wide, float widen)
{
    const struct sound *s = &v->sound;
    struct lowpass_note own;
    const struct lowpass_note *low = &s->lowpass;
    int follows = s->lowpass.on && s->osc.follows;
    float open = follows ? s->lowpass.plain : 0.0f, opened = follows && m ? m->from->lowpass.plain : 0.0f;
    float plain[2][DRIFT_FRAMES];
    struct lowpass *left = &lowpasses[v->sides.lowpass[0]], *right = &lowpasses[v->sides.lowpass[1]];   /* (if s->lowpass.on) */
    if (y) {
        if (!v->two_sides)
            v->highband_right = v->highband;
        if (s->lowpass.on) {
            if (!v->two_sides)
                *right = *left;
            lowpass_follow(right, left);
        }
    }
    if (follows) {                       /* (what goes in and comes out moves outside the filter) */
        own = s->lowpass, own.drive = own.level = 1.0f, low = &own;
        if (open > 0.0f || opened > 0.0f) {
            memcpy(plain[0], x, n * sizeof x[0]);
            if (y)
                memcpy(plain[1], y, n * sizeof y[0]);
        }
        change_levels(x, y, m, m ? m->from->lowpass.drive : 0.0f, s->lowpass.drive, n);
    }
    if (s->lowpass.on && y)
        lowpass_run(right, low, y, n);
    if (s->lowpass.on)
        lowpass_run(left, low, x, n);
    if (follows)
        change_levels(x, y, m, m ? m->from->lowpass.level : 0.0f, s->lowpass.level, n);
    if (open > 0.0f || opened > 0.0f) {
        without_filter(x, plain[0], m, opened, open, n);
        if (y)
            without_filter(y, plain[1], m, opened, open, n);
    }
    if (m) {
        if (y)
            highband_moves(&v->highband_right, &m->from->highband, &s->highband, m->way, y, n);
        highband_moves(&v->highband, &m->from->highband, &s->highband, m->way, x, n);
    } else {
        if (y)
            highband_run(&v->highband_right, &s->highband, y, n);
        highband_run(&v->highband, &s->highband, x, n);
    }
    if (y)
        join_sides(x, y, n, wide, widen);
}

/* n frames of a line, before the last of its stage: how many there are */
INNER_LOOP uint32_t envelope_line(struct voice *restrict v, float *restrict levels, uint32_t n)
{
    float at = v->at;
    const float from = v->from, slope = v->slope, length = v->length;
    uint32_t k;
    for (k = 0; k < n && at + 1.0f < length; k++) {
        at += 1.0f;
        levels[k] = from + slope * at;
    }
    v->at = at;
    if (k)
        v->env = levels[k - 1u];
    return k;
}

/* The envelope of the next n frames of a voice, from frame i of the block on. Returns how many it has: the note may end before. */
static uint32_t voice_levels(struct voice *v, float *levels, uint32_t n)
{
    uint32_t k = 0, j;
    while (k < n && v->stage != V_FREE) {
        uint32_t some = n - k;           /* frames in which it only goes on: then envelope() sees what comes */
        if (v->stage != V_RELEASE)
            some = v->sound.hold > v->held + 1u ? least(some, v->sound.hold - v->held - 1u) : 0u;
        if (v->stage != V_SUSTAIN)
            some = envelope_line(v, levels + k, some);
        else
            for (j = 0; j < some; j++)
                levels[k + j] = v->env;
        v->held += v->stage != V_RELEASE ? some : 0u;
        k += some;
        if (k < n)
            levels[k++] = envelope(v);
    }
    return k;
}

/* And the same, if it is cut, with its fade. loud: another that fades with it, or 0. */
static uint32_t voice_fade(struct voice *v, uint32_t i, float *levels, float *loud, uint32_t n)
{
    uint32_t k;
    for (k = 0; k < n && v->cutting; k++) {
        if (i + k < v->cut)
            continue;
        v->fade -= 1.0f / (float)FADE;
        if (v->fade <= 0.0f)
            v->fade = 0.0f, v->stage = V_FREE, n = k + 1u;   /* (nothing after this frame) */
        levels[k] *= v->fade;
        if (loud)
            loud[k] *= v->fade;
    }
    return n;
}

/* This block of a drum hit into the bus of its place, from frame i on. */
static void drum_render(struct desk *d, struct voice *v, uint32_t i, uint32_t frames)
{
    const struct sound *s = &v->sound;
    float wave[2u * DRUM_FRAMES], levels[2u * DRUM_FRAMES];
    uint32_t k, n;
    for (; i < frames && v->stage != V_FREE; i += n) {
        core2_step();
        n = frames - i < 2u * DRUM_FRAMES ? frames - i : 2u * DRUM_FRAMES;
        n = voice_levels(v, levels, n);
        drum_run(&hits[v->sides.hit], &s->highband, &s->distort, wave, levels, n);
        n = voice_fade(v, i, levels, 0, n);
        spend(d, i, n, s->cost[0]);
        work(d != desks, n, s->cost[0]);
        for (k = 0; k < n; k++)
            levels[k] *= s->level;
        mix_note(d, &s->place, wave, 0, levels, i, n, 0.0f, 0.0f);
    }
}

/* What n frames of a voice put into its Part's fuzz. right: 0 in mono */
static inline __attribute__((always_inline)) void into_fuzz(float *restrict sum, const struct move *m, const struct sound *s, const float *wave,
                                                            const float *right, const float *levels, uint32_t n, float wide, float widen)
{
    uint32_t k;
    for (k = 0; !right && k < n; k++)
        sum[k] += wave[k] * moving(m, m ? m->from->into : 0.0f, s->into, k) * levels[k];
    for (k = 0; right && k < n; k++) {   /* (between mono and stereo, also between their levels) */
        float w = wide + widen * (float)k, one = moving(m, m ? m->from->into : 0.0f, s->into, k);
        float two = moving(m, m ? m->from->into_wide : 0.0f, s->into_wide, k);
        sum[k] += (wave[k] + right[k]) * (0.5f * one + (two - 0.5f * one) * w) * levels[k];
    }
}

SELDOM void into_fuzz_moving(float *sum, const struct move *m, const struct sound *s, const float *wave, const float *right,
                             const float *levels, uint32_t n, float wide, float widen)
{
    into_fuzz(sum, m, s, wave, right, levels, n, wide, widen);
}

/* Adds this block of one voice to the desk: to the bus of its place and, if its Part has a fuzz that runs, to that one's. To the
 * first then only what does not go there. */
static void voice_render(struct desk *d, struct voice *v, int fuzzed, uint32_t frames)
{
    const struct sound *s = &v->sound;
    const struct sound *was = v->moving != NO_MOVE ? &moves[v->moving].sound : 0;
    const struct fuzz *f = &fuzzes[s->part];
    struct fuzz_bus *bus = fuzzed ? &d->fuzz[s->part] : 0;
    float loud[DRIFT_FRAMES];            /* how much of its Part's fuzz it lets through */
    float wave[DRIFT_FRAMES], wave_right[DRIFT_FRAMES];   /* (the second, of a stereo sound only) */
    float levels[DRIFT_FRAMES];
    uint32_t i = v->delay, k, n, first;
    float wide, widen;                   /* how far from mono to stereo at the first of n frames, and by a frame */
    struct move move, *m = 0;            /* if a knob moves it in this block */
    uint32_t line;
    int stereo;
    if (v->ahead) {
        v->delay -= frames;              /* a later block's */
        v->soonest -= v->soonest < frames ? v->soonest : frames;
        v->cut -= v->cutting ? frames : 0u;   /* (it can be cut already, after it begins) */
        return;
    }
    if (is_drum(s->wave))
        drum_render(d, v, i, frames);
    while (i < frames && v->stage != V_FREE && !is_drum(s->wave)) {
        core2_step();
        if (!v->osc.straight) {
            float way = was ? move_way[i + DRIFT_FRAMES < APP_BLOCK ? i + DRIFT_FRAMES : APP_BLOCK] : 1.0f;
            if (s->osc.follows)
                oscillator_moves(&v->osc, was ? &was->osc : &s->osc, &s->osc, way);
            oscillator_drift(&v->osc);
            if (s->lowpass.on) {
                struct lowpass_note between;
                if (was)
                    between = lowpass_between(&was->lowpass, &s->lowpass, way);
                lowpass_aim(&lowpasses[v->sides.lowpass[0]], was ? &between : &s->lowpass, v->stage == V_RELEASE);
            }
        }
        n = oscillator_line(&v->osc, v->stage != V_RELEASE && v->held < s->hold ? s->hold - v->held : 0u);
        if (n > frames - i)
            n = frames - i;
        wide = v->osc.wide, widen = v->osc.widen;
        if (was)
            move = (struct move){was, move_way + i}, m = &move;
        stereo = oscillate(&v->osc, wave, wave_right, n);
        if (s->lowpass.on || highband_on(&s->highband))
            voice_filters(v, m, wave, stereo ? wave_right : 0, n, wide, widen);
        line = n, n = voice_levels(v, levels, n);
        for (k = 0; bus && k < n; k++)
            loud[k] = fm_minf(FUZZ_QUIET * levels[k], 1.0f);
        if (s->distort.on) {
            struct distort_note own;
            const struct distort_note *dirt = &s->distort;
            if (m) {                     /* (as for the low-pass) */
                own = s->distort, own.drive = own.level = 1.0f, own.round = blend(was->distort.round, s->distort.round, m->way[line]);
                dirt = &own;
                change_levels(wave, stereo ? wave_right : 0, m, was->distort.drive, s->distort.drive, line);
            }
            distort(&distorts[v->sides.distort[0]], stereo ? &distorts[v->sides.distort[1]] : 0, !v->two_sides, dirt,
                    wave, stereo ? wave_right : 0, levels, n, wide, widen);
            if (m)
                change_levels(wave, stereo ? wave_right : 0, m, was->distort.level, s->distort.level, line);
        }
        v->two_sides = (uint8_t)stereo;
        n = voice_fade(v, i, levels, bus ? loud : 0, n);
        spend(d, i, n, s->cost[stereo]);
        work(d != desks, n, s->cost[stereo]);
        if (bus) {
            if (m)
                into_fuzz_moving(bus->sum + i, m, s, wave, stereo ? wave_right : 0, levels, n, wide, widen);
            else
                into_fuzz(bus->sum + i, 0, s, wave, stereo ? wave_right : 0, levels, n, wide, widen);
            for (k = 0; k < n; k++) {
                bus->loud[i + k] = fm_maxf(bus->loud[i + k], loud[k]);
                levels[k] *= 1.0f - fuzz_wet_at(f, i + k);
            }
        }
        for (first = 0; bus && first < n && fuzz_wet_at(f, i + first) >= 1.0f; first++)
            ;                            /* (all of it goes into the fuzz) */
        if (first < n) {                 /* (its place moves in mix_out, or here in steps, on the way between mono and stereo) */
            struct move later;
            struct place between;
            int goes = m && s->alone;
            if (m)
                later = (struct move){was, m->way + first};
            change_level(levels + first, m ? &later : 0, m ? was->level : 0.0f, s->level, n - first);
            if (goes)
                between = place_between(&was->place, &s->place, m->way[line]);
            mix_note(d, goes ? &between : &s->place, wave + first, stereo ? wave_right + first : 0, levels + first, i + first, n - first,
                     wide + widen * (float)first, widen);
        }
        i += n;
    }
    v->delay = 0;
    v->cut = v->cut > frames ? v->cut - frames : 0u;
}

/* ------------------------------------------------ audio interrupt: the block --- */
/* in stereo in this block, or on its way there or back? */
static int voice_wide(const struct voice *v)
{
    return goes_wide(&v->sound) && ((supersaws_wide && !v->osc.mono) || v->osc.widened || v->osc.wide > 0.0f);
}

/* How far a core is with its share of a job. If the second one stops, the first goes on with it from the step that it had begun
 * (undo.c). */
static struct share {
    uint8_t begun;                       /* its desk is ready, and the rest here too */
    uint8_t done[VOICES];                /* rendered: they can be free by now */
    uint8_t mixed[VOICES];               /* by voice.together: all of them are in the mix */
    uint8_t fuzzed[PARTS];               /* its fuzz has run */
    uint8_t effects[SENDS];              /* and the effect */
    float left, cost;                    /* what the voices to render cost, about, and those rendered */
} shares[CORES];

static int keeps(uint32_t core) { return core && !due.lost; }   /* is it the second core that renders this? */

#define VOICE_STATE offsetof(struct voice, sound)
_Static_assert(sizeof(struct share) + VOICE_STATE + 2u * sizeof(struct lowpass) + 2u * sizeof(struct distort_side) +
               sizeof(struct mix_filled) + (7u + SENDS) * 4u * APP_BLOCK <= UNDO_BYTES, "keep_voice, of a voice that changes everything it can");

/* out: the two sides of the mix that change, or 0. sends: a mask of those that change */
static void keep_mix(struct desk *d, struct share *s, int mono, int sides, float **out, uint32_t sends)   /* and the share */
{
    uint32_t bytes = block.frames * 4u, e;
    undo_keep(s, sizeof *s, 0);
    undo_keep(&d->mix.filled, sizeof d->mix.filled, 0);
    if (mono)
        undo_keep(d->mix.mono, bytes, !d->mix.filled.has_mono);
    if (sides) {
        undo_keep(d->mix.sides[0], bytes, !d->mix.filled.has_sides);
        undo_keep(d->mix.sides[1], bytes, !d->mix.filled.has_sides);
    }
    if (out) {
        undo_keep(out[0], bytes, 0);
        undo_keep(out[1], bytes, 0);
    }
    for (e = 0; e < SENDS; e++)
        if (sends >> e & 1u)
            undo_keep(d->sends[e], bytes, 0);
}

/* before voice_render */
static void keep_voice(struct desk *d, struct share *s, struct voice *v)
{
    uint32_t i, bytes = block.frames * 4u, p = v->sound.part;
    int fuzzed = block.fuzzed[p], wide = voice_wide(v);
    int own = !v->ahead && !(fuzzed && fuzz_whole(&fuzzes[p]));   /* it goes into the mix by its own way too */
    float *out[2] = {d->left, d->right};
    keep_mix(d, s, own, own && wide, own && wide ? out : 0, own && wide ? v->sound.place.sends : 0u);
    undo_keep(v, VOICE_STATE, 0);
    for (i = 0; i < 2u; i++) {
        if (v->sides.lowpass[i] != NO_SIDE)
            undo_keep(&lowpasses[v->sides.lowpass[i]], sizeof lowpasses[0], 0);
        if (v->sides.distort[i] != NO_SIDE)
            undo_keep(&distorts[v->sides.distort[i]], sizeof distorts[0], 0);
    }
    if (v->sides.hit != NO_SIDE)
        undo_keep(&hits[v->sides.hit], sizeof hits[0], 0);
    if (fuzzed && !v->ahead) {
        undo_keep(d->fuzz[p].sum, bytes, 0);
        undo_keep(d->fuzz[p].loud, bytes, 0);
    }
    undo_ready();
}

/* A desk as it must be before a share of the block. The first one's mix is the block's, which is not empty, and only the second's
 * can still have what a job left when it failed. */
static void clear_mix(struct desk *d)
{
    uint32_t i;
    if (d != &desks[1])
        return;
    for (i = 0; i < block.frames; i++) {
        d->left[i] = d->right[i] = 0.0f;
        d->mix.mono[i] = d->mix.sides[0][i] = d->mix.sides[1][i] = 0.0f;
    }
    d->mix.filled.has_mono = d->mix.filled.has_sides = 0;
}

static void clear_desk(struct desk *d)
{
    uint32_t i, p;
    clear_mix(d);
    spend_again(d, SHARED_MONO | SHARED_SIDES);
    for (p = 0; p < PARTS; p++)
        for (i = 0; block.fuzzed[p] && i < block.frames; i++)
            d->fuzz[p].sum[i] = d->fuzz[p].loud[i] = 0.0f;
    for (p = 0; p < 2u; p++)
        for (i = 0; block.drums && i < block.frames; i++)
            d->drums[p][i] = 0.0f;
    for (p = 0; p < SENDS; p++)
        for (i = 0; block.effects[p] && i < block.frames; i++)
            d->sends[p][i] = 0.0f;
}

/* What a voice costs in this block, about, without its way into the mix. */
static float voice_costs(const struct voice *v)
{
    uint32_t from = v->delay, to = silent_in(v);
    if (v->ahead || from >= block.frames)
        return 0.0f;
    to = to < block.frames ? to : block.frames;
    return to > from ? (float)v->sound.cost[voice_wide(v)] * (float)(to - from) / (float)APP_BLOCK : 0.0f;
}

/* What late.c needs to know before the voices. */
static void plan_voices(void)
{
    uint32_t k, c;
    uint8_t mixed[VOICES] = {0};         /* by voice.together: 1 in mono, 2 in stereo */
    for (k = 0; k < PARTS; k++)
        block.part[k] = 0;
    for (c = 0; c < CORES; c++)
        block.cost[c] = 0.0f, block.took[c] = 0;
    see_voices();                        /* (they have begun: also for keep_in_time) */
    for (k = 0; k < VOICES; k++) {
        const struct voice *v = &voices[k];
        if (v->stage == V_FREE)
            continue;
        block.part[v->sound.part] += v->sound.cost[0];
        block.cost[v->core] += voice_costs(v);
        if (!v->ahead && !(mixed[v->together] & (1u << voice_wide(v)))) {
            mixed[v->together] |= (uint8_t)(1u << voice_wide(v));
            block.cost[v->core] += (float)way_costs(&v->sound.place, voice_wide(v));
        }
    }
    for (c = 0; c < CORES; c++) {
        const struct voice *v = weakest_of(0, 0, block.part, c, 0);
        block.last[c] = v ? (uint8_t)(v - voices) : VOICES;
    }
}

/* Before a core renders its next voice: if the block risks being late, the weakest that are left go, one after the other. left:
 * what they all cost, and it is what is left after that. done: the ones it has rendered since `begun`, which cost `cost`. */
static float keep_in_time(uint32_t core, float left, const uint8_t *done, float cost, uint32_t begun)
{
    while (at_risk(core, left, cost, begun)) {
        struct voice *v = weakest_of(0, 0, block.part, core, done);
        if (!v)
            break;
        left -= voice_costs(v);
        dropped[core] += !v->cutting;   /* (one that another note takes later only goes sooner) */
        cut_voice(v, 0);
        left += voice_costs(v);
    }
    return left;
}

/* A core's voices, those with the same place together: its job, whichever core runs it. The first core goes on with it where the
 * second stopped. */
static void render_voices(uint32_t core)
{
    struct desk *d = &desks[core];
    struct share *s = &shares[core];
    uint32_t k, j, turn, reached, last = block.last[core];
    uint32_t begun = work_clock(core);
    if (!s->begun) {
        clear_desk(d);
        s->left = block.cost[core];
        plat_cpu2_sync();
        s->begun = 1;
    }
    for (turn = 0; turn <= VOICES; turn++) {   /* (the group of the weakest at the end, and it at the end of the group) */
        uint8_t together;
        float mixes, *out[2] = {d->left, d->right};
        k = turn < VOICES ? turn : last;
        if (k == VOICES || voices[k].core != core || (voices[k].stage == V_FREE && !s->done[k]) || s->mixed[voices[k].together])
            continue;                    /* (the other core's first: it is changing the rest of them) */
        together = voices[k].together;
        if (turn < VOICES && last < VOICES && together == voices[last].together)
            continue;
        for (j = 0; j <= VOICES; j++) {
            struct voice *v = &voices[j < VOICES ? j : last];
            float costs;
            if ((j == VOICES && last == VOICES) || (j == last && j < VOICES) || v->core != core || v->stage == V_FREE ||
                v->together != together || s->done[v - voices])
                continue;
            s->left = keep_in_time(core, s->left, s->done, s->cost, begun);
            costs = voice_costs(v);
            if (keeps(core))
                keep_voice(d, s, v);
            voice_render(d, v, block.fuzzed[v->sound.part], block.frames);
            if (fail_second)
                second_stops();
            if (s->cost == 0.0f)
                work_stalls(core);
            s->done[v - voices] = 1;
            s->left -= costs, s->cost += costs;
            core2_step();
            if (keeps(core))
                undo_done();
        }
        if (is_drum(voices[k].sound.wave))
            out[0] = d->drums[0], out[1] = d->drums[1];
        if (keeps(core)) {
            int any = d->mix.filled.has_mono || d->mix.filled.has_sides;
            keep_mix(d, s, d->mix.filled.has_mono, d->mix.filled.has_sides, any ? out : 0, any ? voices[k].sound.place.sends : 0u);
            undo_ready();
        }
        mixes = (float)(d->mix.filled.has_mono ? way_costs(&voices[k].sound.place, 0) : 0u) +
                (float)(d->mix.filled.has_sides ? way_costs(&voices[k].sound.place, 1) : 0u);
        reached = d->mix.filled.to - d->mix.filled.from;
        s->left -= mixes, s->cost += mixes * (float)reached / (float)APP_BLOCK;
        work(core, reached, (uint32_t)mixes);
        mix_out(d, voices[k].sound.alone && voices[k].moving != NO_MOVE ? &moves[voices[k].moving].sound.place : 0, &voices[k].sound.place,
                out[0], out[1]);
        s->mixed[together] = 1;
        core2_step();
        if (keeps(core))
            undo_done();
    }
    block.took[core] += work_clock(core) - begun;
    block.cost[core] = s->cost;
}

/* does the Part's fuzz work at this frame, on some note? */
static inline int fuzz_works(uint32_t part, uint32_t frame)
{
    if (fuzz_wet_at(&fuzzes[part], frame) <= 0.0f)
        return 0;
    return desks[0].fuzz[part].loud[frame] > 0.0f || (cores == 2u && desks[1].fuzz[part].loud[frame] > 0.0f);
}

/* Which core runs what after the voices, once they are ready, as after_voices() planned it: block.fuzz_last, fuzz_core and
 * effect_core. By what each fuzz really does in this block: some end in it, and others begin. sends: the effects that run. */
static void share_after(uint32_t sends)
{
    struct { uint32_t cost; uint8_t *core; } last[PARTS + SENDS];
    uint32_t works[PARTS] = {0}, busy[CORES] = {0}, count[2] = {0}, n = 0, best = 0xFFFFFFFFu, take = 0, before, p, i, mask;
    for (p = 0; p < PARTS; p++) {
        block.fuzz_last[p] = block.fuzz_core[p] = 0;
        if (cores < 2u || !block.fuzzed[p])
            continue;
        for (i = 0; i < block.frames; i++)
            works[p] += (uint32_t)fuzz_works(p, i);
        block.fuzz_last[p] = !fuzz_sends(&fuzzes[p]);
        count[block.fuzz_last[p]]++;
    }
    for (i = 0; i < SENDS; i++)
        block.effect_core[i] = 0;
    if (cores < 2u)
        return;
    for (before = dry_before(count[0], count[1], sends, block.drums); before; before--) {
        uint32_t longest = PARTS;
        for (p = 0; p < PARTS; p++)
            if (block.fuzz_last[p] && (longest == PARTS || works[p] > works[longest]))
                longest = p;
        block.fuzz_last[longest] = 0;
    }
    for (i = 0; i < PARTS; i++) {        /* the longest first, each to the core with less to do */
        uint32_t longest = PARTS, core = busy[1] < busy[0];
        for (p = 0; p < PARTS; p++)
            if (!block.fuzz_last[p] && works[p] && (longest == PARTS || works[p] > works[longest]))
                longest = p;
        if (longest == PARTS)
            break;
        block.fuzz_core[longest] = (uint8_t)core;
        busy[core] += works[longest];
        works[longest] = 0;
    }
    for (p = 0; p < PARTS; p++)          /* then the rest, as well as it can be shared out */
        if (block.fuzz_last[p])
            last[n].cost = works[p] * (COST_WHOLE_FUZZ + COST_DUCK) / block.frames, last[n++].core = &block.fuzz_core[p];
    for (i = 0; i < SENDS; i++)
        if (sends >> i & 1u)
            last[n].cost = effect_cost(i), last[n++].core = &block.effect_core[i];
    for (mask = 1u << n; mask--;) {      /* (all on the second core first, as the first has more to do besides) */
        uint32_t cost[CORES] = {block.drums ? COST_DRUMS : 0u, 0};
        for (i = 0; i < n; i++)
            cost[mask >> i & 1u] += last[i].cost;
        cost[0] = cost[0] > cost[1] ? cost[0] : cost[1];
        if (cost[0] < best)
            best = cost[0], take = mask;
    }
    for (i = 0; i < n; i++)
        *last[i].core = take >> i & 1u;
}

/* A Part's fuzz, on what both cores left at their desks. */
static void render_fuzz(uint32_t core, uint32_t p)
{
    struct desk *d = &desks[core];
    struct share *s = &shares[core];
    const struct fuzz_bus *a = &desks[0].fuzz[p], *b = cores == 2u ? &desks[1].fuzz[p] : 0;
    uint32_t i, rest;
    int ducked;
    if (keeps(core)) {
        float *out[2] = {d->left, d->right};
        keep_mix(d, s, 0, 0, out, fuzz_sends(&fuzzes[p]));
        undo_keep(&fuzzes[p], sizeof fuzzes[p], 0);
        undo_ready();
    }
    ducked = fuzz_ducked(&fuzzes[p], d->duck, block.frames);
    rest = sends_cost(fuzz_sends(&fuzzes[p])) + (ducked ? COST_DUCK : 0u);
    for (i = 0; i < block.frames; i++)
        if (fuzz_works(p, i))
            spend_fuzz(d, i, !fuzz_sends(&fuzzes[p]), block.fuzz_last[p], rest);
    work(core, block.frames, COST_WHOLE_FUZZ + rest);
    fuzz_run(&fuzzes[p], a, b, d->left, d->right, d->sends, ducked ? d->duck : 0, &d->room.fuzz, block.frames);
    s->cost += (float)(COST_WHOLE_FUZZ + rest);
    s->fuzzed[p] = 1;
    core2_step();
    if (keeps(core))
        undo_done();
}

/* Its desk, before a core's share of what comes after the voices: they were added up already. */
static void begin_share(uint32_t core)
{
    if (shares[core].begun)
        return;
    clear_mix(&desks[core]);
    plat_cpu2_sync();
    shares[core].begun = 1;
}

static void end_share(uint32_t core, uint32_t begun)
{
    block.cost[core] += shares[core].cost;
    block.took[core] += work_clock(core) - begun;
}

static void render_own_fuzzes(uint32_t core, int last)
{
    uint32_t p;
    for (p = 0; p < PARTS; p++)
        if (block.fuzzed[p] && block.fuzz_last[p] == last && block.fuzz_core[p] == core && !shares[core].fuzzed[p])
            render_fuzz(core, p);
}

/* A core's share of the fuzzes that the effects wait for. */
static void render_fuzzes(uint32_t core)
{
    uint32_t begun = work_clock(core);
    begin_share(core);
    render_own_fuzzes(core, 0);
    end_share(core, begun);
}

/* The drum Part's saturation, on what both cores left at their desks. The first core's. */
static void render_drums(void)
{
    uint32_t i, side;
    int two = cores == 2u;
    for (i = 0; !drum_part.runs && i < block.frames && desks[0].drums[0][i] == 0.0f && desks[0].drums[1][i] == 0.0f &&
                (!two || (desks[1].drums[0][i] == 0.0f && desks[1].drums[1][i] == 0.0f)); i++)
        ;                                /* (it is counted from the first sound on) */
    spend_last(&desks[0], LAST_DRUMS, i, block.frames - i, COST_DRUMS);
    work(0, block.frames, COST_DRUMS);
    shares[0].cost += (float)COST_DRUMS;   /* (its time counts too: without this the core would pass for slow, learn_pace) */
    for (side = 0; side < 2u; side++)
        drums_out(side, desks[0].drums[side], two ? desks[1].drums[side] : 0, side ? desks[0].right : desks[0].left, block.frames);
    drum_part.runs = part_sounds(0) || fm_fabsf(drum_part.lows[0]) > DRUM_PART_RESTS || fm_fabsf(drum_part.lows[1]) > DRUM_PART_RESTS;
    if (!drum_part.runs)
        drum_part.lows[0] = drum_part.lows[1] = 0.0f;
}

/* An effect, on what both cores left at their desks. It writes a copy of its state, and puts it in place at the end: if the
 * second core stops in the middle, the first does it again whole. So a line's spans of this block are not read back within
 * it (space.c). */
static void render_effect(uint32_t core, uint32_t e)
{
    struct desk *d = &desks[core];
    struct share *s = &shares[core];
    const float *send = desks[0].sends[e], *more = cores == 2u ? desks[1].sends[e] : 0;
    union { struct delay delay; struct reverb reverb; } next;
    uint32_t i, k, cost;
    int runs;
    if (keeps(core)) {
        float *out[2] = {d->left, d->right};
        keep_mix(d, s, 0, 0, out, 0);
        if (e == S_DELAY)
            undo_keep(&delay, sizeof delay, 0);
        else
            undo_keep(&reverb, sizeof reverb, 0);
        undo_ready();
    }
    if (e == S_DELAY)
        next.delay = delay, runs = delay.runs;
    else
        next.reverb = reverb, runs = reverb.runs;
    for (i = 0; !runs && i < block.frames && send[i] == 0.0f && (!more || more[i] == 0.0f); i++)
        ;                                /* (it is counted from the first sound on) */
    if (e == S_DELAY) {
        if (!runs)
            delay_starts(&next.delay);
        cost = COST_DELAY + (delay_moves(&next.delay) ? COST_DELAY_MOVE : 0u);
    } else {
        if (!runs)
            reverb_starts(&next.reverb);
        cost = COST_REVERB;
    }
    spend_last(d, e, i, block.frames - i, cost);
    work(core, block.frames, cost);
    for (i = 0; i < block.frames; i += LINE_SPAN) {
        float both[LINE_SPAN];
        for (k = 0; k < LINE_SPAN; k++)
            both[k] = more ? send[i + k] + more[i + k] : send[i + k];
        if (e == S_DELAY)
            delay_run(&next.delay, both, d->left + i, d->right + i);
        else
            reverb_run(&next.reverb, both, d->left + i, d->right + i, d->room.lines);
        core2_step();
    }
    if (e == S_DELAY)
        delay = next.delay;
    else
        reverb = next.reverb;
    s->cost += (float)cost;
    s->effects[e] = 1;
    core2_step();
    if (keeps(core))
        undo_done();
}

/* A core's share of the rest: the drum Part, which is the first core's, the fuzzes that no effect waits for, and the effects. */
static void render_last(uint32_t core)
{
    uint32_t e, begun = work_clock(core);
    begin_share(core);
    if (!core && block.drums)
        render_drums();
    render_own_fuzzes(core, 1);
    for (e = 0; e < SENDS; e++)
        if (block.effects[e] && block.effect_core[e] == core && !shares[core].effects[e])
            render_effect(core, e);
    end_share(core, begun);
}

#ifdef PLAT_HOST
static uint32_t recorded;                /* the frames in the recording (record) */
static uint32_t failed_at;               /* when the block began in which the second core failed, */
static const char *failed_in;            /* and what it was doing */
static void second_failed(void (*job)(uint32_t))
{
    failed_at = recorded, failed_in = job == render_fuzzes ? "fuzzes" : job == render_last ? "last" : "voices";
}
#else
#define second_failed(job) ((void)0)
#endif

/* Both cores' shares of a job, or with `both` 0 only the first's, into the mix. If the second core fails, the first does the rest
 * of its share too: the block is whole, but it may end late. */
static void share_out(void (*job)(uint32_t), int both)
{
    uint32_t i;
    int second;
    memset(shares, 0, sizeof shares);
    if (!both) {
        job(0);
        return;
    }
    undo_forget();
    second = second_starts(job);
    job(0);
    if (!second || plat_cpu2_wait() != 0) {
        work_together();
        undo_put_back();
        if (!due.lost)
            second_failed(job);
        due.lost = 1;
        job(1);
    }
    work_together();
    for (i = 0; i < block.frames; i++) {
        desks[0].left[i] += second_mix[0][i];
        desks[0].right[i] += second_mix[1][i];
    }
}

#ifdef PLAT_HOST
/* The most since the "load" command last asked: that a frame cost each core, with what comes after the voices shared out as
 * the budget counts it; and that a whole block took, from its start to the end of the core that ended last. */
static uint32_t spent_most[CORES], spent_whole;

static void spend_block(uint32_t frames)
{
    uint32_t i, c, e, whole, voices_took[CORES] = {0}, fuzzes_took[CORES] = {0}, last_took[CORES];
    for (i = 0; i < frames; i++) {
        uint32_t fuzzed = desks[0].fuzzes[i] + desks[1].fuzzes[i], dry = desks[0].dry[i] + desks[1].dry[i], last[LASTS], after, before;
        for (e = 0; e < LASTS; e++)
            last[e] = desks[0].last[e][i] + desks[1].last[e][i];
        /* (as if this frame's fuzzes were all that the block has, as the budget counts them. In a block in which another begins
         * they can be shared out in another way: the whole block, below, is as it was) */
        before = dry_before(fuzzed, dry, last[S_DELAY] + last[S_ROOM], last[LAST_DRUMS] != 0u);
        after = cores == 2u ? (fuzzed + before + 1u) / 2u * COST_WHOLE_FUZZ + last_cost(dry - before, COST_WHOLE_FUZZ, last[LAST_DRUMS], last)
                            : (fuzzed + dry) * COST_WHOLE_FUZZ + last[S_DELAY] + last[S_ROOM] + last[LAST_DRUMS];
        for (c = 0; c < CORES; c++) {
            uint32_t all = desks[c].spent[i] + (c ? 0u : COST_ALWAYS) + (cores == 2u ? COST_SECOND : 0u);
            voices_took[c] += all, fuzzes_took[c] += desks[c].fuzzes[i] * COST_WHOLE_FUZZ;
            all += c && cores < 2u ? 0u : after;
            spent_most[c] = all > spent_most[c] ? all : spent_most[c];
        }
    }
    for (c = 0; c < CORES; c++) {
        voices_took[c] -= desks[c].later[LATER_FUZZES];
        fuzzes_took[c] += desks[c].later[LATER_FUZZES], last_took[c] = desks[c].later[LATER_LAST];
        memset(desks[c].spent, 0, sizeof desks[c].spent);
        memset(desks[c].fuzzes, 0, sizeof desks[c].fuzzes);
        memset(desks[c].dry, 0, sizeof desks[c].dry);
        memset(desks[c].last, 0, sizeof desks[c].last);
        memset(desks[c].later, 0, sizeof desks[c].later);
    }
    whole = (voices_took[0] > voices_took[1] ? voices_took[0] : voices_took[1]) +
            (fuzzes_took[0] > fuzzes_took[1] ? fuzzes_took[0] : fuzzes_took[1]) +
            (last_took[0] > last_took[1] ? last_took[0] : last_took[1]);
    whole = (whole + frames - 1u) / frames;
    spent_whole = whole > spent_whole ? whole : spent_whole;
}
#else
#define spend_block(frames) ((void)0)
#endif

/* adds this block of the timed notes to the mix, one value a frame on each side */
static void notes_render(float *left, float *right, uint32_t frames)
{
    uint32_t p, k, wet = 0, dry = 0, sends = 0, dearest = COST_DUCK;
    int second = 0, before[CORES] = {0}, last[CORES] = {0};
    timeline(frames);
    if (cores == 2u && (!plat_cpu2_on() || one_core))
        lose_core();
    else if (BENCH && cores == 1u && !one_core && plat_cpu2_on())
        cores = 2, supersaws_wide = 1;   /* (only that switch brings it back) */
    if (BENCH && one_core == 2u)
        supersaws_wide = 1;
    obey_releases();
    obey_keys();
    knobs_take();
    place_ahead(frames);
    take_in_notes(frames);
    begin_notes(frames);
    desks[0].left = left, desks[0].right = right;
    desks[1].left = second_mix[0], desks[1].right = second_mix[1];
    block.frames = frames;
    for (p = 0; p < PARTS; p++)
        block.fuzzed[p] = (uint8_t)(fuzz_runs(&fuzzes[p]) && part_sounds(p));
    for (p = 0; p < PARTS; p++) {
        uint32_t mask = block.fuzzed[p] ? fuzz_sends(&fuzzes[p]) : 0u, out = sends_cost(mask) + COST_DUCK;
        sends |= mask, dearest = out > dearest ? out : dearest;
        *(mask ? &wet : &dry) += block.fuzzed[p];
    }
    block.drums = (uint8_t)(drum_part.runs || part_sounds(0));
    for (k = 0; k < VOICES; k++) {
        second |= voices[k].stage != V_FREE && voices[k].core;
        sends |= voices[k].stage != V_FREE && !voices[k].ahead ? voices[k].sound.place.sends : 0u;
    }
    sends |= effects_running();
    for (p = 0; p < SENDS; p++)
        block.effects[p] = (uint8_t)(sends >> p & 1u);
    if (cores == 2u && !second)          /* (its desk is read all the same) */
        clear_desk(&desks[1]);
    plan_voices();
    due.after = (float)after_voices(wet, dry, dearest, sends, block.drums, cores == 2u);
    count(&figures.plan, &figures.plan_worst, work_clock(0) - due.started);
    work_together();                     /* (the second core begins only now) */
    work(0, APP_BLOCK, COST_FIXED);      /* (the screen, USB and the rest, which interrupt the first) */
    share_out(render_voices, second);
    share_after(sends);
    for (p = 0; p < PARTS; p++)
        if (block.fuzzed[p])
            (block.fuzz_last[p] ? last : before)[block.fuzz_core[p]] = 1;
    for (p = 0; p < SENDS; p++)
        if (block.effects[p])
            last[block.effect_core[p]] = 1;
    if (before[0] || before[1])
        share_out(render_fuzzes, before[1]);
    if (last[0] || last[1] || block.drums)
        share_out(render_last, last[1]);
    ducks_end(frames);
    knobs_moved();
    for (k = 0; k < cores; k++)
        learn_pace(k, block.cost[k], (float)block.took[k] * (10000.0f / BLOCK_TICKS));
    count(&figures.second, &figures.second_worst, block.took[1]);
    figures.cost[0] += (uint32_t)block.cost[0] + COST_ALWAYS + (cores == 2u ? COST_SECOND : 0u);
    figures.cost[1] += (uint32_t)block.cost[1];
    work(0, APP_BLOCK, limited ? COST_LIMITER : 0u);   /* (it comes next, in app_render) */
    spend_block(frames);
}

/* -------------------------------------------------------- simulator only --- */
#ifdef PLAT_HOST
/* What the app plays, after MASTER, into a stereo WAV: the simulator's own "wav" is for scripts, and its --serve mode
 * has none. "record FILE" starts, "record stop" ends it (link.c's app_host_cmd). 16 bits, or with "record24 FILE" the
 * app's own 24, unchanged: 16 bits have more noise of their own than the Synth may have (tests/limits.py). */
static FILE *recording;
static int record_bytes, record_usb;     /* a sample's: 2 or 3; the USB recording, not what the app plays */

static void record_word(uint32_t v, int bytes)
{
    while (bytes--)
        fputc((int)(v & 0xFFu), recording), v >>= 8;
}

static void record_header(void)
{
    uint32_t frame = 2u * (uint32_t)record_bytes;
    fseek(recording, 0, SEEK_SET);
    fwrite("RIFF", 1, 4, recording), record_word(36u + recorded * frame, 4);
    fwrite("WAVEfmt ", 1, 8, recording), record_word(16, 4), record_word(1, 2), record_word(2, 2);
    record_word((uint32_t)AUDIO_RATE, 4), record_word((uint32_t)AUDIO_RATE * frame, 4), record_word(frame, 2);
    record_word(frame * 4u, 2);
    fwrite("data", 1, 4, recording), record_word(recorded * frame, 4);
}

static int record_start(const char *path, int bytes, int usb)
{
    if (recording)
        return 0;
    recording = fopen(path, "wb");
    recorded = 0, record_bytes = bytes, record_usb = usb;
    if (recording)
        record_header();
    return recording != 0;
}

static void record_stop(void)
{
    if (!recording)
        return;
    record_header();
    fclose(recording);
    recording = 0;
}

static void record(const int32_t *lr, const int32_t *usb, uint32_t n)
{
    uint32_t i;
    if (!recording)
        return;
    for (i = 0; i < 2u * n; i++)
        record_word(record_usb ? (uint32_t)((usb[i] + 128) >> 8)       /* (as the FM-1 sends it) */
                    : record_bytes == 3 ? (uint32_t)lr[i]
                                      : (uint32_t)(int16_t)((float)lr[i] / 8388608.0f * 32767.0f), record_bytes);
    recorded += n;
}

static void log_line_print(const char *t) { printf("log %s\n", t); }

/* the commands about voices, their budget and the cores, as link.c lists them. 0: not one of these */
static int notes_host_cmd(const char *what, const char *value, const char *more)
{
    uint32_t i;
    if (!strcmp(what, "costs")) {
#define X(name, cost, from) printf("cost " #name " %u " #from "\n", (unsigned)(cost));
        COSTS(X)
#undef X
    } else if (!strcmp(what, "ceiling"))
        ceiling = (uint32_t)strtoul(value, 0, 10);
    else if (!strcmp(what, "load")) {
        printf("load %u %u %u %u %u\n", spent_most[0] > spent_most[1] ? spent_most[0] : spent_most[1], ceiling, spent_most[0],
               spent_most[1], spent_whole);
        spent_most[0] = spent_most[1] = spent_whole = 0;
    } else if (!strcmp(what, "taken")) {
        for (i = 0; i < taken_n; i++)
            printf("%s\n", taken_kept[i]);
        taken_n = 0;
    } else if (!strcmp(what, "take"))
        take_oldest = !strcmp(value, "oldest");
    else if (!strcmp(what, "cores")) {
        plat_cpu2_set(value[0] == '2');
        if (value[0] == '2')
            cores = 2, supersaws_wide = 1;
        else
            lose_core();
    } else if (!strcmp(what, "slow")) {
        slow = (uint32_t)strtoul(value, 0, 10);
    } else if (!strcmp(what, "stall")) {
        stall = (uint32_t)strtoul(value, 0, 10);
    } else if (!strcmp(what, "guard")) {
        guarded = *value != '0';
    } else if (!strcmp(what, "fullest")) {
        printf("fullest room %u of %u frames %u of %u\n", room_most, WAITING_ROOM, frames_most, FRAMES_WAITING);
    } else if (!strcmp(what, "starts")) {
        printf("starts %u\n", (unsigned)starts_most);
        starts_most = 0;
    } else if (!strcmp(what, "pace")) {
        printf("pace %.3f %.3f\n", (double)pace[0], (double)pace[1]);
    } else if (!strcmp(what, "work")) {
        printf("work %u %u %u\n", work_worst, took_too_long, voices_dropped());
        work_worst = 0;
    } else if (!strcmp(what, "load_log")) {
        app_log(log_line_print);
    } else if (!strcmp(what, "cores_now")) {
        printf("cores %u\n", (unsigned)cores);
    } else if (!strcmp(what, "core2_failed")) {
        printf("failed %u %s\n", failed_at, failed_in);
    } else if (!strcmp(what, "core2")) {
        core2.job = !strcmp(value, "misread_fuzz") ? render_fuzzes : !strcmp(value, "misread_last") ? render_last : 0;
        core2.later = !strcmp(value, "later");
        core2.misread = !strncmp(value, "misread", 7);
        core2.steps = !strcmp(value, "fault") ? (uint32_t)strtoul(more, 0, 10) : 0u;
    }
    else
        return 0;
    return 1;
}
#else
#define record(lr, usb, n) ((void)0)
#endif
