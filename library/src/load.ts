// SPDX-License-Identifier: AGPL-3.0-or-later
import { keepAwake } from './awake.ts';
import { type Binding, Bindings, KNOBS } from './bindings.ts';
import { type Curve, controls, type Message, movedBy, OURS } from './controls.ts';
import { connect, type Device } from './device.ts';
import { type Duck, ducks } from './ducks.ts';
import { Effects, SYNC } from './effects.ts';
import { type Button, ENCODERS, type Hands } from './front.ts';
import { type Fed, Held } from './held.ts';
import { Keys, names, type Source, SOUNDS } from './keys.ts';
import { Knobs } from './knobs.ts';
import { MUTE_NEEDS, Mutes, type MutesPage } from './mutes.ts';
import { isDrum, levels, type Sound, sound } from './notes.ts';
import { Notice, type NoticePage } from './notice.ts';
import { Output } from './output.ts';
import { byHand, type Line, name, Parts, PARTS, type Place } from './parts.ts';
import { LOOK_EVERY as LOOK_AT_PAGE_EVERY, Player, PLAYER_NEEDS, type PlayerPage, undo } from './player.ts';
import type { BlockState, KeysSound, Knob, PageState, Row } from './protocol.ts';
import { Rows } from './rows.ts';
import { SLIDER_NEEDS, type SliderPage, Sliders } from './sliders.ts';

/** The parts of Strudel's page that the Library uses. They are not a versioned API: `load` checks them first. */
interface Page {
  Pattern: { prototype: Pattern };
  /** Adds a control: a method of every pattern, and a function in what it returns, both under its name. */
  registerControl(name: string): Record<string, unknown>;
  logger(message: string): void;
  strudelMirror: { repl: Repl };
  /** From the audio clock's seconds, which `onSchedule` gives, to the page's clock in ms. undefined: not ready yet. */
  getClockBridge(): { getPerformanceTime(seconds: number): number | undefined };
  /** The curve that setGainCurve() set, on one level. Not in NEEDS: without it, levels are taken as they are. */
  applyGainCurve?(level: number): unknown;
  /** The name in a note's value of a control written with another: `cutoff` for `lpf`. Not in NEEDS: without it, the Library
   * knows the usual ones. */
  getControlName?(written: string): unknown;
  /** Strudel's audio context. Not in NEEDS: without it, notes are only up to 20 ms off in the first half minute, and move by
   * 10 ms after 30 s of silence in the browser. */
  getAudioContext?(): AudioContext;
  /** The browser's. Not there in a page that may not keep anything. */
  localStorage?: Pick<Storage, 'getItem' | 'setItem'>;
  /** The browser's, not Strudel's: missing ones are reported when the Library looks for the Device. */
  navigator?: { requestMIDIAccess?(options: { sysex: boolean }): Promise<MIDIAccess> };
  addEventListener?(type: 'pagehide' | 'message', listener: (event: Event) => void): void;
  lino?: unknown;
}

interface Repl {
  /** Each Ctrl+Enter. Evaluations share Strudel's list of Blocks: two at once both get every Block of both. */
  evaluate(code: string, autostart?: boolean): Promise<unknown>;
  /** `activeCode`: the code of the last evaluation that worked. `evalError`: why the last one did not. Not in NEEDS, as it is not there
   * before a mistake: without it a mistake passes for none. */
  state: { activeCode?: string; evalError?: unknown };
  scheduler: Scheduler;
}

interface Scheduler {
  /** What plays now: a new object at every evaluation, set before its first note. */
  pattern?: unknown;
  /** Called by every evaluation that works, with what it plays. */
  setPattern(pattern: unknown, autostart?: boolean): unknown;
  /** Called by play, stop and pause. */
  setStarted(started: boolean): void;
  /** The cycle that plays now, with its fraction. 0 when stopped. */
  now(): number;
  /** Cycles a second. Not in NEEDS: without it the tempo is that of the notes that go to the Device. */
  cps?: unknown;
}

