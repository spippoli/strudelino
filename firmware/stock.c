/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Notes without the Library: Strudel's own .midi(), another sequencer, a keyboard (protocol/protocol.md, section 11). Channels 1 to 4 play the
 * last sounds of the synth Parts (keys.c), channel 10 the drums by their General MIDI notes.
 *
 * The audio interrupt reads the messages at the start of each block, as a main loop busy with the screen must not hold them up, and hands the
 * notes over in their order. The main loop makes them, as those of the keys, and the next block plays them. A note lasts until its note off, for
 * which it goes on as a key that is down (front.c), or until what releases all of them: a note off can get lost.
 *
 * Included by app.c, after alone.c. */

/* What the main loop is to do, from here to there: the audio interrupt alone writes `in`, the main loop `out`. */
#define MIDI_A_BLOCK 64u                 /* the most MIDI messages read in one audio block */
#define EVENTS 128u                      /* no more than 128, as they are counted in a byte */
#define EVENTS_FOR_NOTES 64u             /* of those, the ones that CCs leave free */
static struct stock_event { uint8_t status, first, second, key, press; } events[EVENTS];
static volatile uint8_t events_in, events_out;

/* The CCs that say something (section 11). When there are too many for the queue only the latest of each counts: the audio interrupt leaves it
 * here, and the main loop takes it once the queue is empty. */
static const uint8_t stock_ccs[] = {7, 10, 71, 72, 73, 74, 75, 91};
#define STOCK_CCS (sizeof stock_ccs)
static volatile uint8_t ccs_latest[PARTS][STOCK_CCS], ccs_came[PARTS][STOCK_CCS];

/* --------------------------------------------------------- audio interrupt --- */
static struct { uint8_t part, usb; uint32_t order; } stock_notes[STOCK_NOTES];   /* whose each is, and from the USB port; key_state has the rest */
static uint32_t stock_order;

static uint32_t stock_part(uint32_t status)   /* of a channel's message, or NOBODY */
{
    uint32_t channel = status & 15u;
    return channel < 4u ? channel + 1u : channel == 9u ? 0u : NOBODY;
}

static int event_add(uint32_t status, uint32_t first, uint32_t second, uint32_t key, uint32_t press, uint32_t most)   /* 0: no room */
{
    uint8_t in = events_in;
    if ((uint8_t)(in - events_out) >= most)
        return 0;
    events[in % EVENTS] = (struct stock_event){(uint8_t)status, (uint8_t)first, (uint8_t)second, (uint8_t)key, (uint8_t)press};
    PUBLISH();
    events_in = (uint8_t)(in + 1u);
    return 1;
}

/* A note on: the same note of that Part again, or a place that is free, that of the oldest first, or else the oldest that is held. Another
 * press ends whatever the place still held. */
static void stock_strike(uint32_t status, uint32_t part, uint32_t note, uint32_t velocity, int usb)
{
    uint32_t k, best = 0, down, best_down = 2;
    if (!part) {                         /* (a hit plays to its end) */
        (void)event_add(status, note, velocity, 0, 0, EVENTS);
        return;
    }
    for (k = 0; k < STOCK_NOTES; k++) {
        down = stock_down >> k & 1u;
        if (down && stock_notes[k].part == part && key_state[NKEYS + k].note == note) {
            best = k;
            break;
        }
        if (down < best_down || (down == best_down && (int32_t)(stock_notes[k].order - stock_notes[best].order) < 0))
            best = k, best_down = down;
    }
    key_state[NKEYS + best].press++;
    key_state[NKEYS + best].note = (uint8_t)note;
    key_state[NKEYS + best].frames = APP_BLOCK;
    stock_notes[best].part = (uint8_t)part, stock_notes[best].usb = (uint8_t)usb, stock_notes[best].order = stock_order++;
    stock_down |= 1u << best;
    if (!event_add(status, note, velocity, NKEYS + best, key_state[NKEYS + best].press, EVENTS))
        stock_down &= ~(1u << best);
}

