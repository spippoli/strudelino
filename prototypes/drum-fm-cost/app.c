/* PROTOTYPE, throwaway. The benchmark's shell, after the voice cost one: MIDI in picks what runs (kit_midi), a SysEx
 * report says what it cost. Here only CC 29 (screen load) and CC 30 (clear the figures). One core: the second is built in, as there, and never used.
 * SPDX-License-Identifier: GPL-3.0-or-later */
#include "kit.h"

static volatile uint32_t s_n, s_us, s_max, s_min = ~0u, s_sy, s_dr, s_fm, s_pa, s_sp, s_shed, s_frames, s_midi;
static volatile uint8_t load_screen, over, dirty = 1;
static float gain_now;

static void clear_stats(void) { s_n = s_us = s_max = s_sy = s_dr = s_fm = s_pa = s_sp = s_frames = s_midi = 0; s_min = ~0u; s_shed = 0; }

void app_render(int32_t *lr, uint32_t n, uint32_t master_q12)
{
    static float l[APP_BLOCK], r[APP_BLOCK];
    uint32_t t0 = plat_ticks24(), us, i, p; int port;
    float g = (float)master_q12 / 4096.f * 6000000.f;
    while (plat_midi_in(&p, &port)) {
        uint32_t st = (p >> 8) & 0xFFu, a = (p >> 16) & 0x7Fu, v = (p >> 24) & 0x7Fu;
        s_midi++;
        if ((st & 0xF0u) == 0xB0u && a == 29u) load_screen = v != 0;
        else if ((st & 0xF0u) == 0xB0u && a == 30u) clear_stats();
        else { kit_midi(st, a, v); dirty = 1; }
    }
    kit_render(l, r, (int)n);
    for (i = 0; i < n; i++) {
        float a, b;
        gain_now += (g - gain_now) * .004f;
        a = l[i] * gain_now; b = r[i] * gain_now;
        lr[2 * i] = (int32_t)(a > 8300000.f ? 8300000.f : a < -8300000.f ? -8300000.f : a);
        lr[2 * i + 1] = (int32_t)(b > 8300000.f ? 8300000.f : b < -8300000.f ? -8300000.f : b);
    }
    us = plat_ticks24() - t0;
    s_n++; s_us += us >> 2; s_sy += kcost.synth >> 2; s_dr += kcost.drums >> 2; s_fm += kcost.fm >> 2;
    s_pa += kcost.parts >> 2; s_sp += kcost.space >> 2;
    if (us > s_max) s_max = us;
    if (us < s_min) s_min = us;
    /* never let a long render starve the rest: four blocks over 97 % drop every voice, and the report says so */
    if (us > n * 528u) { if (++over >= 4u) { kit_off(); s_shed++; over = 0; } } else over = 0;
}

void app_panic(void) { kit_off(); }
void app_init(void) { kit_init(); plat_usb_audio_full(1); }
void app_say(const char *a, const char *b) { (void)a; (void)b; }
void app_input_only(void) {}
void app_ui_init(void) { lcd_fill(0, 0, 240, 240, C_BLACK); }

static void line(int32_t y, const char *name, uint32_t v)
{
    char t[12], s[12]; int n = 0, i = 0;
    do t[n++] = (char)('0' + v % 10u); while (v /= 10u);
    while (n) s[i++] = t[--n];
    s[i] = 0;
    cv_text(8, y, &FONT_B, name, C_GRAY); cv_text(150, y, &FONT_B, s, C_HI);
}
static void report(void)
{
    uint32_t v[20], n = 0, i, k; uint8_t f[4 + 20 * 5], *o = f;
    v[n++] = s_n; v[n++] = s_us; v[n++] = s_max; v[n++] = s_min; v[n++] = s_sy; v[n++] = s_dr; v[n++] = s_fm; v[n++] = s_pa; v[n++] = s_sp;
    v[n++] = s_shed; v[n++] = plat_xruns(); v[n++] = plat_cpu_pct(); v[n++] = s_frames; v[n++] = s_midi;
    v[n++] = held_s; v[n++] = held_d; v[n++] = held_f; v[n++] = plat_cpu_khz(); v[n++] = plat_ms();
    *o++ = 0xF0; *o++ = 0x7E; *o++ = 0x57;
    for (i = 0; i < n; i++) for (k = 0; k < 5; k++) *o++ = (uint8_t)(v[i] >> (7u * k) & 0x7Fu);
    *o++ = 0xF7;
    (void)plat_sysex_send(f, (uint32_t)(o - f));
}
void app_frame(void)
{
    static uint32_t last_draw, last_report, spin;
    uint32_t now = plat_ms();
    if (load_screen || dirty || now - last_draw > 500u) {
        dirty = 0; last_draw = now; spin += 5u; s_frames++;
        cv_begin(240, 144, C_BLACK);
        line(6, "SYNTH HELD", held_s); line(34, "DRUMS HELD", held_d); line(62, "FM HELD", held_f);
        line(90, "CPU %", plat_cpu_pct()); line(118, "LATE BLOCKS", plat_xruns());
        cv_blit(0, 0);
        cv_begin(240, 96, C_BLACK);
        cv_rect((int32_t)(spin % 200u), 10, 40, 76, C_HI);
        cv_blit(0, 144);
    }
    if (now - last_report > 100u) { last_report = now; report(); }
}
