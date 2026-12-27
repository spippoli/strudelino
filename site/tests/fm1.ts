// SPDX-License-Identifier: AGPL-3.0-or-later
// An FM-1 to install on, without an FM-1: its flash is a file, and fm1-base's own update code and update loader run on it as programs of this
// computer (fm1.c, and bsp/tests/ldr_pipe.c). Switching it off stops the program wherever it is, and the flash keeps what was written until then, as on
// the real one. When only the cable comes out, the program goes on by itself.
//
// Two loaders cannot run here, as they come as code for the FM-1's processor: M-VAVE's own, that its packages bring, and m-bootloader's writer. For the
// first, fm1-base's stands in, under M-VAVE's name and without its fast way. For the second, a mark in the boot area.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import { logicalImage, productOf, ufwEntries } from '../../firmware/fm1-base/web/fm1pkg.js';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const BASE = here('../../firmware/fm1-base/');
const DIR = mkdtempSync(join(tmpdir(), 'strudelino-fm1-'));
process.on('exit', () => rmSync(DIR, { recursive: true, force: true }));

/** Where a package's firmware starts. It goes on to the end of its flash image: 0x93000 for ours, 0xA9000 for M-VAVE's V16. */
const APP = 0x4000;
/** The first bytes of the staged loader and of the record that starts it (bsp/chip/ota.c). */
const LOADER = 0xe0000, RECORD = 0xe4f00;

function compile(name: string, source: string, flags: string[]) {
  const program = join(DIR, name);
  if (!existsSync(program)) execFileSync('cc', ['-std=c11', '-D_DEFAULT_SOURCE', '-O1', '-w', '-I', `${BASE}bsp/chip`, ...flags, source, '-o', program]);
  return program;
}
const PIPE = `${BASE}bsp/tests/ldr_pipe.c`;
const loader = () => compile('loader', PIPE, ['-DLDR_FAST_CHUNK=4096u', '-DOTA_FRAME_MAX=4200u']);
function theirLoader(raw: Uint8Array) {
  const source = join(DIR, 'their-loader.c'), text = readFileSync(PIPE, 'utf8').replace('"ota-FM-1_900"', '"ota-FM-1_016"').replaceAll('"../', `"${BASE}bsp/`)
    .replaceAll('0x97000u', 'FL_APP_END'); // (it writes all of its own firmware)
  writeFileSync(source, text);
  return compile('their-loader', source, [`-DFL_APP_END=${part(raw, 0).length}u`]);
}
const running = (id: string) => compile(id, here('fm1.c'), [`-DFELUCCA_ID="${id}"`]);

/** A file of a package: 0 is its flash image, 100 its loader. */
function part(raw: Uint8Array, type: 0 | 100): Uint8Array {
  const image: Uint8Array = logicalImage(raw);
  const { off, len } = (ufwEntries(image) as Record<number, { off: number; len: number }>)[type]!;
  return image.subarray(off, off + len);
}
const same = (a: Uint8Array, b: Uint8Array) => Buffer.compare(a, b) === 0;
const BOOTLOADER = new Uint8Array(readFileSync(`${BASE}web/m-bootloader/fm1-uboot-2.4.fwsc`));

/** "What do you remember?", to any firmware on fm1-base */
export const READOUT = [0xf0, 0x7d, 0x4c, 0x47, 0xf7];
const OFFICIAL = /^FM-1_0\d\d$/;
let made = 0;

export interface Start {
  /** what it runs */
  id: string;
  /** the name of its MIDI port */
  port: string;
  /** M-VAVE's firmware: it knows one question only */
  plain?: boolean;
}

export class FM1 {
  /** the packages it can come to run: it starts the one whose firmware its flash has */
  private readonly packages: Uint8Array[];
  private readonly flash = join(DIR, `flash-${made++}`);
  private start: Start;
  private program: ChildProcess | undefined;
  private port = '';
  private cable = false;
  private on = false;
  /** Switched off since the last start: what an update loader is started by was in its memory, and is lost. */
  private cold = false;
  /** where the firmware is in the flash, as it was when a firmware last ran */
  private whole: Buffer | undefined;
  /** It was switched off with half a firmware. It shows nothing and answers nothing, and does not start again. */
  dark = false;
  private page: Page | undefined;
  /** called at each read of the package, counted since the program started, for tests that cut it there */
  onRequest: ((mode: 'running' | 'loader', count: number) => void) | undefined;
  /** what it starts as, each time */
  readonly starts: string[] = [];
  /** What it answers to fm1-base's readout, a message for each line, as device/main_fm1.c does. undefined: nothing, as M-VAVE's. */
  readout: string[] | undefined;
  /** every message it was sent */
  readonly sent: number[][] = [];

