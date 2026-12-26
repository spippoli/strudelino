/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The Drums Engine: eleven synthesised sounds, in four Kits, on a Part of their own, Part 0. Four models make all of
 * them, chosen by ear in the prototype of https://github.com/spippoli/strudelino/issues/9:
 *
 *   kick   a sine that falls, and a short burst of dull noise for the beater (bd and the toms)
 *   snare  two sines and noise (sd and rim)
 *   clap   noise in a band, in three short bursts and a tail
 *   metal  six squares out of tune and noise, through a high-pass (hh, oh, cr and rd). Its squares alias on purpose, as those of
 *          the machines it takes after rang through poor filters, and it runs at the audio rate: at twice that it sounds the same
 *
 * The others go into a saturation at twice the audio rate. Each hit is a voice as any other (notes.c), which then adds the envelope that
 * `decay` and `clip` ask for. All the hits together go through one more saturation, the Part's (drums_out). It leans to one side, so what
 * it leaves at 0 Hz is taken away after it.
 *
 * hpf and distort (protocol.md, section 8) act on a hit before it comes back to the audio rate, so they need no way there and back of
 * their own.
 *
 * Included by app.c, after distort.c: it shares its clip, and the other filters. */

#define DRUM_UNIT (NOTE_LEVEL / 0.4f)    /* 1 in here, before the limiter: as loud against a note of the Synth as in the prototype */
#define DRUM_FRAMES 16u                  /* a hit's envelopes move in straight lines this long: 0.4 ms */
#define DRUM_ENDS 7.6f                   /* time constants after which a hit has fallen by 66 dB, and ends */
#define DRUM_BRIGHT 0.55f                /* of the snare's noise above its band */
#define DRUM_DULL 9000.0f                /* Hz, where the metal's highs begin to fall */
#define DRUM_TAIL 0.1f                   /* what is left of a hit when only its tail is, which nobody misses */
#define DRUM_PART_DRIVE 2.5f             /* the Part's saturation: into it, */
#define DRUM_PART_LEAN 0.25f             /* off its middle, */
#define DRUM_PART_LEVEL 0.4f             /* and out of it */
#define DRUM_PART_RESTS 1.0f             /* it rests when less than this is left of them: one step of 24 bits */
#define DRUM_PART_LOWS 0.0014f           /* 10 Hz: what is below it is taken away */

enum { D_KICK, D_SNARE, D_CLAP, D_METAL };
#define DRUMS 11u
#define KITS 4u                          /* techno, trance, garage and punk: the numbers of `kit` (protocol.md) */

/* Times in seconds. An envelope falls to 1/e in its time. */
struct drum_sound {
    uint8_t model;
    float hz, drop[2], drop_time[2];     /* the pitch: hz * (1 + the two drops, which fall). The metal's is a factor */
    float hold, body, drive;             /* the sines: full for `hold`, then they fall. The clap: the time between its bursts */
    float second, second_level;          /* the snare's second sine, as a multiple of the first */
    float noise, noise_time, cutoff, damping;   /* the noise and its filter. The metal's: all of it */
    float level;
};

