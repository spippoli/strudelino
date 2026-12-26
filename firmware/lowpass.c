/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The two low-pass filters, at twice the audio rate. A voice's wave goes through one of them before its envelope and
 * level (notes.c), and a note without lpf through none. The sounds were chosen in
 * https://github.com/spippoli/strudelino/issues/7 and the clip in https://github.com/spippoli/strudelino/issues/31.
 *
 * The default one: 12 dB an octave, clipping inside its resonance. One low-pass pole, then a loop: the clip, a second
 * pole, and back through a high-pass at the same frequency. The way back never carries more than it was given, whatever
 * the clip does, so the filter cannot run away: its feedback stays below 2, where it would sing by itself.
 *
 * Before a fuzz it keeps the older clip that it was chosen with, harder and not averaged: with the new one the user heard
 * the punk bass change. It aliases more, but the fuzz (fuzz.c) covers that.
 *
 * The ladder (ftype 1): 24 dB an octave, four low-pass poles in a row. What comes out goes back to the input, upside down,
 * and the two clip together: no pole ever gets more than the clip lets through. It would sing from a feedback of 4.
 *
 * Included by app.c, after oscillators.c and link.c. */

#define LOWPASS_FRAMES DRIFT_FRAMES      /* the coefficients move in straight lines this long: 0.7 ms */
#define LOWPASS_TOP 14.287712f           /* octaves above 1 Hz: 20 kHz, Strudel's highest cutoff */
#define LOWPASS_SMOOTH 0.135f            /* how much of the way to a knob's new value in one line: 5 ms, twice */
#define LOWPASS_ROUND 0.473f             /* two poles at 9 kHz round the wave before the clip: it aliases less */
#define LOWPASS_DRIVE 1.76f              /* what goes into the clip, at lpq(0), and its least, from lpq(17) up. It */
#define LOWPASS_DRIVE_LEAST 0.1f         /* halves every 4 dB of lpq, or the clip would flatten the resonance too */
#define LOWPASS_LEVEL 0.91f              /* an open filter's sawtooth is as loud as without the filter, at lpq(0) and, by */
#define LOWPASS_MAKEUP 0.6f              /* this power of the drive, nearly so at every lpq */

#define OLD_LEAN 0.00128f                /* before a fuzz, a high-pass at 18 Hz: it leans a low wave, and so changes where that */
                                         /* crosses the middle, which is what a hard fuzz keeps of it */
#define OLD_DRIVE_KEPT 3.0f              /* and all of the drive up to this lpq, as the sounds with a fuzz were chosen. It */
#define OLD_DRIVE_HALF 6.7f              /* then halves every so many dB */

#define LADDER_FEEDBACK 0.13f            /* for each unit of lpq, as in Strudel's ladder, and the most, from lpq(30) up: */
#define LADDER_FEEDBACK_MOST 3.9f        /* any more and it would sing by itself */
#define LADDER_DRIVE 1.1f                /* what goes into the clip, for each unit of Strudel's gain, exp(drive), */
#define LADDER_DRIVE_MOST 7.6f           /* whose most is 2000, at this drive */
#define LADDER_KEPT 0.35f                /* and more of it with more feedback, which takes away from the lows */
#define LADDER_LEVEL 0.9f                /* an open ladder is about as loud as no filter, at every drive */
#define LADDER_OFFSET 0.12f              /* into the clip, so that its halves differ, for even harmonics. What the clip */
#define LADDER_REST 0.1191449f           /* makes of it alone, x / sqrt(1 + x*x), and its slope there, */
#define LADDER_SLOPE 0.97877f            /* 1 / (1 + x*x)^1.5: both follow from the offset */

/* what the filter needs of its note, worked out by the main loop */
struct lowpass_note {
    uint8_t on, ladder;
    uint8_t old;                         /* the default filter with its older clip: the note goes into a fuzz */
    uint8_t binding;                     /* whose knob moves the cutoff: NO_BINDING for none */
    uint32_t moves;                      /* knob_moves when the note came: it knows of those */
    float cutoff;                        /* octaves above 1 Hz */
    float feedback, drive, level;
    float env;                           /* octaves, negative backwards, 0 none */
    float attack, decay, sustain, release, hold;   /* frames, and sustain a level */
};

