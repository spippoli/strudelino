/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Strudelino's half of the contract with fm1-base (device/unity.c on the FM-1, host/plat_host.c in the simulator). */
#pragma once
#include <stdint.h>
#include "plat.h"

#define APP_NAME "STRUDELINO"
#define APP_BLOCK 256u                   /* frames per audio block: 5.8 ms */

/* Nothing of ours is saved (docs/adr/0008). The panel's calibration belongs to fm1-base. */
enum { OBJ_PANEL, OBJ_NOBJ };
#define APP_STORE_MAP {0xDC000u}

void app_init(void);                     /* at start, before audio */
void app_render(int32_t *lr, uint32_t n, uint32_t master_q12);   /* audio interrupt: n stereo frames, 24-bit */
void app_panic(void);                    /* silence now, before an update writes the flash */
void app_ui_init(void);                  /* the first screen, after the splash */
void app_frame(void);                    /* main loop, about 60 times a second */
void app_input_only(void);               /* main loop, between frames */
void app_say(const char *a, const char *b);   /* a short message from fm1-base */
