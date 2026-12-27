// SPDX-License-Identifier: AGPL-3.0-or-later
// The site's pages as the tests read them: their sections, their tables and their code. Without a name, the Reference (site/pages/reference.md).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';


/** What is under a heading, up to the next one of its level or above. */
export function section(heading: string, page = 'reference'): string {
  const text = readFileSync(new URL(`../../site/pages/${page}.md`, import.meta.url), 'utf8');
  const [, marks, rest] = new RegExp(`^(#+) ${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n([^]*)`, 'm').exec(text) ?? assert.fail(`${page}.md has no "${heading}"`);
  return rest!.split(new RegExp(`^#{1,${marks!.length}} `, 'm'))[0]!;
}

/** The blocks of code of a text. */
export const blocks = (text: string) => [...text.matchAll(/^```js.*\n([^]*?)^```$/gm)].map(([, code]) => code!);

/** The patterns under a heading, each to play by itself: a blank line divides one from the next. Without the comments. */
export const patterns = (heading: string) =>
  blocks(section(heading)).flatMap((code) => code.split('\n\n')).map((code) => code.replace(/^\/\/.*\n/gm, '').trim());

/** The rows of the first table of a text, by the names of its columns. */
export function table(text: string): Record<string, string>[] {
  const cells = (line: string) => line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
  const [head, , ...rows] = /(?:^\|.*\n)+/m.exec(text)![0].trimEnd().split('\n').map(cells);
  return rows.map((row) => (assert.equal(row.length, head!.length, row.join()), Object.fromEntries(row.map((cell, k) => [head![k], cell]))));
}

/** The names in `backticks`, in their order. */
export const names = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map(([, name]) => name!);