static void stock_lift(uint32_t part, uint32_t note)
{
    uint32_t k;
    for (k = 0; k < STOCK_NOTES; k++)
        if ((stock_down >> k & 1u) && stock_notes[k].part == part && key_state[NKEYS + k].note == note)
            stock_down &= ~(1u << k);
}

/* Releases them all, those of one Part, or those that came over USB. One that has not begun yet never does. */
#define ALL_PARTS 0xFFu
static void stock_release(uint32_t part, int only_usb)
{
    uint32_t k;
    for (k = 0; k < STOCK_NOTES; k++)
        if ((stock_down >> k & 1u) && (part == ALL_PARTS || stock_notes[k].part == part) && (!only_usb || stock_notes[k].usb)) {
            stock_down &= ~(1u << k);
            key_state[NKEYS + k].press++, key_state[NKEYS + k].frames = 0;
        }
}

static void stock_cc(uint32_t status, uint32_t part, uint32_t cc, uint32_t value)
{
    static uint8_t behind;               /* some wait for the queue to empty: those that follow do too, or an older one would win */
    uint32_t k;
    for (k = 0; k < STOCK_CCS && stock_ccs[k] != cc; k++)
        ;
    if (k == STOCK_CCS)
        return;
    if (events_in == events_out)
        behind = 0;
    if (behind || !event_add(status, cc, value, 0, 0, EVENTS - EVENTS_FOR_NOTES))
        behind = 1, ccs_latest[part][k] = (uint8_t)value, ccs_came[part][k] = 1;
}

static void stock_message(uint32_t packet, int port)
{
    uint32_t status = packet >> 8 & 0xFFu, first = packet >> 16 & 127u, second = packet >> 24 & 127u, part = stock_part(status);
    if (status == 0xFCu) {               /* Stop: as the Library's release */
        stock_release(ALL_PARTS, 0);
        (void)event_add(status, 0, 0, 0, 0, EVENTS);
    }
    if (status >= 0xF0u || part == NOBODY)
        return;                          /* (Start and Clock too: Strudel's .midi() sends Start at cycle 0) */
    if ((status & 0xF0u) == 0x90u && second)
        stock_strike(status, part, first, second, port == PORT_USB);
    else if ((status & 0xE0u) == 0x80u)  /* a note off, or a note on without velocity */
        stock_lift(part, first);
    else if ((status & 0xF0u) == 0xB0u && (first == 120u || first == 123u))
        stock_release(part, 0);
    else if ((status & 0xF0u) == 0xB0u)
        stock_cc(status, part, first, second);
}

static void stock_begins(void)           /* at the start of each block, after the front panel */
{
    static uint8_t plays, releases, panicked, unplugs;
    uint32_t i, k, packet;
    int port;
    for (k = 0; k < STOCK_NOTES; k++)
        if (stock_down >> k & 1u)
            key_state[NKEYS + k].frames += APP_BLOCK;
    if (plays != plays_pressed || releases != stock_releases || panicked != panics)
        stock_release(ALL_PARTS, 0);
    if (unplugs != usb_unplugs)          /* (their note off cannot come any more) */
        stock_release(ALL_PARTS, 1);
    plays = plays_pressed, releases = stock_releases, panicked = panics, unplugs = usb_unplugs;
    for (i = 0; i < MIDI_A_BLOCK && plat_midi_in(&packet, &port); i++)
        stock_message(packet, port);
}

/* --------------------------------------------------------------- main loop --- */
/* The drums of General MIDI, by their place among ours (W_BD on), from note 35 */
#define GM_FIRST 35u
enum { G_BD, G_SD, G_HH, G_OH, G_CP, G_RIM, G_LT, G_MT, G_HT, G_CR, G_RD, G_NONE };
static const uint8_t gm_drums[] = {
    G_BD, G_BD, G_RIM, G_SD, G_CP, G_SD, G_LT, G_HH, G_LT, G_HH, G_MT, G_OH, G_MT,
    G_HT, G_CR, G_HT, G_RD, G_CR, G_RD, G_NONE, G_CR, G_NONE, G_CR, G_NONE, G_RD};

