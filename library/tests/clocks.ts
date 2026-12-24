// SPDX-License-Identifier: AGPL-3.0-or-later
// Where an error in a note's time comes from: Strudel's conversion from audio time to the page's clock, or the
// Library's from the page's clock to Device time (clock.ts). `watch` logs both sides in a page of strudel.cc and
// `separate` tells them apart. For the simulator or an FM-1: bench/start.ts (spippoli/strudelino#81).
import { NONE, read } from '../src/protocol.ts';
import { FIXED_LATENCY_MS } from '../src/device.ts';
import { readBundle } from './fake-device.ts';

/** What `watch` keeps. Times are in ms, on the page's clock when nothing else is said. */
export interface Log {
  /** every 25 ms: now, getOutputTimestamp's performanceTime and contextTime, currentTime, outputLatency */
  audio: [number, number, number, number, number][];
  /** each time that Strudel converted for the Library: now, the audio time, what Strudel answered */
  converted: [number, number, number | undefined][];
  /** SysEx from the Device, with its time stamp */
  received: [number, number[]][];
  /** SysEx to the Device */
  sent: [number, number[]][];
  /** Strudel's log, and its ClockBridge's lines in the console */
  said: [number, string][];
}

/** Runs in the page, once Strudel is there and before the Library loads. The log is `strudelinoClocks`. */
export function watch(portName: string) {
  const g = globalThis as any;
  const log: Log = (g.strudelinoClocks = { audio: [], converted: [], received: [], sent: [], said: [] });
  document.addEventListener('strudel.log', (e) => log.said.push([performance.now(), (e as CustomEvent).detail.message]));
  const print = console.log;
  console.log = (...line: unknown[]) => {
    if (/ClockBridge/.test(String(line[0]))) log.said.push([performance.now(), String(line[0])]);
    print(...line);
  };
  setInterval(() => {
    const context = g.getAudioContext();
    const { performanceTime, contextTime } = context.getOutputTimestamp();
    log.audio.push([performance.now(), performanceTime, contextTime * 1000, context.currentTime * 1000, context.outputLatency * 1000]);
  }, 25);
  const bridge = g.getClockBridge;
  g.getClockBridge = () => {
    const real = bridge();
    return {
      getPerformanceTime(seconds: number) {
        const at = real.getPerformanceTime(seconds);
        log.converted.push([performance.now(), seconds * 1000, at]);
        return at;
      },
    };
  };
  // the Device's ports, as the Library gets them
  const request = navigator.requestMIDIAccess.bind(navigator);
  const value = async (options?: MIDIOptions) => {
    const access = await request(options);
    for (const input of access.inputs.values()) {
      if (!input.name?.startsWith(portName)) continue;
      input.addEventListener('midimessage', (e) => e.data?.[0] === 0xf0 && log.received.push([e.timeStamp, [...e.data]]));
    }
    for (const output of access.outputs.values()) {
      if (!output.name?.startsWith(portName)) continue;
      const send = output.send;
      output.send = function (data, at) {
        if ((data as number[])[0] === 0xf0) log.sent.push([performance.now(), [...(data as number[])]]);
        return send.call(this, data, at);
      };
    }
    return access;
  };
  Object.defineProperty(navigator, 'requestMIDIAccess', { value, configurable: true });
}

/** The parts of a note's error in ms: above 0, the note is late. */
export interface Parted {
  /** seconds after `from` at which Strudel handed the note over */
  at: number;
  /** the browser's audio clock itself, against the page's: 0 once settled. A step is a real shift of the browser's sound */
  audio: number;
  /** Strudel's conversion, against the audio clock plus the output delay that Chrome reports once settled */
  strudel: number;
  /** the Library's estimate of Device time, against the line that fits every question of the session */
  ours: number;
  /** all three: how far the note is from an even grid */
  total: number;
}

const median = (v: number[]) => percentile(v, 0.5);
function percentile(v: number[], p: number) {
  if (!v.length) return NaN;
  const sorted = [...v].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}
