/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Strudelino's half of the contract with fm1-base (device/unity.c on the FM-1, host/plat_host.c in the simulator). */
#pragma once
#include <stdint.h>
#include "plat.h"

#define APP_NAME "STRUDELINO"
#define APP_BLOCK 256u                   /* frames per audio block: 5.8 ms */
#define APP_CANVAS_PX (240u * 48u)       /* what is drawn before it goes to the screen: a strip of it, as 144 rows would take 67 KB */
#define FM1B_UAC_DEEP 1                   /* the USB recording holds half a block more: a render can take most of its time */
/* A loop that runs for every sample is a function of its own, small enough for all that it changes to stay in the processor's
 * registers. FOUR writes four turns of a short one in a row, as counting them is a third of its time: what it is given has `k`, 0 to 3. */
#define INNER_LOOP static __attribute__((noinline))
#define FOUR(turn) do { \
        { enum { k = 0 }; turn; } { enum { k = 1 }; turn; } { enum { k = 2 }; turn; } { enum { k = 3 }; turn; } \
    } while (0)
#ifdef PLAT_HOST
#define AUDIO_RATE 44100.0f              /* the simulator renders its blocks at 44.1 kHz */
#else
#define AUDIO_RATE 44117.647f            /* the FM-1's own rate */
#endif

/* Nothing of ours is saved (docs/adr/0008). The panel's calibration belongs to fm1-base. */
enum { OBJ_PANEL, OBJ_NOBJ };
#define APP_STORE_MAP {0xDC000u}

void app_init(void);                     /* at start, before audio */
void app_render(int32_t *lr, uint32_t n, uint32_t master_q12);   /* audio interrupt: n stereo frames, 24-bit */
#define APP_USB_CAPTURE
const int32_t *app_usb_capture(const int32_t *lr, uint32_t n);   /* audio interrupt: the USB recording's frames (speaker.c) */
void app_panic(void);                    /* silence now, before an update writes the flash */
#define APP_SPLASH
void app_splash(void);                   /* the screen while the FM-1 starts */
void app_ui_init(void);                  /* the first screen, after the splash */
void app_frame(void);                    /* main loop, about 60 times a second */
void app_input_only(void);               /* main loop, between frames */
void app_say(const char *a, const char *b);   /* a short message from fm1-base */

/* the protocol with the Library (link.c, protocol/protocol.md) */
#define APP_SYSEX_BYTE
void app_sysex_byte(uint8_t b);          /* USB interrupt: every SysEx byte; ours are read here */
#define APP_SYSEX
int app_sysex(const uint8_t *p, uint32_t n);   /* main loop: the frames the platform does not take (and plat_sysex_send) */
#define APP_LOG
void app_log(void (*line)(const char *t));   /* main loop: our lines in fm1-base's readout for development (late.c) */
#ifdef PLAT_HOST
#define BENCH 1                          /* the switches of bench.c work: in the simulator, */
#elif defined __has_include
#if __has_include("build/bench.h")
#include "build/bench.h"                 /* and in the package for the checks on the FM-1 (make package-bench) */
#endif
#endif
#ifndef BENCH
#define BENCH 0
#endif
#ifdef PLAT_HOST
#define APP_HOST_CPU2                    /* our own simulation of the second core, which can fail (cores.c) */
#define APP_HOST_CMD
int app_host_cmd(const char *cmd, const char *a, const char *b, const char *c, const char *d);   /* the simulator only */
#endif
