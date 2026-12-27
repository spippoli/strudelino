/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Strudelino. The keys play the sound of a Part (keys.c), which the knobs move without Strudel (alone.c), the screen shows what is under
 * the knobs (screen.c), the lights how the page is (lights.c), the Device says hello to the Library (link.c) and plays its timed notes, in
 * stereo (notes.c, oscillators.c, lowpass.c, highband.c, distort.c, drums.c, fuzz.c, mix.c), as many as the budget lets sound (costs.c), on
 * both cores (cores.c), and in time (late.c).
 * The limiter is the last stage (limiter.c); MASTER comes after it, and after the USB recording.
 * Compiled after fm1-base in the same unit (device/unity.c, host/plat_host.c): its drawing (gfx.c), screen reader
 * (announce.c) and USB code are in scope. */
#include "fastmath.h"

#include "oscillators.c"
#include "link.c"
#include "front.c"
#include "lights.c"
#include "screen.c"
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
#include "knobs.c"
#include "keys.c"
#include "alone.c"
#include "speaker.c"

#define MIDI_A_BLOCK 64u                 /* the most MIDI messages read in one audio block */

/* ------------------------------------------------------------------ sound --- */
static float gain_now;                   /* the audio interrupt's own */
static float mix_left[APP_BLOCK], mix_right[APP_BLOCK];

void app_render(int32_t *lr, uint32_t n, uint32_t master_q12)
{
    uint32_t i, packet;
    int port;
    float gain_step;
    block_begins();
    front_begins();
    for (i = 0; i < MIDI_A_BLOCK && plat_midi_in(&packet, &port); i++)
        ;                                    /* not used yet, but a full queue would hold up the computer */
    if (n > APP_BLOCK)
        n = APP_BLOCK;                       /* (never: the platform's blocks are APP_BLOCK frames) */
    gain_step = ((float)master_q12 / 4096.0f - gain_now) / (float)n;
    memset(mix_left, 0, sizeof mix_left), memset(mix_right, 0, sizeof mix_right);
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
    mix_init();
}

void app_panic(void)
{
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

void app_ui_init(void) { screen_all(); }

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
    lights_update();
    screen_update();
    ann_tick(plat_ms());
    if (redraw)                          /* (bench.c) */
        screen_all();
    else
        draw_one();
}

void app_input_only(void)
{
    if (!screen_keeps())
        link_poll();
}

/* only to a screen reader: the screen has no place for messages yet */
void app_say(const char *a, const char *b) { ann_say(a, b, ANN_NOW); }
