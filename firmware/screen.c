/* SPDX-License-Identifier: GPL-3.0-or-later */
/* What the screen shows (docs/adr/0006, the slider rows of protocol/protocol.md): the start screen until a page has said its
 * sliders, the four under the knobs, or without Strudel the controls that these have then (alone.c), or why this page cannot play. The
 * screen is divided into areas, each drawn whole on the canvas and then sent, so that nothing flickers. A change marks the areas it
 * touches, and each pass of the main loop draws one of them: neither the frames nor the encoders wait for more than that. Included by app.c. */

#define ROWS 4u
#define HEAD_H 24                        /* the header, then four rows of 44 + 10: 240 */
#define ROW_H 54
#define TEXT_H 44                        /* a row's name, Block and value; under them, its bar */
#define TAB_W 22                         /* the knob's number, in its colour */
#define VALUE_X 126
#define BAND_H 24                        /* the other screens, in ten bands: one takes less than a block, as notes wait for it (stock.c) */
#define KEYS_Y 200                       /* what the keys play, on those: in the last band */
#define LIT_MS 1500u                     /* how long a row stays lit after its knob */
#define SAY_MS 300u                      /* the screen reader says a value when the knob rests */
enum { ROW_EMPTY = 1, ROW_SOUND_ONLY = 2 };              /* flags of a slider row */

#define C_PAPER C_BLACK
#define C_LIT RGB(50, 52, 62)
#define C_WARN RGB(255, 190, 80)
static const uint16_t knob_rgb[ROWS] = {RGB(255, 107, 94), RGB(255, 193, 77), RGB(95, 211, 141), RGB(93, 183, 255)};

struct row {
    char name[13], block[13], value[9];
    uint8_t flags;
    uint16_t position;
};
static struct row rows[ROWS];
static uint8_t group, groups;
static uint8_t rows_known;               /* they are from the page in control */
static uint8_t clicks_seen[ROWS], lit[ROWS];
static uint32_t lit_ms[ROWS];

static enum { S_START, S_OWN, S_ROWS, S_NO_SLIDER, S_UPDATE_FIRMWARE, S_UPDATE_LIBRARY, S_NONE } shown = S_NONE;
/* areas: the header, then the text, the value and the bar of each row; or the five bands of another screen */
enum { A_HEAD, A_ROW, AREAS = A_ROW + 3 * ROWS, BANDS = 240 / BAND_H };
#define ROW_AREAS(k) (7u << (A_ROW + 3u * (k)))
static uint32_t dirty, area_last;
#ifdef PLAT_HOST
static uint32_t drawn_areas, drawn_px;
#endif

struct text_line {
    int16_t y;
    const felucca_font_t *font;
    uint16_t c;
    const char *text;
};

static void keys_name(char *to, uint32_t size);   /* keys.c's, as whether it is to be shown now: */
static uint32_t keys_named(void);
static void own_row(uint32_t k, struct row *r);   /* alone.c's */
static uint32_t own_groups(uint32_t *now);
static int shows_rows(void) { return shown == S_ROWS || shown == S_OWN; }

static uint32_t screen_lines(struct text_line *l)   /* a screen without rows: its lines, from the top */
{
    static const char keys[] = "The keys still play.";
    static char name[40];
    uint32_t n = 0;
#define LINE(...) (l[n++] = (struct text_line){__VA_ARGS__})
    switch (shown) {
    case S_UPDATE_FIRMWARE:
        LINE(56, &FONT_M, C_WARN, "UPDATE THE FM-1");
        LINE(96, &FONT_B, C_WHITE, "Your code loads a Strudelino");
        LINE(116, &FONT_B, C_WHITE, "newer than this firmware.");
        LINE(156, &FONT_S, C_GRAY, keys);
        break;
    case S_UPDATE_LIBRARY:
        LINE(56, &FONT_M, C_WARN, "UPDATE THE CODE");
        LINE(96, &FONT_B, C_WHITE, "Its import line loads a Strudelino");
        LINE(116, &FONT_B, C_WHITE, "older than this firmware.");
        LINE(156, &FONT_S, C_GRAY, keys);
        break;
    default:
        LINE(88, &FONT_L, C_HI, APP_NAME);
        if (shown == S_NO_SLIDER)
            LINE(132, &FONT_B, C_GRAY, "add slider() to your code");
        else
            LINE(132, &FONT_B, C_GRAY, APP_VERSION);
    }
    if (keys_named()) {
        keys_name(name, sizeof name);
        LINE(KEYS_Y, &FONT_B, C_WHITE, name);
    }
#undef LINE
    return n;
}