const WRAP = 2 ** 28;

/** `from`: when play was pressed. `settled`: from this second on, Chrome's estimate is taken as right. */
export function separate(log: Log, from: number, settled = 45): Parted[] {
  // The Device's clock, with hindsight: the line through every question's sample, each weighed by how sure it is.
  let before: { question: number; time: number; arrived: number } | undefined;
  let w = 0, x = 0, y = 0, xx = 0, xy = 0;
  let first: number | undefined;
  for (const [arrived, data] of log.received) {
    const q = read(Uint8Array.from(data));
    if (!q || !('type' in q) || (q.type !== 'question' && q.type !== 'welcome')) continue;
    first ??= q.time;
    const time = ((q.time - first + WRAP) % WRAP) / 4;
    if (q.type === 'question' && before && q.roundtrip !== null && q.roundtrip !== NONE && before.question === ((q.question - 1) & 127)) {
      const doubt = q.roundtrip / 8;
      const weight = 1 / (doubt * doubt + 0.01);
      const offset = before.time + doubt - before.arrived;
      w += weight, x += weight * before.arrived, y += weight * offset;
      xx += weight * before.arrived ** 2, xy += weight * before.arrived * offset;
    }
    before = { question: q.question, time, arrived };
  }
  if (!w) throw new Error('no question was answered');
  const rate = (xy - (x * y) / w) / (xx - (x * x) / w);
  const device = (page: number) => page + y / w + rate * (page - x / w) + first! / 4;

  const audio = log.audio.filter(([, , context]) => context > 0);
  const near = (at: number) => audio.filter(([now]) => Math.abs(now - at) < 500);
  // currentTime moves a buffer at a time: right after each move it is the least behind
  const clock = (at: number) => percentile(near(at).map(([now, , , current]) => now - current), 0.05);
  const later = audio.filter(([now]) => now > from + settled * 1000);
  if (!later.length) throw new Error(`nothing was logged after ${settled} s`);
  const delay = median(later.map(([, page, context]) => page - context)) - median(later.filter((_, i) => i % 20 === 0).map(([now]) => clock(now)));

  const notes = log.sent.flatMap(([at, data]) => (data[3] === 0x10 ? readBundle(Uint8Array.from(data)).notes.map((n) => ({ at, time: n.time })) : []));
  const converted = log.converted.filter(([, , at]) => at !== undefined);
  const count = Math.min(notes.length, converted.length); // (notes before the first round trip are not sent)
  const all = converted.slice(-count).map(([now, seconds, at], i) => {
    const wanted = device(at! + FIXED_LATENCY_MS) * 4;
    const away = (((notes.at(i - count)!.time - wanted) % 16384) + 16384 + 8192) % 16384 - 8192;
    const c = clock(now);
    return { at: (now - from) / 1000, clock: c, strudel: at! - seconds - c - delay, ours: away / 4 };
  });
  const settledClock = median(all.filter((n) => n.at > settled).map((n) => n.clock));
  return all.map(({ at, clock: c, strudel, ours }) => {
    const moved = c - settledClock;
    return { at, audio: moved, strudel, ours, total: moved + strudel + ours };
  });
}

const WINDOWS = [[0, 2], [2, 5], [5, 10], [10, 20], [20, 40], [45, Infinity]] as const;

/** The worst error of each part, in ms, by seconds after play. */
export function table(notes: Parted[]) {
  const row = (name: string, cells: string[]) => name.padEnd(8) + cells.map((c) => c.padStart(8)).join('');
  const parts = ['audio', 'strudel', 'ours', 'total'] as const;
  return [
    row('s', WINDOWS.map(([a, b]) => (b === Infinity ? `${a}-` : `${a}-${b}`))),
    ...parts.map((part) => row(part, WINDOWS.map(([a, b]) => {
      const errors = notes.filter((n) => n.at >= a && n.at < b).map((n) => Math.abs(n[part]));
      return errors.length ? Math.max(...errors).toFixed(1) : '-';
    }))),
  ].join('\n');
}
