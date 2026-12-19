// PROTOTYPE, throwaway. Renders the reference patterns in contrasting sound characters.
// Written from scratch for Strudelino. Single-precision float, like the Device.
// SPDX-License-Identifier: GPL-3.0-or-later
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define FS 44117.6f
#define PI 3.14159265f
#define MAXOS 4
typedef enum { NEUTRAL, LADDER, SCREAM, ACID } Filt;
typedef enum { SAW, SUPERSAW, REESE, PULSE, LEAD, FM, SINE, SAWS, HOLLOW, METAL, SOFTFM, SYNC, PWM, GROWL, RAW } Osc;

static int OS = 2;
static int SNAP = 0, BRIGHT = 0, FAT = 0, BUS = 0; // third round: four ways to hit harder
static float SCOOP = 0; // pitch slides up into the note
static float DIST = 0; // Strudel's distort amount, after filter and envelope
static float SR;
static unsigned seed = 1;
static float rnd(void) { seed = seed * 1664525u + 1013904223u; return (float)(seed >> 8) / 8388608.f - 1.f; }
static float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static float sat(float x) { x = clampf(x, -3.f, 3.f); return x * (27.f + x * x) / (27.f + 9.f * x * x); }
static float mtof(float m) { return 440.f * exp2f((m - 69.f) / 12.f); }

static float blep(float t, float dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1.f; }
  if (t > 1.f - dt) { t = (t - 1.f) / dt; return t * t + t + t + 1.f; }
  return 0.f;
}
static float saw(float p, float dt) { return 2.f * p - 1.f - blep(p, dt); }
static float pulse(float p, float dt, float w) {
  float q = p - w; if (q < 0) q += 1.f;
  return saw(p, dt) - saw(q, dt) - (1.f - 2.f * w);
}
static float adv(float *p, float dt) { float v = *p; *p += dt; if (*p >= 1.f) *p -= 1.f; return v; }

// ---- filters: all zero-delay (trapezoidal) with a cheap nonlinearity ----
typedef struct { float z[7]; } FS_;
static int PRE = 1; // round the raw edges before saturating them: far less aliasing in B and D
static float lp1(float *z, float x, float G) { float v = (x - *z) * G, y = v + *z; *z = y + v; return y; }

static float filt(FS_ *s, Filt type, float x, float g, float r, float drv) {
  float *z = s->z, G = g / (1.f + g), H = 1.f / (1.f + g);
  if (PRE && type != NEUTRAL) {
    float a = 1.f - expf(-2.f * PI * (BRIGHT ? 18000.f : 9000.f) / SR); // constant per rate; precompute on the Device
    z[5] += (x - z[5]) * a; z[6] += (z[5] - z[6]) * a; x = z[6];
  }
  switch (type) {
  case NEUTRAL: { // linear 12 dB/oct state-variable, then soft clip after the filter
    float k = 1.f / (0.7f + 9.f * r * r);
    float hp = (x - (k + g) * z[0] - z[1]) / (1.f + k * g + g * g);
    float bp = g * hp + z[0]; z[0] = bp + g * hp;
    float lp = g * bp + z[1]; z[1] = lp + g * bp;
    return drv > 1.01f ? sat(lp * drv * .7f) : lp;
  }
  case LADDER: { // 24 dB/oct, saturates where the feedback meets the input
    float k = 4.1f * r, G2 = G * G;
    float S = H * (G2 * G * z[0] + G2 * z[1] + G * z[2] + z[3]);
    x *= .8f * drv * (1.f + .35f * k);
    float y4 = (G2 * G2 * x + S) / (1.f + k * G2 * G2);
    float u = sat(x - k * y4 + .12f) - .1194f; // small bias: even harmonics
    for (int i = 0; i < 4; i++) u = lp1(&z[i], u, G);
    return sat(1.2f * u);
  }
  case SCREAM: { // 12 dB/oct Sallen-Key shape, hard-ish clipping inside the resonance loop
    float k = 2.15f * r;
    float y1 = lp1(&z[0], 1.1f * drv * x, G);
    float u = (y1 + k * ((1.f - G) * H * z[1] - H * z[2])) / (1.f - k * G * (1.f - G));
    float a = fabsf(u); // linear to 0.5, then folds over quickly; uneven halves
    float lim = u > 0 ? 1.f : .8f;
    if (a > .5f * lim) { float e = a / lim - .5f; u = (u > 0 ? lim : -lim) * (.5f + e / (1.f + 2.f * e)); }
    float y2 = lp1(&z[1], u, G);
    lp1(&z[2], y2, G);
    return sat(1.5f * y2);
  }
  case ACID: { // 4 uneven poles, saturating stages, no bass in the feedback so the low end stays
    float k = 5.6f * r;
    float g1 = 2.f * g, G1 = g1 / (1.f + g1), H1 = 1.f / (1.f + g1);
    float GG = G1 * G * G * G;
    float S = H * (G * G * (G * H1 / H * z[0]) + G * G * z[1] + G * z[2] + z[3]);
    x *= .8f * drv;
    float y4 = (GG * x + S + GG * k * z[4]) / (1.f + k * GG);
    float u = sat(x - k * (y4 - z[4]));
    z[4] += (y4 - z[4]) * (2.f * PI * 120.f / SR); // feedback high-pass
    u = lp1(&z[0], u, G1);
    u = lp1(&z[1], sat(1.1f * u), G);
    u = lp1(&z[2], sat(1.1f * u), G);
    float y = lp1(&z[3], u, G);
    return sat(1.5f * (.75f * y + .25f * u));
  }
  }
  return x;
}

