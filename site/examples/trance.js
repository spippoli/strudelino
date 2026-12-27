// @title Trance @by Strudelino @license CC0-1.0
await import('https://cdn.jsdelivr.net/npm/strudelino@{{LIBRARY}}')

setcpm(138/4)

// eight chords: their low note stays in the middle, the others are wide
const low = "<bb3 bb3 bb3 a3 g3 g3 f3 [f3@3 f3]>"
const high = `<[d4,g4] [eb4,g4] [d4,f4] [c4,f4]
  [c4,eb4] [bb3,eb4] [bb3,d4] [[bb3,c4]@3 [a3,c4]]>`
const chords = stack(note(low).spread(0), note(high).spread(.9))

// 32 bars: kick, bass and arpeggio, 8 the chords in a gate,
// 16 a break with the melody, 24 all of it
kick: s("bd*4").gain(1).mask("<1!16 0!8 1!8>")
  .duckorbit("2:3").duckattack(".28:.18").duckdepth(".85:.5")

drums: stack(
  s("[~ ~ oh ~]*4").gain(.9).mask("<1!16 0!8 1!8>"),
  s("[hh hh ~ ~]*4").gain("[.6 .4]*8").velocity("<1!24 1.4!8>")
    .mask("<0!4 1!12 0!4 1!12>"),
  s("<[~ cp ~ cp]!3 [~ cp ~ [cp ~ sd sd]]>").clip(1).gain(.9)
    .mask("<0!8 1!8 0!8 1!8>"),
  s("<[~ sd!7] sd*16>").clip(.8).gain(saw.range(.15, .7).slow(2))
    .mask("<0!22 1!2 0!8>"),
  s("cr").gain(.7).mask("<1 0!7>")
)

bass: note("<g1 eb2 bb1 f1 c2 eb2 d2 f2>").struct("[~ x x x]*4")
  .add(note("[0 0 0 12]*4")).s("sawtooth").clip(.8).gain(.56)
  .lpf(slider(420, 150, 3000)) // KNOB 1: brighter
  .lpq(5).lpenv(1.5).lpd(.12).decay(.2).sustain(.5).release(.018)
  .orbit(3).mask("<1!16 0!8 1!8>")

// the notes of the chords, three by three, an octave up
arp: note(stack(low, high)).arp("0 1 2 0 1 2 0 1 2 0 1 2 0 1 2 1")
  .add(note("[12 12 12 24]*4")).s("sine").fmh(2).fmdecay(.12).fmsustain(.1)
  .fm(slider(1.6, 0, 6)) // KNOB 2: from water to glass
  .decay(.2).sustain(0).release(.02).clip(.8).gain(.27).pan("[.3 .7]*8")
  .delay(.4).room(.3).orbit(2).mask("<1!16 0!4 1!12>")

pads: stack(
  chords.struct("x ~ x x ~ x x ~ x ~ x x ~ x x x").clip(.7)
    .lpenv(saw.range(.3, 2.8).slow(8)).lpd(.26).lps(.5)
    .decay(.5).sustain(.6).release(.03).mask("<0!8 1!8 0!8 1!8>"),
  chords.lpenv(saw.range(.3, 3).slow(8)).lpa(1).lps(1)
    .attack(.2).release(.2).velocity(.6).mask("<0!16 1!8 0!8>")
).s("supersaw").unison(3).detune(.22).gain(.44)
  .lpf(slider(1000, 200, 8000)) // KNOB 3: opens the chords
  .lpq(0).room(.25).orbit(2)

lead: note(`<
  [d5@3 bb4@3 c5@2] [bb4@3 g4@3 bb4@2] [f5@3 d5@3 c5@2] [c5@4 a4@2 c5@2]
  [eb5@3 d5@3 c5@2] [d5@3 bb4@3 g4@2] [f5@3 d5@3 bb4@2]
  [c5@2 bb4 c5 bb4@2 a4@2]
>`).s("supersaw").spread(.8).clip(.9).gain("<.55!24 .65!8>")
  .attack(.01).decay(.5).sustain(.6).release(.06)
  .delay(slider(.4)) // KNOB 4: its echoes
  .room(.4).orbit(3).mask("<0!16 1!16>")

all(x => x.bank("trance").lino())
