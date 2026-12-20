/* PROTOTYPE, throwaway. SPDX-License-Identifier: GPL-3.0-or-later */
#pragma once
#include <stdint.h>
#define CH 32            /* samples per control step */
#define BLK 256          /* frames per render */
#define NV 32            /* synth and FM voices at most */
#define ND 16            /* drum voices at most */
#define NP 4             /* synth Parts */
enum { O_SAW, O_REESE, O_SAWS, O_SUPER, O_PULSE, O_SQUARE, O_FM2, O_FM3, NOSC };
enum { BD, SD, HH, OH, CP, RIM, LT, MT, HT, CR, RD, NSOUND };
enum { NKIT = 4 };
typedef struct { uint32_t voices, wait, parts, down, space, out; } Cost;       /* ticks of 24 MHz, the last render */
typedef struct { uint32_t notes, tails, held, peak; } Steal;                   /* notes played, tails and held notes cut, dearest mix in 0.1 % of a core */
extern Cost cost;
extern Steal steal;
extern int cores2, two_now;
void fx_init(void);
void fx_off(void);
void fx_midi(uint32_t st, uint32_t a, uint32_t v);      /* the control table is in the README */
int fx_held(void);
int fx_active(void);
void fx_render(float *l, float *r, int n);
