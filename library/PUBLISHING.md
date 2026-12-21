# Publishing the Library

Until the release pipeline exists (stage 6 of the [spec](../docs/spec/first-release.md)), a person publishes each version
by hand. **A published version can never be changed or withdrawn**, and jsDelivr keeps it forever: look at what goes out
first. Why npm and jsDelivr: [ADR 0007](../docs/adr/0007-library-on-npm-served-by-jsdelivr.md).

## Once

An npm account with two-factor authentication for both login and publishing, then `npm login` on this computer.

## Each version

1. On a clean checkout of the commit to publish, in `library/`: `npm ci`, `npm run check` and `npm test`. The package's
   own test checks that the version and its npm label agree: `-trial.N` goes under `trial`, `-beta.N` under `next`, a
   plain version under `latest` (`publishConfig.tag` in `package.json`).
2. `npm pack`. It builds the Library and writes `strudelino-<version>.tgz`, which must hold only `package.json`,
   `README.md`, `LICENSE`, `dist/strudelino.min.js` and its source map. Look inside with `tar -tvf` and read the README
   and `package.json` as npm will show them.
3. `npm publish strudelino-<version>.tgz`: it publishes that file as it is, with the label from `publishConfig`, and asks
   for the code from the authenticator.
4. `npm run test:published`, from the same commit. The live strudel.cc loads the version from jsDelivr and from unpkg.com,
   and both give the same bytes as the build. If jsDelivr answers 404 in the first minutes, run it again later.
5. Tag the commit `library-v<version>`.

A faulty version is marked with `npm deprecate strudelino@<version> "<why, and which version to use>"`, then fixed in
a new version.