static const struct drum_sound drum_sounds[KITS][DRUMS] = {
        /* model    Hz     drops          and times         hold    body drive second level  noise   time  cutoff damping level */
    {                                    /* techno: a long low bd into the saturation, a dry sd, bright hats */
        {D_KICK,   48.0f, {4.5f, 1.3f},  {0.006f, 0.035f}, 0.03f,  0.14f, 2.4f,  0.0f,  0.0f,  1.2f, 0.004f, 2500.0f,  0.0f, 0.62f},   /* bd */
        {D_SNARE, 185.0f, {1.2f, 0.0f},  {0.008f, 1.0f},    0.0f,  0.05f, 1.0f, 1.75f,  0.6f,  0.8f, 0.075f, 2400.0f,  1.0f, 0.42f},   /* sd */
        {D_METAL,   1.0f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f, 0.55f,  1.0f, 0.022f, 8200.0f,  0.9f,  1.0f},   /* hh */
        {D_METAL,   1.0f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f, 0.55f,  1.0f,  0.13f, 7600.0f,  0.9f, 0.84f},   /* oh */
        {D_CLAP,    0.0f, {0.0f, 0.0f},  {1.0f, 1.0f},     0.01f,   1.0f, 0.0f,  0.0f, 0.08f,  2.2f,  0.07f, 1150.0f, 0.55f, 0.68f},   /* cp */
        {D_SNARE, 480.0f, {0.5f, 0.0f},  {0.003f, 1.0f},    0.0f, 0.014f, 2.2f, 3.55f,  0.7f, 0.25f, 0.004f, 3000.0f,  1.0f, 0.36f},   /* rim */
        {D_KICK,   82.0f, {1.0f, 0.35f}, {0.01f, 0.07f},   0.01f,  0.13f, 1.5f,  0.0f,  0.0f,  0.7f, 0.006f, 2000.0f,  0.0f, 0.48f},   /* lt */
        {D_KICK,  123.0f, {1.0f, 0.35f}, {0.009f, 0.06f},  0.01f, 0.105f, 1.5f,  0.0f,  0.0f,  0.7f, 0.006f, 2200.0f,  0.0f, 0.45f},   /* mt */
        {D_KICK,  174.0f, {1.0f, 0.35f}, {0.008f, 0.05f},  0.01f, 0.085f, 1.5f,  0.0f,  0.0f,  0.7f, 0.006f, 2500.0f,  0.0f, 0.42f},   /* ht */
        {D_METAL,  1.31f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  1.4f,  1.0f,  0.42f, 5200.0f,  1.1f,  0.6f},   /* cr */
        {D_METAL,  1.62f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f, 0.18f,  1.0f,   0.3f, 6000.0f,  0.7f, 0.68f},   /* rd */
    },
    {                                    /* trance: a tighter, higher bd with a sharp front, a big sd and open hats */
        {D_KICK,   52.0f, {6.5f, 2.0f},  {0.005f, 0.028f}, 0.02f,   0.1f, 2.0f,  0.0f,  0.0f,  1.8f, 0.003f, 5000.0f,  0.0f, 0.62f},   /* bd */
        {D_SNARE, 205.0f, {1.0f, 0.0f},  {0.007f, 1.0f},    0.0f,  0.06f, 0.9f, 1.62f,  0.6f,  1.0f,  0.11f, 2000.0f,  0.9f, 0.42f},   /* sd */
        {D_METAL,  1.08f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  0.8f,  1.0f, 0.018f, 9000.0f,  0.9f,  1.0f},   /* hh */
        {D_METAL,  1.08f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  0.8f,  1.0f,  0.16f, 8000.0f,  0.9f, 0.84f},   /* oh */
        {D_CLAP,    0.0f, {0.0f, 0.0f},  {1.0f, 1.0f},     0.011f,   1.0f, 0.0f,  0.0f, 0.12f,  2.2f,  0.11f, 1300.0f,  0.6f, 0.68f},   /* cp */
        {D_SNARE, 520.0f, {0.5f, 0.0f},  {0.003f, 1.0f},    0.0f, 0.012f, 2.0f,  3.4f,  0.7f, 0.25f, 0.004f, 3000.0f,  1.0f, 0.36f},   /* rim */
        {D_KICK,   92.0f, {1.1f, 0.35f}, {0.01f, 0.07f},   0.01f,  0.13f, 1.4f,  0.0f,  0.0f,  0.7f, 0.006f, 2500.0f,  0.0f, 0.48f},   /* lt */
        {D_KICK,  138.0f, {1.1f, 0.35f}, {0.009f, 0.06f},  0.01f, 0.105f, 1.4f,  0.0f,  0.0f,  0.7f, 0.006f, 2700.0f,  0.0f, 0.45f},   /* mt */
        {D_KICK,  196.0f, {1.1f, 0.35f}, {0.008f, 0.05f},  0.01f, 0.085f, 1.4f,  0.0f,  0.0f,  0.7f, 0.006f, 3000.0f,  0.0f, 0.42f},   /* ht */
        {D_METAL,   1.4f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  1.6f,  1.0f,   0.5f, 5600.0f,  1.1f,  0.6f},   /* cr */
        {D_METAL,   1.7f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  0.2f,  1.0f,   0.3f, 6500.0f,  0.7f, 0.68f},   /* rd */
    },
    {                                    /* garage: a short round bd, a thin snappy sd with a ring, ticking hats */
        {D_KICK,   56.0f, {3.2f, 0.8f},  {0.006f, 0.025f}, 0.01f, 0.075f, 1.5f,  0.0f,  0.0f,  0.9f, 0.003f, 3500.0f,  0.0f, 0.64f},   /* bd */
        {D_SNARE, 235.0f, {0.9f, 0.0f},  {0.006f, 1.0f},    0.0f, 0.034f, 1.3f,  1.5f,  0.8f, 0.65f, 0.048f, 3400.0f,  0.8f, 0.44f},   /* sd */
        {D_METAL,   1.2f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f, 0.35f,  1.0f, 0.013f, 9500.0f,  0.8f,  1.1f},   /* hh */
        {D_METAL,   1.2f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f, 0.35f,  1.0f, 0.085f, 8800.0f,  0.8f,  0.9f},   /* oh */
        {D_CLAP,    0.0f, {0.0f, 0.0f},  {1.0f, 1.0f},     0.008f,   1.0f, 0.0f,  0.0f,  0.1f,  2.2f,  0.05f, 1600.0f,  0.6f, 0.68f},   /* cp */
        {D_SNARE, 640.0f, {0.4f, 0.0f},  {0.002f, 1.0f},    0.0f, 0.011f, 2.0f,  2.9f,  0.7f,  0.2f, 0.003f, 4000.0f,  1.0f, 0.36f},   /* rim */
        {D_KICK,   98.0f, {0.8f, 0.25f}, {0.01f, 0.06f},   0.01f,   0.1f, 1.3f,  0.0f,  0.0f,  0.5f, 0.005f, 2500.0f,  0.0f, 0.48f},   /* lt */
        {D_KICK,  147.0f, {0.8f, 0.25f}, {0.009f, 0.05f},  0.01f, 0.085f, 1.3f,  0.0f,  0.0f,  0.5f, 0.005f, 2700.0f,  0.0f, 0.45f},   /* mt */
        {D_KICK,  208.0f, {0.8f, 0.25f}, {0.008f, 0.045f}, 0.01f,  0.07f, 1.3f,  0.0f,  0.0f,  0.5f, 0.005f, 3000.0f,  0.0f, 0.42f},   /* ht */
        {D_METAL,   1.5f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  1.0f,  1.0f,  0.35f, 6200.0f,  1.0f,  0.6f},   /* cr */
        {D_METAL,   1.8f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f, 0.12f,  1.0f,  0.24f, 7000.0f,  0.7f, 0.68f},   /* rd */
    },
    {                                    /* punk: hard, dirty and close */
        {D_KICK,   62.0f, {4.0f, 1.1f},  {0.005f, 0.02f},  0.015f, 0.065f, 4.5f,  0.0f,  0.0f,  2.6f, 0.006f, 4500.0f,  0.0f, 0.56f},   /* bd */
        {D_SNARE, 170.0f, {1.6f, 0.0f},  {0.01f, 1.0f},    0.01f,  0.07f, 2.6f, 1.83f,  0.5f,  1.9f, 0.095f, 1500.0f,  1.0f, 0.44f},   /* sd */
        {D_METAL,  0.82f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  0.7f,  1.0f,  0.03f, 6000.0f,  0.8f, 0.84f},   /* hh */
        {D_METAL,  0.82f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  0.7f,  1.0f,  0.19f, 5400.0f,  0.8f, 0.72f},   /* oh */
        {D_CLAP,    0.0f, {0.0f, 0.0f},  {1.0f, 1.0f},     0.009f,   1.0f, 0.0f,  0.0f,  0.2f,  3.5f,  0.06f,  950.0f,  0.7f, 0.63f},   /* cp */
        {D_SNARE, 400.0f, {0.5f, 0.0f},  {0.003f, 1.0f},    0.0f, 0.018f, 3.5f,  4.1f,  0.7f,  0.6f, 0.006f, 2500.0f,  1.0f, 0.34f},   /* rim */
        {D_KICK,   88.0f, {1.5f, 0.4f},  {0.01f, 0.06f},   0.01f,  0.12f, 3.0f,  0.0f,  0.0f,  1.4f, 0.008f, 3000.0f,  0.0f, 0.44f},   /* lt */
        {D_KICK,  131.0f, {1.5f, 0.4f},  {0.009f, 0.05f},  0.01f,   0.1f, 3.0f,  0.0f,  0.0f,  1.4f, 0.008f, 3200.0f,  0.0f, 0.42f},   /* mt */
        {D_KICK,  185.0f, {1.5f, 0.4f},  {0.008f, 0.045f}, 0.01f, 0.085f, 3.0f,  0.0f,  0.0f,  1.4f, 0.008f, 3500.0f,  0.0f,  0.4f},   /* ht */
        {D_METAL,   1.1f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  1.8f,  1.0f,  0.45f, 4000.0f,  1.1f,  0.6f},   /* cr */
        {D_METAL,   1.4f, {0.0f, 0.0f},  {1.0f, 1.0f},      0.0f,   1.0f, 0.0f,  0.0f,  0.3f,  1.0f,  0.28f, 5000.0f,  0.8f, 0.64f},   /* rd */
    },
};
static const float metal_hz[6] = {317.0f, 431.0f, 563.0f, 618.0f, 827.0f, 1061.0f};   /* no simple ratio between any two */

