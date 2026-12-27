/* SPDX-License-Identifier: AGPL-3.0-or-later AND MPL-2.0 */
/* A running FM-1 as an installer sees it: fm1-base's own update code (bsp/chip/ota.c, MPL-2.0, unmodified) on a pipe, with a file for its flash. It is
 * the first half of an install, that puts the package's update loader in the flash. The second half is that loader: fm1-base's bsp/tests/ldr_pipe.c, on
 * the same file.
 *
 *   cc -DFELUCCA_ID='"FM-1_600"' -I firmware/fm1-base/bsp/chip site/tests/fm1.c -o fm1
 *   fm1 FLASH [plain]    SysEx on stdin and stdout. It ends with 10 when it would start again into the loader, with 3 when stdin ends.
 *                        plain: only the first of the two questions about the identity is answered, as M-VAVE's firmware does */
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/select.h>
#include <time.h>
#include <unistd.h>

#define FLASH 0x100000u
#define FELUCCA_OTA_DRYRUN 0

static uint8_t *flash, in[8192], frame[8192];
static uint32_t in_length, frame_length, upgrade, ended, plain;

static void poll(void)
{
    uint8_t b[4096];
    struct timeval now = {0, 0};
    fd_set set;
    ssize_t n, i;
    FD_ZERO(&set);
    FD_SET(0, &set);
    if (ended || select(1, &set, 0, 0, &now) <= 0)
        return;
    n = read(0, b, sizeof b);
    if (n <= 0) {
        ended = 1;
        return;
    }
    for (i = 0; i < n; i++) {
        if (b[i] == 0xF0)
            in_length = 0;
        if (in_length < sizeof in)
            in[in_length++] = b[i];
        if (b[i] != 0xF7 || in[0] != 0xF0)
            continue;
        if (in_length == 6u && !memcmp(in, "\xF0\x22\x24\x35\x7F", 5))
            upgrade = 1;
        else if (!frame_length && in_length > 2u && !(plain && in_length == 12u)) {
            memcpy(frame, in + 1, in_length - 2u);
            frame_length = in_length - 2u;
        }
        in_length = 0;
    }
}

static int ota_wire_send(const uint8_t *p, uint32_t n)
{
    fwrite(p, 1, n, stdout);
    return fflush(stdout);
}
static int ota_frame_get(const uint8_t **p, uint32_t *n)
{
    poll();
    *p = frame, *n = frame_length;
    return frame_length != 0;
}
static void ota_frame_done(void) { frame_length = 0; }
static uint32_t ota_now_ms(void)
{
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint32_t)(t.tv_sec * 1000 + t.tv_nsec / 1000000);
}
static void ota_idle(void)
{
    if (ended)
        exit(3);
    usleep(100);
}
/* only where the update may write: anything else is a fault of the test */
static int ota_erase(uint32_t at)
{
    if (at < 0xE0000u || at >= 0xE5000u)
        exit(4);
    memset(flash + at, 0xFF, 0x1000);
    return 0;
}
static int ota_prog(uint32_t at, const void *p, uint32_t n)
{
    const uint8_t *from = p;
    if (at < 0xE0000u || at + n > 0xE5000u)
        exit(4);
    while (n--)
        flash[at++] &= *from++;
    return 0;
}
static int ota_fread(uint32_t at, void *p, uint32_t n) { memcpy(p, flash + at, n); return 0; }
static void ota_show(uint32_t step, int32_t code) { fprintf(stderr, "step %u %d\n", (unsigned)step, (int)code); }
static void ota_commit(const uint8_t *record) { (void)record; exit(10); }

#include "ota.c"

int main(int argc, char **argv)
{
    int fd;
    if (argc < 2 || (fd = open(argv[1], O_RDWR)) < 0)
        return 2;
    flash = mmap(0, FLASH, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
    if (flash == MAP_FAILED)
        return 2;
    plain = argc > 2;
    for (;;) {
        ota_service();
        if (upgrade) {
            upgrade = 0;
            ota_session();          /* comes back only when nothing was committed */
        }
        if (ended)
            return 3;
        usleep(200);
    }
}
