/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Timed notes (protocol/protocol.md, section 7; docs/adr/0005): the waiting room, where the main loop leaves the notes
 * of the Library's bundles, and the voices, which the audio interrupt starts at the sample of each note's time. Every
 * note has its own oscillator (oscillators.c), filters (lowpass.c, highband.c), envelope, level and pan (controls.c),
 * on one pool of voices. The notes of a Part with a fuzz go into it together (fuzz.c). Included by app.c, after link.c,
 * whose clock24 it shares.
 *
 * The waiting room has no lock. A slot with `full` 0 belongs to the main loop, which fills it, then sets `full`; one with
 * `full` 1 belongs to the audio interrupt, which reads it, then clears `full`. The audio interrupt never waits for the
 * main loop, and on the FM-1 the main loop never runs inside it. */

#define WAITING_ROOM 64u                 /* timed records waiting for their time: at least 64 (protocol.md, section 10) */
#define VOICES 8u                        /* stage 1: one pool for every note, until the voice budget (stage 2) */
#define CLOCK_PER_FRAME ((float)PLAT_TICKS_PER_US * 1000000.0f / AUDIO_RATE)   /* clock24 counts in one frame */
#define NOTE_LEVEL (0.25f * 8388607.0f)  /* a note at gain 1, before MASTER: no limiter yet */
#define SHORTEST 0.001f                  /* s: no part of an envelope is shorter, so that none clicks */
#define FADE 128u                        /* frames, 3 ms: how a voice ends when another note takes it, or on a panic */
/* Voices that fade after another note took theirs. Each lasts less than a block to its cut and FADE more, so one from
 * two blocks ago has ended: at most VOICES from the last block and VOICES from this one. */
#define FADING (2u * VOICES)
#define SNAP_CLOCK (20u * 1000u * PLAT_TICKS_PER_US)   /* a block this far from where it was expected: start again */
#define LOCKING_BLOCKS 64u               /* the first blocks follow clock24 fast, the rest slowly: an even timeline */

/* what a voice needs of its note, worked out by the main loop */
struct sound {
    uint8_t part, wave;
    float step;                          /* phase a frame (pitch) */
    float width, drift;                  /* a pulse's width, as a part of its cycle; cents */
    float pw;                            /* the pulse's control, for a note that slides */
    struct slide slide;                  /* its pitch envelope and vibrato */
    float detune, spread;                /* a supersaw's: semitones; 0..1 */
    uint8_t saws;                        /* and how many it has */
    float left, right;                   /* level on each side: the wave's, gain, postgain and pan */
    float own[2], other[2];              /* the same for a stereo sound: how much of its own side, left and right, and
                                          * of the other side each one gets */
    float attack, decay, release;        /* frames */
    float sustain;                       /* level, 0..1 */
    uint32_t hold;                       /* frames from the start to the release */
    struct lowpass_note lowpass;
    struct highband_note highband;
    struct distort_note distort;
    struct fuzz_note fuzz;               /* what its Part takes from it, */
    float into, into_wide;               /* and its own level into the fuzz: in mono, and what each side of a stereo one is */
};                                       /* multiplied by */

struct waiting {
    volatile uint8_t full;
    uint8_t generation;                  /* the release count when it came: an older one is forgotten */
    uint8_t at_once;                     /* late: the next block's first frame */
    uint32_t clock;                      /* clock24 at which it starts */
    uint32_t number;                     /* the order the notes came in */
    struct sound sound;
};
static struct waiting room[WAITING_ROOM];
static volatile uint8_t generation;      /* counts release records: the main loop's, read by the audio interrupt */
static volatile uint8_t panics;          /* counts app_panic, in the same way */

enum { V_FREE, V_ATTACK, V_DECAY, V_SUSTAIN, V_RELEASE };
struct voice {
    uint8_t stage;
    uint8_t cutting;                     /* from frame `cut` of this block on, `fade` goes to 0 and the voice ends */
    uint32_t delay;                      /* frames of this block before it starts */
    uint32_t cut;
    uint32_t held;                       /* frames since it started */
    uint32_t serial;                     /* the order it started in: the oldest is taken first */
    float env, fade;
    float from, slope, to, at, length;   /* the line that env follows in this stage: at counts its frames */
    struct oscillator osc;
    struct lowpass lowpass, lowpass_right;   /* (the second, of a stereo sound only) */
    struct highband highband, highband_right;
    uint8_t two_sides;                   /* the second ones are in use */
    struct distort distort;
    struct sound sound;
};
static struct voice voices[VOICES];      /* the audio interrupt's own, as everything below */
static struct voice fading[FADING];      /* voices that another note took, on their way out */
static uint32_t serial;
static uint8_t generation_seen, panics_seen;
static uint32_t block_clock;             /* clock24 at the start of this block, as the timeline has it */
static float block_frac;                 /* and the fraction of a count */
static uint32_t blocks_locked;           /* 0: no timeline yet */

