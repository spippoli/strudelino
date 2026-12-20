# Patterns travel as timed SysEx bundles, everything immediate as plain MIDI

The Library sends notes in SysEx bundles. Each note carries its Part, its complete sound, its length and the time at
which the Device must play it. Encoders, buttons and keys are ordinary MIDI channel messages.

We chose this because a chord sent when it is due arrives spread out, by up to about 30 ms on a busy Device (simulated
with `fm1-base`'s own queue code). Strudel hands events over at least 142 ms early (measured with Felucca), so a time
stamp hides the spread without adding delay. A note that knows its length also cannot hang when the page closes.

This was decided before testing it, then confirmed on an FM-1 from the live strudel.cc. No frame was lost at 90 % load,
the clocks stayed within 0.8 ms for ten minutes, and the gap between notes varied by 0.05 ms, against 2.9 ms for notes
played on arrival. The fallback, the same notes without a time, is not needed.

After the first release the protocol only grows by additions. A shared pattern loads an exact Library version forever
(ADR 0003), so newer firmware must keep playing what older Libraries send.

## Considered Options

- **Plain MIDI, CC and NRPN**: the least work and playable by any software, but chords spread most, and a lost or
  cancelled note-off leaves a note hanging.
- **One SysEx per note, played on arrival**: no hanging notes and no shared clock, but a busy page or screen is heard.
- **Breaking the protocol at major versions**: simpler firmware, but already shared patterns would fall silent.

## Consequences

- The Library and the Device must share a clock, and the Device must hold notes that are waiting.
- SysEx must be read in the USB interrupt: `fm1-base`'s normal path takes one frame per screen pass and falls behind.
  Until `fm1-base` offers a clean way, this relies on one of its private variables at the pinned commit.
- On Linux, bytes sent faster than the Device reads them are lost without an error: about 270 notes a second with rich
  sounds at 90 % load. The Library must stay well below that.
- On Stop, waiting notes are dropped and held ones are released. When the page closes, notes already sent play to their
  end.
- A held note follows a knob through the page, so only the Library owns the value. In a blind test the user heard no
  difference from applying it on the Device at once. The Library must answer the click at once and not wait for the page
  to draw: a covered window stops drawing.
- Newer Libraries still play on older firmware, without the controls it does not know, and suggest an update.
- Stock `.midi()` works without the Library in a small form, where notes can still hang.
