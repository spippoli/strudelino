// SPDX-License-Identifier: AGPL-3.0-or-later
// The usage guide's whole sounds, as notes for the Device: the live strudel.cc reads the guide's own lines, and the
// Library's own code turns them into what it sends. The firmware's tests play them from firmware/tests/whole.json.
// `npm run guide-sounds` writes that file again after a change to the guide. Needs the network and a build.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import { type Asked, read as readCode, sent } from './offline.ts';
import { openStrudel } from './strudel-page.ts';

const BUILT = fileURLToPath(new URL('../dist/strudelino.min.js', import.meta.url));
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0';
const GUIDE = new URL('../../docs/usage.md', import.meta.url);
export const WHOLE = new URL('../../firmware/tests/whole.json', import.meta.url);
/** How long the guide's sounds are, before they repeat, in cycles. */
export const CYCLES = 4;

/** A note as whole.json keeps it: seconds from the start, Part, sound, MIDI note, seconds, and the controls in their units. */
export type Row = [number, number, string, number, number, Record<string, number>];

/** The sounds of the guide: their names, as rave_stab, and their code. */
export function guideSounds(): { name: string; code: string }[] {
  const section = readFileSync(GUIDE, 'utf8').split('## 17. Sounds to start from')[1]!;
  return section.split('\n### ').slice(1).map((part) => ({
    name: part.split('\n')[0]!.toLowerCase().replaceAll(' ', '_'),
    code: part.match(/```js\n([^]*?)```/)![1]!.trim(),
  }));
}

/** A whole sound: how long it is before it repeats, in seconds, and its notes. */
export interface Whole {
  seconds: number;
  notes: Row[];
}

const rounded = (x: number) => Number(x.toPrecision(5));

/** What the Library sends of these notes, as rows. */
const played = (haps: Asked[], cps: number): Row[] => sent(haps, cps).map(({ at, part, sound, pitch, duration, gain, controls }): Row =>
  [Math.round(at * 4) / 4000, part, sound, rounded(pitch), rounded(duration),
    Object.fromEntries(Object.entries({ gain, ...controls }).map(([name, x]) => [name, rounded(x)]))])
  .sort((a, b) => a[0] - b[0]); // (those together stay in the order in which Strudel plays them)

/** The notes of each of these sounds, over CYCLES, read on the live strudel.cc. */
export async function read(browser: Browser, sounds: { name: string; code: string }[]): Promise<Record<string, Whole>> {
  const s = await openStrudel(browser, { address: ADDRESS, file: BUILT });
  const found: Record<string, Whole> = {};
  for (const { name, code } of sounds) {
    const { haps, cps } = await readCode(s, `await import('${ADDRESS}')\n${code}`, CYCLES);
    found[name] = { seconds: rounded(CYCLES / cps), notes: played(haps, cps) };
  }
  return found;
}

/** As the file keeps them, a note a line. */
export const written = (sounds: Record<string, Whole>) => `{\n${Object.entries(sounds).map(([name, { seconds, notes }]) =>
  `"${name}": {"seconds": ${seconds}, "notes": [\n${notes.map((row) => JSON.stringify(row)).join(',\n')}\n]}`).join(',\n')}\n}\n`;

if (import.meta.main) {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  try {
    writeFileSync(WHOLE, written(await read(browser, guideSounds())));
  } finally {
    await browser.close();
  }
}
