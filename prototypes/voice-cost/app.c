/* PROTOTYPE, throwaway. The benchmark's shell: MIDI in picks what runs, a SysEx report says what it cost.
 * CC (any channel): 20 voices held, 21 osc, 22 filter, 23 stereo, 24 fuzz 0/2/4, 25 shared saturation, 26 space,
 * 27 loops 0 flash 1 RAM 2 RAM with divisions, 28 second core, 29 screen load, 30 clear the figures, 31 single
 * operations, 33 render in halves of 128, 34 voices notes may use, 74 cutoff (64 = the patch's); program change: a patch, all held voices off.
 * SPDX-License-Identifier: GPL-3.0-or-later */
#include "dsp.h"

static volatile uint32_t s_n, s_us, s_max, s_min = ~0u, s_vo, s_pa, s_sp, s_shed, s_frames, s_midi;
static volatile uint8_t load_screen, want_micro, halves, over, held, dirty = 1;
static uint8_t cur_patch;
static float gain_now;

static void clear_stats(void) { s_n = s_us = s_max = s_vo = s_pa = s_sp = s_frames = s_midi = 0; s_min = ~0u; s_shed = 0; }

static void midi(void)
{
    uint32_t p; int port;
    while (plat_midi_in(&p, &port)) {
        uint32_t st = (p >> 8) & 0xF0u, a = (p >> 16) & 0x7Fu, v = (p >> 24) & 0x7Fu;
        s_midi++;
        if (st == 0x90u && v) dsp_on((int)a, (float)v / 127.f);
        else if (st == 0x80u || st == 0x90u) dsp_off((int)a);
        else if (st == 0xC0u) { dsp_patch((int)a); cur_patch = (uint8_t)a; held = 0; dirty = 1; }
        else if (st == 0xB0u) switch (a) {
            case 20: dsp_hold((int)v); held = (uint8_t)v; dirty = 1; break;
            case 21: patch.osc = (uint8_t)(v < NOSC ? v : 0); break;
            case 22: patch.filt = v != 0; patch.drv = v ? 1.28f : 1.76f; break;
            case 23: patch.stereo = v != 0; break;
            case 24: patch.fuzz = (uint8_t)v; if (v && patch.fgain == 0.f) { patch.fgain = .9f; patch.low = .2f; patch.tone = .37f; } break;
            case 25: patch.sat = v != 0; break;
            case 26: patch.space = v != 0; break;
            case 27: kern = (int)(v < NKERN ? v : 1); break;
            case 28: cores2 = v != 0; break;
            case 29: load_screen = v != 0; break;
            case 30: clear_stats(); break;
            case 31: want_micro = 1; break;
            case 33: halves = v != 0; break;
            case 34: vmax = v < 1u ? 1 : v > NV ? NV : (int)v; dsp_hold(0); break;
            case 74: cutmod = ((float)v - 64.f) / 16.f; break;
            default: break;
        }
    }
}

void app_render(int32_t *lr, uint32_t n, uint32_t master_q12)
{
    static float l[BLK], r[BLK];
    uint32_t t0 = plat_ticks24(), us, i;
    float g = (float)master_q12 / 4096.f * 6000000.f;
    midi();
    if (want_micro) { dsp_hold(0); dsp_micro(); want_micro = 0; }
    if (halves) { Cost a; dsp_render(l, r, (int)n / 2); a = cost; dsp_render(l + n / 2, r + n / 2, (int)n / 2);
        cost.voices += a.voices; cost.part += a.part; cost.space += a.space; }
    else dsp_render(l, r, (int)n);
    for (i = 0; i < n; i++) {
        float a, b;
        gain_now += (g - gain_now) * .004f;
        a = l[i] * gain_now; b = r[i] * gain_now;
        lr[2 * i] = (int32_t)(a > 8300000.f ? 8300000.f : a < -8300000.f ? -8300000.f : a);
        lr[2 * i + 1] = (int32_t)(b > 8300000.f ? 8300000.f : b < -8300000.f ? -8300000.f : b);
    }
    us = plat_ticks24() - t0;
    s_n++; s_us += us >> 2; s_vo += cost.voices >> 2; s_pa += cost.part >> 2; s_sp += cost.space >> 2;
    if (us > s_max) s_max = us;
    if (us < s_min) s_min = us;
    /* never let a long render starve the rest: four blocks over 97 % drop every voice, and the report says so */
    if (us > n * 528u) { if (++over >= 4u) { dsp_hold(0); held = 0; s_shed++; over = 0; } } else over = 0;
}

