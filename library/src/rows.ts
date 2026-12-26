// SPDX-License-Identifier: AGPL-3.0-or-later
// The rows of the Device's screen (docs/adr/0006): the slider of each knob, with its name, its Block and its value as the
// code shows them. A row goes when it changes, at most 20 times a second, and the last one always goes.
import { type Binding, type Bindings, KNOBS } from './bindings.ts';
import { place } from './knobs.ts';
import { label } from './parts.ts';
import { type Row, ROW_VALUE } from './protocol.ts';

/** The least time between two sendings of the same row. */
export const EVERY_MS = 50;

export class Rows {
  private readonly bindings: Pick<Bindings, 'of' | 'all' | 'group' | 'groups'>;
  private readonly send: (row: Row) => boolean;
  private readonly guarded: (what: () => void) => void;
  /** An evaluation has told which sliders there are. */
  private known = false;
  /** What the Device has of each row, and when it went. */
  private readonly sent: { row?: string; at: number }[] = Array.from({ length: KNOBS }, () => ({ at: -Infinity }));
  private looking = false;
  private timer?: ReturnType<typeof setTimeout>;

  /**
   * `send`: gives a row to the Device. false: it has to wait. `guarded` runs what looks at the page later, when nobody is
   * there to catch what it throws.
   */
  constructor(bindings: Rows['bindings'], send: (row: Row) => boolean, guarded: (what: () => void) => void = (what) => what()) {
    this.bindings = bindings;
    this.send = send;
    this.guarded = guarded;
  }

  /** The Device has none of the rows. */
  connected() {
    for (const row of this.sent) row.row = undefined;
    this.changed();
  }

  evaluated() {
    this.known = true;
    this.changed();
  }

  /** Something that the rows show may have changed. Changes that come together are looked at once. */
  changed() {
    if (this.looking || !this.known) return;
    this.looking = true;
    queueMicrotask(() => {
      this.looking = false;
      if (this.known) this.guarded(() => this.look());
    });
  }

  stop() {
    this.known = false;
    clearTimeout(this.timer);
  }

  private look() {
    clearTimeout(this.timer);
    const now = performance.now();
    const waiting: number[] = [];
    // the one that has waited longest goes first: none is left behind when there is no room for all
    for (const k of [...this.sent.keys()].sort((a, b) => this.sent[a]!.at - this.sent[b]!.at)) {
      const sent = this.sent[k]!;
      const row = this.row(k);
      const text = JSON.stringify(row);
      if (text === sent.row) continue;
      const wait = sent.at + EVERY_MS - now;
      if (wait > 0) waiting.push(wait);
      else if (this.send(row)) Object.assign(sent, { row: text, at: now });
      else waiting.push(EVERY_MS);
    }
    if (waiting.length) this.timer = setTimeout(() => this.changed(), Math.min(...waiting));
  }

  private row(k: number): Row {
    const { group } = this.bindings;
    const groups = this.bindings.all().length ? this.bindings.groups : 0;
    const binding = this.bindings.of(k);
    const at = { row: k, group, groups };
    if (!binding) return { ...at, empty: true, soundOnly: false, position: 0, name: '', block: '', value: '' };
    const { text, value } = binding.slider!;
    const number = text === undefined ? value : Number(text);
    return {
      ...at, empty: false, soundOnly: text === undefined, ...called(binding),
      position: Math.round(16383 * place(binding.slider!, number)) || 0, value: short(text ?? String(number)),
    };
  }
}

/** The name of a slider, and of its Block: a `$:` Block goes by its first sound. */
function called({ around: { call, variable, block } }: Binding) {
  return { name: variable ?? call ?? 'slider', block: block ? (label(block.label.replace(/^_+|_+$/g, '')) ?? block.sound) : '' };
}

/** A number in as many digits as the screen has room for. */
function short(text: string) {
  for (let digits = ROW_VALUE; text.length > ROW_VALUE && digits; digits--) text = String(Number(Number(text).toPrecision(digits)));
  return text;
}
