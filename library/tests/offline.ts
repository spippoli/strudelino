// SPDX-License-Identifier: AGPL-3.0-or-later
// What the Library sends of a pattern, without playing it: the live strudel.cc reads the code, and the Library's own code turns its notes into what the
// Device gets. And the firmware in the simulator that plays them all, faster than real time.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { movedBy } from '../src/controls.ts';
import { type Device, FIXED_LATENCY_MS, type Timed } from '../src/device.ts';
import type { Duck } from '../src/ducks.ts';
import { load } from '../src/load.ts';
import * as protocol from '../src/protocol.ts';
import { editorPage } from './editor.ts';
import { SIMULATOR } from './simulator.ts';
import type { openStrudel } from './strudel-page.ts';

/** A note as Strudel gives it. Its times are in cycles. */
export interface Asked {
  value: Record<string, unknown>;
  begin: number;
  duration: number;
  /** what .lino() left on it */
  lino: { block?: string };
  /** the slider()s that it was made with, by id, and what each one gave */
  marks: Record<string, unknown>;
}

/** A note as the Library sends it, with the orbits that it turns down. */
export type Sent = Timed & { block?: string; ducks: Duck[] };

const MARK = 'strudelino.'; // (held.ts)

/** Evaluates `code` on an open strudel.cc, without playing it: its notes over so many cycles, and its tempo. `turned`: sliders at other values, by their order. */
export async function read(s: Awaited<ReturnType<typeof openStrudel>>, code: string, cycles: number, turned: Record<number, number> = {}) {
  await s.page.evaluate((c) => {
    const { strudelMirror: mirror } = globalThis as any;
    mirror.setCode(c); // (its sliders go in the editor)
    return mirror.repl.evaluate(c, false);
  }, code);
  assert.equal(await s.evalError(), undefined, code);
  return s.page.evaluate(([cycles, turned, mark, ids]) => {
    const g = globalThis as any;
    for (const [k, value] of Object.entries(turned)) g.sliderValues[ids[Number(k)]!] = value;
    const { scheduler } = g.strudelMirror.repl;
    const found = scheduler.pattern.queryArc(0, cycles).filter((h: any) => h.hasOnset() && h.context.lino?.sent);
    return {
      cps: Number(scheduler.cps),
      haps: found.map((h: any): Asked => ({
        value: h.value, begin: Number(h.whole.begin), duration: Number(h.duration), lino: h.context.lino,
        marks: Object.fromEntries(Object.entries(h.context).filter(([key]) => key.startsWith(mark)).map(([key, value]) => [key.slice(mark.length), value])),
      })),
    };
  }, [cycles, turned, MARK, sliders(code).map(({ id }) => id)] as const);
}

/** The slider()s of the code, by their order: Strudel's name for each, the control that it is all of, if there is one, and its range. */
export const sliders = (code: string) => [...code.matchAll(/(?:\.(\w+)\()?\bslider\(([^)]*)\)/g)].map((m) => {
  const [value = 0, min = 0, max = 1] = m[2]!.split(',').map(Number);
  return { id: `slider_${m.index + m[0].length - m[2]!.length - 1}`, control: m[1], value, min, max };
});

