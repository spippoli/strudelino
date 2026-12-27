/* SPDX-License-Identifier: GPL-3.0-or-later */
/* The Device's half of protocol/protocol.md, as far as stage 1 needs it: hello, welcome, the question every second and
 * its answer, goodbye, status, bundles of timed notes and the release. Our SysEx frames are
 * read in the USB interrupt (app_sysex_byte), checked whole and queued with the moment they arrived; the main loop acts
 * on them (link_poll) and leaves the notes in the waiting room (notes.c). Included by app.c. */
#include "controls.c"

#define LINK_MAJOR 0u
#define LINK_MINOR 1u
#define FRAME_MAX 240u                   /* F0 .. F7 */
#define FRAME_EDGES 5u                   /* F0 7D 55 before the type, check F7 after the fields */
#define FRAMES_WAITING 16u               /* read in the interrupt, not yet acted on: the main loop takes them each pass. A pass that
                                          * draws takes up to 87 ms, in which a page sends 9, and some of them together */
#define QUESTION_MS 1000u
#define GONE_MS 5000u                    /* a session without any answer for this long has ended */
#define STATUS_MS 500u                   /* at most two a second */
#define NONE 16383u                      /* a 14-bit field without a value */
#define TICKS_28 0x0FFFFFFFu             /* Device time: 28 bits of 0.25 ms */
#define CLOCK_PER_TICK (PLAT_TICKS_PER_US * 250u)   /* clock24 counts in one Device tick */
#define ENCODERS 7u
#define TICKS_14 16383u                  /* the low 14 bits of Device time, which timed records carry */
#define LATE_TICKS 400u                  /* a timed record late by up to 100 ms plays at once; later, it is dropped */
#define PUBLISH() __asm__ volatile("" ::: "memory")   /* the frame is whole before the main loop sees it counted */

enum { T_HELLO = 0x01, T_GOODBYE = 0x02, T_ANSWER = 0x03, T_BUNDLE = 0x10, T_SLIDER_ROW = 0x20, T_PAGE_STATE = 0x21,
       T_KEYS_SOUND = 0x22, T_WELCOME = 0x41, T_QUESTION = 0x42, T_STATUS = 0x43 };
enum { C_DAMAGED, C_LOST, C_LATE, C_TOO_LATE, C_FULL, C_REFUSED, C_SKIPPED, C_DROPPED_VOICES, C_LATE_BLOCKS, C_QUEUED, COUNTERS };
enum { MISMATCH_NONE, MISMATCH_UPDATE_FIRMWARE, MISMATCH_UPDATE_LIBRARY };
enum { R_NOTE = 0x01, R_DUCK = 0x02, R_SETTINGS = 0x03, R_KNOB = 0x04, R_RELEASE = 0x05 };

/* notes.c's, after this file */
static int notes_wait(uint32_t clock, int at_once, uint32_t part, uint8_t wave, float pitch, float duration,
                      const struct carried *r, uint32_t key);
static void keys_hear(uint32_t part, uint8_t wave, const struct carried *r);   /* keys.c's, */
static void keys_follow(uint32_t binding, uint32_t control, uint32_t value), keys_set(const struct carried *r), keys_update(void);   /* as these */
static void keys_forget(void), knobs_forget(void), own_update(void), stock_update(void);   /* and those of knobs.c, alone.c and stock.c */
static int settings_wait(uint32_t clock, int at_once, const struct controls *c);
static int duck_wait(uint32_t clock, int at_once, uint32_t orbit, float attack, float depth);
static void notes_release(void);
static int row_read(const uint8_t *p, const uint8_t *end);   /* screen.c's */
static int page_read(const uint8_t *p, const uint8_t *end);  /* lights.c's */
static int keys_read(const uint8_t *p, const uint8_t *end);  /* keys.c's */
static void knob_moves(uint32_t binding, uint32_t control, uint32_t value), knobs_update(void);   /* knobs.c's */
static uint32_t cores_working(void);     /* cores.c's */
static uint32_t voices_dropped(void), late_blocks(void);   /* late.c's */
#if BENCH
static int bench_frame(const uint8_t *p, uint32_t n);      /* bench.c's */
#else
#define bench_frame(p, n) 0
#endif
#ifdef PLAT_HOST
static int notes_host_cmd(const char *what, const char *value, const char *more);
static void note_read(uint32_t part, uint32_t time, uint32_t sound, uint32_t pitch, uint32_t duration,
                      const uint8_t *controls, uint32_t n);
