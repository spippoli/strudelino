/* SPDX-License-Identifier: GPL-3.0-or-later */
/* What the keys play (docs/adr/0006): the last sound of a Part, with all its controls, as notes of that Part among the others, or a sound
 * that the code gives to the keys alone, with .keys() (protocol/protocol.md, section 7, keys sound). PRESETS chooses among the Parts that
 * have been used and those sounds. With drums, the white keys are the drums. No pattern receives them.
 *
 * The audio interrupt sees a key go down and says so (front.c). The main loop makes its note, as it makes those of the Library, and the
 * next block plays it: at most two blocks from the key to its sound. The audio interrupt ends it when its key goes up (obey_keys in
 * notes.c). All the keys play at one level: how hard they are pressed cannot be told well
 * (https://github.com/spippoli/strudelino/issues/24).
 *
 * Included by app.c, after knobs.c. */

/* the main loop's own, as everything here */
struct said {
    uint8_t wave;                        /* W_NONE: nothing said it */
    struct carried controls;
};
static struct said parts_said[PARTS];    /* the last note of each: that of the drums only for its Kit, as */
PLAT_POOL static struct carried drums_said[DRUMS];   /* each drum has its own */
static uint32_t drums_known;             /* which of them have been struck */
static uint16_t delay_time = NO_VALUE;              /* the delay's, as the last sound with one said it */
#define SLOTS 4u
struct slot { struct said said; uint8_t part; char name[13]; };
PLAT_POOL static struct slot slots[SLOTS], coming[SLOTS];   /* those of .keys(), and the next ones until they are all there */
/* What can be chosen, by number: the Parts, then the slots. */
#define CHOICES (PARTS + SLOTS)
#define NOBODY 0xFFu
static uint8_t chosen = NOBODY;          /* by PRESETS, or a slot because it has appeared */
static uint8_t before = NOBODY;          /* and before that slot */
static uint8_t presets_seen;             /* its count */
static uint32_t named;                   /* the screen shows what the keys play: another number each time that it changes, */
static uint32_t names;
static uint32_t named_ms;                /* since then */
#define NAMED_MS 2000u

/* the drums on the white keys, from the left (their order is that of the waves) */
static const uint8_t drum_keys[DRUMS] = {0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18};

static struct said *said_by(uint32_t choice) { return choice < PARTS ? &parts_said[choice] : &slots[choice - PARTS].said; }

/* The delay's time is that of the last sound that asks for it. */
static void delay_said(const struct carried *r)
{
    if (r->value[CTL_delay] && r->value[CTL_delay] != NO_VALUE)
        delay_time = r->value[CTL_delaytime];
}

/* A note record has come, for whenever it is: from now on the keys of that Part play as it does. */
static void keys_hear(uint32_t part, uint8_t wave, const struct carried *r)
{
    if (!r->value[CTL_gain] || !r->value[CTL_velocity])
        return;                          /* a silent step says nothing of the sound */
    parts_said[part].wave = wave, parts_said[part].controls = *r;
    delay_said(r);
    if (part)
        return;
    drums_said[wave - W_BD] = *r;
    drums_known |= 1u << (wave - W_BD);
}

/* A knob has moved: the sounds that it feeds go along, also with no note of theirs left. */
static void keys_follow(uint32_t binding, uint32_t control, uint32_t value)
{
    uint32_t k;
    struct said *s;
    for (k = 0; k < CHOICES; k++)
        if ((s = said_by(k))->wave && s->controls.binding[control] == binding)
            s->controls.value[control] = (uint16_t)value;
    for (k = 0; k < DRUMS; k++)
        if ((drums_known >> k & 1u) && drums_said[k].binding[control] == binding)
            drums_said[k].value[control] = (uint16_t)value;
}

/* Something is about to play that Part: from now on it is one of those that have been used, with the sound that it had. */
static void keys_use(uint32_t part)
{
    if (parts_said[part].wave)
        return;
    (void)controls_read(&parts_said[part].controls, 0, 0);
    parts_said[part].wave = part ? W_SAWTOOTH : W_BD;
}

