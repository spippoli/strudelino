// SPDX-License-Identifier: AGPL-3.0-or-later
import { connect, type Device } from './device.ts';

/** The parts of Strudel's page that the Library uses. They are not a versioned API: `load` checks them first. */
interface Page {
  Pattern: { prototype: Pattern };
  logger(message: string): void;
  /** `pattern` is what plays now: a new object at every evaluation, set before its first note. */
  strudelMirror: { repl: { scheduler: { pattern?: unknown } } };
  /** The browser's, not Strudel's: missing ones are reported when the Library looks for the Device. */
  navigator?: { requestMIDIAccess?(options: { sysex: boolean }): Promise<MIDIAccess> };
  addEventListener?(type: 'pagehide', listener: () => void): void;
}

interface Pattern {
  /** Calls `play` for each note. With `dominant`, the note does not play in the browser. */
  onSchedule(play: () => void, dominant: boolean): Pattern;
  lino?: Lino;
}

type Lino = ((this: Pattern) => Pattern) & { [VERSION]?: string };

const NEEDS = ['Pattern.prototype.onSchedule', 'logger', 'strudelMirror.repl.scheduler'];

/** Marks our `.lino()`, so that another copy of the Library can tell it from somebody else's. */
const VERSION = Symbol.for('strudelino.version');

/** Finds the Device and says hello, through the browser's Web MIDI. */
function webMidi(page: Page, version: string): Device {
  const device = connect({
    midi: () => page.navigator!.requestMIDIAccess!({ sysex: true }),
    log: (message) => page.logger(message),
    version,
  });
  page.addEventListener?.('pagehide', () => device.goodbye());
  return device;
}

/**
 * Looks for the Device and adds `.lino()` to the page's patterns. Throws, leaving the page as it was, if that is not
 * possible. `device` stands in for the Device in tests.
 */
export function load(global: object, version: string, device: (page: Page) => Device = (page) => webMidi(page, version)): void {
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

  const found = device(page);

  // Why the notes stay silent, once per evaluation. `pattern` cannot be in NEEDS: it is not there until something
  // plays. Starting from a value of our own, the message still appears once if Strudel renames it.
  let reported: unknown = VERSION;
  const report = () => {
    const notice = found.notice();
    const { pattern } = page.strudelMirror.repl.scheduler;
    if (!notice || reported === pattern) return;
    reported = pattern;
    page.logger(`[lino] ${notice}`);
  };

  const lino: Lino = function () {
    return this.onSchedule(report, true);
  };
  lino[VERSION] = version;
  patterns.lino = lino;
}

function find(from: unknown, path: string): unknown {
  return path.split('.').reduce((value: any, key) => value?.[key], from);
}
