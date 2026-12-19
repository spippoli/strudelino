await import('http://localhost:8123/knob-slider.js')
setcpm(30)

$: note("<c2 c2 eb2 bb1>*8").s('sawtooth')
  .lpf(slider(600, 100, 8000)).lpq(slider(8, 0, 25))
  .decay(slider(0.2, 0.05, 1)).sustain(0)
  .gain(slider(0.7, 0, 1))

$: note("<[c4,eb4,g4] [bb3,d4,f4]>").s('triangle')
  .room(slider(0.4, 0, 1)).delay(slider(0.3, 0, 1)).gain(0.5)

$: s("bd*4, [~ hh]*4").gain(0.6)
