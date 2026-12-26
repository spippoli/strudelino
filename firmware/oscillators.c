/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The Synth's basic sounds and the FM Engine: what a voice's oscillator plays before its envelope and level (notes.c). A new sound is a
 * wave, with its number in `wave_of`, its level in `wave_level` and a case in oscillate(). Included by app.c. */

/* ------------------------------------------------------- jumps and corners --- */
/* What to add near a sawtooth's jump so that it aliases less: the jump is rounded over ROUNDED samples each side of it, so
 * little work on low notes. From tools/fit_round_jump.py: a polynomial in each sample's stretch, 1 at the jump. */
#define ROUNDED 4
static const float rounding[ROUNDED][5] = {
    {1.00000000f, -1.92678550f, 0.00000000f, 1.21807015f, -0.44739423f},
    {-0.15610949f, -0.06215195f, 0.90843181f, -0.80746043f, 0.17796664f},
    {0.06067656f, 0.04419693f, -0.29496295f, 0.18204581f, -0.00619596f},
    {-0.01423960f, -0.02437536f, 0.06774914f, -0.00541382f, -0.02372037f},
};

static float after_jump(float t)         /* t samples after it; before it the same, negated */
{
    int32_t k = (int32_t)t;
    const float *c;
    if (k >= ROUNDED)
        return 0.0f;
    c = rounding[k];
    t -= (float)k;
    return c[0] + t * (c[1] + t * (c[2] + t * (c[3] + t * c[4])));
}

/* p is the phase, 0..1, and step what it moves in a sample */
static float round_jump(float p, float step)
{
    float near = (float)ROUNDED * step, y = 0.0f;
    if (p < near)
        y = after_jump(p / step);
    if (1.0f - p < near)                 /* (both, on the very highest notes) */
        y -= after_jump((1.0f - p) / step);
    return y;
}

/* The same for a corner, where the slope changes by 2 a sample: the integral of the table above, from the same tool. */
static const float cornering[ROUNDED][6] = {
    {0.21978385f, -1.00000000f, 0.96339275f, 0.00000000f, -0.30451754f, 0.08947885f},
    {-0.03186209f, 0.15610949f, 0.03107597f, -0.30281060f, 0.20186511f, -0.03559333f},
    {0.01878455f, -0.06067656f, -0.02209847f, 0.09832098f, -0.04551145f, 0.00123919f},
    {-0.00994176f, 0.01423960f, 0.01218768f, -0.02258305f, 0.00135346f, 0.00474407f},
};

static float round_corner(float t)       /* t samples from the corner, on either side */
{
    int32_t k = (int32_t)t;
    const float *c;
    if (k >= ROUNDED)
        return 0.0f;
    c = cornering[k];
    t -= (float)k;
    return c[0] + t * (c[1] + t * (c[2] + t * (c[3] + t * (c[4] + t * c[5]))));
}

/* ------------------------------------------------------------------- waves --- */
/* the waves at phase p. The sawtooth and the triangle go from -1 to 1, the pulse 2 from its bottom to its top */
static float sawtooth(float p, float step) { return 2.0f * p - 1.0f + round_jump(p, step); }

/* high for `width` of its cycle: two sawtooths at a fixed distance, so without a constant level at any width */
static float pulse(float p, float step, float width)
{
    float q = p + width;
    if (q >= 1.0f)
        q -= 1.0f;
    return sawtooth(p, step) - sawtooth(q, step);
}

static float triangle(float p, float step)
{
    float q = p + 0.25f, near = (float)ROUNDED * step, up, y;   /* q is 0 at the bottom, 0.5 at the top */
    if (q >= 1.0f)
        q -= 1.0f;
    up = q < 0.5f ? q : 1.0f - q;                               /* 0 at the bottom, 0.5 at the top */
    y = 4.0f * up - 1.0f;
    if (up < near)                                              /* the corner of the bottom, then that of the top */
        y += 4.0f * step * round_corner(up / step);
    if (0.5f - up < near)
        y -= 4.0f * step * round_corner((0.5f - up) / step);
    if (near > 0.5f)                                            /* above 5.5 kHz the next ones are near too */
        y += 4.0f * step * (round_corner((1.0f - up) / step) - round_corner((0.5f + up) / step));
    return y;
}

/* ------------------------------------------------------------------ chance --- */
static inline float chance(uint32_t *state)     /* -1 to 1, all as likely */
{
    *state = *state * 1664525u + 1013904223u;
    return (float)(int32_t)*state * (1.0f / 2147483648.0f);
}

