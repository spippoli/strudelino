/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The knobs without Strudel (docs/adr/0008): with no page in control they move the sound that the keys play, through controls
 * that are always the same. SELECT goes to the other group of four, HOME back to the first. What they change is the last sound itself
 * (keys.c), until the next note of the code brings its own; nothing is saved.
 *
 * They feel as they do on a slider: FEEL in library/src/knobs.ts. All of it is the main loop's own. Included by app.c, after keys.c. */

#define SWEEP 256.0f                      /* clicks, turned slowly, from one end to the other */
#define SLOW 8.0f                         /* clicks a second of a slow turn. Faster than that, each goes further: by */
#define FASTER 0.06f                      /* so many times more for each click a second, */
#define FASTEST 4.0f                      /* up to so many times */

enum { EVEN, BY_RATIO, BY_SQUARE };       /* how the value grows from one end of the knob to the other: times have room for the short ones */
struct own_control {
    uint8_t control, grows;
    float least, most;
    const char *name;
};
#define OWN_GROUPS 2u
static const struct own_control own_controls[OWN_GROUPS][ROWS] = {
    {{CTL_lpf, BY_RATIO, 20.0f, 20000.0f, "lpf"}, {CTL_lpq, EVEN, 0.0f, 50.0f, "lpq"},
     {CTL_release, BY_SQUARE, 0.01f, 8.0f, "release"}, {CTL_room, EVEN, 0.0f, 1.0f, "room"}},
    {{CTL_attack, BY_SQUARE, 0.001f, 8.0f, "attack"}, {CTL_decay, BY_SQUARE, 0.001f, 8.0f, "decay"},
     {CTL_delay, EVEN, 0.0f, 1.0f, "delay"}, {CTL_fuzz, EVEN, 0.0f, 1.0f, "fuzz"}},
};
static uint8_t own_group;
static uint8_t own_seen[ENCODERS], homes_seen;
static struct own_knob {
    float place;                         /* where the knob has left it, from 0 to 1, */
    uint8_t choice, control;             /* of this sound's control, */
    uint16_t value;                      /* as long as it is still this */
    float rate;                          /* clicks a second, about */
    uint32_t ms;                         /* when it turned last */
} own_knobs[ROWS];

/* What the sound has, in its unit, also if it does not say it. */
static float own_value(const struct own_control *o, const struct said *s)
{
    uint32_t raw = s->wave ? s->controls.value[o->control] : NO_VALUE;
    if (raw != NO_VALUE)
        return from_kind(control_kind[o->control], raw);
    switch (o->control) {
    case CTL_lpf: return o->most;        /* (no filter) */
    case CTL_decay: return DECAY;
    default: return ((const float *)&controls_unset)[control_place[o->control] - 1u];
    }
}

static float bent(const struct own_control *o, float x)   /* the value on a line where every click is as long */
{
    x = fm_maxf(x, o->least);
    return o->grows == BY_RATIO ? fm_log2f(x) : o->grows == BY_SQUARE ? fm_sqrtf(x) : x;
}

static float own_place(const struct own_control *o, float value)
{
    return fm_clampf((bent(o, value) - bent(o, o->least)) / (bent(o, o->most) - bent(o, o->least)), 0.0f, 1.0f);
}

static float own_at(const struct own_control *o, float place)
{
    float y = blend(bent(o, o->least), bent(o, o->most), place);
    return fm_clampf(o->grows == BY_RATIO ? fm_exp2f(y) : o->grows == BY_SQUARE ? y * y : y, o->least, o->most);
}

/* The control of knob k now, or 0: with the drums it has none. */
static const struct own_control *own_control(uint32_t k) { return keys_part() ? &own_controls[own_group][k] : 0; }

/* how much further each click goes, from how fast they come */
static float own_speed(struct own_knob *k, uint32_t clicks)
{
    uint32_t since = plat_ms() - k->ms;
    k->ms += since;
    k->rate = since > 250u ? 0.0f : 0.6f * k->rate + 400.0f * (float)clicks / (float)(since < 5u ? 5u : since);
    return 1.0f + fm_minf(fm_maxf(k->rate - SLOW, 0.0f) * FASTER, FASTEST - 1.0f);
}

