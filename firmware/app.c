/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Strudelino. For now the keys play a plain sawtooth, one note at a time, the screen shows the name and version, the
 * Device says hello to the Library (link.c) and plays its timed notes, in stereo (notes.c, oscillators.c, lowpass.c,
 * highband.c, distort.c, drums.c, fuzz.c, mix.c), as many as the budget lets sound (costs.c), on both cores (cores.c), and in time (late.c).
 * The limiter is the last stage (limiter.c); MASTER comes after it, and after the USB recording.
 * Compiled after fm1-base in the same unit (device/unity.c, host/plat_host.c): its drawing (gfx.c), screen reader
 * (announce.c) and USB code are in scope. */
#include "fastmath.h"

#include "oscillators.c"
#include "link.c"
#include "front.c"
#include "lowpass.c"
#include "bench.c"
#include "highband.c"
#include "distort.c"
#include "drums.c"
#include "fuzz.c"
#include "costs.c"
#include "sides.c"
#include "limiter.c"
#include "space.c"
#include "delay.c"
#include "reverb.c"
#include "duck.c"
#include "mix.c"
#include "cores.c"
#include "undo.c"
#include "late.c"
#include "notes.c"
#include "speaker.c"

#define MIDI_A_BLOCK 64u                 /* the most MIDI messages read in one audio block */
#define LEVEL (0.25f * 8388607.0f)       /* a quarter of full scale */
#define FADE_STEP (1.0f / 128.0f)        /* note start and end, 3 ms: no click */

/* ------------------------------------------------------------------ sound --- */
static int32_t held_note = -1;           /* the MIDI note to play, -1 for none */
static float phase, phase_step, fade, gain_now;   /* the audio interrupt's own */
static float mix_left[APP_BLOCK], mix_right[APP_BLOCK];

/* The last key pressed plays. When it is released, the highest key still down takes over. */
static void read_keys(void)
{
    uint32_t before = keys_down, keys, pressed;
    int32_t k, now = held_note < 0 ? -1 : held_note - LOWEST_KEY;
    front_begins();
    keys = keys_down, pressed = keys & ~before;
    if (keys == before)
        return;
    if (!pressed && now >= 0 && (keys >> now & 1u))
        pressed = 1u << now;                 /* another key was released: no change */
    if (!pressed)
        pressed = keys;
    for (k = NKEYS - 1; k >= 0 && !(pressed >> k & 1u); k--)
        ;
    held_note = k < 0 ? -1 : LOWEST_KEY + k;
}

void app_render(int32_t *lr, uint32_t n, uint32_t master_q12)
{
    uint32_t i, packet;
    int port;
    int32_t note;
    float target, gain_step;
    block_begins();
    read_keys();
    note = held_note;
    target = note >= 0 ? 1.0f : 0.0f;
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
        mix_left[i] = mix_right[i] = sawtooth(phase, phase_step) * fade * LEVEL;
    }
    notes_render(mix_left, mix_right, n);
    limit(mix_left, mix_right, n);
    for (i = 0; i < n; i++) {
        gain_now += gain_step;
        usb_out[2 * i] = (int32_t)mix_left[i];
        usb_out[2 * i + 1] = (int32_t)mix_right[i];
        lr[2 * i] = (int32_t)(mix_left[i] * gain_now);
        lr[2 * i + 1] = (int32_t)(mix_right[i] * gain_now);
    }
    if (numbered)                        /* (bench.c) */
        number_frames(usb_out, n);
    record(lr, usb_out, n);
    to_speaker(lr, n);
    block_ends();
}

void app_init(void)
{
    link_init();
    cores_init();
}

void app_panic(void)
{
    held_note = -1;
    fade = 0.0f;
    notes_panic();
}

/* ----------------------------------------------------------------- screen --- */
/* Drawn in strips no taller than the canvas (APP_CANVAS_PX): one that is taller would lose its foot, which the simulator's
 * "canvas" command finds. */

void app_splash(void)                    /* as fm1-base's own, whose canvas has 64 rows */
{
    const uint16_t paper = RGB(250, 244, 232);
    lcd_fill(0, 0, 240, 240, paper);
    cv_begin(240, 42, paper);
    cv_text((240 - text_w(&APP_BIG_FONT, APP_NAME)) / 2, 0, &APP_BIG_FONT, APP_NAME, APP_SPLASH_RGB);
    cv_blit(0, 92);
}

void app_ui_init(void)
{
    lcd_fill(0, 0, 240, 240, C_BLACK);
    cv_begin(240, 44, C_BLACK);
    cv_text((240 - text_w(&FONT_L, APP_NAME)) / 2, 0, &FONT_L, APP_NAME, C_HI);
    cv_blit(0, 88);
    cv_begin(240, 20, C_BLACK);
    cv_text((240 - text_w(&FONT_B, APP_VERSION)) / 2, 0, &FONT_B, APP_VERSION, C_GRAY);
    cv_blit(0, 132);
}

#ifdef PLAT_HOST
static int screen_keeps(void)            /* the simulator's main loop is as slow as "pass_every" says (link.c) */
{
    static uint32_t last;
    if (pass_every && plat_ms() - last < pass_every)
        return 1;
    last = plat_ms();
    return 0;
}
#else
#define screen_keeps() 0
#endif

void app_frame(void)
{
    if (screen_keeps())
        return;
    link_poll();
    ann_tick(plat_ms());
    if (redraw)                          /* (bench.c) */
        app_ui_init();
}

void app_input_only(void)
{
    if (!screen_keeps())
        link_poll();
}

/* only to a screen reader: the screen has no place for messages yet */
void app_say(const char *a, const char *b) { ann_say(a, b, ANN_NOW); }