/* Where voice number n starts in the sequence of chance(): far from the others, or two noises would be the same one a
 * moment apart. */
static uint32_t chance_for(uint32_t n)
{
    n = (n + 1u) * 0x9E3779B9u;
    n = (n ^ n >> 16) * 0x85EBCA6Bu;
    n = (n ^ n >> 13) * 0xC2B2AE35u;
    return n ^ n >> 16;
}

/* ------------------------------------------------------------------ noises --- */
/* Pink: white through one-pole low-passes, added together, which falls by 3 dB an octave within 0.24 dB from 20 Hz to
 * 18 kHz. A pole and a gain each, from tools/fit_pink.py. */
#define PINK_POLES 6
static const float pinks[PINK_POLES][2] = {
    {0.9982918f, 0.0064885f},
    {0.9935947f, 0.0065346f},
    {0.9761377f, 0.0131745f},
    {0.9132245f, 0.0245824f},
    {0.7109376f, 0.0435495f},
    {0.2774033f, 0.0895361f},
};

/* Brown falls by 6 dB an octave above this corner and is flat below it, as Strudel's: less rumble. */
#define BROWN_POLE 0.9803922f            /* 139 Hz */

/* ------------------------------------------------------------------- drift --- */
#define DRIFT_FRAMES 32u                 /* the pitch wanders in straight lines this long */
#define DRIFT_SPEED 0.0087f              /* how much of the way to its aim it goes in one: about 2 Hz */
#define DRIFT_REACH 26.2f                /* how far the aims are, so that the wander has an rms of 1 */

/* ------------------------------------------------------------------- slide --- */
/* The pitch envelope and the vibrato of a note (protocol.md, section 8), in semitones added to its pitch. Straight in
 * semitones, so the step follows a curve: lines as long as the drift's keep within a few cents of it when the pitch moves
 * slowly, and shorter ones when it moves fast. */
#define SLIDE_FRAMES 8u                  /* a fast slide's straight lines */
#define SLIDE_FAST (1.0f / (float)DRIFT_FRAMES)   /* semitones a frame: 1.4 in a millisecond */
#define SLIDE_RELEASE 0.01f              /* s: Strudel's shortest release of the pitch */
#define SLIDE_TOP (20000.0f / AUDIO_RATE)   /* the highest step: a slide past it stays there, where nobody hears it */
#define SLIDE_BARE 0.19f                 /* from this step, 8.4 kHz, a slide leaves a wave's harmonics behind, which would */
#define SLIDE_SINE 0.23f                 /* alias, and from this one, 10 kHz, only a sine is left */

/* What goes to a knob's new value more slowly than the rest (move_way in mix.c), since what it changes is heard most: after both
 * smoothings and after the first. */
struct eased { float now, nearly; };
#define EASE 0.135f                      /* how much of the way in a straight line of DRIFT_FRAMES: 5 ms, twice */

static inline void ease(struct eased *e, float to)
{
    e->nearly += (to - e->nearly) * EASE;
    e->now += (e->nearly - e->now) * EASE;
}

/* what a note asks for, worked out by the main loop */
struct slide {
    uint8_t on, env_on, vib_on;          /* it moves the pitch: by an envelope, by a vibrato. Also at 0, if a knob can turn it up */
    float env;                           /* semitones, negative backwards, 0 none */
    float attack, decay;                 /* frames. decay 0: the envelope ends at its top, which is the note's pitch */
    float vib, depth;                    /* turns a frame; semitones each way */
};

/* The waves of a note that slides: as above, but the highest steps, where a slide can linger, keep only the first harmonic.
 * The others are above what anyone hears there, and would alias back below it. `size` is the first harmonic's. */
static float bared(float wave, float p, float step, float size)
{
    float bare = fm_minf((step - SLIDE_BARE) * (1.0f / (SLIDE_SINE - SLIDE_BARE)), 1.0f);
    return wave + (size * fm_sin_turns(p) - wave) * bare;
}

static float slid_sawtooth(float p, float step)
{
    float y = sawtooth(p, step);
    return step > SLIDE_BARE ? bared(y, p, step, -2.0f / FM_PI) : y;
}

static float slid_pulse(float p, float step, float width)
{
    float q = p + width;
    if (q >= 1.0f)
        q -= 1.0f;
    return slid_sawtooth(p, step) - slid_sawtooth(q, step);
}

static float slid_triangle(float p, float step)
{
    float y = triangle(p, step);
    return step > SLIDE_BARE ? bared(y, p, step, 8.0f / (FM_PI * FM_PI)) : y;
}

