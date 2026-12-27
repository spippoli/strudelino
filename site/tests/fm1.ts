// SPDX-License-Identifier: AGPL-3.0-or-later
// An FM-1 to install on, without an FM-1: its flash is a file, and fm1-base's own update code and update loader run on it as programs of this
// computer (fm1.c, and bsp/tests/ldr_pipe.c). Pulling the cable or switching it off stops the program wherever it is, and the flash keeps what
// was written until then, as on the real one.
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

/** Where the loader writes the firmware (bsp/loader/ldr_core.c). */
const APP = [0x4000, 0x93000] as const;
/** The first bytes of the staged loader and of the record that starts it (bsp/chip/ota.c). */
const LOADER = 0xe0000, RECORD = 0xe4f00;

function compile(name: string, source: string, flags: string[]) {
  const program = join(DIR, name);
  if (!existsSync(program)) execFileSync('cc', ['-std=c11', '-D_DEFAULT_SOURCE', '-O1', '-w', '-I', `${BASE}bsp/chip`, ...flags, source, '-o', program]);
  return program;
}
const loader = () => compile('loader', `${BASE}bsp/tests/ldr_pipe.c`, ['-DLDR_FAST_CHUNK=4096u', '-DOTA_FRAME_MAX=4200u']);
const running = (id: string) => compile(id, here('fm1.c'), [`-DFELUCCA_ID="${id}"`]);

const flashOf = (raw: Uint8Array) => {
  const image: Uint8Array = logicalImage(raw);
  const { off, len } = (ufwEntries(image) as Record<number, { off: number; len: number }>)[0]!;
  return image.subarray(off, off + len);
};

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
  private plugged = false;
  private page: Page | undefined;
  /** called at each read of the package, counted since the program started, for tests that cut it there */
  onRequest: ((mode: 'running' | 'loader', count: number) => void) | undefined;
  /** what it starts as, each time */
  readonly starts: string[] = [];
  /** every message it was sent */
  readonly sent: number[][] = [];

  constructor(start: Start, packages: Uint8Array[]) {
    this.start = start;
    this.packages = packages;
    execFileSync(loader(), ['init', this.flash, `${this.flash}.image`]);
    const bytes = readFileSync(this.flash);
    bytes.fill(0xff, LOADER, LOADER + 0x5000); // (init leaves an update that waits)
    writeFileSync(this.flash, bytes);
  }

  get bytes() {
    return readFileSync(this.flash);
  }

  /** The firmware in the flash is this package's, byte for byte. */
  has(raw: Uint8Array) {
    return Buffer.compare(this.bytes.subarray(...APP), Buffer.from(flashOf(raw).subarray(...APP))) === 0;
  }

  /** An update waits: at power-on the update loader starts, not the firmware. */
  get waits() {
    const { bytes } = this;
    return bytes[LOADER] !== 0xff && bytes[RECORD + 2] === 0x0d && bytes[RECORD + 3] === 0x5a;
  }

  /** What it runs when it is switched on. */
  private runs(): Start & { loader: boolean } {
    if (this.waits) return { id: 'ota-FM-1_900', port: 'Felucca Update', loader: true };
    const raw = this.packages.find((p) => this.has(p));
    if (raw) this.start = { id: productOf(raw), port: 'Strudelino FM-1' };
    return { ...this.start, loader: false };
  }

  /** It gets a page to be connected to. Before the page opens. */
  async connect(page: Page) {
    this.page = page;
    await page.exposeFunction('toFM1', (bytes: number[]) => {
      this.sent.push(bytes);
      this.program?.stdin?.write(Buffer.from(bytes));
    });
    await page.addInitScript(webMidi);
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && this.program) void this.show(true);
    });
  }

  private async show(there: boolean) {
    const { port } = this.runs();
    await this.page?.evaluate(([name, on]) => (globalThis as any).fm1?.plug(name, on), [port, there] as const).catch(() => {});
  }

  /** The cable goes in, with the FM-1 on. */
  async plug() {
    this.plugged = true;
    const { id, plain, loader: updating } = this.runs();
    this.starts.push(id);
    const program = updating
      ? spawn(loader(), ['run', this.flash], { env: { ...process.env, LDR_PIPE_TRY_MS: '3000' } })
      : spawn(running(id), [this.flash, ...(plain ? ['plain'] : [])]);
    this.program = program;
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
        if (this.program === program) void this.page?.evaluate((bytes) => (globalThis as any).fm1?.receive(bytes), whole).catch(() => {});
      }
    });
    program.on('exit', (code) => {
      if (this.program !== program) return;
      this.program = undefined;
      const again = updating ? code === 0 : code === 10;
      void this.show(false).then(() => {
        if (again && this.plugged) setTimeout(() => this.plugged && !this.program && void this.plug(), 700);
      });
    });
    await this.show(true);
  }

  /** The cable comes out. `off`: it is switched off too, or its battery is empty. It starts from its flash next time in both cases. */
  async unplug() {
    const { program } = this;
    this.plugged = false;
    this.program = undefined;
    await this.show(false);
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
    plug(name: string, on: boolean) {
      for (const [ports, type] of [[inputs, 'input'], [outputs, 'output']] as const) {
        const old = ports.get('fm1');
        if (old) old.state = 'disconnected';
        ports.delete('fm1');
        if (on) ports.set('fm1', port(name, type));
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
