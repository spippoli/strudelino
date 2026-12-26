// SPDX-License-Identifier: AGPL-3.0-or-later
// Which of the Device's synth Parts plays each line (docs/adr/0003). The drums have a Part of their own, which is not chosen here. A Part chosen by hand, as in .lino(2), always
// wins. Otherwise a line is known by its Block's label, or else by its sound, and lines with the same name share a Part.

/** The Device's synth Parts are 1 to PARTS. */
export const PARTS = 4;
const ALL = Array.from({ length: PARTS }, (_, i) => i + 1);

/** What a note carries, in its context, about the line it comes from. */
export interface Line {
  /** Strudel's name of its Block: the label, or '$' and a number for $: Blocks, or nothing without either. */
  block?: string;
  /** It went through .lino(). */
  sent?: true;
  /** The Part chosen by hand. */
  part?: number;
  /** It went through .keys(): it only gives the Device's keys a sound. */
  keys?: true;
}

/** What .lino(n) takes: a Part, or nothing. Throws, which stops the evaluation with the message in Strudel's log. */
export function byHand(part: unknown): number | undefined {
  if (part === undefined) return undefined;
  if (typeof part === 'number' && Number.isInteger(part) && part >= 1 && part <= PARTS) return part;
  const given = typeof part === 'object' && part ? 'a pattern or an object' : typeof part === 'string' ? `'${part}'` : String(part);
  throw new Error(`[lino] .lino() takes a Part from 1 to ${PARTS}, such as .lino(2), or nothing: ${given} is not one.`);
}

/**
 * The label of a Block, or undefined without one: `$:` Blocks are only numbered, and the numbers change on edit.
 * Strudel plays alone the Blocks whose name starts with S: `Sbass:` is still `bass:`.
 */
export function label(block: string | undefined) {
  if (!block || block.includes('$')) return undefined;
  return block.length > 1 && block.startsWith('S') ? block.slice(1) : block;
}

export interface Place {
  part: number;
  /** For a line that found no Part of its own: who it is, for the log. */
  sharing?: string;
}

/**
 * Gives Parts to lines, one evaluation after the other. `plan` comes first, with what the new evaluation plays, so that
 * Parts follow the order of the Blocks and not which note comes first. `place` then answers for each note, and gives a
 * Part to a line that the plan did not see.
 */
export class Parts {
  /** The automatic lines of this evaluation. */
  #now = new Map<string, Place>();
  /** The Parts chosen by hand in this evaluation. */
  #hand = new Set<number>();
  /** The lines that end with .keys(). */
  #keys = new Map<string, Place>();
  /** The last Part of every line there has been, the most recent last. */
  #last = new Map<string, number>();

  /** A new evaluation, whose lines are `lines`, with their sounds. */
  plan(lines: Iterable<{ line: Line; sound: string }>) {
    const before = this.#now;
    this.#now = new Map();
    this.#hand = new Set();
    const names = new Map<string, string>(); // and who they are, for the log
    for (const { line, sound } of lines) {
      if (line.part) this.#hand.add(line.part);
      else names.set(...name(line, sound));
    }
    const keep = (which: (key: string) => boolean) => {
      for (const key of names.keys()) {
        const part = this.#last.get(key);
        if (part && !this.#now.has(key) && which(key) && this.#free().includes(part)) this.#give(key, { part });
      }
    };
    keep((key) => before.has(key) && !before.get(key)!.sharing); // no line that comes, or comes back, moves these
    keep(() => true);
    for (const [key, who] of names) if (!this.#now.has(key)) this.#find(key, who);
  }

  /** Where a note of `line` plays. */
  place(line: Line, sound: string): Place {
    if (line.part) return { part: line.part };
    const [key, who] = name(line, sound);
    return this.#now.get(key) ?? this.#find(key, who);
  }

  /**
   * Parts for the lines that end with .keys(), after `plan`: one that no line of the patterns has, or one to share. A line of the patterns
   * never moves for them.
   */
  planKeys(lines: { line: Line; sound: string }[]): Place[] {
    const before = this.#keys;
    const all = lines.map(({ line, sound }) => ({ line, name: name(line, sound) }));
    const free = () => {
      const taken = [...this.#keys.values()].map((place) => place.part);
      return this.#byRest(this.#free().filter((part) => !taken.includes(part)));
    };
    this.#keys = new Map();
    for (const { line, name: [key] } of all) {
      const part = before.get(key)?.part;
      if (!line.part && part && free().includes(part)) this.#keys.set(key, { part });
    }
    return all.map(({ line, name: [key, who] }) => {
      if (line.part) return { part: line.part };
      const [part] = free();
      const place = this.#keys.get(key) ?? (part ? { part } : { part: before.get(key)?.part ?? this.#lightest(), sharing: who });
      this.#keys.set(key, place);
      return place;
    });
  }

  /** These Parts, the one unused for longest first, so that a muted Block is likely to find its Part again. */
  #byRest(parts: number[]) {
    const recent = [...this.#last.values()];
    return parts.sort((a, b) => recent.lastIndexOf(a) - recent.lastIndexOf(b) || a - b);
  }

  #lightest() {
    const lines = [...this.#hand, ...[...this.#now.values()].map((place) => place.part)];
    const load = (p: number) => lines.filter((other) => other === p).length;
    return [...ALL].sort((a, b) => load(a) - load(b) || a - b)[0]!;
  }

  #free() {
    const used = new Set([...this.#hand, ...[...this.#now.values()].map((place) => place.part)]);
    return ALL.filter((part) => !used.has(part));
  }

  #give(key: string, place: Place) {
    this.#now.set(key, place);
    this.#last.delete(key);
    this.#last.set(key, place.part);
    return place;
  }

  /** A Part for a line that cannot keep its own. */
  #find(key: string, who: string) {
    const ofKeys = new Set([...this.#keys.values()].map((place) => place.part));
    const free = this.#byRest(this.#free());
    const part = free.find((p) => !ofKeys.has(p)) ?? free[0];
    if (part) return this.#give(key, { part });
    return this.#give(key, { part: this.#last.get(key) ?? this.#lightest(), sharing: who });
  }
}

/** What a line is known by, and how the log calls it. */
export function name(line: Line, sound: string): [key: string, who: string] {
  const named = label(line.block);
  return named ? [`label ${named}`, `"${named}"`] : [`sound ${sound}`, `the Blocks without a label that play "${sound}"`];
}