/* A held note follows the level, the pan, and what its sound has: a filter or an effect that is only ready costs too (costs.c), so one that
 * the sound lacks waits for the next note. */
static void stock_follow(struct carried *r)
{
    static const uint8_t moved[] = {CTL_postgain, CTL_pan, CTL_lpq, CTL_lpf, CTL_room, CTL_delay, CTL_fuzz};
    uint32_t k, control;
    for (k = 0; k < sizeof moved; k++) {
        control = moved[k];
        if (r->binding[control] == NO_BINDING && (k < 3u || (r->value[control] != NO_VALUE && (control != CTL_fuzz || r->value[control]))))
            r->binding[control] = OWN_BINDING;
    }
}

/* The curves are those of Strudel's midimap, for the map in section 11. */
static void stock_control(uint32_t part, uint32_t cc, uint32_t v)
{
    const float x = (float)v / 127.0f;
    uint32_t control, value;
    float to;
    switch (cc) {
    case 7: control = CTL_postgain, to = x; break;
    case 10: control = CTL_pan, to = v <= 64u ? (float)v / 128.0f : 0.5f + (float)(v - 64u) / 126.0f; break;
    case 71: control = CTL_lpq, to = 50.0f * x; break;
    case 72: control = CTL_release, to = 8.0f * x * x; break;
    case 73: control = CTL_attack, to = 8.0f * x * x; break;
    case 74: control = CTL_lpf, to = fm_maxf(20000.0f * x * x * x * x, 20.0f); break;
    case 75: control = CTL_decay, to = 8.0f * x * x; break;
    default: control = CTL_room, to = x; break;
    }
    if (!part && cc >= 71u && cc <= 74u)
        return;                          /* (the drums have none of these) */
    value = to_kind(control_kind[control], to);
    keys_say(part, control, value);
    part_moves(part, control, value);
}

static int stock_play(const struct stock_event *e)   /* 0: no room */
{
    const uint32_t part = stock_part(e->status);
    uint32_t drum = 0;
    struct carried r;
    if (part && key_state[e->key].press != e->press)
        return 1;                        /* (released before it was made) */
    if (!part) {
        drum = e->first >= GM_FIRST && e->first - GM_FIRST < sizeof gm_drums ? gm_drums[e->first - GM_FIRST] : G_NONE;
        if (drum == G_NONE)
            return 1;
    }
    keys_use(part);
    sound_said(&r, part, drum);
    r.value[CTL_gain] = (uint16_t)to_kind(K_GAIN, (float)e->second / 127.0f);
    r.value[CTL_velocity] = NO_VALUE;
    r.binding[CTL_gain] = r.binding[CTL_velocity] = NO_BINDING;
    if (!part)
        return notes_wait(clock24(), 1, 0, (uint8_t)(W_BD + drum), 60.0f, 0.0f, &r, 0);
    stock_follow(&r);
    return notes_wait(clock24(), 1, part, parts_said[part].wave, (float)e->first, KEY_HOLD, &r, e->key + 1u + ((uint32_t)e->press << 8));
}

static void stock_update(void)           /* every pass, after the keys */
{
    uint32_t part, k;
    while (events_out != events_in) {
        const struct stock_event *e = &events[events_out % EVENTS];
        PUBLISH();
        if (e->status == 0xFCu)
            notes_release();
        else if ((e->status & 0xF0u) == 0xB0u)
            stock_control(stock_part(e->status), e->first, e->second);
        else if (!stock_play(e))
            return;                      /* (at the next pass) */
        PUBLISH();
        events_out++;
    }
    for (part = 0; part < PARTS; part++)
        for (k = 0; k < STOCK_CCS; k++) {
            if (!ccs_came[part][k])
                continue;
            ccs_came[part][k] = 0;       /* (before it is read: one that comes right now is taken at the next pass) */
            PUBLISH();
            stock_control(part, stock_ccs[k], ccs_latest[part][k]);
        }
}
