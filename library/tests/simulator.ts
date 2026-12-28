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
import type { Button, Encoder } from '../src/front.ts';

export const SIMULATOR = fileURLToPath(new URL('../../firmware/build/host/strudelino_host', import.meta.url));
/**
 * What a page sends while it goes is kept here, in its sessionStorage, and reaches the Device when the page has loaded
 * again: a binding called while a page goes never arrives, nor does a beacon that Playwright or DevTools could see.
 */
const LEAVING = 'strudelino-test-leaving';
const STEP_MS = 2; // as the FM-1's USB, which takes MIDI every millisecond
const MOST_MS = 50; // the longest step, after a pause

/** The simulator's own numbers for them: fm1-base's EN_* and B_*. */
const TURNED: Record<Encoder, number> = { SELECT: 0, ALGORITHM: 1, PRESETS: 2, 'KNOB 1': 3, 'KNOB 2': 4, 'KNOB 3': 5, 'KNOB 4': 6 };
const PRESSED: Button[] = ['FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO', 'HOME', 'SAVE', 'ARP', 'SEQ', 'PLAY', 'REC', 'OCT-', 'OCT+'];

/** A message on the wire, who sent it, and when: the simulator's ms when it took it or sent it. */
export interface Traffic {
  from: 'device' | number; // the page's index
  data: number[];
  at: number;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const hex = (data: number[]) => data.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();

export class Simulator {
  /** Every message both ways, in order. */
  readonly traffic: Traffic[] = [];
  /** The simulator's time, in ms since it started. */
  time = 0;
  /** The wall's clock when that was 0, in ms since 1970, by the system's steady clock, as in Chrome. It changes when the Device's time jumps. */
  began = 0;
  /** How far it has ever been behind the wall's clock, in ms: on a computer that is too busy it plays later than the page thinks. */
  behind = 0;
  /** The most records and frames that ever waited on the Device at once, one more than there is room for if some were left out. */
  async fullest() {
    return (await this.queue(() => this.command('expect fullest', (line) => line === 'ok'))).join();
  }

  /** When the last recording started, on the simulator's time. */
  recordedFrom = 0;
  /** Pages whose messages no longer reach the Device, as if the cable were pulled on their side. */
  private readonly cut = new Set<number>();
  /** How fast the Device's clock goes, against the wall's: 1.002 is 2000 parts in a million too fast. */
  pace = 1;
  /**
   * Time catches up with the wall before a page's message is handed over. Without, a message can reach the Device at a time
   * before it left, by as much as the simulator is behind: too little to hear, but not for who measures the clock.
   */
  exact = false;
  private simulated = 0;
  /** Which of the pages' messages never reach the Device. */
  loses = (_data: number[]) => false;
  /** The Device's cable is out: nothing goes either way. */
  private unplugged = false;
  private jumped = 0;
  /** The wall's clock at which the simulator's steps began. */
  private steppingSince = 0;
  /** What the Device sends the pages does not arrive: it is lost, or waits (`held`) until the silence ends. */
  private silence?: 'lost' | 'held' | 'queued';
  private readonly held: { data: number[]; left: number }[] = [];
  private process: ChildProcessWithoutNullStreams;
  private lines: string[] = [];
  private waiting?: () => void;
  private chain = Promise.resolve();
  private readonly pages: Page[] = [];
  private readonly delivering = new Map<Page, Promise<unknown>>();
  private running = true;
  private readonly pumped: Promise<void>;

  constructor() {
    if (!existsSync(SIMULATOR)) throw new Error(`No simulator at ${SIMULATOR}: run make setup and make simulator in firmware/`);
    this.process = this.start();
    this.pumped = this.pump();
  }