struct drum {                            /* a hit that sounds: a voice's, in a store as the filters (sides.c) */
    const struct drum_sound *sound;
    uint32_t turn[6], step[6];           /* phases and what they move by, in parts of a turn that fills 32 bits */
    int32_t bend;                        /* what the first sine's step moves by */
    uint32_t dice;                       /* chance()'s */
    float drop[2], body, noise;          /* the envelopes, at the end of this line */
    float body_at, body_by, noise_at, noise_by;   /* how strong each is now, and what that moves by */
    float drop_falls[2], body_falls, noise_falls;   /* what an envelope is multiplied by in a line */
    float seconds, line;                 /* since it began; and a line's */
    uint32_t left;                       /* frames of the line to go */
    float G, D, low, middle, dull, dulls;   /* the noise's filter; the metal's first one */
    float down[4][2];                    /* the halfband filter's, back to the audio rate */
    float high[2], x, s;                 /* the note's high-pass, and its clip's last sample */
    float quiet, quiet_by;               /* how much of a distorted hit goes out, as it gets quiet (DISTORT_QUIET) */
};

static struct {                          /* the drum Part, the audio interrupt's own */
    float lows[2];                       /* what is below 10 Hz on each side */
    uint8_t runs;                        /* a hit sounds, or did just now */
} drum_part;