/* ---------------------------------------------------------------------- FM --- */
/* A sine that moves the phase of another one, by `index` radians each way. Its frequency then moves by index * ratio * the note's
 * frequency, as Strudel's fm and fmh ask (applyFM in superdough's helpers.mjs), with the same partials, and none at 0 Hz. */
#define FM_LEAST 0.001f                  /* where Strudel's exponential envelopes start, instead of 0 */
#define FM_RELEASE 0.01f                 /* s: Strudel's, when a note does not say it */

/* what a note asks for, worked out by the main loop */
struct fm_note {
    float index, ratio;
    uint8_t shaped, linear;              /* it has an envelope, and of which kind */
    float attack, decay, sustain, hold;  /* frames, and sustain a level */
};

/* The envelope `at` frames after the start, as Strudel's (getParamADSR there): a note that ends during its attack or decay goes
 * straight to where a straight line would be then. */
static float fm_envelope(const struct fm_note *n, float at)
{
    float least = n->linear ? 0.0f : FM_LEAST, sustain = least + n->sustain * (1.0f - least);
    float attack = fm_minf(n->attack, n->hold), end = fm_minf(n->attack + n->decay, n->hold), from = least, to = 1.0f, way;
    if (at < attack) {
        to = attack < n->attack ? least + (1.0f - least) * attack / n->attack : 1.0f;
        way = at / attack;
    } else {
        if (attack < n->attack)
            return least + (1.0f - least) * attack / n->attack;
        from = 1.0f, to = 1.0f + (sustain - 1.0f) * (end - attack) / n->decay;
        way = at < end ? (at - attack) / (end - attack) : 1.0f;
    }
    if (n->linear)
        return from + (to - from) * way;
    return from * fm_exp2f(fm_log2f(to / from) * way);
}

/* ---------------------------------------------------------------- supersaw --- */
#define SAWS 7u                          /* the most in one supersaw (protocol.md, section 8): a higher unison plays these */
#define WIDENING 32u                     /* the straight lines, of DRIFT_FRAMES each, from mono to stereo or back: 23 ms */

/* Where each sawtooth starts in its cycle when nothing drifts. Not together, which would start every note with a peak:
 * the first n of them, for any n, have about n times the power of one in each of the lowest harmonics. */
static const float saw_starts[SAWS] = {0.0f, 0.68f, 0.02f, 0.05f, 0.63f, 0.19f, 0.22f};

/* Supersaws in stereo (1) with two working cores, in mono (0) with one (docs/adr/0002): 0 until the second core renders.
 * Read by the audio interrupt, and notes already sounding follow a change without a click. */
static volatile uint8_t supersaws_wide;

/* -------------------------------------------------------------- oscillator --- */
enum { W_NONE, W_SAWTOOTH, W_SUPERSAW, W_TRIANGLE, W_SQUARE, W_PULSE, W_SINE, W_FM, W_WHITE, W_PINK, W_BROWN,
       W_BD, W_SD, W_HH, W_OH, W_CP, W_RIM, W_LT, W_MT, W_HT, W_CR, W_RD, WAVES };   /* (the drums are not oscillators: drums.c) */

#define NOTE_LEVEL (0.25f * 8388607.0f)  /* a sawtooth at gain 1, before the limiter and MASTER */

/* The wave of each sound of the protocol (section 8) that plays, by number: W_NONE for the others. And each wave's level
 * against the sawtooth's, by Strudel's balance: the numbers it comes from are STRUDELS, in tests/test_notes.py. */
static const uint8_t wave_of[] = {
    [1] = W_SAWTOOTH, [2] = W_SUPERSAW, [3] = W_TRIANGLE, [4] = W_SQUARE, [5] = W_PULSE, [6] = W_SINE, [7] = W_WHITE,
    [8] = W_PINK, [9] = W_BROWN, [16] = W_FM,
    [32] = W_BD, [33] = W_SD, [34] = W_HH, [35] = W_OH, [36] = W_CP, [37] = W_RIM, [38] = W_LT, [39] = W_MT, [40] = W_HT,
    [41] = W_CR, [42] = W_RD,
};
static const float wave_level[WAVES] = {
    [W_SAWTOOTH] = 1.0f, [W_SUPERSAW] = 1.18f, [W_TRIANGLE] = 1.18f, [W_SQUARE] = 1.0f, [W_PULSE] = 0.5f,
    [W_SINE] = 1.18f, [W_FM] = 1.18f, [W_WHITE] = 1.18f, [W_PINK] = 1.18f, [W_BROWN] = 1.18f,
};

