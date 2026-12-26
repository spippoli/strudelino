/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Switches for the checks on the FM-1 (bench/README.md), so that one install compares everything: in the package that `make
 * package-bench` builds and in the simulator. In the package that we release they are constants, and no frame moves them. It also takes a table of costs (costs_frame() in costs.c), so that the rest of a check runs with what was just measured.
 *
 * F0 7D 42 WHICH HIGH LOW F7, a value of 14 bits: sets a switch, or with WHICH 0 none. The answer is F0 7D 42 and the values of
 * all of them, HIGH LOW each, in the order of the list below: so a script knows that it talks to this package. They go back to what
 * they are at the start at power-off, or with WHICH 127. Not part of the protocol with the Library. Included by app.c, after
 * lowpass.c. */

/*  X(name, at the start, what it does) */
#define SWITCHES(X) \
    X(ceiling, 7500, "what the budget lets the voices cost, on each core, in hundredths of a percent") \
    X(take_oldest, 0, "a new note takes the oldest released voice, not the quietest") \
    X(old_fuzz, 0, "the two hard clips that the fuzz was first chosen with, not the averaged one") \
    X(guarded, 1, "a voice is dropped before a block is late") \
    X(one_core, 0, "1: the second core gets no work, as if it did not start. 2: and new supersaws stay in stereo, to measure them") \
    X(fail_second, 0, "the second core stops in the middle of a voice: one core until power-off") \
    X(redraw, 0, "the whole screen is drawn again at every frame") \
    X(limited, 1, "the limiter turns loud peaks down. 0: it does not run, they are cut off, and the sound comes 0.7 ms early") \
    X(delay_move, 20, "ms in which the delay goes over to a new time") \
    X(numbered, 0, "the USB recording gets the number of each frame instead of the sound, to find those that are lost")

#if BENCH
static int costs_frame(const uint8_t *p, uint32_t n);      /* costs.c's */
#define X(name, first, what) static volatile uint32_t name = first;
SWITCHES(X)
#undef X

static int bench_frame(const uint8_t *p, uint32_t n)       /* main loop. p: the bytes between F0 and F7 */
{
#define X(name, first, what) &name,
    static volatile uint32_t *const all[] = {SWITCHES(X)};
#undef X
#define X(name, first, what) first,
    static const uint16_t firsts[] = {SWITCHES(X)};
#undef X
    uint8_t f[4u + 2u * (sizeof all / sizeof all[0])] = {0xF0u, 0x7Du, 0x42u};
    uint32_t k, length = 3;
    if (costs_frame(p, n))
        return 1;
    if (n != 5u || p[0] != 0x7Du || p[1] != 0x42u)
        return 0;
    if (p[2] >= 1u && p[2] <= sizeof all / sizeof all[0])
        *all[p[2] - 1u] = (uint32_t)p[3] << 7 | p[4];
    for (k = 0; k < sizeof all / sizeof all[0]; k++) {
        if (p[2] == 127u)
            *all[k] = firsts[k];
        f[length++] = (uint8_t)(*all[k] >> 7 & 127u), f[length++] = (uint8_t)(*all[k] & 127u);
    }
    f[length++] = 0xF7u;
    (void)plat_sysex_send(f, length);
    return 1;
}
#else
#define X(name, first, what) name = first,
enum { SWITCHES(X) };
#undef X
#endif

/* The fuzz as it was chosen in https://github.com/spippoli/strudelino/issues/7, for a last listen (issue 31): two clips one after
 * the other, that alias more. x is what the averaged one gets, before its offset. */
static inline float old_fuzz_clip(float x) { return old_out(2.5f * (old_out(0.4f * x + 0.35f) - 0.3363f)); }