/* A voice's wave says its Kit too: those of the first are W_BD to W_RD, and those of the others come after them, in the same order. */
static uint8_t drum_wave(uint8_t wave, uint32_t kit) { return (uint8_t)(wave + (kit < KITS ? kit : 0u) * DRUMS); }
static int is_drum(uint8_t wave) { return wave >= W_BD; }
static uint8_t drum_name(uint8_t wave) { return (uint8_t)(W_BD + (wave - W_BD) % DRUMS); }   /* in any Kit */
static const struct drum_sound *drum_of(uint8_t wave) { return &drum_sounds[(wave - W_BD) / DRUMS][(wave - W_BD) % DRUMS]; }
static uint32_t drum_rate(const struct drum_sound *s) { return s->model == D_METAL ? 1u : 2u; }

/* --------------------------------------------------------------- main loop --- */
/* How long a hit is by itself, in seconds. */
static float drum_length(const struct drum_sound *s)
{
    float body = s->hold + DRUM_ENDS * s->body, noise = DRUM_ENDS * s->noise_time;
    switch (s->model) {
    case D_KICK: return body;
    case D_SNARE: return fm_maxf(body, noise);
    case D_CLAP: return 3.0f * s->hold + noise;
    default: return noise;
    }
}

/* How hard a drum goes into its own saturation at its loudest, squared; that of a metal one, which has none, is its power. */
static float drum_power(const struct drum_sound *s)
{
    switch (s->model) {
    case D_KICK: return 0.5f * s->drive * s->drive;
    case D_SNARE: return 0.5f * s->drive * s->drive * (1.0f + s->second_level * s->second_level) + 0.25f * s->noise * s->noise;
    case D_CLAP: return 0.035f * s->noise * s->noise;       /* (little of its noise is in the band) */
    default: return 0.007f + 0.05f * s->second_level * s->second_level;
    }
}