static int has_sides(uint8_t wave) { return wave == W_SUPERSAW; }   /* can be stereo by itself */

static int has_pitch(uint8_t wave) { return wave < W_WHITE; }   /* the noises and the drums, last in the enum, have none */

static uint8_t wave_for(uint32_t sound) { return sound < sizeof wave_of ? wave_of[sound] : W_NONE; }

/* Strudel's pw: 0 is a square, and towards 1 the pulse narrows. It stops at 0.99, before the pulse is nothing. One
 * narrower than two samples would alias: it keeps that width and loses level instead, which sounds the same. */
static float pulse_width(float pw, float step, float *level)
{
    float width = 0.5f * (1.0f - fm_minf(pw, 0.99f)), least = fm_minf(2.0f * step, 0.5f);
    if (width >= least)
        return width;
    *level *= width / least;
    return least;
}

/* What a note asks of its oscillator and a knob can move while it sounds, worked out by the main loop. */
struct osc_note {
    uint8_t follows;                     /* a knob can move something of the note */
    float pw, drift;                     /* the pulse's control; cents */
    float detune, spread;                /* a supersaw's: semitones from its lowest sawtooth to its highest; 0..1 */
    struct slide slide;
    struct fm_note fm;
};

struct oscillator {
    uint8_t wave, follows;
    uint32_t dice;                       /* chance()'s */
    float width;                         /* a pulse's, as a part of its cycle: 0.5 is a square */
    float pw;                            /* and the control it comes from */
    float pitch;                         /* the phase a frame, without drift */
    float drift, tune, wander;           /* cents; where this note is in them; and where it wandered to */
    float phase, step, bend;             /* step moves by bend a frame */
    uint32_t straight;                   /* frames before the bend changes */
    float low[PINK_POLES];               /* the noises' low-passes */
    struct slide slide;                  /* if it is on: */
    uint32_t bent;                       /* frames before the slide's own line ends, and the bend with it */
    uint32_t slid;                       /* frames since the note's start, or since its release */
    uint8_t released;
    float semitones, left;               /* where the envelope is, and where the release began */
    float waver;                         /* the vibrato's phase */
    float narrow, loud, louder;          /* a pulse's: what its width moves by a frame, its level, and the same of that */
    struct fm_note fm;                   /* the FM Engine's: */
    float turned, turns, turning;        /* the phase of the sine that moves the other, its step, and what that moves by a frame */
    float index, grow, add;              /* in turns: each frame it is multiplied by grow, and add is added */
    float amount;                        /* the note's own index where this line ends: a knob moves fm.index, */
    struct eased depth;                  /* through this */
    uint32_t aimed, passed;              /* frames before the index's own line ends, and since the note's start or its release */
    uint8_t let_go;
    float left_at;                       /* the envelope where the release began */
    float shape;                         /* and now */
    /* a supersaw's: */
    uint32_t saws;
    uint8_t mono;                        /* in mono also where supersaws are wide: without spread, or in a Part with a fuzz, which is mono */
    float detune, spread;                /* semitones from the lowest sawtooth to the highest; 0..1 */
    float ratio[SAWS], turn[SAWS];       /* each one's pitch against the note's, and its phase */
    float level, near, far;              /* how loud each one is: in mono, on the side it is near to, on the other one */
    float nearer, farther, detuning;     /* what a knob moves the last two by in a frame, and detune */
    uint32_t widened;                    /* 0 mono .. WIDENING stereo, at the end of this straight line */
    float wide, widen;                   /* the same now, 0..1, and what it moves by a frame */
};

/* The pitch of each sawtooth against the note's, `detune` semitones from the lowest to the highest. */
static void supersaw_ratios(const struct oscillator *o, float detune, float *ratios)
{
    uint32_t k;
    float apart = o->saws > 1u ? detune / (float)(o->saws - 1u) : 0.0f;
    float ratio = o->saws > 1u ? fm_exp2f(detune * (-0.5f / 12.0f)) : 1.0f, next = fm_exp2f(apart * (1.0f / 12.0f));
    for (k = 0; k < o->saws; k++) {
        ratios[k] = o->follows ? fm_minf(ratio, 0.5f / o->pitch) : ratio;   /* (a knob can bring it back below that) */
        ratio *= next;
    }
}

static void supersaw_sides(uint32_t saws, float spread, float *near, float *far)
{
    float each = 1.0f / fm_sqrtf((float)saws);
    spread = saws > 1u ? spread : 0.0f;
    *near = each * fm_sqrtf(0.5f + 0.5f * spread);
    *far = each * fm_sqrtf(0.5f - 0.5f * spread);
}

