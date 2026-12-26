/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The lights of the buttons, which show how the page in control is (docs/adr/0006, the page state of protocol/protocol.md):
 * PLAY green while it plays and red after a mistake in the code, SAVE lit while there are edits that do not play. Without a page
 * they are off. Included by app.c, after front.c. */

enum { PAGE_EDITED = 1, PAGE_MISTAKE = 2 };              /* flags of the page state */

static struct { uint8_t known, playing, flags; } page;   /* the last state of the page in control */
static uint32_t lit_buttons;             /* plat_lights' bits: bit B_PLAY is its red light, LED_PLAY_GREEN the green one */

/* A page state's fields after the session, up to `end`. 0: they are too few. */
static int page_read(const uint8_t *p, const uint8_t *end)
{
    if (end - p < 8)
        return 0;
    page.known = 1, page.playing = p[0] != 0u, page.flags = p[1];
    return 1;
}

static void lights_update(void)          /* main loop, every pass */
{
    uint32_t b = 0;
    if (!session)
        page.known = 0;
    if (page.known) {
        b |= page.flags & PAGE_MISTAKE ? 1u << B_PLAY : page.playing ? LED_PLAY_GREEN : 0u;
        b |= page.flags & PAGE_EDITED ? 1u << B_SAVE : 0u;
    }
    if (b == lit_buttons)
        return;
    lit_buttons = b;
    plat_lights(b, 0, 0, 0, 0);
}

#ifdef PLAT_HOST
/* the "lights" command (link.c) */
static int lights_host_cmd(const char *what)
{
    static const char *const names[NB] = {[B_PLAY] = "PLAY-red", [B_SAVE] = "SAVE"};
    uint32_t k;
    if (strcmp(what, "lights"))
        return 0;
    printf("lights%s", lit_buttons & LED_PLAY_GREEN ? " PLAY-green" : "");
    for (k = 0; k < NB; k++)
        if (lit_buttons >> k & 1u)
            printf(" %s", names[k] ? names[k] : "?");
    printf("\n");
    return 1;
}
#endif