  constructor(start: Start, packages: Uint8Array[]) {
    this.start = start;
    this.packages = packages;
    execFileSync(loader(), ['init', this.flash, `${this.flash}.image`]);
    this.clear(); // (init leaves an update that waits)
  }

  private clear() {
    const { bytes } = this;
    bytes.fill(0xff, LOADER, LOADER + 0x5000);
    writeFileSync(this.flash, bytes);
  }

  get bytes() {
    return readFileSync(this.flash);
  }

  private get app() {
    return this.bytes.subarray(APP, 0xa9000);
  }

  /** The firmware in the flash is this package's, byte for byte. */
  has(raw: Uint8Array) {
    const image = part(raw, 0);
    return same(this.bytes.subarray(APP, image.length), image.subarray(APP));
  }

  /** what its programs say of each session (0 or 10: it ended well) */
  log = '';

  /** m-bootloader was written, by its own writer. */
  bootloader = false;

  private staged(raw: Uint8Array) {
    const code = part(raw, 100);
    return same(this.bytes.subarray(LOADER + 32, LOADER + code.length), code.subarray(32)); // (ota.c writes a head of its own)
  }

  /** An update waits: at the next start the update loader runs, not the firmware, if the FM-1 stays on. */
  get waits() {
    const { bytes } = this;
    return bytes[LOADER] !== 0xff && bytes[RECORD + 2] === 0x0d && bytes[RECORD + 3] === 0x5a;
  }

  /** What it runs when it is switched on. */
  private runs(): Start & { loader?: () => string } {
    if (this.waits) {
      const theirs = this.packages.find((p) => OFFICIAL.test(productOf(p)) && this.staged(p));
      return theirs ? { id: 'ota-FM-1_016', port: 'FM-1', loader: () => theirLoader(theirs) } : { id: 'ota-FM-1_900', port: 'Felucca Update', loader };
    }
    const raw = this.packages.find((p) => this.has(p));
    if (raw) {
      const id = productOf(raw);
      this.start = OFFICIAL.test(id) ? { id, port: 'FM-1', plain: true } : { id, port: 'Strudelino FM-1' };
    }
    return this.start;
  }

