#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check that an FM-1 package is ours and contains the update loader.

  check_package.py PACKAGE.fwsc LOADER

LOADER is the update loader the build made (build/loader/ota.bin): the package must carry that exact file. An FM-1
running a package without it could not be updated over USB. fm1-base's build already stops when RAM or flash limits are
exceeded, but does not read back the package it wrote.
"""
import re
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "fm1-base" / "tools"))
from fm1_install import InstallError, logical_image, product_of  # noqa: E402
from fm1pkg_make import crc16, enc  # noqa: E402

IDENTITY = re.compile(r"FM-1_5466(00|\d{6})")   # development, or a release's XXYYZZ; on purpose not read from fm1.toml
HEADER, ENTRY = 0x40, 0x50
FLASH, LOADER = 0, 100                          # entry types, as fm1pkg_make.ufw writes them


def files(raw):
    """The files in a package, {type: bytes}. Raises ValueError if it is damaged."""
    image = logical_image(raw)
    head = bytearray(image[:HEADER])
    enc(head, 0, HEADER)
    head_crc, list_crc, size, count = struct.unpack_from("<HHIH", head)
    listing = image[HEADER:HEADER + count * ENTRY]
    if head_crc != crc16(head[2:]) or list_crc != crc16(listing) or size != len(image):
        raise ValueError("damaged package header")
    found = {}
    for i in range(count):
        e = bytearray(listing[i * ENTRY:(i + 1) * ENTRY])
        enc(e, 0, ENTRY)
        kind, _, crc, _, offset, length = struct.unpack_from("<HHHHII", e)
        data = image[offset:offset + length]
        if len(data) != length or crc16(data) != crc:
            raise ValueError(f"damaged file of type {kind}")
        found[kind] = data
    return found


def problems(raw, loader):
    """What is wrong with a package, as a list of sentences. Empty if it is good."""
    try:
        identity = product_of(raw)
    except InstallError as e:
        return [str(e)]
    wrong = [] if IDENTITY.fullmatch(identity) else [f"identity {identity} is not ours"]
    try:
        found = files(raw)
    except ValueError as e:
        return [*wrong, str(e)]
    if not found.get(FLASH):
        wrong.append("no firmware in the package")
    if not found.get(LOADER):
        wrong.append("no update loader in the package")
    elif found[LOADER] != loader:
        wrong.append("the update loader in the package is not the one that was built")
    return wrong


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    raw = Path(sys.argv[1]).read_bytes()
    wrong = problems(raw, Path(sys.argv[2]).read_bytes())
    for w in wrong:
        print(f"FAIL  {w}")
    if wrong:
        raise SystemExit(1)
    print(f"ok    {sys.argv[1]}: {product_of(raw)}, update loader included")


if __name__ == "__main__":
    main()
