/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The controls a note carries (protocol/protocol.md, sections 3 and 8), from their three bytes to a struct with every
 * value in its unit. The voices read that struct (notes.c). To play one more control: a row in NOTE_CONTROLS, and what
 * it does in notes.c. Included by link.c. */
#include <stddef.h>

/* ----------------------------------------------------- section 3: units --- */
enum { K_NONE, K_FREQ, K_TIME, K_GAIN, K_LEVEL, K_PAN, K_Q, K_OCTAVES, K_SEMITONES, K_SMALL, K_INT };

static float from_kind(uint32_t kind, uint32_t v)   /* a 14-bit number, back in its unit */
{
    float x = (float)v;
    switch (kind) {
    case K_FREQ: return 20.0f * fm_exp2f(x * (10.0f / 16383.0f));
    case K_TIME: return v ? 0.0005f * fm_exp2f((x - 1.0f) / 1024.0f) : 0.0f;
    case K_GAIN: return x / 4096.0f;
    case K_LEVEL: return x / 8191.0f;
    case K_PAN: return x / 16382.0f;
    case K_Q: return x / 256.0f;
    case K_OCTAVES: return (x - 8192.0f) / 1024.0f;
    case K_SEMITONES: return (x - 8192.0f) / 128.0f;
    case K_SMALL: return x / 128.0f;
    default: return x;
    }
}

static uint32_t to_kind(uint32_t kind, float x)       /* and from its unit: what the Device itself changes (alone.c) */
{
    float v;
    switch (kind) {
    case K_FREQ: v = x > 20.0f ? fm_log2f(x / 20.0f) * (16383.0f / 10.0f) : 0.0f; break;
    case K_TIME: v = x > 0.0f ? fm_maxf(fm_log2f(x / 0.0005f) * 1024.0f + 1.0f, 1.0f) : 0.0f; break;
    case K_GAIN: v = x * 4096.0f; break;
    case K_LEVEL: v = x * 8191.0f; break;
    case K_PAN: v = x * 16382.0f; break;
    case K_Q: v = x * 256.0f; break;
    case K_OCTAVES: v = x * 1024.0f + 8192.0f; break;
    case K_SEMITONES: v = x * 128.0f + 8192.0f; break;
    case K_SMALL: v = x * 128.0f; break;
    default: v = x;
    }
    return (uint32_t)(fm_clampf(v, 0.0f, 16383.0f) + 0.5f);
}

/* -------------------------------------------------- section 8: controls --- */
/* the kind of every control the protocol has, in the order of their ids: 0 is none */
static const uint8_t control_kind[] = {
    K_NONE,
    K_GAIN, K_GAIN, K_PAN, K_INT,                             /*  1 gain postgain pan orbit */
    K_TIME, K_TIME, K_LEVEL, K_TIME,                          /*  5 attack decay sustain release */
    K_FREQ, K_Q, K_OCTAVES, K_TIME, K_TIME, K_LEVEL, K_TIME,  /*  9 lpf lpq lpenv lpattack lpdecay lpsustain lprelease */
    K_INT, K_SMALL,                                           /* 16 ftype drive */
    K_FREQ, K_Q, K_FREQ, K_Q,                                 /* 18 hpf hpq bpf bpq */
    K_SEMITONES, K_TIME, K_TIME, K_SMALL, K_SMALL,            /* 22 penv pattack pdecay vib vibmod */
    K_INT, K_SMALL, K_LEVEL, K_LEVEL, K_SMALL,                /* 27 unison detune spread pw drift */
    K_SMALL, K_SMALL, K_INT, K_TIME, K_TIME, K_LEVEL,         /* 32 fm fmh fmenv fmattack fmdecay fmsustain */
    K_SMALL, K_LEVEL, K_LEVEL, K_LEVEL,                       /* 38 distort distortvol shape fuzz */
    K_LEVEL, K_LEVEL,                                         /* 42 delay room */
    K_TIME, K_LEVEL, K_TIME,                                  /* 44 delaytime delayfeedback roomsize */
    K_INT, K_GAIN,                                            /* 47 kit velocity */
};
#define CTL_LAST (sizeof control_kind - 1u)
#define CTL_FOLLOW 0x7Fu                 /* not a control: this note's control follows a Binding (the knob record) */
#define NO_BINDING 127u                  /* Bindings go from 0 to 126 */
#define OWN_BINDING 128u                 /* none of a page's: the knobs without Strudel move it (alone.c) */
#define NO_VALUE 0xFFFFu                 /* a control that a record does not carry */

#define PAN_NONE -1.0f                   /* no pan: the sound in full on both sides */

#define UNSET -1.0f                      /* none: 0 is not the same */

