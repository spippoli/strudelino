# The Library is published on npm and loaded from jsDelivr

A pattern loads the Library with `await import('https://cdn.jsdelivr.net/npm/strudelino@1.0.0')`, always with an exact
version. Shared patterns keep that address forever, so we chose the host where keeping old versions does not depend on
us: npm never lets a published version change, and jsDelivr states that it keeps every file it has served once, even if
the package disappears from npm.

Because the version is exact, a shared pattern never receives fixes. The Library therefore checks for a newer version
when it loads, and says so in one line of Strudel's log, with the new `import` line ready to copy.

## Considered Options

- **A domain of our own**: the nicest address, and free to change host. But if it expires, every shared pattern breaks,
  and whoever buys it can run their code in our users' pages.
- **GitHub Pages**: no other service involved, but renaming the account or the repository breaks every shared pattern.
- **GitHub through jsDelivr**: no npm account, but a longer address, tied to the account name and to the repository's
  tags.
- **An address without an exact version**: fixes would arrive by themselves, and so would changes to how a shared
  pattern sounds.

## Consequences

- We never withdraw a version, not even a faulty one: we mark it as deprecated on npm and publish a fix.
- A tag `library-v1.0.0` makes CI test, build and stage the version. It goes out only when a person approves it on npm.
- Right after that, CI loads the jsDelivr address and compares it with the build, which also makes jsDelivr store it.
  The same file is attached to the GitHub release.
- The Library is a single file that loads no other code. We minify it ourselves, as `strudelino.min.js` with a source
  map: jsDelivr minifies the file behind an address without a file path unless it already ends in `.min.js`, and users
  would run a copy that no test has seen.
- If jsDelivr is down the Library cannot load, and cannot explain why. The documentation gives the same package on
  unpkg.com as a replacement.
- The version check never delays sound, never changes version by itself and stays silent if it fails. It does not tell a
  faulty version from an old one: a deprecated version is suggested if it is the newest, since a fix always comes as a
  newer version. It reads the list of versions from jsDelivr, not npm's labels.
- Firmware and Library have separate version numbers and tags (`firmware-v…`, `library-v…`). The protocol version
  decides whether they work together.
- When the firmware is too old, the Library points to `https://spippoli.github.io/strudelino/update`, a page we can send
  elsewhere later. If it breaks, a link is lost and not the music.
- Betas are published as `1.0.0-beta.1` under npm's `next` label and are never suggested to users of a stable version.
  The protocol may still change during the beta, so a pattern made with one may stop playing.
- Before the betas, trial versions such as `0.0.1-trial.1` test the publication itself, under npm's `trial` label. They
  are never suggested to anyone. Users of a trial are suggested the newest stable version or beta. npm makes the first
  version published `latest` whatever its label, so until 1.0.0 an address without a version gives a trial or a beta.
