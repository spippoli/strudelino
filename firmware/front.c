/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The front panel, for the page: every click, button and key goes out as plain MIDI on channel 16 (protocol/protocol.md,
 * section 9). fm1-base's timer interrupt watches the contacts; the audio interrupt takes what it saw, once a block, so
 * that a main loop busy with the screen neither hides clicks nor joins them. Included by app.c, after link.c. */

#define LOWEST_KEY 53                    /* key 0 is F3 */
#define CC_ENCODER 20u                   /* KNOB 1, and the others after it */
#define CC_BUTTON 102u                   /* PLAY, and the others after it */

/* the protocol's order */
static const uint8_t encoder_order[ENCODERS] = {EN_K1, EN_K2, EN_K3, EN_K4, EN_SELECT, EN_ALGO, EN_PRESET};
static const uint8_t button_order[NB] = {B_PLAY, B_SAVE, B_HOME, B_FX, B_SEL, B_ENV, B_LFO, B_EDIT, B_GLO,
                                         B_OCTDN, B_OCTUP, B_ARP, B_SEQ, B_REC};
static uint32_t keys_down, buttons_down; /* the audio interrupt's: what is held in this block */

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
    for (k = 0; keys != keys_down && k < NKEYS; k++)
        if ((keys ^ keys_down) >> k & 1u)
            plain_out(keys >> k & 1u ? 0x9Fu : 0x8Fu, LOWEST_KEY + k, keys >> k & 1u ? 0x64u : 0u);
    if (buttons & ~buttons_down & 1u << B_PLAY)
        plays_pressed++;
    buttons_down = buttons;
    keys_down = keys;
}