/* the controls the voices play: id, name, and the value when the note does not carry it */
#define NOTE_CONTROLS(X) \
    X(1, gain, 0.8f)     \
    X(2, postgain, 1.0f) \
    X(3, pan, PAN_NONE)  \
    X(4, orbit, 1.0f)    \
    X(5, attack, 0.001f) \
    X(6, decay, UNSET)   \
    X(7, sustain, 0.6f)  \
    X(8, release, 0.01f) \
    X(9, lpf, 0.0f)      \
    X(10, lpq, 1.0f)     \
    X(11, lpenv, 0.0f)   \
    X(12, lpattack, 0.005f) \
    X(13, lpdecay, 0.14f) \
    X(14, lpsustain, 0.0f) \
    X(15, lprelease, 0.1f) \
    X(16, ftype, 0.0f)   \
    X(17, drive, 0.69f)  \
    X(18, hpf, 0.0f)     \
    X(19, hpq, 1.0f)     \
    X(20, bpf, 0.0f)     \
    X(21, bpq, 1.0f)     \
    X(22, penv, 0.0f)    \
    X(23, pattack, 0.2f) \
    X(24, pdecay, 0.0f)  \
    X(25, vib, 0.0f)     \
    X(26, vibmod, 0.5f)  \
    X(27, unison, 5.0f)  \
    X(28, detune, 0.18f) \
    X(29, spread, 0.6f)  \
    X(30, pw, 0.5f)      \
    X(31, drift, 5.0f)   \
    X(32, fm, 0.0f)      \
    X(33, fmh, 1.0f)     \
    X(34, fmenv, 0.0f)   \
    X(35, fmattack, UNSET) \
    X(36, fmdecay, UNSET) \
    X(37, fmsustain, UNSET) \
    X(38, distort, UNSET) \
    X(39, distortvol, 1.0f) \
    X(40, shape, UNSET)  \
    X(41, fuzz, 0.0f)    \
    X(42, delay, 0.0f)   \
    X(43, room, 0.0f)    \
    X(44, delaytime, UNSET) \
    X(45, delayfeedback, 0.5f) \
    X(46, roomsize, 2.0f) \
    X(47, kit, 0.0f)     \
    X(48, velocity, 1.0f)

/* What a knob moves of a note that sounds or waits (protocol.md, section 7). The others wait for the next note. */
#define MOVED_CONTROLS(X) \
    X(gain) X(velocity) X(postgain) X(pan) X(lpf) X(lpq) X(lpenv) X(drive) X(hpf) X(hpq) X(bpf) X(bpq) X(penv) X(vib) X(vibmod) \
    X(detune) X(spread) X(pw) X(drift) X(fm) X(fmh) X(distort) X(distortvol) X(shape) X(fuzz) X(delay) X(room) \
    X(delaytime) X(delayfeedback) X(roomsize)

enum {
#define X(id, name, unset) CTL_##name = id,
    NOTE_CONTROLS(X)
#undef X
};

/* a record's controls as they came, by id */
struct carried {
    uint16_t value[sizeof control_kind];   /* NO_VALUE: not there */
    uint8_t binding[sizeof control_kind];  /* whose knob moves it: NO_BINDING for none */
};

/* and in their units */
struct controls {
#define X(id, name, unset) float name;
    NOTE_CONTROLS(X)
#undef X
    const uint8_t *binding;              /* its record's */
};
#define FOLLOWS(c, name) ((c)->binding[CTL_##name] != NO_BINDING)

static const struct controls controls_unset = {
#define X(id, name, unset) .name = unset,
    NOTE_CONTROLS(X)
#undef X
};

/* where each played control is in the struct, in floats from its start, plus one: 0 for a control not played */
static const uint8_t control_place[sizeof control_kind] = {
#define X(id, name, unset) [id] = offsetof(struct controls, name) / sizeof(float) + 1u,
    NOTE_CONTROLS(X)
#undef X
};

static const uint8_t control_moves[sizeof control_kind] = {
#define X(name) [CTL_##name] = 1,
    MOVED_CONTROLS(X)
#undef X
};

/* A record's controls, three bytes each in `n` bytes. Returns how many have an id this version does not know: a newer
 * Library's, and the others are used. */
static uint32_t controls_read(struct carried *r, const uint8_t *p, uint32_t n)
{
    uint32_t k, unknown = 0;
    for (k = 0; k < sizeof control_kind; k++)
        r->value[k] = NO_VALUE, r->binding[k] = NO_BINDING;
    for (k = 0; k + 3u <= n; k += 3u) {
        uint32_t id = p[k];
        if (id == CTL_FOLLOW) {
            if (p[k + 1u] <= CTL_LAST && control_moves[p[k + 1u]])
                r->binding[p[k + 1u]] = p[k + 2u];
        } else if (!id || id > CTL_LAST)
            unknown++;
        else
            r->value[id] = (uint16_t)((uint32_t)p[k + 1u] << 7 | p[k + 2u]);
    }
    return unknown;
}

/* In their units: those absent take their defaults. */
static void controls_of(struct controls *c, const struct carried *r)
{
    uint32_t id;
    *c = controls_unset;
    c->binding = r->binding;
    for (id = 1; id <= CTL_LAST; id++)
        if (r->value[id] != NO_VALUE && control_place[id])
            ((float *)c)[control_place[id] - 1u] = from_kind(control_kind[id], r->value[id]);
}