/* text at x, or ending there, without the letters that do not fit in w */
static void fitted(int32_t x, int32_t y, int32_t w, const felucca_font_t *f, const char *text, uint16_t c, int to_right)
{
    char s[40];
    uint32_t n = 0;
    while (text[n] && n + 1u < sizeof s)
        s[n] = text[n], n++;
    s[n] = 0;
    while (n && text_w(f, s) > w)
        s[--n] = 0;
    cv_text(to_right ? x - text_w(f, s) : x, y, f, s, c);
}

static char *two(char *at, uint32_t v)   /* a number from 1 to 99 */
{
    if (v > 9u)
        *at++ = (char)('0' + v / 10u % 10u);
    *at++ = (char)('0' + v % 10u);
    *at = 0;
    return at;
}

#define NO_STRUDEL "NO STRUDEL"
static void head_draw(void)
{
    char s[40], *at;
    cv_begin(240, HEAD_H, C_PAPER);
    if (keys_named()) {
        keys_name(s, sizeof s);
        fitted(4, 3, 180, &FONT_B, s, C_WHITE, 0);
    } else
        cv_text(4, 3, &FONT_S, shown == S_ROWS ? "Strudelino" : NO_STRUDEL, C_GRAY);
    if (groups > 1u) {
        at = two(s, group + 1u);
        *at++ = '/';
        two(at, groups);
        fitted(236, 3, 60, &FONT_B, s, C_WHITE, 1);
    }
    cv_blit(0, 0);
}

static void row_draw(uint32_t k, uint32_t what)
{
    const struct row *r = &rows[k];
    int empty = r->flags & ROW_EMPTY;
    int32_t y = HEAD_H + ROW_H * (int32_t)k, w;
    uint16_t paper = lit[k] ? C_LIT : C_PAPER, ink = lit[k] ? C_WHITE : C_HI;
    const felucca_font_t *f;
    char number[2] = {(char)('1' + k), 0};
    if (what == 0u) {                    /* the knob, the name and the Block */
        cv_begin(VALUE_X, TEXT_H, paper);
        cv_rect(0, 0, TAB_W, TEXT_H, empty ? C_LINE : knob_rgb[k]);
        cv_text((TAB_W - text_w(&FONT_M, number)) / 2, 12, &FONT_M, number, empty ? C_DIM : C_BLACK);
        if (!empty) {
            fitted(TAB_W + 7, 4, VALUE_X - TAB_W - 9, &FONT_B, r->name, C_WHITE, 0);
            if (r->flags & ROW_SOUND_ONLY)
                cv_text(TAB_W + 7, 23, &FONT_S, "SOUND ONLY", C_WARN);
            else
                fitted(TAB_W + 7, 23, VALUE_X - TAB_W - 9, &FONT_S, r->block, C_GRAY, 0);
        }
        cv_blit(0, (uint32_t)y);
    } else if (what == 1u) {             /* the value, as large as it fits */
        cv_begin(240 - VALUE_X, TEXT_H, paper);
        w = 240 - VALUE_X - 6;
        f = text_w(&FONT_L, r->value) <= w ? &FONT_L : text_w(&FONT_M, r->value) <= w ? &FONT_M : &FONT_B;
        fitted(w + 2, (TEXT_H - f->h) / 2, w, f, r->value, ink, 1);
        cv_blit(VALUE_X, (uint32_t)y);
    } else {                             /* its bar, and the space before the next row */
        cv_begin(240, ROW_H - TEXT_H, C_PAPER);
        cv_rect(0, 0, TAB_W, 8, empty ? C_LINE : knob_rgb[k]);
        if (!empty) {
            cv_rect(TAB_W, 0, 240, 8, C_LINE);
            cv_rect(TAB_W, 0, (int32_t)((240u - TAB_W) * r->position / 16383u), 8, knob_rgb[k]);
        }
        cv_blit(0, (uint32_t)y + TEXT_H);
    }
}

static void band_draw(uint32_t k)
{
    struct text_line l[5];
    uint32_t n = screen_lines(l), i;
    int32_t top = (int32_t)k * BAND_H;
    cv_begin(240, BAND_H, C_PAPER);
    for (i = 0; i < n; i++)
        if (l[i].y < top + BAND_H && l[i].y + l[i].font->h > top)
            cv_text((240 - text_w(l[i].font, l[i].text)) / 2, l[i].y - top, l[i].font, l[i].text, l[i].c);
    cv_blit(0, (uint32_t)top);
}