/* A knob without Strudel has changed this sound (alone.c), or a CC (stock.c). */
static void keys_say(uint32_t choice, uint32_t control, uint32_t value)
{
    struct said *s = said_by(choice);
    uint16_t *sustain = &s->controls.value[CTL_sustain];
    uint32_t k;
    if (choice < PARTS)
        keys_use(choice);
    /* As in Strudel, a decay falls to nothing, unless the code gave a sustain. From a sustain of 1 it would not be heard at all. */
    if (control == CTL_decay && (*sustain == NO_VALUE || *sustain == to_kind(control_kind[CTL_sustain], 1.0f)))
        *sustain = (uint16_t)to_kind(control_kind[CTL_sustain], 0.001f);
    s->controls.value[control] = (uint16_t)value;
    for (k = 0; !choice && k < DRUMS; k++) {   /* all the drums, also those that nobody has struck */
        if (!(drums_known >> k & 1u))
            (void)controls_read(&drums_said[k], 0, 0);
        drums_said[k].value[control] = (uint16_t)value;
    }
    drums_known |= choice ? 0u : (1u << DRUMS) - 1u;
}

/* Another page is in control: its Bindings are not those of the sounds that are there. */
static void keys_forget(void)
{
    uint32_t k;
    for (k = 0; k < CHOICES; k++)
        memset(said_by(k)->controls.binding, NO_BINDING, sizeof slots[0].said.controls.binding);
    for (k = 0; k < DRUMS; k++)
        memset(drums_said[k].binding, NO_BINDING, sizeof drums_said[k].binding);
}

/* A settings record: the sounds with the delay's time go along with the tempo. (Those with another time asked for that.) */
static void keys_set(const struct carried *r)
{
    uint32_t k, time = r->value[CTL_delaytime];
    if (time == NO_VALUE || delay_time == NO_VALUE)
        return;
    for (k = 0; k < CHOICES; k++)
        if (said_by(k)->controls.value[CTL_delaytime] == delay_time)
            said_by(k)->controls.value[CTL_delaytime] = (uint16_t)time;
    for (k = 0; k < DRUMS; k++)
        if (drums_said[k].value[CTL_delaytime] == delay_time)
            drums_said[k].value[CTL_delaytime] = (uint16_t)time;
    delay_time = (uint16_t)time;
}

/* what the keys play: what has been chosen, or the first synth Part that has been used, or the drums if only they have. */
static uint32_t keys_choice(void)
{
    uint32_t k;
    if (chosen != NOBODY)
        return chosen;
    for (k = 1; k < PARTS; k++)
        if (parts_said[k].wave)
            return k;
    return parts_said[0].wave ? 0u : 1u;
}

/* the Part of its notes */
static uint32_t keys_part(void)
{
    uint32_t choice = keys_choice();
    return choice < PARTS ? choice : slots[choice - PARTS].part;
}

static void choose(uint32_t choice)
{
    if (choice >= PARTS && (chosen < PARTS || chosen == NOBODY))
        before = chosen;
    chosen = (uint8_t)choice;
    named = ++names, named_ms = plat_ms();
}

/* PRESETS: through the Parts that have been used, in their order, then the drums and the slots, up to the first or the last. */
static void keys_choose(int32_t clicks)
{
    uint8_t list[CHOICES];
    int32_t n = 0, at = 0;
    uint32_t k, now = keys_choice();
    for (k = 1; k <= CHOICES; k++) {
        uint32_t choice = k < PARTS ? k : k == PARTS ? 0u : k - 1u;
        if (said_by(choice)->wave || choice == now) {
            at = choice == now ? n : at;
            list[n++] = (uint8_t)choice;
        }
    }
    at += clicks;
    choose(list[at < 0 ? 0 : at < n ? at : n - 1]);
}

/* the slot with this name among some, or SLOTS */
static uint32_t slot_named(const struct slot *some, const char *name)
{
    uint32_t k;
    for (k = 0; k < SLOTS && !(some[k].said.wave && same_text(some[k].name, name)); k++)
        ;
    return k;
}

/* All the sounds of .keys() are there. One that was not is chosen by itself. The one that was chosen stays so, wherever it is now, and
 * without it the keys go back to what they played before. */