/* The energy of a sound that falls from this power through a clip, but for the time it takes: out of the clip it is x / (1 + x).
 * fades: it goes out as DISTORT_QUIET says. */
static float drum_energy(float power, int fades)
{
    const float quiet = 1.0f / (DISTORT_QUIET * DISTORT_QUIET);
    float low = power * quiet;
    return fades ? fm_logf((1.0f + power) / (1.0f + low)) + low / (1.0f + low) : fm_logf(1.0f + power);
}

/* distort on a hit, into which it goes as a sample does in Strudel, where a loud one reaches 1. Its volume, which is its energy, stays that
 * of the hit without it. Two clips in a row are one, with the squares of their drives added up. */
static void drum_distort(struct distort_note *n, const struct controls *c, const struct drum_sound *s)
{
    float drive = distort_drive(c), into = c->gain * drive * s->level, more = into * into, power = drum_power(s), kept;
    n->on = drive > 0.0f;
    if (!n->on)
        return;
    if (s->model == D_METAL)
        kept = more * power / fm_maxf(drum_energy(more * power, 1), 1e-9f);
    else
        kept = (1.0f + more) * drum_energy(power, 0) / drum_energy((1.0f + more) * power, 1);
    n->drive = c->gain * drive;
    n->level = c->distortvol * fm_sqrtf(kept) / drive;
}

/* --------------------------------------------------------- audio interrupt --- */
static float drum_clip(float x)          /* x (27 + x*x) / (27 + 9 x*x), which reaches 1 at 3 */
{
    float y;
    x = fm_clampf(x, -3.0f, 3.0f);
    y = x * x;
    return x * (27.0f + y) / (27.0f + 9.0f * y);
}

/* the sine of a turn that fills 32 bits, 7e-7 off at most: the turn wraps by itself, and only a quarter of it is worked out */
static inline float drum_sine(uint32_t turn)
{
    int32_t side = (int32_t)(turn + 0x40000000u);
    uint32_t up = side < 0 ? 0u - (uint32_t)side : (uint32_t)side;
    float x = (float)(int32_t)(up - 0x40000000u) * 1.46291812e-9f, y = x * x;
    return x * (0.999996616f + y * (-0.166648284f + y * (0.00830632511f + y * -0.000183636509f)));
}

static uint32_t drum_step(float hz, float rate) { return (uint32_t)(int32_t)(hz * (4294967296.0f / rate)); }

/* How strong what is left of a hit is, 1 at its start. */
static float drum_left(const struct drum *d)
{
    switch (d->sound->model) {
    case D_KICK: return d->body;
    case D_SNARE: return fm_maxf(d->body, d->noise);
    case D_CLAP: return d->body == 1.0f ? 1.0f : d->noise;   /* (its tail has not begun) */
    default: return d->noise;
    }
}

