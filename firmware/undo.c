/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The second core can stop in the middle of anything (cores.c). It works in steps: before each one it keeps what the step will
 * change, and when it is done that no longer counts. If it stops, the first core puts back what the last step had begun to change,
 * and goes on from there: all the steps before it stay done.
 *
 *   undo_keep(...), once for each thing that the step changes; undo_ready(); the step; undo_done()
 *
 * Included by app.c, after cores.c. */

#define UNDO_THINGS 18u
#define UNDO_BYTES 9472u                 /* the largest step: notes.c checks it */

PLAT_POOL static struct {
    volatile uint8_t ready;              /* a step is under way, and all that it changes is here */
    uint32_t things, used;
    struct { void *of; uint32_t bytes, at; } thing[UNDO_THINGS];   /* at: where its copy is, or NOTHING if it is all zeros */
    uint32_t copy[UNDO_BYTES / 4u];
} undo;
#define NOTHING 0xFFFFFFFFu

/* empty: it is all zeros now, so no copy is needed */
static void undo_keep(void *of, uint32_t bytes, int empty)
{
    uint32_t at = empty ? NOTHING : undo.used;
    undo.thing[undo.things].of = of, undo.thing[undo.things].bytes = bytes, undo.thing[undo.things].at = at;
    undo.things++;
    if (empty)
        return;
    memcpy(undo.copy + at, of, bytes);
    undo.used += (bytes + 3u) / 4u;
}

static void undo_ready(void)
{
    plat_cpu2_sync();
    undo.ready = 1;
    plat_cpu2_sync();
}

static void undo_done(void)
{
    plat_cpu2_sync();
    undo.ready = 0;
    plat_cpu2_sync();
    undo.things = undo.used = 0;
}

static void undo_forget(void) { undo.ready = 0, undo.things = undo.used = 0; }   /* the first core, before a job */

static void undo_put_back(void)          /* the first core, when the second has stopped */
{
    uint32_t k;
    for (k = 0; undo.ready && k < undo.things; k++) {
        if (undo.thing[k].at == NOTHING)
            memset(undo.thing[k].of, 0, undo.thing[k].bytes);
        else
            memcpy(undo.thing[k].of, undo.copy + undo.thing[k].at, undo.thing[k].bytes);
    }
    undo_forget();
}
