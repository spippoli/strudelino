// SPDX-License-Identifier: AGPL-3.0-or-later
// The usage guide's whole sounds, as notes for the Device: the live strudel.cc reads the guide's own lines, and the
// Library's own code turns them into what it sends. The firmware's tests play them from firmware/tests/whole.json.
// `npm run guide-sounds` writes that file again after a change to the guide. Needs the network and a build.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import type { Device, Timed } from '../src/device.ts';
import { load } from '../src/load.ts';
import { editorPage } from './editor.ts';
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

interface Asked {
  value: Record<string, unknown>;
  begin: number;
  duration: number;
  lino: object;
}

const rounded = (x: number) => Number(x.toPrecision(5));

/** What the Library sends of these notes, whose times are in cycles, on a page with only what it needs. */
function played(haps: Asked[], cps: number): Row[] {
  const rows: Row[] = [];
  const device: Device = {
    state: 'connected', notice: () => undefined, why: () => undefined, goodbye() {}, release() {}, settings() {}, duck() {}, row: () => true, page: () => true, knob: () => true, keys: () => true,
    play: ({ at, part, sound, pitch, duration, gain, controls }: Timed) =>
      rows.push([Math.round(at * 4) / 4000, part, sound, rounded(pitch), rounded(duration),
        Object.fromEntries(Object.entries({ gain, ...controls }).map(([name, x]) => [name, rounded(x)]))]),
  };
  let play: ((hap: object, seconds: number, cps: number) => void) | undefined;
  const all = haps.map(({ value, duration, lino }) => ({ value, duration, context: { lino } }));
  class Pattern {
    onSchedule(schedule: typeof play, dominant: boolean) {
      if (dominant) play = schedule;
      return this;
    }
    withHap() { return this; }
    withState() { return this; }
    queryArc(begin: number) { return begin ? [] : all; }
    declare lino: () => Pattern;
  }
  const { page: editor } = editorPage();
  const page = {
    ...editor,
    Pattern, Hap: { prototype: { setContext() {} } }, logger: (message: string) => assert.fail(message),
    applyGainCurve: (level: number) => level, getClockBridge: () => ({ getPerformanceTime: (seconds: number) => seconds * 1000 }),
    registerControl: () => ({}),
    strudelMirror: {
      ...editor.strudelMirror, code: '', evaluate: async () => {}, stop() {},
      repl: {
        evaluate() {}, state: { activeCode: '', pending: false },
        scheduler: { started: false, setPattern() {}, setStarted() {}, now: () => 0 },
      },
    },
    InputEvent: Event,
  };
  load(page, '0.0.0', () => device);
  const { repl } = page.strudelMirror as any;
  const pattern = new Pattern();
  pattern.lino();
  repl.evaluate('');
  repl.scheduler.setPattern(pattern);
  all.forEach((hap, i) => play!(hap, haps[i]!.begin / cps, cps));
  return rows.sort((a, b) => a[0] - b[0]); // (those together stay in the order in which Strudel plays them)
}

/** The notes of each of these sounds, over CYCLES, read on the live strudel.cc. */
export async function read(browser: Browser, sounds: { name: string; code: string }[]): Promise<Record<string, Whole>> {
  const s = await openStrudel(browser, { address: ADDRESS, file: BUILT });
  const found: Record<string, Whole> = {};
  for (const { name, code } of sounds) {
    await s.page.evaluate(async (c) => {
      const { repl } = (globalThis as any).strudelMirror;
      await repl.evaluate(c, false);
    }, `await import('${ADDRESS}')\n${code}`);
    assert.equal(await s.evalError(), undefined, name);
    const { haps, cps } = await s.page.evaluate((cycles) => {
      const { scheduler } = (globalThis as any).strudelMirror.repl;
      const found = scheduler.pattern.queryArc(0, cycles).filter((h: any) => h.hasOnset() && h.context.lino?.sent);
      return {
        cps: Number(scheduler.cps),
        haps: found.map((h: any) => ({ value: h.value, begin: Number(h.whole.begin), duration: Number(h.duration), lino: h.context.lino })),
      };
    }, CYCLES);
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