static void own_turned(uint32_t n, int32_t clicks)
{
    const struct own_control *o = own_control(n);
    struct own_knob *k = &own_knobs[n];
    const uint32_t choice = keys_choice();
    float further = own_speed(k, (uint32_t)(clicks < 0 ? -clicks : clicks));
    if (!o)
        return;
    if (k->choice != choice || k->control != o->control || said_by(choice)->controls.value[o->control] != k->value)
        k->choice = (uint8_t)choice, k->control = o->control, k->place = own_place(o, own_value(o, said_by(choice)));
    k->place = fm_clampf(k->place + (float)clicks * further / SWEEP, 0.0f, 1.0f);
    k->value = o->control == CTL_lpf && k->place >= 1.0f ? NO_VALUE : (uint16_t)to_kind(control_kind[o->control], own_at(o, k->place));
    keys_say(choice, o->control, k->value);
    part_moves(keys_part(), o->control, k->value);
}

static void own_update(void)             /* every pass, after the keys */
{
    uint32_t k;
    int32_t clicks[ENCODERS];
    uint8_t homes = homes_pressed;
    int home = homes != homes_seen;
    homes_seen = homes;
    for (k = 0; k < ENCODERS; k++) {     /* (those that turn while a page has them are the page's) */
        uint8_t count = encoders[k];
        clicks[k] = (int32_t)((uint32_t)(count - own_seen[k] + 64) & 127u) - 64;
        own_seen[k] = count;
    }
    if (session)
        return;
    if (home || clicks[E_SELECT])
        own_group = !home && clicks[E_SELECT] > 0 ? OWN_GROUPS - 1u : 0u;
    for (k = 0; k < ROWS; k++)
        if (clicks[k])
            own_turned(k, clicks[k]);
}

/* A key's note follows the knobs that move what sounds: the others wait for the next one. What they can turn on counts from the start, so the
 * fuzz only goes along if the note has some: else there would be room for half the keys, and it comes with the next one. */
static void own_follow(struct carried *r)
{
    static const uint8_t moved[] = {CTL_lpf, CTL_lpq, CTL_room, CTL_delay};
    uint32_t k;
    if (session)
        return;
    memset(r->binding, NO_BINDING, sizeof r->binding);   /* (a page's that has gone) */
    for (k = 0; k < sizeof moved; k++)
        r->binding[moved[k]] = OWN_BINDING;
    if (r->value[CTL_fuzz] && r->value[CTL_fuzz] != NO_VALUE)
        r->binding[CTL_fuzz] = OWN_BINDING;
}

/* ----------------------------------------------------------------- screen --- */
/* A number as people write it: three digits, or all those before the point, and at most three after it. */
static void number(char *to, float x)
{
    uint32_t after = x < 1.0f ? 3u : x < 10.0f ? 2u : x < 100.0f ? 1u : 0u, k, n = 0, v;
    static const float tens[] = {1.0f, 10.0f, 100.0f, 1000.0f};
    char digits[12];
    if (x >= 1000.0f) {                  /* (of 12345, 12300) */
        uint32_t unit = x >= 10000.0f ? 100u : 10u;
        v = (uint32_t)(x / (float)unit + 0.5f) * unit;
    } else
        v = (uint32_t)(x * tens[after] + 0.5f);
    for (; after && v % 10u == 0u; after--)
        v /= 10u;
    for (k = 0; v || k <= after; v /= 10u) {
        if (after && k == after)
            digits[n++] = '.';
        digits[n++] = (char)('0' + v % 10u), k++;
    }
    while (n)
        *to++ = digits[--n];
    *to = 0;
}

static void own_row(uint32_t k, struct row *r)
{
    const struct own_control *o = own_control(k);
    float value;
    *r = (struct row){.flags = ROW_EMPTY};
    if (!o)
        return;
    r->flags = 0;
    value = own_value(o, said_by(keys_choice()));
    add(r->name, sizeof r->name, o->name);
    keys_who(r->block, sizeof r->block);
    if (o->control == CTL_lpf && value >= o->most)
        add(r->value, sizeof r->value, "off");
    else
        number(r->value, value);
    r->position = (uint16_t)(own_place(o, value) * 16383.0f + 0.5f);
}

static uint32_t own_groups(uint32_t *now)
{
    *now = own_group;
    return OWN_GROUPS;
}
