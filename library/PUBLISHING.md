# Publishing the Library

Until the release pipeline exists (stage 6 of the [spec](../docs/spec/first-release.md)), a person publishes each version
by hand. **A published version can never be changed or withdrawn**, and jsDelivr keeps it forever: look at what goes out
first. Why npm and jsDelivr: [ADR 0007](../docs/adr/0007-library-on-npm-served-by-jsdelivr.md).

## Once

An npm account with two-factor authentication, then `npm login` on this computer. Without it, npm refuses to publish
with a 403. Never use a token that bypasses it.

## Each version

1. On a clean checkout of the commit to publish, in `library/`: `npm ci`, `npm run check` and `npm test`. The package's
   own test checks that the version and its npm label agree: `-trial.N` goes under `trial`, `-beta.N` under `next`, a
   plain version under `latest` (`publishConfig.tag` in `package.json`).
2. `npm pack`. It builds the Library and writes `strudelino-<version>.tgz`, which must hold only `package.json`,
   `README.md`, `LICENSE`, `dist/strudelino.min.js` and its source map. Look inside with `tar -tvf` and read the README
   and `package.json` as npm will show them.
3. `npm publish strudelino-<version>.tgz --tag <label>`, with the label of step 1: it publishes that file as it is, and
   asks to confirm in the browser. npm then takes a few minutes before the version appears. The first time, it showed a
   placeholder `0.0.0-stage` in the meantime, which stays among the versions. The first version published also became
   npm's `latest`, whatever its label, until a stable version replaces it: until then an address without a version
   gives that one.
4. `npm run test:published`, from the same commit. The live strudel.cc loads the version from jsDelivr and from unpkg.com,
   and both give the same bytes as the build. If jsDelivr or unpkg answers 404 in the first minutes, run it again later.
5. For a stable version or a beta, tag the commit `library-v<version>`. A trial gets no tag, since the release pipeline
   will act on those: name its commit in its issue instead.

A faulty version is marked with `npm deprecate strudelino@<version> "<why, and which version to use>"`, then fixed in
a new version.
