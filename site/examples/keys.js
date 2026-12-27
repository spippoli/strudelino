// @title Play the keys @by Strudelino @license CC0-1.0
await import('https://cdn.jsdelivr.net/npm/strudelino@{{LIBRARY}}')

setcpm(88/4)
lead: s("sine").fm(2).fmh(2).gain(.5)
  .decay(1).sustain(.4).release(.4).delay(.3).room(.4).keys()
chords: note("<[a3,c4,e4] [a3,c4,f4] [g3,c4,e4] [g3,b3,d4]>").s("sawtooth")
  .lpf(700).attack(.1).release(.1).gain(.2).room(.4).lino()
bass: note("<a1 f1 c2 g1>").struct("x ~ ~ x ~ ~ x ~").s("triangle").lino()
drums: s("bd ~ ~ bd bd ~ ~ ~, ~ sd ~ sd, hh*8").bank("garage").lino()
