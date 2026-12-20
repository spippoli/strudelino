// Ours, written for issue #9. Not a published pattern. Notes of the first line come from the reference patterns of issue #7 where they exist.
// SPDX-License-Identifier: AGPL-3.0-or-later
// Breakdown and drop at once: long chords, pluck arpeggio, lead with delay, bass, sub, full kit.
setcpm(138/4)
$: note("<[a2,e3,a3,c4,e4] [f2,c3,a3,c4,f4] [c3,g3,c4,e4,g4] [g2,d3,b3,d4,g4]>").s("supersaw").attack(.05).sustain(.8).release(1.2).lpf(sine.range(800,6000).slow(16)).room(.8)
$: note("<[a4 c5 e5 a5] [f4 a4 c5 f5] [g4 c5 e5 g5] [g4 b4 d5 g5]>*4").s("sawtooth").decay(.2).sustain(.001).release(.2).lpf(3000).lpenv(1).delay(.5)
$: note("<[e5 ~ d5 c5 ~ ~ b4 c5] [a4 ~ ~ c5 ~ a4 ~ ~] [g4 ~ c5 e5 ~ ~ d5 e5] [d5@6 b4 d5]>").s("supersaw").sustain(.7).release(.4).lpf(7000).delay(.4).room(.5)
$: note("<a1 f1 c2 g1>").struct("[~ x x x]*4").s("sawtooth").clip(.8).decay(.1).sustain(.4).release(.03).lpf(600)
$: note("<a0 f0 c1 g0>*4").s("sine").clip(.9).release(.05)
$: s("bd*4, [~ oh]*4, hh*16, ~ cp ~ cp, ~ sd ~ sd, cr/8").bank("RolandTR909")