interface Pattern {
  /**
   * Calls `play` for each note, with the audio clock's second at which it plays and the cycles a second then. With
   * `dominant`, the note does not play in the browser.
   */
  onSchedule(play: (hap: Hap, seconds: number, cps: number) => void, dominant: boolean): Pattern;
  withHap(change: (hap: Hap) => Hap): Pattern;
  /**
   * The pattern, asked with the state that `change` gives. Strudel calls it on every Block at each evaluation, to put
   * the Block's name in `controls.id`, before all() joins the Blocks.
   */
  withState(change: (state: PatternState) => PatternState): Pattern;
  /** The notes from one cycle to another. Without Strudel's scheduler, asking has no effect on what plays. */
  queryArc(begin: number, end: number): Hap[];
  lino?: Lino;
  keys?: (this: Pattern) => Pattern;
}

/** A note of a pattern. `duration` is in cycles, `clip` included: a Fraction, which is a number through valueOf. */
interface Hap {
  value: unknown;
  duration: { valueOf(): number };
  /** What patterns attach to a note. `lino` is ours. */
  context?: { lino?: Line };
  setContext(context: object): Hap;
}

interface PatternState {
  controls?: { id?: unknown };
}

type Lino = ((this: Pattern, part?: unknown) => Pattern) & { [VERSION]?: string };

/** The buttons of the first six Blocks, in their order. */
const MUTE_BUTTONS: Button[] = ['FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO'];
/** How long after the audio clock the sound is heard, in ms: output.ts. */
const DELAY_KEPT = 'strudelino.outputDelay';
const LOOK_EVERY = 50; // ms
/** How long before its time a change without a note is sent, in ms. */
const SETTINGS_AHEAD = 50;

export const NEEDS = [
  'Pattern.prototype.onSchedule', 'Pattern.prototype.withHap', 'Pattern.prototype.withState', 'Pattern.prototype.queryArc',
  'Hap.prototype.setContext', 'registerControl', 'logger', 'getClockBridge', 'strudelMirror.repl.evaluate', 'strudelMirror.repl.state',
  'strudelMirror.repl.scheduler', 'strudelMirror.repl.scheduler.setPattern', 'strudelMirror.repl.scheduler.setStarted',
  'strudelMirror.repl.scheduler.now',
];

/**
 * How far an evaluation looks ahead for its lines, to give them their Parts: this many cycles, but no new one after
 * this many ms, because Strudel's scheduler waits meanwhile. A line that starts later gets its Part at its first note.
 */
const AHEAD = { cycles: 8, ms: 20 };

/** What lino.latencyMs() takes, in ms. Below -100 the notes would reach the Device too close to their time. */
const LATENCY = { least: -100, most: 1000 };

/** Marks our `.lino()`, so that another copy of the Library can tell it from somebody else's. */
const VERSION = Symbol.for('strudelino.version');

type Warn = (key: string, message: string) => void;

/** Finds the Device and says hello, through the browser's Web MIDI. */
function webMidi(page: Page, version: string, warn: Warn, hands: Hands, changed: () => void): Device {
  const device = connect({
    midi: () => page.navigator!.requestMIDIAccess!({ sysex: true }),
    log: (message) => page.logger(message),
    version,
    warn,
    hands,
    changed,
  });
  page.addEventListener?.('pagehide', () => device.goodbye());
  return device;
}

/**
 * Looks for the Device and adds `.lino()` to the page's patterns. Throws, leaving the page as it was, if that is not
 * possible. false: a copy of the Library was already running, and stays. `device` stands in for the Device in tests.
 */
