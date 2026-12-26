/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The Device's one delay (docs/adr/0004), up to 1 second. What the notes send comes back first on the left, then on the
 * right, and so on, each time a little darker and with less of the lowest lows. The sound was chosen in
 * https://github.com/spippoli/strudelino/issues/7.
 *
 * It follows the latest note that uses it. A new time is another place in the same lines, and the sound goes over to it in
 * delay_move ms: no click, and no change of pitch. A time that comes meanwhile waits for the end of that, and only the
 * last one counts.
 *
 * It rests when its lines are silent. Included by app.c, after space.c. */

#define DELAY_LEAST LINE_SPAN            /* samples: a repeat is read before its span is written */
#define DELAY_MOST (DELAY_SPANS - APP_BLOCK / LINE_SPAN)   /* spans, 1 second */
#define DELAY_DARK 0.38f                 /* in each repeat a low-pass at 3.4 kHz, */
#define DELAY_LOWS 0.03f                 /* and a high-pass at 210 Hz */
#define DELAY_FEEDBACK_MOST 0.98f
#define DELAY_WIPE 4u                    /* spans, 3 ms: how it ends on a panic */

struct delay {                           /* the audio interrupt's own */
    uint8_t runs;
    uint8_t wiping;                      /* so many spans more, and it is empty */
    uint32_t at;                         /* the span it writes next */
    uint32_t silent;                     /* the spans in a row that were written silent */
    uint32_t time, to, asked;            /* samples: now, where it goes, and what the latest note wants */
    float way;                           /* how far it is from one to the other */
    float feedback, feedback_asked;
    float low[2], high[2];               /* the filters' */
};
static struct delay delay = {.time = 16544u, .to = 16544u, .asked = 16544u, .feedback_asked = 0.5f};   /* 0.375 s, Strudel's */

static const struct line delay_line[2] = {
    {delay_memory[0], delay_scales[0], DELAY_SPANS}, {delay_memory[1], delay_scales[1], DELAY_SPANS}};

/* --------------------------------------------------------------- main loop --- */
/* what a note, or a settings record, wants of the delay */
struct delay_note {
    uint8_t time_binding, feedback_binding;   /* whose knobs move them: NO_BINDING for none (knobs.c) */
    uint32_t time;                       /* samples, 0 for the time as it is */
    float feedback;                      /* below 0 for that as it is */
};

static struct delay_note delay_note(float seconds, float feedback)
{
    struct delay_note d = {NO_BINDING, NO_BINDING, 0, feedback < 0.0f ? -1.0f : fm_minf(feedback, DELAY_FEEDBACK_MOST)};
    if (seconds >= 0.0f)
        d.time = (uint32_t)fm_clampf(seconds * AUDIO_RATE + 0.5f, (float)DELAY_LEAST, (float)(DELAY_MOST * LINE_SPAN));
    return d;
}

/* --------------------------------------------------------- audio interrupt --- */
static void delay_ask(struct delay *d, const struct delay_note *note)
{
    if (note->time)
        d->asked = note->time;
    if (note->feedback >= 0.0f)
        d->feedback_asked = note->feedback;
    if (!d->runs)                        /* (nothing is heard of a change) */
        d->time = d->to = d->asked, d->feedback = d->feedback_asked;
}

static int delay_moves(const struct delay *d) { return d->time != d->to || d->asked != d->to; }

static void delay_starts(struct delay *d)
{
    d->time = d->to = d->asked, d->way = 0.0f, d->feedback = d->feedback_asked;
    d->low[0] = d->low[1] = d->high[0] = d->high[1] = 0.0f;
    d->silent = 0, d->runs = 1;
}

/* LINE_SPAN frames: what the notes send, and the repeats into the mix. It writes only one span of each line, which it does not
 * need again until DELAY_MOST later. */
static void delay_run(struct delay *d, const float *send, float *left, float *right)
{
    float back[2][LINE_SPAN], more[LINE_SPAN], faded[2];
    float step = (d->feedback_asked - d->feedback) * (1.0f / 8.0f / (float)LINE_SPAN);
    float by = delay_move ? (float)LINE_SPAN * 1000.0f / (AUDIO_RATE * (float)delay_move) : 1.0f;
    uint32_t i, k, sounds = 0;
    if (d->time == d->to && d->asked != d->to)
        d->to = d->asked, d->way = 0.0f;
    for (k = 0; k < 2u; k++) {
        line_read(&delay_line[k], d->at, d->time, back[k]);
        if (d->time == d->to)
            continue;
        line_read(&delay_line[k], d->at, d->to, more);
        for (i = 0; i < LINE_SPAN; i++) {
            float w = fm_minf(d->way + by * (float)(i + 1u) * (1.0f / (float)LINE_SPAN), 1.0f);
            back[k][i] += (more[i] - back[k][i]) * w * w * (3.0f - 2.0f * w);
        }
    }
    if (d->time != d->to && (d->way += by) >= 1.0f)
        d->time = d->to;
    faded[0] = (float)d->wiping * (1.0f / (float)DELAY_WIPE), faded[1] = -1.0f / (float)(DELAY_WIPE * LINE_SPAN);
    for (i = 0; d->wiping && i < LINE_SPAN; i++)
        back[0][i] *= faded[0] + faded[1] * (float)i, back[1][i] *= faded[0] + faded[1] * (float)i;
    for (i = 0; i < LINE_SPAN; i++)
        left[i] += back[0][i], right[i] += back[1][i];
    for (k = 0; k < 2u; k++) {
        float low = d->low[k], high = d->high[k], feedback = d->feedback;
        for (i = 0; i < LINE_SPAN; i++) {
            low += (back[k][i] - low) * DELAY_DARK;
            high += (low - high) * DELAY_LOWS;
            back[k][i] = (low - high) * feedback;
            feedback += step;
        }
        d->low[k] = low, d->high[k] = high;
    }
    d->feedback += step * (float)LINE_SPAN;
    for (i = 0; i < LINE_SPAN; i++)
        back[1][i] += send[i];           /* (what came back on the right goes to the left, with the new) */
    sounds |= (uint32_t)line_write(&delay_line[0], d->at, back[1]);
    sounds |= (uint32_t)line_write(&delay_line[1], d->at, back[0]);
    d->at = d->at + 1u == DELAY_SPANS ? 0u : d->at + 1u;
    d->silent = sounds ? 0u : d->silent + 1u;
    if (d->wiping && !--d->wiping)
        line_wipe(&delay_line[0]), line_wipe(&delay_line[1]), d->silent = DELAY_SPANS;
    if (d->silent >= DELAY_SPANS)
        d->runs = 0;
}