struct lowpass {
    float up[4][2], down[4][2];          /* the halfband filters' */
    float round[2], pole[4];
    float w, x, s, out_x, out_s;         /* the last sample at the loop's entry, and the two clips' */
    float G, k, D, dG, dk, dD;           /* the coefficients, and how they move in a sample */
    float cutoff, nearly;                /* octaves, after both smoothings and after the first */
    float octaves, left, at;             /* where the envelope is, where the release began, and frames in it */
    uint8_t released;
};

/* ------------------------------------------------------------------- knobs --- */
/* A Binding's last knob record (protocol.md, section 7), from the main loop to the audio interrupt: the value first, then
 * its number, so a note never takes a new number with an old value. */
static struct { volatile float cutoff; volatile uint32_t move; } knobs[NO_BINDING];
static uint32_t knob_moves;

static void lowpass_knob(uint32_t binding, float hz)
{
    if (binding >= NO_BINDING)
        return;
    knobs[binding].cutoff = fm_log2f(hz);
    PUBLISH();
    knobs[binding].move = ++knob_moves;
}

static float lowpass_wanted(const struct lowpass_note *s)   /* the cutoff, or its knob's if that moved since */
{
    if (s->binding < NO_BINDING && (int32_t)(knobs[s->binding].move - s->moves) > 0)
        return knobs[s->binding].cutoff;
    return s->cutoff;
}

/* --------------------------------------------------------------- main loop --- */
/* level: the wave's own, which decides how hard it drives the clip */
static void default_note(struct lowpass_note *s, const struct controls *c, float level)
{
    float halves = s->old ? fm_maxf(c->lpq - OLD_DRIVE_KEPT, 0.0f) * (1.0f / OLD_DRIVE_HALF) : c->lpq * 0.25f;
    float drive = fm_maxf(LOWPASS_DRIVE * fm_exp2f(-halves), LOWPASS_DRIVE_LEAST);
    s->feedback = 2.0f - fm_db2lin(-c->lpq);   /* lpq is the peak in dB, as Web Audio's */
    s->drive = drive * level;
    s->level = LOWPASS_LEVEL * fm_powf(LOWPASS_DRIVE / drive, LOWPASS_MAKEUP);
}

static void ladder_note(struct lowpass_note *s, const struct controls *c, float level)
{
    float k = fm_minf(LADDER_FEEDBACK * c->lpq, LADDER_FEEDBACK_MOST), through;
    s->feedback = k;
    s->drive = LADDER_DRIVE * fm_expf(fm_minf(c->drive, LADDER_DRIVE_MOST)) * (1.0f + LADDER_KEPT * k) * level;
    through = s->drive / (1.0f + k);     /* of the lows, if nothing clipped */
    s->level = LADDER_LEVEL * level * fm_sqrtf(1.0f + through * through) / through;
}

static void lowpass_note(struct lowpass_note *s, const struct controls *c, float level, float hold)
{
    s->on = c->lpf > 0.0f;
    if (!s->on)
        return;
    s->binding = c->lpf_binding;
    s->moves = knob_moves;
    s->cutoff = fm_log2f(c->lpf);
    s->ladder = c->ftype == 1.0f;
    s->old = !s->ladder && c->fuzz > 0.0f;
    if (s->ladder)
        ladder_note(s, c, level);
    else
        default_note(s, c, level);
    s->env = c->lpenv;
    s->attack = fm_maxf(c->lpattack * AUDIO_RATE, 1.0f);
    s->decay = fm_maxf(c->lpdecay * AUDIO_RATE, 1.0f);
    s->sustain = fm_minf(c->lpsustain, 1.0f);
    s->release = fm_maxf(c->lprelease * AUDIO_RATE, 1.0f);
    s->hold = fm_maxf(hold, 1.0f);
}