  /** It gets a page to be connected to. Before the page opens. */
  async connect(page: Page) {
    this.page = page;
    await page.exposeFunction('toFM1', (bytes: number[]) => {
      if (!this.cable) return;
      this.sent.push(bytes);
      if (this.readout && bytes.join() === READOUT.join()) {
        for (const line of this.readout) this.answer([...READOUT.slice(0, 4), ...Buffer.from(line), 0xf7]);
        return;
      }
      this.program?.stdin?.write(Buffer.from(bytes));
    });
    await page.addInitScript(webMidi);
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) void this.show();
    });
  }

  private answer(message: number[]) {
    void this.page?.evaluate((bytes) => (globalThis as any).fm1?.receive(bytes), message).catch(() => {});
  }

  /** The page sees its port while the cable is in and it runs something. */
  private async show() {
    const port = this.cable && this.program ? this.port : undefined;
    await this.page?.evaluate((name) => (globalThis as any).fm1?.plug(name), port).catch(() => {});
  }

  /** It is switched on, or starts again. */
  private async boot() {
    // As on a real FM-1, on 2026-12-27, and in what ChoralRoot's docs/BOOT-SAFETY.md found on another one: M-VAVE's bootloader does not go on with an update after the FM-1
    // was off, also with all of it in the flash. It starts what is where the firmware goes, and does not check it.
    if (this.cold) {
      this.cold = false;
      this.dark = Boolean(this.whole && !same(this.app, this.whole)) && !this.packages.some((p) => this.has(p));
      if (this.dark) return this.show();
      this.clear(); // (a firmware that starts takes away what an update left)
    }
    if (this.waits && this.staged(BOOTLOADER)) {
      this.bootloader = true;
      this.clear();
    }
    const { id, port, plain, loader: updating } = this.runs();
    if (!updating) this.whole = this.app;
    this.starts.push(id);
    this.port = port;
    const program = updating
      ? spawn(updating(), ['run', this.flash], { env: { ...process.env, LDR_PIPE_TRY_MS: '3000' } })
      : spawn(running(id), [this.flash, ...(plain ? ['plain'] : [])]);
    this.program = program;
    program.stderr!.on('data', (text) => (this.log += text));
    let message: number[] = [], count = 0;
    program.stdin!.on('error', () => {});
    program.stdout!.on('data', (data: Buffer) => {
      for (const b of data) {
        if (b === 0xf0) message = [];
        message.push(b);
        if (b !== 0xf7) continue;
        if (this.program !== program) return;
        const whole = message;
        if (whole.length > 15 && whole.length < 25) this.onRequest?.(updating ? 'loader' : 'running', ++count);
        if (this.program === program && this.cable) this.answer(whole);
      }
    });
    program.on('exit', (code) => {
      if (this.program !== program) return;
      this.program = undefined;
      void this.show();
      const again = updating ? code === 0 : code === 10;
      if (!again) this.log += `it stopped with ${code}\n`;
      else setTimeout(() => this.on && !this.program && void this.boot(), 700);
    });
    await this.show();
  }

  /** The cable goes in. It is switched on, if it was off. */
  async plug() {
    this.cable = true;
    if (this.on) return this.show();
    this.on = true;
    await this.boot();
  }

  /** The cable comes out, and it goes on with its battery. */
  async pull() {
    this.cable = false;
    await this.show();
  }

  /** The cable comes out and it is switched off at once, or its battery is empty. It starts from its flash next time. */
  async unplug() {
    const { program } = this;
    this.cold = true;
    this.cable = this.on = false;
    this.program = undefined;
    await this.show();
    if (program && program.exitCode === null) {
      await new Promise((resolve) => {
        program.once('exit', resolve);
        program.kill('SIGKILL');
      });
    }
  }
}

/** Runs in the page: Web MIDI with the ports that the test plugs in. */
function webMidi() {
  const inputs = new Map<string, any>(), outputs = new Map<string, any>();
  const access = { inputs, outputs, sysexEnabled: true, onstatechange: null as null | (() => void) };
  const listeners = new Set<(e: object) => void>();
  let made = 0;
  const port = (name: string, type: string) => ({
    id: `${type}-${++made}`, name, type, state: 'connected', connection: 'closed', onmidimessage: null as null | ((e: object) => void),
    async open() {
      if ((globalThis as any).fm1.taken) throw new DOMException('taken', 'InvalidAccessError');
      this.connection = 'open'; access.onstatechange?.();
      return this;
    },
    async close() { this.connection = 'closed'; access.onstatechange?.(); return this; },
    addEventListener: (_: string, l: (e: object) => void) => listeners.add(l),
    removeEventListener: (_: string, l: (e: object) => void) => listeners.delete(l),
    send(bytes: Iterable<number>) {
      if (this.state !== 'connected') throw new DOMException('gone', 'InvalidStateError');
      if (this === outputs.get('fm1')) void (globalThis as any).toFM1([...bytes]);
    },
  });
  (globalThis as any).fm1 = {
    refuse: false,
    taken: false,
    plug(name?: string) {
      for (const [ports, type] of [[inputs, 'input'], [outputs, 'output']] as const) {
        const old = ports.get('fm1');
        if (old) old.state = 'disconnected';
        ports.delete('fm1');
        if (name) ports.set('fm1', port(name, type));
      }
      access.onstatechange?.();
    },
    /** other gear, that answers nothing */
    add(name: string) {
      inputs.set(name, port(name, 'input'));
      outputs.set(name, port(name, 'output'));
      access.onstatechange?.();
    },
    receive(bytes: number[]) {
      const input = inputs.get('fm1'), event = { data: Uint8Array.from(bytes), target: input };
      input?.onmidimessage?.(event);
      for (const l of listeners) l(event);
    },
  };
  navigator.requestMIDIAccess = (async () => {
    if ((globalThis as any).fm1.refuse) throw new DOMException('denied', 'NotAllowedError');
    return access;
  }) as any;
  // The browser says that it has not allowed anything yet, unless a test says so.
  const query = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = async (d) => ((d.name as string) === 'midi' ? ({ state: (globalThis as any).fm1allowed ? 'granted' : 'prompt' } as PermissionStatus) : query(d));
}
