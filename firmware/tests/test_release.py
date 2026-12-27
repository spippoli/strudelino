# SPDX-License-Identifier: GPL-3.0-or-later
"""The versions that can be released, and what a release contains."""
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

FIRMWARE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(FIRMWARE / "tools"))
import release  # noqa: E402
from identity_free import clashes  # noqa: E402
from check_package import IDENTITY  # noqa: E402
from fm1pkg_make import ufw  # noqa: E402  (check_package adds its folder)


class Versions(unittest.TestCase):
    def test_a_tag_is_three_numbers(self):
        self.assertEqual(release.check("firmware-v0.9.0", []), "0.9.0")
        for tag in ("v1.0.0", "firmware-1.0.0", "firmware-v1.0", "firmware-v1.0.0-beta", "firmware-v01.0.0", "firmware-v1.0.100",
                    "firmware-v0.0.0", "firmware-v1.0.0\n", "library-v1.0.0"):
            with self.subTest(tag), self.assertRaises(ValueError):
                release.check(tag, [])

    def test_a_version_comes_after_those_before(self):
        tags = ["firmware-v0.9.0", "firmware-v1.0.0", "firmware-v1.0.91", "firmware-v1.1.0", "firmware-old"]
        for tag in ("firmware-v1.1.1", "firmware-v1.1.90", "firmware-v2.0.0"):
            release.check(tag, [*tags, tag])
        for tag in ("firmware-v0.9.0", "firmware-v1.0.1", "firmware-v1.0.92"):
            with self.subTest(tag), self.assertRaises(ValueError):
                release.check(tag, [t for t in tags if t != tag])

    def test_a_fix_can_come_after_a_beta_of_the_next_version(self):
        self.assertEqual(release.check("firmware-v1.0.1", ["firmware-v1.0.0", "firmware-v1.0.91"]), "1.0.1")

    def test_betas_have_an_identity_of_their_own(self):
        self.assertEqual([v for v in ("0.9.95", "1.0.0", "1.0.89", "1.0.90", "1.0.99", "1.1.0") if release.is_beta(v)], ["1.0.90", "1.0.99"])
        self.assertEqual(release.identity("1.0.91"), "FM-1_5466010091")
        self.assertNotEqual(release.identity("1.0.91"), release.identity("1.1.0"))
        self.assertTrue(IDENTITY.fullmatch(release.identity("1.0.91")))


class Identity(unittest.TestCase):
    def test_a_firmware_that_takes_ours_is_found(self):
        def found(**entry):
            return clashes({"firmwares": [{"name": "X", **entry}], "reserved": []})
        self.assertTrue(found(ident=r"FM-1_54\d+"))
        self.assertTrue(found(ident="FM-1_other", product="FM-1_5466010000"))
        self.assertFalse(found(ident=r"FM-1_5(?!000201)\d{6}"))        # seven digits: our versions have ten
        self.assertFalse(found(ident=r"FM-1_\d{3,8}", product="FM-1_610"))
        self.assertFalse(found(ident="FM-1_("))
        self.assertFalse(clashes({"firmwares": [{"name": "Strudelino", "ident": r"FM-1_5466\d{6}"}], "reserved": []}))


class Files(unittest.TestCase):
    def files(self, version, identity=None):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        build = Path(folder.name)
        raw = ufw(bytes(0x93000), bytes(64), identity or release.identity(version))
        (build / f"strudelino-{version}.fwsc").write_bytes(raw)
        return build, raw, release.files(version, build)

    def test_a_release_has_the_package_as_it_was_built(self):
        build, raw, names = self.files("1.2.3")
        self.assertEqual(names, ["SHA256SUMS.txt", "strudelino-1.2.3.fwsc"])
        self.assertEqual((build / "release/strudelino-1.2.3.fwsc").read_bytes(), raw)
        self.assertIn("FM-1_5466010203", (build / "notes.md").read_text())

    def test_a_beta_has_no_fwsc(self):
        build, raw, names = self.files("1.0.91")
        self.assertEqual(names, ["SHA256SUMS.txt", "strudelino-1.0.91-beta.zip"])
        with zipfile.ZipFile(build / "release/strudelino-1.0.91-beta.zip") as z:
            self.assertEqual(z.read("strudelino-1.0.91.fwsc"), raw)

    def test_a_package_of_another_version_is_refused(self):
        with self.assertRaises(ValueError):
            self.files("1.2.3", release.identity("1.2.4"))


if __name__ == "__main__":
    unittest.main()
