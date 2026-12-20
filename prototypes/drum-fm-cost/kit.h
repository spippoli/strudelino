/* PROTOTYPE, throwaway. SPDX-License-Identifier: GPL-3.0-or-later */
#pragma once
#include <stdint.h>
#define ND 16            /* drum voices at most */
#define NFM 16           /* FM voices at most */
enum { BD, SD, HH, OH, CP, RIM, LT, MT, HT, CR, RD, NSOUND };
enum { NKIT = 4 };       /* techno, trance, garage, punk */
typedef struct { uint32_t synth, drums, fm, parts, space; } KitCost;   /* ticks of 24 MHz, the last render */
extern KitCost kcost;
extern uint8_t held_s, held_d, held_f;
void kit_init(void);
void kit_midi(uint32_t st, uint32_t a, uint32_t v);      /* the control table is in the README */
void kit_off(void);                                      /* every voice off */
void kit_render(float *l, float *r, int n);
