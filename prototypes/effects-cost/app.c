/* PROTOTYPE, throwaway. The benchmark's shell, after the earlier two: MIDI in picks what runs (fx_midi), a SysEx report says
 * what it cost. Here only, on channel 16: CC 29 screen load, CC 30 clear the figures, CC 37 a steady tone instead of the sound
 * (the sound is still worked out), to see whether the USB recording drops anything. SPDX-License-Identifier: GPL-3.0-or-later */
#include "fx.h"
#include "app.h"
#include "fastmath.h"

static volatile uint32_t s_n, s_us, s_max, s_min = ~0u, s_vo, s_wa, s_pa, s_do, s_sp, s_ou, s_shed, s_frames, s_midi;
static volatile uint8_t load_screen, over, dirty = 1, tone;
static float gain_now;

static void clear_stats(void) { s_n = s_us = s_max = s_vo = s_wa = s_pa = s_do = s_sp = s_ou = s_frames = s_midi = 0; s_min = ~0u; s_shed = 0; }

void app_render(int32_t *lr, uint32_t n, uint32_t master_q12)
{
    static float l[APP_BLOCK], r[APP_BLOCK]; static uint32_t ph;
    uint32_t t0 = plat_ticks24(), us, i, p; int port; float g = (float)master_q12 / 4096.f * 6000000.f;
    while (plat_midi_in(&p, &port)) {
        uint32_t st = (p >> 8) & 0xFFu, a = (p >> 16) & 0x7Fu, v = (p >> 24) & 0x7Fu;
        s_midi++;
        if (st == 0xBFu && a == 29u) load_screen = v != 0;
        else if (st == 0xBFu && a == 37u) tone = v != 0;
        else { if (st == 0xBFu && a == 30u) clear_stats(); fx_midi(st, a, v); dirty = 1; }
    }
    fx_render(l, r, (int)n);
    for (i = 0; i < n; i++) {
        float a, b;
        gain_now += (g - gain_now) * .004f;
        a = l[i] * gain_now; b = r[i] * gain_now;
        lr[2 * i] = (int32_t)(a > 8300000.f ? 8300000.f : a < -8300000.f ? -8300000.f : a);
        lr[2 * i + 1] = (int32_t)(b > 8300000.f ? 8300000.f : b < -8300000.f ? -8300000.f : b);
    }
    if (tone) for (i = 0; i < n; i++) { lr[2 * i] = lr[2 * i + 1] = (int32_t)(2000000.f * fm_sin_turns((float)ph * 2.3283064e-10f)); ph += 85899346u; }   /* 1/50 of the rate */
    us = plat_ticks24() - t0;
    s_n++; s_us += us >> 2; s_vo += cost.voices >> 2; s_wa += cost.wait >> 2; s_pa += cost.parts >> 2; s_do += cost.down >> 2; s_sp += cost.space >> 2; s_ou += cost.out >> 2;
    if (us > s_max) s_max = us;
    if (us < s_min) s_min = us;
    /* never let a long render starve the rest: four blocks over 97 % drop every voice, and the report says so */
    if (us > n * 528u) { if (++over >= 4u) { fx_off(); s_shed++; over = 0; } } else over = 0;
}

void app_panic(void) { fx_off(); }
void app_init(void) { fx_init(); (void)plat_cpu2_set(1); plat_usb_audio_full(1); }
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
    uint32_t v[32], n = 0, i, k; uint8_t f[4 + 32 * 5], *o = f; plat_usb_audio_stats_t u;
    plat_usb_audio_stats(&u);
    v[n++] = s_n; v[n++] = s_us; v[n++] = s_max; v[n++] = s_min; v[n++] = s_vo; v[n++] = s_wa; v[n++] = s_pa; v[n++] = s_do; v[n++] = s_sp; v[n++] = s_ou;
    v[n++] = s_shed; v[n++] = plat_xruns(); v[n++] = plat_cpu_pct(); v[n++] = s_frames; v[n++] = s_midi; v[n++] = (uint32_t)fx_held(); v[n++] = (uint32_t)fx_active();
    v[n++] = steal.notes; v[n++] = steal.tails; v[n++] = steal.held; v[n++] = steal.peak;
    v[n++] = (uint32_t)two_now; v[n++] = (uint32_t)plat_cpu2_gave_up(); v[n++] = plat_cpu2_bad(); v[n++] = plat_cpu2_stack();
    v[n++] = u.in_underruns; v[n++] = u.in_overruns; v[n++] = u.in_missed; v[n++] = plat_cpu_khz(); v[n++] = plat_ms();
    *o++ = 0xF0; *o++ = 0x7E; *o++ = 0x58;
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
        line(6, "VOICES", (uint32_t)fx_active()); line(34, "CORES", (uint32_t)two_now); line(62, "CPU %", plat_cpu_pct());
        line(90, "LATE BLOCKS", plat_xruns()); line(118, "CUT NOTES", steal.held);
        cv_blit(0, 0);
        cv_begin(240, 96, C_BLACK);
        cv_rect((int32_t)(spin % 200u), 10, 40, 76, C_HI);
        cv_blit(0, 144);
    }
    if (now - last_report > 100u) { last_report = now; report(); }
}