// ---- voice ----
typedef struct { float t, dur, note, vel; } Ev;
typedef struct {
  Osc osc; float cut, res, env, fdec, a, d, s, r; float sub, spread;
} Patch;

static void voice(float *L, float *R, int n, const Patch *p, Ev e, Filt f, float drv, int loose,
                  float (*cutmod)(float)) {
  FS_ sl = {{0}}, sr = {{0}};
  float ph[7], sp = 0, pm = 0, tune = loose ? rnd() * 5.f : 0.f, cutv = loose ? 1.f + .05f * rnd() : 1.f;
  for (int i = 0; i < 7; i++) ph[i] = (loose || p->osc == SUPERSAW) ? .5f + .5f * rnd() : .13f * i;
  for (int i = 0; i < 7; i++) ph[i] = clampf(ph[i], 0.f, .9999f);
  if (SNAP) for (int i = 0; i < 7; i++) ph[i] = .5f + .07f * i * (p->osc == SUPERSAW); // same strong start every note
  float fp[3] = {.5f, .5f, .5f};
  float f0 = mtof(e.note), amp = 0, fe = 1.f, drift = 0, dt_ = 0, dr1 = 0, dr2 = 0;
  float fk = expf(-1.f / (p->fdec * SR)), dk = expf(-1.f / (p->d * .35f * SR)), rk = expf(-1.f / (p->r * .3f * SR));
  float ds = 1.f, stereo = p->spread > 0;
  int start = (int)(e.t * SR), gate = (int)(e.dur * SR), len = gate + (int)(p->r * 2.f * SR);
  float g = 0;
  for (int i = 0; i < len && start + i < n; i++) {
    float t = i / SR;
    if (loose && i % 64 == 0) dt_ = rnd() * 14.f;
    drift += (dt_ - drift) * (12.f / SR);
    float hz = f0 * (1.f + (tune + (loose ? drift * 8.f : 0.f)) * 5.78e-4f), dt, l = 0, r = 0;
    if (SNAP) hz *= 1.f + 1.2f * expf(-t / .006f);
    if (SCOOP > 0) hz *= 1.f - .3f * expf(-t / .035f);
    dt = hz / SR;
    switch (p->osc) {
    case SAW: l = saw(adv(&ph[0], dt), dt); break;
    case SINE: l = sinf(2 * PI * adv(&ph[0], dt)); break;
    case PULSE: l = .6f * pulse(adv(&ph[0], dt), dt, .38f) + .5f * saw(adv(&ph[1], dt * 1.004f), dt * 1.004f); break;
    case LEAD: l = .6f * pulse(adv(&ph[0], dt), dt, .5f) + .5f * saw(adv(&ph[1], dt * 1.012f), dt * 1.012f); break;
    case REESE: { float a = dt * .9935f, b = dt * 1.0065f;
      l = .6f * saw(adv(&ph[0], a), a) + .6f * saw(adv(&ph[1], b), b); break; }
    case FM: {
      float m = sinf(2 * PI * adv(&pm, 2.f * dt)), idx = .5f + 2.6f * expf(-t / .09f);
      l = sinf(2 * PI * adv(&ph[0], dt) + idx * m) + .35f * sinf(2 * PI * adv(&ph[1], 3.003f * dt)); l *= .7f; break; }
    case SAWS: for (int k = 0; k < 3; k++) { float d = dt * (1.f + .0055f * (k - 1)); l += .5f * saw(adv(&ph[k], d), d); } break;
    case HOLLOW: { float a = dt, b = 2.f * dt * 1.002f; l = .6f * pulse(adv(&ph[0], a), a, .5f) + .35f * pulse(adv(&ph[1], b), b, .5f); break; }
    case METAL: { float m = sinf(2 * PI * adv(&pm, 1.414f * dt)), idx = .4f + 3.5f * expf(-t / .06f);
      l = .8f * sinf(2 * PI * adv(&ph[0], dt) + idx * m); break; }
    case SOFTFM: { float m = sinf(2 * PI * adv(&pm, dt)), idx = .5f + 1.6f * expf(-t / .14f);
      l = .8f * sinf(2 * PI * adv(&ph[0], dt) + idx * m); break; }
    case SYNC: { // hard sync, with both kinds of jump rounded
      float q = 1.3f + 2.2f * expf(-t / .16f), m = adv(&ph[0], dt), x = m * q, w = x - floorf(x), pr = q - floorf(q), ds = dt * q;
      l = 2.f * w - 1.f - pr * blep(m, dt);
      if (m >= dt && (w < .5f || x + 1.f - w < q)) l -= blep(w, ds);
      l *= .8f; break; }
    case PWM: l = .8f * pulse(adv(&ph[0], dt), dt, .5f + .36f * sinf(2 * PI * (3.1f * t + ph[1]))); break;
    case GROWL: { float m = sinf(2 * PI * adv(&pm, .5f * dt)), idx = 2.4f + 1.8f * expf(-t / .2f);
      l = .8f * sinf(2 * PI * adv(&ph[0], dt) + idx * m); break; }
    case RAW: { float d = dt * (1.f + .009f * sinf(2 * PI * 5.8f * t) * clampf(t * 6.f, 0, 1)); l = .9f * saw(adv(&ph[0], d), d); break; }
    case SUPERSAW: {
      static const float det[7] = {-.0110f, -.0063f, -.0020f, 0, .0020f, .0062f, .0107f};
      for (int k = 0; k < 7; k++) {
        float d = dt * (1.f + det[k]), v = saw(adv(&ph[k], d), d) * .33f, pan = (k % 2 ? 1 : -1) * (k == 3 ? 0 : p->spread);
        l += v * (1.f - pan); r += v * (1.f + pan);
      } break; }
    }
    if (loose && p->osc != FM && p->osc != SINE) { // gentle droop and rounding, as from AC-coupled hardware
      dr1 += (l - dr1) * (2 * PI * 18.f / SR); l -= dr1;
      dr2 += (r - dr2) * (2 * PI * 18.f / SR); r -= dr2;
    }
    if (FAT) { float a = .5f * dt, b = dt * 1.008f, d = dt * .9925f;
      float m = .55f * saw(adv(&fp[0], a), a) + .4f * saw(adv(&fp[1], b), b) + .4f * saw(adv(&fp[2], d), d); l = .8f * l + m; r = .8f * r + m; }
    if (p->sub > 0) l += p->sub * sinf(2 * PI * adv(&sp, dt * .5f));
    if (i % 16 == 0) {
      float c = p->cut * (cutmod ? cutmod(e.t + t) : 1.f) * exp2f(p->env * fe * e.vel + (SNAP ? 1.5f * expf(-t / .012f) : 0.f)) * cutv * (BRIGHT ? 2.2f : 1.f);
      g = tanf(PI * clampf(c, 20.f, 17000.f) / SR);
    }
    fe *= fk;
    l = filt(&sl, f, l, g, p->res, drv);
    if (stereo) r = filt(&sr, f, r, g, p->res, drv);
    if (i < gate) {
      if (t < p->a) amp += 1.f / (p->a * SR); else { ds *= dk; amp = p->s + (1.f - p->s) * ds; }
    } else amp *= rk;
    amp = clampf(amp, 0, 1);
    if (SNAP) { float b = 1.f + 1.3f * expf(-t / .014f); l *= b; r *= b; }
    float v = amp * (.45f + .55f * e.vel) * .4f;
    if (DIST > 0) { float k = expf(DIST) - 1.f, q = l * amp, w = r * amp; v /= amp > 1e-9f ? amp : 1.f;
      l = (1.f + k) * q / (1.f + k * fabsf(q)); r = (1.f + k) * w / (1.f + k * fabsf(w)); }
    L[start + i] += l * v; R[start + i] += (stereo ? r : l) * v;
  }
}

