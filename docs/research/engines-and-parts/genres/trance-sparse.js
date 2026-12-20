// Ours, written for issue #9. Not a published pattern. Notes of the first line come from the reference patterns of issue #7 where they exist.
// SPDX-License-Identifier: AGPL-3.0-or-later
// Gated supersaw chords and a bass between the kicks.
setcpm(138/4)
$: note("<[a3,c4,e4,a4] [f3,c4,f4,a4] [g3,c4,e4,g4] [g3,b3,d4,g4]>").struct("x ~ x x ~ x x ~ x ~ x x ~ x x x").s("supersaw").clip(.75)
  .decay(.5).sustain(.6).release(.1).lpf(saw.range(700, 8000).slow(4)).lpenv(.8).room(.5)
$: note("<a1 f1 g1 g1>").struct("[~ x x x]*4").s("sawtooth").clip(.8).decay(.1).sustain(.4).release(.03).lpf(500)
$: s("bd*4, [~ oh]*4, ~ cp ~ cp").bank("RolandTR909")
