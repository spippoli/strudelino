// SPDX-License-Identifier: AGPL-3.0-or-later
// Finds the FM-1 on Web MIDI and writes a package to it, with fm1-base's update code (web/fm1ota.js, MPL-2.0, unmodified).
import { IS_MVAVE_LOADER, Updater } from '../../firmware/fm1-base/web/fm1ota.js';
import { livePorts } from '../../firmware/fm1-base/web/fm1ports.js';
import { ufwEntries } from '../../firmware/fm1-base/web/fm1pkg.js';
import { type Found, type Identity, whatRuns } from './found.ts';
import type { Package } from './packages.ts';

export type Phase = 'checking' | 'restarting' | 'writing' | 'coming back' | 'bootloader';

/** An install that did not end. `code` is fm1-base's (web/fm1ota.js), `written` tells whether the FM-1 was touched. */
export class Stopped extends Error {
  readonly code: string;
  readonly detail: string;
  readonly written: boolean;
  constructor(code: string, detail: string, written: boolean) {
    super(code);
    this.code = code;
    this.detail = detail;
    this.written = written;
  }
}

/** Asks for fm1-base's readout (device/main_fm1.c, log_frame), which has the last crash. The answer is a message for each line, `end` the last. */
const READOUT = [0xf0, 0x7d, 0x4c, 0x47, 0xf7];
const READOUT_MS = 4000;

/**
 * Whether the FM-1 had stopped, and its watchdog started it again, by what report() gives. Bit 2 of `reset p3` says so of the last start. The place where it was is kept through
 * the starts after that, but a power-off does not clear it: it leaves there whatever the RAM had, and the readout then says "?".
 */
export const froze = (lines: readonly string[]) => lines.some((line) => /^last watchdog reset in [^?]/.test(line) || (parseInt(/^reset p3 ([0-9A-F]{2})\b/.exec(line)?.[1] ?? '0', 16) & 4) !== 0);

const PICKED = 'strudelino-ports'; // the ports of unusual names that turned out to be an FM-1, for the next visits

export class Device {
  private readonly midi: MIDIAccess;
  private readonly log: (line: string) => void;
  private readonly picked: Set<string>;

  constructor(midi: MIDIAccess, log: (line: string) => void) {
    this.midi = midi;
    this.log = log;
    let kept: unknown = [];
    try {
      kept = JSON.parse(localStorage.getItem(PICKED) ?? '[]');
    } catch {} // (storage may be off)
    this.picked = new Set(Array.isArray(kept) ? kept.filter((name) => typeof name === 'string') : []);
  }

  private updater() {
    const up = new Updater(this.midi, this.log);
    for (const name of this.picked) up.allow(name);
    return up;
  }

  private keep(names: Iterable<string>) {
    for (const name of names) this.picked.add(name);
    try {
      localStorage.setItem(PICKED, JSON.stringify([...this.picked]));
    } catch {}
  }

  /** On Windows an open port keeps every other program out, strudel.cc too. */
  private async release() {
    await Promise.allSettled([...this.midi.inputs.values(), ...this.midi.outputs.values()].map((port) => port.close()));
  }

  /** What is connected. The question it asks changes nothing on the FM-1. */
  async look(): Promise<Found> {
    try {
      const up = this.updater();
      const ask = async (names: string[]) => {
        const found: Found[] = [];
        for (const name of names) {
          const dev = await up.find(null, name);
          if (!dev) continue;
          dev.link.close();
          found.push(whatRuns(dev.id as Identity, name, IS_MVAVE_LOADER));
          if (livePorts(this.midi.inputs).filter((port: MIDIInput) => port.name === name).length > 1) found.push({ kind: 'several' });
        }
        return found;
      };
      let found = await ask(up.ports().filter((name: string) => up.askable(name)));
      if (!found.length) {
        const answered: string[] = await up.answering(); // (an app of fm1-base whose port has a name of its own)
        found = await ask(answered);
        if (found.length) this.keep(answered);
      }
      if (found.length > 1) return { kind: 'several' };
      return found[0] ?? { kind: (await this.taken(up)) ? 'taken' : 'none' };
    } finally {
      await this.release();
    }
  }

