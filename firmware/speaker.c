/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The FM-1's own speaker plays the left side only, measured on an FM-1 (https://github.com/spippoli/strudelino/issues/80). So with
 * nothing in the headphone jack both sides go there, at half each: what is the same on both keeps its level, and what is panned
 * right is heard. With a plug in, and in the USB recording, the sound stays in stereo.
 *
 * The USB recording is the same at any MASTER (https://github.com/spippoli/strudelino/issues/33). Included by app.c. */

PLAT_POOL static int32_t usb_out[2 * APP_BLOCK];   /* this block for the USB recording: after the limiter, before MASTER */
static float together;                   /* 0: in stereo, 1: both sides on each */

/* audio interrupt: the last thing done to a block. It changes over the length of one, without a click */
static void to_speaker(int32_t *lr, uint32_t n)
{
    float to = plat_headphones() == 0 ? 1.0f : 0.0f, step = (to - together) / (float)n;
    uint32_t i;
    if (to == 0.0f && together == 0.0f)
        return;
    for (i = 0; i < n; i++) {
        float left = (float)lr[2 * i], right = (float)lr[2 * i + 1], half;
        together += step;
        half = 0.5f * together * (right - left);
        lr[2 * i] = (int32_t)(left + half);
        lr[2 * i + 1] = (int32_t)(right - half);
    }
    together = to;
}

const int32_t *app_usb_capture(const int32_t *lr, uint32_t n)
{
    (void)lr, (void)n;
    return usb_out;
}