/* A supersaw's sawtooths, as Strudel's: `detune` apart in equal steps, at 1 / sqrt(n) each, one towards the left and the
 * next towards the right. In mono they are the sum of the two sides, at the level that keeps the energy of both. */
static void supersaw_start(struct oscillator *o)
{
    uint32_t k;
    o->level = 1.0f / fm_sqrtf((float)o->saws) * fm_sqrtf(0.5f);
    supersaw_sides(o->saws, o->spread, &o->near, &o->far);
    supersaw_ratios(o, o->detune, o->ratio);
    o->nearer = o->farther = o->detuning = 0.0f;
    for (k = 0; k < o->saws; k++)
        o->turn[k] = o->drift > 0.0f ? 0.5f + 0.4999f * chance(&o->dice) : saw_starts[k];
    while (!o->follows && o->saws > 1u && o->pitch * o->ratio[o->saws - 1u] >= 0.5f)
        o->saws--;                       /* above half the sample rate there is nothing to hear */
    o->widened = supersaws_wide && !o->mono ? WIDENING : 0u;
}

static void supersaw_widen(struct oscillator *o)   /* its next straight line towards stereo or mono */
{
    uint32_t aim = supersaws_wide && !o->mono ? WIDENING : 0u, from = o->widened;
    if (from != aim)
        o->widened += from < aim ? 1u : -1u;
    o->wide = (float)from * (1.0f / (float)WIDENING);
    o->widen = ((float)o->widened - (float)from) * (1.0f / (float)(WIDENING * DRIFT_FRAMES));
}

static float drifted(const struct oscillator *o)
{
    return o->pitch * fm_exp2f(o->drift * (o->tune + o->wander) * (1.0f / 1200.0f));
}

/* The envelope at frame o->slid, as Strudel's (getPitchEnvelope in superdough's helpers.mjs): with a decay it goes from
 * the note's pitch to `env` above and back; without, from `env` below up to the note. The release takes it back to where
 * it started. */
static float slide_envelope(struct oscillator *o)
{
    const struct slide *s = &o->slide;
    float at = (float)o->slid, from = s->decay > 0.0f ? 0.0f : -s->env, top = from + s->env;
    if (o->released) {
        float release = SLIDE_RELEASE * AUDIO_RATE;
        return at < release ? o->left + (from - o->left) * (at / release) : from;
    }
    if (at < s->attack)
        return from + s->env * (at / s->attack);
    at -= s->attack;
    return at < s->decay ? top - s->env * (at / s->decay) : 0.0f;
}

/* How long the next line is: short while the pitch moves fast, and never past a corner of the envelope or, in `held`
 * frames, the note's end. */
static uint32_t slide_length(const struct oscillator *o, uint32_t held)
{
    const struct slide *s = &o->slide;
    float at = (float)o->slid, speed = 2.0f * FM_PI * s->vib * s->depth, left = 0.0f, whole = 0.0f;
    uint32_t n;
    if (s->env != 0.0f) {
        if (o->released)
            whole = SLIDE_RELEASE * AUDIO_RATE, left = whole - at;
        else if (at < s->attack)
            whole = s->attack, left = whole - at;
        else
            whole = s->decay, left = s->attack + whole - at;
    }
    if (left > 0.0f)                     /* (else the envelope is at rest) */
        speed += fm_fabsf(s->env) / whole;
    n = speed > SLIDE_FAST ? SLIDE_FRAMES : DRIFT_FRAMES;
    if (left > 0.0f && left < (float)n)
        n = (uint32_t)left + 1u;
    return !o->released && held < n ? held : n;
}

static float slide_step(struct oscillator *o)   /* the phase a frame, where drift, envelope and vibrato have it now */
{
    float semitones = o->semitones + o->slide.depth * fm_sin_turns(o->waver);
    return fm_minf(drifted(o) * fm_exp2f(semitones * (1.0f / 12.0f)), SLIDE_TOP);
}

static void slide_start(struct oscillator *o)
{
    o->slid = o->bent = 0;
    o->released = 0;
    o->waver = 0.0f;
    o->semitones = o->slide.env_on ? slide_envelope(o) : 0.0f;
    o->step = slide_step(o);
    o->loud = 1.0f, o->narrow = o->louder = 0.0f;
    if (o->wave == W_PULSE)
        o->width = pulse_width(o->pw, o->step, &o->loud);
}

