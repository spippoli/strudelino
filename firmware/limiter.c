/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The last stage of the sound (docs/spec/first-release.md): a limiter that is always on, so that many loud notes at once get quieter
 * instead of being cut off at full scale. No sample gets past LIMIT. Below it nothing changes, to the bit.
 *
 * It looks one span ahead: the sound comes out LIMIT_SPAN frames late, so the gain is down already when a peak does. Within a span it moves
 * in a straight line, and it is never above what the span needs at either end. The notes start those frames early (notes.c): what is
 * heard is on time. Both sides have one gain, so nothing moves between left and right.
 *
 * The gain stays down for LIMIT_HOLD spans after a peak. So it stands still under a steady tone of 35 Hz or more, whose peaks come sooner
 * than that: it does not follow the wave, which would distort it.
 *
 * Included by app.c, after costs.c. */

#define LIMIT_SPAN 32u                   /* frames, 0.7 ms */
#define LIMIT (0.95f * 8388607.0f)       /* -0.45 dB of full scale */
#define LIMIT_HOLD 20u                   /* spans, 14.5 ms */
#define LIMIT_BACK 0.0091f               /* of the way back in a span: about 80 ms */
_Static_assert(APP_BLOCK % LIMIT_SPAN == 0, "a block is whole spans");

static struct {                          /* the audio interrupt's own */
    float late[2][LIMIT_SPAN];           /* the span that comes out next */
    float needs[LIMIT_HOLD];             /* the gain that each of the last spans needs, 0 at the start for 1 */
    uint32_t at;
    float down;                          /* 1 - the gain: 0 at rest */
} limiter;

static void limit(float *left, float *right, uint32_t n)
{
    uint32_t k, i;
    for (i = 0; !limited && i < n; i++)  /* (bench.c) */
        left[i] = fm_clampf(left[i], -LIMIT, LIMIT), right[i] = fm_clampf(right[i], -LIMIT, LIMIT);
    for (k = 0; limited && k < n; k += LIMIT_SPAN) {
        float *l = left + k, *r = right + k, most = 0.0f, to = 0.0f, down = limiter.down, step;
        for (i = 0; i < LIMIT_SPAN; i++)
            most = fm_maxf(most, fm_maxf(fm_fabsf(l[i]), fm_fabsf(r[i])));
        limiter.needs[limiter.at] = most > LIMIT ? 1.0f - LIMIT / most : 0.0f;
        limiter.at = (limiter.at + 1u) % LIMIT_HOLD;
        for (i = 0; i < LIMIT_HOLD; i++)
            to = fm_maxf(to, limiter.needs[i]);
        if (to < down) {
            to = down + (to - down) * LIMIT_BACK;
            to = to < 1e-5f ? 0.0f : to;
        }
        limiter.down = to;
        step = (to - down) * (1.0f / (float)LIMIT_SPAN);
        for (i = 0; i < LIMIT_SPAN; i++) {
            float a = limiter.late[0][i], b = limiter.late[1][i];
            limiter.late[0][i] = l[i], limiter.late[1][i] = r[i];
            l[i] = a - a * down, r[i] = b - b * down;
            down += step;
        }
    }
}
