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
   | 1.0, and whenever `fm1-base` or its loader changes | Install from V15, from V16 and from another firmware. Update from our previous version. Unplug while it writes, then go on. Leave to V16 and to another firmware |
   | Other versions | Update, and leave |

   Then play with it: the song of `bench/strudel.ts hands`, and what changed.
5. Write what changed and what was tested in the draft, and publish it. The public beta and 1.0 have
   [conditions of their own](../docs/spec/first-release.md#before-the-betas-and-10).
6. The workflow `site-deploy` then puts that file on [the install page](https://spippoli.github.io/strudelino/install/), after checking where it came from. Open it, and
   see that it names the new version.

## If something is wrong

- **The workflow stopped, or the test on the FM-1 failed**: delete the draft, if there is one. Fix it on `main`, and tag the next version. A tag is never moved:
  someone may have it already.
- **A published version is faulty**: publish a fixed one, with a higher number. Say so at the top of the faulty release's notes. If it is
  dangerous, take its `.fwsc` away at once, then
  `gh workflow run site-deploy.yml`: the install page goes back to the version before.
