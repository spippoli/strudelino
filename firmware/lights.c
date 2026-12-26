/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The lights of the buttons, which show how the page in control is (docs/adr/0006, the page state of protocol/protocol.md):
 * PLAY green while it plays and red after a mistake in the code, SAVE lit while there are edits that do not play, and the six at
 * the top full while their Block sounds and dim while it is muted. Without a page they are off. OCT- or OCT+ is lit while the keys are
 * moved, and the keys show what they can play (keys.c), also without a page. Included by app.c, after front.c. */

enum { PAGE_EDITED = 1, PAGE_MISTAKE = 2 };              /* flags of the page state */
enum { BLOCKS = 6, BLOCK_SOUNDS = 1, BLOCK_MUTED = 2 };
#define GLOW 2                            /* plat_lights' brighter level, for the dim keys */

static struct { uint8_t known, playing, flags, blocks[BLOCKS]; } page;   /* the last state of the page in control */
static uint32_t keys_lit(void), keys_dim(void);          /* keys.c's */
static uint32_t lit_buttons, dim_buttons;    /* plat_lights' bits: bit B_PLAY is its red light, LED_PLAY_GREEN the green one */
static uint32_t lit_keys_now, dim_keys_now;

/* A page state's fields after the session, up to `end`. 0: they are too few. */
static int page_read(const uint8_t *p, const uint8_t *end)
{
    uint32_t k;
    if (end - p < 2 + BLOCKS)
        return 0;
    page.known = 1, page.playing = p[0] != 0u, page.flags = p[1];
    for (k = 0; k < BLOCKS; k++)
        page.blocks[k] = p[2u + k];
    return 1;
}

static void lights_update(void)          /* main loop, every pass */
{
    static const uint8_t of_block[BLOCKS] = {B_FX, B_SEL, B_ENV, B_LFO, B_EDIT, B_GLO};
    uint32_t b = 0, dim = 0, lit = keys_lit(), glow = keys_dim(), k;
    if (!session)
        page.known = 0;
    if (page.known) {
        b |= page.flags & PAGE_MISTAKE ? 1u << B_PLAY : page.playing ? LED_PLAY_GREEN : 0u;
        b |= page.flags & PAGE_EDITED ? 1u << B_SAVE : 0u;
        for (k = 0; k < BLOCKS; k++) {
            b |= page.blocks[k] == BLOCK_SOUNDS ? 1u << of_block[k] : 0u;
            dim |= page.blocks[k] == BLOCK_MUTED ? 1u << of_block[k] : 0u;
        }
    }
    if (octave && !keys_on_drums)
        b |= 1u << (octave < 0 ? B_OCTDN : B_OCTUP);
    if (b == lit_buttons && dim == dim_buttons && lit == lit_keys_now && glow == dim_keys_now)
        return;
    lit_buttons = b, dim_buttons = dim, lit_keys_now = lit, dim_keys_now = glow;
    plat_lights(b, lit, 0, glow, GLOW);
    plat_lights_mid(dim, 0);              /* (about 12 % of full: the glow, 3 %, was hard to tell from off on the buttons) */
}

#ifdef PLAT_HOST
/* the commands "lights", for the buttons, and "key_lights" (link.c) */
static int lights_host_cmd(const char *what)
{
    static const char *const names[NB] = {[B_PLAY] = "PLAY-red", [B_SAVE] = "SAVE", [B_FX] = "FX", [B_SEL] = "SEL", [B_ENV] = "ENV",
                                             [B_LFO] = "LFO", [B_EDIT] = "EDIT", [B_GLO] = "GLO",
                                             [B_OCTDN] = "OCT-", [B_OCTUP] = "OCT+"};
    uint32_t k;
    if (!strcmp(what, "key_lights")) {
        printf("key_lights");
        for (k = 0; k < NKEYS; k++)
            if ((lit_keys_now | dim_keys_now) >> k & 1u)
                printf(" %u%s", k, lit_keys_now >> k & 1u ? "" : "-dim");
        printf("\n");
        return 1;
    }
    if (strcmp(what, "lights"))
        return 0;
    printf("lights%s", lit_buttons & LED_PLAY_GREEN ? " PLAY-green" : "");
    for (k = 0; k < NB; k++)
        if ((lit_buttons | dim_buttons) >> k & 1u)
            printf(" %s%s", names[k] ? names[k] : "?", dim_buttons >> k & 1u ? "-dim" : "");
    printf("\n");
    return 1;
}
#endif
