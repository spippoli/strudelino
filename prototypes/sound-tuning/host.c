#define _GNU_SOURCE
/* PROTOTYPE, throwaway. tune.c on the computer. host OUT.f32 < lines of "seconds command ...", in order of time:
 * set PART FIELD VALUE | osc PART NAME | prog PART PATCH | dset FIELD VALUE | kit N | on PART NOTE VEL | off PART NOTE | drum SOUND VEL | cut PART OCTAVES | glob NAME VALUE | end
 * Prints the dearest moment by the cost model. SPDX-License-Identifier: GPL-3.0-or-later */
#define PLAT_HOST
#include "tune.c"
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
uint32_t plat_ticks24(void) { return 0; }
int plat_cpu2_on(void) { return 0; }
int plat_cpu2_run(void (*f)(uint32_t), uint32_t a) { f(a); return 1; }
int plat_cpu2_wait(void) { return 0; }
void plat_cpu2_sync(void) {}
static const struct { const char *n; size_t o; } F[] = {
#define X(f) {#f, offsetof(Part, f)}
    X(cut), X(res), X(env), X(fdec), X(a), X(d), X(s), X(r), X(sub), X(drv), X(low), X(tone), X(fgain), X(gain), X(fmi), X(fmh), X(hpf), X(bpf), X(dist), X(pan), X(dly), X(rev), X(fk75), X(punch), X(penv), X(pdec), X(fmenv)};
static const char *O[] = {"saw", "reese", "saws", "super", "pulse", "square", "fm"};
int main(int c, char **v)
{
    static float l[BLK], r[BLK]; char s[128], w[16], n[16]; double now = 0, t; float x; int j, i, a, b, have; uint32_t top = 0, q; FILE *f;
    if (c < 2 || !(f = fopen(v[1], "wb"))) return 1;
    fx_init(); truew = 1; have = fgets(s, sizeof s, stdin) != 0;
    while (have) {
        while (have && sscanf(s, "%lf %15s", &t, w) == 2 && t <= now) {
            char *p = strstr(s, w) + strlen(w);
            if (!strcmp(w, "end")) { have = 0; break; }
            if (!strcmp(w, "set") && sscanf(p, "%d %15s %f", &a, n, &x) == 3) {
                if (!strcmp(n, "filt")) pt[a].filt = (uint8_t)x; else if (!strcmp(n, "stereo")) pt[a].stereo = x > 0; else if (!strcmp(n, "fuzz")) pt[a].fuzz = (uint8_t)x; else if (!strcmp(n, "duck")) pt[a].duck = x > 0;
                else { for (i = 0; i < (int)(sizeof F / sizeof *F); i++) if (!strcmp(F[i].n, n)) break; if (i == (int)(sizeof F / sizeof *F)) { fprintf(stderr, "no field %s\n", n); return 1; } *(float *)((char *)&pt[a] + F[i].o) = x; }
                refresh(&pt[a]);
            } else if (!strcmp(w, "osc") && sscanf(p, "%d %15s", &a, n) == 2) { for (i = 0; i < 7 && strcmp(O[i], n); i++) {} if (i == 7) return 1; patch(a, i == 6 ? 8 : 0); pt[a].osc = (uint8_t)i; pt[a].fuzz = 0; }
            else if (!strcmp(w, "prog") && sscanf(p, "%d %d", &a, &b) == 2) patch(a, b);
            else if (!strcmp(w, "cut") && sscanf(p, "%d %f", &a, &x) == 2) pt[a].cutmod = x;
            else if (!strcmp(w, "on") && sscanf(p, "%d %d %f", &a, &b, &x) == 3) note_on(a, b, x);
            else if (!strcmp(w, "off") && sscanf(p, "%d %d", &a, &b) == 2) { for (i = 0; i < NV; i++) if (vo[i].on && vo[i].gate && vo[i].part == a && vo[i].note == b) vo[i].gate = 0; }
            else if (!strcmp(w, "drum") && sscanf(p, "%d %f", &a, &x) == 2) drum_on(a, x);
            else if (!strcmp(w, "kit") && sscanf(p, "%d", &a) == 1) kitn = a;
            else if (!strcmp(w, "glob") && sscanf(p, "%15s %f", n, &x) == 2) {
                if (!strcmp(n, "avg")) avg = x > 0; else if (!strcmp(n, "ffilt")) ffilt = x > 0; else if (!strcmp(n, "ofilt")) ofilt = x > 0; else if (!strcmp(n, "fzv")) fzv = (int)x; else if (!strcmp(n, "fzk")) fzk = x; else if (!strcmp(n, "fzb")) fzb = x; else if (!strcmp(n, "fz2")) fz2 = x; else if (!strcmp(n, "fzo")) fzo = x; else if (!strcmp(n, "ca")) CA = x; else if (!strcmp(n, "cb")) CB = x; else if (!strcmp(n, "cc")) CC = x; else if (!strcmp(n, "co")) CO = x; else if (!strcmp(n, "two")) two = (int)x; else if (!strcmp(n, "simp")) simp = (int)x; else if (!strcmp(n, "still")) driftk = x > 0 ? 0.f : 1.f; else if (!strcmp(n, "dtime")) { dlen = (uint32_t)(x * FS); if (dlen > DLY) dlen = DLY; }
                else if (!strcmp(n, "dfb")) dfb = x; else if (!strcmp(n, "rfb")) rfb = x; else if (!strcmp(n, "duck")) duckon = x > 0; else if (!strcmp(n, "lim")) limon = x > 0; else if (!strcmp(n, "drev")) { drev = x; drefresh(); } else if (!strcmp(n, "budget")) budget = (int)x;
                for (i = 0; i < NP; i++) refresh(&pt[i]);
            }
            have = fgets(s, sizeof s, stdin) != 0;
        }
        q = load(); if (q > top) top = q;
        fx_render(l, r, BLK); now += BLK / FS;
        for (j = 0; j < BLK; j++) { fwrite(&l[j], 4, 1, f); fwrite(&r[j], 4, 1, f); }
    }
    fclose(f); printf("%u %u %u\n", top, steal.notes, steal.held); return 0;
}