static void decimate(const float *in, float *out, int n) {
  if (OS == 1) { memcpy(out, in, n * sizeof(float)); return; }
  int T = 48 * OS; double h[48 * MAXOS + 1], sum = 0;
  for (int i = 0; i <= T; i++) {
    double x = i - T / 2., w = .42 - .5 * cos(2 * M_PI * i / T) + .08 * cos(4 * M_PI * i / T);
    sum += h[i] = w * (x == 0 ? .92 / OS : sin(M_PI * x * .92 / OS) / (M_PI * x));
  }
  for (int i = 0; i < n; i++) {
    double a = 0;
    for (int j = 0; j <= T; j++) { int k = i * OS + j - T / 2; if (k >= 0 && k < n * OS) a += in[k] * h[j]; }
    out[i] = (float)(a / sum);
  }
}

// ---- patterns: each loops over `bars` bars ----
static float LOOP; // seconds
static float sweepAcid(float t) { float x = fmodf(t / LOOP, 1.f); return exp2f(3.0f * (.5f - .5f * cosf(2 * PI * x))); }
static float sweepOpen(float t) { float x = fmodf(t / LOOP, 1.f); return exp2f(3.6f * x); }

typedef struct { const char *name; float bpm; int bars; float swing; Patch p; float (*mod)(float); } Pat;
static const Pat PATS[] = {
  {"techno-line", 134, 4, 0, {SAW, 190, .84f, 2.6f, .09f, .002f, .30f, .25f, .03f, 0, 0}, sweepAcid},
  {"techno-stab", 134, 2, 0, {FM, 700, .45f, 2.2f, .10f, .002f, .45f, .0f, .12f, 0, 0}, 0},
  {"trance-chords", 138, 4, 0, {SUPERSAW, 700, .30f, .8f, .12f, .003f, .5f, .6f, .10f, 0, .7f}, sweepOpen},
  {"garage-bass", 132, 2, .30f, {REESE, 260, .50f, 2.0f, .12f, .003f, .6f, .75f, .05f, .7f, 0}, 0},
  {"punk-bass", 176, 4, 0, {PULSE, 650, .55f, 1.6f, .07f, .001f, .25f, .7f, .02f, 0, 0}, 0},
  {"punk-lead", 176, 4, 0, {LEAD, 2200, .62f, 1.2f, .20f, .002f, .4f, .8f, .06f, 0, 0}, 0},
};
#define NP 6
static Ev ev[512]; static int nev; static float S16, SW;
static void on(float step, float len, float note, float vel) {
  int i = (int)step; float sw = (i % 2) ? SW * S16 : 0.f;
  ev[nev++] = (Ev){step * S16 + sw, len * S16, note, vel};
}
static void sequence(int p) {
  nev = 0; S16 = 60.f / PATS[p].bpm / 4.f; SW = PATS[p].swing; LOOP = PATS[p].bars * 16 * S16;
  if (p == 0) { static const int n[16] = {33,33,45,33,36,33,33,48,33,45,33,31,33,36,43,45}, a[16] = {1,0,1,0,0,0,1,0,0,1,0,0,1,0,0,1};
    for (int b = 0; b < 4; b++) for (int i = 0; i < 16; i++) on(b * 16 + i, .6f, n[i], a[i] ? 1.f : .45f); }
  if (p == 1) { static const int t[] = {2,5,10,18,21,26,29}, rt[] = {0,0,0,0,0,-2,-2};
    for (int i = 0; i < 7; i++) { static const int c[4] = {57,60,64,67}; for (int k = 0; k < 4; k++) on(t[i], 1.4f, c[k] + rt[i], i % 3 ? .6f : 1.f); } }
  if (p == 2) { static const int c[4][4] = {{57,60,64,69},{53,60,65,69},{55,60,64,67},{55,59,62,67}}, g[16] = {1,0,1,1,0,1,1,0,1,0,1,1,0,1,1,1};
    for (int b = 0; b < 4; b++) for (int i = 0; i < 16; i++) if (g[i]) for (int k = 0; k < 4; k++) on(b * 16 + i, .75f, c[b][k], i % 4 ? .7f : 1.f); }
  if (p == 3) { static const float s[] = {0,3,6,11,14,16,19,22,25,27,30}, l[] = {2,1,3,1.5f,1.5f,2,1,2,1,2,1.5f}, n[] = {41,41,44,39,41,37,37,41,44,39,36};
    for (int i = 0; i < 11; i++) on(s[i], l[i], n[i], i % 3 ? .6f : 1.f); }
  if (p == 4) { static const int r[4] = {28,28,31,33};
    for (int b = 0; b < 4; b++) for (int i = 0; i < 8; i++) on(b * 16 + i * 2, 1.5f, r[b] + (i == 7 ? 12 : 0), i % 2 ? .6f : 1.f); }
  if (p == 5) { static const float s[] = {0,4,6,8,14,16,20,22,24,32,36,38,40,44,48,52,56}, l[] = {3.5f,1.5f,1.5f,5,1.5f,3.5f,1.5f,1.5f,7,3.5f,1.5f,1.5f,3.5f,3.5f,3.5f,3.5f,7},
      n[] = {76,79,76,75,74,76,79,82,81,76,79,76,88,87,86,83,76};
    for (int i = 0; i < 17; i++) { on(s[i], l[i], n[i], 1.f); if (i % 4 == 3) on(s[i], l[i], n[i] - 5, .7f); } }
}

