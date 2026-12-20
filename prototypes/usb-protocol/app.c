/* PROTOTYPE, throwaway. Does the protocol of ADR 0005 hold on the FM-1? Issue #21. README.md has the frame layouts.
 * Our frames (F0 7D 55 ..) are read in the USB interrupt and kept from the platform's queue by clearing its private
 * sx_collect. The same frames as F0 7D 56 .. take the platform's normal path, for comparison.
 * SPDX-License-Identifier: GPL-3.0-or-later */
#include "fastmath.h"

#define TPS 24000000u                                  /* plat_ticks24 a second */
#define FRAME_T 544u                                   /* ticks a frame, if the audio clock is 24 MHz / 544 = 44117.647 Hz: measured below */
#define BLOCK_T (APP_BLOCK * FRAME_T)
#define NWAIT 64
#define NVOICE 16
#define NLOG 4096u
#define NTEST 16384u

/* ------------------------------------------------------------------ device time: microseconds since the start, 64 bit */
static volatile uint32_t ck_seq, ck_last;
static volatile uint64_t ck_t;                         /* ticks, moved on by the render only; USB is never polled inside a render */
static uint64_t now_t(void)
{
    uint32_t s; uint64_t t;
    do { s = ck_seq; t = ck_t + (uint32_t)(plat_ticks24() - ck_last); } while ((s & 1u) || s != ck_seq);
    return t;
}
static void ck_step(void) { uint32_t n = plat_ticks24(); ck_seq++; ck_t += (uint32_t)(n - ck_last); ck_last = n; ck_seq++; }

/* ------------------------------------------------------------------ what is counted */
enum { S_FRAMES, S_BADCHECK, S_BADFORM, S_TEST, S_UNIQUE, S_DUP, S_ORDER, S_PLATFORM, S_PACKETS, S_FULL, S_BYTES, S_FIRST, S_LAST,
       S_CHMSG, S_CHPACKETS, S_NOTES, S_LATE, S_NOROOM, S_SEQGAP, S_WAITMAX, S_LIVE, S_PINGS, S_BLOCKS, S_REDRAWS, S_ERRMIN, S_ERRMAX, S_SHIFT,
       S_STARTED, S_CHFIRST, S_CHLAST, S_WAITING, S_HELD, S_XRUNS, S_CPU, S_LOG, S_NOW, NSTAT };
static volatile uint32_t st[NSTAT];
static uint8_t seen[NTEST / 8u];
static volatile uint8_t want_clear, want_stats, ping_w, ping_r;
static struct { uint8_t n; uint64_t t; } pings[8];
/* log: type in the low byte of a */
enum { L_LEAD = 1, L_LIVE, L_CLICK, L_MAIN, L_START };
static struct { uint32_t a, b; } lg[NLOG];
static volatile uint32_t lg_n;
static volatile int32_t dump_at = -1;
static void put(uint32_t type, uint32_t a, uint32_t b)  /* interrupts that never nest into each other: USB poll and render; main loop: plat_lock */
{
    uint32_t i = lg_n;
    if (i >= NLOG) return;
    lg[i].a = type | a << 8; lg[i].b = b; lg_n = i + 1u;
}

/* ------------------------------------------------------------------ notes */
typedef struct { uint64_t due; float freq, gain, cut, res, pan, len; uint8_t on, timed, sound; } note_t;
typedef struct { uint8_t on, sound, stock; uint32_t wait, left; float ph, inc, env, rel, gl, gr, k, lp, bp, t; float cut; } voice_t;
static note_t wait_q[NWAIT];
static voice_t vo[NVOICE];
static volatile uint8_t flush_req;
static volatile float live_cut;                        /* 0: none yet */
static volatile uint8_t load_pct, redraw_all, drone, local_mode, click_ms;
static volatile uint8_t ab, ab_map;                    /* the blind test: which of A and B is on, and what A is */
static uint32_t enc_count[NE];
static uint32_t click_t[128];                          /* when each K1 count happened, microseconds */

static float u_freq(uint32_t v) { return 20.f * fm_exp2f((float)v * (10.f / 16383.f)); }
static float u_time(uint32_t v) { return v ? .0005f * fm_exp2f((float)(v - 1u) / 1024.f) : 0.f; }