#else
#define note_read(part, time, sound, pitch, duration, controls, n) ((void)0)
#endif

/* ------------------------------------------------------------ Device time --- */
#ifdef PLAT_HOST
/* the simulator's own time, which scripts and tests drive, and not the computer's that its plat_ticks24 reads */
static uint32_t clock24(void) { return plat_ms() * (PLAT_TICKS_PER_US * 1000u); }
#else
#define clock24 plat_ticks24
#endif
#ifdef PLAT_HOST
/* plat_ms stands still during a pass of the simulator's main loop. On the FM-1 the timer interrupt moves it at any
 * moment: pass_ms does it here, a number of ms for each frame acted on. */
static uint32_t pass_ms, passed_ms, pass_every;
static uint32_t link_ms(void)            /* (never back, when more passed than the simulator's next step) */
{
    static uint32_t last;
    if ((int32_t)(plat_ms() + passed_ms - last) > 0)
        last = plat_ms() + passed_ms;
    return last;
}
#define PASS_BEGINS() (passed_ms = 0)
#define FRAME_TAKES_TIME() (passed_ms += pass_ms)
#else
#define link_ms plat_ms
#define PASS_BEGINS() ((void)0)
#define FRAME_TAKES_TIME() ((void)0)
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
#ifdef PLAT_HOST
static uint32_t frames_most;             /* the most that waited at once, for `expect fullest` */
#endif
static uint32_t queued;                  /* frames of ours that reached the platform's queue (from_queue) */
static uint8_t rx[FRAME_MAX];
static uint32_t rx_n;
static enum { RX_IDLE, RX_HEAD, RX_OURS } rx_state;
#ifdef PLAT_HOST
static uint8_t rx_whole;                 /* a frame went through app_sysex_byte to its F7 (see app_sysex) */
#endif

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
                plat_sysex_take();       /* (in the platform's queue it would take the place of the update's) */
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
#ifdef PLAT_HOST
    if (frames_in - frames_out + 1u > frames_most)
        frames_most = frames_in - frames_out + 1u;
#endif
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

/* A frame of ours that the platform queued instead of leaving it to the interrupt, between F0 and F7: dropped, and
 * counted as *queued*. Never on the FM-1, where plat_sysex_take() leaves it out (bench/frames.py checks it). */
static int ours(const uint8_t *p, uint32_t n) { return n >= 2u && p[0] == 0x7Du && p[1] == 0x55u; }

static int from_queue(const uint8_t *p, uint32_t n)
{
    if (!ours(p, n))
        return 0;
    queued++;
    return 1;
}

#ifdef PLAT_HOST
static void log_line_send(const char *t)
{
    uint8_t f[96] = {0xF0u, 0x7Du, 0x4Cu, 0x47u};
    uint32_t n = 4;
    while (*t && n < sizeof f - 1u)
        f[n++] = (uint8_t)*t++;
    f[n++] = 0xF7u;
    (void)plat_sysex_send(f, n);
}
#endif

