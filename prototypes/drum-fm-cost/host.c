#define _GNU_SOURCE
/* PROTOTYPE, throwaway. kit.c on the computer, driven by the same MIDI as the FM-1.
 * host OUT.f32 < lines of "seconds status data1 data2" (decimal), then "seconds end". SPDX-License-Identifier: GPL-3.0-or-later */
#define PLAT_HOST
#include "kit.c"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
uint32_t plat_ticks24(void) { return 0; }
int plat_cpu2_on(void) { return 0; }
int plat_cpu2_run(void (*f)(uint32_t), uint32_t a) { (void)f; (void)a; return 0; }
int plat_cpu2_wait(void) { return 0; }
void plat_cpu2_sync(void) {}
int main(int c, char **v)
{
    static float l[BLK], r[BLK]; char s[64]; double now = 0, t; FILE *f; int j, st, a, b, have;
    if (c < 2 || !(f = fopen(v[1], "wb"))) return 1;
    kit_init(); have = fgets(s, sizeof s, stdin) != 0;
    while (have) {
        while (have && sscanf(s, "%lf", &t) == 1 && t <= now) {
            if (strstr(s, "end")) { fclose(f); return 0; }
            if (sscanf(s, "%*f %d %d %d", &st, &a, &b) == 3) kit_midi((uint32_t)st, (uint32_t)a, (uint32_t)b);
            have = fgets(s, sizeof s, stdin) != 0;
        }
        kit_render(l, r, BLK); now += BLK / FS;
        for (j = 0; j < BLK; j++) { fwrite(&l[j], 4, 1, f); fwrite(&r[j], 4, 1, f); }
    }
    fclose(f); return 0;
}
