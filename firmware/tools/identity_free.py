#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Is FM-1_5466 still ours alone? Reads The Firmware Hub's catalogue, of what is listed and what is reserved. Needs the network. To be run before
the first release (firmware/RELEASING.md)."""
import json
import re
import urllib.request

CATALOGUE = "https://thefirmwarehub.com/catalog.json"
OURS = "FM-1_5466"
# identities of versions, from the lowest to the highest. Not that of development, FM-1_546600: many entries have the catch-all FM-1_\d{3,8}
SAMPLES = [f"{OURS}{tail}" for tail in ("000100", "000900", "010000", "010091", "010100", "020000", "999999")]


def clashes(catalogue):
    """The names of the firmwares whose identity, or pattern of identities, is one of ours."""
    found = []
    for entry in [*catalogue["firmwares"], *catalogue["reserved"]]:
        name, pattern, product = entry["name"], entry.get("ident") or "", entry.get("product") or ""
        if name.lower() == "strudelino":
            continue
        try:
            matches = any(re.fullmatch(pattern, s) for s in SAMPLES)
        except re.error:
            matches = False                      # (not a pattern: compared as text below)
        if matches or OURS in pattern or product.startswith(OURS):
            found.append(f"{name}: {pattern or product}")
    return found


if __name__ == "__main__":
    request = urllib.request.Request(CATALOGUE, headers={"User-Agent": "Mozilla/5.0 (compatible; identity check)"})
    with urllib.request.urlopen(request, timeout=30) as answer:
        catalogue = json.load(answer)
    found = clashes(catalogue)
    for line in found:
        print(f"TAKEN  {line}")
    if found:
        raise SystemExit(1)
    print(f"ok     {OURS} is free among {len(catalogue['firmwares'])} firmwares and {len(catalogue['reserved'])} reserved names")
