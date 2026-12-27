# Releasing the firmware

A tag makes GitHub build the package and prepare a draft release. **Nobody sees it until a person publishes it**, after testing that very file on an FM-1. The
Library has its own releases: [`library/PUBLISHING.md`](../library/PUBLISHING.md).

## Versions

`X.Y.Z`, each number from 0 to 99, with a tag `firmware-vX.Y.Z`. The FM-1 answers with its version, as `FM-1_5466` and two digits for each number
([ADR 0009](../docs/adr/0009-install-from-our-own-page.md)).

- **Before 1.0**, 0.Y.Z. Its number says that it is a beta, and The Firmware Hub marks it as one.
- **After 1.0, a beta** of the next version takes the patches from 90 to 99 of the one before: 1.0.90, 1.0.91 and so on, before 1.1.0. So a beta has an
  identity of its own, and the version that follows is higher. Its release is a pre-release with a zip and no `.fwsc`: the Hub offers everybody the newest
  release with a `.fwsc`.

## Each version

1. On `main`, with its checks green, tag the commit and push the tag. Tags are the maintainer's:

   ```sh
   git fetch origin && git tag -a firmware-v0.9.0 origin/main -m "Strudelino firmware 0.9.0" && git push origin firmware-v0.9.0
   ```

2. The workflow `firmware-release` checks the version, runs the tests, builds the package twice and compares the two, signs where it came from, and prepares the
   draft. It takes some minutes. A tag that is not on `main`, or whose version does not come after the others, stops it.
3. Download the files of the draft, and check them:

   ```sh
   gh release download firmware-v0.9.0 && sha256sum -c SHA256SUMS.txt && gh attestation verify strudelino-0.9.0.fwsc --repo spippoli/strudelino
   ```

4. **Install that file on a real FM-1**, from the page served on this computer. In `site/`:

   ```sh
   npm run build -- --package ~/Downloads/strudelino-0.9.0.fwsc && npm run serve
   ```

   | When | What to test |
   |---|---|
   | 1.0, and whenever `fm1-base` or its loader changes | Install from V15, from V16 and from another firmware. Update from our previous version. Pull the cable while it writes, **with the FM-1 on**, then go on. Never switch it off while it is written: it may not start again. Leave to V16 and to another firmware |
   | Other versions | Update, and leave |

   Then play with it: the song of `bench/strudel.ts hands`, and what changed.
5. Write what changed and what was tested in the draft, and publish it. The public beta and 1.0 have
   [conditions of their own](../docs/spec/first-release.md#before-the-betas-and-10).
6. The workflow `site-deploy` then puts that file on [the install page](https://spippoli.github.io/strudelino/install/), after checking where it came from. Open it, and
   see that it names the new version.

## The Firmware Hub

The Hub reads this repository every three hours. It offers the newest release with a `.fwsc`, so our releases of the Library and the betas after 1.0, which have none, are
skipped by its rules. The card is `fmhub.json`, in the root: `tests/test_fmhub.py` checks it. Submitting is the maintainer's, with 1.0. Before it:

1. Read <https://thefirmwarehub.com/submit/> again, as rules change.
2. `python3 tools/identity_free.py`: no other firmware may have taken `FM-1_5466`. Also before the first release of all. The Hub's own "Is my identity free?" takes
   up to 8 digits, and ours has 10.
3. Add the `sounds` line to `fmhub.json`. The Hub finds the recordings in `tests/approved/`, which are the firmware's own renders. The line declares that you may share them
   all, and **you answer for it**, so nobody else writes it:

   ```json
   "sounds": "own: short renders of the firmware itself, for its tests"
   ```

4. After the form, add the code that the Hub sends, as `"verify": "hub-…"`, and push.

An installation that was cut can be finished from the Hub too: by its code of 2026-12-27, its page goes on, while the FM-1 stays on, with any loader that answers `ota-FM-1_9NN`, and ours is
`ota-FM-1_900`. That was read, not tried. Its official firmware is V15, which ends at `0x9225B`, before the `0x93000` where our loader stops writing. V16 does not
([ADR 0009](../docs/adr/0009-install-from-our-own-page.md)).

## If something is wrong

- **The workflow stopped, or the test on the FM-1 failed**: delete the draft, if there is one. Fix it on `main`, and tag the next version. A tag is never moved:
  someone may have it already.
- **A published version is faulty**: publish a fixed one, with a higher number. Say so at the top of the faulty release's notes. If it is
  dangerous, take its `.fwsc` away at once, then
  `gh workflow run site-deploy.yml`: the install page goes back to the version before.
