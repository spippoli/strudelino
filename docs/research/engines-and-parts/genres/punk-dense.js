// Ours, written for issue #9. Not a published pattern. Notes of the first line come from the reference patterns of issue #7 where they exist.
// SPDX-License-Identifier: AGPL-3.0-or-later
// Organ-like power chords on every eighth, doubled bass, two-voice lead, crashes.
setcpm(176/4)
$: note("<e1 e1 g1 a1>").struct("x*8").s("<pulse>").superimpose(x=>x.s("sawtooth").add(note(.07))).clip(.9).sustain(.8).release(.05).lpf(900).distort(3)
$: note("<[e3,b3,e4] [e3,b3,e4] [g3,d4,g4] [a3,e4,a4]>").struct("x*8").s("sawtooth").clip(.95).sustain(.9).release(.1).lpf(2500).distort(4)
$: note("<[e4,b4] ~ [d5 b4 a4 g4] [e5,b4]>*2").s("square").sustain(.8).release(.15).lpf(4000).delay(.3)
$: s("[bd ~ sd ~] [bd bd sd bd], hh*16, cr/2, <~ ~ ~ [~ ~ lt*2 mt*2]>")
