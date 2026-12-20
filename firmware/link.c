/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The Device's half of protocol/protocol.md, as far as stage 1 needs it: hello, welcome, the question every second and
 * its answer, goodbye, status, and the keys as plain MIDI. Our SysEx frames are read in the USB interrupt
 * (app_sysex_byte), checked whole and queued with the moment they arrived; the main loop acts on them (link_poll).
 * Included by app.c. */

#define LINK_MAJOR 0u
#define LINK_MINOR 1u
#define FRAME_MAX 240u                   /* F0 .. F7 */
#define FRAME_EDGES 5u                   /* F0 7D 55 before the type, check F7 after the fields */
#define FRAMES_WAITING 8u                /* read in the interrupt, not yet acted on: the main loop takes them each pass */
#define QUESTION_MS 1000u
#define GONE_MS 5000u                    /* a session without any answer for this long has ended */
#define STATUS_MS 500u                   /* at most two a second */
#define NONE 16383u                      /* a 14-bit field without a value */
#define TICKS_28 0x0FFFFFFFu             /* Device time: 28 bits of 0.25 ms */
#define CLOCK_PER_TICK (PLAT_TICKS_PER_US * 250u)   /* clock24 counts in one Device tick */
#define ENCODERS 7u
#define PUBLISH() __asm__ volatile("" ::: "memory")   /* the frame is whole before the main loop sees it counted */

enum { T_HELLO = 0x01, T_GOODBYE = 0x02, T_ANSWER = 0x03, T_BUNDLE = 0x10, T_SLIDER_ROW = 0x20, T_PAGE_STATE = 0x21,
       T_KEYS_SOUND = 0x22, T_WELCOME = 0x41, T_QUESTION = 0x42, T_STATUS = 0x43 };
enum { C_DAMAGED, C_LOST, C_LATE, C_TOO_LATE, C_FULL, C_REFUSED, C_SKIPPED, C_DROPPED_VOICES, C_LATE_BLOCKS, COUNTERS };
enum { MISMATCH_NONE, MISMATCH_UPDATE_FIRMWARE, MISMATCH_UPDATE_LIBRARY };

/* ------------------------------------------------------------ Device time --- */
#ifdef PLAT_HOST
/* the simulator's own time, which scripts and tests drive, and not the computer's that its plat_ticks24 reads */
static uint32_t clock24(void) { return plat_ms() * (PLAT_TICKS_PER_US * 1000u); }
#else
#define clock24 plat_ticks24
#endif
static uint32_t time_now, time_clock;    /* Device time, and the clock24 it stands for: the main loop's */

static void time_update(void)            /* at least every 179 s, when clock24 wraps */
{
    uint32_t q = (clock24() - time_clock) / CLOCK_PER_TICK;
    time_now = (time_now + q) & TICKS_28;
    time_clock += q * CLOCK_PER_TICK;
}

static uint32_t time_at(uint32_t clock)  /* Device time at a clock24 read shortly before or after time_update */
{
    int32_t d = (int32_t)(clock - time_clock) / (int32_t)CLOCK_PER_TICK;
    return (time_now + (uint32_t)d) & TICKS_28;
}

/* -------------------------------------------------------- frames coming in --- */
struct frame {
    uint8_t b[FRAME_MAX];
    uint32_t n, clock;                   /* its bytes, F0 .. F7; clock24 when its F7 arrived */
};
static struct frame waiting[FRAMES_WAITING];
static volatile uint32_t frames_in, frames_out;   /* counted by the interrupt, by the main loop */
static volatile uint32_t rx_damaged, rx_full;     /* the interrupt's counts, which the main loop adds to the others */
static uint8_t rx[FRAME_MAX];
static uint32_t rx_n;
static enum { RX_IDLE, RX_HEAD, RX_OURS } rx_state;
#ifdef PLAT_HOST
static uint8_t rx_whole;                 /* a frame went through app_sysex_byte to its F7 (see app_sysex) */
#endif

/* Leaves a frame of ours out of the platform's own SysEx queue, where it would take the place of the update's. The one
 * place that does it, until plat_sysex_take() (charlesvestal/fm1-base#134) is in the fm1-base we pin: felucca-bsp's
 * usb.c (sysex_byte) then drops the frame it was collecting. sx_collect is private to it and may change: a check on the
 * FM-1 shows when an update of fm1-base breaks this. */
