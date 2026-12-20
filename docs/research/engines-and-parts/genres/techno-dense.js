// Ours, written for issue #9. Not a published pattern. Notes of the first line come from the reference patterns of issue #7 where they exist.
// SPDX-License-Identifier: AGPL-3.0-or-later
// Supersaw stab over a sub, two percussion lines, a drone and a long tail on the stab.
setcpm(138/4)
$: note("a1*16").s("sawtooth").clip(.7).decay(.2).sustain(.3).release(.05).lpf(400).lpq(12).lpenv(2)
$: note("a0*4").s("sine").clip(.9).release(.05).gain(.8)
$: note("[a2,a3,c4,e4,a4](5,16)".add("<0 0 0 -2>")).s("supersaw").clip(1.1).decay(.5).sustain(.5).release(.35).lpf(2600).lpenv(1.5).room(.5).delay(.5)
$: note("[a2,e3]/4").s("sawtooth").attack(1).release(2).lpf(sine.range(200,900).slow(8)).gain(.3)
$: s("bd*4, [~ hh]*4, hh*16, ~ cp, rd*8").bank("RolandTR909")
$: s("[rim lt ~ rim ~ mt ~ rim]*2").gain(.5)
