// SPDX-License-Identifier: AGPL-3.0-or-later
// The songs of the site's examples, whole: the live strudel.cc reads them, and the firmware in the simulator plays them much faster than real time.
//   npm run render-songs -- DIR [NAME...]
// writes DIR/techno.wav and the others, once through and the last echoes, as a computer records them over USB. Any other example can be named too.
// Needs the network, a build, and `make setup simulator` in firmware/.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Browser, chromium } from 'playwright-core';
import { ADDRESS, FILE } from './hands.ts';
import { type Asked, read, render, type Sent, sent, sliders, withKnobs } from './offline.ts';
import * as recording from './recording.ts';
import { openStrudel } from './strudel-page.ts';

/** Each one with its Kit. */
export const SONGS = { techno: 'techno', trance: 'trance', garage: 'garage', punk: 'punk' };
/** The longest round that is looked for, in cycles. */
const LONGEST = 64;
/** What is left to hear after the last note, in s. */
const TAIL = 3;

export interface Song {
  name: string;
  code: string;
  cps: number;
  /** how many cycles it lasts, before it goes round */
  cycles: number;
  seconds: number;
  /** its Blocks, by their labels, in the order of the code: the first six have a mute button */
  blocks: string[];
  /** once through */
  notes: Sent[];
  /** its last four cycles and the first four of the next round, from 0 */
  seam: Sent[];
  /** the same with some sliders at other values, by their order */
  turned(to: Record<number, number>): Promise<Sent[]>;
}

/** What is played in each cycle, as text. */
const perCycle = (haps: Asked[], cycles: number) => {
  const all: string[][] = Array.from({ length: cycles }, () => []);
  const near = (_: string, x: unknown) => (typeof x === 'number' ? Number(x.toFixed(6)) : x);
  for (const { value, begin, duration, lino } of haps) all[Math.floor(begin + 1e-9)]!.push(JSON.stringify([begin % 1, duration, lino.block, value], near));
  return all.map((notes) => notes.sort().join('\n'));
};

/** Reads examples on one page of the live strudel.cc. */
export async function open(browser: Browser) {
  const s = await openStrudel(browser, { address: ADDRESS, file: FILE });
  return async (name: string): Promise<Song> => {
    const code = readFileSync(new URL(`../../site/examples/${name}.js`, import.meta.url), 'utf8').replace(/strudelino@\{\{LIBRARY\}\}/, ADDRESS.split('/').at(-1)!);
    const { haps, cps } = await read(s, code, 2 * LONGEST);
    const played = perCycle(haps, 2 * LONGEST);
    const cycles = 1 + Array.from({ length: LONGEST }, (_, k) => k + 1).findIndex((n) => played.every((notes, k) => k + n >= played.length || notes === played[k + n]));
    assert.ok(cycles, `${name} does not go round in ${LONGEST} cycles`);
    const part = (all: Asked[], from: number, to: number) => {
      const some = all.filter(({ begin }) => begin >= from && begin < to).map((hap) => ({ ...hap, begin: hap.begin - from }));
      return withKnobs(sent(some, cps), some, code);
    };
    return {
      name, code, cps, cycles, seconds: cycles / cps, notes: part(haps, 0, cycles), seam: part(haps, cycles - 4, cycles + 4),
      blocks: [...code.matchAll(/^(\w+):/gm)].map(([, label]) => label!),
      turned: async (to) => part((await read(s, code, cycles, to)).haps, 0, cycles),
    };
  };
}

export { render, sliders };

if (import.meta.main) {
  const [dir, ...names] = process.argv.slice(2);
  if (!dir) throw new Error('npm run render-songs -- DIR [NAME...]');
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  const songs: Song[] = [];
  try {
    const song = await open(browser);
    for (const name of names.length ? names : Object.keys(SONGS)) songs.push(await song(name));
  } finally {
    await browser.close();
  }
  await Promise.all(songs.map(async ({ name, notes, cycles, seconds }) => {
    const { file } = await render(join(resolve(process.env.INIT_CWD ?? '.', dir), `${name}.wav`), notes, seconds + TAIL);
    const { loudness, peak } = recording.level(file);
    console.log(`${file}: ${cycles} bars, ${seconds.toFixed(1)} s and ${TAIL} of echoes, ${loudness.toFixed(1)} LUFS, peak ${peak.toFixed(1)} dBFS`);
  }));
}
