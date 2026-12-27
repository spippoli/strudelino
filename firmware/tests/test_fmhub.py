# SPDX-License-Identifier: GPL-3.0-or-later
"""fmhub.json, the card of the firmware on The Firmware Hub, against the Hub's rules of 2026-12-27 (https://thefirmwarehub.com/fmhub.md)."""
import json
import re
import subprocess
import unittest
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CARD = json.loads((ROOT / "fmhub.json").read_text())
FIELDS = {"what", "displayname", "author", "kinds", "play", "devices", "editor", "video", "cheat", "image", "sounds", "color", "verify"}
SOUNDS = re.compile(r"\.(wav|aiff?|flac|mp3|ogg|syx|sf2)$", re.I)


class Card(unittest.TestCase):
    def test_only_fields_the_hub_knows(self):
        self.assertLessEqual(set(CARD), FIELDS)
        self.assertLessEqual({"what", "kinds", "image"}, set(CARD))

    def test_the_text(self):
        self.assertTrue(20 <= len(CARD["what"]) <= 300, len(CARD["what"]))
        self.assertNotRegex(CARD["what"], r"[<>{}`]|https?:|www\.")
        self.assertTrue(2 <= len(CARD["author"]) <= 60)
        self.assertEqual(CARD["kinds"], ["synth"])
        self.assertIn("m-vave-fm-1", CARD["devices"])

    def test_the_colour_is_bright(self):
        red, green, blue = (int(CARD["color"][i:i + 2], 16) for i in (1, 3, 5))
        self.assertGreater(0.2126 * red + 0.7152 * green + 0.0722 * blue, 100)

    def test_the_picture(self):
        path = ROOT / CARD["image"]
        self.assertLessEqual(path.stat().st_size, 300 * 1024)
        with Image.open(path) as image:
            self.assertIn(image.format, ("PNG", "WEBP", "JPEG"))
            self.assertEqual(image.width, image.height)
            self.assertTrue(240 <= image.width <= 1024)

    def test_the_sounds_are_not_denied(self):
        """The Hub refuses "none" while the repository has recordings, and ours has the approved sounds of the tests. The line that says where they come from is
        the maintainer's own declaration (firmware/RELEASING.md): it is added before the submission."""
        found = [f for f in subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\n") if SOUNDS.search(f)]
        self.assertTrue(all(f.startswith("firmware/tests/approved/") for f in found), "recordings that are not the firmware's own renders")
        if found and "sounds" in CARD:
            self.assertRegex(CARD["sounds"], r"^own\b")

    def test_a_licence_in_the_root(self):
        self.assertIn("GNU GENERAL PUBLIC LICENSE", (ROOT / "LICENSE").read_text()[:200])


if __name__ == "__main__":
    unittest.main()
