// SPDX-License-Identifier: AGPL-3.0-or-later
// `.keys()`: a Block that ends with it is silent, and is a sound for the Device's keys (protocol/protocol.md, keys sound). The Device
// chooses among them with PRESETS, and plays them by itself.
import { type Line, label } from './parts.ts';
import { type KeysSound, ROW_TEXT } from './protocol.ts';

/** The most that the Device keeps. */
export const SOUNDS = 4;
/** How long they wait when too many frames went to the Device, in ms. */
const AGAIN_MS = 20;
/** At the latest this long after an evaluation, in ms, if nothing says that its sliders are known. */
const SETTLED_MS = 100;

/** The first note of a Block that ends with .keys(). */
export interface Source {
  value: unknown;
  context?: { lino?: Line };
}

/**
 * Their names on the Device's screen: the label, or the sound of a Block without one. The Device knows them by their names, so that
 * two never have the same.
 */
export function names(blocks: { line: Line; sound: string }[]): string[] {
  const given = new Set<string>();
  return blocks.map(({ line, sound }) => {
    const whole = label(line.block) ?? sound;
    let name = whole.slice(0, ROW_TEXT);
    for (let n = 2; given.has(name); n++) name = `${whole.slice(0, ROW_TEXT - 1 - String(n).length)} ${n}`;
    given.add(name);
    return name;
  });
}

export class Keys {
  private readonly make: (sources: Source[]) => KeysSound[];
  private readonly send: (sounds: KeysSound[]) => boolean;
  private sources?: Source[]; // undefined: no evaluation has told which there are
  private sent?: string; // what the Device has
  private timer?: ReturnType<typeof setTimeout>;

  /** `make`: what the Device needs of each. `send`: gives them all to it. false: they have to wait. */
  constructor(make: Keys['make'], send: Keys['send']) {
    this.make = make;
    this.send = send;
  }

  /** What is about to play has these. They go when its sliders are known: look() comes then. */
  evaluated(sources: Source[]) {
    this.sources = sources;
    this.later(SETTLED_MS);
  }

  /** The Device may have none of them. */
  connected() {
    this.sent = undefined;
    this.look();
  }

  look() {
    clearTimeout(this.timer);
    if (!this.sources) return;
    const sounds = this.make(this.sources);
    const text = JSON.stringify(sounds);
    if (text === this.sent) return;
    if (this.send(sounds)) this.sent = text;
    else this.later(AGAIN_MS);
  }

  private later(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.look(), ms);
    (this.timer as { unref?(): void }).unref?.(); // (in Node, for the tests)
  }
}