// Placeholder drums: identical for every version, only there for context.
static void drum(float *o, int n, float t, int kind, float vel) {
  int s = (int)(t * FS); float ph = 0, lp = 0, bp = 0;
  for (int i = 0; i < (int)(.35f * FS) && s + i < n; i++) {
    float x = i / FS, v = 0, w = rnd();
    if (kind == 0) { ph += (48.f + 170.f * expf(-x / .022f)) / FS; v = sat(2.f * sinf(2 * PI * ph)) * expf(-x / .12f); }
    if (kind == 1) { lp += (w - lp) * .75f; v = .28f * (w - lp) * expf(-x / .022f); }
    if (kind == 2) { lp += (w - lp) * .75f; v = .25f * (w - lp) * expf(-x / .09f); }
    if (kind == 3) { float f = .17f; lp += f * bp; bp += f * (w - lp - .7f * bp); ph += 185.f / FS;
      v = .55f * bp * expf(-x / .07f) + .35f * sinf(2 * PI * ph) * expf(-x / .05f); }
    o[s + i] += .6f * vel * v;
  }
}
static void drums(int p, float *o, int n) {
  for (int b = 0; b < 2 * PATS[p].bars; b++) for (int i = 0; i < 16; i++) {
    float t = (b * 16 + i + (i % 2 ? SW : 0)) * S16;
    int k = 0, h = 0, oh = 0, s = 0;
    if (p <= 2) { k = i % 4 == 0; oh = i % 4 == 2; h = i % 2; s = p < 2 ? 0 : i % 8 == 4; }
    if (p == 3) { k = i == 0 || i == 10; s = i % 8 == 4; h = i % 4 == 2 || i == 7 || i == 15; oh = i == 14; }
    if (p >= 4) { k = i == 0 || i == 6 || i == 8; s = i % 8 == 4; h = i % 2 == 0; }
    if (k) drum(o, n, t, 0, 1); if (h) drum(o, n, t, 1, .7f); if (oh) drum(o, n, t, 2, .8f); if (s) drum(o, n, t, 3, 1);
  }
}

