// SPDX-License-Identifier: AGPL-3.0-or-later
// The real firmware in fm1-base's host simulator (--serve), standing in for a Device on USB, and Chrome pages whose
// Web MIDI reaches it. Time in the simulator follows the clock on the wall, in steps of about STEP_MS: a step that
// took longer is made up in the next, so that the Device's clock does not fall behind the page's.
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import { PORT_NAME } from '../src/device.ts';

export const SIMULATOR = fileURLToPath(new URL('../../firmware/build/host/strudelino_host', import.meta.url));
/**
 * What a page sends while it goes is kept here, in its sessionStorage, and reaches the Device when the page has loaded
 * again: a binding called while a page goes never arrives, nor does a beacon that Playwright or DevTools could see.
 */
const LEAVING = 'strudelino-test-leaving';
const STEP_MS = 2; // as the FM-1's USB, which takes MIDI every millisecond
const MOST_MS = 50; // the longest step, after a pause

/** A message on the wire, who sent it, and when: the simulator's ms when it took it or sent it. */
export interface Traffic {
  from: 'device' | number; // the page's index
  data: number[];
  at: number;
}

const hex = (data: number[]) => data.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

export class Simulator {
  /** Every message both ways, in order. */
  readonly traffic: Traffic[] = [];
  /** The simulator's time, in ms since it started. */
  time = 0;
  /** When the last recording started, on the simulator's time. */
  recordedFrom = 0;
  /** Pages whose messages no longer reach the Device, as if the cable were pulled on their side. */
  private readonly cut = new Set<number>();
  private readonly process: ChildProcessWithoutNullStreams;
  private readonly lines: string[] = [];
  private waiting?: () => void;
  private chain = Promise.resolve();
  private readonly pages: Page[] = [];
  private readonly delivering = new Map<Page, Promise<unknown>>();
  private running = true;
  private readonly pumped: Promise<void>;