/* one area that has changed, each in its turn; whether there was one */
static int draw_one(void)
{
    uint32_t n = shows_rows() ? AREAS : BANDS, i;
    if (!dirty)
        return 0;
    for (i = 0; i < n; i++) {
        area_last = (area_last + 1u) % n;
        if (dirty >> area_last & 1u)
            break;
    }
    dirty &= ~(1u << area_last);
    if (i == n)                          /* (none of this screen's) */
        return dirty = 0;
    if (!shows_rows())
        band_draw(area_last);
    else if (area_last == A_HEAD)
        head_draw();
    else
        row_draw((area_last - A_ROW) / 3u, (area_last - A_ROW) % 3u);
#ifdef PLAT_HOST
    drawn_areas++, drawn_px += cv_w * cv_h;
#endif
    return 1;
}

/* ------------------------------------------------------------ what is said --- */
static void add(char *to, uint32_t size, const char *s)
{
    uint32_t n = 0;
    while (to[n])
        n++;
    while (*s && n + 1u < size)
        to[n++] = *s++;
    to[n] = 0;
}

static void add_row(char *to, uint32_t size, uint32_t k)
{
    const struct row *r = &rows[k];
    if (r->flags & ROW_EMPTY)
        return;
    add(to, size, r->name), add(to, size, " ");
    if (!(r->flags & ROW_SOUND_ONLY) && r->block[0])
        add(to, size, r->block), add(to, size, " ");
    add(to, size, r->value);
    if (r->flags & ROW_SOUND_ONLY)
        add(to, size, " SOUND ONLY");
}

/* everything on the screen, for a screen reader */
static void say_screen(uint32_t flags)
{
    char s[200] = "", number[4];
    struct text_line l[5];
    uint32_t k, n;
    if (!ann_on())
        return;
    if (shows_rows()) {
        if (shown == S_OWN)
            add(s, sizeof s, NO_STRUDEL ". ");
        if (groups > 1u)
            two(number, group + 1u), add(s, sizeof s, number), add(s, sizeof s, "/"), two(number, groups), add(s, sizeof s, number),
                add(s, sizeof s, ". ");
        for (k = 0; k < ROWS; k++)
            if (!(rows[k].flags & ROW_EMPTY)) {
                two(number, k + 1u);
                add(s, sizeof s, "KNOB "), add(s, sizeof s, number), add(s, sizeof s, " "), add_row(s, sizeof s, k), add(s, sizeof s, ". ");
            }
    } else
        for (k = 0, n = screen_lines(l); k < n; k++)
            add(s, sizeof s, l[k].text), add(s, sizeof s, k + 1u < n ? " " : "");
    ann_say(s, 0, flags);
}

/* ----------------------------------------------------------------- changes --- */
static int same_text(const char *a, const char *b)
{
    while (*a && *a == *b)
        a++, b++;
    return *a == *b;
}

/* one of our texts, at most `most` letters and ended by 0: what comes after it, or 0 if it is not whole */
static const uint8_t *text_read(char *to, uint32_t most, const uint8_t *p, const uint8_t *end)
{
    uint32_t n;
    for (n = 0; n <= most && p + n < end; n++) {
        to[n] = (char)(p[n] < 0x20u && p[n] ? '?' : p[n]);
        if (!p[n])
            return p + n + 1;
    }
    return 0;
}

/* what row k shows from now on: only what is new is drawn */
static void row_show(uint32_t k, const struct row *now)
{
    struct row *was = &rows[k];
    if (now->flags != was->flags || !same_text(now->name, was->name) || !same_text(now->block, was->block))
        dirty |= ROW_AREAS(k);
    if (!same_text(now->value, was->value)) {
        dirty |= 2u << (A_ROW + 3u * k);
        if (lit[k] && ann_on()) {
            char s[48] = "";
            struct row old = *was;
            *was = *now;
            add_row(s, sizeof s, k);
            *was = old;
            ann_later(s, ANN_NOW, SAY_MS, plat_ms());
        }
    }
    if (now->position != was->position)
        dirty |= 4u << (A_ROW + 3u * k);
    *was = *now;
}

static void group_show(uint32_t now, uint32_t of)
{
    if (now == group && of == groups)
        return;
    dirty |= 1u << A_HEAD;
    if (now != group)
        memset(lit, 0, sizeof lit), dirty = ~0u;
    group = (uint8_t)now, groups = (uint8_t)of;
}

