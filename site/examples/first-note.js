// @title First note @by Strudelino @license CC0-1.0
await import('https://cdn.jsdelivr.net/npm/strudelino@{{LIBRARY}}')

note("<[a2 e3 a3 c4] [f2 c3 f3 a3] [c3 g3 c4 e4] [g2 d3 g3 b3]>*2")
  .s("supersaw")
  .lpf(1500)
  .room(.4)
  .lino()
