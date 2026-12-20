// SPDX-License-Identifier: AGPL-3.0-or-later
// The real firmware in fm1-base's host simulator (--serve), standing in for a Device on USB, and Chrome pages whose
// Web MIDI reaches it. Time in the simulator follows the clock on the wall, in steps of STEP_MS.
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import { PORT_NAME } from '../src/device.ts';

export const SIMULATOR = fileURLToPath(new URL('../../firmware/build/host/strudelino_host', import.meta.url));
const STEP_MS = 10;

/** A message on the wire, and who sent it. */
export interface Traffic {
  from: 'device' | number; // the page's index
  data: number[];
}

const hex = (data: number[]) => data.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

export class Simulator {
  /** Every message both ways, in order. */
  readonly traffic: Traffic[] = [];
  private readonly process: ChildProcessWithoutNullStreams;
  private readonly lines: string[] = [];
  private waiting?: () => void;
  private chain = Promise.resolve();
  private readonly pages: Page[] = [];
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

  /** Gives a page a Web MIDI with the Device on it. Call before the page loads. */
  async attach(page: Page) {
    const index = this.pages.push(page) - 1;
    await page.exposeBinding('strudelinoSend', (_source, data: number[]) => {
      this.traffic.push({ from: index, data });
      this.queue(async () => this.write(data[0] === 0xf0 ? `sx ${hex(data)}` : `midi ${hex([data[0]! >> 4, ...data, 0].slice(0, 4).reverse())}`));
    });
    await page.addInitScript(webMidi, PORT_NAME);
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
    while (this.running) {
      const started = Date.now();
      await this.queue(async () => {
        const sent = (await this.command(`run ${STEP_MS}`, (line) => line.startsWith('ok '))).filter((l) => l.startsWith('sx '));
        const plain = await this.command('expect plain_out', (line) => line === 'ok');
        const messages = [
          ...sent.map((l) => Array.from(Buffer.from(l.slice(3), 'hex'))),
          ...plain.map((l) => l.slice(3).split(' ').map((b) => parseInt(b, 16))),
        ];
        for (const data of messages) {
          this.traffic.push({ from: 'device', data });
          await Promise.all(this.pages.filter((p) => !p.isClosed()).map((p) =>
            p.evaluate((d) => (globalThis as any).strudelinoDeliver?.(d), data).catch(() => {})));
        }
      });
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, STEP_MS - (Date.now() - started))));
    }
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
function webMidi(name: string) {
  const g = globalThis as any;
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
    send: (data: ArrayLike<number>) => g.strudelinoSend(Array.from(data)),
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
