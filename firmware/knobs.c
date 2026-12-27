/* SPDX-License-Identifier: GPL-3.0-or-later */
/* A knob moves the notes that it finds sounding or waiting, if the slider under it feeds one of their controls (protocol/protocol.md,
 * section 7, the knob record).
 *
 * The main loop keeps what each such note was made from. When a knob moves, it makes the note's sound again, with the same code as a new
 * note's, so that a held note goes where the next one begins. The audio interrupt takes it at the start of a block, and in that block the
 * voice goes from one sound to the other (move_way in mix.c), without a step in anything that is heard. A waiting note just changes.
 *
 * Nothing that a knob moves changes what the note costs: what it can turn on counts from the start (costs.c).
 *
 * A drum that has been struck plays to its end as it was: only the hits that wait change.
 *
 * Included by app.c, after notes.c. */

/* what a note that follows a knob was made from: the main loop's own */
struct kept_note {
    struct carried controls;
    uint8_t part, wave, fuzzed;
    uint8_t moved;                       /* a knob has moved it since its sound was made */
    float pitch, duration;
    uint16_t key;
};
#define KEPT (WAITING_ROOM + VOICES)     /* as many as can wait and sound: there is always room for one more, */
_Static_assert(KEPT < NO_NOTE, "a note's number fits");
PLAT_POOL static struct kept_note kept[KEPT];

/* --------------------------------------------------------------- main loop --- */
/* Which of them still wait or sound. Nobody gives them back, as with the filters (sides.c). The audio interrupt can run between any two
 * of these steps, but it only moves a note forward: first the waiting ones, then those that sound, so none is missed. */
static void kept_seen(uint8_t *used)
{
    uint32_t k;
    memset(used, 0, KEPT);
    for (k = 0; k < WAITING_ROOM; k++)
        if (room[k].full && room[k].kind == A_NOTE && room[k].sound.from != NO_NOTE)
            used[room[k].sound.from] = 1;
    PUBLISH();
    for (k = 0; k < VOICES; k++)
        if (voices[k].stage != V_FREE && voices[k].sound.from != NO_NOTE)
            used[voices[k].sound.from] = 1;
    PUBLISH();
    for (k = 0; k < MOVES; k++)          /* (one made for a note that has just ended is not another note's) */
        if (moves[k].state != M_FREE)
            used[moves[k].sound.from] = 1;
}

/* A new note: its number, or NO_NOTE if no knob can move it. */
static uint8_t note_keep(uint32_t part, uint8_t wave, float pitch, float duration, const struct carried *r, int fuzzed, uint32_t key)
{
    uint8_t used[KEPT];
    uint32_t k;
    for (k = 1; k <= CTL_LAST && r->binding[k] == NO_BINDING; k++)
        ;
    if (k > CTL_LAST)
        return NO_NOTE;
    kept_seen(used);
    for (k = 0; k < KEPT && used[k]; k++)
        ;
    if (k == KEPT)
        return NO_NOTE;                  /* (then it keeps the values that it came with) */
    kept[k] = (struct kept_note){*r, (uint8_t)part, wave, (uint8_t)fuzzed, 0, pitch, duration, (uint16_t)key};
    return (uint8_t)k;
}

/* A knob record: the notes that follow it are made again in knobs_update(), once for all that has moved. */
static void knob_moves(uint32_t binding, uint32_t control, uint32_t value)
{
    uint8_t used[KEPT];
    uint32_t k;
    kept_seen(used);
    for (k = 0; k < KEPT; k++)
        if (used[k] && kept[k].controls.binding[control] == binding)
            kept[k].controls.value[control] = (uint16_t)value, kept[k].moved = 1;
    keys_follow(binding, control, value);
    if ((control == CTL_delaytime && time_binding == binding) || (control == CTL_delayfeedback && feedback_binding == binding) ||
        (control == CTL_roomsize && size_binding == binding)) {   /* (what the latest note asked for, which can have ended) */
        struct carried r;
        struct controls c;
        (void)controls_read(&r, 0, 0);
        r.value[control] = (uint16_t)value;
        if (settings_of(&c, &r) && !settings_wait(clock24(), 1, &c))
            counters[C_FULL]++;
    }
}

static void effects_forget(struct effects_note *e) { e->delay.time_binding = e->delay.feedback_binding = e->size_binding = NO_BINDING; }

/* Another page is in control: its Bindings are not those of the notes that are there. (These keep one, as it is in what they cost.) */
static void knobs_forget(void)
{
    uint32_t k, c;
    for (k = 0; k < KEPT; k++)
        for (c = 1; c <= CTL_LAST; c++)
            if (kept[k].controls.binding[c] != NO_BINDING)
                kept[k].controls.binding[c] = OWN_BINDING;
    for (k = 0; k < WAITING_ROOM; k++)   /* (what they bring to the effects when they begin; a setting has none) */
        if (room[k].kind == A_NOTE)
            effects_forget(&room[k].sound.effects);
    PUBLISH();
    for (k = 0; k < VOICES; k++)
        effects_forget(&voices[k].sound.effects);
    PUBLISH();
    time_binding = feedback_binding = size_binding = NO_BINDING;
    keys_forget();
}

