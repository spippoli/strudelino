/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The two cores (docs/adr/0002). The first one runs the audio interrupt and plans the block. Then each renders the voices that
 * the budget gave it (notes.c), at its own desk (mix.c); when both have finished, the fuzzes are shared out in the same way.
 *
 * If the second core does not start, or fails while playing, the Device goes on with one until power-off (fm1.toml:
 * cpu2_fallback). It can fail in the middle of a voice: it keeps what it is about to change (undo.c), so that the first core can go
 * on from there and the block is complete.
 *
 * Included by app.c, after mix.c. */

#define CORES 2u

static volatile uint8_t cores = 1;       /* that render sound: the audio interrupt's, once it runs. The main loop reads it */
PLAT_POOL static struct desk desks[CORES];
PLAT_POOL static float second_mix[2][APP_BLOCK];   /* the second desk's: the first writes into the block's own */

/* Starts the second core, in app_init: the only moment at which it can. */
static void cores_init(void)
{
    cores = plat_cpu2_set(1) == 0 ? 2u : 1u;
    supersaws_wide = cores == 2u;
}

static uint32_t cores_working(void) { return cores; }

/* Hands fn(1) to the second core. 0: it does not have it. */
static int second_starts(void (*fn)(uint32_t)) { return plat_cpu2_run(fn, 1u); }

/* ----------------------------------------------------------- simulator only --- */
/* A second core that can fail, which fm1-base's own simulation never does (APP_HOST_CPU2 in app.h). Its job runs whole, before
 * or after the first core's share: both must sound the same. The "core2" command (link.c) says what happens to the next jobs,
 * and with STRUDELINO_CORE2=silent in the environment it does not answer at the start. */
#ifdef PLAT_HOST
#include <setjmp.h>
static struct {
    uint8_t on, inside, later, misread;  /* takes jobs; one runs now; they run when they are waited for; the next is refused */
    uint8_t failed, why;
    uint32_t steps;                      /* the calls of core2_step before a fault, 0 for none */
    void (*job)(uint32_t);               /* the only one that is refused, or 0 for any */
    void (*fn)(uint32_t);                /* a job that has not run yet */
    uint32_t arg;
    jmp_buf out;
} core2;

int plat_cpu2_set(int on)
{
    const char *start = getenv("STRUDELINO_CORE2");
    if (on && start && !strcmp(start, "silent")) {
        core2.why = 5;
        return -1;
    }
    core2.on = (uint8_t)on;
    return 0;
}
static void core2_job(void (*fn)(uint32_t), uint32_t arg)
{
    if (core2.misread && (!core2.job || core2.job == fn)) {
        core2.failed = 1, core2.why = 1;
        return;
    }
    core2.inside = 1;
    int out = setjmp(core2.out);
    if (out)
        core2.failed = 1, core2.why = out == 2 ? 2 : 4;
    else
        fn(arg);
    core2.inside = 0;
}
static void second_stops(void)           /* bench.c's fail_second */
{
    if (core2.inside)
        longjmp(core2.out, 2);
}
static void core2_step(void)             /* a fault can come here: in the middle of a voice, or of a step (undo.c) */
{
    if (core2.inside && core2.steps && !--core2.steps)
        longjmp(core2.out, 1);
}
int plat_cpu2_on(void) { return core2.on; }
int plat_cpu2_run(void (*fn)(uint32_t), uint32_t arg)
{
    if (!core2.on)
        return 0;
    if (core2.later)
        core2.fn = fn, core2.arg = arg;
    else
        core2_job(fn, arg);
    return 1;
}
int plat_cpu2_wait(void)
{
    if (core2.fn)
        core2_job(core2.fn, core2.arg), core2.fn = 0;
    if (core2.failed)
        core2.on = core2.failed = 0;
    return core2.on ? 0 : -1;
}
uint32_t plat_core(void) { return core2.inside; }
void plat_cpu2_sync(void) {}
int plat_cpu2_busy(void) { return core2.fn != 0; }
int plat_cpu2_gave_up(void) { return core2.why; }
uint32_t plat_cpu2_bad(void) { return core2.why == 1; }
int plat_cpu2_barred(void) { return core2.why != 0; }
uint32_t plat_cpu2_stack(void) { return 0; }
#else
#define core2_step() ((void)0)
static void second_stops(void)           /* bench.c's fail_second. Never the first core, which then does the same share again */
{
    while (BENCH && plat_core())
        plat_cpu2_sync();                /* (fm1-base holds it after 8 ms) */
}
#endif