/* a note body (protocol.mjs): sound, pitch hi lo, length hi lo, groups, a mask per group, 14 bits per control */
static const uint8_t *body(const uint8_t *p, const uint8_t *end, uint64_t due, int timed)
{
    note_t n = {0}; uint8_t masks[7]; uint32_t g, k, i, w;
    if (end - p < 6) return 0;
    n.sound = p[0]; n.freq = 440.f * fm_exp2f(((float)(p[1] << 7 | p[2]) / 128.f - 69.f) / 12.f);
    n.len = u_time((uint32_t)p[3] << 7 | p[4]); g = p[5]; p += 6;
    n.gain = .8f; n.cut = 20000.f; n.pan = .5f; n.due = due; n.timed = (uint8_t)timed;
    for (k = 0; k < 7u; k++) masks[k] = 0;
    for (k = 0; k < 7u; k++) if (g >> k & 1u) { if (p >= end) return 0; masks[k] = *p++; }
    for (k = 0; k < 49u; k++) if (masks[k / 7u] >> (k % 7u) & 1u) {
        uint32_t v;
        if (end - p < 2) return 0;
        v = (uint32_t)p[0] << 7 | p[1]; p += 2;
        if (k == 0u) n.gain = (float)v / 4096.f;
        else if (k == 1u) n.cut = u_freq(v);
        else if (k == 2u) n.res = (float)v / 256.f;
        else if (k == 4u) n.pan = (float)v / 16382.f;
    }
    st[S_NOTES]++;
    for (i = 0, w = 0; i < NWAIT; i++) w += wait_q[i].on;
    if (w + 1u > st[S_WAITMAX]) st[S_WAITMAX] = w + 1u;
    for (i = 0; i < NWAIT; i++) if (!wait_q[i].on) { n.on = 1; wait_q[i] = n; return p; }
    st[S_NOROOM]++;
    return p;
}
static void frame(const uint8_t *f, uint32_t n)         /* from the byte after 7D 55, to before F7 */
{
    const uint8_t *p = f + 1, *end = f + n; uint64_t now = now_t(); uint32_t i, s = 0;
    static uint8_t seq; static uint32_t order;
    if (!n) return;
    st[S_FRAMES]++;
    if (f[0] == 0x01u) { if (n > 1u) { pings[ping_w & 7u].n = f[1]; pings[ping_w & 7u].t = now; ping_w++; st[S_PINGS]++; } return; }
    if (f[0] == 0x60u) { want_stats = 1; return; }
    if (f[0] == 0x61u && n > 2u) { dump_at = (int32_t)(f[1] << 7 | f[2]); return; }
    if (f[0] == 0x40u) {                                /* test: number hi lo, filler, check */
        uint32_t k;
        for (i = 0; i < n; i++) s += f[i];
        if (s & 127u || n < 4u) { st[S_BADCHECK]++; return; }
        k = (uint32_t)f[1] << 7 | f[2];
        st[S_TEST]++;
        if (seen[k >> 3] >> (k & 7u) & 1u) st[S_DUP]++; else { seen[k >> 3] |= (uint8_t)(1u << (k & 7u)); st[S_UNIQUE]++; }
        if (st[S_TEST] > 1u && k != order) st[S_ORDER]++;
        order = k + 1u;
        return;
    }
    if ((f[0] & 0x70u) == 0x10u) { if (!body(p, end, now, 0)) st[S_BADFORM]++; return; }
    if (f[0] != 0x20u || n < 3u) { st[S_BADFORM]++; return; }
    for (i = 0; i < n; i++) s += f[i];
    if (s & 127u) { st[S_BADCHECK]++; return; }
    if (*p != seq) st[S_SEQGAP]++;
    seq = (uint8_t)((*p++ + 1u) & 127u); end--;
    while (p < end) {
        uint32_t h = *p++;
        if (h < 0x10u && end - p >= 2) {
            int32_t u = (int32_t)((uint32_t)p[0] << 7 | p[1]), d = ((u - (int32_t)(uint32_t)(now / 6000u) + 8192) & 16383) - 8192;
            int64_t due = (int64_t)(now / 6000u + 0) * 6000 + (int64_t)d * 6000;
            put(L_LEAD, 0, (uint32_t)((due - (int64_t)now) / 24));
            if (due < (int64_t)now) { st[S_LATE]++; due = (int64_t)now; }
            p = body(p + 2, end, (uint64_t)due, 1);
            if (!p) { st[S_BADFORM]++; return; }
        } else if (h >> 4 == 1u && end - p >= 4) {      /* live: control, value, and here the click it answers */
            float c = u_freq((uint32_t)p[1] << 7 | p[2]); uint32_t us = (uint32_t)(now / 24u);
            if (p[0] == 1u && !(local_mode && drone)) live_cut = c;
            st[S_LIVE]++; put(L_LIVE, p[3], us - click_t[p[3]]);
            for (i = 0; i < NWAIT; i++) if (wait_q[i].on && wait_q[i].sound == 1u) wait_q[i].cut = c;
            p += 4;
        } else if (h == 0x20u) flush_req = 1;
        else { st[S_BADFORM]++; return; }
    }
}
void app_sysex_byte(uint8_t b)                          /* USB interrupt, before the platform keeps the byte */
{
    static uint8_t f[256]; static uint32_t n, own, last, in_packet;
    uint32_t t = plat_ticks24();
    if (t - last > 60u * 24u) { if (in_packet >= 48u) st[S_FULL]++; in_packet = 0; st[S_PACKETS]++; if (!st[S_BYTES]) st[S_FIRST] = (uint32_t)(now_t() / 24u); }
    last = t; in_packet++; st[S_BYTES]++;
    if (in_packet == 1u || b == 0xF7u) st[S_LAST] = (uint32_t)(now_t() / 24u);
    if (b == 0xF0u) { n = 0; own = 0; return; }
    if (b == 0xF7u) { if (own) frame(f + 2, n - 2u); own = 0; n = 0; return; }
    if (n < sizeof f) f[n++] = b; else own = 0;
    if (n == 2u && f[0] == 0x7Du && f[1] == 0x55u) {
        own = 1;
#if !defined(PLAT_HOST) && FELUCCA_OTA
        sx_collect = 0;                                 /* usb.c's: do not queue this frame for the main loop */
#endif
    }
}
int app_sysex(const uint8_t *p, uint32_t n) { if (n > 2u && p[0] == 0x7Du && p[1] == 0x56u) { st[S_PLATFORM]++; return 1; } return 0; }

