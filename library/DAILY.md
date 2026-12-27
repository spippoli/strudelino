# The daily try on strudel.cc

Strudel is deployed often, and may change something that Strudelino uses. Every morning GitHub plays the site's examples on the live strudel.cc, with the firmware in the simulator:
once with the Library from `main`, and once with the last published one, if there is one, as jsDelivr serves it and with the examples and tests of its own tag. Trials are not counted.
The workflow is [`examples-daily`](../.github/workflows/examples-daily.yml), and [`daily.mjs`](daily.mjs) writes the issue.

If a try fails, GitHub tries again an hour and a half later. **If that fails too, it opens one issue**, from `github-actions`. Each try then writes the issue's text again, and a comment
only says what is new. The first try where all plays closes it. Closed by hand while it still fails, it is opened again. Users are not told: whether to publish a fix is the maintainer's
call.

## What the issue means

| Title | What it is | What to do |
|---|---|---|
| Strudelino fails on strudel.cc | Most likely Strudel changed. While no Library is published, it may also be something merged on `main` | Run it here, as below, and read which test fails and why. If the Library says that something of the page is missing, look for it in `NEEDS` (`src/load.ts`) and `SLIDER_NEEDS` (`src/sliders.ts`), then in [what Strudel changed](https://codeberg.org/uzu/strudel/commits/branch/main) |
| The published Library fails on strudel.cc | Users have the problem, and `main` does not | See whether `main` already has the fix. If so, [publish a version](PUBLISHING.md) |
| The Library from main fails on strudel.cc | What users have still plays | Look at what was merged since it last played |
| strudel.cc does not answer | Strudel is down, or GitHub cannot reach it | Open <https://strudel.cc>. If it is down, wait: the issue closes by itself |
| The daily try on strudel.cc does not run | It stopped before playing: a download, a build, npm that does not answer | Open the run, and read the step that is red |

To run it here, in `library/`, with the simulator built and `npm ci` done here and in `site/`:

```sh
npm run build && npm run test:examples && npm run test:songs && npm run test:live
```

After a fix is on `main`, do not wait for the morning: `gh workflow run examples-daily.yml`. A run started by hand updates and closes the issue, but never opens one.

A run of `examples-daily` that is red had a fault of its own, such as GitHub's API that did not answer. It counts as a failed try.

## If it no longer runs

**GitHub turns it off after 60 days without activity in the repository.** Then no issue comes, whatever Strudel does. To see whether it is on, and when it last ran:

```sh
gh workflow list --all
gh run list --workflow examples-daily.yml --limit 5
```

To turn it on again: `gh workflow enable examples-daily.yml`, or on GitHub: Actions, `examples-daily`, "Enable workflow". Then `gh workflow run examples-daily.yml`, to know at once how
things are.
