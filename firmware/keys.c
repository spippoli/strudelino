/* SPDX-License-Identifier: GPL-3.0-or-later */
/* What the keys play (docs/adr/0006): the last sound of a Part, with all its controls, as notes of that Part among the others. PRESETS
 * chooses the Part, among those that have been used. On the drum Part the white keys are the drums. No pattern receives them.
 *
 * The audio interrupt sees a key go down and says so (front.c). The main loop makes its note, as it makes those of the Library, and the
 * next block plays it: at most two blocks from the key to its sound. The audio interrupt ends it when its key goes up (obey_keys in
 * notes.c). All the keys play at one level: how hard they are pressed cannot be told well
 * (https://github.com/spippoli/strudelino/issues/24).
 *
 * Included by app.c, after knobs.c. */

/* the main loop's own, as everything here */
struct said {
    uint8_t wave;                        /* W_NONE: this Part has not been used */
    struct carried controls;
};
static struct said parts_said[PARTS];    /* the last note of each: that of the drums only for its Kit, as */
PLAT_POOL static struct carried drums_said[DRUMS];   /* each drum has its own */
static uint32_t drums_known;             /* which of them have been struck */
static uint16_t delay_time = NO_VALUE;              /* the delay's, as the last sound with one said it */
#define NOBODY 0xFFu
static uint8_t chosen = NOBODY;          /* the Part that PRESETS has chosen */
static uint8_t presets_seen;             /* its count */
static uint32_t named;                   /* the screen shows what the keys play: another number each time that it changes, */
static uint32_t names;
static uint32_t named_ms;                /* since then */
#define NAMED_MS 2000u

/* the drums on the white keys, from the left (their order is that of the waves) */
static const uint8_t drum_keys[DRUMS] = {0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18};

/* A note record has come, for whenever it is: from now on the keys of that Part play as it does. */
static void keys_hear(uint32_t part, uint8_t wave, const struct carried *r)
{
    if (!r->value[CTL_gain] || !r->value[CTL_velocity])
        return;                          /* a silent step says nothing of the sound */
    parts_said[part].wave = wave, parts_said[part].controls = *r;
    if (r->value[CTL_delay] && r->value[CTL_delay] != NO_VALUE)
        delay_time = r->value[CTL_delaytime];
    if (part)
        return;
    drums_said[wave - W_BD] = *r;
    drums_known |= 1u << (wave - W_BD);
}

/* A knob has moved: the sounds that it feeds go along, also with no note of theirs left. */
static void keys_follow(uint32_t binding, uint32_t control, uint32_t value)
{
    uint32_t k;
    for (k = 0; k < PARTS; k++)
        if (parts_said[k].wave && parts_said[k].controls.binding[control] == binding)
            parts_said[k].controls.value[control] = (uint16_t)value;
    for (k = 0; k < DRUMS; k++)
        if ((drums_known >> k & 1u) && drums_said[k].binding[control] == binding)
            drums_said[k].value[control] = (uint16_t)value;
}

/* A settings record: the sounds with the delay's time go along with the tempo. (Those with another time asked for that.) */
static void keys_set(const struct carried *r)
{
    uint32_t k, time = r->value[CTL_delaytime];
    if (time == NO_VALUE || delay_time == NO_VALUE)
        return;
    for (k = 0; k < PARTS; k++)
        if (parts_said[k].controls.value[CTL_delaytime] == delay_time)
            parts_said[k].controls.value[CTL_delaytime] = (uint16_t)time;
    for (k = 0; k < DRUMS; k++)
        if (drums_said[k].value[CTL_delaytime] == delay_time)
            drums_said[k].value[CTL_delaytime] = (uint16_t)time;
    delay_time = (uint16_t)time;
}

/* the Part that the keys play: the one chosen, or the first synth Part that has been used, or the drums if only they have. */
static uint32_t keys_part(void)
{
    uint32_t k;
    if (chosen != NOBODY)
        return chosen;
    for (k = 1; k < PARTS; k++)
        if (parts_said[k].wave)
            return k;
    return parts_said[0].wave ? 0u : 1u;
}

