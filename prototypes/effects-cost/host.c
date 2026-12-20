#define _GNU_SOURCE
/* PROTOTYPE, throwaway. fx.c on the computer, driven by the same MIDI as the FM-1.
 * host OUT.f32 < lines of "seconds status data1 data2" (decimal), then "seconds end". TWO=1: the two-core path, one core after
 * the other. Prints the voice stealing. SPDX-License-Identifier: GPL-3.0-or-later */
#define PLAT_HOST
#include "fx.c"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
static int two;
uint32_t plat_ticks24(void) { return 0; }
int plat_cpu2_on(void) { return two; }
int plat_cpu2_run(void (*f)(uint32_t), uint32_t a) { f(a); return 1; }
int plat_cpu2_wait(void) { return 0; }
void plat_cpu2_sync(void) {}
int main(int c, char **v)
{
    static float l[BLK], r[BLK]; char s[64]; double now = 0, t; FILE *f; int j, st, a, b, have; uint32_t top = 0, sum = 0, nb = 0;
    if (c < 2 || !(f = fopen(v[1], "wb"))) return 1;
    two = getenv("TWO") != 0; fx_init(); cores2 = two; if (getenv("STILL")) driftk = 0; if (getenv("TRUEW")) truew = 1; if (getenv("SHARED")) shared = 1; have = fgets(s, sizeof s, stdin) != 0;
    while (have) {
        while (have && sscanf(s, "%lf", &t) == 1 && t <= now) {
            if (strstr(s, "end")) { have = 0; break; }
            if (sscanf(s, "%*f %d %d %d", &st, &a, &b) == 3 && !(st == 0xBF && a == 28)) fx_midi((uint32_t)st, (uint32_t)a, (uint32_t)b);
            have = fgets(s, sizeof s, stdin) != 0;
        }
        { int tw = truew; uint32_t q; truew = 1; q = load(); truew = tw; nb++; sum += q; if (q > top) top = q; }   /* the model's load: voices only, in 0.1 % */
        fx_render(l, r, BLK); now += BLK / FS;
        for (j = 0; j < BLK; j++) { fwrite(&l[j], 4, 1, f); fwrite(&r[j], 4, 1, f); }
    }
    fclose(f); printf("notes %u tails %u held %u peak %u model avg %u max %u\n", steal.notes, steal.tails, steal.held, steal.peak, sum / nb, top); return 0;
}