/* The next straight line of its envelopes and its pitch. */
static void drum_line(struct drum *d)
{
    const struct drum_sound *s = d->sound;
    float samples = (float)(DRUM_FRAMES * drum_rate(s)), rate = AUDIO_RATE * (float)drum_rate(s);
    float body = d->body, noise = d->noise, noisy = s->noise * (s->model == D_METAL ? 1.0f : 1.41421356f);   /* (as strong at twice the rate) */
    float hz = s->hz * (1.0f + s->drop[0] * d->drop[0] + s->drop[1] * d->drop[1]), to;
    float quiet = fm_minf(DISTORT_QUIET * drum_left(d), 1.0f);
    d->seconds += d->line;
    d->drop[0] *= d->drop_falls[0], d->drop[1] *= d->drop_falls[1];
    d->noise *= d->noise_falls;
    if (s->model != D_CLAP) {
        if (d->seconds > s->hold)
            d->body *= d->body_falls;
    } else if (d->seconds < 3.0f * s->hold) {   /* (a hand after the other) */
        float at = d->seconds;
        while (at >= s->hold)
            at -= s->hold;
        d->noise = fm_expf(-at / (0.3f * s->hold));
    } else if (d->body == 1.0f)          /* (here it only says that the tail has not begun) */
        d->noise = 1.0f, d->body = 0.0f;
    d->body_at = body * s->drive, d->body_by = (d->body - body) * s->drive / samples;
    d->noise_at = noise * noisy, d->noise_by = (d->noise - noise) * noisy / samples;
    if (s->model != D_METAL) {
        to = s->hz * (1.0f + s->drop[0] * d->drop[0] + s->drop[1] * d->drop[1]);
        d->step[0] = drum_step(hz, rate), d->step[1] = drum_step(hz * s->second, rate);
        d->bend = (int32_t)((to - hz) * (4294967296.0f / rate) / samples);
    }
    d->quiet = quiet, d->quiet_by = (fm_minf(DISTORT_QUIET * drum_left(d), 1.0f) - quiet) / (float)DRUM_FRAMES;
    d->left = DRUM_FRAMES;
}

/* number: the voice's, as in oscillator_start. Every hit differs a little, as its noise does */
static void drum_start(struct drum *d, uint8_t wave, uint32_t number)
{
    const struct drum_sound *s = drum_of(wave);
    float rate = AUDIO_RATE * (float)drum_rate(s), g = fm_tanf(FM_PI * s->cutoff / rate);
    uint32_t k;
    *d = (struct drum){.sound = s, .dice = chance_for(number), .drop = {1.0f, 1.0f}, .body = 1.0f, .noise = 1.0f, .s = 1.0f};
    d->line = (float)DRUM_FRAMES / AUDIO_RATE;
    for (k = 0; k < 2u; k++)
        d->drop_falls[k] = fm_expf(-d->line / s->drop_time[k]);
    d->body_falls = fm_expf(-d->line / s->body), d->noise_falls = fm_expf(-d->line / s->noise_time);
    d->G = s->model == D_KICK ? g / (1.0f + g) : g;
    d->D = 1.0f / (1.0f + g * (g + s->damping));
    if (s->model == D_METAL) {
        float q = fm_tanf(FM_PI * DRUM_DULL / rate);
        d->dulls = 1.1f * q / (1.0f + q);
        for (k = 0; k < 6u; k++) {
            chance(&d->dice);
            d->turn[k] = d->dice, d->step[k] = drum_step(metal_hz[k] * s->hz, rate);
        }
    }
}

/* The four models, n samples each, at a hit's own rate and within one line of its envelopes. What they change is in variables of
 * their own until the end: the processor is slow to read and write them at every sample. */
