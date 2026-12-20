"""Put the Terminus bitmaps that fm1-base can draw into index.html, between the FONT markers.

    python3 embed_font.py <fm1-base>/assets/fonts
"""
import base64
import json
import re
import sys
from pathlib import Path

# name: file, last character (fm1-base keeps only capitals and digits of the two large sizes, tools/gen_font.py)
FONTS = {"XS": ("ter-u12n.bdf", 126), "S": ("ter-u16n.bdf", 126), "B": ("ter-u16b.bdf", 126),
         "M": ("ter-u24b.bdf", 95), "L": ("ter-u32b.bdf", 95)}


def load(path, last):
    glyphs = {}
    for g in path.read_text().split("STARTCHAR")[1:]:
        code = int(re.search(r"ENCODING (\d+)", g)[1])
        if 32 <= code <= last:
            w, h = map(int, re.search(r"BBX (\d+) (\d+)", g).groups())
            glyphs[code] = bytes.fromhex("".join(g.split("BITMAP\n")[1].split("ENDCHAR")[0].split()))
    return {"w": w, "h": h, "d": base64.b64encode(b"".join(glyphs[c] for c in range(32, last + 1))).decode()}


fonts = {name: load(Path(sys.argv[1]) / f, last) for name, (f, last) in FONTS.items()}
page = Path(__file__).with_name("index.html")
text, n = re.subn(r"(/\* FONT \*/).*?(/\* END FONT \*/)", lambda m: m[1] + json.dumps(fonts) + m[2], page.read_text(), flags=re.S)
assert n == 1
page.write_text(text)