  constructor() {
    if (!existsSync(SIMULATOR)) throw new Error(`No simulator at ${SIMULATOR}: run make setup and make simulator in firmware/`);
    this.process = spawn(SIMULATOR, ['--serve', mkdtempSync(join(tmpdir(), 'strudelino-'))]);
    let rest = '';
    this.process.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop()!;
      this.lines.push(...lines);
      this.waiting?.();
    });
    this.pumped = this.pump();
  }

  /** Gives a page a Web MIDI with the Device on it, and returns its index. Call before the page loads. */
  async attach(page: Page) {
    const index = this.pages.push(page) - 1;
    const sent = (data: number[]) => {
      if (this.cut.has(index)) return;
      this.traffic.push({ from: index, data, at: this.time }); // (it reaches the Device in the next step)
      this.queue(async () => {
        this.write(data[0] === 0xf0 ? `sx ${hex(data)}` : `midi ${hex([data[0]! >> 4, ...data, 0].slice(0, 4).reverse())}`);
      });
    };
    await page.exposeBinding('strudelinoSend', (_source, data: number[]) => sent(data));
    await page.addInitScript(webMidi, { name: PORT_NAME, leaving: LEAVING });
    return index;
  }

  /** From now on, nothing that page sends reaches the Device. */
  lose(index: number) {
    this.cut.add(index);
  }

  /** Starts recording what the Device plays into a 16-bit stereo WAV at `file`, until stopRecording. */
  record(file: string) {
    return this.queue(() => {
      this.recordedFrom = this.time;
      return this.command(`expect record ${file}`, (line) => line === 'ok' || line.startsWith('FAIL'));
    });
  }

  stopRecording() {
    return this.queue(() => this.command('expect record stop', (line) => line === 'ok'));
  }

  /** A key of the Device pressed (velocity > 0) or released. */
  key(k: number, velocity: number) {
    return this.queue(() => this.command(`key ${k} ${velocity}`, (line) => line === 'ok'));
  }

  async stop() {
    this.running = false;
    await this.pumped;
    this.process.stdin.end('quit\n');
  }

  /** The simulator runs a step, then its SysEx and plain MIDI go to every page, as USB MIDI goes to every program. */
  private async pump() {
    const start = performance.now();
    let simulated = 0;
    while (this.running) {
      const started = Date.now();
      const step = Math.max(1, Math.min(MOST_MS, Math.round(performance.now() - start - simulated)));
      simulated += step;
      await this.queue(async () => {
        this.time = simulated;
        const sent = (await this.command(`run ${step}`, (line) => line.startsWith('ok '))).filter((l) => l.startsWith('sx '));
        const plain = await this.command('expect plain_out', (line) => line === 'ok');
        const messages = [
          ...sent.map((l) => Array.from(Buffer.from(l.slice(3), 'hex'))),
          ...plain.map((l) => l.slice(3).split(' ').map((b) => parseInt(b, 16))),
        ];
        for (const data of messages) {
          this.traffic.push({ from: 'device', data, at: this.time });
          for (const page of this.pages) this.deliver(page, data);
        }
      });
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, STEP_MS - (Date.now() - started))));
    }
  }

  /**
   * A message to a page, in order, without waiting for it: a busy page must not hold up the Device's time, which would
   * then jump ahead as it catches up with the wall.
   */
  private deliver(page: Page, data: number[]) {
    const before = this.delivering.get(page) ?? Promise.resolve();
    this.delivering.set(page, before.then(() =>
      page.isClosed() ? undefined : page.evaluate((d) => (globalThis as any).strudelinoDeliver?.(d), data).catch(() => {})));
  }

  private queue<T>(job: () => Promise<T>): Promise<T> {
    const done = this.chain.then(job);
    this.chain = done.then(() => {}, () => {});
    return done;
  }

  private write(line: string) {
    this.process.stdin.write(`${line}\n`);
  }

  /** Sends a command and returns the lines before the one that `last` accepts. */
  private async command(line: string, last: (line: string) => boolean): Promise<string[]> {
    this.write(line);
    const lines: string[] = [];
    for (;;) {
      while (!this.lines.length) {
        if (this.process.exitCode !== null) throw new Error(`The simulator ended after: ${line}`);
        await new Promise<void>((resolve) => (this.waiting = resolve));
      }
      const next = this.lines.shift()!.trim();
      if (last(next)) return lines;
      lines.push(next);
    }
  }
}

/** Runs in the page before anything else: a Web MIDI whose only ports are the Device's. */
function webMidi({ name, leaving }: { name: string; leaving: string }) {
  const g = globalThis as any;
  let going = false; // (this listener comes before the page's own)
  addEventListener('pagehide', () => (going = true));
  addEventListener('pageshow', () => (going = false));
  const kept = JSON.parse(sessionStorage.getItem(leaving) ?? '[]') as number[][];
  sessionStorage.removeItem(leaving);
  for (const data of kept) g.strudelinoSend(data);
  const listeners: ((e: unknown) => void)[] = [];
  const delivered: { data: number[]; listeners: number }[] = [];
  const input = {
    id: 'device-in', name, type: 'input', state: 'connected', connection: 'closed', onmidimessage: null,
    addEventListener: (type: string, listener: (e: unknown) => void) => type === 'midimessage' && listeners.push(listener),
    removeEventListener: () => {},
    async open() { input.connection = 'open'; return input; },
  };
  const output = {
    id: 'device-out', name, type: 'output', state: 'connected', connection: 'open',
    send: (data: ArrayLike<number>) =>
      going
        ? sessionStorage.setItem(leaving, JSON.stringify([...JSON.parse(sessionStorage.getItem(leaving) ?? '[]'), Array.from(data)]))
        : g.strudelinoSend(Array.from(data)),
    async open() { return output; },
  };
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    value: async () => ({ inputs: new Map([[input.id, input]]), outputs: new Map([[output.id, output]]), sysexEnabled: true }),
  });
  g.strudelinoDelivered = delivered;
  g.strudelinoDeliver = (data: number[]) => {
    const e = new MIDIMessageEvent('midimessage', { data: Uint8Array.from(data) });
    delivered.push({ data, listeners: listeners.length });
    for (const listener of listeners) listener(e);
  };
}
