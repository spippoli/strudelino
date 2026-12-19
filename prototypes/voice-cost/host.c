#define _GNU_SOURCE
/* PROTOTYPE, throwaway. The same dsp.c on the computer. host tone PATCH OSC FILT DRV FUZZ NOTE CUT RES SECS out.f32
 * host seq PATCH out.f32 < lines of "time_s on|off|cut value [vel]". SPDX-License-Identifier: GPL-3.0-or-later */
#define PLAT_HOST
#include "dsp.c"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
uint32_t plat_ticks24(void) { return 0; }
int plat_cpu2_on(void) { return 0; }
int plat_cpu2_run(void (*f)(uint32_t), uint32_t a) { (void)f; (void)a; return 0; }
int plat_cpu2_wait(void) { return 0; }
void plat_cpu2_sync(void) {}
int main(int c, char **v)
{
    float l[BLK], r[BLK]; FILE *f; int i, j, n;
    if (c < 2) return 1;
    if (getenv("KERN")) kern = atoi(getenv("KERN"));
    if (!strcmp(v[1], "tone")) {
        dsp_patch(atoi(v[2])); patch.osc = atoi(v[3]); patch.filt = atoi(v[4]); patch.drv = atof(v[5]); patch.fuzz = atoi(v[6]);
        patch.cut = atof(v[8]); patch.res = atof(v[9]); patch.env = 0; patch.s = 1; patch.sat = patch.space = 0; patch.sub = 0; patch.stereo = 0;
        if (patch.fuzz) { patch.fgain = .9f; patch.low = .2f; patch.tone = .37f; }
        dsp_on(atoi(v[7]), 1.f); driftk = 0; n = (int)(atof(v[10]) * FS) / BLK; f = fopen(v[11], "wb");
        for (i = 0; i < n; i++) { dsp_render(l, r, BLK); for (j = 0; j < BLK; j++) { fwrite(&l[j], 4, 1, f); fwrite(&r[j], 4, 1, f); } }
        fclose(f); return 0;
    }
    { double t, now = 0; char w[8]; float a, b; int have; double rms = 0; long k = 0;
      dsp_patch(atoi(v[2])); if (getenv("NOFUZZ")) patch.fuzz = 0; f = fopen(v[3], "wb"); have = scanf("%lf %7s %f %f", &t, w, &a, &b) == 4;
      for (;;) {
        while (have && t <= now) { if (!strcmp(w, "on")) dsp_on((int)a, b); else if (!strcmp(w, "off")) dsp_off((int)a); else if (!strcmp(w, "end")) { fclose(f); fprintf(stderr, "bus rms %.4f\n", sqrt(rms / k)); return 0; } else cutmod = a;
            have = scanf("%lf %7s %f %f", &t, w, &a, &b) == 4; }
        dsp_render(l, r, BLK); now += BLK / FS; for (j = 0; j < BLK; j++) { rms += l[j] * l[j]; k++; fwrite(&l[j], 4, 1, f); fwrite(&r[j], 4, 1, f); }
      } }
}