/* Frames the platform does not take, whole, in the main loop. Ours never come here on the FM-1 (plat_sysex_take). */
int app_sysex(const uint8_t *p, uint32_t n)
{
    if (bench_frame(p, n))
        return 1;
#ifdef PLAT_HOST
    /* The simulator's --serve hands a frame over whole, only here and never byte by byte as the USB interrupt does: it
     * goes through app_sysex_byte now. A script's "sysex" does both, and once is enough. */
    uint32_t i, seen = rx_whole;
    rx_whole = 0;
    if (n == 3u && p[0] == 0x7Du && p[1] == 0x4Cu && p[2] == 0x47u) {
        app_log(log_line_send);          /* (fm1-base's readout, which only the FM-1 has: its bench scripts work here too) */
        log_line_send("end");
        return 1;
    }
    if (!ours(p, n))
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
    return from_queue(p, n);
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
static volatile uint8_t encoders[ENCODERS];   /* running counts, modulo 128, which the audio interrupt moves (front.c) */
static uint32_t session;                 /* the page in control, 0 for none */
static uint32_t usb_seen;                /* the USB connection that the session belongs to */
static uint32_t question;                /* the number of the last question */
static uint32_t asked_at;                /* Device time when it left */
static uint32_t asked_ms, answered_ms;   /* plat_ms of the last question, of the session's last answer */
static uint8_t answered, welcome_waits;  /* the last question has its answer; it was a welcome, whose answer brings the
                                          * next question at once */
static uint32_t roundtrip = NONE;        /* of the last question, for the next */
static uint32_t counters[COUNTERS], damaged_seen, full_seen, status_sent[COUNTERS], cores_sent, status_ms;
static uint8_t mismatch;                 /* the last hello's protocol: which side to update (screen.c) */
static volatile uint8_t plays_pressed, homes_pressed;   /* count the presses of PLAY and HOME: the audio interrupt's (front.c) */
static volatile uint8_t stock_releases, usb_unplugs;   /* the page's releases, and the USB connections: the main loop's, for stock.c */
static uint8_t plays_seen;
static uint32_t seq_next;                /* the seq the next bundle should have; NONE: the first after a welcome */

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
    asked_ms = link_ms();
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
    put(cores_sent = cores_working());
    put(COUNTERS);
    for (k = 0; k < COUNTERS; k++)
        put14(counters[k] & 16383u), status_sent[k] = counters[k];
    send();
    status_ms = link_ms();
}

