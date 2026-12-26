/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Blocks that risk being late. The budget plans what the voices cost, but the FM-1 can take longer: its worst blocks were 3 to 13
 * points above the plan (https://github.com/spippoli/strudelino/issues/30). So each core looks at the clock before each of its
 * voices. If what is left would not be ready in time, the weakest voice that it has not rendered yet fades out at once, and
 * another, until it would: one note less, and not a crackle. The effects never give way.
 *
 * What is left is worked out from the costs and from the core's pace: how long a cost really took in the blocks before, the
 * fuzzes too, and in this one.
 *
 * And what the "load" readout tells (app_log), for the checks on the FM-1 (bench/README.md). Included by app.c, after cores.c. */

#define BLOCK_TICKS ((float)APP_BLOCK * (float)PLAT_TICKS_PER_US * 1000000.0f / AUDIO_RATE)   /* clock24 counts in a block */
#define IN_TIME 9000u                    /* hundredths of a percent of a block: all must be ready by then. The rest is for USB, */
                                         /* the output, and one voice that takes longer than thought */
#define PACE_LEAST 0.25f                 /* a core's pace is never thought faster than this, */
#define PACE_SPAN 15000.0f               /* and it is learnt over about this much cost: 2 full blocks, or many of a few notes, in */
                                         /* which one interrupt would weigh more than the voices */
#define PACE_TRUST 6000.0f               /* a block tells its own pace, if slower, as far as it has done this much cost: sooner, one */
                                         /* interrupt would pass for slow work, and voices would go for nothing */

static struct {
    uint32_t started;                    /* when this block did, on work_clock */
    float after;                         /* what comes after the voices costs: the fuzzes. (The limiter too, always the same) */
    int lost;                            /* the second core failed in it: its share is done again, whole, late or not */
} due;
static float pace[CORES] = {1.0f, 1.0f}; /* 1: a cost takes as long as costs.c says */
static volatile uint32_t dropped[CORES]; /* voices, each core counts its own */
static volatile uint32_t took_too_long;  /* blocks */

/* What the "load" readout tells: sums and worst since it was last read, in hundredths of a percent of a block. */
struct load_figures {
    uint32_t blocks, taken;              /* voices that new notes took */
    uint32_t all, all_worst;             /* the whole render, on the first core */
    uint32_t plan, plan_worst;           /* of it, before the first voice */
    uint32_t second, second_worst;       /* the second core's shares */
    uint32_t cost[CORES];                /* and what costs.c said of each core's voices and fuzzes */
};
static struct load_figures figures;      /* the audio interrupt's */
static struct load_figures figures_read;
static volatile uint8_t figures_asked, figures_given;

/* ----------------------------------------------------------- simulator only --- */
/* The simulator's processor takes as long as costs.c says, times `slow` percent: each core has a clock that its work moves. */
#ifdef PLAT_HOST
static uint32_t work_time[CORES], slow = 100, work_worst;
static uint32_t stall;                   /* hundredths of a percent of a block that an interrupt takes after a core's first voice */
static uint32_t work_clock(uint32_t core) { return work_time[core]; }
static void work(uint32_t core, uint32_t frames, uint32_t cost)
{
    work_time[core] += (uint32_t)((float)cost * (float)frames / (float)APP_BLOCK * (float)slow / 100.0f * (BLOCK_TICKS / 10000.0f));
}
static void work_stalls(uint32_t core) { work_time[core] += (uint32_t)((float)stall * (BLOCK_TICKS / 10000.0f)); }
static void work_together(void)          /* the cores wait for each other */
{
    work_time[0] = work_time[1] = work_time[0] > work_time[1] ? work_time[0] : work_time[1];
}
#define late_there() 0u
#else
#define work_clock(core) plat_ticks24()
#define work(core, frames, cost) ((void)0)
#define work_stalls(core) ((void)0)
#define work_together() ((void)0)
#define late_there() plat_xruns()
#endif

/* fm1-base counts the blocks that missed their half of the buffer, but not one that was late by about two blocks, as when the
 * second core stops: that half is free again. So those that took too long are counted here too. */
static uint32_t late_blocks(void) { return late_there() > took_too_long ? late_there() : took_too_long; }

static uint32_t voices_dropped(void) { return dropped[0] + dropped[1]; }

/* --------------------------------------------------------- audio interrupt --- */
static uint32_t share_of_block(uint32_t ticks) { return (uint32_t)((float)ticks * (10000.0f / BLOCK_TICKS) + 0.5f); }

/* how much of the block has gone, in hundredths of a percent */
static float gone(uint32_t core) { return (float)(work_clock(core) - due.started) * (10000.0f / BLOCK_TICKS); }

/* Would a core that still has voices of cost `left` be late? done: the cost of those it has rendered since `begun`. */
static int at_risk(uint32_t core, float left, float done, uint32_t begun)
{
    float p = pace[core];
    p = fm_maxf(p, ((float)(work_clock(core) - begun) * (10000.0f / BLOCK_TICKS) + p * PACE_TRUST) / (done + PACE_TRUST));
    return guarded && !due.lost && gone(core) + (fm_maxf(left, 0.0f) + due.after) * p > (float)(IN_TIME - COST_LIMITER);
}

/* A core's share of a block is ready, voices and fuzzes: it cost this much, and took so long. */
static void learn_pace(uint32_t core, float cost, float took)
{
    if (cost > 0.0f && !due.lost)
        pace[core] = fm_maxf(pace[core] + (took / cost - pace[core]) * fm_minf(cost * (1.0f / PACE_SPAN), 0.5f), PACE_LEAST);
}

static void count(uint32_t *sum, uint32_t *worst, uint32_t ticks)
{
    uint32_t v = share_of_block(ticks);
    *sum += v;
    *worst = v > *worst ? v : *worst;
}

static void give_figures(void)
{
    if (figures_asked == figures_given)
        return;
    figures_read = figures;
    figures = (struct load_figures){0};
    PUBLISH();
    figures_given = figures_asked;
}

static void block_begins(void)
{
#ifdef PLAT_HOST
    work_time[0] = work_time[1] = 0;
#endif
    due.started = work_clock(0);
    due.lost = 0;
    work(0, APP_BLOCK, COST_BEFORE + (cores == 2u ? COST_SECOND : 0u));
}

static void block_ends(void)             /* the first core has finished it */
{
    uint32_t took = work_clock(0) - due.started;
    took_too_long += share_of_block(took) > 10000u;
#ifdef PLAT_HOST
    work_worst = share_of_block(took) > work_worst ? share_of_block(took) : work_worst;
#endif
    figures.blocks++;
    count(&figures.all, &figures.all_worst, took);
    give_figures();
}

/* --------------------------------------------------------------- main loop --- */
/* Every line has at most 40 characters. They answer F0 7D 4C 47 F7, fm1-base's readout for development: see bench/load.py. */
static char *say_text(char *q, const char *t)
{
    while (*t)
        *q++ = *t++;
    return q;
}

static char *say_number(char *q, const char *name, uint32_t v)
{
    char digits[10];
    uint32_t n = 0;
    q = say_text(q, name);
    do
        digits[n++] = (char)('0' + v % 10u);
    while (v /= 10u);
    while (n)
        *q++ = digits[--n];
    return q;
}

static uint32_t mean(uint32_t sum) { return figures_read.blocks ? sum / figures_read.blocks : 0u; }

void app_log(void (*line)(const char *t))
{
    char b[80], *q;
    const struct load_figures *f = &figures_read;
    uint32_t from = plat_ms();
    figures_asked++;
#ifdef PLAT_HOST
    give_figures();
#endif
    while (figures_given != figures_asked && plat_ms() - from < 50u)
        ;                                /* (the end of this block) */
    q = say_number(b, "load n ", f->blocks), q = say_number(q, " avg ", mean(f->all)), q = say_number(q, " worst ", f->all_worst);
    *q = 0, line(b);
    q = say_number(b, "plan avg ", mean(f->plan)), q = say_number(q, " worst ", f->plan_worst);
    *q = 0, line(b);
    q = say_number(b, "second avg ", mean(f->second)), q = say_number(q, " worst ", f->second_worst);
    *q = 0, line(b);
    q = say_number(b, "cost first ", mean(f->cost[0])), q = say_number(q, " second ", mean(f->cost[1]));
    *q = 0, line(b);
    q = say_number(b, "voices taken ", f->taken), q = say_number(q, " dropped ", voices_dropped());
    *q = 0, line(b);
    q = say_number(b, "late ", late_blocks()), q = say_number(q, " cores ", cores);
    q = say_number(q, " why ", (uint32_t)plat_cpu2_gave_up()), q = say_number(q, " stack ", plat_cpu2_stack());
    *q = 0, line(b);
#if BENCH
    line("bench package: never a release");
#endif
}
