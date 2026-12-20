/* PROTOTYPE, throwaway. Is the velocity of the FM-1's keys good enough to use? Issue #24.
 * The plain key scan runs beside lib/touch for every key, so each press is seen by both: what touch misses, and how
 * much later it answers, is measured on the same press. Everything goes to the computer as SysEx (collect.py).
 * SPDX-License-Identifier: GPL-3.0-or-later */
#include "fastmath.h"

enum { P_PLAY, P_SOFT, P_NORMAL, P_HARD, P_FAST, NPHASE };
#define WANT 4u                                         /* presses a key in the three guided phases */
static const char *const PNAME[NPHASE] = {"PLAY", "SOFT", "NORMAL", "HARD", "FAST"};
static volatile uint32_t phase;
static volatile uint8_t fixed_level;                    /* 0: A, velocity; 1: B, one level, from the plain scan */
static int32_t range_db = 30, curve;
static uint8_t count[NKEYS];

/* ------------------------------------------------------------------ one press, as both see it */
typedef struct {
    uint8_t used, phase, key, vel, graze, probe_n;
    uint32_t scan, off, touch, on;                      /* ticks, 0 = never: plain scan on / off, lib/touch's first contact / note */
    uint16_t land;                                      /* the reading the velocity came from; top row: the probe's peak */
    uint8_t pk[4];                                      /* top row: the peak after 1, 2, 3 and 8 readings */
    uint32_t pk_t[4];
} press_t;
#define NREC 64u
static press_t cur[NKEYS];
static press_t rec[NREC];
static volatile uint32_t rec_w, rec_r, rec_lost;

static void finish(uint32_t k)
{
    if (cur[k].used) {
        if (rec_w - rec_r < NREC) { rec[rec_w % NREC] = cur[k]; rec_w++; } else rec_lost++;
    }
    cur[k] = (press_t){0};
}
static press_t *open_(uint32_t k)
{
    if (!cur[k].used) { cur[k].used = 1; cur[k].phase = (uint8_t)phase; cur[k].key = (uint8_t)k; }
    return &cur[k];
}
#ifdef PLAT_HOST
static uint32_t stamp(void) { return plat_ms() * 24000u + 1u; }   /* simulated time, as lib/touch's; plat_ticks24 is the computer's clock */
#else
static uint32_t stamp(void) { uint32_t t = plat_ticks24(); return t ? t : 1u; }
#endif

/* every couple of milliseconds (from the render, and from the main loop on the simulator): what changed. The times of
 * touch come from sense.c's own state; the note's is seen here, so watch() has to run often: app_tick_fast, 10 kHz */
static uint32_t w_keys; static uint8_t w_st[NKEYS];
static void watch(void)
{
    uint32_t now = stamp(), keys = plat_keys(), ch = keys ^ w_keys, k;
    for (k = 0; k < NKEYS; k++) {
        uint32_t st = sn_key[k].st; press_t *p;
        if (ch >> k & 1u) {
            if (keys >> k & 1u) {
                if (cur[k].scan) finish(k);             /* pressed again before the old record was closed */
                p = open_(k); p->scan = now;
                if (phase && count[k] < 255u) count[k]++;
            } else if (cur[k].used) cur[k].off = now;
        }
        if (touch_sensed(k)) {
            if (st != w_st[k]) {
                if (w_st[k] == SN_OPEN) {               /* a first contact */
                    if (cur[k].on) finish(k);           /* after a graze the same press goes on */
                    p = open_(k); p->graze = 0; if (!p->touch) p->touch = sn_key[k].t_touch ? sn_key[k].t_touch : 1u;
                }
                if (st == SN_DOWN && cur[k].used && !cur[k].on) { p = &cur[k]; p->on = now; p->vel = sn_key[k].vel; p->land = sn_key[k].dland; }
                if (st == SN_OPEN && cur[k].used && !cur[k].on) cur[k].graze = 1;
                w_st[k] = (uint8_t)st;
            }
            if (cur[k].used && st == SN_OPEN && !(keys >> k & 1u) && now - (cur[k].off ? cur[k].off : cur[k].touch) > 480000u) finish(k);   /* 20 ms after both let go */
        } else if (cur[k].scan) {
            uint32_t n = sn_probe[k].n, i; static const uint8_t AT[4] = {1, 2, 3, 8};
            p = &cur[k];
            if (!p->off) for (i = 0; i < 4u; i++) if (n >= AT[i] && !p->pk_t[i] && sn_probe[k].down) {
                p->pk_t[i] = now; p->pk[i] = (uint8_t)(sn_probe[k].peak > 127u ? 127u : sn_probe[k].peak); p->probe_n = (uint8_t)n;
                p->land = sn_probe[k].peak; p->vel = sense_probe_velocity(k);
            }
            if (p->off && now - p->off > 480000u) finish(k);
        }
    }
    w_keys = keys;
}
void app_tick_fast(void) { static uint32_t div; if ((++div & 1u) == 0u) watch(); }   /* 0.2 ms */

