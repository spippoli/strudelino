# The firmware is installed, updated and left from our own page

Users install, update and leave the firmware from one web page of ours, built from `fm1-base`'s installer. The address
the Library gives for old firmware, `https://spippoli.github.io/strudelino/update`, leads to the same page. It needs
Chrome or Edge, like the Library. `fm1-base`'s Python tool is documented for developers only.

To go back to the official firmware, the user downloads M-VAVE's file from M-VAVE and the page checks and installs it.
We do not distribute M-VAVE's firmware.

Packages identify themselves as `FM-1_5466` followed by six version digits, so 1.0.0 is `FM-1_5466010000`. 5466 spells
LINO on a phone keypad.

## Considered Options

- **Hosting V15 for a one-click return**, as The Firmware Hub does: easier, but an older version that we have not tried
  on our firmware, and its licence would have to be checked. The page links to the Hub for it.
- **Requiring a full backup**: safest, but it needs a separate desktop program, and many users have nothing to keep.
- **Installing m-bootloader for everyone**: an FM-1 that does not start could be recovered from its keys. But it writes
  the boot area, which a normal install never touches, and a failure there is the hardest to repair.

## Consequences

- When another firmware is installed, the user must tick "I have a backup, or nothing to keep". The page says that saved
  sounds and projects may be lost, that returning to the official firmware does not bring them back, and that M-Flasher
  makes a full copy. Updates do not ask, because we save nothing (ADR 0008).
- m-bootloader is offered as an option, off by default, with its risk explained. By its documentation it checks the firmware before it starts it, and opens a recovery menu for one that
  is half-written: the case above. We have not tried it.
- To go back, the page takes only the versions of M-VAVE's firmware whose SHA-256 `fm1-base` knows, V15 and V16. Any other
  file can claim to be M-VAVE's. A new version needs an update of `fm1-base`.
- An FM-1 that waits in our update loader, after an install that was cut, takes only Strudelino. Our loader writes the flash up to
  `0x93000`, where our firmware ends, while V16 goes on to `0xA8071`: it would start without its end. The user finishes the
  install first, then goes back. `fm1-base`'s own page has no such check.
- **Nothing goes on after the FM-1 was off.** `fm1-base` writes in the flash that an update waits, and says that M-VAVE's bootloader
  then starts the update loader at the next power-on. It does not: on the user's FM-1, on 2026-12-27, the old firmware started, and
  [ChoralRoot](https://github.com/Quixotic7/ChoralRootFM1/blob/main/docs/BOOT-SAFETY.md) found the same on a unit that was left half-written and dark. The loader's
  start is asked for in memory, so it needs the FM-1 to stay on. The bootloader starts a half-written firmware without checking it, and all our ways
  into the download mode, REC included, are in the firmware. Then only a board on the USB lines helps, the FM-1 Transporter. So the page asks to charge the FM-1 first,
  and promises to go on only while it stays on. A cable that comes out is harmless.
- The page advises V16 for the way back. After V15 was installed over an FM-1 that came from V16, `0xA9000` to `0xBA000`, which was full, was empty, and the boot area was V15's.
  Only a full copy brings that back.
- The page has a recovery table, ordered by what the user sees. The key at power-on is REC, which opens the chip's download
  mode. OCT- alone, the Hub's general advice, does nothing here, and OCT- with OCT+ opens the calibration of buttons and knobs.
- The Hub offers everyone the newest release with a `.fwsc`, pre-releases included. Versions before 1.0 are therefore
  numbered 0.x, which the Hub marks as beta. After 1.0, a beta's GitHub release carries a zip and no `.fwsc`, and is
  installed from a separate page. It is numbered as a patch from 90 to 99 of the version before, 1.0.91 for a beta of 1.1.0:
  the identity has only digits, so 1.1.0 itself would be the same for the beta and for the final version.
- A `firmware-v…` tag makes GitHub build and sign the package and prepare a draft release. That exact file is tested on a
  real FM-1 before a person approves it.
- We can only test on flash chip `0xB36014`, sold since autumn 2026. The first FM-1s have `0x856014`, so many owners may
  have it. Neither the public beta nor 1.0 comes out until a tester has installed, updated and left the firmware on that
  chip. Until then, the page and the README say it is untested.
- Before the first release, check again that no other firmware uses an identity starting with `FM-1_5466`.