/* The slide's next straight line, `held` frames before the note's release. A pulse's least width follows the pitch too. */
static void slide_aim(struct oscillator *o, uint32_t held)
{
    float each, step, width, loud = 1.0f;
    if (!held && !o->released)
        o->released = 1, o->left = o->semitones, o->slid = 0;
    o->bent = slide_length(o, held);
    o->slid += o->bent;
    if (o->slide.env_on)
        o->semitones = slide_envelope(o);
    o->waver += o->slide.vib * (float)o->bent;
    if (o->waver >= 1.0f)
        o->waver -= 1.0f;
    each = 1.0f / (float)o->bent;
    step = slide_step(o);
    o->bend = (step - o->step) * each;
    if (o->wave == W_PULSE) {
        width = pulse_width(o->pw, step, &loud);
        o->narrow = (width - o->width) * each;
        o->louder = (loud - o->loud) * each;
    }
}

/* The index's next line, up to a corner of its envelope or, in `held` frames, the note's end. */
static void fm_aim(struct oscillator *o, uint32_t held)
{
    const struct fm_note *n = &o->fm;
    float at, to, least = n->linear ? 0.0f : FM_LEAST, release = FM_RELEASE * AUDIO_RATE, by, corner = 0.0f;
    if (!held && !o->let_go)
        o->let_go = 1, o->passed = 0, o->left_at = o->shape;
    at = (float)o->passed;
    o->aimed = DRIFT_FRAMES;
    if (n->shaped) {
        corner = o->let_go ? release : at < n->attack ? n->attack : n->attack + n->decay;
        if (corner > at && corner - at < (float)o->aimed)
            o->aimed = (uint32_t)(corner - at) + 1u;
    }
    if (!o->let_go && held < o->aimed)
        o->aimed = held;
    o->passed += o->aimed, at += (float)o->aimed, by = 1.0f / (float)o->aimed;
    if (!n->shaped)
        to = 1.0f;
    else if (!o->let_go)
        to = fm_envelope(n, at);
    else if (n->linear)
        to = o->left_at * fm_maxf(1.0f - at / release, 0.0f);
    else
        to = o->left_at * fm_exp2f(fm_log2f(least / o->left_at) * fm_minf(at / release, 1.0f));
    o->index = o->shape * o->amount;
    o->grow = 1.0f, o->add = 0.0f;
    if (o->amount != n->index)           /* (a knob moves it) */
        o->add = (to * n->index - o->index) * by, o->amount = n->index;
    else if (to != o->shape) {
        if (n->linear)
            o->add = (to - o->shape) * n->index * by;
        else
            o->grow = fm_exp2f(fm_log2f(to / o->shape) * by);
    }
    o->shape = to;
}

static void fm_start(struct oscillator *o)
{
    o->turns = o->pitch > 0.0f ? o->step * o->fm.ratio : 0.0f, o->turning = 0.0f;
    if (o->turns >= 0.5f)                /* above half the sample rate it moves nothing */
        o->turns = o->follows ? 0.5f : 0.0f, o->fm.index = 0.0f;
    o->amount = o->depth.now = o->depth.nearly = o->fm.index;
    o->turned = o->phase * o->fm.ratio;  /* (as if the note had begun a little earlier: every note has the same sound) */
    o->turned -= fm_floorf(o->turned);
    o->aimed = o->passed = 0, o->let_go = 0;
    o->shape = o->fm.shaped ? o->fm.linear ? 0.0f : FM_LEAST : 1.0f;
}

/* Starts it. Without drift every note is the same; with it, each has its own phase and is a little out of tune. */
static void oscillator_start(struct oscillator *o, uint32_t number)
{
    uint32_t k;
    o->dice = chance_for(number);
    o->phase = o->tune = o->wander = o->bend = o->wide = o->widen = 0.0f;
    o->step = o->pitch;
    o->straight = 0;
    for (k = 0; k < PINK_POLES; k++)
        o->low[k] = 0.0f;
    if (o->drift > 0.0f && has_pitch(o->wave)) {
        o->phase = 0.5f + 0.4999f * chance(&o->dice);
        o->tune = chance(&o->dice);
        o->step = drifted(o);
    } else if (o->follows)
        o->tune = chance(&o->dice);      /* (for when a knob turns the drift up) */
    if (o->wave == W_FM)
        fm_start(o);
    if (o->slide.on)
        slide_start(o);
    if (o->wave == W_SUPERSAW)
        supersaw_start(o);
}