/* --------------------------------------------------------- audio interrupt --- */
/* The octaves at `level` between two others, by Hz as Strudel places the sustain. */
static float between(float from, float to, float level)
{
    float a = fm_exp2f(from);
    return fm_log2f(a + level * (fm_exp2f(to) - a));
}

/* The cutoff LOWPASS_FRAMES on, in octaves: Strudel's envelope (getParamADSR in superdough's helpers.mjs), whose lines are
 * straight in octaves. In a note that ends during its attack or decay, that line reaches, at the note's end, where a line
 * straight in Hz would be. */
static float lowpass_envelope(struct lowpass *f, const struct lowpass_note *s, int released)
{
    float top = fm_minf(f->cutoff + fm_fabsf(s->env), LOWPASS_TOP), from = fm_minf(f->cutoff, LOWPASS_TOP), to = top;
    float attack = fm_minf(s->attack, s->hold), decay = fm_minf(s->decay, s->hold - attack), end;
    if (s->env == 0.0f)
        return from;
    if (s->env < 0.0f)
        to = from, from = top;
    if (released && !f->released) {
        f->released = 1;
        f->left = f->octaves - f->cutoff;
        f->at = 0.0f;
    }
    f->at += (float)LOWPASS_FRAMES;
    if (released)
        return f->at < s->release ? f->cutoff + f->left + (from - f->cutoff - f->left) * (f->at / s->release) : from;
    if (attack < s->attack)
        end = between(from, to, attack / s->attack);
    else if (f->at < attack)
        end = to;
    else
        end = between(from, to, 1.0f - (1.0f - s->sustain) * (decay / s->decay));
    if (f->at < attack)
        return from + (end - from) * (f->at / attack);
    if (f->at < attack + decay)
        return to + (end - to) * ((f->at - attack) / decay);
    return end;
}

/* The coefficients at a cutoff, whose turn in half a sample is `turn`. The averaged clip comes half a sample late, which
 * would make the resonance flat and weaker, up to 3 semitones at 5 kHz: g and k make up for it exactly, at the resonance. */
static void default_tune(const struct lowpass_note *s, float turn, float *G, float *k, float *D)
{
    float t = fm_tanf(turn), g = t * (t + fm_sqrtf(1.0f + t * t));
    *G = g / (1.0f + g);
    *k = s->feedback * (1.0f + t * t);
    *D = 1.0f / (1.0f - 0.5f * *k * *G * (1.0f - *G));
}

/* (the older clip is not late) */
static void old_tune(const struct lowpass_note *s, float turn, float *G, float *k, float *D)
{
    float g = fm_tanf(turn);
    *G = g / (1.0f + g);
    *k = s->feedback;
    *D = 1.0f / (1.0f - *k * *G * (1.0f - *G));
}

/* (the four poles share what the clip leaves of half a turn) */
static void ladder_tune(const struct lowpass_note *s, float turn, float *G, float *k, float *D)
{
    float t = fm_tanf(turn), q = fm_tanf(0.25f * (FM_PI - turn)), g = t / q, pole = 1.0f + q * q, G2;
    *G = g / (1.0f + g);
    G2 = *G * *G;
    *k = s->feedback * (0.25f / LADDER_SLOPE) * pole * pole * fm_sqrtf(1.0f + t * t);
    *D = 1.0f / (1.0f + (0.5f * LADDER_SLOPE) * *k * G2 * G2);
}

static void lowpass_tune(const struct lowpass_note *s, float octaves, float *G, float *k, float *D)
{
    float turn = fm_exp2f(octaves) * (FM_PI / (2.0f * AUDIO_RATE));
    if (s->ladder)
        ladder_tune(s, turn, G, k, D);
    else if (s->old)
        old_tune(s, turn, G, k, D);
    else
        default_tune(s, turn, G, k, D);
}

