/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The front panel. For the page: every click, button and key goes out as plain MIDI on channel 16 (protocol/protocol.md,
 * section 9). For the Device itself: the keys that go down, each with its note, and the octave (keys.c plays them). fm1-base's timer
 * interrupt watches the contacts; the audio interrupt takes what it saw, once a block, so that a main loop busy with the screen
 * neither hides clicks nor joins them. Included by app.c, after link.c. */

#define LOWEST_KEY 53                    /* key 0 is F3 */
#define OCTAVES 4                        /* the most that OCT- and OCT+ move the keys: from MIDI note 5 to 127 */
#define CC_ENCODER 20u                   /* KNOB 1, and the others after it */
#define CC_BUTTON 102u                   /* PLAY, and the others after it */

/* the protocol's order */
static const uint8_t encoder_order[ENCODERS] = {EN_K1, EN_K2, EN_K3, EN_K4, EN_SELECT, EN_ALGO, EN_PRESET};
enum { E_SELECT = 4, E_PRESETS = 6 };    /* SELECT and PRESETS in it */
static const uint8_t button_order[NB] = {B_PLAY, B_SAVE, B_HOME, B_FX, B_SEL, B_ENV, B_LFO, B_EDIT, B_GLO,
                                         B_OCTDN, B_OCTUP, B_ARP, B_SEQ, B_REC};
static uint32_t keys_down, buttons_down; /* the audio interrupt's: what is held in this block */

/* a key: its last press, by number, the MIDI note that it began, and how long it has been down, or was. After them, as if they were keys too,
 * the notes that come by MIDI (stock.c). */
#define STOCK_NOTES 32u
static struct key { uint8_t press, note; uint32_t frames; } key_state[NKEYS + STOCK_NOTES];
static uint32_t stock_down;              /* which of those are held: the audio interrupt's */
static int key_is_down(uint32_t k) { return (k < NKEYS ? keys_down >> k : stock_down >> (k - NKEYS)) & 1u; }
static volatile int8_t octave;           /* written here, read by the main loop too */
static volatile uint8_t keys_on_drums;   /* the main loop's: they do not move by octaves */

/* The presses that the main loop is to play, from here to there: the audio interrupt alone writes `in`, the main loop `out`. */
#define PRESSES 32u
static struct { uint8_t key, press, note; } presses[PRESSES];
static volatile uint8_t presses_in, presses_out;

/* OCT- and OCT+: an octave a press, and both together back to the centre. */
static void octave_moves(uint32_t buttons)
{
    const uint32_t down = 1u << B_OCTDN, up = 1u << B_OCTUP, now = buttons & ~buttons_down & (down | up);
    if (!now || keys_on_drums)
        return;
    if ((buttons & down) && (buttons & up))
        octave = 0;
    else if (now & up)
        octave = (int8_t)(octave < OCTAVES ? octave + 1 : OCTAVES);
    else
        octave = (int8_t)(octave > -OCTAVES ? octave - 1 : -OCTAVES);
}

static void key_pressed(uint32_t k)
{
    struct key *key = &key_state[k];
    uint32_t in = presses_in;
    key->press++, key->frames = 0;
    key->note = (uint8_t)(LOWEST_KEY + (int32_t)k + (keys_on_drums ? 0 : 12 * octave));
    if ((uint8_t)(in - presses_out) >= PRESSES)
        return;                          /* (the main loop has not come for so many: never) */
    presses[in % PRESSES].key = (uint8_t)k, presses[in % PRESSES].press = key->press, presses[in % PRESSES].note = key->note;
    PUBLISH();
    presses_in = (uint8_t)(in + 1u);
}

static void front_begins(void)           /* audio interrupt, at the start of each block */
{
    uint32_t keys = plat_keys(), buttons = plat_buttons(), k;
    for (k = 0; k < ENCODERS; k++) {
        int32_t clicks = plat_enc(encoder_order[k]);
        if (!clicks)
            continue;
        encoders[k] = (uint8_t)((encoders[k] + (uint32_t)clicks) & 127u);
        plain_out(0xBFu, CC_ENCODER + k, encoders[k]);
    }
    for (k = 0; buttons != buttons_down && k < NB; k++)
        if ((buttons ^ buttons_down) >> button_order[k] & 1u)
            plain_out(0xBFu, CC_BUTTON + k, buttons >> button_order[k] & 1u ? 127u : 0u);
    octave_moves(buttons);
    for (k = 0; k < NKEYS; k++) {
        int is = keys >> k & 1u, was = keys_down >> k & 1u;
        if (is && !was)
            key_pressed(k);
        if (is)
            key_state[k].frames += APP_BLOCK;
        if (is != was)                   /* (the note that it began, also if the octave has moved meanwhile) */
            plain_out(is ? 0x9Fu : 0x8Fu, key_state[k].note, is ? 0x64u : 0u);
    }
    if (buttons & ~buttons_down & 1u << B_PLAY)
        plays_pressed++;
    if (buttons & ~buttons_down & 1u << B_HOME)
        homes_pressed++;
    buttons_down = buttons;
    keys_down = keys;
}
