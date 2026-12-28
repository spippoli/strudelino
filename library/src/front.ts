// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device's front panel as the page learns of it (protocol/protocol.md, section 9): plain MIDI on channel 16 into
// clicks of the encoders and presses of the buttons. An encoder sends a running count, not clicks, and every question
// repeats the counts, so that a message lost on the way costs nothing.

/** In the protocol's order: controllers 20 to 26. */
export const ENCODERS = ['KNOB 1', 'KNOB 2', 'KNOB 3', 'KNOB 4', 'SELECT', 'ALGORITHM', 'PRESETS'] as const;
export type Encoder = (typeof ENCODERS)[number];
/** Controllers 102 to 115. */
export const BUTTONS = ['PLAY', 'SAVE', 'HOME', 'FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO', 'OCT-', 'OCT+', 'ARP', 'SEQ', 'REC'] as const;
export type Button = (typeof BUTTONS)[number];

/** What happens on the Device's front panel, as it happens. */
export interface Hands {
  /** clicks: clockwise positive. at: when they reached the page, on its clock in ms */
  turned?(encoder: Encoder, clicks: number, at: number): void;
  pressed?(button: Button, down: boolean): void;
  /** A key of the keyboard: the MIDI note that it plays, with the octave shift. The Library asks for none, the self-test page does (site/). */
  key?(note: number, down: boolean): void;
  /** This page is in control from now: the Device has nothing of it yet. */
  connected?(): void;
}

const CHANNEL_16_CC = 0xbf;
const KEY_DOWN = 0x9f;
const KEY_UP = 0x8f;
const FIRST_ENCODER = 20;
const FIRST_BUTTON = 102;
/** A question may have left before a message that arrives ahead of it: only an encoder still for this long is repaired. */
const STILL_MS = 200;

export class Front {
  private readonly hands: Hands;
  private counts?: number[];
  private readonly movedAt = ENCODERS.map(() => -Infinity);

  constructor(hands: Hands) {
    this.hands = hands;
  }

  /** The counts of the welcome that gives this page the session: where the encoders are now, and no clicks. */
  begins(counts: readonly number[]) {
    this.counts = [...counts];
    this.movedAt.fill(-Infinity);
  }

  /** The counts of a question: the clicks whose messages were lost. */
  repeated(counts: readonly number[], at: number) {
    counts.forEach((count, k) => {
      if (at - this.movedAt[k]! >= STILL_MS) this.move(k, count, at);
    });
  }

  /** A plain message from the Device. What is not in the protocol does nothing on the page. */
  message([status, controller, value]: ArrayLike<number> & Iterable<number>, at: number) {
    if ((status === KEY_DOWN || status === KEY_UP) && controller !== undefined) this.hands.key?.(controller, status === KEY_DOWN);
    if (status !== CHANNEL_16_CC || controller === undefined || value === undefined) return;
    const encoder = controller - FIRST_ENCODER;
    if (encoder >= 0 && encoder < ENCODERS.length) {
      this.movedAt[encoder] = at;
      this.move(encoder, value, at);
    }
    const button = BUTTONS[controller - FIRST_BUTTON];
    if (button) this.hands.pressed?.(button, value > 0);
  }

  private move(k: number, count: number, at: number) {
    if (!this.counts) return;
    const clicks = ((((count - this.counts[k]! + 64) % 128) + 128) % 128) - 64;
    this.counts[k] = count;
    if (clicks) this.hands.turned?.(ENCODERS[k]!, clicks, at);
  }
}
