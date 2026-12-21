// SPDX-License-Identifier: AGPL-3.0-or-later
import { connect, type Device } from './device.ts';
import { sound } from './notes.ts';

/** The parts of Strudel's page that the Library uses. They are not a versioned API: `load` checks them first. */
interface Page {
  Pattern: { prototype: Pattern };
  logger(message: string): void;
  /** `pattern` is what plays now: a new object at every evaluation, set before its first note. */
  strudelMirror: { repl: { scheduler: { pattern?: unknown } } };
  /** From the audio clock's seconds, which `onSchedule` gives, to the page's clock in ms. undefined: not ready yet. */
  getClockBridge(): { getPerformanceTime(seconds: number): number | undefined };
  /** The browser's, not Strudel's: missing ones are reported when the Library looks for the Device. */
  navigator?: { requestMIDIAccess?(options: { sysex: boolean }): Promise<MIDIAccess> };
  addEventListener?(type: 'pagehide', listener: () => void): void;
}

interface Pattern {
  /**
   * Calls `play` for each note, with the audio clock's second at which it plays and the cycles a second then. With
   * `dominant`, the note does not play in the browser.
   */
  onSchedule(play: (hap: Hap, seconds: number, cps: number) => void, dominant: boolean): Pattern;
  lino?: Lino;
}

/** A note of a pattern. `duration` is in cycles, `clip` included: a Fraction, which is a number through valueOf. */
interface Hap {
  value: unknown;
  duration: { valueOf(): number };
}

type Lino = ((this: Pattern) => Pattern) & { [VERSION]?: string };

const NEEDS = ['Pattern.prototype.onSchedule', 'logger', 'strudelMirror.repl.scheduler', 'getClockBridge'];

/** Marks our `.lino()`, so that another copy of the Library can tell it from somebody else's. */
const VERSION = Symbol.for('strudelino.version');

type Warn = (key: string, message: string) => void;

/** Finds the Device and says hello, through the browser's Web MIDI. */
function webMidi(page: Page, version: string, warn: Warn): Device {
  const device = connect({
    midi: () => page.navigator!.requestMIDIAccess!({ sysex: true }),
    log: (message) => page.logger(message),
    version,
    warn,
  });
  page.addEventListener?.('pagehide', () => device.goodbye());
  return device;
}

/**
 * Looks for the Device and adds `.lino()` to the page's patterns. Throws, leaving the page as it was, if that is not
 * possible. `device` stands in for the Device in tests.
 */
export function load(
  global: object,
  version: string,
  device: (page: Page, warn: Warn) => Device = (page, warn) => webMidi(page, version, warn),
): void {
  const missing = NEEDS.filter((path) => find(global, path) == null);
  if (missing.length) {
    throw new Error(
      `[lino] Strudel has changed, and Strudelino ${version} cannot run on it. Missing: ${missing.join(', ')}. ` +
        'Look for a newer version of Strudelino.',
    );
  }
  const page = global as Page;
  const patterns = page.Pattern.prototype;

  if (patterns.lino) {
    const running = patterns.lino[VERSION];
    if (!running) {
      throw new Error(`[lino] Strudelino ${version} cannot start: something else on this page already uses the name .lino()`);
    }
    if (running !== version) {
      page.logger(`[lino] Strudelino ${running} is already running. To use ${version}, reload the page.`);
    }
    return;
  }

  // Messages appear once for each key at each evaluation. `pattern` cannot be in NEEDS: it is not there until something
  // plays. Starting from a value of our own, each message still appears once if Strudel renames it.
  let evaluation: unknown = VERSION;
  const said = new Set<string>();
  const warn: Warn = (key, message) => {
    const { pattern } = page.strudelMirror.repl.scheduler;
    if (pattern !== evaluation) {
      evaluation = pattern;
      said.clear();
    }
    if (said.has(key)) return;
    said.add(key);
    page.logger(`[lino] ${message}`);
  };

  const found = device(page, warn);

  const play = (hap: Hap, seconds: number, cps: number) => {
    const notice = found.notice(); // why the notes stay silent
    if (notice) return warn('notice', notice);
    if (found.state !== 'connected' || typeof hap.value !== 'object' || !hap.value) return;
    const s = sound(hap.value as Record<string, unknown>);
    if ('missing' in s) return warn(`sound ${s.missing}`, `The Device has no sound "${s.missing}": its notes are silent. For now it plays sawtooth only.`);
    if ('invalid' in s) return warn(`invalid ${s.invalid}`, `"${s.invalid}" is not a note: it is left out.`);
    const at = page.getClockBridge().getPerformanceTime(seconds);
    if (at === undefined || !Number.isFinite(at)) return; // (the page's clocks are not yet compared)
    found.play({ at, pitch: s.pitch, duration: Number(hap.duration) / cps, gain: s.gain });
  };

  const lino: Lino = function () {
    return this.onSchedule(play, true);
  };
  lino[VERSION] = version;
  patterns.lino = lino;
}

function find(from: unknown, path: string): unknown {
  return path.split('.').reduce((value: any, key) => value?.[key], from);
}
