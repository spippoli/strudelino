/* fm1-base's own receive code (bsp/chip/usb.c: ep1_take and its queues) on the host, fed with the events measure.mjs makes.
 * The queues are the real code. The clock around them is a model: USB polled every 0.5 ms but never during a render, the
 * render at the start of each block emptying the MIDI queue (or a 1 kHz tick doing it), the main loop taking one SysEx frame per pass.
 * It answers: at which render is each note known? It says nothing about the browser, the cable or the codec.
 *   queues LOAD% PASS_US HOOK PACKED PHASE_US TICK < events      (one line per event: time_us message-number event-hex commit)
 * HOOK 1: our frames are read byte by byte in the interrupt and kept out of the platform's SysEx queue.
 * TICK 1: the app empties the MIDI queue every 1 ms from app_tick instead of once per render.
 * PACKED 1: the computer fills packets with 16 events; 0: a packet for each message.
 * Uses the mocks of fm1-base's own test by including it (MPL-2.0, not copied). SPDX-License-Identifier: GPL-3.0-or-later */
#include <stdint.h>
static void app_byte(uint8_t b);
#define FELUCCA_SYSEX_BYTE(b) app_byte(b)
static uint32_t irq_save(void) { return 0; } /* one thread here */
static void irq_restore(uint32_t f) { (void)f; }
#define main platform_test_main
#include "sysex_queue_test.c"
#undef main

#define BLOCK 5804u /* us: 256 frames at 44,117.6 Hz */
#define MAX 400000u
static uint32_t t_us[MAX], msg_of[MAX], event[MAX], commit[MAX], n_ev;
static uint32_t ready[MAX];
static uint32_t chan_commit[MAX], chan_w, chan_r, frame_commit[MAX], frame_w, frame_r;
static uint32_t now, hook, pos, ours, done_frames, taken;

static uint32_t next_render(uint32_t t) { return (t + BLOCK - 1u) / BLOCK * BLOCK; }
static void app_byte(uint8_t b)
{
    if (b == 0xF0u) { pos = 0; ours = 0; return; }
    pos++;
    if (pos == 1u) ours = b == 0x7Du;
    if (pos == 2u && (ours = ours && b == 0x55u) && hook)
        sx_collect = 0; /* the platform forgets the frame: nothing is queued for the main loop */
    if (b == 0xF7u && hook) { uint32_t c = frame_commit[done_frames++]; if (c && ours) ready[c - 1u] = next_render(now); }
}

int main(int argc, char **argv)
{
    uint32_t load, pass, packed, phase, tick, i = 0, held = 0, held_n = 0, naks_ = 0, peak = 0, notes = 0, next_pass = 0, quiet = 0;
    uint8_t b[64];
    if (argc != 7) return 2;
    load = BLOCK * (uint32_t)atoi(argv[1]) / 100u; pass = (uint32_t)atoi(argv[2]); hook = (uint32_t)atoi(argv[3]);
    packed = (uint32_t)atoi(argv[4]); phase = (uint32_t)atoi(argv[5]); tick = (uint32_t)atoi(argv[6]);
    while (n_ev < MAX && scanf("%u %u %x %u", &t_us[n_ev], &msg_of[n_ev], &event[n_ev], &commit[n_ev]) == 4) {
        t_us[n_ev] += phase;
        if (commit[n_ev] > notes) notes = commit[n_ev];
        n_ev++;
    }
    in_isr = 1;
    for (now = 0; quiet < 400000u; now += 100u) {
        uint32_t in_block = now % BLOCK, used;
        quiet = i == n_ev && !held && mi_r == mi_w && sx_made == sx_taken ? quiet + 100u : 0;
        if (tick ? now % 1000u == 0u : in_block < 100u) /* the app empties the MIDI queue */
            for (; mi_r != mi_w; mi_r++, chan_r++)
                if (chan_commit[chan_r]) ready[chan_commit[chan_r] - 1u] = next_render(now - (in_block < 100u ? in_block : 0u));
        if (in_block >= load && now >= next_pass) { /* a pass of the main loop */
            const uint8_t *p; uint32_t n;
            next_pass = now + pass;
            if (ota_frame_get(&p, &n)) {
                uint32_t c = frame_commit[frame_r++];
                if (c && !hook) ready[c - 1u] = next_render(now);
                ota_frame_done(); taken++;
            }
        }
        if (in_block < load || (now % 500u && in_block >= load + 100u)) continue; /* 2 kHz, and at once after a render */
        if (!held && i < n_ev && t_us[i] <= now) { /* the computer's next packet */
            uint32_t m = msg_of[i];
            for (held_n = 0; held_n < 16u && i < n_ev && t_us[i] <= now && (packed || msg_of[i] == m); held_n++, i++) {
                uint32_t k, cin = event[i] >> 24;
                for (k = 0; k < 4u; k++) b[4u * held_n + k] = (uint8_t)(event[i] >> (24u - 8u * k));
                if (cin >= 8u) chan_commit[chan_w++] = commit[i];
                else if (cin != 4u) frame_commit[frame_w++] = commit[i];
            }
            held = 1;
        }
        if (held) { if (ep1_take(b, held_n * 4u)) held = 0; else naks_++; }
        used = mi_w - mi_r; if (used > peak) peak = used;
    }
    printf("naks %u peak %u taken-by-loop %u\n", naks_, peak, taken);
    for (i = 0; i < notes; i++) printf("%u\n", ready[i] - phase);
    return 0;
}
