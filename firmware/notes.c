/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Timed notes (protocol/protocol.md, section 7; docs/adr/0005): the waiting room, where the main loop leaves the notes
 * of the Library's bundles, and the voices, which the audio interrupt starts at the sample of each note's time. Stage 1
 * of docs/spec/first-release.md: every note is a plain sawtooth with Strudel's default envelope, on one pool of voices.
 * Included by app.c, after link.c, whose clock24 it shares.
 *
 * The waiting room has no lock. A slot with `full` 0 belongs to the main loop, which fills it, then sets `full`; one with
 * `full` 1 belongs to the audio interrupt, which reads it, then clears `full`. The audio interrupt never waits for the
 * main loop, and on the FM-1 the main loop never runs inside it. */

#ifdef PLAT_HOST
#define AUDIO_RATE 44100.0f              /* the simulator renders its blocks at 44.1 kHz */
#else
#define AUDIO_RATE 44117.647f            /* the FM-1's own rate */
#endif
#define WAITING_ROOM 64u                 /* timed records waiting for their time: at least 64 (protocol.md, section 10) */
#define VOICES 8u                        /* stage 1: one pool for every note, until the voice budget (stage 2) */
#define CLOCK_PER_FRAME ((float)PLAT_TICKS_PER_US * 1000000.0f / AUDIO_RATE)   /* clock24 counts in one frame */
#define NOTE_LEVEL (0.25f * 8388607.0f)  /* a note at gain 1, before MASTER: no limiter yet */
#define ATTACK 0.001f                    /* Strudel's defaults for a synth: s, s, level, s */
#define DECAY 0.05f
#define SUSTAIN 0.6f
#define RELEASE 0.01f
#define SNAP_CLOCK (20u * 1000u * PLAT_TICKS_PER_US)   /* a block this far from where it was expected: start again */
#define LOCKING_BLOCKS 64u               /* the first blocks follow clock24 fast, the rest slowly: an even timeline */

struct waiting {
    volatile uint8_t full;
    uint8_t generation;                  /* the release count when it came: an older one is forgotten */
    uint8_t at_once;                     /* late: the next block's first frame */
    uint32_t clock;                      /* clock24 at which it starts */
    float step, gain;                    /* phase a frame (pitch), level */
    uint32_t hold;                       /* frames from the start to the release */
};
static struct waiting room[WAITING_ROOM];
static volatile uint8_t generation;      /* counts release records: the main loop's, read by the audio interrupt */

enum { V_FREE, V_ATTACK, V_DECAY, V_SUSTAIN, V_RELEASE };
struct voice {
    uint8_t stage;
    uint32_t delay;                      /* frames of this block before it starts */
    uint32_t held;                       /* frames since it started */
    uint32_t hold;
    uint32_t serial;                     /* the order it started in: the oldest is taken first */
    float phase, step, gain, env, release_step;
};
static struct voice voices[VOICES];      /* the audio interrupt's own, as everything below */
static uint32_t serial;
static uint8_t generation_seen;
static uint32_t block_clock;             /* clock24 at the start of this block, as the timeline has it */
static float block_frac;                 /* and the fraction of a count */
static uint32_t blocks_locked;           /* 0: no timeline yet */

/* ------------------------------------------------------------- main loop --- */
/* A note into the waiting room. 0: the room is full, and the note is dropped. */
static int notes_wait(uint32_t clock, int at_once, float pitch, float duration, float gain)
{
    uint32_t k;
    for (k = 0; k < WAITING_ROOM && room[k].full; k++)
        ;
    if (k == WAITING_ROOM)
        return 0;
    room[k].generation = generation;
    room[k].at_once = (uint8_t)at_once;
    room[k].clock = clock;
    room[k].step = 440.0f * fm_exp2f((pitch - 69.0f) / 12.0f) / AUDIO_RATE;
    room[k].gain = gain;
    room[k].hold = (uint32_t)(duration * AUDIO_RATE + 0.5f);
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

static void release_voice(struct voice *v)
{
    if (v->stage == V_FREE || v->stage == V_RELEASE)
        return;
    v->stage = V_RELEASE;
    v->release_step = v->env / (RELEASE * AUDIO_RATE);
}

/* the notes whose time falls in this block of `frames`, into voices */
static void start_notes(uint32_t frames)
{
    uint32_t k;
    uint8_t g = generation;
    if (g != generation_seen) {
        generation_seen = g;
        for (k = 0; k < VOICES; k++)
            release_voice(&voices[k]);
    }
    for (k = 0; k < WAITING_ROOM; k++) {
        struct waiting *w = &room[k];
        struct voice *v;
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
        v = voice_for();
        v->stage = V_ATTACK;
        v->delay = at > 0.0f ? (uint32_t)(at + 0.5f) : 0u;
        if (v->delay >= frames)
            v->delay = frames - 1u;
        v->held = 0;
        v->hold = w->hold;
        v->serial = serial++;
        v->phase = 0.0f;
        v->step = w->step;
        v->gain = w->gain * NOTE_LEVEL;
        v->env = 0.0f;
        PUBLISH();
        w->full = 0;
    }
}

/* the envelope one frame on: linear segments, as Strudel's synths */
static float envelope(struct voice *v)
{
    switch (v->stage) {
    case V_ATTACK:
        v->env += 1.0f / (ATTACK * AUDIO_RATE);
        if (v->env >= 1.0f)
            v->env = 1.0f, v->stage = V_DECAY;
        break;
    case V_DECAY:
        v->env -= (1.0f - SUSTAIN) / (DECAY * AUDIO_RATE);
        if (v->env <= SUSTAIN)
            v->env = SUSTAIN, v->stage = V_SUSTAIN;
        break;
    case V_RELEASE:
        v->env -= v->release_step;
        if (v->env <= 0.0f)
            v->env = 0.0f, v->stage = V_FREE;
        break;
    default:
        break;
    }
    if (v->stage != V_RELEASE && v->stage != V_FREE && ++v->held >= v->hold)
        release_voice(v);                /* (a note shorter than its attack is released from where it got to) */
    return v->env;
}

/* adds this block of the timed notes to mix, one value a frame */
static void notes_render(float *mix, uint32_t frames)
{
    uint32_t k, i;
    timeline(frames);
    start_notes(frames);
    for (k = 0; k < VOICES; k++) {
        struct voice *v = &voices[k];
        if (v->stage == V_FREE)
            continue;
        for (i = v->delay; i < frames && v->stage != V_FREE; i++) {
            float e = envelope(v);
            mix[i] += (2.0f * v->phase - 1.0f + round_jump(v->phase, v->step)) * e * v->gain;
            v->phase += v->step;
            if (v->phase >= 1.0f)
                v->phase -= 1.0f;
        }
        v->delay = 0;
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
