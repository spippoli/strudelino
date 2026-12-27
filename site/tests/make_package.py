#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A package as if it were another version, for the tests: the same files with another identity, and CHANGED sectors of 4 KiB of its firmware different.
As M-VAVE's (FM-1_0NN) it also brings a loader that is not fm1-base's, by its mark: the page and the FM-1 tell the two apart.

  make_package.py PACKAGE.fwsc IDENTITY CHANGED OUT
"""
import re
import struct
import sys
from pathlib import Path

FIRMWARE = Path(__file__).resolve().parents[2] / "firmware"
sys.path[:0] = [str(FIRMWARE / "tools"), str(FIRMWARE / "fm1-base" / "tools")]
from check_package import FLASH, LOADER, files  # noqa: E402
from fm1pkg_make import crc16, ufw  # noqa: E402

package, identity, changed, out = Path(sys.argv[1]), sys.argv[2], int(sys.argv[3]), Path(sys.argv[4])
found = files(package.read_bytes())
flash = bytearray(found[FLASH])
for k in range(changed):                         # (from the second sector: the first has the head that the loader checks)
    flash[0x5000 + k * 0x1000] ^= 0xFF
loader = bytearray(found[LOADER])
if re.fullmatch(r"FM-1_0\d\d", identity):
    loader = loader.replace(b"FELUCCA-LOADER-1", b"NOT-FELUCCAS-ONE")
    struct.pack_into("<H", loader, 2, crc16(loader[0x20:]))
    struct.pack_into("<H", loader, 0, crc16(loader[2:0x20]))
out.write_bytes(ufw(bytes(flash), bytes(loader), identity))