static void keep_from_platform(void)
{
#ifndef PLAT_HOST
    sx_collect = 0;
#endif
}

static int checked(const uint8_t *b, uint32_t n)  /* the sum from the type to the check is a multiple of 128 */
{
    uint32_t i, sum = 0;
    for (i = 3; i + 1u < n; i++)
        sum += b[i];
    return n > FRAME_EDGES && sum % 128u == 0;
}

/* Every SysEx byte from USB, F0 and F7 too, in the USB interrupt. A status byte that cuts a frame short is not seen
 * here: the frame is counted as damaged at the next F0. */
void app_sysex_byte(uint8_t b)
{
    struct frame *f;
#ifdef PLAT_HOST
    rx_whole |= b == 0xF7u;
#endif
    if (b == 0xF0u) {
        if (rx_state == RX_OURS)
            rx_damaged++;                /* cut off before its F7 */
        rx_state = RX_HEAD;
        rx[0] = b;
        rx_n = 1;
        return;
    }
    if (rx_state == RX_IDLE)
        return;
    if (rx_state == RX_HEAD) {
        rx[rx_n++] = b;
        if (rx_n == 2u && b != 0x7Du)
            rx_state = RX_IDLE;
        else if (rx_n == 3u) {
            rx_state = b == 0x55u ? RX_OURS : RX_IDLE;
            if (rx_state == RX_OURS)
                keep_from_platform();
        }
        return;
    }
    if (b != 0xF7u) {
        if (rx_n + 1u < FRAME_MAX)       /* (room left for the F7) */
            rx[rx_n++] = b;
        else {
            rx_damaged++;                /* too long */
            rx_state = RX_IDLE;
        }
        return;
    }
    rx[rx_n++] = b;
    rx_state = RX_IDLE;
    if (!checked(rx, rx_n)) {
        rx_damaged++;
        return;
    }
    if (frames_in - frames_out >= FRAMES_WAITING) {
        rx_full++;
        return;
    }
    f = &waiting[frames_in % FRAMES_WAITING];
    memcpy(f->b, rx, rx_n);
    f->n = rx_n;
    f->clock = clock24();
    PUBLISH();
    frames_in++;
}

/* Frames the platform does not take, whole, in the main loop. Ours never come here on the FM-1 (keep_from_platform). */
int app_sysex(const uint8_t *p, uint32_t n)
{
#ifdef PLAT_HOST
    /* The simulator's --serve hands a frame over whole, only here and never byte by byte as the USB interrupt does: it
     * goes through app_sysex_byte now. A script's "sysex" does both, and once is enough. */
    uint32_t i, seen = rx_whole;
    rx_whole = 0;
    if (n < 2u || p[0] != 0x7Du || p[1] != 0x55u)
        return 0;
    if (!seen) {
        app_sysex_byte(0xF0u);
        for (i = 0; i < n; i++)
            app_sysex_byte(p[i]);
        app_sysex_byte(0xF7u);
        rx_whole = 0;
    }
    return 1;
#else
    (void)p, (void)n;
    return 0;
#endif
}

/* ------------------------------------------------------- frames going out --- */
static uint8_t tx[FRAME_MAX];
static uint32_t tx_n;

static void put(uint32_t v) { tx[tx_n++] = (uint8_t)(v & 127u); }
static void put14(uint32_t v) { put(v >> 7), put(v); }
static void put28(uint32_t v) { put14(v >> 14), put14(v); }

static void begin(uint32_t type)
{
    tx[0] = 0xF0u, tx[1] = 0x7Du, tx[2] = 0x55u;
    tx_n = 3;
    put(type);
}

static void send(void)
{
    uint32_t i, sum = 0;
    for (i = 3; i < tx_n; i++)
        sum += tx[i];
    put((128u - sum % 128u) % 128u);
    tx[tx_n++] = 0xF7u;
    (void)plat_sysex_send(tx, tx_n);     /* (-1 without a computer: nobody to tell) */
}