static void lowpass_start(struct lowpass *f, const struct lowpass_note *s)
{
    *f = (struct lowpass){.s = 1.0f, .out_s = 1.0f};
    f->cutoff = f->nearly = lowpass_wanted(s);
    f->octaves = fm_minf(s->env < 0.0f ? f->cutoff - s->env : f->cutoff, LOWPASS_TOP);
    lowpass_tune(s, f->octaves, &f->G, &f->k, &f->D);
}

/* the next straight line, LOWPASS_FRAMES long */
static void lowpass_aim(struct lowpass *f, const struct lowpass_note *s, int released)
{
    float G, k, D;
    f->nearly += (lowpass_wanted(s) - f->nearly) * LOWPASS_SMOOTH;
    f->cutoff += (f->nearly - f->cutoff) * LOWPASS_SMOOTH;
    f->octaves = lowpass_envelope(f, s, released);
    lowpass_tune(s, f->octaves, &G, &k, &D);
    f->dG = (G - f->G) * (0.5f / (float)LOWPASS_FRAMES);
    f->dk = (k - f->k) * (0.5f / (float)LOWPASS_FRAMES);
    f->dD = (D - f->D) * (0.5f / (float)LOWPASS_FRAMES);
}

/* f moves as `other` does, the filter of the same voice's other side */
static void lowpass_follow(struct lowpass *f, const struct lowpass *other)
{
    f->G = other->G, f->k = other->k, f->D = other->D;
    f->dG = other->dG, f->dk = other->dk, f->dD = other->dD;
}

/* x / sqrt(1 + x*x), averaged from the last sample to this one so that it aliases less: its integral is sqrt(1 + x*x), and
 * the quotient is never 0/0. */
static inline float clip(float x, float *last_x, float *last_s)
{
    float s = 1.0f + x * x, y;
    s *= fm_rsqrtf(s);
    y = (x + *last_x) / (s + *last_s);
    *last_x = x, *last_s = s;
    return y;
}

/* The halfband filter that doubles the rate and halves it again: two chains of all-passes, 81 dB down above 28 kHz and
 * flat to 16 kHz. From tools/fit_halfband.py. */
static const float halfband[4] = {0.06457655f, 0.23966211f, 0.48974921f, 0.80435049f};

static inline float all_pass(float z[2], float a, float x)
{
    float y = z[0] + a * (x - z[1]);
    z[0] = x, z[1] = y;
    return y;
}

/* n samples at the audio rate to twice as many. There are two chains, for every other sample: each goes over all of them by itself. What
 * an all-pass gave last is what the next one was given last, so three numbers are all that a chain needs. */
INNER_LOOP void twice_run(float up[4][2], const float *restrict wave, float *restrict two, uint32_t n)
{
    uint32_t chain, i;
    for (chain = 0; chain < 2u; chain++) {
        const float a = halfband[chain], b = halfband[chain + 2u];
        float in = up[chain][0], between = up[chain][1], out = up[chain + 2u][1];
        for (i = 0; i < n; i++) {
            float x = wave[i], y = in + a * (x - between);
            out = between + b * (y - out);
            in = x, between = y;
            two[2u * i + chain] = out;
        }
        up[chain][0] = in, up[chain][1] = between, up[chain + 2u][0] = between, up[chain + 2u][1] = out;
    }
}

/* and back, `level` times as loud */
INNER_LOOP void once_run(float down[4][2], const float *restrict two, float level, float *restrict wave, uint32_t n)
{
    uint32_t chain, i;
    for (chain = 0; chain < 2u; chain++) {
        const float a = halfband[chain], b = halfband[chain + 2u];
        float in = down[chain][0], between = down[chain][1], out = down[chain + 2u][1];
        for (i = 0; i < n; i++) {
            float x = two[2u * i + 1u - chain], y = in + a * (x - between);
            out = between + b * (y - out);
            in = x, between = y;
            wave[i] = chain ? level * (wave[i] + out) : out;
        }
        down[chain][0] = in, down[chain][1] = between, down[chain + 2u][0] = between, down[chain + 2u][1] = out;
    }
}