static const float DRV[3] = {.5f, 1.6f, 5.f};
static void put(const char *path, float *L, float *R, int n) {
  FILE *f = fopen(path, "wb"); if (!f) { perror(path); exit(1); }
  for (int i = 0; i < n; i++) { fwrite(&L[i], 4, 1, f); fwrite(&R[i], 4, 1, f); } fclose(f);
}

// ---- fourth round: fuzz on the whole Part, then delay and reverb ----
// kind: 1 light, 2 heavy, 3 octave, 4 torn. The lows go around the fuzz so basses keep their weight.
static void fuzz(float *x, int n, int kind, float low, float tone) {
  double q = 0; for (int i = 0; i < n; i++) q += x[i] * x[i];
  float nrm = .25f / (sqrtf(q / n) + 1e-9f), g[5] = {0, 5, 30, 14, 12}, lo = 0, lo2 = 0, t1 = 0, t2 = 0, dc = 0, e = 0, p1 = 0;
  float al = 1.f - expf(-2 * PI * 110.f / SR), at = 1.f - expf(-2 * PI * tone / SR), ad = 2 * PI * 20.f / SR, ap = 1.f - expf(-2 * PI * 7000.f / SR);
  for (int i = 0; i < n; i++) {
    float u = x[i] * nrm; lo += (u - lo) * al; lo2 += (lo - lo2) * al;
    float h = u - lo * .8f; p1 += (h - p1) * ap; h = p1;
    e += (fabsf(h) - e) * (fabsf(h) > e ? .01f : 12.f / SR);
    if (kind == 3) h = .35f * h + 1.2f * (fabsf(h) - .6f * e);     // rectified: adds the octave above
    float bias = kind == 4 ? .9f + 4.f * e : .35f;                    // torn: bias moves with the level
    float y = sat(g[kind] * h + bias) - sat(bias);
    if (kind == 2) y = sat(2.5f * y);
    dc += (y - dc) * ad; y -= dc;
    t1 += (y - t1) * at; t2 += (t1 - t2) * at;
    x[i] = .35f * (.8f * t2 + low * lo2 * 2.2f);
  }
}
static void space(float *l, float *r, int n, float dsec, float dl, float rv) { // base rate, ping-pong delay and 4-line reverb
  int D = (int)(dsec * FS); float *a = calloc(n, 4), *b = calloc(n, 4), la = 0, lb = 0, ha = 0, hb = 0;
  static const int T[4] = {1423, 1777, 2137, 2557}; float *z[4], c[4] = {0}, hp = 0; for (int k = 0; k < 4; k++) z[k] = calloc(T[k], 4);
  static float pre[2][1024]; memset(pre, 0, sizeof pre);
  for (int i = 0; i < n; i++) {
    float da = i >= D ? a[i - D] : 0, db = i >= D ? b[i - D] : 0;
    la += (da - la) * .38f; lb += (db - lb) * .38f; ha += (la - ha) * .03f; hb += (lb - hb) * .03f;
    a[i] = .5f * (l[i] + r[i]) + .5f * (lb - hb); b[i] = .55f * (la - ha);
    float L = l[i] + dl * da, R = r[i] + dl * db, in = .5f * (L + R); hp += (in - hp) * .03f; in -= hp;
    for (int k = 0; k < 2; k++) { int m = k ? 223 : 431; float d = pre[k][(i + 1024 - m) & 1023], w = in + .6f * d; pre[k][i & 1023] = w; in = d - .6f * w; }
    float o[4], sum = 0; for (int k = 0; k < 4; k++) { o[k] = z[k][i % T[k]]; c[k] += (o[k] - c[k]) * .45f; sum += c[k]; }
    for (int k = 0; k < 4; k++) z[k][i % T[k]] = in * .5f + .86f * (c[k] - .5f * sum);
    l[i] = L + rv * (o[0] + o[2]); r[i] = R + rv * (o[1] - o[3]);
  }
}

