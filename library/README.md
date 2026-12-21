# Strudelino library

Loads into the unmodified [strudel.cc](https://strudel.cc) and adds `.lino()` to patterns. When it loads, it asks for
MIDI with SysEx, finds the Device and says hello: Strudel's log then says that the Device is connected, with the versions
of the firmware and the Library. It answers the Device's question every second, says which side to update when their
protocols differ, and tells a page when another one has taken the Device. **No notes are sent yet**: a Block that ends
with `.lino()` is silent, and without a Device Strudel's log says why once per evaluation. The other Blocks play in the
browser as usual. It has been tested with the firmware in the simulator only, never with an FM-1, and is not published
yet.

Needs Node 24 or later, and Google Chrome for the browser tests.

```sh
npm ci              # once
npm run check       # types
npm test            # unit tests
npm run build       # builds dist/strudelino.js, and fails if it contains or loads code that is not ours
npm run test:live   # the built file on the live strudel.cc, in a muted Chrome of its own
npm run test:device # the built file in Chrome, talking to the firmware in the simulator (make setup simulator in ../firmware)
```

Strudel's page has no stable API. What the Library uses of it is listed at the top of [`src/load.ts`](src/load.ts) and
checked when it loads.

## Licence

AGPL-3.0-or-later: see [LICENSE](LICENSE). The built file contains no third-party code. The tools that build and test it
are listed in `package.json`: TypeScript and playwright-core (Apache-2.0), esbuild and @types/node (MIT).
