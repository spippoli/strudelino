// @title Together @by Strudelino @license CC0-1.0
await import('https://cdn.jsdelivr.net/npm/strudelino@{{LIBRARY}}')

setcpm(118/4)

// a recorded piano, in the browser
piano: note("<[a3,c4,e4,g4] [a3,c4,e4,a4] [g3,c4,e4,g4] [g3,b3,d4,g4]>")
  .struct("x ~ ~ x ~ ~ x ~").s("piano").room(.3).gain(.5)

// on the FM-1
bass: note("<a1 f1 c2 g1>").struct("~ x ~ x ~ x x x").s("sawtooth")
  .lpf(500).lpenv(2).decay(.3).sustain(.5).distort(1).lino()
drums: s("bd*4, [~ cp]*2, [~ hh]*4").lino()