  /** On Windows only one program at a time can open a port. */
  private async taken(up: Updater) {
    for (const port of livePorts(this.midi.inputs) as MIDIInput[]) {
      if (!up.askable(port.name)) continue;
      try {
        await port.open();
      } catch {
        return true;
      }
    }
    return false;
  }

  /** The ports that were not asked, as their names are not an FM-1's. */
  others(): string[] {
    const up = this.updater();
    return up.ports().filter((name: string) => !up.askable(name));
  }

  /** Asks one of them, chosen by the user. */
  async tryPort(name: string): Promise<boolean> {
    try {
      if (!(await this.updater().probe(name))) return false;
      this.keep([name]);
      return true;
    } finally {
      await this.release();
    }
  }

  /**
   * What Strudelino remembers of its last crash, with how it has been since: a line each. It writes nothing on the FM-1. undefined: no Strudelino, or it did not
   * tell everything.
   */
  async report(): Promise<string[] | undefined> {
    try {
      const up = this.updater();
      const dev = await up.findAny((id: Identity) => whatRuns(id, '', IS_MVAVE_LOADER).kind === 'ours');
      if (!dev) return undefined;
      const lines = [dev.id.text as string], until = Date.now() + READOUT_MS;
      dev.link.drain();
      dev.link.send(READOUT);
      for (let left = READOUT_MS; left > 0; left = until - Date.now()) {
        const message: Uint8Array | null = await dev.link.read(left);
        if (!message) break;
        if (READOUT.slice(0, 4).some((b, k) => message[k] !== b)) continue; // (the firmware's own messages come in between)
        const line = String.fromCharCode(...message.slice(4, -1));
        if (line === 'end') return lines;
        lines.push(line);
      }
      return undefined;
    } finally {
      await this.release();
    }
  }

  /**
   * Writes a package, and waits until the FM-1 answers with its identity. `resume`: the FM-1 is already in its update loader. `boot`: m-bootloader,
   * written by the new firmware once it runs. Throws Stopped.
   */
  async write(pkg: Package, resume: boolean, progress: (phase: Phase, percent: number) => void, boot?: Package): Promise<void> {
    const up = this.updater();
    let phase: Phase = 'checking';
    // The bar follows the bytes that the FM-1 reads, against those that it reads for this package: first the head and the loader, by the running
    // firmware, then everything, by the loader. A loader that knows how to skip what is already there gives its share by itself.
    const { 0: flash, 100: loader } = ufwEntries(pkg.image) as Record<number, { off: number; len: number } | undefined>;
    const first = resume ? 0 : 0x800 + (loader?.len ?? 0);
    const second = 0x400 + (flash ? 2 * flash.len : pkg.image.length);
    const at = (bytes: number) => progress(phase, Math.min(99, (100 * bytes) / (first + second)));
    const step = (name: string, a?: unknown, bytes = 0, percent?: number) => {
      if (name !== 'write' && name !== 'verify') this.log(`${name} ${a ?? ''}`);
      if (name === 'loader') phase = 'restarting';
      if (name === 'mode' || name === 'write') phase = 'writing';
      if (name === 'reboot') phase = 'coming back';
      if (name === 'bootstart') phase = 'bootloader';
      if (name === 'verify') at(Math.min(bytes, first));
      else if (name === 'write') at(first + (percent === undefined ? Math.min(bytes, second) : (percent / 100) * second));
      else progress(phase, phase === 'coming back' || phase === 'bootloader' ? 99 : (100 * first * Number(phase !== 'checking')) / (first + second));
    };
    try {
      if (!resume) await up.install(pkg.image, pkg.product, step, pkg.sha256);
      else if (!(await up.resume(pkg.image, step, pkg.product))) throw Object.assign(new Error('the loader stopped'), { code: 'stopped' });
      if (boot) {
        try {
          await up.installBoot(boot.image, pkg.product, step);
        } catch (e) {
          throw (e as { code?: string }).code === 'noreturn' ? e : Object.assign(new Error((e as Error).message), { code: 'bootrefused' });
        }
      }
    } catch (e) {
      const { code = 'error', detail = '', message = String(e) } = e as { code?: string; detail?: string; message?: string };
      this.log(message);
      throw new Stopped(code, detail || message, resume || phase !== 'checking');
    } finally {
      this.keep(up.answered);
      await this.release();
    }
  }
}
