#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Whether the flash of an FM-1 holds the whole firmware of a package: compares a full backup with it, sector by sector. It reads two files, not the FM-1.

  m-flasher backup ~/fm1-backups
  firmware/fm1-base/.venv/bin/python bench/flash.py ~/fm1-backups/BACKUP.bin PACKAGE.fwsc

It ends with 1 if a sector of the firmware is another one. What M-VAVE's firmware saves for itself is after its end, and is not compared.
"""
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "firmware" / "fm1-base" / "tools")]
from fm1_install import logical_image, product_of  # noqa: E402
from fm1pkg_make import crc16, enc, sfc  # noqa: E402

FIRST, SECTOR = 0x4000, 0x1000
STAGED = 0xE0000        # an update that waits: its loader's head is here
KEY = 0x980F


def flash_image(raw):
    """The flash image in a package. (tools/check_package.py is stricter: it also reads the parts that only M-VAVE's packages have.)"""
    image = logical_image(raw)
    head = bytearray(image[:0x40])
    enc(head, 0, 0x40)
    for i in range(struct.unpack_from("<H", head, 8)[0]):
        entry = bytearray(image[0x40 + i * 0x50:0x90 + i * 0x50])
        enc(entry, 0, 0x50)
        kind, _, crc, _, offset, length = struct.unpack_from("<HHHHII", entry)
        if kind == 0:
            data = image[offset:offset + length]
            if crc16(data) != crc:
                raise SystemExit("the package is damaged")
            return data
    raise SystemExit("the package has no firmware")


def end_of(flash):
    """Where the firmware ends, by its own head."""
    head = bytearray(flash[FIRST:FIRST + 32])
    sfc(head, 0, 32, 0, KEY)
    if crc16(head[2:]) != struct.unpack_from("<H", head)[0]:
        raise SystemExit("the package's firmware has no head for this chip")
    return FIRST + struct.unpack_from("<I", head, 8)[0]


def compare(backup, raw):
    """(the end of the firmware, the sectors that differ)"""
    flash = flash_image(raw)
    end = end_of(flash)
    return end, [at for at in range(FIRST, end, SECTOR) if backup[at:min(at + SECTOR, end)] != flash[at:min(at + SECTOR, end)]]


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    backup, raw = (Path(p).read_bytes() for p in sys.argv[1:])
    if len(backup) != 0x100000:
        raise SystemExit("a full backup has 1 MiB")
    end, wrong = compare(backup, raw)
    name = product_of(raw)
    if wrong:
        print(f"FAIL  {len(wrong)} sectors are not those of {name}: {', '.join(hex(at) for at in wrong[:12])}{' …' if len(wrong) > 12 else ''}")
        raise SystemExit(1)
    print(f"ok    all of {name} is there, from {FIRST:#x} to {end:#x}")
    if name.startswith("FM-1_5466") and backup[STAGED] != 0xFF:
        print("note  an update waits to be finished")


if __name__ == "__main__":
    main()
