# Strudelino library

Plays an M-VAVE FM-1 from [strudel.cc](https://strudel.cc), and moves your code from its knobs. It needs the Strudelino firmware on the FM-1.

> **This is a trial version, not for use yet.** Version 0.0.1-trial.1 only checks that strudel.cc can load it from npm. It plays plain sawtooth notes, and the firmware that it needs is not published. Keep it out of the patterns that you share.

```js
await import('https://cdn.jsdelivr.net/npm/strudelino@0.0.1-trial.1')
note("a1 a2").s("sawtooth").lino()
```

This goes in strudel.cc, not in a project of yours: there is nothing to install from npm. A pattern loads one exact version, so it never changes by itself.

- [Start](https://spippoli.github.io/strudelino/): what you need, and the first sound
- [Reference](https://spippoli.github.io/strudelino/reference/): every sound and control
- [Play](https://spippoli.github.io/strudelino/play/): what the FM-1's knobs, buttons and keys do
- [Problems](https://spippoli.github.io/strudelino/problems/): when the FM-1 is silent, and every message
- [The source](https://github.com/spippoli/strudelino/tree/main/library), with [the commands to build and test it](https://github.com/spippoli/strudelino/blob/main/CLAUDE.md#library-in-library)

When it loads, it asks jsDelivr which versions are published, to tell you of a newer one. It sends nothing else.

## Licence

AGPL-3.0-or-later: [the text](https://github.com/spippoli/strudelino/blob/main/library/LICENSE). The built file has no third-party code.
