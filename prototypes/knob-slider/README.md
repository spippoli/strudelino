# PROTOTYPE: a knob that moves a slider on strudel.cc

Throwaway code for [Prototype a knob moving a slider on strudel.cc](https://github.com/spippoli/strudelino/issues/5).
Question: does turning a knob feel as if it were turning the slider in the code?

    python3 prototypes/knob-slider/serve.py

Open <http://localhost:8123/> in Chrome. It opens strudel.cc with `pattern.js`. Press play, then allow local network
and MIDI access. The panel switches between the behaviours to compare.

Knob source: an FM-1 running the unmodified `fm1-base` template, which reports its encoders to a screen reader
(`F0 7D 53 52`). Nothing is written to its flash. Without it, use the mouse wheel over a knob in the panel.