static void hello(uint32_t major, uint32_t minor, uint32_t from)
{
    int compatible = major == LINK_MAJOR && (major > 0u || minor == LINK_MINOR);
    if (!from) {
        counters[C_REFUSED]++;           /* 0 is no page */
        return;
    }
    if (compatible) {
        static uint32_t last;
        if (from != last)
            knobs_forget();
        last = session = from;
        answered_ms = link_ms();
        mismatch = MISMATCH_NONE;
        seq_next = NONE;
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
    answered_ms = link_ms();             /* any answer keeps the session, also a late one */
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

/* Whether the records of a bundle hold together, before any is used: a damaged frame is dropped whole. `p` is the
 * first record, `n` the bytes to the check. */
static int records_whole(const uint8_t *p, uint32_t n)
{
    static const uint8_t fixed[] = {[R_NOTE] = 8, [R_DUCK] = 7, [R_SETTINGS] = 2, [R_KNOB] = 4, [R_RELEASE] = 0};
    static const uint8_t controls[sizeof fixed] = {[R_NOTE] = 1, [R_SETTINGS] = 1};
    uint32_t i = 0;
    while (i < n) {
        uint32_t kind, length;
        if (n - i < 3u)
            return 0;                    /* a record cut short */
        kind = p[i], length = get14(p + i + 1);
        i += 3u;
        if (length > n - i)
            return 0;                    /* running past the frame's end */
        if (kind < sizeof fixed && kind >= R_NOTE) {
            if (length < fixed[kind])
                return 0;                /* shorter than its fixed fields */
            if (controls[kind] && (length - fixed[kind]) % 3u)
                return 0;                /* controls are three bytes each */
        }
        i += length;
    }
    return 1;
}

/* When a timed record is due, whose time is `t`: its clock24, and whether that is just over (late, and counted). 0: long over. */
static int due_at(uint32_t t, uint32_t *clock, int *at_once)
{
    uint32_t d = (t - time_now) & TICKS_14;
    *at_once = d >= 8192u;
    if (*at_once && 16384u - d > LATE_TICKS) {
        counters[C_TOO_LATE]++;
        return 0;
    }
    counters[C_LATE] += (uint32_t)*at_once;
    *clock = time_clock + (*at_once ? 0u : d * CLOCK_PER_TICK);
    return 1;
}

/* A note record (section 7): into the waiting room, or dropped and counted. `p` is its payload. */
static void note(const uint8_t *p, uint32_t length)
{
    uint32_t part = p[0], t = get14(p + 1), sound = p[3], pitch = get14(p + 4), duration = get14(p + 6), clock;
    uint8_t wave = wave_for(sound);
    struct carried r;
    int at_once;
    counters[C_SKIPPED] += controls_read(&r, p + 8, length - 8u);
    note_read(part, t, sound, pitch, duration, p + 8, length - 8u);
    if (!wave || part > 4u || (part == 0u) != (wave >= W_BD)) {
        counters[C_SKIPPED]++;           /* a sound that this version does not know, or on a Part that does not play it */
        return;
    }
    if (due_at(t, &clock, &at_once) &&
        !notes_wait(clock, at_once, part, wave, from_kind(K_SMALL, pitch), from_kind(K_TIME, duration), &r, 0))
        counters[C_FULL]++;
    keys_hear(part, wave, &r);
}

/* Controls of the whole Device, those of `r` and only those, for a place in the waiting room. 0: there are none. */
static int settings_of(struct controls *c, const struct carried *r)
{
    int time = r->value[CTL_delaytime] != NO_VALUE, feedback = r->value[CTL_delayfeedback] != NO_VALUE;
    int size = r->value[CTL_roomsize] != NO_VALUE;
    controls_of(c, r);
    c->delayfeedback = feedback ? c->delayfeedback : UNSET;
    c->roomsize = size ? c->roomsize : UNSET;
    return time || feedback || size;
}

/* A settings record (section 7): the controls of the whole Device that it has, at its time. */
static void settings(const uint8_t *p, uint32_t length)
{
    struct carried r;
    struct controls c;
    uint32_t clock, k;
    int at_once;
    counters[C_SKIPPED] += controls_read(&r, p + 2, length - 2u);
    for (k = 1; k <= CTL_LAST; k++)      /* a note's */
        counters[C_SKIPPED] += r.value[k] != NO_VALUE && k != CTL_delaytime && k != CTL_delayfeedback && k != CTL_roomsize;
    if (settings_of(&c, &r) && due_at(get14(p), &clock, &at_once) && !settings_wait(clock, at_once, &c))
        counters[C_FULL]++;
    keys_set(&r);
}

/* A duck record (section 7): an orbit goes down at its time, and comes back. */
static void duck(const uint8_t *p)
{
    uint32_t clock;
    int at_once;
    if (due_at(get14(p), &clock, &at_once) &&
        !duck_wait(clock, at_once, p[2], from_kind(K_TIME, get14(p + 3)), from_kind(K_LEVEL, get14(p + 5))))
        counters[C_FULL]++;
}

/* A knob record (section 7). */
static void knob(const uint8_t *p)
{
    if (!p[1] || p[1] > CTL_LAST)
        counters[C_SKIPPED]++;           /* a newer Library's */
    else if (p[0] < NO_BINDING && control_moves[p[1]])
        knob_moves(p[0], p[1], get14(p + 2));
}

/* A bundle (section 7), already checked to come from the page in control. `p` is its type, `n` the bytes to the check. */
static void bundle(const uint8_t *p, uint32_t n)
{
    uint32_t seq = p[3], i;
    if (!records_whole(p + 4, n - 4u)) {
        counters[C_DAMAGED]++;
        return;
    }
    if (seq_next != NONE && ((seq - seq_next) & 127u) < 64u)
        counters[C_LOST] += (seq - seq_next) & 127u;   /* (further: one that came again, or out of order) */
    seq_next = (seq + 1u) & 127u;
    time_update();
    for (i = 4; i < n;) {
        uint32_t kind = p[i], length = get14(p + i + 1);
        const uint8_t *r = p + i + 3;
        i += 3u + length;
        switch (kind) {
        case R_NOTE:
            note(r, length);
            break;
        case R_RELEASE:
            notes_release();
            stock_releases++;
            break;
        case R_KNOB:
            knob(r);
            break;
        case R_SETTINGS:
            settings(r, length);
            break;
        case R_DUCK:
            duck(r);
            break;
        default:
            counters[C_SKIPPED]++;
            break;
        }
    }
}

static void act(const struct frame *f)
{
    const uint8_t *p = f->b + 3;         /* the type, then the fields */
    uint32_t n = f->n - FRAME_EDGES;     /* the type and the fields */
    static const uint8_t least[] = {[T_HELLO] = 5, [T_GOODBYE] = 3, [T_ANSWER] = 6, [T_BUNDLE] = 4,
                                    [T_SLIDER_ROW] = 3, [T_PAGE_STATE] = 3, [T_KEYS_SOUND] = 4};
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
    default:
        if (!session || get14(p + 1) != session)
            counters[C_REFUSED]++;
        else if (type == T_BUNDLE)
            bundle(p, n);
        else if (type == T_SLIDER_ROW)
            counters[C_DAMAGED] += (uint32_t)!row_read(p + 3, p + n);
        else if (type == T_PAGE_STATE)
            counters[C_DAMAGED] += (uint32_t)!page_read(p + 3, p + n);
        else if (type == T_KEYS_SOUND)
            counters[C_DAMAGED] += (uint32_t)!keys_read(p + 3, p + n);
        break;
    }
}

static int status_due(void)
{
    uint32_t k, news = cores_sent != cores_working();
    for (k = 0; k < COUNTERS; k++)
        news |= counters[k] != status_sent[k];
    return news && link_ms() - status_ms >= STATUS_MS;
}

#ifdef PLAT_HOST
static int usb_idle;                     /* the simulator's own cable ends plat_usb_session at once: this one goes as on the FM-1 */
#else
#define usb_idle 0
#endif

/* A number for each connection to a computer, 0 for none. On the FM-1 plat_usb_session stays the same when the cable is pulled, until it is
 * back: that the bus is idle says it, about 100 ms later. It is idle too while the computer sleeps. */
static uint32_t usb_connection(void) { return plat_usb_alive() && !usb_idle ? plat_usb_session() : 0u; }

/* main loop, every pass */
static void link_poll(void)
{
    uint32_t now, usb = usb_connection(), d = rx_damaged, full = rx_full;
    PASS_BEGINS();
    time_update();
    if (usb != usb_seen) {
        usb_seen = usb;                  /* a new connection, or none: the page is gone, */
        usb_unplugs++;                   /* and who sent plain notes too */
        session_end();
        mismatch = MISMATCH_NONE;
    }
    counters[C_DAMAGED] += d - damaged_seen, damaged_seen = d;
    counters[C_FULL] += full - full_seen, full_seen = full;
    counters[C_QUEUED] = queued;
    counters[C_DROPPED_VOICES] = voices_dropped();
    counters[C_LATE_BLOCKS] = late_blocks();
    while (frames_out != frames_in) {
        PUBLISH();
        FRAME_TAKES_TIME();
        act(&waiting[frames_out % FRAMES_WAITING]);
        frames_out++;
    }
    knobs_update();
    keys_update();
    own_update();
    stock_update();
    if (plays_seen != plays_pressed) {
        plays_seen = plays_pressed;
        if (!session)
            notes_release();             /* (with a page, it stops there, and the page sends the release. For stock.c any press is one) */
    }
    now = link_ms();                     /* (after the frames: a time set by one is never later than now) */
    if (session && now - answered_ms >= GONE_MS) {
        session_end();
        if (usb)
            ask(T_QUESTION, session);    /* (at once: what the hands do from now on is not for that page, if it only slept) */
    }
    if (usb && now - asked_ms >= QUESTION_MS)
        ask(T_QUESTION, session);
    if (usb && status_due())
        status();                        /* (also with no page in control: the refused ones) */
}

static void link_init(void) { firmware_version(); }

/* --------------------------------------------------------- plain MIDI out --- */
#ifdef PLAT_HOST
static uint32_t plain_kept[256], plain_n;
static char notes_kept[64][512];
static uint32_t notes_n;
static int record_start(const char *path, int bytes, int usb);
static void record_stop(void);
static int screen_host_cmd(const char *what), lights_host_cmd(const char *what), keys_host_cmd(const char *what);

static void note_read(uint32_t part, uint32_t time, uint32_t sound, uint32_t pitch, uint32_t duration,
                      const uint8_t *controls, uint32_t n)
{
    char *line;
    uint32_t k;
    int end;
    if (notes_n >= sizeof notes_kept / sizeof notes_kept[0])
        return;
    line = notes_kept[notes_n++];
    end = snprintf(line, sizeof notes_kept[0], "note %u %u %u %.6g %.6g", part, time, sound,
                   (double)from_kind(K_SMALL, pitch), (double)from_kind(K_TIME, duration));
    for (k = 0; k + 3u <= n && end < (int)sizeof notes_kept[0]; k += 3u)
        if (controls[k] && controls[k] <= CTL_LAST)
            end += snprintf(line + end, sizeof notes_kept[0] - (size_t)end, " %u=%.6g", controls[k],
                            (double)from_kind(control_kind[controls[k]], get14(controls + k + 1)));
}

/* What the simulator cannot show or do, as commands of a script or, in its --serve mode, as "expect WHAT [VALUE]":
 *   plain_out          the plain MIDI that went out since the last time, a line "mi B0 B1 B2" each, then "ok": its
 *                      --serve prints SysEx, not plain MIDI
 *   notes_read         the note records read since the last time: a line "note part time sound pitch duration" each,
 *                      then "id=value" for each control the note carries, played or not, in its unit, then "ok"
 *   usb_idle 0|1       1: the cable out as the FM-1 sees it, the bus idle and plat_usb_session as it was. 0: in again, then "ok"
 *   device_time TICKS  Device time from now on, as if the Device had been on that long, then "ok"
 *   record FILE        what the app plays into FILE (notes.c), "record stop" to end it, then "ok"
 *   record24 FILE      the same with the app's own 24 bits, for measurements
 *   record_usb FILE    what a computer records over USB
 *   stereo 0|1         supersaws in mono, as with one working core, or in stereo, as with two, then "ok"
 *   cores 1|2          one core from now on, as if the second had failed between two blocks, or both again, then "ok"
 *   core2 WHAT         the second core's next jobs, then "ok". "later": they run after the first core's share, and not before it
 *                      as at the start. "fault N": it stops at the Nth of its straight lines and steps. "misread": it refuses the
 *                      next, "misread_fuzz" the next with fuzzes, "misread_last" with what comes last
 *   cores_now          "cores 1" or "cores 2", then "ok"
 *   core2_failed       "failed FRAME voices|fuzzes|last": the first frame of the block in which the second core failed,
 *                      in the recording, and at what, then "ok"
 *   costs              the table of costs.c, a line "cost NAME HUNDREDTHS MEASURED|ESTIMATED" each, then "ok"
 *   ceiling HUNDREDTHS the budget's ceiling from now on, then "ok": high, to hear a sound that takes nobody's voice
 *   load               "load MOST CEILING FIRST SECOND BLOCK": the most that a frame has cost a core since the last time, the
 *                      ceiling, the most of each core, and of a whole block, in hundredths, then "ok"
 *   slow PERCENT       from now on the work takes that many percent of what costs.c says, then "ok": 100 at the start
 *   stall HUNDREDTHS   from now on an interrupt takes that much of a block's time after each core's first voice, then "ok"
 *   guard 0            no voice is dropped to be in time from now on, then "ok". 1: again, as at the start
 *   work               "work WORST LATE DROPPED": the longest block since the last time, in hundredths of a percent of its time,
 *                      and the late blocks and dropped voices since the start, then "ok"
 *   fullest            "fullest room N of 64 frames N of 16": the most timed records, and frames, that ever waited at once, one more
 *                      than there is room for if some were left out, then "ok"
 *   starts             "starts N": the most notes that came in in one block, since the last time, then "ok"
 *   pace               "pace FIRST SECOND": how slow each core thinks it is, 1 as costs.c says, then "ok"
 *   load_log           app_log's lines, as the FM-1 sends them, then "ok"
 *   taken              the voices taken since the last time, a line "taken PART PITCH LEVEL released|held" each, then "ok"
 *   take quietest|oldest   which released voice a note takes first, then "ok"
 *   pass_ms MS         from now on, MS pass each time the main loop acts on a frame of ours, as when the FM-1's timer
 *                      interrupt comes in the middle of a pass, then "ok". 0, as at the start: none
 *   pass_every MS      from now on the main loop comes round every MS only, as when the screen keeps it that long, then "ok".
 *                      0, as at the start: always
 *   rows               what the screen holds: "screen WHICH group N/OF", then for each row "row K KIND|NAME|BLOCK|VALUE|POSITION",
 *                      KIND "slider", "sound" for SOUND ONLY or "empty", with " lit" while its knob turns, then "ok"
 *   drawn              "drawn AREAS PIXELS": what was sent to the screen since the last time, then "ok"
 *   canvas             fails if a drawing since the start was taller than the canvas, else "ok"
 *   lights             "lights" and those that are lit: PLAY-green, PLAY-red, SAVE, FX, or FX-dim; then "ok"
 *   key_lights         "key_lights" and the numbers of the keys that are lit, or as 7-dim; then "ok"
 *   keys               what the keys play, as the screen names it: "keys Part 1, supersaw", then "ok"
 *   panic              app_panic, as before an update writes the flash, then "ok"
 *   queue HEX          a frame, F0 to F7 in hex without spaces, as the platform's own SysEx queue would hand it to the
 *                      app on the FM-1 (from_queue), then "ok" */
int app_host_cmd(const char *cmd, const char *a, const char *b, const char *c, const char *d)
{
    uint32_t i;
    const char *what = cmd, *value = a;
    const char *more = b;
    (void)d;
    if (!strcmp(cmd, "expect"))
        what = a, value = b, more = c;
    if (!strcmp(what, "plain_out")) {
        for (i = 0; i < plain_n; i++)
            printf("mi %02X %02X %02X\n", plain_kept[i] >> 8 & 0xFFu, plain_kept[i] >> 16 & 0xFFu,
                   plain_kept[i] >> 24 & 0xFFu);
        plain_n = 0;
    } else if (!strcmp(what, "notes_read")) {
        for (i = 0; i < notes_n; i++)
            printf("%s\n", notes_kept[i]);
        notes_n = 0;
    } else if (!strcmp(what, "device_time")) {
        time_update();
        time_now = (uint32_t)strtoul(value, 0, 10) & TICKS_28;
    } else if (!strcmp(what, "usb_idle")) {
        usb_idle = value[0] == '1';
    } else if (!strcmp(what, "stereo")) {
        supersaws_wide = value[0] == '1';
    } else if (!strcmp(what, "pass_ms")) {
        pass_ms = (uint32_t)strtoul(value, 0, 10);
    } else if (!strcmp(what, "pass_every")) {
        pass_every = (uint32_t)strtoul(value, 0, 10);
    } else if (!strcmp(what, "canvas")) {
        if (cv_cuts) {
            printf("FAIL canvas: %u drawings taller than its %u rows\n", cv_cuts, CV_MAX / 240u);
            return 1;
        }
    } else if (!strcmp(what, "panic")) {
        app_panic();
    } else if (!strcmp(what, "queue")) {
        uint8_t f[FRAME_MAX];
        uint32_t n = 0;
        unsigned x;
        while (n < FRAME_MAX && sscanf(value + 2u * n, "%2x", &x) == 1)
            f[n++] = (uint8_t)x;
        if (n < 2u || f[0] != 0xF0u || f[n - 1u] != 0xF7u || !from_queue(f + 1, n - 2u)) {
            printf("FAIL queue: not a frame of ours: %s\n", value);
            return 1;
        }
    } else if (!strcmp(what, "record") || !strcmp(what, "record24") || !strcmp(what, "record_usb")) {
        if (!strcmp(value, "stop"))
            record_stop();
        else if (!record_start(value, what[6] == '2' ? 3 : 2, what[6] == '_')) {
            printf("FAIL record: cannot write %s\n", value);
            return 1;
        }
    } else if (!screen_host_cmd(what) && !lights_host_cmd(what) && !keys_host_cmd(what) && !notes_host_cmd(what, value, more))
        return 0;
    printf("ok\n");
    return 1;
}
#endif

static void plain_out(uint32_t status, uint32_t d1, uint32_t d2)   /* a channel message to the computer: any context */
{
    uint32_t pkt = status >> 4 | status << 8 | d1 << 16 | d2 << 24;   /* a USB-MIDI packet, cable 0 */
    plat_midi_send(pkt, TO_USB);
#ifdef PLAT_HOST
    if (plain_n < sizeof plain_kept / sizeof plain_kept[0])
        plain_kept[plain_n++] = pkt;
#endif
}
