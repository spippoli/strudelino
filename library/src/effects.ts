// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device has one delay and one reverb for everything (docs/adr/0004). Their settings are those of the latest note that uses each, so Blocks that ask
// for different ones are told. The delay's time follows Strudel's tempo here: the Device knows only seconds.
import type { Message } from './controls.ts';

/** The settings that all the Blocks share: the effect and its send, and what protocol.md gives to a note that does not say it. */
const SHARED: Record<string, { effect: string; send: string; unset?: number }> = {
  delaytime: { effect: 'delay', send: 'delay' },
  delayfeedback: { effect: 'delay', send: 'delay', unset: 0.5 },
  roomsize: { effect: 'reverb', send: 'room', unset: 2 },
};
/** The longest delay, in s. */
export const LONGEST = 1;
/** Strudel's delay without a delaytime, as a part of a cycle. */
export const SYNC = 3 / 16;

export class Effects {
  /** What each Block asked for last, in this evaluation. */
  #asked = new Map<string, Map<string, number>>();
  /** The delay's time on the Device, when it comes from the tempo: a part of a cycle, and the seconds it was. */
  #synced: { sync: number; seconds: number } | undefined;

  /** A new evaluation. */
  evaluated() {
    this.#asked.clear();
  }

  /** A note of `block` that goes to the Device, with these controls. sync: the part of a cycle that its delaytime is, if it is one. */
  note(block: string, controls: Record<string, number>, sync: number | undefined): Message[] {
    const messages: Message[] = [];
    if (controls.delay) this.#synced = sync === undefined ? undefined : { sync, seconds: controls.delaytime! };
    for (const [setting, { effect, send, unset }] of Object.entries(SHARED)) {
      const value = controls[setting] ?? unset;
      if (!controls[send] || value === undefined) continue;
      const asked = this.#asked.get(setting) ?? new Map<string, number>();
      this.#asked.set(setting, asked.set(block, value));
      const other = [...asked].find(([name, v]) => name !== block && Math.abs(v - value) > 0.001);
      if (!other) continue;
      messages.push({
        key: `shared ${setting}`,
        message: `The Device has one ${effect} for all: ${[other[0], block].sort().join(' and ')} ask for a different ${setting}, ` +
          `and the latest note with ${send} decides.`,
      });
    }
    return messages;
  }

  /** The tempo now. What the Device needs to follow it, if the delay's time comes from it and has changed. */
  tempo(cps: number): { delaytime: number } | undefined {
    if (!this.#synced || !(cps > 0)) return undefined;
    const seconds = Math.min(LONGEST, this.#synced.sync / cps);
    if (Math.abs(seconds - this.#synced.seconds) < 0.0005) return undefined;
    this.#synced.seconds = seconds;
    return { delaytime: seconds };
  }
}