  private start() {
    const process = spawn(SIMULATOR, ['--serve', mkdtempSync(join(tmpdir(), 'strudelino-'))]);
    const lines: string[] = (this.lines = []);
    let rest = '';
    process.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      const all = (rest + chunk).split('\n');
      rest = all.pop()!;
      lines.push(...all);
      this.waiting?.();
    });
    return process;
  }

  /** Switched off and on: the pages see their ports go and come back, and the firmware starts again, its clock too. */
  async restart() {
    await this.unplug();
    await this.queue(async () => {
      this.process.stdin.end('quit\n');
      this.process = this.start();
    });
    await wait(300);
    await this.plug(true);
  }

  /** Gives a page a Web MIDI with the Device on it, and returns its index. Call before the page loads. */
  async attach(page: Page) {
    const index = this.pages.push(page) - 1;
    const sent = (data: number[]) => {
      if (this.cut.has(index) || this.unplugged || this.loses(data)) return;
      this.traffic.push({ from: index, data, at: this.time }); // (it reaches the Device in the next step)
      this.queue(async () => {
        const due = this.due();
        if (this.exact && due >= 1) await this.step(Math.min(MOST_MS, Math.round(due)));
        this.write(data[0] === 0xf0 ? `sx ${hex(data)}` : `midi ${hex([data[0]! >> 4, ...data, 0].slice(0, 4).reverse())}`);
      });
    };
    await page.exposeBinding('strudelinoSend', (_source, data: number[]) => sent(data));
    await page.addInitScript(webMidi, { name: PORT_NAME, leaving: LEAVING });
    return index;
  }

  /**
   * So many ms pass on the Device, and none for the pages: they are those of a computer that sleeps, whose clock stops, while the Device goes on by its
   * battery. What it says meanwhile reaches the pages afterwards.
   */
  async jump(ms: number) {
    await this.queue(async () => {
      const started = performance.now();
      for (let left = ms; left > 0; left -= 100) {
        const sent = (await this.command(`run ${Math.min(left, 100)}`, (line) => line.startsWith('ok '))).filter((l) => l.startsWith('sx '));
        for (const line of sent) for (const page of this.pages) this.deliver(page, Array.from(Buffer.from(line.slice(3), 'hex')));
      }
      this.jumped += ms;
      this.time += ms;
      this.steppingSince += performance.now() - started; // (what the simulator took for it passes for nobody)
      this.began += performance.now() - started - ms;
    });
  }

  /** From now on, nothing that page sends reaches the Device, or it does again. */
  lose(index: number, lost = true) {
    if (lost) this.cut.add(index);
    else this.cut.delete(index);
  }

  /**
   * The Device's cable out: nothing goes either way, and each page's Web MIDI says that the Device's ports are
   * disconnected, as Chrome does. The simulator's --serve mode has no `usb unplug`: the Device ends the session after 5
   * seconds without an answer, not at once (firmware/tests/test_link.py checks that a new USB connection ends it).
   */
  async unplug() {
    await this.queue(async () => {
      this.unplugged = true;
    });
    await Promise.all(this.open().map((page) => page.evaluate(() => (globalThis as any).strudelinoPlug(false))));
  }

  /** The cable in again. `fresh`: the pages get new port objects. */
  async plug(fresh = false) {
    await this.queue(async () => {
      this.unplugged = false;
    });
    await Promise.all(this.open().map((page) => page.evaluate((f) => (globalThis as any).strudelinoPlug(true, f), fresh)));
  }

  /**
   * From now on nothing the Device sends reaches the pages, while what they send still reaches it: lost on the way, or
   * held, as when the computer stops reading USB, or queued by the browser for a page that does not run, each with the time when it came.
   * undefined ends it, and what was held arrives all at once.
   */
  silent(how?: 'lost' | 'held' | 'queued') {
    return this.queue(async () => {
      const queued = this.silence === 'queued';
      this.silence = how;
      if (how) return;
      for (const { data, left } of this.held.splice(0)) for (const page of this.pages) this.deliver(page, data, queued ? left : undefined);
    });
  }

  /**
   * Starts recording what the Device plays into a 16-bit stereo WAV at `file`, a short path, until stopRecording. `usb`: what a computer records from it,
   * which has the level that MASTER does not change.
   */
  record(file: string, usb = false) {
    return this.queue(() => {
      this.recordedFrom = this.time;
      return this.command(`expect record${usb ? '_usb' : ''} ${file}`, (line) => line === 'ok' || line.startsWith('FAIL'));
    });
  }

  stopRecording() {
    return this.queue(() => this.command('expect record stop', (line) => line === 'ok'));
  }

  /** How each voice was when another note took it, since the last time: 'released' or 'held'. */
  async taken() {
    const lines = await this.queue(() => this.command('expect taken', (line) => line === 'ok'));
    return lines.map((line) => line.split(' ').at(-1)!);
  }

  /** The blocks of sound that were not ready in time, and the voices dropped so that they were, since the start. */
  async lost() {
    const [work] = await this.queue(() => this.command('expect work', (line) => line === 'ok'));
    const [late, dropped] = work!.split(' ').slice(2).map(Number);
    return { late: late!, dropped: dropped! };
  }

  /** From now on, one core or both, as if the second had failed. */
  cores(n: 1 | 2) {
    return this.queue(() => this.command(`expect cores ${n}`, (line) => line === 'ok'));
  }

  /** A key of the Device pressed (velocity > 0) or released. */
  key(k: number, velocity: number) {
    return this.queue(() => this.command(`key ${k} ${velocity}`, (line) => line === 'ok'));
  }

  /** A plain MIDI message on the Device's USB port, as from another program: Strudel's own .midi(), or a sequencer. */
  plain(status: number, first = 0, second = 0) {
    return this.queue(() => this.command(`midi ${hex([status >> 4, status, first, second].reverse())}`, (line) => line === 'ok'));
  }

  /** Turns an encoder by so many clicks. */
  turn(encoder: Encoder, clicks: number) {
    return this.queue(() => this.command(`turn ${TURNED[encoder]} ${clicks}`, (line) => line === 'ok'));
  }

  /** What the four rows of the screen hold: "slider|lpf|bass|800|3277", or "sound" for SOUND ONLY, or "empty". "slider lit" while its knob
   * turns. Before them, the group. */
  async rows() {
    const [screen, ...rows] = await this.queue(() => this.command('expect rows', (line) => line === 'ok'));
    return [screen!.split(' ').at(-1)!, ...rows.map((row) => row.replace(/^row \d /, ''))];
  }

  /** The lights that are on, in the simulator's order: PLAY-green, PLAY-red, SAVE. */
  async lights() {
    const [lights] = await this.queue(() => this.command('expect lights', (line) => line === 'ok'));
    return lights!.split(' ').slice(1);
  }

  /** What the keys play, as the screen names it. */
  async keysPlay() {
    const [keys] = await this.queue(() => this.command('expect keys', (line) => line === 'ok'));
    return keys!.slice('keys '.length);
  }

  /** Holds these buttons, and lets go of the others. */
  hold(...buttons: Button[]) {
    return this.queue(() => this.command(`buttons ${buttons.reduce((mask, b) => mask | (1 << PRESSED.indexOf(b)), 0)}`, (line) => line === 'ok'));
  }

  async stop() {
    this.running = false;
    await this.pumped;
    this.process.stdin.end('quit\n');
  }

  /** The simulator runs a step, then its SysEx and plain MIDI go to every page, as USB MIDI goes to every program. */
  private async pump() {
    this.steppingSince = performance.now();
    this.began = performance.timeOrigin + this.steppingSince;
    while (this.running) {
      const started = Date.now();
      const due = this.due();
      this.behind = Math.max(this.behind, due);
      const step = Math.max(1, Math.min(MOST_MS, Math.round(due)));
      await this.queue(() => this.step(step));
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, STEP_MS - (Date.now() - started))));
    }
  }

  /** ms that the simulator is behind the wall. */
  private due() {
    return (performance.now() - this.steppingSince) * this.pace - this.simulated;
  }

  /** Only from the queue. */
  private async step(ms: number) {
    this.simulated += ms;
    this.time = this.simulated + this.jumped;
    const sent = (await this.command(`run ${ms}`, (line) => line.startsWith('ok '))).filter((l) => l.startsWith('sx '));
    const plain = await this.command('expect plain_out', (line) => line === 'ok');
    const messages = [
      ...sent.map((l) => Array.from(Buffer.from(l.slice(3), 'hex'))),
      ...plain.map((l) => l.slice(3).split(' ').map((b) => parseInt(b, 16))),
    ];
    for (const data of messages) {
      if (this.unplugged) break;
      this.traffic.push({ from: 'device', data, at: this.time });
      if (this.silence !== 'lost' && this.silence) this.held.push({ data, left: performance.timeOrigin + performance.now() });
      if (this.silence) continue;
      for (const page of this.pages) this.deliver(page, data);
    }
  }

  /**
   * A message to a page, in order, without waiting for it: a busy page must not hold up the Device's time, which would
   * then jump ahead as it catches up with the wall. The message carries the moment it left, for its time stamp.
   */
  private open() {
    return this.pages.filter((page) => !page.isClosed());
  }

  private deliver(page: Page, data: number[], left = performance.timeOrigin + performance.now()) {
    const before = this.delivering.get(page) ?? Promise.resolve();
    this.delivering.set(page, before.then(() =>
      page.isClosed() ? undefined : page.evaluate(([d, at]) => (globalThis as any).strudelinoDeliver?.(d, at), [data, left] as const).catch(() => {})));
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
  const listeners = new Map<object, ((e: unknown) => void)[]>();
  const delivered: { data: number[]; listeners: number }[] = [];
  const changes: ((e: unknown) => void)[] = [];
  const ports = () => {
    const input: any = {
      id: 'device-in', name, type: 'input', state: 'connected', connection: 'closed', onmidimessage: null,
      addEventListener: (type: string, listener: (e: unknown) => void) => {
        const all = listeners.get(input) ?? [];
        if (type === 'midimessage' && !all.includes(listener)) listeners.set(input, [...all, listener]);
      },
      removeEventListener: (type: string, listener: (e: unknown) => void) =>
        type === 'midimessage' && listeners.set(input, (listeners.get(input) ?? []).filter((l) => l !== listener)),
      async open() { input.connection = 'open'; return input; },
      async close() { input.connection = 'closed'; return input; },
    };
    const output: any = {
      id: 'device-out', name, type: 'output', state: 'connected', connection: 'open',
      send(data: ArrayLike<number>, at = 0) {
        // (as Chrome, which keeps a message until its time: Strudel's .midi() gives each its own)
        if (at > performance.now()) return void setTimeout(() => output.send(data), at - performance.now());
        if (output.state !== 'connected') throw new DOMException('Port is not connected.', 'InvalidStateError');
        if (going) sessionStorage.setItem(leaving, JSON.stringify([...JSON.parse(sessionStorage.getItem(leaving) ?? '[]'), Array.from(data)]));
        else g.strudelinoSend(Array.from(data));
      },
      async open() { return output; },
      async close() { return output; },
    };
    return { input, output };
  };
  let current = ports();
  const inputs = new Map([[current.input.id, current.input]]);
  const outputs = new Map([[current.output.id, current.output]]);
  const access = {
    inputs, outputs, sysexEnabled: true, onstatechange: null,
    addEventListener: (type: string, listener: (e: unknown) => void) => type === 'statechange' && changes.push(listener),
    removeEventListener: () => {},
  };
  Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access, configurable: true });
  // The cable out or in, with a statechange for each port as Chrome fires them. Chrome keeps a port's object while it is
  // gone, and may give the same or a new one when it comes back.
  g.strudelinoPlug = (plugged: boolean, fresh = false) => {
    if (plugged && fresh) {
      current = ports();
      inputs.set(current.input.id, current.input);
      outputs.set(current.output.id, current.output);
    }
    for (const port of [current.input, current.output]) {
      port.state = plugged ? 'connected' : 'disconnected';
      for (const listener of changes) listener({ type: 'statechange', port });
    }
  };
  g.strudelinoDelivered = delivered;
  g.strudelinoDeliver = (data: number[], left: number) => {
    const e = new MIDIMessageEvent('midimessage', { data: Uint8Array.from(data) });
    // Chrome stamps a message when the system hands it over, not when a busy page gets to it: so does this
    Object.defineProperty(e, 'timeStamp', { value: Math.min(performance.now(), left - performance.timeOrigin) });
    if (current.input.state !== 'connected') return;
    const all = listeners.get(current.input) ?? [];
    delivered.push({ data, listeners: all.length });
    for (const listener of all) listener(e);
  };
}
