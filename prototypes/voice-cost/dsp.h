/* PROTOTYPE, throwaway. SPDX-License-Identifier: GPL-3.0-or-later */
#pragma once
#include <stdint.h>
#define NV 32            /* voices at most */
#define CH 32            /* samples at 2x per control step: 0.36 ms */
#define BLK 256          /* frames at most per render */
enum { O_SAW, O_REESE, O_SAWS, O_SUPER, O_PULSE, NOSC };
enum { K_XIP, K_RAM, K_RAMDIV, NKERN };
typedef struct {
    uint8_t osc, filt, stereo, fuzz, sat, space;      /* filt 0 C, 1 B; fuzz 0, 2, 4; stereo: two filters a voice */
    float cut, res, env, fdec, a, d, s, r, sub, drv, low, tone, fgain, gain;
} Patch;
typedef struct {
    uint32_t voices, part, space, total;              /* ticks of 24 MHz, the last render */
} Cost;
extern Patch patch;
extern float cutmod;                                  /* octaves, smoothed over about 5 ms */
extern int kern, cores2, vmax;                       /* vmax: voices notes may use */
extern uint32_t stolen;
extern Cost cost;
void dsp_init(void);
void dsp_on(int note, float vel);
void dsp_off(int note);
void dsp_hold(int n);                                 /* n voices held for ever, for measuring */
void dsp_patch(int n);
void dsp_render(float *l, float *r, int n);           /* n frames, a multiple of 16 */
#define NMICRO 12
extern uint32_t micro[NMICRO];
void dsp_micro(void);
