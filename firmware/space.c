/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The memory of the Device's one delay and one reverb (docs/adr/0004), the largest things it has: together almost half of its RAM.
 * It is reserved here, and what plays with it is still to come. Included by app.c. */

#define LINE_SPAN 32u                    /* samples written together, which have one scale: what 16 bits add stays far below them */
#define DELAY_SPANS 1379u                /* 1 second at the FM-1's rate, on each side */
#define REVERB_SPANS 600u                /* all of the reverb's lines */

PLAT_POOL __attribute__((used)) static int16_t delay_memory[2][DELAY_SPANS * LINE_SPAN], reverb_memory[REVERB_SPANS * LINE_SPAN];
PLAT_POOL __attribute__((used)) static int8_t delay_scales[2][DELAY_SPANS], reverb_scales[REVERB_SPANS];
