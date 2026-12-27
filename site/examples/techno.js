// @title Techno @by Strudelino @license CC0-1.0
await import('https://cdn.jsdelivr.net/npm/strudelino@{{LIBRARY}}')

setcpm(134/4)

// 32 bars: kick and bass, 4 the chord, 8 the acid line, 16 a break,
// 20 all of it, 28 the acid is gone
kick: s("<bd*4!15 [bd bd bd ~] ~!4 bd*4!11 [bd bd ~ ~]>").gain(1)
  .duckorbit("2:3").duckattack(".22:.12").duckdepth(".7:.4")

hats: stack(
  s("[~ ~ oh ~]*4").gain(.8).mask("<0!4 1!12 0!4 1!12>"),
  s("[hh hh ~ hh]*4").gain("[.5 .3 0 .6]*4").mask("<1!19 0 1!12>"),
  s("rd*8").gain("[.4 .55]*4").mask("<0!20 1!8 0!4>"),
  // a wind before all comes back
  s("white").slow(4).attack(6).release(.05).bpf(2500).gain(.4)
    .mask("<0!16 1!4 0!12>")
)

claps: stack(
  s("~ cp ~ cp").gain(.75).room(".15:2.9").mask("<0!8 1!8 0!4 1!8 0!4>"),
  s(`<[~!3 rim ~!2 rim ~!4 rim ~!4]
    [~!3 rim ~!2 rim ~!4 rim ~!2 rim ~]>`).gain(.5)
    .mask("<0!4 1!12 0!4 1!12>")
)

// never on the beat: that is the kick's
bass: note(`<
  [~ a1 a1 a1]*4 [[~ a1 a1 a1]!3 [~ a1 c2 g1]]
  [~ a1 a1 a1]*4 [[~ a1 a1 a1]!3 [~ a1 g1 e1]]
  [~ a1 a1 a1]*4 [[~ a1 a1 a1]!3 [~ a1 c2 g1]]
  [~ f1 f1 f1]*4 [[~ f1 f1 f1]!3 [~ g1 g1 g1]]
>`).s("sawtooth").clip(.8).gain("[0 .55 .65 .8]*4")
  .lpf(slider(300, 100, 2000)) // KNOB 1: from a rumble to a growl
  .lpq(10).lpenv(1.6).lpd(.12).decay(.25).sustain(.4).release(.02)
  .orbit(3).mask("<1!16 0!4 1!12>")

// one chord, and one note of it that moves
stab: note("<[c4,e4,g4,b4]!6 [c4,e4,g4,a4]!2>")
  .struct("<[~!3 x ~!7 x ~ ~ x ~] [~!3 x ~!7 x ~!4]>")
  .velocity("<[1!8 .86!8] [.86!8 1!8]>")
  .s("supersaw").unison(3).spread(0).clip(1.6).gain(.37)
  .lpf(slider(480, 200, 3000)) // KNOB 2: opens the chord
  .lpq(2.7).lpenv(sine.range(.8, 3).slow(8)).lpd(.29).hpf(180)
  .decay(.5).sustain(0).release(.15)
  .delay(slider(.7, 0, .9)).delayfb(.6) // KNOB 3: its echoes
  .room(".45:2.9").orbit(2).mask("<0!4 1!28>")

// its filter takes 16 bars to open
acid: note(`<
  [a2 ~ a2 c3 ~ a2 e3 ~ d3 ~ a2 g3 ~ e3 c3 ~]
  [a2 ~ a2 c3 ~ a2 e3 ~ d3 ~ a3 g3 ~ e3 g3 a3]
>`).s("sawtooth").clip(.88).gain(.75).ftype("ladder")
  .lpf(slider(700, 200, 4000)) // KNOB 4: how much it screams
  .lpq(26).lpenv(sine.range(.3, 3.4).slow(32).late(16)).lpd(.25).lps(.4)
  .hpf(400).decay(.4).sustain(.5).release(.012)
  .delay(.25).delayfb(.6).orbit(2).mask("<0!8 1!20 0!4>")

all(lino)
