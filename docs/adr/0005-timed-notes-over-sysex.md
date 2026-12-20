# Patterns travel as timed SysEx bundles, everything immediate as plain MIDI

The Library sends notes in SysEx bundles. Each note carries its Part, its complete sound, its length and the time at
which the Device must play it. Encoders, buttons and keys are ordinary MIDI channel messages.

We chose this because a chord sent when it is due arrives spread out, by up to about 30 ms on a busy Device (simulated
with `fm1-base`'s own queue code). Strudel hands events over at least 142 ms early (measured with Felucca), so a time
stamp hides the spread without adding delay. A note that knows its length also cannot hang when the page closes.

This was decided before testing it on an FM-1. If the shared clock proves unreliable, the same notes are sent without a
time and play on arrival.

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
- On Stop, waiting notes are dropped and held ones are released. When the page closes, notes already sent play to their
  end.
- A held note follows a knob through the page, so only the Library owns the value. Applying the knob on the Device at
  once can be added later.
- Newer Libraries still play on older firmware, without the controls it does not know, and suggest an update.
- Stock `.midi()` works without the Library in a small form, where notes can still hang.