/* ----------------------------------------------------------------- session --- */
static uint8_t firmware[3];              /* APP_VERSION's numbers; 0.0.0 for a development build ("DEV") */
static uint8_t encoders[ENCODERS];       /* running counts: stay 0 until the encoders are read (stage 4) */
static uint32_t session;                 /* the page in control, 0 for none */
static uint32_t usb_seen;                /* plat_usb_session that the session belongs to */
static uint32_t question;                /* the number of the last question */
static uint32_t asked_at;                /* Device time when it left */
static uint32_t asked_ms, answered_ms;   /* plat_ms of the last question, of the session's last answer */
static uint8_t answered, welcome_waits;  /* the last question has its answer; it was a welcome, whose answer brings the
                                          * next question at once */
static uint32_t roundtrip = NONE;        /* of the last question, for the next */
static uint32_t counters[COUNTERS], damaged_seen, full_seen, status_sent[COUNTERS], status_ms;
static uint8_t mismatch;                 /* the last hello's protocol: which side to update (shown in stage 4) */

static void firmware_version(void)
{
    const char *v = APP_VERSION;
    uint32_t k;
    for (k = 0; k < 3u; k++) {
        uint32_t x = 0;
        if (*v < '0' || *v > '9') {
            if (k == 0u)
                return;                  /* no number: "DEV" */
            break;                       /* "1.2": the rest 0 */
        }
        while (*v >= '0' && *v <= '9')
            x = x * 10u + (uint32_t)(*v++ - '0');
        firmware[k] = (uint8_t)(x > 99u ? 99u : x);
        if (*v++ != '.')
            break;
    }
}

static void session_end(void)
{
    session = 0;
    welcome_waits = 0;
}

static void ask(uint32_t type, uint32_t to)   /* a question, or a welcome (which is also one) */
{
    uint32_t i;
    question = (question + 1u) & 127u;
    asked_at = time_now;
    asked_ms = plat_ms();
    answered = 0;
    begin(type);
    if (type == T_WELCOME)
        put(LINK_MAJOR), put(LINK_MINOR);
    put14(to);
    if (type == T_WELCOME)
        put(firmware[0]), put(firmware[1]), put(firmware[2]);
    put(question);
    put28(asked_at);
    if (type == T_QUESTION)
        put14(roundtrip);
    for (i = 0; i < ENCODERS; i++)
        put(encoders[i]);
    send();
    roundtrip = NONE;
}

static void status(void)
{
    uint32_t k;
    begin(T_STATUS);
    put14(session);
    put(1);                              /* cores that render sound: one, until the second core's (stage 2) */
    put(COUNTERS);
    for (k = 0; k < COUNTERS; k++)
        put14(counters[k] & 16383u), status_sent[k] = counters[k];
    send();
    status_ms = plat_ms();
}

static void hello(uint32_t major, uint32_t minor, uint32_t from)
{
    int compatible = major == LINK_MAJOR && (major > 0u || minor == LINK_MINOR);
    if (!from) {
        counters[C_REFUSED]++;           /* 0 is no page */
        return;
    }
    if (compatible) {
        session = from;
        answered_ms = plat_ms();
        mismatch = MISMATCH_NONE;
    } else
        mismatch = major * 128u + minor < LINK_MAJOR * 128u + LINK_MINOR ? MISMATCH_UPDATE_LIBRARY : MISMATCH_UPDATE_FIRMWARE;
    welcome_waits = (uint8_t)compatible;
    ask(T_WELCOME, session);
    status();
}

static void answer(uint32_t from, uint32_t number, uint32_t held, uint32_t arrived)
{
    if (!session || from != session) {
        counters[C_REFUSED]++;
        return;
    }
    answered_ms = plat_ms();             /* any answer keeps the session, also a late one */
    if (number != question || answered)
        return;
    answered = 1;
    if (held != NONE) {
        uint32_t ticks = (arrived - asked_at) & TICKS_28;
        roundtrip = ticks < held ? 0u : ticks - held >= NONE ? NONE - 1u : ticks - held;
    }
    if (welcome_waits) {
        welcome_waits = 0;
        ask(T_QUESTION, session);        /* the clock aligned within milliseconds of the hello */
    }
}

static uint32_t get14(const uint8_t *p) { return (uint32_t)p[0] << 7 | p[1]; }