INNER_LOOP void drum_kick(struct drum *restrict d, float *restrict out, uint32_t n)
{
    uint32_t turn = d->turn[0], step = d->step[0], dice = d->dice, i;
    const uint32_t bend = (uint32_t)d->bend;
    float body = d->body_at, noise = d->noise_at, low = d->low;
    const float body_by = d->body_by, noise_by = d->noise_by, G = d->G, level = d->sound->level;
    for (i = 0; i < n; i++) {
        float x = body * drum_sine(turn);
        low += (noise * chance(&dice) - low) * G;
        out[i] = level * drum_clip(x + low);
        turn += step, step += bend;
        body += body_by, noise += noise_by;
    }
    d->turn[0] = turn, d->step[0] = step, d->dice = dice;
    d->body_at = body, d->noise_at = noise, d->low = low;
}

/* (the noise's filter is two integrators: what is above its frequency is `high`, and what is around it `middle`) */
INNER_LOOP void drum_snare(struct drum *restrict d, float *restrict out, uint32_t n)
{
    const struct drum_sound *s = d->sound;
    uint32_t turn = d->turn[0], second = d->turn[1], step = d->step[0], dice = d->dice, i;
    const uint32_t bend = (uint32_t)d->bend, second_step = d->step[1];
    float body = d->body_at, noise = d->noise_at, z0 = d->middle, z1 = d->low;
    const float body_by = d->body_by, noise_by = d->noise_by, G = d->G, D = d->D, damping = s->damping, back = damping + G;
    const float second_level = s->second_level, level = s->level;
    for (i = 0; i < n; i++) {
        float x = body * (drum_sine(turn) + second_level * drum_sine(second));
        float high = (chance(&dice) - back * z0 - z1) * D, by = high * G, middle = by + z0;
        z0 = middle + by;
        z1 += 2.0f * (middle * G);
        out[i] = level * drum_clip(x + noise * (damping * middle + DRUM_BRIGHT * high));
        turn += step, second += second_step, step += bend;
        body += body_by, noise += noise_by;
    }
    d->turn[0] = turn, d->turn[1] = second, d->step[0] = step, d->dice = dice;
    d->body_at = body, d->noise_at = noise, d->middle = z0, d->low = z1;
}

INNER_LOOP void drum_clap(struct drum *restrict d, float *restrict out, uint32_t n)
{
    const struct drum_sound *s = d->sound;
    uint32_t dice = d->dice, i;
    float noise = d->noise_at, z0 = d->middle, z1 = d->low;
    const float noise_by = d->noise_by, G = d->G, D = d->D, damping = s->damping, back = damping + G;
    const float second_level = s->second_level, level = s->level;
    for (i = 0; i < n; i++) {
        float high = (chance(&dice) - back * z0 - z1) * D, by = high * G, middle = by + z0;
        z0 = middle + by;
        z1 += 2.0f * (middle * G);
        out[i] = level * drum_clip(noise * (damping * middle + second_level * high));
        noise += noise_by;
    }
    d->dice = dice;
    d->noise_at = noise, d->middle = z0, d->low = z1;
}

INNER_LOOP void drum_metal(struct drum *restrict d, float *restrict out, uint32_t n)
{
    const struct drum_sound *s = d->sound;
    uint32_t dice = d->dice, i, k;
    float noise = d->noise_at, z0 = d->middle, z1 = d->low, dull = d->dull;
    const float noise_by = d->noise_by, G = d->G, D = d->D, back = s->damping + G, dulls = d->dulls;
    const float second_level = s->second_level, level = s->level;
    uint32_t up[DRUM_FRAMES] = {0};      /* how many of the squares are up, two of them at a time */
    for (k = 0; k < 6u; k += 2u) {
        uint32_t a = d->turn[k], b = d->turn[k + 1u];
        const uint32_t a_step = d->step[k], b_step = d->step[k + 1u];
        for (i = 0; i < n; i++)
            up[i] += (a >> 31) + (b >> 31), a += a_step, b += b_step;
        d->turn[k] = a, d->turn[k + 1u] = b;
    }
    for (i = 0; i < n; i++) {
        float high, by, middle;
        dull += ((float)(int32_t)up[i] * (1.0f / 3.0f) - 1.0f + second_level * chance(&dice) - dull) * dulls;
        high = (dull - back * z0 - z1) * D, by = high * G, middle = by + z0;
        z0 = middle + by;
        z1 += 2.0f * (middle * G);
        out[i] = level * (noise * high);
        noise += noise_by;
    }
    d->dice = dice;
    d->noise_at = noise, d->middle = z0, d->low = z1, d->dull = dull;
}