void app_panic(void) { dsp_hold(0); }
void app_init(void) { dsp_init(); (void)plat_cpu2_set(1); plat_usb_audio_full(1); }
void app_say(const char *a, const char *b) { (void)a; (void)b; }
void app_input_only(void) {}
void app_ui_init(void) { lcd_fill(0, 0, 240, 240, C_BLACK); }

static void put_num(char *b, uint32_t v) { char t[12]; int n = 0; do t[n++] = (char)('0' + v % 10u); while (v /= 10u); while (n) *b++ = t[--n]; *b = 0; }
static void line(int32_t y, const char *name, uint32_t v)
{
    char t[14]; put_num(t, v);
    cv_text(8, y, &FONT_B, name, C_GRAY); cv_text(150, y, &FONT_B, t, C_HI);
}
static void report(void)
{
    uint32_t v[32], n = 0, i; uint8_t f[4 + 32 * 5 + 1], *o = f;
    v[n++] = s_n; v[n++] = s_us; v[n++] = s_max; v[n++] = s_min; v[n++] = s_vo; v[n++] = s_pa; v[n++] = s_sp; v[n++] = s_shed;
    v[n++] = plat_xruns(); v[n++] = plat_cpu_pct(); v[n++] = s_frames; v[n++] = s_midi; v[n++] = held;
    v[n++] = (uint32_t)plat_cpu2_on(); v[n++] = (uint32_t)plat_cpu2_gave_up(); v[n++] = plat_cpu2_bad();
    v[n++] = plat_cpu_khz(); v[n++] = plat_ms(); v[n++] = want_micro;
    for (i = 0; i < NMICRO; i++) v[n++] = micro[i];
    *o++ = 0xF0; *o++ = 0x7E; *o++ = 0x56;
    for (i = 0; i < n; i++) { uint32_t k; for (k = 0; k < 5; k++) *o++ = (uint8_t)(v[i] >> (7u * k) & 0x7Fu); }
    *o++ = 0xF7;
    (void)plat_sysex_send(f, (uint32_t)(o - f));
}
void app_frame(void)
{
    static uint32_t last_draw, last_report, spin;
    static int32_t e; uint32_t now = plat_ms(); int i;
    for (i = 0; i < NE; i++) {
        e = plat_enc(i);                                /* a knob for the ear: K1 the cutoff; SELECT the patch */
        if (e && i == EN_K1) { float c = cutmod + .06f * (float)e; cutmod = c < -4.f ? -4.f : c > 4.f ? 4.f : c; }
    }
    if (load_screen || dirty || now - last_draw > 500u) {
        dirty = 0; last_draw = now; spin += 5u; s_frames++;
        cv_begin(240, 144, C_BLACK);
        line(6, "PATCH", cur_patch); line(34, "VOICES HELD", held); line(62, "CPU %", plat_cpu_pct());
        line(90, "LATE BLOCKS", plat_xruns()); line(118, "BLOCKS", s_n);
        cv_blit(0, 0);
        cv_begin(240, 96, C_BLACK);
        cv_rect((int32_t)(spin % 200u), 10, 40, 76, C_HI);
        cv_blit(0, 144);
    }
    if (now - last_report > 100u) { last_report = now; report(); }
}
