/* SPDX-License-Identifier: GPL-3.0-or-later */
/* fm1-base's own answer to "who are you?" (bsp/chip/ota.c, MPL-2.0, unmodified), for other-firmware.test.ts: its simulator leaves this part out. Reads SysEx frames in
 * hex, one a line, and writes the answers. A line "started" says that an update would have begun.
 *
 *   cc -DFELUCCA_ID='"FM-1_1400"' -I firmware/fm1-base/bsp/chip library/tests/identity.c */
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define OTA_FLASH_ID() 0xB36014u
#define FELUCCA_OTA_DRYRUN 1

static uint8_t frame[640];
static uint32_t frame_length, ms;

static int ota_wire_send(const uint8_t *p, uint32_t n)
{
    while (n--)
        printf("%02x", *p++);
    printf("\n");
    return 0;
}
static int ota_frame_get(const uint8_t **p, uint32_t *n)
{
    *p = frame, *n = frame_length;
    return frame_length != 0;
}
static void ota_frame_done(void) { frame_length = 0; }
static uint32_t ota_now_ms(void) { return ms += 100u; }
static void ota_idle(void) {}
static int ota_erase(uint32_t off) { (void)off; return 1; }
static int ota_prog(uint32_t off, const void *p, uint32_t n) { (void)off, (void)p, (void)n; return 1; }
static int ota_fread(uint32_t off, void *p, uint32_t n) { (void)off, (void)p, (void)n; return 1; }
static void ota_show(uint32_t step, int32_t code) { (void)step, (void)code; }
static void ota_commit(const uint8_t *parm) { (void)parm; }

#include "ota.c"

int main(void)
{
    char line[2048];
    while (fgets(line, sizeof line, stdin)) {
        uint32_t n = 0;
        unsigned b;
        const char *at = line;
        for (; sscanf(at, "%2x", &b) == 1 && n < sizeof frame; at += 2)
            frame[n++] = (uint8_t)b;
        if (n == 6u && !memcmp(frame, "\xF0\x22\x24\x35\x7F\xF7", 6))
            printf("started\n");
        else if (n > 2u) {               /* the platform keeps what is between F0 and F7 */
            memmove(frame, frame + 1, n - 2u);
            frame_length = n - 2u;
            ota_service();
        }
        fflush(stdout);
    }
    return 0;
}