static void act(const struct frame *f)
{
    const uint8_t *p = f->b + 3;         /* the type, then the fields */
    uint32_t n = f->n - FRAME_EDGES;     /* the type and the fields */
    static const uint8_t least[] = {[T_HELLO] = 5, [T_GOODBYE] = 3, [T_ANSWER] = 6, [T_BUNDLE] = 4,
                                    [T_SLIDER_ROW] = 3, [T_PAGE_STATE] = 3, [T_KEYS_SOUND] = 3};
    uint32_t type = p[0];
    if (type >= sizeof least || !least[type]) {
        counters[C_SKIPPED]++;           /* a newer Library's, or a frame towards the page */
        return;
    }
    if (n < least[type]) {
        counters[C_DAMAGED]++;           /* shorter than its fixed fields */
        return;
    }
    switch (type) {
    case T_HELLO:
        hello(p[1], p[2], get14(p + 3));
        break;
    case T_GOODBYE:
        if (session && get14(p + 1) == session)
            session_end();
        else
            counters[C_REFUSED]++;
        break;
    case T_ANSWER:
        answer(get14(p + 1), p[3], get14(p + 4), time_at(f->clock));
        break;
    default:                             /* the pattern's frames: acted on from stage 1's notes on */
        if (!session || get14(p + 1) != session)
            counters[C_REFUSED]++;
        break;
    }
}

static int status_due(void)
{
    uint32_t k;
    for (k = 0; k < COUNTERS; k++)
        if (counters[k] != status_sent[k])
            return plat_ms() - status_ms >= STATUS_MS;
    return 0;
}

/* main loop, every pass */
static void link_poll(void)
{
    uint32_t now = plat_ms(), usb = plat_usb_session(), d = rx_damaged, full = rx_full;
    time_update();
    if (usb != usb_seen) {
        usb_seen = usb;                  /* a new connection, or none: the page is gone */
        session_end();
    }
    counters[C_DAMAGED] += d - damaged_seen, damaged_seen = d;
    counters[C_FULL] += full - full_seen, full_seen = full;
    while (frames_out != frames_in) {
        PUBLISH();
        act(&waiting[frames_out % FRAMES_WAITING]);
        frames_out++;
    }
    if (session && now - answered_ms >= GONE_MS)
        session_end();
    if (usb && now - asked_ms >= QUESTION_MS)
        ask(T_QUESTION, session);
    if (usb && status_due())
        status();                        /* (also with no page in control: the refused ones) */
}

static void link_init(void) { firmware_version(); }

/* --------------------------------------------------------- plain MIDI out --- */
#ifdef PLAT_HOST
/* What the simulator cannot show: its --serve prints SysEx, not plain MIDI. "expect plain_out" prints what went out
 * since the last time, a line "mi B0 B1 B2" each, then "ok". */
static uint32_t plain_kept[256], plain_n;
int app_host_cmd(const char *cmd, const char *a, const char *b, const char *c, const char *d)
{
    uint32_t i;
    (void)b, (void)c, (void)d;
    if (strcmp(cmd, "expect") || strcmp(a, "plain_out"))
        return 0;
    for (i = 0; i < plain_n; i++)
        printf("mi %02X %02X %02X\n", plain_kept[i] >> 8 & 0xFFu, plain_kept[i] >> 16 & 0xFFu, plain_kept[i] >> 24 & 0xFFu);
    printf("ok\n");
    plain_n = 0;
    return 1;
}
#endif

static void plain_out(uint32_t status, uint32_t d1, uint32_t d2)   /* a channel message to the computer */
{
    uint32_t pkt = status >> 4 | status << 8 | d1 << 16 | d2 << 24;   /* a USB-MIDI packet, cable 0 */
    plat_midi_send(pkt, TO_USB);
#ifdef PLAT_HOST
    if (plain_n < sizeof plain_kept / sizeof plain_kept[0])
        plain_kept[plain_n++] = pkt;
#endif
}

/* the keys that went down or up, on channel 16: the page learns of them, no pattern receives them */
static void keys_out(uint32_t keys, uint32_t before, uint32_t lowest)
{
    uint32_t k, changed = keys ^ before;
    for (k = 0; k < NKEYS; k++)
        if (changed >> k & 1u)
            plain_out(keys >> k & 1u ? 0x9Fu : 0x8Fu, lowest + k, keys >> k & 1u ? 64u : 0u);
}
