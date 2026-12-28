// SPDX-License-Identifier: AGPL-3.0-or-later
// The reconnection of the self-test: the cable comes out and goes back in, and a new session works by itself.
import { restarted } from '../../library/src/clock.ts';
import type { Question, Welcome } from '../../library/src/protocol.ts';

export interface Pull {
  /** s that the FM-1 was away */
  away: number;
  /** ms from its port, when the browser saw it again, to a question that came back answered. The plug itself cannot be seen. */
  back: number;
  /** Its clock began again: it did not stay on. */
  off: boolean;
}

export class Cable {
  private last?: { time: number; arrived: number };
  private went?: number;
  private came?: number;
  private off?: boolean;

  /** The browser has seen the FM-1 go. */
  get out() {
    return this.went !== undefined;
  }

  gone(now: number) {
    this.went ??= now;
  }

  /** Its port is there again. */
  port(now: number) {
    if (this.out) this.came ??= now;
  }

  /** Every question and welcome. */
  asked(q: Question | Welcome, arrived: number) {
    if (this.out && this.came === undefined) return; // (what was on its way when the cable came out)
    if (this.out && this.last) this.off ??= restarted(this.last, q, arrived);
    if (!this.out) this.last = { time: q.time, arrived };
  }

  /** The new session works. */
  works(now: number): Pull {
    return { away: ((this.came ?? now) - (this.went ?? now)) / 1000, back: now - (this.came ?? now), off: this.off ?? false };
  }
}
