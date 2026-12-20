// Ours, written for issue #9. Not a published pattern. Notes of the first line come from the reference patterns of issue #7 where they exist.
// SPDX-License-Identifier: AGPL-3.0-or-later
// Vocal-like FM stab, warm pad, skipping bass and sub, busy percussion.
setcpm(134/4)
$: note("<[f1@3 f1@3 gs1@5 ds1@3 f1@2] [cs1@3 cs1@3 f1@3 gs1@2 ds1@3 c1@2]>").layer(x=>x.s("sawtooth").lpf(500).lpenv(2), x=>x.s("sine").add(note(-12))).clip(.8).release(.08)
$: note("<[f3,gs3,c4,ds4,g4] [cs3,f3,gs3,c4,ds4]>").s("supersaw").attack(.2).sustain(.6).release(.8).lpf(1400).gain(.4).room(.6)
$: note("~ [~ [f4,gs4,c5]] [[f4,gs4,c5] ~] [~ [ds4,g4,c5]]").s("sine").fm(3).fmh(2).decay(.3).sustain(.2).release(.25).delay(.5)
$: n("0 ~ [3 5] ~ 7 ~ [~ 4] 2").scale("f5:minor").s("triangle").decay(.15).sustain(.001).release(.2).delay(.4).gain(.5)
$: s("[bd ~ ~ bd] [cp ~ ~ ~] [~ ~ bd ~] [cp ~ ~ hh], hh*16, [~ ~ oh ~]*2, [~ rim ~ rim ~ ~ rim ~], sh*8").swingBy(1/3, 8)
