/* PROTOTYPE, throwaway. One steady saw through filter C and the fuzz, in several ways of clipping, to compare aliasing.
 * alias VOICE FUZZ OS NOTE CUT RES DRV OUT. Single precision. SPDX-License-Identifier: GPL-3.0-or-later */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#define FS 44117.647f
static float satd(float x) { x = x < -3 ? -3 : x > 3 ? 3 : x; return x * (27 + x * x) / (27 + 9 * x * x); }
typedef struct { float x, s; } Ad;
/* x / sqrt(1 + x*x), averaged between two samples: its integral is sqrt(1 + x*x), and the quotient has no 0/0 */
static float adaa(Ad *a, float x) { float s = sqrtf(1 + x * x), y = (x + a->x) / (s + a->s); a->x = x; a->s = s; return y; }
static float soft(float x) { return x / sqrtf(1 + x * x); }
int main(int c, char **v)
{
    int V = atoi(v[1]), F = atoi(v[2]), os = atoi(v[3]), n = 80000, N = n * os, i; float note = atof(v[4]), cut = atof(v[5]), res = atof(v[6]), drv = atof(v[7]);
    float fs = FS * os, f0 = 440 * exp2f((note - 69) / 12), g = tanf(M_PI * cut / fs), G = g / (1 + g), rs = 1 / (1 + g), k = 2.15f * res, D = 1 / (1 - k * G * rs), a1 = k * rs * rs, a2 = k * rs;
    float rc = V & 4 ? 5500 : 9000, rd = 1 - expf(-2 * M_PI * rc / fs), dr = 2 * M_PI * 18 / fs;
    float z0 = 0, z1 = 0, z2 = 0, p0 = 0, p1 = 0, dc = 0; double ph = 0, dt = f0 / fs; Ad o = {0, 1}, lc = {0, 1}, f1 = {0, 1};
    float lo = 0, lo2 = 0, p = 0, d2 = 0, t1 = 0, t2 = 0, al = 1 - expf(-2 * M_PI * 110 / fs), ap = 1 - expf(-2 * M_PI * 7000 / fs), at = 1 - expf(-2 * M_PI * 5500 / fs), prev = 0;
    FILE *f = fopen(v[8], "wb");
    for (i = 0; i < N; i++) {
        float s = 2 * ph - 1, t, y, u, a, lim;
        if (ph < dt) { t = ph / dt; s -= t + t - t * t - 1; } else if (ph > 1 - dt) { t = (ph - 1) / dt; s -= t * t + t + t + 1; }
        ph += dt; if (ph >= 1) ph -= 1;
        dc += (s - dc) * dr; s -= dc; p0 += (s - p0) * rd; p1 += (p0 - p1) * rd;
        t = (drv * p1 - z0) * G; y = t + z0; z0 = y + t;
        u = (y + a1 * z1 - a2 * z2) * D;
        if (V & 2) u = adaa(&lc, u * 1.05f) * .95f;          /* the clip in the loop, the same way */
        else if (V & 8) { float h = .5f * (u + prev); prev = u; u = (soft(u) + 2 * soft(h)) * .333f; }
        else { a = fabsf(u); lim = u > 0 ? 1 : .8f; if (a > .5f * lim) { float e = a / lim - .5f; u = (u > 0 ? lim : -lim) * (.5f + e / (1 + 2 * e)); } }
        t = (u - z1) * G; y = t + z1; z1 = y + t; t = (y - z2) * G; z2 = t + t + z2;
        s = V & 1 ? adaa(&o, 1.75f * y) : V & 16 ? 1.5f*y : satd(1.5f * y);
        if (F) {                                             /* the Part's fuzz: 1 as now, 2 one smooth curve averaged */
            float q = s * .4f * 1.31f;
            lo += (q - lo) * al; lo2 += (lo - lo2) * al; p += (q - .8f * lo - p) * ap;
            if (F == 1) { q = satd(30 * p + .35f) - .3363f; q = satd(2.5f * q); } else q = adaa(&f1, 60 * p + .7f);
            d2 += (q - d2) * .00071f * 2 / os * 2; q -= d2; t1 += (q - t1) * at; t2 += (t1 - t2) * at; s = .28f * t2 + .216f * lo2;
        }
        fwrite(&s, 4, 1, f);
    }
    fclose(f); return 0;
}
