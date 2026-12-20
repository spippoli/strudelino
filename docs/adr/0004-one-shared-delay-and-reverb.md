# All Parts share one delay and one reverb, and orbits only choose what ducks

The Device has one delay and one reverb for everything it plays. Each note has its own send level (`delay`, `room`), and
the settings (`delaytime`, `delayfeedback`, `roomsize`) follow the latest note that uses the effect. Strudel gives each
orbit its own pair, but only 2 of 201 published patterns set delay times or feedback on several orbits, and 3 set
`roomsize` on several. A second pair would not fit in memory beside a delay of up to 1 second.

`orbit` therefore does not separate effects. It labels the Parts that `duckorbit` lowers, so the usual sidechain from a
kick still works.

Distortion exists twice on purpose. `distort` is Strudel's: it acts on each note, so a chord stays clear. `fuzz` is ours:
it acts on the sum of a synth Part, so notes grind together while part of the lows goes around it.

## Considered Options

- **A delay and reverb for each orbit or Part**: the same as Strudel, but about 210 KB a pair (calculated) out of 464 KB.
- **The first line decides the shared settings**: steadier when lines disagree, but not how Strudel behaves in an orbit.
- **Strudel's plain delay**: closer to the original. Ours bounces between left and right and gets darker, for character.
- **Fuzz on the drum Part**: kick and hats share that Part, so it would switch on and off with every hit.

## Consequences

- When lines ask for different settings, the Library says so once.
- `pan` does not move the delay's repeats.
- A note without `fuzz` turns it off for its Part. Fuzz uses the shared voice budget, only while it is on.
- Ducking lowers a Part and what it sends, not the delay and reverb tails already sounding. In Strudel those fall too.