export function load(
  global: object,
  version: string,
  device: (page: Page, warn: Warn, hands: Hands, changed: () => void) => Device = (page, warn, hands, changed) => webMidi(page, version, warn, hands, changed),
): boolean {
  const missing = NEEDS.filter((path) => find(global, path) == null);
  if (missing.length) {
    unable(global);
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
    return false;
  }
  if (page.lino !== undefined) {
    throw new Error(`[lino] Strudelino ${version} cannot start: something else on this page already uses the name lino`);
  }
  if ('keys' in patterns) {
    throw new Error(`[lino] Strudelino ${version} cannot start: something else on this page already uses the name .keys()`);
  }
  const taken = OURS.find((name) => name in patterns || (page as unknown as Record<string, unknown>)[name] !== undefined);
  if (taken) {
    throw new Error(`[lino] Strudelino ${version} cannot start: something else on this page already uses the name ${taken}`);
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

  // The curve may change while the page is open: it is asked for each level of each note.
  const curve: Curve = (level) => {
    if (!page.applyGainCurve) return level;
    try {
      const curved = page.applyGainCurve(level);
      if (typeof curved === 'number' && Number.isFinite(curved)) return curved;
    } catch {}
    warn('gain curve', 'The function given to setGainCurve() does not give a number: levels are played without it.');
    return level;
  };
  if (!page.applyGainCurve) {
    page.logger("[lino] Strudel's gain curve cannot be read on this page: setGainCurve() does not change the Device's levels.");
  }

  for (const name of OURS) Object.assign(page, page.registerControl(name)); // (Strudel's own controls are functions of the page too)

  const knobs = turnSliders(global as SliderPage, version, (message) => page.logger(`[lino] ${message}`),
    { row: (row) => found.row(row), knob: (all) => found.knob(all) }, () => keys.look());
  const found: Device = device(page, warn, {
    turned(encoder, clicks, at) {
      const k = ENCODERS.indexOf(encoder);
      if (k < KNOBS) knobs.turned(k, clicks, at);
      else if (encoder === 'SELECT') knobs.select(clicks);
      else if (encoder === 'ALGORITHM') buttons.undo(clicks);
    },
    pressed(button, down) {
      if (!down) return;
      const block = MUTE_BUTTONS.indexOf(button);
      if (block >= 0) buttons.mute(block);
      else if (button === 'HOME') knobs.select(-Infinity);
      else if (button === 'PLAY') buttons.play();
      else if (button === 'SAVE') buttons.save();
    },
    connected() {
      knobs.connected();
      buttons.connected();
      keys.connected();
    },
  }, () => queueMicrotask(() => tell())); // (it may change before `device` returns)

  // The notice in the page, while what plays has something for the Device and the Device is silent.
  const notice = new Notice(global as NoticePage);
  let forDevice = false;
  const tell = () => {
    const why = found.why();
    if (why === 'looking' && forDevice) return; // (what it says stays, until it is known)
    notice.say(forDevice && why !== 'looking' ? why : undefined);
  };

  const buttons = pressButtons(global as PlayerPage & MutesPage, version, (message) => page.logger(`[lino] ${message}`), (state) => found.page(state));

  // The Part of each line. Every note carries what is needed to choose it: the name of its Block, which Strudel tells
  // only to the pattern inside all(), and the Part chosen by hand.
  const parts = new Parts();
  const note = (hap: Hap, line: Line) => hap.setContext({ ...hap.context, lino: { ...line, ...hap.context?.lino } });
  const withState = patterns.withState;
  patterns.withState = function (change) {
    let block: unknown;
    return withState.call(this, (state) => {
      const changed = change(state);
      block = changed.controls?.id;
      return changed;
    }).withHap((hap) => (typeof block === 'string' ? note(hap, { block }) : hap));
  };
  /**
   * The lines on the Device in what is about to play, in the order of their Blocks. The first note of each line that ends with .keys()
   * goes to `forKeys`, by its Block.
   */
  function* ahead(pattern: unknown, forKeys: Map<string, Source>) {
    const { queryArc } = (pattern ?? {}) as Partial<Pattern>;
    if (!queryArc) return;
    const cycle = Math.floor(page.strudelMirror.repl.scheduler.now());
    const start = performance.now();
    for (let i = 0; i < AHEAD.cycles && (!i || performance.now() - start < AHEAD.ms); i++) {
      for (const { value, context } of queryArc.call(pattern as Pattern, cycle + i, cycle + i + 1)) {
        if (typeof value !== 'object' || !value) continue;
        forDevice ||= Boolean(context?.lino?.sent || context?.lino?.keys);
        if (context?.lino?.keys) {
          const block = context.lino.block ?? '';
          if (!forKeys.has(block)) forKeys.set(block, { value, context });
          continue;
        }
        if (!context?.lino?.sent) continue;
        const s = sound(value as Record<string, unknown>);
        if ('sound' in s && !isDrum(s.sound)) yield { line: context.lino, sound: s.sound };
      }
    }
  }

  // Chrome's sound: kept awake, and looked at often, to know when it is heard. If any of it fails, the notes play all the
  // same, at the times that Strudel gives.
  const output = new Output({
    read: () => {
      try {
        const kept = Number.parseFloat(page.localStorage?.getItem(DELAY_KEPT) ?? '');
        return kept >= 0 && kept < 1000 ? kept : undefined;
      } catch {
        return undefined;
      }
    },
    write: (delay) => {
      try {
        page.localStorage?.setItem(DELAY_KEPT, delay.toFixed(1));
      } catch {}
    },
  });
  const look = () => {
    try {
      const context = page.getAudioContext!();
      const current = context.currentTime * 1000;
      const { performanceTime, contextTime } = context.getOutputTimestamp();
      output.look({ now: performance.now(), current, heardAt: performanceTime ?? 0, heard: (contextTime ?? 0) * 1000 });
    } catch {}
  };

  // The Device's one delay, and Strudel's tempo, which its time can come from. A new tempo goes after the notes already sent.
  const effects = new Effects();
  let lastAt = 0;
  const tempo = (cps: unknown) => {
    const changed = typeof cps === 'number' ? effects.tempo(cps) : undefined;
    if (changed) found.settings(Math.max(performance.now() + SETTINGS_AHEAD, lastAt + 1), changed);
  };
  let looking: ReturnType<typeof setInterval> | undefined;
  const stayAwake = () => {
    if (!page.getAudioContext) return;
    try {
      keepAwake(page.getAudioContext());
    } catch {}
    looking ??= setInterval(() => {
      look();
      tempo(page.strudelMirror.repl.scheduler.cps);
    }, LOOK_EVERY);
    (looking as { unref?(): void }).unref?.(); // (in Node, for the tests)
  };

  // lino.latencyMs(): what the evaluation under way asks for, and what plays
  let asked = 0;
  let latency = 0;
  follow(page.strudelMirror.repl, {
    evaluating: (code, starts) => {
      asked = 0;
      knobs.evaluating(code);
      buttons.evaluating(starts);
    },
    ended: () => {
      buttons.ended();
      keys.look();
    },
    mayStart: () => buttons.mayStart(),
    playing: (pattern) => {
      stayAwake();
      latency = asked;
      effects.evaluated();
      const forKeys = new Map<string, Source>();
      forDevice = false;
      parts.plan(ahead(pattern, forKeys));
      tell();
      keys.evaluated([...forKeys.values()]);
      const { onSchedule } = (pattern ?? {}) as Partial<Pattern>;
      return onSchedule ? onSchedule.call(pattern as Pattern, listen, false) : pattern;
    },
    stopped: () => found.release(),
    toggled: () => buttons.look(),
  });

  // A note reaches each `.lino()` around it in turn, with the same hap and time: all(lino) wraps Blocks that may
  // already end with `.lino()`. Only the first sends it.
  let last: { hap: Hap; seconds: number } | undefined;
  /** When a note is to be heard, on the page's clock in ms. undefined: the page's clocks are not yet compared. */
  const timeOf = (seconds: number) => {
    const strudels = page.getClockBridge().getPerformanceTime(seconds); // (always asked: it goes on settling)
    const at = output.at(seconds, performance.now()) ?? strudels;
    return at === undefined || !Number.isFinite(at) ? undefined : at + latency;
  };
  const turnDown = (at: number, all: Duck[]) => all.forEach((duck) => found.duck(at, duck));
  const shared = (who: string, part: number) => `No Part is left for ${who}: the Device has ${PARTS} synth Parts. It shares Part ${part}.`;
  /** A note's value with its sliders where they are now, and those whose turns it goes along with on the Device. */
  const withSliders = (hap: Source) => {
    const value = hap.value as Record<string, unknown>;
    const feeding = knobs.feeding(value, hap.context);
    return { value: feeding.size ? { ...value, ...Object.fromEntries([...feeding].map(([key, { slider }]) => [key, slider!.value])) } : value, feeding };
  };
  /** The level and the controls of a sound, and what the log says of them. */
  const dressed = (
    hap: Source, value: Record<string, unknown>, feeding: ReturnType<typeof withSliders>['feeding'], s: Sound, cps: number, messages: Message[] = [],
  ) => {
    const c = controls(value, curve, s.sound, cps, feeding);
    const sync = value.delaytime == null ? (Number.isFinite(Number(value.delaysync ?? SYNC)) ? Number(value.delaysync ?? SYNC) : SYNC) : undefined;
    const [, block] = name(hap.context?.lino ?? {}, s.sound);
    c.messages.push(...effects.note(block, c.controls, sync), ...messages);
    for (const { key, message } of c.messages) warn(key, message);
    // The two factors of the level go apart if one of them can move, so that the other stays the note's own.
    const level = (v: Record<string, unknown>) => (feeding.has('gain') || feeding.has('velocity') ? levels(v, curve) : { gain: s.gain });
    const all = (v: Record<string, unknown>): Record<string, number> => ({ ...controls(v, curve, s.sound, cps, feeding).controls, ...level(v) });
    const fed = [...feeding].flatMap(([key, { number }]): Fed[] => {
      const control = movedBy(key, value);
      if (!control || !(control in c.controls || control in level(value))) return [];
      return [{ key, control, binding: number, at: (v) => all({ ...value, [key]: v })[control] }];
    });
    const follow = fed.length ? { follow: knobs.follow(fed) } : {};
    const { gain, ...velocity } = level(value);
    return { gain, controls: { ...c.controls, ...velocity }, ...follow };
  };
  const play = (hap: Hap, seconds: number, cps: number) => {
    if (hap.context?.lino?.keys || (last?.hap === hap && last.seconds === seconds)) return;
    last = { hap, seconds };
    if (!forDevice) { // (a line that starts later than what is looked ahead)
      forDevice = true;
      tell();
    }
    const notice = found.notice(); // why the notes stay silent
    if (notice) return warn('notice', notice);
    said.delete('notice'); // (the Device is back: if it goes again, the log says so again)
    if (found.state !== 'connected' || typeof hap.value !== 'object' || !hap.value) return;
    const { value, feeding } = withSliders(hap);
    const at = timeOf(seconds);
    const down = ducks(value);
    if (at !== undefined) turnDown(at, down.ducks); // (as in Strudel, also if the note itself is silent)
    const s = sound(value, curve, feeding.has('fmi'));
    if ('missing' in s) return warn(`sound ${s.missing}`, `The Device has no sound "${s.missing}": its notes are silent.`);
    if ('invalid' in s) return warn(`invalid ${s.invalid}`, `"${s.invalid}" is not a note: it is left out.`);
    if (at === undefined) return;
    const drum = isDrum(s.sound); // (they have a Part of their own, also with .lino(2), and without clip a hit plays to its end)
    const long = Number(hap.duration) / cps, duration = !drum ? long : value.clip == null ? 0 : Math.max(long, 0.001);
    const { part, sharing }: Place = drum ? { part: 0 } : parts.place(hap.context?.lino ?? {}, s.sound);
    if (sharing) {
      warn(`part ${sharing}`, shared(sharing, part));
    }
    const { gain, ...made } = dressed(hap, value, feeding, s, cps, down.messages);
    lastAt = Math.max(lastAt, at);
    found.play({ at, part, sound: s.sound, pitch: s.pitch, duration, gain, ...made });
    tempo(cps);
  };


  /** The sounds that the lines with .keys() give to the Device's keys. */
  const keys: Keys = new Keys((sources) => {
    const cps = Number(page.strudelMirror.repl.scheduler.cps);
    const all = sources.flatMap((source) => {
      const { value, feeding } = withSliders(source);
      const s = sound({ ...value, note: undefined, freq: undefined, octave: undefined }, curve, feeding.has('fmi'));
      if ('missing' in s) warn(`sound ${s.missing}`, `The Device has no sound "${s.missing}": the keys do not get it.`);
      if ('invalid' in s) warn(`invalid ${s.invalid}`, `"${s.invalid}" is not a level: the keys do not get that sound.`);
      return 'sound' in s ? [{ source, line: source.context?.lino ?? {}, s, sound: s.sound, value, feeding }] : [];
    });
    const called = names(all);
    if (all.length > SOUNDS) {
      const out = called.slice(SOUNDS).map((name) => `"${name}"`).join(', ');
      warn('keys', `The Device keeps ${SOUNDS} sounds of .keys(): ${out} is left out.`);
    }
    const kept = all.slice(0, SOUNDS);
    const synths = kept.filter(({ sound }) => !isDrum(sound));
    const places = parts.planKeys(synths);
    return kept.map((one, k): KeysSound => {
      const { part, sharing }: Place = places[synths.indexOf(one)] ?? { part: 0 };
      if (sharing) warn(`part ${sharing}`, shared(sharing, part));
      const { gain, ...made } = dressed(one.source, one.value, one.feeding, one.s, cps > 0 ? cps : 0.5);
      return { part, name: called[k]!, sound: one.sound, ...made, controls: { gain, ...made.controls } };
    });
  }, (all) => found.keys(all));

  // The notes that play in the browser turn the Device's down too: every pattern that plays is listened to, whole.
  const listen = (hap: Hap, seconds: number) => {
    const value = hap.value as Record<string, unknown> | undefined;
    if (typeof value !== 'object' || value?.duckorbit == null || hap.context?.lino?.sent || hap.context?.lino?.keys || found.state !== 'connected') return;
    const at = timeOf(seconds);
    if (at !== undefined) turnDown(at, ducks(value).ducks); // (what the Device does not play of it, the browser plays)
  };

  // A Part already chosen by hand stays: all(lino) comes after the Block's own .lino(2).
  const lino: Lino = function (part) {
    const chosen = byHand(part);
    const line: Line = chosen ? { sent: true, part: chosen } : { sent: true };
    return this.withHap((hap) => note(hap, line)).onSchedule(play, true);
  };
  // Silent in the browser too: Strudel leaves a note to what onSchedule asks for.
  patterns.keys = function () {
    return this.withHap((hap) => note(hap, { keys: true })).onSchedule(() => {}, true);
  };
  lino[VERSION] = version;
  patterns.lino = lino;
  page.lino = Object.assign((pattern: Pattern) => lino.call(pattern), {
    /** Plays the Device's pattern notes `ms` later, or earlier, from this evaluation on. */
    latencyMs(ms: unknown) {
      if (typeof ms !== 'number' || !(ms >= LATENCY.least && ms <= LATENCY.most)) {
        const given = typeof ms === 'object' && ms ? 'a pattern or an object' : typeof ms === 'string' ? `"${ms}"` : String(ms);
        throw new Error(
          `[lino] lino.latencyMs() takes a number of milliseconds from ${LATENCY.least} to ${LATENCY.most}, ` +
            `such as lino.latencyMs(30): ${given} is not one.`,
        );
      }
      asked = ms;
    },
  });
  return true;
}

/**
 * The knobs on the page's sliders, and the rows of the Device's screen that show them. They depend on more of Strudel than the notes do: if something they need is missing, or
 * fails while they turn, the log says so once and they do nothing, and the notes still play.
 */
function turnSliders(
  page: SliderPage & Pick<Page, 'getControlName' | 'addEventListener'>, version: string, log: (message: string) => void,
  send: { row(row: Row): boolean; knob(knobs: Knob[]): boolean }, evaluated: () => void,
) {
  let sliders: Sliders | undefined;
  let bindings: Bindings | undefined;
  let knobs: Knobs | undefined;
  let rows: Rows | undefined;
  let held: Held | undefined;
  const off = (why: string) => {
    rows?.stop();
    held?.stop();
    sliders = bindings = knobs = rows = held = undefined;
    log(`Strudel has changed: the Device's knobs do not move sliders with Strudelino ${version}. ${why}. Look for a newer version of Strudelino.`);
  };
  const guarded = (what: () => void) => {
    try {
      what();
    } catch (e) {
      if (knobs) off((e as Error).message);
    }
  };
  const missing = SLIDER_NEEDS.filter((path) => find(page, path) == null);
  if (missing.length) off(`Missing: ${missing.join(', ')}`);
  else {
    try {
      const followed = new Sliders(page, {
        evaluated: (started) => guarded(() => {
          if (sliders?.known() === false) off('Their values have other names');
          bindings?.evaluated();
          knobs?.evaluated(started);
          held?.evaluated();
          rows?.evaluated();
          evaluated();
        }),
        edited: (ours) => guarded(() => {
          bindings?.edited(ours);
          rows?.changed();
        }),
        undone: () => guarded(() => {
          knobs?.undone();
          held?.look();
        }),
      }, () => performance.now());
      sliders = followed;
      bindings = new Bindings(followed);
      knobs = new Knobs(followed, bindings);
      const { getControlName } = page;
      held = new Held(bindings, send.knob, getControlName && ((name) => String(getControlName(name) ?? name)), guarded);
      rows = new Rows(bindings, send.row, guarded);
      // The mouse on a slider: Strudel gives the new value to the patterns when it gets this message, before we do.
      page.addEventListener?.('message', (e) => {
        if ((e as MessageEvent<{ type?: unknown } | null>).data?.type === 'cm-slider') guarded(() => held?.look());
      });
    } catch (e) {
      off(`Missing: ${(e as Error).message}`);
    }
  }
  return {
    turned: (k: number, clicks: number, at: number) => guarded(() => {
      knobs?.turned(k, clicks, at);
      held?.look(); // (what is heard goes first)
      rows?.changed();
    }),
    /** The Bindings that feed a note, by the name of the control in its value. */
    feeding: (value: Record<string, unknown>, context: object | undefined): Map<string, Binding> => {
      let found = new Map<string, Binding>();
      guarded(() => (found = held?.feeding(value, context) ?? found));
      return found;
    },
    follow: (fed: Fed[]) => held?.follow(fed) ?? [],
    /** Goes to the group of four sliders that is so many further, or as far as there are. */
    select: (by: number) => {
      bindings?.select(by);
      rows?.changed();
    },
    /** The Device knows nothing of this page yet. */
    connected: () => rows?.connected(),
    evaluating: (code: string) => guarded(() => sliders?.evaluating(code)),
  };
}

/**
 * What PLAY, SAVE, ALGORITHM and the mute buttons do, and the lights. As for the knobs, what Strudel no longer has is said once, and the rest works.
 */
function pressButtons(page: PlayerPage & MutesPage, version: string, log: (message: string) => void, send: (state: PageState) => boolean) {
  let player: Player | undefined;
  let mutes: Mutes | undefined;
  let undoes = true;
  let looking: ReturnType<typeof setInterval> | undefined;
  type Which = 'play' | 'undo' | 'mute';
  const NEEDED: Record<Which, { what: string; needs: string[] }> = {
    ...PLAYER_NEEDS,
    mute: { what: 'the mute buttons do nothing', needs: MUTE_NEEDS },
  };
  const off = (which: Which, why: string) => {
    if (which === 'undo') undoes = false;
    else mutes = undefined;
    if (which === 'play') {
      clearInterval(looking);
      player = undefined;
    }
    log(`Strudel has changed: with Strudelino ${version}, ${NEEDED[which].what}. ${why}. Look for a newer version of Strudelino.`);
  };
  const guarded = (which: Which, what: () => void) => {
    try {
      what();
    } catch (e) {
      off(which, (e as Error).message);
    }
  };
  const takeBack = (steps: number) => guarded('undo', () => undoes && undo(page, -steps));
  for (const which of ['play', 'undo', 'mute'] as const) {
    if (which === 'mute' && !player) continue; // (no evaluation would follow)
    const missing = NEEDED[which].needs.filter((path) => find(page, path) == null);
    if (missing.length) off(which, `Missing: ${missing.join(', ')}`);
    else if (which === 'mute') mutes = new Mutes(page, takeBack);
    else if (which === 'play') {
      const states = () => {
        let blocks: BlockState[] = [];
        guarded('mute', () => (blocks = mutes?.states() ?? []));
        return blocks;
      };
      const made = (player = new Player(page, send, log, states));
      looking = setInterval(() => guarded('play', () => made.look()), LOOK_AT_PAGE_EVERY);
      (looking as { unref?(): void }).unref?.(); // (in Node, for the tests)
    }
  }
  return {
    play: () => guarded('play', () => player?.play()),
    save: () => guarded('play', () => player?.save()),
    mute: (k: number) => guarded('mute', () => mutes?.press(k) && player?.changed()),
    undo: (clicks: number) => guarded('undo', () => undoes && undo(page, clicks)),
    connected: () => guarded('play', () => player?.connected()),
    look: () => guarded('play', () => player?.look()),
    evaluating: (starts?: boolean) => {
      mutes?.evaluating();
      player?.evaluating(starts);
    },
    ended: () => {
      guarded('mute', () => mutes?.ended(page.strudelMirror.repl.state.evalError != null));
      guarded('play', () => player?.ended());
    },
    mayStart: () => player?.mayStart ?? true,
  };
}

/**
 * Follows Strudel's evaluations and its play and stop, which have no hooks of their own:
 * - `evaluating`: an evaluation starts. `playing`: one worked, and its `pattern` takes over now, before its first note. What
 *   it returns plays in its place.
 * - `ended`: an evaluation that `evaluating` told of has ended, also with a mistake.
 * - `mayStart`: false: what an evaluation sets is not to start playing if nothing plays.
 * - `stopped`: stop or pause. `toggled`: stop, pause or play.
 *
 * Evaluations that run at once share Strudel's list of Blocks, so that each gets the Blocks of all: this happens when
 * Ctrl+Enter is pressed again while the Library downloads. Those evaluations started before the Library was there.
 * If more than one of them works, none of their patterns plays: the code of the last is evaluated again, alone.
 */
function follow(repl: Repl, on: {
  evaluating(code: string, starts?: boolean): void; ended(): void; playing(pattern: unknown): unknown; mayStart(): boolean; stopped(): void; toggled(): void;
}) {
  const { scheduler } = repl;
  const evaluate = repl.evaluate;
  const setPattern = scheduler.setPattern;
  const setStarted = scheduler.setStarted;
  let startedBefore = true; // evaluations that started before the Library may still end
  let endedBefore = 0; // how many of them worked
  let reevaluation: ReturnType<typeof setTimeout> | undefined;
  let endFirst: (() => void) | undefined; // ends the first of them without its pattern
  let inOrder: Promise<unknown> = Promise.resolve(); // they end in their order, so that activeCode is the last one's

  repl.evaluate = function (this: Repl, ...args) {
    startedBefore = false;
    clearTimeout(reevaluation);
    on.evaluating(...args);
    const evaluation = evaluate.apply(this, args);
    void Promise.resolve(evaluation).then(on.ended, on.ended);
    return evaluation;
  };
  scheduler.setPattern = function (this: Scheduler, pattern, autostart) {
    const set = () => {
      return setPattern.call(this, on.playing(pattern), autostart && on.mayStart());
    };
    if (!startedBefore) return set();
    if (++endedBefore === 1) {
      // Another may end in the same moment: the doubled Blocks are known only then.
      return (inOrder = new Promise<void>((resolve) => {
        endFirst = resolve;
        setTimeout(resolve);
      }).then(() => (startedBefore && endedBefore === 1 ? set() : undefined)));
    }
    endFirst?.();
    clearTimeout(reevaluation);
    reevaluation = setTimeout(() => {
      const code = repl.state.activeCode;
      if (startedBefore && code) void repl.evaluate(code, autostart);
    });
    return (inOrder = inOrder.then(() => undefined));
  };
  scheduler.setStarted = function (this: Scheduler, started) {
    setStarted.call(this, started);
    if (!started) on.stopped();
    on.toggled();
  };
}

/** This version cannot run here, so nothing follows what plays: its notice stays while the code names the Library. */
function unable(global: object) {
  const notice = new Notice(global as NoticePage);
  notice.say({ cause: 'strudel' });
  const looking = setInterval(() => {
    const code = find(global, 'strudelMirror.code');
    if (typeof code !== 'string' || code.includes('lino')) return;
    notice.say(undefined);
    clearInterval(looking);
  }, 1000);
  (looking as { unref?(): void }).unref?.(); // (in Node, for the tests)
}

function find(from: unknown, path: string): unknown {
  return path.split('.').reduce((value: any, key) => value?.[key], from);
}