/* A slider row (section 7): `p` from its row, to `end`. 0: damaged. */
static int row_read(const uint8_t *p, const uint8_t *end)
{
    struct row now;
    const uint8_t *t = p + 6;
    uint32_t k = p[0], i;
    if (end - p < 9 || !(t = text_read(now.name, 12, t, end)) || !(t = text_read(now.block, 12, t, end)) ||
        !(t = text_read(now.value, 8, t, end)))
        return 0;
    if (k >= ROWS)
        return 1;                        /* a newer Library's */
    now.flags = p[1] & (ROW_EMPTY | ROW_SOUND_ONLY);
    now.position = (uint16_t)(p[4] << 7 | p[5]);
    if (!rows_known) {
        for (dirty = ~0u, i = 0; i < ROWS; i++)
            rows[i] = (struct row){.flags = ROW_EMPTY};   /* until they come */
    }
    group_show(p[2], p[3]);
    row_show(k, &now);
    rows_known = 1;
    return 1;
}

/* main loop, every pass: what to show, and which rows are lit */
static void screen_update(void)
{
    static uint32_t named_before;
    uint32_t k, now = plat_ms(), next, named_now = keys_named();
    if (!session)
        rows_known = 0;
    next = !session && mismatch == MISMATCH_UPDATE_FIRMWARE ? S_UPDATE_FIRMWARE
           : !session && mismatch == MISMATCH_UPDATE_LIBRARY ? S_UPDATE_LIBRARY
           : !rows_known                                     ? (session ? S_START : S_OWN)
           : groups                                          ? S_ROWS
                                                             : S_NO_SLIDER;
    if (next == S_OWN) {
        struct row now_own[ROWS];
        uint32_t of, at, other;
        for (k = 0; k < ROWS; k++)
            own_row(k, &now_own[k]);
        of = own_groups(&at);
        other = shown == S_OWN && at != group;
        group_show(at, of);
        for (k = 0; k < ROWS; k++)
            row_show(k, &now_own[k]);
        if (other)
            say_screen(ANN_NOW);
    }
    for (k = 0; k < ROWS; k++) {
        uint8_t count = encoders[k], on;
        if (count != clicks_seen[k])
            clicks_seen[k] = count, lit_ms[k] = now, lit[k] |= 2;   /* (to be lit) */
        on = lit[k] && now - lit_ms[k] < LIT_MS && !(rows[k].flags & ROW_EMPTY);
        if (on != (lit[k] & 1u))
            dirty |= ROW_AREAS(k);
        lit[k] = on;
    }
    if (named_now != named_before) {     /* (for a while, or another) */
        named_before = named_now;
        dirty |= shows_rows() ? 1u << A_HEAD : 3u << (BANDS - 2);   /* (the last two bands have that line) */
        if (named_now && ann_on()) {
            char s[48] = "Keys: ";
            keys_name(s + 6, sizeof s - 6u);
            ann_say(s, 0, ANN_NOW);
        }
    }
    if (next != shown) {
        shown = next;
        dirty = ~0u;
        say_screen(next == S_UPDATE_FIRMWARE || next == S_UPDATE_LIBRARY ? ANN_KEEP : ANN_NOW);
    }
    if (ann_where())
        say_screen(ANN_NOW);
}

static void screen_all(void)             /* everything, now */
{
    screen_update();
    dirty = ~0u;
    while (draw_one())
        ;
}

#ifdef PLAT_HOST
/* "rows": what the four rows hold; "drawn": the areas and pixels sent since the last time (link.c lists the commands) */
static int screen_host_cmd(const char *what)
{
    uint32_t k;
    if (!strcmp(what, "rows")) {
        printf("screen %u group %u/%u\n", shown, group + 1u, groups);
        for (k = 0; k < ROWS; k++)
            printf("row %u %s%s|%s|%s|%s|%u\n", k, rows[k].flags & ROW_EMPTY ? "empty" : rows[k].flags & ROW_SOUND_ONLY ? "sound" : "slider",
                   lit[k] ? " lit" : "", rows[k].name, rows[k].block, rows[k].value, rows[k].position);
    } else if (!strcmp(what, "drawn")) {
        printf("drawn %u %u\n", drawn_areas, drawn_px);
        drawn_areas = drawn_px = 0;
    } else
        return 0;
    return 1;
}
#endif