/* n samples through the averaged clip, in place, `drive` times as loud */
INNER_LOOP void clip_run(float *restrict x, float drive, float *last_x, float *last_s, uint32_t n)
{
    float last = *last_x, s = *last_s;
    uint32_t i;
    for (i = 0; i < n; i++)
        x[i] = clip(drive * x[i], &last, &s);
    *last_x = last, *last_s = s;
}

/* Each low-pass is a row of short loops, over all the samples of a line one after the other: only what comes back is in one with the
 * poles that it goes through. */
#define LOWPASS_TWO (2u * DRIFT_FRAMES)  /* a line's samples at twice the rate */

/* what rounds the highs before the first clip */
INNER_LOOP void round_run(float round[2], float by, float *restrict x, uint32_t n)
{
    float p0 = round[0], p1 = round[1];
    uint32_t i;
    for (i = 0; i < n; i++) {
        p0 += (x[i] - p0) * by;
        p1 += (p0 - p1) * by;
        x[i] = p1;
    }
    round[0] = p0, round[1] = p1;
}

/* the default one's first pole, before what comes back */
INNER_LOOP void default_first(struct lowpass *restrict f, float drive, float *restrict x, uint32_t n)
{
    float z0 = f->pole[0], G = f->G;
    const float dG = f->dG;
    uint32_t i;
    for (i = 0; i < n; i++) {
        float t = (drive * x[i] - z0) * G, y = t + z0;
        z0 = y + t;
        x[i] = y;
        G += dG;
    }
    f->pole[0] = z0;
}

INNER_LOOP void default_poles(struct lowpass *restrict f, float *restrict x, uint32_t n)
{
    float z1 = f->pole[1], z2 = f->pole[2], w = f->w, G = f->G, k = f->k, D = f->D, last = f->x, s = f->s;
    uint32_t i;
    for (i = 0; i < n; i++) {
        float H = 1.0f - G, t, y;
        w = (x[i] + k * H * (H * z1 - z2 + 0.5f * G * w)) * D;
        /* 1 and -0.8 at its ends: the halves differ, for even harmonics. Its slope at 0 is 1 */
        y = 0.9f * (clip(1.1319f * w - 0.1118f, &last, &s) + 0.1111f);
        t = (y - z1) * G, y = t + z1, z1 = y + t;
        z2 += 2.0f * (y - z2) * G;
        x[i] = y;
        G += f->dG, k += f->dk, D += f->dD;
    }
    f->pole[1] = z1, f->pole[2] = z2, f->w = w, f->G = G, f->k = k, f->D = D, f->x = last, f->s = s;
}

static void default_run(struct lowpass *f, const struct lowpass_note *s, float *wave, uint32_t n)
{
    float two[LOWPASS_TWO];
    twice_run(f->up, wave, two, n);
    round_run(f->round, LOWPASS_ROUND, two, 2u * n);
    default_first(f, s->drive, two, 2u * n);
    default_poles(f, two, 2u * n);
    clip_run(two, 1.5f, &f->out_x, &f->out_s, 2u * n);
    once_run(f->down, two, 0.5f * s->level, wave, n);
}

/* the older clips. In the loop: straight up to half of 1 and -0.8, then towards them. At the end: smooth, and exactly 1 at 3 */
static inline float old_clip(float x)
{
    float a = x > 0.0f ? x : -1.25f * x, over = a - 0.5f;
    if (over <= 0.0f)
        return x;
    a = 0.5f + over / (1.0f + 2.0f * over);
    return x > 0.0f ? a : -0.8f * a;
}

static inline float old_out(float x)
{
    x = fm_clampf(x, -3.0f, 3.0f);
    return x * (27.0f + x * x) / (27.0f + 9.0f * x * x);
}

