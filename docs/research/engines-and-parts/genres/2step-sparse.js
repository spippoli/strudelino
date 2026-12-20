// Ours, written for issue #9. Not a published pattern. Notes of the first line come from the reference patterns of issue #7 where they exist.
// SPDX-License-Identifier: AGPL-3.0-or-later
// Detuned bass with a sub, organ chords, swung 2-step kit.
setcpm(132/4)
$: note("<[f1@3 f1@3 gs1@5 ds1@3 f1@2] [cs1@3 cs1@3 f1@3 gs1@2 ds1@3 c1@2]>").s("supersaw").unison(2).clip(.6).decay(.6).sustain(.75).release(.05).lpf(400).lpenv(2).distort(2)
$: note("~ [f3,gs3,c4,ds4] ~ [~ [f3,gs3,c4,ds4]]").s("square").clip(.5).decay(.25).sustain(.001).release(.1).lpf(1800).room(.3)
$: s("[bd ~ ~ ~] [cp ~ ~ ~] [~ ~ bd ~] [cp ~ ~ ~], [hh hh]*8, [~ ~ oh ~]*2, [~ ~ ~ rim ~ ~ rim ~]").swingBy(1/3, 8)
