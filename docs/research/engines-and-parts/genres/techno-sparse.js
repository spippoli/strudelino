// Ours, written for issue #9. Not a published pattern. Notes of the first line come from the reference patterns of issue #7 where they exist.
// SPDX-License-Identifier: AGPL-3.0-or-later
// A moving line, a stab now and then, a 909.
setcpm(134/4)
$: note("a1 a1 a2 a1 c2 a1 a1 c3 a1 a2 a1 g1 a1 c2 g2 a2").s("sawtooth").clip(.6)
  .decay(.3).sustain(.25).release(.03).lpf(sine.range(190, 1500).slow(4)).lpq(16).lpenv(2.6).lpd(.09).distort(1)
$: note("<[[a3,c4,e4,g4] ~ ~ [a3,c4,e4,g4]@1 ~ ~ [a3,c4,e4,g4] ~]!3 ~>").s("square").clip(.6)
  .decay(.45).sustain(.001).release(.12).lpf(1200).delay(.4).room(.4)
$: s("bd*4").bank("RolandTR909")
$: s("~ cp ~ cp, [~ oh]*4, hh*16").bank("RolandTR909").gain(.6)
