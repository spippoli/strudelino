// @title Synth punk @by Strudelino @license CC0-1.0
await import('https://cdn.jsdelivr.net/npm/strudelino@{{LIBRARY}}')

setcpm(176/4)

// 4 bars of riff, 8 of verse, 8 of chorus, 4 of break, the chorus again
const song = (riff, verse, chorus, stop) =>
  arrange([4, riff], [8, verse], [8, chorus], [4, stop], [8, chorus])

const fill = s("[bd,sd] sd [bd,ht] ht [bd,mt] mt [bd,lt] sd*2")
beat: song(
  s("<~!3 [~ ~ sd*2 sd*4]>"),
  s("<[bd ~!5 bd ~ bd ~!7] [bd ~!5 bd ~ bd ~ bd ~!5]>, ~ sd ~ sd")
    .lastOf(8, () => fill),
  s("[bd sd]*4").lastOf(8, () => fill),
  s("<[bd ~!3]!3 [bd,sd]*8>")
).gain(.72)

cymbals: song(
  s("hh*4"), s("hh*8"), s("<[cr,oh*4] oh*4!3>"), s("cr ~ ~ ~")
).gain(.55)

const riff = note("<[e1 e1 e1 e1 g1 e1 bb1 a1] [e1 e1 e1 e1 d2 b1 a1 g1]>")
bass: song(riff, riff,
  note("<e1*8 g1*8 a1*8 [c2!4 b1!4]>"),
  note("<[e1 ~!7]!3 [e1 g1 a1 bb1 b1!4]>")
).s("pulse").pw(.24)
  .superimpose(x => x.s("sawtooth").add(note(.07)).velocity(.42))
  .clip(.75).gain("[.96 .75]*4")
  .lpf(400).lpenv("[1.6 .96]*4").lpq(1.8).lpd(.15)
  .decay(.25).sustain(.7).release(.02)
  .fuzz(slider(.7, .05, 1)).postgain(.7) // KNOB 1: angrier

lead: song(silence,
  note("<~ [~!4 b3 d4 e4@2] ~ [~!2 bb4 a4 g4 e4 d4 b3]>"),
  note(`<[b4@3 b4 ~ a4 g4@2] [b4@3 d5 ~ b4 a4@2]
    [a4@3 a4 ~ b4 c5@2] [e5@4 d#5@4]>`),
  note(`<[~ e5 d5 b4 bb4 a4 g4 e4] [~ e5 d5 b4 bb4 b4 d5 e5]
    [~ g5 e5 d5 bb4 a4 g4 e4] [e4 g4 a4 bb4 b4 d5 e5 f#5]>`)
).s("sine").fmh(3).clip(.95).gain(.7)
  .fm(slider(1, 0, 2.5)) // KNOB 2: from hollow to metal
  .decay(.6).sustain(.85).release(.05).fuzz(1).postgain(.46)
  .delay(slider(.3)).delaytime(.17).delayfb(.4) // KNOB 3: in a bigger room

stab: song(silence, silence,
  note("<[e2,b2,e3] [g2,d3,g3] [a2,e3,a3] [[c3,g3,c4]!4 [b2,f#3,b3]!4]>")
    .struct("<[x ~ ~ x ~ ~ x ~]!3 [x ~]*4>"),
  silence
).s("supersaw").unison(3).clip(1.8)
  .lpf(2000).lpq(.7).lpenv(1.2).lpd(.26)
  .decay(.5).sustain(.6).release(.05).fuzz(.85).postgain(.41)

all(x => x.bank("punk").lino())
