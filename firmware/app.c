/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Strudelino. For now the keys play a plain sawtooth, one note at a time, the screen shows the name and version, the
 * Device says hello to the Library (link.c) and plays its timed notes as sawtooths, in stereo (notes.c). Compiled
 * after fm1-base in the same unit (device/unity.c, host/plat_host.c): its drawing (gfx.c), screen reader (announce.c)
 * and USB code are in scope. */
#include "fastmath.h"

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

#include "link.c"
#include "notes.c"

#define LOWEST_KEY 53                    /* key 0 is F3 */
#define MIDI_A_BLOCK 64u                 /* the most MIDI messages read in one audio block */
#define LEVEL (0.25f * 8388607.0f)       /* a quarter of full scale: no limiter yet */
#define FADE_STEP (1.0f / 128.0f)        /* note start and end, 3 ms: no click */

/* ------------------------------------------------------------------ sound --- */
static volatile int32_t held_note = -1;  /* main loop to audio interrupt: the MIDI note to play, -1 for none */
static float phase, phase_step, fade, gain_now;   /* the audio interrupt's own */
static float mix_left[APP_BLOCK], mix_right[APP_BLOCK];

void app_render(int32_t *lr, uint32_t n, uint32_t master_q12)
{
    uint32_t i, packet;
    int port;
    int32_t note = held_note;
    float target = note >= 0 ? 1.0f : 0.0f;
    float gain_step;
    for (i = 0; i < MIDI_A_BLOCK && plat_midi_in(&packet, &port); i++)
        ;                                    /* not used yet, but a full queue would hold up the computer */
    if (n > APP_BLOCK)
        n = APP_BLOCK;                       /* (never: the platform's blocks are APP_BLOCK frames) */
    gain_step = ((float)master_q12 / 4096.0f - gain_now) / (float)n;
    if (note >= 0)                           /* (after a release the last note fades out at its own pitch) */
        phase_step = 440.0f * fm_exp2f((float)(note - 69) / 12.0f) / AUDIO_RATE;
    for (i = 0; i < n; i++) {
        if (fade < target)
            fade += FADE_STEP;
        else if (fade > target)
            fade -= FADE_STEP;
        phase += phase_step;
        if (phase >= 1.0f)
            phase -= 1.0f;
        mix_left[i] = mix_right[i] = (2.0f * phase - 1.0f + round_jump(phase, phase_step)) * fade * LEVEL;
    }
    notes_render(mix_left, mix_right, n);
    for (i = 0; i < n; i++) {
        gain_now += gain_step;
        lr[2 * i] = (int32_t)fm_clampf(mix_left[i] * gain_now, -8388607.0f, 8388607.0f);
        lr[2 * i + 1] = (int32_t)fm_clampf(mix_right[i] * gain_now, -8388607.0f, 8388607.0f);
    }
    record(lr, n);
}

void app_init(void) { link_init(); }

void app_panic(void)
{
    held_note = -1;
    fade = 0.0f;
    notes_panic();
}

/* ------------------------------------------------------------------- keys --- */
/* The last key pressed plays. When it is released, the highest key still down takes over. */
static void read_keys(void)
{
    static uint32_t before;
    uint32_t keys = plat_keys(), pressed = keys & ~before;
    int32_t k, now = held_note < 0 ? -1 : held_note - LOWEST_KEY;
    if (keys == before)
        return;
    keys_out(keys, before, LOWEST_KEY);
    if (!pressed && now >= 0 && (keys >> now & 1u))
        pressed = 1u << now;                 /* another key was released: no change */
    if (!pressed)
        pressed = keys;
    for (k = NKEYS - 1; k >= 0 && !(pressed >> k & 1u); k--)
        ;
    held_note = k < 0 ? -1 : LOWEST_KEY + k;
    before = keys;
}

/* ----------------------------------------------------------------- screen --- */
void app_ui_init(void)
{
    lcd_fill(0, 0, 240, 240, C_BLACK);
    cv_begin(240, 64, C_BLACK);
    cv_text((240 - text_w(&FONT_L, APP_NAME)) / 2, 0, &FONT_L, APP_NAME, C_HI);
    cv_text((240 - text_w(&FONT_B, APP_VERSION)) / 2, 44, &FONT_B, APP_VERSION, C_GRAY);
    cv_blit(0, 88);
}

void app_frame(void)
{
    read_keys();
    link_poll();
    ann_tick(plat_ms());
}

void app_input_only(void)
{
    read_keys();
    link_poll();
}

/* only to a screen reader: the screen has no place for messages yet */
void app_say(const char *a, const char *b) { ann_say(a, b, ANN_NOW); }