static void oscillator_drift(struct oscillator *o)   /* the next straight line */
{
    o->straight = DRIFT_FRAMES;
    if (o->wave == W_SUPERSAW)
        supersaw_widen(o);
    if ((o->drift <= 0.0f && !o->follows) || !has_pitch(o->wave))
        return;
    o->wander += (chance(&o->dice) * DRIFT_REACH - o->wander) * DRIFT_SPEED;
    if (o->wave == W_FM && (o->turns > 0.0f || o->follows))   /* (it does not slide, as Strudel's) */
        o->turning = (fm_minf(drifted(o) * o->fm.ratio, 0.5f) - o->turns) * (1.0f / (float)DRIFT_FRAMES);
    if (!o->slide.on)                    /* (else the slide's next line has the new drift too) */
        o->bend = (drifted(o) - o->step) * (1.0f / (float)DRIFT_FRAMES);
}

static inline float blend(float from, float to, float way) { return way < 1.0f ? from + (to - from) * way : to; }

static inline float apart(float to, float from) { return fm_fabsf(to - from) > 1e-6f ? to - from : 0.0f; }   /* (or rounding would never rest) */

/* Before oscillator_drift(), of a note that a knob can move: what it asks for where the next straight line ends, `way` from one
 * sound to the other. */
static void oscillator_moves(struct oscillator *o, const struct osc_note *from, const struct osc_note *to, float way)
{
    const float by = 1.0f / (float)DRIFT_FRAMES;
    float detune = blend(from->detune, to->detune, way), near, far;
    o->pw = blend(from->pw, to->pw, way);
    o->drift = blend(from->drift, to->drift, way);
    o->slide.env = blend(from->slide.env, to->slide.env, way);
    o->slide.vib = blend(from->slide.vib, to->slide.vib, way);
    o->slide.depth = blend(from->slide.depth, to->slide.depth, way);
    o->fm.ratio = blend(from->fm.ratio, to->fm.ratio, way);
    ease(&o->depth, o->pitch * o->fm.ratio < 0.5f ? to->fm.index : 0.0f);
    o->fm.index = o->depth.now;
    if (o->wave != W_SUPERSAW)
        return;
    supersaw_sides(o->saws, blend(from->spread, to->spread, way), &near, &far);
    o->nearer = apart(near, o->near) * by;
    o->farther = apart(far, o->far) * by;
    o->detuning = apart(detune, o->detune) * by;
}

/* How many frames oscillate() can do next: what is left of the straight line, or of the slide's own. held: the frames
 * before the note's release, 0 from then on. */
static uint32_t oscillator_line(struct oscillator *o, uint32_t held)
{
    uint32_t n = o->straight;
    if (o->slide.on) {
        if (!o->bent)
            slide_aim(o, held);
        n = o->bent < n ? o->bent : n;
    }
    if (o->wave == W_FM) {
        if (!o->aimed)
            fm_aim(o, held);
        n = o->aimed < n ? o->aimed : n;
    }
    return n;
}

/* a sawtooth of a supersaw in n frames of a slide: none goes past SLIDE_TOP */
static void saw_slide(float end, uint32_t n, float *step, float *bend)
{
    end = fm_minf(end, SLIDE_TOP);
    *step = fm_minf(*step, SLIDE_TOP);
    *bend = (end - *step) / (float)n;
}

/* The next n frames of a supersaw: into x if it is mono, else its left side into x and its right one into y. */
static void supersaw(struct oscillator *o, float *x, float *y, uint32_t n)
{
    int stereo = o->wide > 0.0f || o->widen > 0.0f;
    float ratios[SAWS];                  /* where these frames end, if a knob moves detune */
    uint32_t i, k;
    if (o->detuning != 0.0f)
        supersaw_ratios(o, o->detune += o->detuning * (float)n, ratios);
    for (i = 0; i < n; i++)
        x[i] = y[i] = 0.0f;
    for (k = 0; k < o->saws; k++) {
        float p = o->turn[k], step = o->step * o->ratio[k], bend = o->bend * o->ratio[k];
        float *to = stereo && k & 1u ? y : x;   /* (in stereo: the even ones, then the odd ones) */
        if (o->detuning != 0.0f) {
            o->ratio[k] = ratios[k];
            bend = ((o->step + o->bend * (float)n) * ratios[k] - step) / (float)n;
        }
        if (o->slide.on)
            saw_slide((o->step + o->bend * (float)n) * o->ratio[k], n, &step, &bend);
        for (i = 0; i < n; i++) {
            to[i] += o->slide.on ? slid_sawtooth(p, step) : sawtooth(p, step);
            p += step;
            if (p >= 1.0f)
                p -= 1.0f;
            step += bend;
        }
        o->turn[k] = p;
    }
    for (i = 0; !stereo && i < n; i++)
        x[i] *= o->level;
    for (i = 0; stereo && i < n; i++) {
        float wide = o->wide + o->widen * (float)i, even = x[i], odd = y[i];
        float near = o->near + o->nearer * (float)i, far = o->far + o->farther * (float)i;
        near = o->level + (near - o->level) * wide, far = o->level + (far - o->level) * wide;
        x[i] = far * even + near * odd, y[i] = near * even + far * odd;
    }
    o->wide += o->widen * (float)n;
    o->near += o->nearer * (float)n, o->far += o->farther * (float)n;
}