/* the note's high-pass and distortion on n samples, `rate` for each frame. envelope: its note's, which goes into the clip */
INNER_LOOP void drum_filters(struct drum *restrict d, const struct highband_note *high, const struct distort_note *dirt,
                         const float *restrict envelope, float *restrict x, uint32_t n, uint32_t rate)
{
    uint32_t i;
    if (high->high) {
        const struct two_poles at = high->high_at;
        float z[2] = {d->high[0], d->high[1]}, low;
        for (i = 0; i < n; i++) {
            float middle = two_poles_run(&at, z, x[i], &low);
            x[i] -= at.k * middle + low;
        }
        d->high[0] = z[0], d->high[1] = z[1];
    }
    if (dirt->on && rate == 1u)          /* (averaged at 1x, it would dull a hat) */
        for (i = 0; i < n; i++) {
            float y = x[i] * (dirt->drive * envelope[i]);
            x[i] = y / fm_sqrtf(1.0f + y * y);
        }
    else if (dirt->on) {
        float last = d->x, s = d->s;
        for (i = 0; i < n; i++)
            x[i] = clip(x[i] * (dirt->drive * envelope[i / 2u]), &last, &s);
        d->x = last, d->s = s;
    }
}

/* The next n frames of a hit. envelope: what its note's makes of them, and here what is left of it to apply after a distortion */
static void drum_run(struct drum *d, const struct highband_note *high, const struct distort_note *dirt, float *wave, float *envelope,
                     uint32_t n)
{
    const uint32_t rate = drum_rate(d->sound);
    float two[2u * DRUM_FRAMES];
    uint32_t i, now;
    for (; n; n -= now, wave += now, envelope += now) {
        float *x = rate == 2u ? two : wave;
        if (!d->left)
            drum_line(d);
        now = n < d->left ? n : d->left;
        d->left -= now;
        switch (d->sound->model) {
        case D_KICK: drum_kick(d, x, 2u * now); break;
        case D_SNARE: drum_snare(d, x, 2u * now); break;
        case D_CLAP: drum_clap(d, x, 2u * now); break;
        default: drum_metal(d, x, now);
        }
        if (high->high || dirt->on)
            drum_filters(d, high, dirt, envelope, x, rate * now, rate);
        if (rate == 2u)
            once_run(d->down, two, 0.5f, wave, now);
        for (i = 0; dirt->on && i < now; i++)
            envelope[i] = dirt->level * d->quiet * fm_minf(DISTORT_QUIET * envelope[i], 1.0f), d->quiet += d->quiet_by;
    }
}

/* One side of the Part, on what each core's hits add up to: more is the second one's, or 0. Into `out`. */
static void drums_out(uint32_t side, const float *hits, const float *more, float *out, uint32_t n)
{
    const float into = DRUM_PART_DRIVE / DRUM_UNIT, rest = drum_clip(DRUM_PART_LEAN);
    float lows = drum_part.lows[side];
    uint32_t i;
    for (i = 0; i < n; i++) {
        float y = DRUM_UNIT * DRUM_PART_LEVEL * (drum_clip(into * (more ? hits[i] + more[i] : hits[i]) + DRUM_PART_LEAN) - rest);
        lows += (y - lows) * DRUM_PART_LOWS;
        out[i] += y - lows;
    }
    drum_part.lows[side] = lows;
}