/* A knob without Strudel has moved a control of a Part: the notes under its keys do too, if they can (alone.c). Those of a page that has
 * gone end as they were. */
static void part_moves(uint32_t part, uint32_t control, uint32_t value)
{
    uint8_t used[KEPT];
    uint32_t k;
    kept_seen(used);
    for (k = 0; k < KEPT; k++)
        if (used[k] && kept[k].key && kept[k].part == part && kept[k].controls.binding[control] != NO_BINDING)
            kept[k].controls.value[control] = (uint16_t)value, kept[k].moved = 1;
}

/* Makes note k again, if a knob has moved it. 0: no place is left to hand it over. */
static int note_again(uint32_t k)
{
    struct controls c;
    uint32_t i, place = MOVES;
    for (i = 0; i < MOVES; i++) {
        if (moves[i].state == M_FREE)
            place = i;
        else if (moves[i].state == M_READY && moves[i].sound.from == k)
            return 1;                    /* (its last one has not been taken: at the next pass) */
    }
    if (place == MOVES)
        return 0;
    PUBLISH();
    kept[k].moved = 0;
    controls_of(&c, &kept[k].controls);
    make_sound(&moves[place].sound, kept[k].part, kept[k].wave, kept[k].pitch, kept[k].duration, &c, kept[k].fuzzed);
    follow_knobs(&moves[place].sound, (uint8_t)k);
    moves[place].sound.key = kept[k].key;
    PUBLISH();
    moves[place].state = M_READY;
    return 1;
}

/* Each pass of the main loop: the notes that sound first, then those that wait. */
static void knobs_update(void)
{
    uint32_t k;
    for (k = 0; k < VOICES; k++) {
        uint8_t from = voices[k].sound.from;
        if (voices[k].stage != V_FREE && from != NO_NOTE && kept[from].moved && !note_again(from))
            return;
    }
    for (k = 0; k < WAITING_ROOM; k++) {
        uint8_t from = room[k].sound.from;
        if (room[k].full && room[k].kind == A_NOTE && from != NO_NOTE && kept[from].moved && !note_again(from))
            return;
    }
}

/* --------------------------------------------------------- audio interrupt --- */
/* The Part's fuzz goes along, if the note is the latest of those that sound in it: it is the one that the Part follows. */
static void fuzz_moves(const struct voice *v)
{
    uint32_t k;
    for (k = 0; k < VOICES; k++)
        if (voices[k].stage != V_FREE && !voices[k].ahead && voices[k].sound.part == v->sound.part &&
            (int32_t)(voices[k].serial - v->serial) > 0)
            return;
    fuzz_follow(&fuzzes[v->sound.part], &v->sound.fuzz, 0, 1);
}

/* 1: the voice needs what it was for this block */
static int voice_takes(struct voice *v, struct sound *made, uint32_t place)
{
    struct sound was = v->sound;
    if (was.key)
        made->hold = was.hold;           /* (its key may have gone up) */
    if (is_drum(was.wave) && !v->ahead)
        return 0;
#ifdef PLAT_HOST
    if (memcmp(was.cost, made->cost, sizeof was.cost) || memcmp(was.way, made->way, sizeof was.way) || was.hold != made->hold ||
        was.wide != made->wide || was.alone != made->alone) {
        fprintf(stderr, "voice_takes: a knob changed what a note costs\n");
        abort();
    }
#endif
    v->sound = *made;
    if (v->ahead) {
        ready_voice(v);
        return 0;
    }
    *made = was;
    v->moving = (uint8_t)place;
    fuzz_moves(v);
    return 1;
}

/* At the start of a block: what the main loop has made again goes to its notes. */
static void knobs_take(void)
{
    uint32_t i, k;
    for (i = 0; i < MOVES; i++) {
        uint8_t from = moves[i].sound.from, state = M_FREE;
        if (moves[i].state != M_READY)
            continue;
        PUBLISH();
        for (k = 0; k < VOICES; k++)
            if (voices[k].stage != V_FREE && voices[k].sound.from == from) {
                state = voice_takes(&voices[k], &moves[i].sound, i) ? M_MOVING : M_FREE;
                break;
            }
        for (k = k == VOICES ? 0 : WAITING_ROOM; k < WAITING_ROOM; k++)
            if (room[k].full && room[k].kind == A_NOTE && room[k].sound.from == from) {
                room[k].sound = moves[i].sound;
                break;
            }
        PUBLISH();
        moves[i].state = state;
    }
}

/* And at its end every voice is where it goes. */
static void knobs_moved(void)
{
    uint32_t i;
    for (i = 0; i < VOICES; i++)
        voices[i].moving = NO_MOVE;
    PUBLISH();
    for (i = 0; i < MOVES; i++)
        if (moves[i].state == M_MOVING)
            moves[i].state = M_FREE;
}
