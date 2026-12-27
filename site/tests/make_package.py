#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
"""A package as if it were another version, for the tests: the same files with another identity, and CHANGED sectors of 4 KiB of its firmware different.

  make_package.py PACKAGE.fwsc IDENTITY CHANGED OUT
"""
import sys
from pathlib import Path

FIRMWARE = Path(__file__).resolve().parents[2] / "firmware"
sys.path[:0] = [str(FIRMWARE / "tools"), str(FIRMWARE / "fm1-base" / "tools")]
from check_package import FLASH, LOADER, files  # noqa: E402
from fm1pkg_make import ufw  # noqa: E402

package, identity, changed, out = Path(sys.argv[1]), sys.argv[2], int(sys.argv[3]), Path(sys.argv[4])
found = files(package.read_bytes())
flash = bytearray(found[FLASH])
for k in range(changed):                         # (from the second sector: the first has the head that the loader checks)
    flash[0x5000 + k * 0x1000] ^= 0xFF
out.write_bytes(ufw(bytes(flash), found[LOADER], identity))
