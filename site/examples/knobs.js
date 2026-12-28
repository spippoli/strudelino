// @title Four knobs @by Strudelino @license CC0-1.0
await import('https://cdn.jsdelivr.net/npm/strudelino@{{LIBRARY}}')

setcpm(126/4)
acid: note("a1 a1 a2 a1 c2 a1 g2 a1 a1 e2 a1 a2 a1 c2 d2 g1").s("sawtooth")
  .lpf(slider(500, 100, 5000))  // KNOB 1: darker or brighter
  .lpq(slider(8, 0, 20))        // KNOB 2: how much it rings
  .distort(slider(0, 0, 3))     // KNOB 3: rougher
  .delay(slider(.3))            // KNOB 4: echoes
  .lpenv(2).decay(.2).sustain(.3).lino()
drums: s("bd*4, [~ cp]*2, [~ hh]*4").lino()
