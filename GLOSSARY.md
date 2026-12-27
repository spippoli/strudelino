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

**Group**:
Four Bindings, in the order of the code: those that the four knobs have at once. SELECT goes from one to the next.
_Avoid_: Bank, page

**Keys sound**:
A sound that a Block with `.keys()` gives to the Device's keys, and that no pattern plays. The keys can also play a Part's last sound.
_Avoid_: Preset, patch

**Block**:
One labelled pattern in the Strudel code, such as `bass:` or `$:`. It may play on the Device or in the browser.
_Avoid_: Line, track, Part

**Session**:
The number a page picks when it loads, to say hello to the Device. The Device follows one session at a time, the latest compatible hello's: that page is in control.
_Avoid_: Connection id, client

**Hello**:
The page's first message to the Device, with its protocol version and session. The Device's reply is the **welcome**.
_Avoid_: Handshake

**Question**:
The message the Device sends every second, which the page in control answers at once. The answers keep the session alive and measure the round trip.
_Avoid_: Ping, heartbeat, keepalive

**Device time**:
The Device's clock, in ticks of 0.25 ms since power-on, that questions and timed notes use.
_Avoid_: Timestamp, page time

**Notice**:
The small bar above the code that says why Blocks with `.lino()` cannot reach the Device and what to do, until they can. Strudel's log says it
too, once per evaluation.
_Avoid_: Warning, error