/* ------------------------------------------------------------- main loop --- */
static float frames_of(float seconds) { return fm_maxf(seconds, SHORTEST) * AUDIO_RATE; }

/* The level on each side of a supersaw, which has sides of its own: Web Audio's law for a stereo sound, whose centre is
 * as loud as no pan (protocol.md, section 8). While it plays in mono, each side is as loud as it would be in stereo. */
static void place_sides(struct sound *s, const struct controls *c, float level)
{
    float pan = c->pan == PAN_NONE ? 0.5f : fm_minf(c->pan, 1.0f), alike = fm_sqrtf(1.0f - s->spread * s->spread);
    float turn = fm_minf(pan, 1.0f - pan) * FM_PI, mono[2];
    uint32_t to = pan > 0.5f, k;         /* the side it goes towards, which gets some of the other */
    s->own[to] = 1.0f, s->other[to] = pan == 0.5f ? 0.0f : fm_cosf(turn);
    s->own[!to] = pan == 0.5f ? 1.0f : fm_sinf(turn), s->other[!to] = 0.0f;
    for (k = 0; k < 2u; k++) {
        float a = s->own[k], b = s->other[k];
        mono[k] = level * fm_sqrtf(a * a + b * b + 2.0f * a * b * alike);   /* (the two sides share some of their sound) */
        s->own[k] *= level, s->other[k] *= level;
    }
    s->left = mono[0], s->right = mono[1];
}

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

/* The level on each side, from the wave's own. */
static void place(struct sound *s, const struct controls *c, float level, float gain)
{
    float left, right;
    if (has_sides(s->wave)) {
        place_sides(s, c, level * gain * c->postgain * NOTE_LEVEL);
        return;
    }
    level *= gain * c->postgain * NOTE_LEVEL;
    pan_mono(c->pan, &left, &right);
    s->left = level * left;
    s->right = level * right;
}

/* The note into its Part's fuzz, at `level`; pan and postgain then belong to the Part, after the fuzz. The fuzz is mono: a
 * stereo sound goes in as loud as it is in mono. */
static void place_in_part(struct sound *s, const struct controls *c, float level)
{
    float left, right;
    pan_mono(c->pan, &left, &right);
    fuzz_note(&s->fuzz, c->fuzz, left * c->postgain * NOTE_LEVEL, right * c->postgain * NOTE_LEVEL);
    s->into = level * FUZZ_IN;
    s->into_wide = has_sides(s->wave) ? s->into / fm_sqrtf(2.0f + 2.0f * fm_sqrtf(1.0f - s->spread * s->spread)) : 0.0f;
}

static void slide_note(struct slide *s, const struct controls *c, uint8_t wave)
{
    s->env = c->penv;
    s->attack = frames_of(c->pattack);
    s->decay = c->pdecay > 0.0f ? frames_of(c->pdecay) : 0.0f;
    s->vib = c->vib / AUDIO_RATE;
    s->depth = c->vib > 0.0f ? c->vibmod : 0.0f;
    s->on = has_pitch(wave) && (s->env != 0.0f || s->depth > 0.0f);
}

