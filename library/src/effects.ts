// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device has one delay for everything (docs/adr/0004). Its settings are those of the latest note that uses it, so Blocks that ask
// for different ones are told. The delay's time follows Strudel's tempo here: the Device knows only seconds.
import type { Message } from './controls.ts';

/** The settings that all the Blocks share, and the effect that each one belongs to. */
const SHARED = { delaytime: 'delay', delayfeedback: 'delay' } as const;
type Setting = keyof typeof SHARED;
/** What a note has when it does not say it, as protocol.md has it. */
const DEFAULTS: Partial<Record<Setting, number>> = { delayfeedback: 0.5 };
/** The longest delay, in s. */
export const LONGEST = 1;
/** Strudel's delay without a delaytime, as a part of a cycle. */
export const SYNC = 3 / 16;

export class Effects {
  /** What each Block asked for last, in this evaluation. */
  #asked = new Map<Setting, Map<string, number>>();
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
    for (const [setting, effect] of Object.entries(SHARED) as [Setting, string][]) {
      const value = controls[setting] ?? DEFAULTS[setting];
      if (!controls[effect] || value === undefined) continue;
      const asked = this.#asked.get(setting) ?? new Map<string, number>();
      this.#asked.set(setting, asked.set(block, value));
      const other = [...asked].find(([name, v]) => name !== block && Math.abs(v - value) > 0.001);
      if (!other) continue;
      messages.push({
        key: `shared ${setting}`,
        message: `The Device has one ${effect} for all: ${[other[0], block].sort().join(' and ')} ask for a different ${setting}, and the latest note with ${effect} decides.`,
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
