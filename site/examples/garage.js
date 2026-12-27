// @title Garage @by Strudelino @license CC0-1.0
await import('https://cdn.jsdelivr.net/npm/strudelino@{{LIBRARY}}')

setcpm(132/4)

const chords = `<[ab3,c4,eb4,g4] [ab3,db4,f4,c5]
  [f3,c4,eb4,ab4] [e3,bb3,db4,ab4]>`

// 32 bars: drums and organ, 4 the bass, 8 the lead,
// 16 a break with strings, 20 all of it, 28 straight to the end
kick: arrange(
  [28, s("<[bd ~!9 bd ~!5] [bd ~!6 bd ~ ~ bd ~!5]>")
    .mask("<1!16 0!4 1!8>")],
  [4, s("bd*4")]
).gain(1.5)

tops: stack(
  s("~ sd ~ sd").gain(1.35),
  s("~!7 sd ~!5 sd ~ ~").gain(.4), // almost not there
  s("[~ ~ hh ~ ~ hh ~ ~]*2").gain(1.2),
  s("[hh ~!3 hh ~ ~ hh]*2").gain(.75),
  s("<[~!14 oh ~] [~!3 rim ~ ~ rim ~!4 rim ~ ~ rim ~]>").gain(.8)
)

// two notes with the kick, then it answers the organ
bass: note(`<
  [f2@2 ~ f2 ~ ~ ab2@2 ~@3 eb2 ~@2 f2@2]
  [bb1@2 ~ bb1 ~@3 f2 ab2@2 ~ f2 ~@2 db2@2]
  [db2@2 ~ db2 ~ ~ f2@2 ~@3 ab2 ~@2 eb2@2]
  [c2@2 ~ c2 ~ ~ e2 g2 ~@3 bb2 ~@2 c2 e2]
>`).layer(
  x => x.s("supersaw").unison(2).spread(0).detune(.22).velocity(1.4),
  x => x.s("sine").octave(-1).velocity(.62)
)
  .lpf(slider(400, 120, 3000)) // KNOB 1: from a hum to a growl
  .lpq(4).lpenv(2).lpd(.26).decay(.6).sustain(.75).release(.05)
  .gain(.54).mask("<0!3 [0!7 1] 1!12 0!3 [0!7 1] 1!12>")

organ: note(chords)
  .struct(`<[~ ~ x ~ ~ x ~!4 x ~ ~ x ~ ~]
    [~ ~ x ~ ~ x ~!3 x ~ ~ x ~ x ~]>`)
  .s("sine").fmh(2).fmdecay(.22).fmsustain(.31)
  .fm(slider(2.9, 0, 6)) // KNOB 2: from a flute to a bell
  .clip(1.2).gain(.24).hpf(150)
  .attack(.003).decay(.35).sustain(.12).release(.08)
  .distort(.6).delay(.3).delayfb(.45).room(.35)
  .mask("<1!16 0!4 1!12>")

// each note falls into place, as a voice does
lead: note(`<
  [~!4 c5 ~ eb5@2 ~ c5@2 ~ bb4@3 ~] [ab4@2 ~ c5@4 ~!9]
  [~!4 c5 ~ eb5@2 ~ f5@2 ~ eb5@3 ~] [db5@2 ~ bb4@3 ~ ~ e5@4 ~!4]
>`).s("sawtooth").penv(-3).pdecay(.07).vib("5.5:.12").gain(1.25)
  .bpf(slider(1100, 400, 3000)).bpq(2) // KNOB 3: its vowel
  .attack(.01).decay(.3).sustain(.6).release(.12)
  .delay(slider(.4)).delayfb(.45) // KNOB 4: its echoes
  .room(.35).mask("<0!8 1!20 0!4>")

strings: note(chords).s("supersaw").unison(3).spread(0)
  .attack(.4).release(.4)
  .bpf(1200).bpq(.5).hpf(250).gain(.24)
  .room(.35).mask("<0!16 1!16>")

// all of them limp a little
all(x => x.bank("garage").swingBy(.3, 8).lino())