/* A note into the waiting room. 0: the room is full, and the note is dropped. */
static int notes_wait(uint32_t clock, int at_once, uint32_t part, uint8_t wave, float pitch, float duration,
                      const struct controls *c)
{
    static uint32_t number;
    struct sound *s;
    float level = wave_level[wave], own = 1.0f, in;
    uint32_t k;
    for (k = 0; k < WAITING_ROOM && room[k].full; k++)
        ;
    if (k == WAITING_ROOM)
        return 0;
    room[k].generation = generation;
    room[k].at_once = (uint8_t)at_once;
    room[k].clock = clock;
    room[k].number = number++;
    s = &room[k].sound;
    s->part = (uint8_t)part;
    s->wave = wave;
    s->drift = c->drift;
    s->step = 440.0f * fm_exp2f((pitch - 69.0f) / 12.0f) / AUDIO_RATE;
    s->width = 0.5f;                     /* a square's */
    s->pw = c->pw;
    slide_note(&s->slide, c, wave);
    if (wave == W_PULSE)                 /* (one that slides works out its own level as it goes) */
        s->width = pulse_width(c->pw, s->step, s->slide.on ? &own : &level);
    s->saws = (uint8_t)fm_clampf(c->unison, 1.0f, (float)SAWS);
    s->detune = c->detune;
    s->spread = s->saws > 1u ? fm_minf(c->spread, 1.0f) : 0.0f;
    s->hold = (uint32_t)(duration * AUDIO_RATE + 0.5f);
    s->attack = frames_of(c->attack);
    s->decay = frames_of(c->decay);
    s->sustain = fm_minf(c->sustain, 1.0f);
    s->release = frames_of(c->release);
    lowpass_note(&s->lowpass, c, level, (float)s->hold);
    highband_note(&s->highband, c);
    in = s->lowpass.on ? 1.0f : level;   /* (the filter has the wave's level already) */
    distort_note(&s->distort, c, wave, s->width, level * own, in);
    if (s->distort.on)
        place(s, c, 1.0f, 1.0f);         /* (the distortion has applied the wave's level and the gain) */
    else
        place(s, c, in, c->gain);
    place_in_part(s, c, s->distort.on ? 1.0f : in * c->gain);
    PUBLISH();
    room[k].full = 1;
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

/* the voice a new note takes: a free one, else the quietest released one, else the oldest */
static struct voice *voice_for(void)
{
    struct voice *best = 0;
    uint32_t k;
    for (k = 0; k < VOICES; k++) {
        struct voice *v = &voices[k];
        if (v->stage == V_FREE)
            return v;
        if (!best || (v->stage == V_RELEASE) > (best->stage == V_RELEASE) ||
            ((v->stage == V_RELEASE) == (best->stage == V_RELEASE) &&
             (v->stage == V_RELEASE ? v->env < best->env : v->serial < best->serial)))
            best = v;
    }
    return best;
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
    if (v->stage == V_FREE || v->cutting)
        return;
    v->cutting = 1;
    v->cut = frame;
}

/* What another note takes away from v at this frame goes on in `fading`, so that it does not click. */
static void fade_out(const struct voice *v, uint32_t frame)
{
    uint32_t k;
    if (v->stage == V_FREE || v->env <= 0.0f)
        return;                          /* silent, or not yet started */
    for (k = 0; k < FADING; k++)
        if (fading[k].stage == V_FREE) {
            fading[k] = *v;
            cut_voice(&fading[k], frame);
            return;
        }
}

/* does any note of this Part sound? */
static int part_sounds(uint32_t part)
{
    uint32_t k;
    for (k = 0; k < VOICES; k++)
        if (voices[k].stage != V_FREE && voices[k].sound.part == part)
            return 1;
    for (k = 0; k < FADING; k++)
        if (fading[k].stage != V_FREE && fading[k].sound.part == part)
            return 1;
    return 0;
}

/* A Part's latest note in this block, which its fuzz follows: of those at the same frame, the last that came. */
struct latest { uint32_t any, at, number; struct fuzz_note fuzz; };

static int is_later(const struct latest *l, uint32_t at, uint32_t number)
{
    return !l->any || at > l->at || (at == l->at && (int32_t)(number - l->number) > 0);
}

/* the notes whose time falls in this block of `frames`, into voices */
static void start_notes(uint32_t frames)
{
    struct latest latest[PARTS];
    uint8_t sounded[PARTS];
    uint32_t k;
    uint8_t g = generation;
    for (k = 0; k < PARTS; k++)
        latest[k].any = 0, sounded[k] = (uint8_t)part_sounds(k);
    if (g != generation_seen) {
        generation_seen = g;
        for (k = 0; k < VOICES; k++)
            release_voice(&voices[k]);
    }
    g = panics;
    if (g != panics_seen) {
        panics_seen = g;
        for (k = 0; k < VOICES; k++)
            cut_voice(&voices[k], 0);
    }
    g = generation_seen;
    for (k = 0; k < WAITING_ROOM; k++) {
        struct waiting *w = &room[k];
        struct voice *v;
        uint32_t delay;
        float at;
        if (!w->full)
            continue;
        PUBLISH();
        if (w->generation != g) {
            w->full = 0;                 /* forgotten by a release */
            continue;
        }
        at = w->at_once ? 0.0f : (float)(int32_t)(w->clock - block_clock) / CLOCK_PER_FRAME;
        if (at >= (float)frames)
            continue;                    /* a later block's */
        delay = at > 0.0f ? (uint32_t)(at + 0.5f) : 0u;
        if (delay >= frames)
            delay = frames - 1u;
        v = voice_for();
        fade_out(v, delay);
        v->sound = w->sound;
        if (is_later(&latest[v->sound.part], delay, w->number))
            latest[v->sound.part] = (struct latest){1, delay, w->number, w->sound.fuzz};
        v->delay = delay;
        v->held = 0;
        v->serial = serial++;
        v->env = 0.0f;
        v->osc.wave = v->sound.wave;
        v->osc.pitch = v->sound.step;
        v->osc.width = v->sound.width;
        v->osc.pw = v->sound.pw;
        v->osc.slide = v->sound.slide;
        v->osc.drift = v->sound.drift;
        v->osc.saws = v->sound.saws;
        v->osc.detune = v->sound.detune;
        v->osc.spread = v->sound.spread;
        v->osc.mono = v->sound.fuzz.on;
        oscillator_start(&v->osc, v->serial);
        if (v->sound.lowpass.on)
            lowpass_start(&v->lowpass, &v->sound.lowpass);
        v->highband = (struct highband){{0}, {0}};
        if (v->sound.distort.on)
            distort_start(&v->distort);
        v->two_sides = 0;
        v->cutting = 0;
        v->fade = 1.0f;
        go(v, V_ATTACK, 1.0f, v->sound.attack);
        PUBLISH();
        w->full = 0;
    }
    for (k = 0; k < PARTS; k++)
        if (latest[k].any)
            fuzz_follow(&fuzzes[k], &latest[k].fuzz, latest[k].at, sounded[k]);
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

/* The next n frames through the note's filters: in stereo each side has its own, and y is 0 in mono. The right ones
 * start as a copy of the left ones, as both sides are the same until then. On the way back to mono the two sides' may
 * still differ when the sides no longer do, so the right side also moves over to the left one: neither way clicks. */
static void voice_filters(struct voice *v, float *x, float *y, uint32_t n, float wide, float widen)
{
    const struct sound *s = &v->sound;
    if (y) {
        if (!v->two_sides)
            v->lowpass_right = v->lowpass, v->highband_right = v->highband;
        if (s->lowpass.on) {
            lowpass_follow(&v->lowpass_right, &v->lowpass);
            lowpass_run(&v->lowpass_right, &s->lowpass, y, n);
        }
        highband_run(&v->highband_right, &s->highband, y, n);
    }
    v->two_sides = y != 0;
    if (s->lowpass.on)
        lowpass_run(&v->lowpass, &s->lowpass, x, n);
    highband_run(&v->highband, &s->highband, x, n);
    if (y)
        join_sides(x, y, n, wide, widen);
}

/* adds this block of one voice to the mix or, if its Part has a fuzz, to the bus, and to the mix what does not go there */
static void voice_render(struct voice *v, float *left, float *right, struct fuzz_bus *bus, uint32_t frames)
{
    float loud[DRIFT_FRAMES];            /* how much of its Part's fuzz it lets through */
    float wave[DRIFT_FRAMES], wave_right[DRIFT_FRAMES];   /* (the second, of a stereo sound only) */
    float levels[DRIFT_FRAMES];
    uint32_t i = v->delay, k, n;
    float wide, widen;                   /* how far from mono to stereo at the first of n frames, and by a frame */
    int stereo;
    while (i < frames && v->stage != V_FREE) {
        if (!v->osc.straight) {
            oscillator_drift(&v->osc);
            if (v->sound.lowpass.on)
                lowpass_aim(&v->lowpass, &v->sound.lowpass, v->stage == V_RELEASE);
        }
        n = oscillator_line(&v->osc, v->stage != V_RELEASE && v->held < v->sound.hold ? v->sound.hold - v->held : 0u);
        if (n > frames - i)
            n = frames - i;
        wide = v->osc.wide, widen = v->osc.widen;
        stereo = oscillate(&v->osc, wave, wave_right, n);
        if (v->sound.lowpass.on || highband_on(&v->sound.highband))
            voice_filters(v, wave, stereo ? wave_right : 0, n, wide, widen);
        for (k = 0; k < n && v->stage != V_FREE; k++)
            levels[k] = envelope(v), loud[k] = fm_minf(FUZZ_QUIET * levels[k], 1.0f);
        n = k;                           /* (the note may end before the line does) */
        if (v->sound.distort.on)
            distort(&v->distort, &v->sound.distort, wave, stereo ? wave_right : 0, levels, n, wide, widen);
        for (k = 0; k < n; k++, i++) {
            float level = levels[k], x;
            if (v->cutting && i >= v->cut) {
                v->fade -= 1.0f / (float)FADE;
                if (v->fade <= 0.0f)
                    v->fade = 0.0f, v->stage = V_FREE, n = 0;   /* (nothing after this frame) */
                level *= v->fade, loud[k] *= v->fade;
            }
            if (bus) {
                const struct sound *s = &v->sound;
                float in = wave[k] * s->into;
                if (stereo) {            /* (between mono and stereo, also between their levels) */
                    float w = wide + widen * (float)k;
                    in = (wave[k] + wave_right[k]) * (0.5f * s->into + (s->into_wide - 0.5f * s->into) * w);
                }
                bus->sum[i] += in * level;
                bus->loud[i] = fm_maxf(bus->loud[i], loud[k]);
                level *= 1.0f - bus->wet[i];
            }
            x = wave[k] * level;
            if (stereo) {                /* (between mono and stereo, also between their levels) */
                const struct sound *s = &v->sound;
                float y = wave_right[k] * level, w = wide + widen * (float)k;
                left[i] += x * (s->left + (s->own[0] - s->left) * w) + y * s->other[0] * w;
                right[i] += y * (s->right + (s->own[1] - s->right) * w) + x * s->other[1] * w;
                continue;
            }
            left[i] += x * v->sound.left;
            right[i] += x * v->sound.right;
        }
    }
    v->delay = v->cut = 0;
}

static void render_one(struct voice *v, float *left, float *right, uint32_t part, uint32_t frames)
{
    const struct fuzz *f = &fuzzes[v->sound.part];
    if (v->stage == V_FREE || (fuzz_runs(f) ? v->sound.part : 0u) != part)
        return;
    v->osc.mono = f->to.wet > 0.0f;
    voice_render(v, left, right, part ? &fuzz_bus : 0, frames);
}

/* the voices of one Part with a fuzz, or with part 0 those of all the others */
static void render_voices(float *left, float *right, uint32_t part, uint32_t frames)
{
    uint32_t k;
    for (k = 0; k < VOICES; k++)
        render_one(&voices[k], left, right, part, frames);
    for (k = 0; k < FADING; k++)
        render_one(&fading[k], left, right, part, frames);
}

/* adds this block of the timed notes to the mix, one value a frame on each side */
static void notes_render(float *left, float *right, uint32_t frames)
{
    uint32_t p;
    timeline(frames);
    start_notes(frames);
    render_voices(left, right, 0, frames);
    for (p = 1; p < PARTS; p++)
        if (fuzz_runs(&fuzzes[p]) && part_sounds(p)) {
            fuzz_begin(&fuzzes[p], &fuzz_bus, frames);
            render_voices(left, right, p, frames);
            fuzz_run(&fuzzes[p], &fuzz_bus, left, right, frames);
        }
}

/* -------------------------------------------------------- simulator only --- */
#ifdef PLAT_HOST
/* What the app plays, after MASTER, into a stereo WAV: the simulator's own "wav" is for scripts, and its --serve mode
 * has none. "record FILE" starts, "record stop" ends it (link.c's app_host_cmd). 16 bits, or with "record24 FILE" the
 * app's own 24, unchanged: 16 bits have more noise of their own than the Synth may have (tests/limits.py). */
static FILE *recording;
static int record_bytes;                 /* a sample's: 2 or 3 */
static uint32_t recorded;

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

static int record_start(const char *path, int bytes)
{
    if (recording)
        return 0;
    recording = fopen(path, "wb");
    recorded = 0, record_bytes = bytes;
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

static void record(const int32_t *lr, uint32_t n)
{
    uint32_t i;
    if (!recording)
        return;
    for (i = 0; i < 2u * n; i++)
        record_word(record_bytes == 3 ? (uint32_t)lr[i]
                                      : (uint32_t)(int16_t)((float)lr[i] / 8388608.0f * 32767.0f), record_bytes);
    recorded += n;
}
#else
#define record(lr, n) ((void)0)
#endif