static void old_run(struct lowpass *f, const struct lowpass_note *s, float *wave, uint32_t n)
{
    float p0 = f->round[0], p1 = f->round[1], z0 = f->pole[0], z1 = f->pole[1], z2 = f->pole[2];
    float lean = f->pole[3], G = f->G, k = f->k, D = f->D, two[LOWPASS_TWO];
    uint32_t i;
    twice_run(f->up, wave, two, n);
    for (i = 0; i < 2u * n; i++) {
        float H = 1.0f - G, t, y;
        lean += (two[i] - lean) * OLD_LEAN;
        p0 += (two[i] - lean - p0) * LOWPASS_ROUND;
        p1 += (p0 - p1) * LOWPASS_ROUND;
        t = (s->drive * p1 - z0) * G, y = t + z0, z0 = y + t;
        y = old_clip((y + k * H * (H * z1 - z2)) * D);
        t = (y - z1) * G, y = t + z1, z1 = y + t;
        z2 += 2.0f * (y - z2) * G;
        two[i] = old_out(1.5f * y);
        G += f->dG, k += f->dk, D += f->dD;
    }
    once_run(f->down, two, 0.5f * s->level, wave, n);
    f->round[0] = p0, f->round[1] = p1, f->pole[0] = z0, f->pole[1] = z1, f->pole[2] = z2, f->pole[3] = lean;
    f->G = G, f->k = k, f->D = D;
}

INNER_LOOP void ladder_poles(struct lowpass *restrict f, float drive, float *restrict x, uint32_t n)
{
    float z0 = f->pole[0], z1 = f->pole[1], z2 = f->pole[2], z3 = f->pole[3];
    float w = f->w, G = f->G, k = f->k, D = f->D, last = f->x, s = f->s;
    uint32_t i;
    for (i = 0; i < n; i++) {
        float G2 = G * G, back, t, y;
        /* what comes back now: the poles' own, and what the averaged clip still has of the last sample */
        back = (1.0f - G) * (((z0 * G + z1) * G + z2) * G + z3) + (0.5f * LADDER_SLOPE) * G2 * G2 * w;
        w = (drive * x[i] - k * back) * D;
        y = clip(w + LADDER_OFFSET, &last, &s) - LADDER_REST;
        t = (y - z0) * G, y = t + z0, z0 = y + t;
        t = (y - z1) * G, y = t + z1, z1 = y + t;
        t = (y - z2) * G, y = t + z2, z2 = y + t;
        t = (y - z3) * G, y = t + z3, z3 = y + t;
        x[i] = y;
        G += f->dG, k += f->dk, D += f->dD;
    }
    f->pole[0] = z0, f->pole[1] = z1, f->pole[2] = z2, f->pole[3] = z3;
    f->w = w, f->G = G, f->k = k, f->D = D, f->x = last, f->s = s;
}

static void ladder_run(struct lowpass *f, const struct lowpass_note *s, float *wave, uint32_t n)
{
    float two[LOWPASS_TWO];
    twice_run(f->up, wave, two, n);
    round_run(f->round, LOWPASS_ROUND, two, 2u * n);
    ladder_poles(f, s->drive, two, 2u * n);
    clip_run(two, 1.2f, &f->out_x, &f->out_s, 2u * n);
    once_run(f->down, two, 0.5f * s->level, wave, n);
}

/* n frames of a wave, in place: at most what is left of the line */
static void lowpass_run(struct lowpass *f, const struct lowpass_note *s, float *wave, uint32_t n)
{
    if (s->ladder)
        ladder_run(f, s, wave, n);
    else if (s->old)
        old_run(f, s, wave, n);
    else
        default_run(f, s, wave, n);
}

/* While a stereo sound goes back to mono, what it went through may still differ between its sides when they no longer do:
 * the right one moves over to the left one. wide: how stereo it is at the first of n frames, and widen by a frame. */
static void join_sides(const float *x, float *y, uint32_t n, float wide, float widen)
{
    uint32_t i;
    for (i = 0; i < n; i++)
        y[i] += (x[i] - y[i]) * (1.0f - (wide + widen * (float)i));
}