int main(int c, char **v) {
  if (c < 2) return 1;
  if (getenv("NOPRE")) PRE = 0;
  if (!strcmp(v[1], "play")) { // play pat filt drive loose os out
    int p = atoi(v[2]), f = atoi(v[3]), d = atoi(v[4]), lo = atoi(v[5]); OS = atoi(v[6]); SR = FS * OS;
    sequence(p); int n = (int)(LOOP * FS), N = 2 * n; // keep the second pass so tails wrap
    float *L = calloc(N * OS, 4), *R = calloc(N * OS, 4), *l = calloc(N, 4), *r = calloc(N, 4);
    for (int pass = 0; pass < 2; pass++) for (int i = 0; i < nev; i++) {
      Ev e = ev[i]; e.t += pass * LOOP; seed = 77 + i; voice(L, R, N * OS, &PATS[p].p, e, f, DRV[d], lo, PATS[p].mod); }
    decimate(L, l, N); decimate(R, r, N); put(v[7], l + n, r + n, n);
  } else if (!strcmp(v[1], "play2")) { // play2 pat src filt drive dist os out : second round
    int p = atoi(v[2]), q = atoi(v[3]), f = atoi(v[4]), d = atoi(v[5]); DIST = atof(v[6]); OS = atoi(v[7]); SR = FS * OS;
    Patch P = PATS[p].p; sequence(p);
    if (p == 1) { static const Osc o[] = {SAWS, SUPERSAW, HOLLOW, SOFTFM, METAL}; P.osc = o[q]; P.spread = q == 1 ? .6f : 0;
      P.cut = q < 3 ? 420 : 900; P.env = 2.8f; P.fdec = .085f; P.res = .5f; P.d = .5f; P.r = .16f;
      static const int t[] = {3, 6, 11, 14, 19, 22, 27, 30}; nev = 0;
      for (int i = 0; i < 8; i++) { static const int c[3] = {57, 60, 64}; for (int k = 0; k < 3; k++) on(t[i], 1.2f, c[k] + (i >= 6 ? -2 : 0), i % 2 ? .65f : 1.f); } }
    if (p == 5) { static const Osc o[] = {SYNC, PWM, RAW, GROWL, SAWS}; P.osc = o[q]; P.cut = 1600; P.res = .5f; P.env = 1.3f; P.fdec = .15f; P.d = .5f; P.s = .75f;
      static const int m[32] = {64,0,64,67,0,64,62,0, 64,0,64,70,0,69,67,0, 64,0,64,67,0,64,62,0, 59,0,62,64,0,76,74,71}; nev = 0;
      for (int i = 0; i < 32; i++) if (m[i]) on(i * 2, i % 8 == 6 ? 3.6f : 1.7f, m[i], i % 4 ? .8f : 1.f); }
    int ver = c > 9 ? atoi(v[8]) : 0; // 0 as before, 1 snap, 2 bright, 3 fat, 4 shared saturation, 5 all
    SNAP = ver == 1 || ver == 5; BRIGHT = ver == 2 || ver == 5; FAT = ver == 3 || ver == 5; BUS = ver >= 4;
    if (SNAP) P.a = .0004f;
    if (BRIGHT) { P.fdec *= 1.8f; P.res += .12f; }
    int n = (int)(LOOP * FS), N = 2 * n; float *L = calloc(N * OS, 4), *R = calloc(N * OS, 4), *l = calloc(N, 4), *r = calloc(N, 4);
    for (int pass = 0; pass < 2; pass++) for (int i = 0; i < nev; i++) {
      Ev e = ev[i]; e.t += pass * LOOP; seed = 77 + i; voice(L, R, N * OS, &P, e, f, DRV[d], 1, 0); }
    if (BUS) { // the whole Part through one saturation, so notes of a chord grind together
      double q = 0; for (int i = 0; i < N * OS; i++) q += L[i] * L[i] + R[i] * R[i];
      float gn = 1.1f / sqrtf(q / (2 * N * OS));
      for (int i = 0; i < N * OS; i++) { L[i] = .4f * (sat(gn * L[i] + .25f) - .2449f); R[i] = .4f * (sat(gn * R[i] + .25f) - .2449f); } }
    decimate(L, l, N); decimate(R, r, N); put(v[c - 1], l + n, r + n, n);
  } else if (!strcmp(v[1], "play4")) { // play4 pat recipe space out
    int p = atoi(v[2]), q = atoi(v[3]), sp = atoi(v[4]), f = SCREAM, d = 1, fz = 0; float low = 0, tone = 5000, trn = 0; OS = 2; SR = FS * OS;
    Patch P = PATS[p].p; sequence(p); float (*mod)(float) = PATS[p].mod;
    if (p == 0) { d = 0; } if (p == 3) d = 2;
    if (p != 1 && p != 5) { fz = q; low = .28f; tone = 6500; }
    if (p == 1) { // stab
      static const float t[3][8] = {{3,11,14,19,27,30,-1,-1},{0,3,6,10,16,19,22,27},{2,6,10,14,18,22,26,30}};
      static const int ch[5][5] = {{57,64,67,71,72},{45,57,60,64,69},{45,57,64,0,0},{45,52,57,60,0},{57,60,64,69,72}};
      static const int rh[5] = {0, 1, 1, 2, 2}; static const float ln[5] = {1.6f, 1.1f, 2.4f, 1.0f, .9f}; nev = 0;
      for (int i = 0; i < 8; i++) if (t[rh[q]][i] >= 0) for (int k = 0; k < 5; k++) if (ch[q][k]) on(t[rh[q]][i], ln[q], ch[q][k] + (q == 1 && i >= 6 ? 3 : 0), i % 2 ? .75f : 1.f);
      if (q == 0) { P = (Patch){SAWS, 520, .62f, 1.6f, .16f, .004f, .5f, 0, .25f, 0, 0}; }
      if (q == 1) { P = (Patch){SUPERSAW, 2600, .35f, 1.5f, .10f, .0005f, .5f, .5f, .05f, .5f, .6f}; SNAP = BUS = 1; }
      if (q == 2) { P = (Patch){SUPERSAW, 1900, .45f, 1.2f, .3f, .002f, .6f, .8f, .12f, .9f, .8f}; BUS = 1; trn = 1; }
      if (q == 3) { P = (Patch){SAWS, 1500, .5f, 1.8f, .09f, .0005f, .4f, .2f, .05f, 0, 0}; SNAP = 1; fz = 2; low = .5f; tone = 4500; }
      if (q == 4) { P = (Patch){SOFTFM, 3000, .2f, 1.5f, .08f, .0005f, .35f, 0, .08f, .6f, 0}; SNAP = BUS = 1; }
    }
    if (p == 5) { // lead: an octave lower than before, always one note at a time
      static const int m[32] = {52,0,52,55,0,52,50,0, 52,0,52,58,0,57,55,0, 52,0,52,55,0,52,50,0, 47,0,50,52,0,64,62,59}; nev = 0;
      static const Osc o[5] = {RAW, SYNC, PWM, HOLLOW, SUPERSAW}; static const int z[5] = {2, 1, 3, 4, 0};
      for (int i = 0; i < 32; i++) if (m[i]) on(i * 2, i % 8 == 6 ? 3.8f : 1.9f, m[i] + (q == 4 ? 12 : 0), i % 4 ? .85f : 1.f);
      P = (Patch){o[q], 3200, .45f, 1.f, .2f, .001f, .6f, .85f, .05f, q == 4 ? .5f : 0, q == 4 ? .7f : 0}; fz = z[q]; tone = 5500; low = .3f; if (q == 4) BUS = 1;
    }
    int n = (int)(LOOP * FS), N = 3 * n; float *L = calloc(N * OS, 4), *R = calloc(N * OS, 4), *l = calloc(N, 4), *r = calloc(N, 4);
    SCOOP = trn;
    for (int pass = 0; pass < 3; pass++) for (int i = 0; i < nev; i++) { Ev e = ev[i]; e.t += pass * LOOP; seed = 77 + i; voice(L, R, N * OS, &P, e, f, DRV[d], 1, mod); }
    if (BUS) { double a = 0; for (int i = 0; i < N * OS; i++) a += L[i] * L[i] + R[i] * R[i]; float gn = .9f / sqrtf(a / (2 * N * OS));
      for (int i = 0; i < N * OS; i++) { L[i] = .4f * (sat(gn * L[i] + .25f) - .2449f); R[i] = .4f * (sat(gn * R[i] + .25f) - .2449f); } }
    if (fz) { fuzz(L, N * OS, fz, low, tone); fuzz(R, N * OS, fz, low, tone); }
    decimate(L, l, N); decimate(R, r, N);
    if (sp) { if (p == 1) space(l, r, N, 3 * S16, q == 0 ? .75f : .35f, q == 0 ? .35f : .22f); else space(l, r, N, q == 4 ? 3 * S16 : .115f, q == 4 ? .5f : .45f, .22f); }
    put(v[5], l + 2 * n, r + 2 * n, n);
  } else if (!strcmp(v[1], "drums")) {
    int p = atoi(v[2]); sequence(p); int n = (int)(LOOP * FS); float *o = calloc(2 * n, 4);
    drums(p, o, 2 * n); put(v[3], o + n, o + n, n);
  } else if (!strcmp(v[1], "tone")) { // tone osc filt drive os note cut res secs gate out : steady note
    int f = atoi(v[3]), d = atoi(v[4]); OS = atoi(v[5]); SR = FS * OS; int n = (int)(atof(v[9]) * FS);
    Patch p = {atoi(v[2]), atof(v[7]), atof(v[8]), 0, 1, .002f, 1, 1, .05f, 0, 0};
    float *L = calloc(n * OS, 4), *R = calloc(n * OS, 4), *l = calloc(n, 4);
    voice(L, R, n * OS, &p, (Ev){0, atof(v[10]), atof(v[6]), 1}, f, DRV[d], 0, 0);
    if (c > 12) fuzz(L, n * OS, atoi(v[11]), .28f, 6500); // optional fuzz kind before the output path
    decimate(L, l, n); put(v[c - 1], l, l, n);
  } else if (!strcmp(v[1], "zip")) { // zip filt stepped smooth_ms out : sine, fast knob turns, 32 messages of 10 ms end to end
    int f = atoi(v[2]), mode = atoi(v[3]); float ms = atof(v[4]); OS = 2; SR = FS * OS; int n = (int)(2.56f * FS) * OS;
    float *L = calloc(n, 4), *l = calloc(n / OS, 4), ph = 0, cur = 100; FS_ s = {{0}}; float a = ms > 0 ? 1.f - expf(-1.f / (ms * .001f * SR)) : 1.f;
    for (int i = 0; i < n; i++) { float m = i / (SR * .01f); if (mode) m = floorf(m);
      float pos = 1.f - fabsf(fmodf(m / 32.f, 2.f) - 1.f), tgt = 100.f * powf(80.f, pos); cur = mode ? cur + (tgt - cur) * a : tgt;
      L[i] = .4f * filt(&s, f, .5f * sinf(2 * PI * adv(&ph, 110.f / SR)), tanf(PI * cur / SR), .6f, DRV[0]); }
    decimate(L, l, n / OS); put(v[5], l, l, n / OS);
  }
  return 0;
}
