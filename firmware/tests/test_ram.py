# SPDX-License-Identifier: GPL-3.0-or-later
"""The FM-1's RAM: the build says how much is left, and refuses a firmware that would not leave the spare."""
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

FIRMWARE = Path(__file__).resolve().parents[1]
LEFT = re.compile(r"free (\d+) B \((\d+) kept spare\)")


def build(more=0):
    """The package's build in a folder of its own, with so many bytes of RAM more. (exit code, what it printed)"""
    with tempfile.TemporaryDirectory() as folder:
        app = Path(folder)
        for path in [*FIRMWARE.glob("*.c"), *FIRMWARE.glob("*.h"), FIRMWARE / "fm1.toml", FIRMWARE / "words.tsv"]:
            shutil.copy(path, app)
        (app / "fm1-base").symlink_to(FIRMWARE / "fm1-base")
        if more:
            with (app / "app.c").open("a") as f:
                f.write(f"\nPLAT_POOL __attribute__((used)) static uint8_t too_much[{more}];\n")
        r = subprocess.run([sys.executable, str(FIRMWARE / "fm1-base" / "tools" / "build.py"), "."], cwd=app,
                           capture_output=True, text=True, timeout=300)
        return r.returncode, r.stdout + r.stderr


class Ram(unittest.TestCase):
    def test_the_build_says_what_is_left_and_stops_past_the_limit(self):
        code, said = build()
        self.assertEqual(code, 0, said)
        left, spare = map(int, LEFT.search(said).groups())
        self.assertGreaterEqual(spare, 8192)
        code, said = build(left - spare - 64)
        self.assertEqual(code, 0, said)
        code, said = build(left - spare + 64)
        self.assertNotEqual(code, 0)
        self.assertRegex(said, r"SRAM headroom \d+ B < 8192 B")


if __name__ == "__main__":
    unittest.main()