/* Its next n frames, n at most oscillator_line(): a mono sound into x, and 0. A stereo one, into x and y, its sides, and 1:
 * at frame i it is then wide + widen * i of the way from mono to stereo, as o has them before the call. */
static int oscillate(struct oscillator *o, float *x, float *y, uint32_t n)
{
    int stereo = has_sides(o->wave) && (o->wide > 0.0f || o->widen > 0.0f);
    float p = o->phase, step = o->step, bend = o->bend, width = o->width;
    uint32_t i, k;
#define EACH_FRAME(value)            \
    for (i = 0; i < n; i++) {        \
        x[i] = (value);              \
        p += step;                   \
        if (p >= 1.0f)               \
            p -= 1.0f;               \
        step += bend;                \
    }
    switch (o->wave) {
    case W_SAWTOOTH:
        if (o->slide.on)
            EACH_FRAME(slid_sawtooth(p, step))
        else
            EACH_FRAME(sawtooth(p, step))
        break;
    case W_SUPERSAW:
        supersaw(o, x, y, n);
        step += bend * (float)n;
        break;
    case W_TRIANGLE:
        if (o->slide.on)
            EACH_FRAME(slid_triangle(p, step))
        else
            EACH_FRAME(triangle(p, step))
        break;
    case W_SQUARE:
    case W_PULSE:
        if (o->slide.on) {               /* (a square's width and level stay as they are) */
            float narrow = o->narrow, loud = o->loud, louder = o->louder;
            EACH_FRAME(slid_pulse(p, step, width + narrow * (float)i) * (loud + louder * (float)i))
            o->width = width + narrow * (float)n;
            o->loud = loud + louder * (float)n;
        } else
            EACH_FRAME(pulse(p, step, width))
        break;
    case W_SINE:
        EACH_FRAME(fm_sin_turns(p))
        break;
    case W_FM: {
        float m = o->turned, turns = o->turns, turning = o->turning, index = o->index, grow = o->grow, add = o->add, high, higher;
        high = 1.0f, higher = 0.0f;
        if (o->slide.on && o->follows)   /* (Strudel's index follows the slide, and the moving sine's frequency does not) */
            high = step / drifted(o), higher = bend / drifted(o);
        else if (o->slide.on && turns > 0.0f)
            high = step * o->fm.ratio / turns, higher = bend * o->fm.ratio / turns;
        for (i = 0; i < n; i++) {
            x[i] = fm_sin_turns(p + index * (high + higher * (float)i) * fm_sin_turns(m));
            p += step, m += turns;
            p -= p >= 1.0f ? 1.0f : 0.0f, m -= m >= 1.0f ? 1.0f : 0.0f;
            step += bend, turns += turning;
            index = index * grow + add;
        }
        o->turned = m, o->turns = turns, o->index = index;
        o->aimed -= n;
        break;
    }
    case W_WHITE:
        for (i = 0; i < n; i++)
            x[i] = chance(&o->dice);
        break;
    case W_PINK:
        for (i = 0; i < n; i++) {
            float white = chance(&o->dice), sum = 0.0f;
            for (k = 0; k < PINK_POLES; k++)
                sum += o->low[k] = o->low[k] * pinks[k][0] + white * pinks[k][1];
            x[i] = sum;
        }
        break;
    case W_BROWN:
        for (i = 0; i < n; i++)
            x[i] = o->low[0] = o->low[0] * BROWN_POLE + chance(&o->dice) * (1.0f - BROWN_POLE);
        break;
    default:
        for (i = 0; i < n; i++)
            x[i] = 0.0f;
        break;
    }
#undef EACH_FRAME
    o->phase = p, o->step = step;
    o->straight -= n;
    if (o->slide.on)
        o->bent -= n;
    return stereo;
}
