# Publishing the Library

A tag makes GitHub test and build the Library, stage it on npm and prepare a draft release. **Nothing is public until a person approves it**, on npm with two-factor
authentication and then on GitHub. **A published version can never be changed or withdrawn**, and jsDelivr keeps it forever: look at what goes out first. Why npm and
jsDelivr: [ADR 0007](../docs/adr/0007-library-on-npm-served-by-jsdelivr.md). The firmware has its own releases: [`firmware/RELEASING.md`](../firmware/RELEASING.md).

## Once

1. An npm account with two-factor authentication, then `npm login` on this computer. Never use a token that bypasses it.
2. Tell npm to trust this repository's workflow, **only to stage**. It asks for the second factor:

   ```sh
   npm trust github strudelino --file library-release.yml --repo spippoli/strudelino --allow-stage-publish
   ```

3. On npmjs.com, in the package's settings, under publishing access: require two-factor authentication and disallow tokens. The workflow needs none.

The workflow's name, `library-release.yml`, is part of what npm trusts: to rename it, do step 2 again.

## Each version

1. In a PR, set `version` in `package.json` and its npm label, `publishConfig.tag`: `latest` for X.Y.Z, `next` for X.Y.Z-beta.N. Update the line in `README.md`. The tests check that
   they agree. Merge it.
2. Tag the commit on `main`, and push the tag. Tags are the maintainer's:

   ```sh
   git fetch origin && git tag -a library-v1.0.0 origin/main -m "Strudelino Library 1.0.0" && git push origin library-v1.0.0
   ```

3. The workflow `library-release` checks the tag, tests, builds, stages the package on npm and prepares the draft.
4. Look at what is staged. It must hold only `package.json`, `README.md`, `LICENSE`, `dist/strudelino.min.js` and its source map, and the first two are what npm will show:

   ```sh
   npm stage list strudelino
   npm stage download <id>      # then look inside with tar -tvf
   ```

5. **Approve it**: `npm stage approve <id>`, or on npmjs.com. From here on it is public. npm takes a few minutes before the version appears.
6. Write what changed in the draft, and publish it without making it the repository's latest release, which is the firmware's:

   ```sh
   gh release edit library-v1.0.0 --draft=false --latest=false
   ```

   GitHub then checks that the live strudel.cc loads the version from jsDelivr and from unpkg.com, and that both, and the release, have the same bytes as the build. It tries
   for a quarter of an hour, since the two need some minutes. If the Library was made the latest release by mistake, it gives the label back to the firmware.
   The workflow `site-deploy` puts the version in the import line of [the site](https://spippoli.github.io/strudelino/), when it is the highest stable one, or the highest beta
   before there is a stable one.

## If it stops half-way

- **Before the package is staged**: nothing happened. Run the workflow again if the cause has passed, such as a Strudel that did not answer. Otherwise fix it on `main`, delete the
  tag and tag the new commit: nobody has the version yet.
- **Staged, but wrong**: `npm stage reject <id>`, and delete the draft. The number is free again.
- **Staged, but without a draft**: run only the failed job again.
- **Approved, but wrong**: `npm deprecate strudelino@<version> "<why, and which version to use>"`, then fix it in a new version.
- **The last check fails**: look at which address is wrong. If one answers 404, run the job again later.

## A trial, by hand

Trials, X.Y.Z-trial.N under the label `trial`, are for tests of ours and get no tag. On a clean checkout of the commit, in `library/`: `npm ci`, `npm run check` and `npm test`, then `npm pack`,
look inside the file, and `npm publish strudelino-<version>.tgz --tag trial`. Then `npm run test:published`. Name the commit in its issue. The first version ever published also became npm's `latest`, until
a stable version replaces it.
