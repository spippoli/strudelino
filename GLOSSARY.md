# Strudelino

Playing an M-VAVE FM-1 synthesizer from Strudel patterns, and acting on Strudel code from the synthesizer's own controls.

## Language

**Device**:
A physical M-VAVE FM-1 running the Strudelino firmware.
_Avoid_: Synth, board, FM-1 (when the firmware matters)

**Library**:
The code loaded into strudel.cc that connects Strudel to the Device.
_Avoid_: Plugin, driver, bridge

**Engine**:
One way of generating sound on the Device.
_Avoid_: Synth, instrument, algorithm

**Part**:
One independent sound on the Device, with its own Engine. Never a Strudel pattern.
_Avoid_: Track, channel, voice

**Kit**:
One of the Device's sets of drum sounds.
_Avoid_: Bank, preset

**Binding**:
The link between a knob on the Device and a slider in the Strudel code. It follows the slider when the code changes.
_Avoid_: Mapping, assignment

**Block**:
One labelled pattern in the Strudel code, such as `bass:` or `$:`. It may play on the Device or in the browser.
_Avoid_: Line, track, Part