/* ------------------------------------------------------------------ sound */
static void start(const note_t *n, uint32_t at)
{
    uint32_t i, b = 0; voice_t *v;
    for (i = 0; i < NVOICE; i++) { if (!vo[i].on) { b = i; break; } if (!vo[i].stock && vo[i].left < vo[b].left) b = i; }
    v = &vo[b]; *v = (voice_t){0};
    v->on = 1; v->sound = n->sound; v->wait = at; v->left = (uint32_t)(n->len * 44117.647f) + 1u;
    v->inc = n->freq / 44117.647f; v->gl = n->gain * (1.f - n->pan) * 2.f; v->gr = n->gain * n->pan * 2.f;
    v->cut = n->cut; v->k = 1.4f / (1.f + n->res * .2f); if (v->k < .08f) v->k = .08f;
    v->env = n->sound ? 0.f : 1.f;
    st[S_STARTED]++;
}
static float cut_now = 800.f;
static void voice(voice_t *v, float *l, float *r, uint32_t n, float cut)
{
    uint32_t i = v->wait < n ? v->wait : n; float g, a1, a2, a3, w;
    v->wait -= i; if (i == n) return;
    w = 3.14159f * (cut < 15000.f ? cut : 15000.f) / 44117.647f; g = fm_sinf(w) / fm_sinf(w + 1.5707963f);
    a1 = 1.f / (1.f + g * (g + v->k)); a2 = g * a1; a3 = g * a2;
    for (; i < n; i++) {
        float x;
        if (!v->sound) {                                /* click: 2 kHz, gone in 10 ms, full level on its first sample */
            x = fm_cosf(6.2831853f * v->ph) * v->env; v->env *= .990f; v->ph += 2000.f / 44117.647f; if (v->ph >= 1.f) v->ph -= 1.f;
            if (v->env < .0005f) { v->on = 0; return; }
        } else {
            float dt = v->inc, p = v->ph, v3, v1, v2, tgt = v->left ? 1.f : 0.f;
            x = 2.f * p - 1.f;
            if (p < dt) { float q = p / dt; x -= q + q - q * q - 1.f; } else if (p > 1.f - dt) { float q = (p - 1.f) / dt; x -= q * q + q + q + 1.f; }
            v->ph = p + dt >= 1.f ? p + dt - 1.f : p + dt;
            v3 = x - v->lp; v1 = a1 * v->bp + a2 * v3; v2 = v->lp + a2 * v->bp + a3 * v3; v->bp = 2.f * v1 - v->bp; v->lp = 2.f * v2 - v->lp;
            v->env += (tgt - v->env) * .004f; x = v2 * v->env * .4f;
            if (v->left) { if (!v->stock) v->left--; } else if (v->env < .0005f) { v->on = 0; return; }
        }
        l[i] += x * v->gl; r[i] += x * v->gr;
    }
}
static void channel(uint32_t p)
{
    uint32_t s = p >> 8 & 0xFFu, a = p >> 16 & 0x7Fu, v = p >> 24 & 0x7Fu, i, t = plat_midi_in_t24(); static uint32_t last;
    if (s != 0xBFu) {
        uint32_t us = (uint32_t)(now_t() / 24u) - (plat_ticks24() - t) / 24u;
        if (!st[S_CHMSG]) st[S_CHFIRST] = us;
        st[S_CHLAST] = us; st[S_CHMSG]++; if (t != last || st[S_CHMSG] == 1u) st[S_CHPACKETS]++; last = t;
    }
    if (s == 0xBFu) {
        if (a == 1u) load_pct = (uint8_t)(v > 92u ? 92u : v);
        if (a == 2u) redraw_all = v != 0;
        if (a == 3u) want_clear = 1;
        if (a == 4u) click_ms = (uint8_t)v;
        if (a == 5u) { drone = v != 0; }
        if (a == 6u) { ab_map = (uint8_t)(v & 1u); ab = 0; local_mode = ab ^ ab_map; }
    } else if ((s & 0xF0u) == 0x90u && v) {             /* stock .midi(): held until its note-off */
        note_t n = {0}; n.sound = 1; n.freq = 440.f * fm_exp2f(((float)a - 69.f) / 12.f); n.gain = (float)v / 127.f; n.cut = 3000.f; n.pan = .5f;
        for (i = 0; i < NVOICE && vo[i].on; i++) {}
        if (i < NVOICE) { start(&n, 0); vo[i].stock = (uint8_t)(a + 1u); }
    } else if ((s & 0xE0u) == 0x80u) { for (i = 0; i < NVOICE; i++) if (vo[i].on && vo[i].stock == a + 1u) { vo[i].stock = 0; vo[i].left = 0; } }
    else if ((s & 0xF0u) == 0xB0u && (a == 120u || a == 123u)) { for (i = 0; i < NVOICE; i++) if (vo[i].on) { vo[i].stock = 0; vo[i].left = 0; } }
}
static void click(uint32_t k, int32_t d)                /* an encoder moved: its running count to the computer, the time kept */
{
    uint32_t us = (uint32_t)(now_t() / 24u), c, o = enc_count[k], i;
    enc_count[k] += (uint32_t)d; c = enc_count[k] & 127u;
    if (k == EN_K1) {
        for (i = o; i != enc_count[k];) { i += d > 0 ? 1u : ~0u; click_t[i & 127u] = us; }
        if (local_mode && drone) {
            float x = (live_cut > 0.f ? live_cut : 800.f) * fm_exp2f((float)d * 6.3219f / 256.f);
            live_cut = x < 100.f ? 100.f : x > 8000.f ? 8000.f : x;
        }
    }
    put(L_CLICK, k | (uint32_t)(d & 255) << 8, us);
    plat_midi_out(0x0Bu | 0xBFu << 8 | (20u + k) << 16 | c << 24);
}
void app_render(int32_t *lr, uint32_t n, uint32_t master_q12)
{
    static float l[APP_BLOCK], r[APP_BLOCK], gain_now; static uint64_t sched; static uint32_t blocks, auto_n, auto_t; static int32_t wmin;
    static voice_t dv; static float dg;
    uint32_t t0 = plat_ticks24(), i, p; int port; int64_t err; float g = (float)master_q12 / 4096.f * 5000000.f, tg;
    ck_step();
    if (want_clear) { for (i = 0; i < NSTAT; i++) st[i] = 0; for (i = 0; i < sizeof seen; i++) seen[i] = 0; lg_n = 0; st[S_ERRMIN] = 0x7FFFFFFFu; st[S_ERRMAX] = 0x80000000u; want_clear = 0; }
    /* when this block should start if the audio ran exactly on the crystal: the render's own start has jitter */
    err = (int64_t)(ck_t - sched);
    if (!blocks || err > (int64_t)BLOCK_T || err < -(int64_t)BLOCK_T) { sched = ck_t; err = 0; wmin = 0x7FFFFFFF; st[S_SHIFT] += 1000000u; }
    if ((int32_t)err < (int32_t)st[S_ERRMIN]) st[S_ERRMIN] = (uint32_t)err;
    if ((int32_t)err > (int32_t)st[S_ERRMAX]) st[S_ERRMAX] = (uint32_t)err;
    if ((int32_t)err < wmin) wmin = (int32_t)err;
    if ((++blocks & 127u) == 0u) { sched = (uint64_t)((int64_t)sched + wmin / 2); st[S_SHIFT] += (uint32_t)(wmin / 2); wmin = 0x7FFFFFFF; }
    st[S_BLOCKS]++;
    while (plat_midi_in(&p, &port)) channel(p);
    for (i = 0; i < NE; i++) { int32_t d = plat_enc((int)i); if (d) click(i, d); }
    if (click_ms && (auto_t += 1u) * 580u >= (uint32_t)click_ms * 1000u / 10u) { auto_t = 0; auto_n++; click(EN_K1, (auto_n >> 6 & 1u) ? -1 : 1); }   /* 5.80 ms a block */
    if (flush_req) { for (i = 0; i < NWAIT; i++) wait_q[i].on = 0; for (i = 0; i < NVOICE; i++) if (!vo[i].stock) vo[i].left = 0; flush_req = 0; }
    for (i = 0; i < NWAIT; i++) if (wait_q[i].on) {
        int64_t in = (int64_t)(wait_q[i].due - sched);
        if (!wait_q[i].timed) in = 0;                   /* on arrival: the start of the next block */
        if (in < (int64_t)(n * FRAME_T)) {
            uint32_t at = in > 0 ? (uint32_t)in / FRAME_T : 0u;
            start(&wait_q[i], at); wait_q[i].on = 0;
            if (in < 0) put(L_START, 1, (uint32_t)(in / 24));
        }
    }
    for (i = 0; i < n; i++) l[i] = r[i] = 0.f;
    if (live_cut > 0.f) cut_now += (live_cut - cut_now) * .7f;  /* about 5 ms */
    for (i = 0; i < NVOICE; i++) if (vo[i].on) voice(&vo[i], l, r, n, vo[i].sound == 1u && !vo[i].stock && live_cut > 0.f ? cut_now : vo[i].cut);
    if (!dv.on) { dv.on = 1; dv.sound = 1; dv.stock = 1; dv.left = 1; dv.inc = 110.f / 44117.647f; dv.k = .25f; }
    tg = drone ? .7f : 0.f; dg += (tg - dg) * .1f; dv.gl = dv.gr = dg;
    voice(&dv, l, r, n, cut_now);
    for (i = 0; i < n; i++) {
        float a, b;
        gain_now += (g - gain_now) * .004f; a = l[i] * gain_now; b = r[i] * gain_now;
        lr[2 * i] = (int32_t)(a > 8300000.f ? 8300000.f : a < -8300000.f ? -8300000.f : a);
        lr[2 * i + 1] = (int32_t)(b > 8300000.f ? 8300000.f : b < -8300000.f ? -8300000.f : b);
    }
    sched += BLOCK_T;
    while (plat_ticks24() - t0 < BLOCK_T / 100u * load_pct) {}  /* the pretended engine */
}
void app_panic(void) { uint32_t i; for (i = 0; i < NVOICE; i++) vo[i].on = 0; for (i = 0; i < NWAIT; i++) wait_q[i].on = 0; drone = 0; }
void app_init(void) { st[S_ERRMIN] = 0x7FFFFFFFu; st[S_ERRMAX] = 0x80000000u; plat_usb_audio_full(1); }