/** What the Library sends of these notes, on a page with only what it needs. In the order in which Strudel plays those that are together. */
export function sent(haps: Asked[], cps: number): Sent[] {
  const all: Sent[] = [];
  let ducks: Duck[] = [], asked: Asked;
  const device: Device = {
    state: 'connected', notice: () => undefined, why: () => undefined, goodbye() {}, release() {}, settings() {}, row: () => true, page: () => true, knob: () => true, keys: () => true,
    duck: (_at, duck) => void ducks.push(duck),
    play: (note) => void all.push({ ...note, block: asked.lino.block, ducks }),
  };
  let play: ((hap: object, seconds: number, cps: number) => void) | undefined;
  const played = haps.map(({ value, duration, lino }) => ({ value, duration, context: { lino } }));
  class Pattern {
    onSchedule(schedule: typeof play, dominant: boolean) {
      if (dominant) play = schedule;
      return this;
    }
    withHap() { return this; }
    withState() { return this; }
    queryArc(begin: number) { return begin ? [] : played; }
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
  played.forEach((hap, i) => {
    asked = haps[i]!;
    ducks = [];
    play!(hap, asked.begin / cps, cps);
  });
  return all;
}

/** The same notes with the knobs that move them, which cost a little: a slider moves a control when it is all that the control gets. */
export function withKnobs(notes: Sent[], haps: Asked[], code: string): Sent[] {
  const all = sliders(code);
  assert.equal(notes.length, haps.length, 'every note is one that the Device plays');
  return notes.map((note, i) => {
    const { value, marks } = haps[i]!, follow = new Map<string, protocol.Follow>();
    all.forEach(({ id, control: written }, binding) => {
      if (!(id in marks)) return;
      for (const [key, v] of Object.entries(value)) {
        const control = movedBy(key, value);
        if (control && control === written && v === marks[id]) follow.set(control, { control, binding });
      }
    });
    if (!follow.size) return note;
    const off = [...follow.keys()].filter((control) => control !== 'gain' && !(control in (note.controls ?? {}))); // (at 0 it counts as turned on)
    return { ...note, controls: { ...note.controls, ...Object.fromEntries(off.map((control) => [control, 0])) }, follow: [...follow.values()] };
  });
}

const SESSION = 4660;
const FIRST_MS = 500; // of the script: the notes' time 0
const LEAD_MS = 150;
const hex = (data: Uint8Array) => Buffer.from(data).toString('hex').toUpperCase();

export interface Rendered {
  /** the 16-bit stereo WAV, as a computer records it over USB, from the first note on */
  file: string;
  /** the notes that made way for others before their end: when, in seconds, whose and which */
  held: string[];
  /** and how many did once they were released */
  released: number;
  /** blocks of sound that were late, and notes cut short so that none was */
  late: number;
  /** these when, in seconds: just before */
  dropped: number[];
  /** the longest block of every moment: when it ends, in seconds, and how much of a block's time a core took, in %. From about 90 the Device drops voices, so as not to be late */
  longest: [number, number][];
  /** the most that a block took of each core, in %: the Device plans up to 75 */
  most: [number, number];
}

/** The Device plays these notes for `seconds`. `file`: where the WAV goes. `slow`: how long its processor takes, in % of what firmware/costs.c says. */
export async function render(file: string, notes: Sent[], seconds: number, { cores = 2, slow = 100 } = {}): Promise<Rendered> {
  const dir = join(file, '..'), name = file.slice(dir.length + 1, -4);
  mkdirSync(dir, { recursive: true });
  const events: { at: number; line: string }[] = [{ at: 100, line: `sx ${hex(protocol.hello(SESSION))}` }];
  for (let at = 2000; at < FIRST_MS + 1000 * seconds; at += 2000) events.push({ at, line: `sx ${hex(protocol.answer(SESSION, 99, 0))}` });
  const records = notes.toSorted((a, b) => a.at - b.at).flatMap((n) => {
    const time = Math.round(4 * (FIRST_MS + n.at + FIXED_LATENCY_MS)) & 16383; // (from there on 14 bits, as the protocol has it)
    return [...n.ducks.map((d) => protocol.duck(time, d.orbit, d.attack, d.depth)), protocol.note({ ...n, time, controls: { gain: n.gain, ...n.controls } })]
      .map((record) => ({ at: n.at, record }));
  });
  for (let i = 0, seq = 0; i < records.length; seq++) {
    const first = records[i]!.at, group: number[][] = [];
    let size = protocol.BUNDLE_EDGES;
    for (; i < records.length && records[i]!.at < first + 50 && size + records[i]!.record.length <= protocol.MAX_FRAME; i++) {
      group.push(records[i]!.record);
      size += records[i]!.record.length;
    }
    events.push({ at: Math.max(150, FIRST_MS + Math.floor(first) - LEAD_MS), line: `sx ${hex(protocol.bundle(SESSION, seq & 127, group))}` });
  }
  const lines = [`expect cores ${cores}`, `expect slow ${slow}`];
  let now = 0;
  const until = (at: number) => {
    if (at > now) lines.push(`run ${at - now}`, 'expect taken', 'expect work');
    now = Math.max(now, at);
  };
  let recording = false;
  for (const { at, line } of events.sort((a, b) => a.at - b.at)) {
    if (!recording && at >= FIRST_MS) {
      until(FIRST_MS);
      lines.push(`expect record_usb ${name}.wav`);
      recording = true;
    }
    until(at);
    lines.push(line);
  }
  if (!recording) {
    until(FIRST_MS);
    lines.push(`expect record_usb ${name}.wav`);
  }
  until(FIRST_MS + Math.round(1000 * seconds));
  lines.push('expect record stop', 'expect load', 'expect work', 'quit');
  // (as a tool drives it, and not with a script, in which each command takes a little time)
  const simulator = spawn(SIMULATOR, ['--serve', dir], { cwd: dir });
  let stdout = '';
  simulator.stdout.setEncoding('utf8').on('data', (chunk) => (stdout += chunk));
  simulator.stdin.end(`${lines.join('\n')}\n`);
  const [status] = await once(simulator, 'close');
  rmSync(join(dir, 'midi_out.txt'), { force: true }); // (the simulator's own, not the sound)
  assert.equal(status, 0, stdout.slice(-500));
  assert.doesNotMatch(stdout, /^\s*FAIL/m);
  let ms = 0, released = 0, late = 0;
  const held: string[] = [], dropped: number[] = [], longest: [number, number][] = [];
  for (const line of stdout.split('\n')) {
    ms = Number(/^ok (\d+)$/.exec(line)?.[1] ?? ms);
    const [, part, pitch, how] = /^\s*taken (\d+) (\S+) \S+ (\w+)/.exec(line) ?? [];
    if (how === 'released') released++;
    const work = /^\s*work (\d+) (\d+) (\d+)/.exec(line)?.slice(1).map(Number);
    if (work) {
      longest.push([(ms - FIRST_MS) / 1000, work[0]! / 100]);
      late = work[1]!;
      while (dropped.length < work[2]!) dropped.push((ms - FIRST_MS) / 1000);
    }
    if (how === 'held') held.push(`${((ms - FIRST_MS) / 1000).toFixed(1)} s: Part ${part}, note ${Math.round(Number(pitch))}`);
  }
  const loads = [...stdout.matchAll(/^\s*load \d+ \d+ (\d+) (\d+)/gm)].map((m) => [Number(m[1]) / 100, Number(m[2]) / 100] as [number, number]);
  return { file, held, released, late, dropped, longest, most: loads.at(-1)! };
}