static void slots_change(uint32_t total)
{
    uint32_t k, news = SLOTS, goes_on = SLOTS;
    for (k = total; k < SLOTS; k++)
        coming[k].said.wave = W_NONE;
    for (k = SLOTS; k-- > 0;)
        if (coming[k].said.wave && slot_named(slots, coming[k].name) == SLOTS)
            news = k;
    if (chosen >= PARTS && chosen != NOBODY)
        goes_on = slot_named(coming, slots[chosen - PARTS].name);
    memcpy(slots, coming, sizeof slots);
    if (news < SLOTS)
        choose(PARTS + news);
    else if (chosen >= PARTS && chosen != NOBODY)
        chosen = goes_on < SLOTS ? (uint8_t)(PARTS + goes_on) : before;
}

/* A keys sound (section 7), from its total to `end`. The frames come in their order, all of them each time. 0: damaged. */
static int keys_read(const uint8_t *p, const uint8_t *end)
{
    uint32_t total = p[0] < SLOTS ? p[0] : SLOTS, slot;
    struct slot now;
    const uint8_t *t;
    if (!p[0]) {
        slots_change(0);
        return 1;
    }
    if (end - p < 5 || !(t = text_read(now.name, 12, p + 3, end)) || t == end || (end - t - 1) % 3)
        return 0;
    slot = p[1], now.part = p[2], now.said.wave = wave_for(t[0]);
    if (slot >= total)
        return 1;                        /* a newer Library's */
    counters[C_SKIPPED] += controls_read(&now.said.controls, t + 1, (uint32_t)(end - t - 1));
    if (!now.said.wave || now.part >= PARTS || (now.part == 0u) != (now.said.wave >= W_BD))
        counters[C_SKIPPED]++, now.said.wave = W_NONE;
    else
        delay_said(&now.said.controls);
    coming[slot] = now;
    if (slot + 1u == total)
        slots_change(total);
    return 1;
}

static void own_follow(struct carried *r);   /* alone.c's */

/* The controls of a note with one of these sounds. drum: which, if it is one. */
static void sound_said(struct carried *r, uint32_t choice, uint32_t drum)
{
    const struct said *s = said_by(choice);
    if (!s->wave || (!choice && !(drums_known >> drum & 1u)))
        (void)controls_read(r, 0, 0);    /* nothing said */
    else if (choice)
        *r = s->controls;                /* (a slot's are for all its drums) */
    else
        *r = drums_said[drum];
    if (!choice && s->wave)
        r->value[CTL_kit] = s->controls.value[CTL_kit];
}

/* A key's note into the waiting room. 0: that is full. */
static int key_note(uint32_t k, uint32_t press, uint32_t pitch)
{
    const uint32_t choice = keys_choice(), part = keys_part();
    const struct said *s = said_by(choice);
    struct carried r;
    uint32_t d;
    if (part) {
        sound_said(&r, choice, 0);
        own_follow(&r);
        return notes_wait(clock24(), 1, part, s->wave ? s->wave : W_SAWTOOTH, (float)pitch, KEY_HOLD, &r, k + 1u + (press << 8));
    }
    for (d = 0; d < DRUMS && drum_keys[d] != k; d++)
        ;
    if (d == DRUMS)
        return 1;
    sound_said(&r, choice, d);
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

/* Whose sound it is, for the screen: "Part 1", "Drums", or the name that the code gives to a sound of the keys. */
static void keys_who(char *to, uint32_t size)
{
    uint32_t part = keys_choice();
    char number[2] = {(char)('0' + part), 0};
    to[0] = 0;
    add(to, size, part >= PARTS ? slots[part - PARTS].name : part ? "Part " : "Drums");
    if (part && part < PARTS)
        add(to, size, number);
}

/* And what the keys play: "Part 1, supersaw", or the name that the code gives to a sound of theirs. */
static void keys_name(char *to, uint32_t size)
{
    static const char *const waves[W_BD] = {
        [W_SAWTOOTH] = "sawtooth", [W_SUPERSAW] = "supersaw", [W_TRIANGLE] = "triangle", [W_SQUARE] = "square", [W_PULSE] = "pulse",
        [W_SINE] = "sine", [W_FM] = "fm", [W_WHITE] = "white", [W_PINK] = "pink", [W_BROWN] = "brown"};
    uint32_t part = keys_choice(), wave = said_by(part)->wave;
    keys_who(to, size);
    if (part && part < PARTS)
        add(to, size, ", "), add(to, size, waves[wave ? wave : W_SAWTOOTH]);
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
