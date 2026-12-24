// SPDX-License-Identifier: AGPL-3.0-or-later
// Why the Device let this page go, for the log. The Device asks every second and lets a page go after five seconds
// without an answer (protocol/protocol.md, section 5). What the page saw of those seconds tells where the messages
// stopped: spippoli/strudelino#82, where it happened once and nothing was left to read.

const TICKS_PER_MS = 4;
const WRAP = 2 ** 28; // Device time, in ticks
/** Questions come every second: one this late is a silence. */
const LATE_MS = 2500;
/** A silence explains a session lost at most this long after it ended. */
const RECENT_MS = 2000;
/** Device time and the page's may differ by this much between two questions, for reasons other than a silence. */
const APART_MS = 500;

interface Asked {
  question: number;
  /** Device time when it left, 28 bits */
  time: number;
}

export class Silence {
  private last?: Asked & { arrived: number };
  private found?: { text: string; until: number };

  /** Every question and welcome, with its arrival's time stamp and the time now, which is later if the page was busy. */
  asked({ question, time }: Asked, arrived: number, now: number) {
    const last = this.last;
    this.last = { question, time, arrived };
    const found = last && now <= (this.found?.until ?? -Infinity) ? this.found : undefined;
    this.found = found; // (the rest of a burst does not hide the silence before it)
    if (!last || found) return;
    const quiet = arrived - last.arrived;
    const passed = ((((time - last.time) % WRAP) + WRAP) % WRAP) / TICKS_PER_MS; // on the Device
    const held = now - arrived;
    const say = (text: string) => (this.found = { text, until: now + RECENT_MS });
    const seconds = (ms: number) => `${Math.round(ms / 1000)} seconds`;
    if (passed > quiet + APART_MS) say('it restarted');
    else if (held > LATE_MS) say(`this page did not run for ${seconds(held)}`);
    else if (quiet <= LATE_MS) return;
    else if (passed < quiet - APART_MS) say(`its messages were held up for ${seconds(quiet)} on the way here`);
    else if (question === ((last.question + 1) & 127)) say(`it sent nothing for ${seconds(quiet)}`);
    else say(`its messages of ${seconds(quiet)} were lost on the way here`);
  }

  /** What the log says when a question shows that the Device has let this page go. */
  why() {
    return this.found?.text ?? 'its messages came through, but no answer reached it';
  }
}