/* ------------------------------------------------------------------ main loop */
void app_say(const char *a, const char *b) { (void)a; (void)b; }
void app_input_only(void) {}
void app_ui_init(void) { lcd_fill(0, 0, 240, 240, C_BLACK); }
static uint8_t *num(uint8_t *o, uint64_t v, int k) { while (k--) { *o++ = (uint8_t)(v & 127u); v >>= 7; } return o; }
static void line(int32_t y, const char *name, uint32_t v)
{
    char t[12], s[12]; int n = 0, i = 0;
    do t[n++] = (char)('0' + v % 10u); while (v /= 10u);
    while (n) s[i++] = t[--n];
    s[i] = 0;
    cv_text(8, y, &FONT_B, name, C_GRAY); cv_text(150, y, &FONT_B, s, C_HI);
}
void app_frame(void)
{
    static uint32_t last_draw, spin, btn, main_count; static uint8_t f[200]; uint8_t *o; uint32_t now = plat_ms(), b, i;
    while (ping_r != ping_w) {                          /* reply: n, time in, time out, the encoder counts could follow */
        o = f; *o++ = 0xF0; *o++ = 0x7D; *o++ = 0x55; *o++ = 0x02; *o++ = pings[ping_r & 7u].n;
        o = num(o, pings[ping_r & 7u].t / 24u, 5); o = num(o, now_t() / 24u, 5); *o++ = 0xF7;
        (void)plat_sysex_send(f, (uint32_t)(o - f)); ping_r++;
    }
    if (want_stats) {
        want_stats = 0; st[S_XRUNS] = plat_xruns(); st[S_CPU] = plat_cpu_pct(); st[S_LOG] = lg_n; st[S_NOW] = (uint32_t)(now_t() / 24u);
        for (b = 0, i = 0; i < NWAIT; i++) b += wait_q[i].on;
        st[S_WAITING] = b; for (b = 0, i = 0; i < NVOICE; i++) b += vo[i].on; st[S_HELD] = b;
        o = f; *o++ = 0xF0; *o++ = 0x7D; *o++ = 0x55; *o++ = 0x60;
        for (i = 0; i < NSTAT; i++) o = num(o, st[i], 5);
        *o++ = 0xF7; (void)plat_sysex_send(f, (uint32_t)(o - f));
    }
    if (dump_at >= 0) {                                 /* 16 log entries from dump_at * 16 */
        uint32_t at = (uint32_t)dump_at * 16u; dump_at = -1;
        o = f; *o++ = 0xF0; *o++ = 0x7D; *o++ = 0x55; *o++ = 0x61;
        for (i = at; i < at + 16u && i < lg_n && i < NLOG; i++) { o = num(o, lg[i].a, 5); o = num(o, lg[i].b, 5); }
        *o++ = 0xF7; (void)plat_sysex_send(f, (uint32_t)(o - f));
    }
    if (enc_count[EN_K1] != main_count) {               /* when a main loop that drew first would have seen the same clicks */
        uint32_t d = enc_count[EN_K1] - main_count, lk = plat_lock(); main_count += d;
        put(L_MAIN, d & 255u, (uint32_t)(now_t() / 24u)); plat_unlock(lk);
    }
    b = plat_buttons();
    if ((b & ~btn) >> B_PLAY & 1u) drone = !drone;
    if ((b & ~btn) >> B_FX & 1u) { ab ^= 1u; local_mode = ab ^ ab_map; }
    if (b != btn) last_draw = 0;
    btn = b;
    if (redraw_all || now - last_draw > 200u) {
        last_draw = now; spin += 5u; st[S_REDRAWS]++;
        cv_begin(240, 144, C_BLACK);
        cv_text(8, 6, &FONT_B, drone ? (ab ? "SOUND B" : "SOUND A") : "PLAY: DRONE", C_HI); cv_text(150, 6, &FONT_B, "FX: A/B", C_GRAY);
        line(34, "CUTOFF", (uint32_t)(live_cut > 0.f ? live_cut : 800.f)); line(62, "FRAMES", st[S_FRAMES]);
        line(90, "CPU %", plat_cpu_pct()); line(118, "LATE BLOCKS", plat_xruns());
        cv_blit(0, 0);
        if (redraw_all || spin % 25u == 0u) { cv_begin(240, 96, C_BLACK); cv_rect((int32_t)(spin % 200u), 10, 40, 76, C_HI); cv_blit(0, 144); }
    }
}