/* ------------------------------------------------------------------ sound: a filtered saw that shows level and brightness */
#define NVOICE 12
typedef struct { uint8_t on, held, key; float ph, inc, env, amp, cut, lp, bp, fenv; } voice_t;
static voice_t vo[NVOICE];
static void note(uint32_t k, uint32_t vel)
{
    uint32_t i, b = 0; voice_t *v; float x = (float)vel / 127.f;
    for (i = 0; i < NVOICE; i++) { if (!vo[i].on) { b = i; break; } if (vo[i].env < vo[b].env) b = i; }
    v = &vo[b]; *v = (voice_t){0};
    v->on = v->held = 1; v->key = (uint8_t)k; v->inc = 440.f * fm_exp2f(((float)(53u + k) - 69.f) / 12.f) / 44117.647f;
    v->amp = .30f * fm_exp2f((x - 1.f) * (float)range_db / 6.02f); v->cut = 500.f * fm_exp2f(x * 4.f); v->fenv = 1.f;
}
static void note_off(uint32_t k) { uint32_t i; for (i = 0; i < NVOICE; i++) if (vo[i].on && vo[i].key == k) vo[i].held = 0; }
static void keys_to_notes(void)
{
    static uint32_t was, wait; static uint32_t t0[NKEYS]; uint32_t keys = plat_keys(), top = 0x7F00000u, k, down, up; touch_ev_t e;
    if (fixed_level) top = 0x7FFFFFFu;                  /* B: all keys from the plain scan, as a firmware without touch would */
    while (touch_take(&e)) if (!fixed_level) { if (e.type == TOUCH_PRESS) { note_off(e.key); note(e.key, e.vel); } else note_off(e.key); }
    down = keys & ~was; up = was & ~keys; was = keys;
    for (k = 0; k < NKEYS; k++) if (top >> k & 1u) {
        if (down >> k & 1u) { if (fixed_level) note(k, 90u); else { wait |= 1u << k; t0[k] = plat_ms(); } }
        if (wait >> k & 1u && (sn_probe[k].n >= 2u || plat_ms() - t0[k] > 10u || up >> k & 1u)) {   /* top row: two readings */
            uint32_t v = touch_vel_contact(k);
            wait &= ~(1u << k); note(k, v ? v : 90u);
        }
        if (up >> k & 1u) note_off(k);
    }
}
void app_render(int32_t *lr, uint32_t n, uint32_t master_q12)
{
    static float o[APP_BLOCK], gain; float g = (float)master_q12 / 4096.f * 8000000.f; uint32_t i, j;
    keys_to_notes();
    for (i = 0; i < n; i++) o[i] = 0.f;
    for (j = 0; j < NVOICE; j++) if (vo[j].on) {
        voice_t *v = &vo[j]; float c = v->cut * (1.f + 2.f * v->fenv), w, gg, a1, a2, a3;
        if (c > 14000.f) c = 14000.f;
        w = 3.14159f * c / 44117.647f; gg = fm_sinf(w) / fm_sinf(w + 1.5707963f); a1 = 1.f / (1.f + gg * (gg + .7f)); a2 = gg * a1; a3 = gg * a2;
        v->fenv *= .96f;
        for (i = 0; i < n; i++) {
            float dt = v->inc, p = v->ph, x = 2.f * p - 1.f, v1, v2, v3;
            if (p < dt) { float q = p / dt; x -= q + q - q * q - 1.f; } else if (p > 1.f - dt) { float q = (p - 1.f) / dt; x -= q * q + q + q + 1.f; }
            v->ph = p + dt >= 1.f ? p + dt - 1.f : p + dt;
            v3 = x - v->lp; v1 = a1 * v->bp + a2 * v3; v2 = v->lp + a2 * v->bp + a3 * v3; v->bp = 2.f * v1 - v->bp; v->lp = 2.f * v2 - v->lp;
            v->env += ((v->held ? 1.f : 0.f) - v->env) * (v->held ? .03f : .002f);
            o[i] += v2 * v->env * v->amp;
        }
        if (!v->held && v->env < .0005f) v->on = 0;
    }
    for (i = 0; i < n; i++) {
        float a;
        gain += (g - gain) * .004f; a = o[i]; a = a > 1.f ? 1.f : a < -1.f ? -1.f : a; a *= gain;
        lr[2 * i] = lr[2 * i + 1] = (int32_t)a;
    }
}
void app_panic(void) { uint32_t i; for (i = 0; i < NVOICE; i++) vo[i].on = 0; }
void app_init(void) { plat_usb_audio_full(1); }

