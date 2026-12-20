# Strudelino library

Loads into the unmodified [strudel.cc](https://strudel.cc) and adds `.lino()` to patterns. For now it **cannot talk to a
Device**: a line that ends with `.lino()` is silent, and Strudel's log says that no Device is connected. The other lines
play in the browser as usual. It is not published yet.

Needs Node 24 or later, and Google Chrome for the live test.

```sh
npm ci              # once
npm run check       # types
npm test            # unit tests
npm run build       # builds dist/strudelino.js, and fails if it contains or loads code that is not ours
npm run test:live   # the built file on the live strudel.cc, in a muted Chrome of its own
```

Strudel's page has no stable API. What the Library uses of it is listed at the top of [`src/load.ts`](src/load.ts) and
checked when it loads.

## Licence

AGPL-3.0-or-later: see [LICENSE](LICENSE). The built file contains no third-party code. The tools that build and test it
are listed in `package.json`: TypeScript and playwright-core (Apache-2.0), esbuild and @types/node (MIT).
