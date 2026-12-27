#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""The firmware's releases (firmware/RELEASING.md): what the workflow asks before it builds, and what it puts in the release.

  release.py check TAG       is TAG a version that can be released from this commit? Prints version= and beta= lines
  release.py files VERSION   build/release/: the files of the release and its notes, from the package that was built

Versions are X.Y.Z with a tag firmware-vX.Y.Z. Before 1.0 every version is a beta by its number. After it, the betas of the
next version are patches 90 to 99 of the one before: 1.0.91 is the first beta of 1.1.0. So a beta has an identity of its
own, which the FM-1 answers with, and the version that follows is higher. A beta has a zip and no .fwsc, as The Firmware Hub
offers everybody the newest release with a .fwsc.
"""
import hashlib
import re
import subprocess
import sys
import zipfile
from pathlib import Path

FIRMWARE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(FIRMWARE / "fm1-base" / "tools"))

TAG = re.compile(r"firmware-v((?:0|[1-9]\d?)\.(?:0|[1-9]\d?)\.(?:0|[1-9]\d?))")   # two digits each, as in the identity
FIRST_BETA = 90


def parts(version):
    return tuple(int(n) for n in version.split("."))


def is_beta(version):
    major, _, patch = parts(version)
    return major > 0 and patch >= FIRST_BETA


def version_of(tag):
    m = TAG.fullmatch(tag)
    if not m:
        raise ValueError(f"{tag}: a firmware tag is firmware-vX.Y.Z, each number from 0 to 99 without zeros before it")
    if m[1] == "0.0.0":
        raise ValueError("0.0.0 is the identity of no version")
    return m[1]


def check(tag, others):
    """The version of a tag, or ValueError. others: the firmware's other tags."""
    version = version_of(tag)
    earlier = [version_of(t) for t in others if TAG.fullmatch(t) and t != tag]
    # A fix of the released version, 1.0.1, may come after a beta of the next one, 1.0.91.
    same_kind = [v for v in earlier if is_beta(version) or not is_beta(v)]
    newest = max(same_kind, key=parts, default=None)
    if newest and parts(version) <= parts(newest):
        raise ValueError(f"{version} does not come after {newest}, which is tagged already")
    return version


def identity(version):
    return "FM-1_5466%02d%02d%02d" % parts(version)


NOTES = """<!-- A draft. Write what changed, test this very file on an FM-1 (firmware/RELEASING.md), then publish. -->
{beta}
## What changed

- …

## Install

{install}

Tested on an FM-1 with the flash chip `0xB36014`: … Not tested on one with `0x856014`.

## This file

- SHA-256 of `{name}`: `{sha}`
- Identity: `{identity}`
- Built by GitHub from this tag. To check that: `gh attestation verify {asset} --repo spippoli/strudelino`
- Source: this repository at the tag, with `fm1-base` as a submodule. GitHub's "Source code" files are without it: clone with `--recursive`.
"""


def files(version, build):
    from fm1_install import product_of

    package = build / f"strudelino-{version}.fwsc"
    raw = package.read_bytes()
    if product_of(raw) != identity(version):
        raise ValueError(f"{package.name} is {product_of(raw)}, not {identity(version)}")
    sha = hashlib.sha256(raw).hexdigest()
    out = build / "release"
    out.mkdir()
    sums = f"{sha}  {package.name}\n"
    if is_beta(version):
        asset = f"strudelino-{version}-beta.zip"
        with zipfile.ZipFile(out / asset, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in ((package.name, raw), ("SHA256SUMS.txt", sums.encode())):
                z.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), data)    # (the same bytes each time)
        major, minor, _ = parts(version)
        beta = f"\n**A beta of the version after {major}.{minor}.** For those who want to try it.\n"
        install = "Unpack the zip, and follow what is said where the beta was announced."
    else:
        asset = package.name
        (out / asset).write_bytes(raw)
        beta = ""
        install = "With Chrome or Edge, from [the install page](https://spippoli.github.io/strudelino/install/)."
    (out / "SHA256SUMS.txt").write_text(sums)
    (build / "notes.md").write_text(NOTES.format(beta=beta, install=install, name=package.name, sha=sha, identity=identity(version), asset=asset))
    return sorted(p.name for p in out.iterdir())


def git(*args):
    return subprocess.run(["git", *args], cwd=FIRMWARE, capture_output=True, text=True)


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in ("check", "files"):
        raise SystemExit(__doc__)
    try:
        if sys.argv[1] == "files":
            print("\n".join(files(sys.argv[2], FIRMWARE / "build")))
            return
        version = check(sys.argv[2], git("tag", "--list", "firmware-v*").stdout.split())
        if git("merge-base", "--is-ancestor", "HEAD", "origin/main").returncode:
            raise ValueError("this commit is not on main")
        print(f"version={version}\nbeta={'true' if is_beta(version) else 'false'}")
    except ValueError as e:
        raise SystemExit(f"FAIL  {e}")


if __name__ == "__main__":
    main()