/* ------------------------------------------------------------------ main loop */
void app_say(const char *a, const char *b) { (void)a; (void)b; }
void app_input_only(void) {}
void app_ui_init(void) { lcd_fill(0, 0, 240, 240, C_BLACK); }
static uint8_t *num(uint8_t *o, uint32_t v, int k) { while (k--) { *o++ = (uint8_t)(v & 127u); v >>= 7; } return o; }
static void text_num(int32_t x, int32_t y, int32_t v)
{
    char t[12], s[13]; int n = 0, i = 0; uint32_t u = (uint32_t)(v < 0 ? -v : v);
    do t[n++] = (char)('0' + u % 10u); while (u /= 10u);
    if (v < 0) s[i++] = '-';
    while (n) s[i++] = t[--n];
    s[i] = 0; cv_text(x, y, &FONT_B, s, C_HI);
}
static void send_press(const press_t *p)
{
    static uint8_t f[80]; uint8_t *o = f; uint32_t i, t0 = p->scan ? p->scan : p->touch;
    *o++ = 0xF0; *o++ = 0x7D; *o++ = 0x57; *o++ = 0x01;
    *o++ = p->phase; *o++ = p->key; *o++ = p->vel; *o++ = (uint8_t)(p->graze | (p->scan != 0u) << 1 | (p->touch != 0u) << 2 | (p->on != 0u) << 3 | (p->off != 0u) << 4);
    o = num(o, p->land, 2);
    /* times in ticks against the plain scan (or the first contact, without it), + 2^27 */
    o = num(o, (p->touch ? p->touch - t0 : 0u) + (1u << 27), 5); o = num(o, (p->on ? p->on - t0 : 0u) + (1u << 27), 5);
    o = num(o, (p->off ? p->off - t0 : 0u) + (1u << 27), 5);
    for (i = 0; i < 4u; i++) { *o++ = p->pk[i]; o = num(o, p->pk_t[i] ? p->pk_t[i] - t0 : 0u, 5); }
    *o++ = 0xF7; (void)plat_sysex_send(f, (uint32_t)(o - f));
}
static void send_capture(void)                          /* the last analog press, sample by sample: other settings can be tried on it later */
{
    static uint8_t f[128]; static uint8_t seq; uint8_t *o = f; uint32_t i, lk; sense_cap_t c;
    if (seq == sn_cap_seq) return;
    lk = plat_lock(); seq = sn_cap_seq; c = sn_cap; plat_unlock(lk);
    *o++ = 0xF0; *o++ = 0x7D; *o++ = 0x57; *o++ = 0x02; *o++ = (uint8_t)phase; *o++ = c.key; *o++ = c.vel;
    for (i = 0; i < SN_CAP; i++) o = num(o, c.v[i], 2);
    *o++ = 0xF7; (void)plat_sysex_send(f, (uint32_t)(o - f));
}
static void send_state(uint32_t tag)                    /* 3: the scan's cost and what was lost */
{
    uint8_t f[40], *o = f; uint32_t cost = 0, ticks = 0;
#ifndef PLAT_HOST
    cost = fm1_in_stat.cost_sum; ticks = fm1_in_stat.ticks;
#endif
    *o++ = 0xF0; *o++ = 0x7D; *o++ = 0x57; *o++ = 0x03; *o++ = (uint8_t)tag; *o++ = (uint8_t)phase; *o++ = fixed_level;
    o = num(o, cost, 5); o = num(o, ticks, 5); o = num(o, rec_lost, 3); o = num(o, plat_xruns(), 3); o = num(o, plat_cpu_pct(), 2); o = num(o, (uint32_t)(curve + 64), 1);
    *o++ = 0xF7; (void)plat_sysex_send(f, (uint32_t)(o - f));
}
void app_frame(void)
{
    static uint32_t btn, drawn, started, hb; uint32_t b = plat_buttons(), dn = b & ~btn, now = plat_ms(), k, left = 0, leds = 0; int32_t d;
    if (!started && now > 4000u && !plat_keys()) { send_state(0); touch_on(1); started = 1; }   /* the first seconds without touch: the scan's cost alone */
    if (now - hb > 2000u) { hb = now; send_state(started ? 1u : 0u); }
    if (b != btn) drawn = 0;
    btn = b;
    if (dn >> B_PLAY & 1u) { phase = (phase + 1u) % NPHASE; for (k = 0; k < NKEYS; k++) count[k] = 0; fixed_level = 0; send_state(1); }
    if (dn >> B_REC & 1u) { for (k = 0; k < NKEYS; k++) count[k] = 0; send_state(2); }          /* 2: start this phase over */
    if (dn >> B_FX & 1u && phase == P_PLAY) { app_panic(); fixed_level ^= 1u; send_state(1); }
    if ((d = plat_enc(EN_K1))) { curve = clamp(curve + d, -5, 5); touch_curve(curve); drawn = 0; send_state(1); }
    if ((d = plat_enc(EN_K2))) { range_db = clamp(range_db + 3 * d, 0, 48); drawn = 0; }
    while (rec_r != rec_w) { send_press(&rec[rec_r % NREC]); rec_r++; drawn = 0; }
    if (phase == P_SOFT || phase == P_NORMAL || phase == P_HARD) {
        send_capture();
        for (k = 0; k < NKEYS; k++) if (count[k] < WANT) { leds |= 1u << k; left += WANT - count[k]; }
    }
    plat_leds(1u << B_PLAY | (phase == P_PLAY && fixed_level ? 0u : 1u << B_FX), leds);
    if (now - drawn > 250u || !drawn) {
        drawn = now ? now : 1u;
        cv_begin(240, 112, C_BLACK);
        cv_text(8, 6, &FONT_B, PNAME[phase], C_HI);
        if (!started) cv_text(8, 40, &FONT_B, "WAIT, NO KEYS", C_HI);
        else if (phase == P_PLAY) {
            cv_text(8, 40, &FONT_B, fixed_level ? "B: FIXED" : "A: VELOCITY", C_HI); cv_text(8, 64, &FONT_B, "FX: A/B", C_GRAY);
        } else if (phase == P_FAST) cv_text(8, 40, &FONT_B, "TRILLS, REPEATS", C_HI);
        else { cv_text(8, 40, &FONT_B, left ? "LIT KEYS LEFT" : "DONE", C_HI); if (left) text_num(180, 40, (int32_t)left); cv_text(8, 64, &FONT_B, "REC: AGAIN", C_GRAY); }
        cv_text(8, 88, &FONT_B, "PLAY: NEXT", C_GRAY);
        cv_blit(0, 10); cv_begin(240, 80, C_BLACK);
        cv_text(8, 4, &FONT_B, "K1 CURVE", C_GRAY); text_num(180, 4, curve);
        cv_text(8, 28, &FONT_B, "K2 RANGE DB", C_GRAY); text_num(180, 28, range_db);
        cv_text(8, 52, &FONT_B, "LAST", C_GRAY); if (rec_w) text_num(180, 52, rec[(rec_w - 1u) % NREC].vel);
        cv_blit(0, 130);
    }
}
