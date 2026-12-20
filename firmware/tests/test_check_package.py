# SPDX-License-Identifier: GPL-3.0-or-later
"""The package check, on packages made by fm1-base's own packer."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from check_package import problems  # noqa: E402
from fm1pkg_make import ufw  # noqa: E402

FLASH, LOADER = bytes(range(256)) * 40, b"update loader" * 100


class CheckPackage(unittest.TestCase):
    def test_accepts_our_package(self):
        self.assertEqual(problems(ufw(FLASH, LOADER, "FM-1_546600"), LOADER), [])
        self.assertEqual(problems(ufw(FLASH, LOADER, "FM-1_5466010000"), LOADER), [])

    def test_refuses_a_missing_loader(self):
        self.assertEqual(problems(ufw(FLASH, b"", "FM-1_546600"), LOADER), ["no update loader in the package"])

    def test_refuses_another_loader(self):
        self.assertIn("not the one", problems(ufw(FLASH, b"other", "FM-1_546600"), LOADER)[0])

    def test_refuses_another_identity(self):
        for identity in ("FM-1_1100", "FM-1_54667"):
            self.assertEqual(problems(ufw(FLASH, LOADER, identity), LOADER), [f"identity {identity} is not ours"])

    def test_refuses_a_file_too_short_to_be_a_package(self):
        self.assertIn("too short", problems(b"", LOADER)[0])

    def test_refuses_a_damaged_package(self):
        for at in (10, 0x50, 0x200 + 0x400, -1):     # header, list, firmware, loader
            raw = bytearray(ufw(FLASH, LOADER, "FM-1_546600"))
            raw[at] ^= 1
            self.assertIn("damaged", problems(bytes(raw), LOADER)[0], at)


if __name__ == "__main__":
    unittest.main()