/* PRESETS: through the Parts that have been used, in their order and then the drums, up to the first or the last. */
static void keys_choose(int32_t clicks)
{
    uint8_t list[PARTS];
    int32_t n = 0, at = 0;
    uint32_t k, now = keys_part();
    for (k = 1; k <= PARTS; k++)
        if (parts_said[k % PARTS].wave || k % PARTS == now) {
            at = k % PARTS == now ? n : at;
            list[n++] = (uint8_t)(k % PARTS);
        }
    at += clicks;
    chosen = list[at < 0 ? 0 : at < n ? at : n - 1];
    named = ++names, named_ms = plat_ms();
}

/* A key's note into the waiting room. 0: that is full. */
static int key_note(uint32_t k, uint32_t press, uint32_t pitch)
{
    const uint32_t part = keys_part();
    const struct said *s = &parts_said[part];
    struct carried r;
    uint32_t d;
    if (part)
        r = s->controls;
    if (!s->wave || !part)
        (void)controls_read(&r, 0, 0);   /* nothing said */
    if (part)
        return notes_wait(clock24(), 1, part, s->wave ? s->wave : W_SAWTOOTH, (float)pitch, KEY_HOLD, &r, k + 1u + (press << 8));
    for (d = 0; d < DRUMS && drum_keys[d] != k; d++)
        ;
    if (d == DRUMS)
        return 1;
    if (drums_known >> d & 1u)
        r = drums_said[d];
    r.value[CTL_kit] = s->controls.value[CTL_kit];
    return notes_wait(clock24(), 1, 0, (uint8_t)(W_BD + d), 60.0f, 0.0f, &r, 0);   /* (a hit plays to its end) */
}

static void keys_update(void)            /* every pass, after the frames */
{
    uint8_t count = encoders[E_PRESETS];
    int32_t clicks = (int32_t)((uint32_t)(count - presets_seen + 64) & 127u) - 64;
    presets_seen = count;
    if (clicks)
        keys_choose(clicks);
    if (named && plat_ms() - named_ms >= NAMED_MS)
        named = 0;
    keys_on_drums = keys_part() == 0u;
    while (presses_out != presses_in) {
        uint32_t at = presses_out % PRESSES;
        PUBLISH();
        if (!key_note(presses[at].key, presses[at].press, presses[at].note))
            break;                       /* (at the next pass) */
        presses_out++;
    }
}

static uint32_t keys_named(void) { return named; }

/* What the keys play, for the screen: "Part 1, supersaw". */
static void keys_name(char *to, uint32_t size)
{
    static const char *const waves[W_BD] = {
        [W_SAWTOOTH] = "sawtooth", [W_SUPERSAW] = "supersaw", [W_TRIANGLE] = "triangle", [W_SQUARE] = "square", [W_PULSE] = "pulse",
        [W_SINE] = "sine", [W_FM] = "fm", [W_WHITE] = "white", [W_PINK] = "pink", [W_BROWN] = "brown"};
    uint32_t part = keys_part(), wave = parts_said[part].wave;
    char number[2] = {(char)('0' + part), 0};
    to[0] = 0;
    if (!part) {
        add(to, size, "Drums");
        return;
    }
    add(to, size, "Part "), add(to, size, number), add(to, size, ", "), add(to, size, waves[wave ? wave : W_SAWTOOTH]);
}

/* The keys' lights: the two C dim, or the drums. The ones that are down and play are full. */
static uint32_t keys_dim(void)
{
    uint32_t k, dim = 0;
    if (keys_part())
        return 1u << 7 | 1u << 19;
    for (k = 0; k < DRUMS; k++)
        dim |= 1u << drum_keys[k];
    return dim;
}
static uint32_t keys_lit(void) { return plat_keys() & (keys_part() ? ~0u : keys_dim()); }

#ifdef PLAT_HOST
/* the "keys" command (link.c): what they play */
static int keys_host_cmd(const char *what)
{
    char s[40];
    if (strcmp(what, "keys"))
        return 0;
    keys_name(s, sizeof s);
    printf("keys %s\n", s);
    return 1;
}
#endif
