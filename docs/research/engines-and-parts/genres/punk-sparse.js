// Ours, written for issue #9. Not a published pattern. Notes of the first line come from the reference patterns of issue #7 where they exist.
// SPDX-License-Identifier: AGPL-3.0-or-later
// Bass and drums with a lead line.
setcpm(176/4)
$: note("<e1 e1 g1 a1>").struct("x*8").s("pulse").pw(.38).clip(.75).decay(.25).sustain(.7).release(.02).lpf(650).lpenv(1.6).distort(3)
$: note("<[e3 ~ e3 g3 ~ e3 d3 ~] [e3 ~ e3 as3 ~ a3 g3 ~] [e3 ~ e3 g3 ~ e3 d3 ~] [b2 ~ d3 e3 ~ e4 d4 b3]>").s("square").decay(.4).sustain(.8).release(.06).lpf(3200).distort(2)
$: s("[bd ~ sd ~] [bd bd sd ~], hh*8")
