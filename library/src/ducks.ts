// SPDX-License-Identifier: AGPL-3.0-or-later
// Strudel's duckorbit on the Device: a note that names orbits turns down every note of theirs at its time (Orbit.duck in superdough's
// superdoughoutput.mjs). Also a note that plays in the browser does: its Block and the Device's share the orbits' numbers.
import type { Message } from './controls.ts';

/** The highest orbit that a duck record can name (protocol.md, section 7). */
export const LAST_ORBIT = 127;

/** An orbit to turn down: by how much, and the seconds it takes to come back. */
export interface Duck {
  orbit: number;
  attack: number;
  depth: number;
}

/** The names in a note's value. duckonset is only named: the Device goes down as Strudel does without it. */
export const DUCKING = ['duckorbit', 'duckattack', 'duckdepth', 'duckonset'] as const;

/** One value for all the orbits, or one for each: Strudel's "2:3" is a list. */
const list = (value: unknown): unknown[] => (value === undefined || value === null ? [] : [value].flat());

/** What a note of this value turns down, and what to say of it. */
export function ducks(value: Record<string, unknown>): { ducks: Duck[]; messages: Message[] } {
  const messages: Message[] = [];
  const found: Duck[] = [];
  const invalid = (name: string, given: unknown) =>
    messages.push({ key: `invalid ${name}`, message: `${name} takes a number, not "${String(given)}": the notes play without it.` });
  /** the values of a control, each its default if it is not a number */
  const read = (name: string, unset: number) => {
    const numbers = list(value[name]).map((v) => {
      const x = typeof v === 'string' && !v.trim() ? NaN : Number(v);
      if (!Number.isFinite(x)) invalid(name, v);
      return Number.isFinite(x) ? x : unset;
    });
    return (i: number) => numbers[i] ?? numbers[0] ?? unset; // (as Strudel: the first one, for the orbits without their own)
  };
  const orbits = list(value.duckorbit);
  if (!orbits.length) return { ducks: found, messages }; // (the others alone do nothing)
  const attack = read('duckattack', 0.1);
  const depth = read('duckdepth', 1);
  orbits.forEach((orbit, i) => {
    const n = typeof orbit === 'string' && !orbit.trim() ? NaN : Number(orbit);
    if (!Number.isFinite(n)) return invalid('duckorbit', orbit);
    if (Number.isInteger(n) && n >= 0 && n <= LAST_ORBIT) found.push({ orbit: n, attack: Math.max(0.002, attack(i)), depth: Math.min(1, Math.max(0, depth(i))) });
  });
  if (list(value.duckonset).some((v) => Number(v) !== 0)) {
    messages.push({ key: 'control duckonset', message: 'The Device does not play duckonset: the notes that go down do so at once.' });
  }
  return { ducks: found, messages };
}
