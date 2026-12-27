// SPDX-License-Identifier: AGPL-3.0-or-later
// The Library on a small stand-in for strudel.cc. What the real page does is checked by live.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isolateHistory } from '@codemirror/commands';
import type { Device, State, Timed } from '../src/device.ts';
import type { Duck } from '../src/ducks.ts';
import { MUTE_NEEDS } from '../src/mutes.ts';
import { PLAYER_NEEDS } from '../src/player.ts';
import { SLIDER_NEEDS } from '../src/sliders.ts';
import type { KeysSound, Knob, PageState } from '../src/protocol.ts';
import type { Button, Hands } from '../src/front.ts';
import { load as loadOn, NEEDS } from '../src/load.ts';
import { editorPage } from './editor.ts';

/** A Device in a fixed state, with the notice that state has. `played` keeps the notes it gets, and 'release' on stop. */
const device = (state: State, notice?: string, played: (Timed | 'release')[] = [], set: [number, Record<string, number>][] = [], down: [number, Duck][] = [], turns: Knob[][] = []): Device => ({
  state, notice: () => notice, why: () => undefined, goodbye() {}, play: (note) => played.push(note), release: () => played.push('release'),
  settings: (at, controls) => set.push([at, controls]), duck: (at, duck) => down.push([at, duck]), row: () => true, page: () => true, knob: (all) => (turns.push(all), true), keys: () => true,
});
const absent = device('absent', 'No Device is connected: lines with .lino() are silent.');
const load = (page: object, version: string) => loadOn(page, version, () => absent);

interface Hap {
  value: unknown;
  duration: number | { valueOf(): number };
  context?: object;
  setContext?(context: object): Hap;
}
interface AskedWith {
  controls: { id?: string };
}
type OnSchedule = (hap: Hap, seconds: number, cps: number) => void;
const A2: Hap = { value: { note: 'a2', s: 'sawtooth' }, duration: 0.5 };

/** A new hap, as Strudel's queries make them. */
const withContext = (hap: Hap): Hap => ({ ...hap, setContext: (context) => withContext({ ...hap, context }) });

/**
 * A page with only what the Library uses. `evaluate` starts a pattern, `note` schedules one of its notes. Its audio
 * clock's second s is the page's ms 1000 s + 7. `repl.evaluate(code)` evaluates as Strudel does: it runs
 * `programs[code]`, which may wait, then sets the pattern; an error leaves the pattern that plays.
 */
function fakePage() {
  const log: string[] = [];
  class Pattern {
    schedules: OnSchedule[] = [];
    dominant = false;
    /** what the pattern plays, when it is asked with queryArc */
    haps: Hap[] = [];
    /** what the pattern makes of a hap */
    through: (hap: Hap, state: AskedWith) => Hap = (hap) => hap;
    from(through: Pattern['through']) {
      const pattern = new Pattern();
      Object.assign(pattern, { schedules: this.schedules, dominant: this.dominant, haps: this.haps, through });
      return pattern;
    }
    withHap(change: (hap: Hap) => Hap) {
      return this.from((hap, state) => change(this.through(hap, state)));
    }
    withState(change: (state: AskedWith) => AskedWith) {
      return this.from((hap, state) => this.through(hap, change(state)));
    }
    queryArc() {
      return this.haps.map((hap) => this.through(withContext(hap), { controls: {} }));
    }
    onSchedule(play: OnSchedule, dominant = true) {
      const pattern = this.from(this.through);
      pattern.schedules = [...this.schedules, play];
      pattern.dominant = this.dominant || dominant;
      return pattern;
    }
    declare lino: ((part?: unknown) => Pattern) | undefined;
  }
  const scheduler = {
    pattern: undefined as unknown,
    started: false,
    /** every pattern set, in order */
    set: [] as unknown[],
    async setPattern(pattern: unknown, autostart = false) {
      this.set.push(pattern);
      this.pattern = pattern;
      if (autostart && !this.started) this.setStarted(true);
    },
    setStarted(started: boolean) {
      this.started = started;
    },
    stop() {
      this.setStarted(false);
    },
    now: () => 0,
  };
  const programs: Record<string, () => unknown> = {};
  const registered: string[] = [];
  const repl = {
    scheduler,
    state: { activeCode: '// LOADING', pending: false, evalError: undefined as Error | undefined },
    /** the code of every evaluation, in order */
    evaluated: [] as string[],
    async evaluate(code: string, autostart = true) {
      const evaluation = repl.evaluated.push(code);
      let played: unknown;
      Object.assign(repl.state, { pending: true });
      try {
        played = await programs[code]?.();
      } catch (e) {
        log.push(`[eval] error: ${(e as Error).message}`);
        Object.assign(repl.state, { pending: false, evalError: e });
        return undefined;
      }
      const pattern = played instanceof Pattern ? played : { code, evaluation };
      await scheduler.setPattern(pattern, autostart);
      Object.assign(repl.state, { activeCode: code, pending: false, evalError: undefined });
      return pattern;
    },
  };
  const editor = editorPage();
  const page = Object.assign(editor.page, { // (the editor's own, whose slider() the Library wraps)
    Pattern, Hap: { prototype: { setContext() {} } }, logger: (message: string) => log.push(message),
    strudelMirror: {
      repl, editor: editor.view as unknown,
      get code() { return editor.code(); },
      evaluate: async (autostart = true) => void (await repl.evaluate(editor.code(), autostart)),
      stop: async () => scheduler.stop(),
    },
    getClockBridge: () => ({ getPerformanceTime: (seconds: number) => seconds * 1000 + 7 }),
    applyGainCurve: (level: number): unknown => level,
    registerControl: (name: string) => {
      registered.push(name);
      const set = function (this: Pattern) { return this; };
      Object.assign(Pattern.prototype, { [name]: set });
      return { [name]: set };
    },
  });
  return {
    page: page as Record<string, any>,
    editor,
    Pattern,
    log,
    repl,
    scheduler,
    programs,
    /** the controls added to Strudel's, in order */
    registered,
    /** the pattern that plays is a new object at every evaluation, as in Strudel */
    evaluate: () => { scheduler.pattern = {}; },
    /** every call is a new hap, as each of Strudel's queries makes new ones, which reaches each onSchedule in turn */
    note: (pattern: Pattern, hap = A2, seconds = 2, cps = 0.5) => {
      const scheduled = pattern.through(withContext(hap), { controls: {} });
      pattern.schedules.forEach((play) => play(scheduled, seconds, cps));
    },
  };
}

const line = (Pattern: ReturnType<typeof fakePage>['Pattern'], part?: unknown) => {
  const { lino } = Pattern.prototype;
  assert.ok(lino, 'patterns have .lino()');
  return lino.call(new Pattern(), part);
};

test('a .lino() line does not play in the browser', () => {
  const { page, Pattern } = fakePage();
  load(page, '1.0.0');
  assert.equal(line(Pattern).dominant, true);
  assert.equal(new Pattern().dominant, false);
});

test('the missing Device is reported once per evaluation, not per line or note', () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  load(page, '1.0.0');
  for (const evaluation of [1, 2]) {
    const lines = [line(Pattern), line(Pattern)];
    evaluate();
    for (let i = 0; i < 5; i++) lines.forEach((l) => note(l));
    assert.equal(log.length, evaluation);
  }
  assert.match(log[0]!, /no Device is connected/i);
});

test('the missing Device is still reported if Strudel no longer exposes the pattern that plays', () => {
  const { page, Pattern, log, note } = fakePage();
  load(page, '1.0.0');
  note(line(Pattern));
  assert.equal(log.length, 1);
});

for (const [gone, path, remove] of [
  ['onSchedule', 'Pattern.prototype.onSchedule', (page) => { delete page.Pattern.prototype.onSchedule; }],
  ['Pattern', 'Pattern.prototype.onSchedule', (page) => { delete page.Pattern; }],
  ['withState', 'Pattern.prototype.withState', (page) => { delete page.Pattern.prototype.withState; }],
  ['withHap', 'Pattern.prototype.withHap', (page) => { delete page.Pattern.prototype.withHap; }],
  ['queryArc', 'Pattern.prototype.queryArc', (page) => { delete page.Pattern.prototype.queryArc; }],
  ['setContext', 'Hap.prototype.setContext', (page) => { delete page.Hap; }],
  ['now', 'strudelMirror.repl.scheduler.now', (page) => { delete page.strudelMirror.repl.scheduler.now; }],
  ['logger', 'logger', (page) => { delete page.logger; }],
  ['strudelMirror', 'strudelMirror.repl.scheduler', (page) => { delete page.strudelMirror; }],
  ['registerControl', 'registerControl', (page) => { delete page.registerControl; }],
  ['getClockBridge', 'getClockBridge', (page) => { delete page.getClockBridge; }],
  ['evaluate', 'strudelMirror.repl.evaluate', (page) => { delete page.strudelMirror.repl.evaluate; }],
  ['state', 'strudelMirror.repl.state', (page) => { delete page.strudelMirror.repl.state; }],
  ['setPattern', 'strudelMirror.repl.scheduler.setPattern', (page) => { delete page.strudelMirror.repl.scheduler.setPattern; }],
  ['setStarted', 'strudelMirror.repl.scheduler.setStarted', (page) => { delete page.strudelMirror.repl.scheduler.setStarted; }],
] as [string, string, (page: Record<string, any>) => void][]) {
  test(`a missing page internal is named: ${gone}`, () => {
    const { page, Pattern } = fakePage();
    remove(page);
    assert.throws(() => load(page, '1.0.0'), (e: Error) => e.message.includes(path) && e.message.includes('1.0.0'));
    assert.equal(Pattern.prototype.lino, undefined);
  });
}

for (const [gone, named, remove] of [
  ['sliderPlugin', 'sliderPlugin', (page) => { delete page.sliderPlugin; }],
  ['sliderValues', 'sliderValues', (page) => { delete page.sliderValues; }],
  ['sliderWithID', 'sliderWithID', (page) => { delete page.sliderWithID; }],
  ['setSliderWidgets', 'setSliderWidgets.of', (page) => { delete page.setSliderWidgets; }],
  ['editor', 'strudelMirror.editor.plugin', (page) => { delete page.strudelMirror.editor; }],
  ['a part of CodeMirror', 'updateListener', (page) => {
    const { state, plugin, dispatch } = page.strudelMirror.editor;
    page.strudelMirror.editor = { state, plugin, dispatch };
  }],
] as [string, string, (page: Record<string, any>) => void][]) {
  test(`without what the knobs need, the log says so and notes still play: ${gone}`, () => {
    const { page, Pattern, log, evaluate, note } = fakePage();
    remove(page);
    const played: (Timed | 'release')[] = [];
    let hands: Hands = {};
    loadOn(page, '1.0.0', (_page, _warn, h) => ((hands = h), device('connected', undefined, played)));
    const said = log.length;
    assert.equal(said, page.strudelMirror.editor ? (page.strudelMirror.editor.contentDOM ? 1 : 2) : 3, 'and ALGORITHM and the mutes, without the editor that they work in');
    assert.match(log[0]!, /^\[lino\] Strudel has changed: the Device's knobs do not move sliders/);
    assert.ok(log[0]!.includes(named), log[0]);
    hands.turned!('KNOB 1', 1, 0);
    evaluate();
    note(line(Pattern));
    assert.equal(played.length, 1);
    assert.equal(log.length, said);
  });
}

/** Every internal of the page that a list names, gone one at a time, so that no list can grow without its message. */
for (const [who, needs, what] of [
  ['the Library', NEEDS, /cannot run/], ['the knobs', SLIDER_NEEDS, /knobs do not move sliders/],
  ['PLAY', PLAYER_NEEDS.play.needs, /PLAY, SAVE and the mute buttons do nothing/], ['ALGORITHM', PLAYER_NEEDS.undo.needs, /ALGORITHM does not undo/],
  ['the mutes', MUTE_NEEDS, /the mute buttons do nothing/],
] as [string, string[], RegExp][]) {
  test(`what is missing on the page is named: all that is needed by ${who}`, () => {
    for (const path of needs) {
      const { page, log } = fakePage();
      Object.defineProperty(page.strudelMirror, 'code', { value: '', configurable: true }); // (else it needs the editor's text)
      const names = path.split('.');
      const holder = names.slice(0, -1).reduce((at: any, name) => at[name], page);
      Object.defineProperty(holder, names.at(-1)!, { value: undefined });
      try {
        load(page, '1.0.0');
      } catch (e) {
        log.push((e as Error).message);
      }
      assert.ok(log.some((line) => what.test(line) && line.includes(path)), `${path}: ${log.join(' / ')}`);
      if (who !== 'the Library') assert.equal(typeof page.Pattern.prototype.lino, 'function', `${path}: the notes play`);
    }
  });
}

/** A page with a connected Device, and what its lights are told. */
function withButtons(change: (page: Record<string, any>) => void = () => {}) {
  const fake = fakePage();
  change(fake.page);
  const played: (Timed | 'release')[] = [], states: PageState[] = [];
  let hands: Hands = {}, room = true;
  loadOn(fake.page, '1.0.0', (_page, _warn, h) => ((hands = h), { ...device('connected', undefined, played), page: (how) => (room && states.push(how), room) }));
  const settle = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
  return {
    ...fake, played, states, settle, hands,
    full: (is: boolean) => (room = !is),
    async press(...buttons: Button[]) {
      for (const button of buttons) hands.pressed!(button, true), hands.pressed!(button, false);
      await settle();
    },
    /** the code in the editor becomes `code` */
    write: (code: string) => fake.editor.type(0, fake.editor.code().length, code),
  };
}

test('PLAY plays the code in the editor and stops it, and every stop releases all notes', async () => {
  const { write, press, repl, scheduler, played } = withButtons();
  write('a');
  await press('PLAY');
  assert.deepEqual([repl.evaluated, scheduler.started, played], [['a'], true, []]);
  await press('PLAY');
  assert.deepEqual([repl.evaluated, scheduler.started, played], [['a'], false, ['release']]);
  write('b');
  await press('PLAY');
  assert.deepEqual([repl.evaluated, scheduler.started], [['a', 'b'], true]);
  await press('SAVE');
  assert.deepEqual([repl.evaluated, scheduler.started], [['a', 'b', 'b'], true]);
});

/** Counts the evaluations that run at once, each `ms` long. */
function slow({ programs, write }: Pick<ReturnType<typeof withButtons>, 'programs' | 'write'>, ms: number) {
  const now = { running: 0, most: 0 };
  programs.slow = async () => {
    now.most = Math.max(now.most, ++now.running);
    await new Promise((resolve) => setTimeout(resolve, ms));
    now.running--;
  };
  write('slow');
  return now;
}

test('presses faster than evaluations never run two at once, and the last wish holds', async () => {
  const s = withButtons();
  const now = slow(s, 20);
  await s.press('SAVE', 'SAVE', 'SAVE', 'SAVE');
  await s.settle(60);
  assert.deepEqual([s.repl.evaluated.length, now.most, s.scheduler.started], [2, 1, true], 'the first, and one for all that waited');
  await s.press('SAVE', 'PLAY', 'PLAY', 'PLAY');
  assert.equal(s.scheduler.started, false, 'a stop does not wait');
  await s.settle(60);
  assert.deepEqual([now.most, s.scheduler.started], [1, false]);
  await s.press('PLAY');
  await s.press('PLAY', 'PLAY');
  await s.settle(80);
  assert.deepEqual([now.most, s.scheduler.started], [1, true]);
  // the user evaluates in the page
  const evaluation = s.repl.evaluate('slow');
  await s.press('SAVE');
  await evaluation;
  await s.settle(40);
  assert.equal(now.most, 1);
});

test('PLAY while the code is evaluated for the first time: it does not start', async () => {
  const s = withButtons();
  slow(s, 20);
  await s.press('PLAY');
  await s.press('PLAY');
  await s.settle(40);
  assert.deepEqual([s.repl.evaluated.length, s.scheduler.set.length, s.scheduler.started], [1, 1, false]);
  await s.press('PLAY');
  await s.press('PLAY');
  void s.repl.evaluate('slow'); // (Ctrl+Enter, after it)
  await s.settle(50);
  assert.equal(s.scheduler.started, true, 'the user wants it to play');
});

test('the buttons wait for the evaluation that loads the Library too', async () => {
  const s = withButtons((page) => (page.strudelMirror.repl.state.pending = true));
  s.write('a');
  await s.press('SAVE');
  assert.deepEqual(s.repl.evaluated, []);
  s.repl.state.pending = false;
  await s.settle(150);
  assert.deepEqual(s.repl.evaluated, ['a']);
});

test('before the browser lets the page sound, PLAY and SAVE say so and leave nothing waiting', async () => {
  const context = { state: 'suspended' };
  const s = withButtons((page) => (page.getAudioContext = () => context));
  s.write('a');
  await s.press('PLAY', 'SAVE');
  assert.equal(s.log.filter((line) => /click on the page/.test(line)).length, 2);
  context.state = 'running';
  await s.settle(150);
  assert.deepEqual(s.repl.evaluated, []);
  await s.press('PLAY');
  assert.deepEqual(s.repl.evaluated, ['a']);
});

test('ALGORITHM undoes and redoes typing, one step a click, and evaluates nothing', async () => {
  const { editor, hands, repl } = withButtons();
  // (steps of their own, as typing is after a pause)
  const type = (insert: string) => editor.view.dispatch({ changes: { from: 0, to: editor.code().length, insert }, annotations: isolateHistory.of('full') });
  ['a', 'b', 'c'].forEach(type);
  const steps = [editor.code()];
  const click = (n: number) => (hands.turned!('ALGORITHM', n, 0), steps.push(editor.code()));
  [-1, -1, 1, -2, -9, 9].forEach(click);
  assert.deepEqual(steps, ['c', 'b', 'a', 'b', '', '', 'c']);
  assert.deepEqual(repl.evaluated, []);
});

test("the Device's lights are told how the page is, at once or within a quarter of a second", async () => {
  const s = withButtons();
  const { states, settle, write, press } = s;
  const last = () => { const { playing, edited, mistake } = states.at(-1)!; return [playing && 'playing', edited && 'edited', mistake && 'mistake'].filter(Boolean).join(); };
  s.programs.bad = () => { throw new Error('no'); };
  write('a');
  await settle(200);
  assert.equal(last(), 'edited');
  await press('PLAY');
  assert.equal(last(), 'playing');
  write('bad');
  await settle(200);
  assert.equal(last(), 'playing,edited');
  await press('SAVE');
  assert.equal(last(), 'playing,edited,mistake');
  write('b');
  await press('SAVE');
  assert.equal(last(), 'playing');
  s.scheduler.stop(); // (in the page)
  assert.equal(last(), '');
  const before = states.length;
  await settle(200);
  assert.equal(states.length, before, 'nothing again and again');
  s.hands.connected!();
  assert.equal(states.length, before + 1, 'a Device that is new gets it');
  s.full(true);
  s.scheduler.setStarted(true);
  s.full(false);
  await settle(200);
  assert.equal(last(), 'playing', 'it goes when there is room');
});

for (const [gone, message, remove] of [
  ['the evaluation', /PLAY, SAVE and the mute buttons do nothing, .* stay off\. Missing: strudelMirror\.evaluate\./, (page) => delete page.strudelMirror.evaluate],
  ['the undo', /ALGORITHM does not undo\. Missing: InputEvent\./, (page) => delete page.InputEvent],
] as [string, RegExp, (page: Record<string, any>) => void][]) {
  test(`without ${gone} the log says which buttons do nothing, and the rest works`, async () => {
    const { log, press, hands, write, editor, repl, states } = withButtons(remove);
    assert.equal(log.length, 1);
    assert.match(log[0]!, message);
    write('a');
    await press('PLAY', 'SAVE');
    hands.turned!('ALGORITHM', -1, 0);
    assert.equal(log.length, 1);
    if (gone === 'the undo') assert.deepEqual([repl.evaluated.length > 0, editor.code()], [true, 'a']);
    else assert.deepEqual([repl.evaluated, states, editor.code()], [[], [], '']);
  });
}

/** The code as the buttons leave it, and which evaluations ran. */
function written(code: string) {
  const s = withButtons();
  s.write(code);
  return { ...s, now: () => s.editor.code(), blocks: () => s.states.at(-1)!.blocks.map((b) => b[0]).join('') };
}

test('a top button mutes its Block in the code and evaluates it, and one undo takes it back', async () => {
  const s = written('bass: a\n$: b\n_hh: c\nSynth: d // e: f\nk: x.keys()\npad_: "g: h"\nl: m\nseventh: n');
  await s.press('PLAY');
  assert.equal(s.blocks(), 'ssmsms');
  await s.press('FX', 'SEL', 'ENV', 'LFO', 'EDIT', 'GLO');
  await s.settle(20);
  assert.equal(s.now(), '_bass: a\n_$: b\nhh: c\n_Synth: d // e: f\nk: x.keys()\npad: "g: h"\n_l: m\nseventh: n');
  assert.equal(s.repl.evaluated.at(-1), s.now());
  assert.equal(s.blocks(), 'mmsmsm');
  s.editor.undo();
  assert.match(s.now(), /\nl: m\n/);
  assert.match(s.now(), /^_bass/, 'one step each');
  await s.press('FX');
  assert.match(s.now(), /^bass: a/);
});

test('mutes pressed faster than evaluations end as asked, one evaluation at a time', async () => {
  const s = written('a: x\nb: y\nc: z');
  let running = 0, most = 0;
  const run = async () => { most = Math.max(most, ++running); await new Promise((resolve) => setTimeout(resolve, 10)); running--; };
  for (const text of ['_a: x\nb: y\nc: z', 'a: x\nb: y\nc: z', 'a: x\n_b: y\nc: z', '_a: x\n_b: y\nc: z', '_a: x\n_b: y\n_c: z']) s.programs[text] = run;
  await s.press('PLAY');
  await s.press('FX', 'FX', 'SEL', 'FX', 'FX', 'FX');
  await s.press('ENV');
  await s.settle(60);
  assert.equal(s.now(), '_a: x\n_b: y\n_c: z');
  assert.equal(s.repl.evaluated.at(-1), s.now());
  assert.deepEqual([most, s.blocks(), s.scheduler.started], [1, 'mmm', true]);
});

test('a mute that finds a mistake in the code is taken back, and leaves no step of undo', async () => {
  const s = written('a: x\nb: y');
  await s.press('PLAY');
  s.editor.view.dispatch({ changes: { from: 4, insert: '(' }, annotations: isolateHistory.of('full') });
  const broken = s.now();
  s.programs[broken.replace('b:', '_b:')] = () => { throw new Error('no'); };
  await s.press('SEL');
  assert.equal(s.now(), broken);
  assert.deepEqual([s.blocks(), s.states.at(-1)!.mistake, s.scheduler.started], ['ss', true, true]);
  s.editor.undo();
  assert.equal(s.now(), 'a: x\nb: y');
});

test('it is taken back also if the user goes on typing', async () => {
  const s = written('a: x\nb: y');
  await s.press('PLAY');
  s.programs['a: x\n_b: y'] = async () => { await new Promise((resolve) => setTimeout(resolve, 20)); throw new Error('no'); };
  await s.press('SEL');
  s.editor.type(0, 0, 'z: w\n');
  await s.settle(30);
  assert.equal(s.now(), 'z: w\na: x\nb: y');
});

test('a mute while nothing plays does not start it, and while it stops neither', async () => {
  const s = written('a: x\nb: y');
  await s.press('FX');
  assert.deepEqual([s.now(), s.repl.evaluated.length, s.scheduler.started], ['_a: x\nb: y', 1, false]);
  await s.press('PLAY');
  await s.press('SAVE', 'PLAY', 'SEL');
  await s.settle(20);
  assert.deepEqual([s.now(), s.repl.evaluated.at(-1), s.scheduler.started], ['_a: x\n_b: y', '_a: x\n_b: y', false]);
});

test('a button without a Block does nothing', async () => {
  const s = written('a: x\nk: y.keys()');
  await s.press('SEL', 'GLO');
  assert.deepEqual([s.now(), s.repl.evaluated], ['a: x\nk: y.keys()', []]);
});

test('the knobs turn the first four sliders, and stop with one message if the editor fails', async () => {
  const { page, editor, log } = fakePage();
  let hands: Hands = {};
  loadOn(page, '1.0.0', (_page, _warn, h) => ((hands = h), device('connected')));
  const code = 'x.a(slider(0)).b(slider(0)).c(slider(0)).d(slider(0)).e(slider(0))';
  editor.type(0, 0, code);
  await page.strudelMirror.repl.evaluate(code);
  editor.show(editor.run());
  for (const [i, encoder] of (['KNOB 1', 'KNOB 2', 'KNOB 3', 'KNOB 4', 'SELECT', 'ALGORITHM', 'PRESETS'] as const).entries()) {
    hands.turned!(encoder, 64 + i, 1000 * i);
  }
  assert.equal(editor.code(), 'x.a(slider(0.25)).b(slider(0.254)).c(slider(0.258)).d(slider(0.262)).e(slider(0))');
  assert.deepEqual(log, []);
  editor.view.plugin = () => { throw new Error('no plugin'); };
  for (let i = 0; i < 3; i++) hands.turned!('KNOB 1', 1, 9000 + i);
  assert.equal(log.length, 1);
  assert.match(log[0]!, /knobs do not move sliders.*no plugin/);
});

/** A page whose code has run, with a Device: its knobs, and what a note of the code sends. */
async function turning(code: string) {
  const { page, Pattern, editor, log, evaluate, note } = fakePage();
  const events: Record<string, (event: object) => void> = {};
  page.addEventListener = (type: string, listener: (event: object) => void) => { events[type] = listener; };
  const played: Timed[] = [], turns: Knob[][] = [];
  let hands: Hands = {};
  loadOn(page, '1.0.0', (_page, _warn, h) => ((hands = h), device('connected', undefined, played as (Timed | 'release')[], [], [], turns)));
  editor.type(0, 0, code);
  const run = async () => {
    await page.strudelMirror.repl.evaluate(editor.code());
    editor.show(editor.run());
    evaluate();
  };
  await run();
  let at = 0;
  return {
    editor, log, turns, run, played,
    /** the note that this value makes, with what Strudel attaches to it */
    play(value: object) {
      note(line(Pattern), { ...A2, value: { ...A2.value as object, ...value }, context: { ...editor.context(), lino: { block: '$', sent: true } } } as typeof A2);
      const { controls, follow, gain } = played.at(-1)!;
      return { gain, controls, follow };
    },
    turn: (k: number, clicks: number) => hands.turned!(`KNOB ${k + 1}` as 'KNOB 1', clicks, (at += 1000)),
    drag(k: number, value: string) {
      editor.drag(k, value);
      events.message!({ data: { type: 'cm-slider' } });
    },
  };
}

test('a note goes along with the slider that its control is, and every turn of it is sent at once', async () => {
  const p = await turning('$: note("a2").lpf(slider(500, 100, 900)).lpq(slider(2, 0, 20).mul(2))');
  assert.deepEqual(p.play({ cutoff: 500, resonance: 4 }), {
    gain: 0.8, controls: { lpf: 500, lpq: 4 }, follow: [{ control: 'lpf', binding: 0 }],
  });
  assert.equal(p.turns.length, 0);
  p.turn(0, 32);
  p.turn(1, 32);
  assert.deepEqual(p.turns, [[{ binding: 0, control: 'lpf', value: 600 }]], 'only what the slider feeds by itself');
  p.drag(0, '700');
  p.editor.undo();
  assert.deepEqual(p.turns.slice(1).flatMap((all) => all.map(({ value }) => value)), [700, 500], 'moved by the mouse, and by undo');
  assert.deepEqual(p.play({ cutoff: 500 }).controls!.lpf, 500);
  assert.equal(p.turns.length, 3, 'the Device knows this value');
});

test('what a slider does not feed directly waits for the next note', async () => {
  for (const [code, value] of [
    ['const cut = slider(500); $: note("a2").lpf(cut)', { cutoff: 500 }],
    ['$: note("a2").lpf(slider(500).add(10))', { cutoff: 510 }],
    ['$: note("a2").lpf(sine.range(100, slider(500)))', { cutoff: 300 }],
    ['$: note("a2").lpf(slider(500)).lpf(800)', { cutoff: 800 }],
    ['$: note("a2").attack(slider(0.5))', { attack: 0.5 }],
    ['$: note("a2").sound(slider(500))', { cutoff: 500 }],
  ] as const) {
    const p = await turning(code);
    assert.equal(p.play(value).follow, undefined, code);
    p.turn(0, 10);
    assert.deepEqual(p.turns, [], code);
  }
});

test('the gain and the velocity of a note go apart when a knob moves one of them, each after the gain curve', async () => {
  const p = await turning('$: note("a2").gain(slider(0.5)).velocity(0.5)');
  assert.deepEqual(p.play({ gain: 0.5, velocity: 0.5 }), {
    gain: 0.5, controls: { velocity: 0.5 }, follow: [{ control: 'gain', binding: 0 }],
  });
  p.turn(0, 64);
  assert.deepEqual(p.turns, [[{ binding: 0, control: 'gain', value: 0.75 }]]);
});

test('a control that a knob can turn on is sent also at 0, with what goes with it', async () => {
  const p = await turning('$: note("a2").fuzz(slider(0)).room(slider(0)).vib(slider(0, 0, 8)).hpf(slider(0, 0, 1000))');
  const { controls, follow } = p.play({ fuzz: 0, room: 0, roomsize: 4, vib: 0, vibmod: 1, hcutoff: 0, hresonance: 3 });
  assert.deepEqual(controls, { fuzz: 0, room: 0, roomsize: 4, vib: 0, vibmod: 1, hpf: 0, hpq: 3 });
  assert.deepEqual(follow!.map(({ control }) => control).sort(), ['fuzz', 'hpf', 'room', 'vib']);
  p.turn(1, 64);
  assert.deepEqual(p.turns, [[{ binding: 1, control: 'room', value: 0.25 }]]);
});

test('an evaluation moves the notes that sound to the new number, and not those whose slider now feeds something else', async () => {
  const p = await turning('$: note("a2").lpf(slider(500, 100, 900))');
  p.play({ cutoff: 500 });
  p.editor.type(p.editor.code().indexOf('500'), p.editor.code().indexOf('500') + 3, '800');
  await p.run();
  assert.deepEqual(p.turns, [[{ binding: 0, control: 'lpf', value: 800 }]]);
  p.editor.type(p.editor.code().indexOf('lpf'), p.editor.code().indexOf('lpf') + 3, 'hpf');
  await p.run();
  p.turn(0, 8);
  assert.equal(p.turns.length, 1);
});

test('several missing internals give one message', () => {
  assert.throws(() => load({}, '1.0.0'), /Pattern\.prototype\.onSchedule, .*registerControl, logger, getClockBridge, strudelMirror\.repl\.evaluate, /);
});

test('a name already taken is named and left alone', () => {
  const { page, Pattern } = fakePage();
  const theirs = () => new Pattern();
  Pattern.prototype.lino = theirs;
  assert.throws(() => load(page, '1.0.0'), /\.lino\(\)/);
  assert.equal(Pattern.prototype.lino, theirs);
});

test('a global lino already taken is named and left alone', () => {
  const { page, Pattern } = fakePage();
  page.lino = 'theirs';
  assert.throws(() => load(page, '1.0.0'), /name lino/);
  assert.equal(page.lino, 'theirs');
  assert.equal(Pattern.prototype.lino, undefined);
});

test('the page gets our controls, drift and fuzz, once, which Strudel does not have', () => {
  const { page, Pattern, registered } = fakePage();
  load(page, '1.0.0');
  load(page, '1.0.0');
  assert.deepEqual(registered, ['drift', 'fuzz']);
  for (const name of registered) assert.equal(page[name], (Pattern.prototype as any)[name], 'as a function of the page too, like the others');
});

for (const name of ['drift', 'fuzz']) {
  for (const [where, take] of [
    ['a pattern method', (page) => { page.Pattern.prototype[name] = 'theirs'; }],
    ['a global', (page) => { page[name] = 'theirs'; }],
  ] as [string, (page: Record<string, any>) => void][]) {
    test(`the name ${name} already taken by ${where} is named, and the page left as it was`, () => {
      const { page, Pattern, registered } = fakePage();
      take(page);
      assert.throws(() => load(page, '1.0.0'), new RegExp(`Strudelino 1\\.0\\.0 cannot start: .* already uses the name ${name}$`));
      assert.deepEqual(registered, []);
      assert.equal(page[name] ?? (Pattern.prototype as any)[name], 'theirs');
      assert.equal(Pattern.prototype.lino, undefined);
    });
  }
}

test('a second copy of the same version changes nothing and says nothing', () => {
  const { page, Pattern, log } = fakePage();
  assert.equal(load(page, '1.0.0'), true);
  const first = Pattern.prototype.lino;
  assert.equal(load(page, '1.0.0'), false, 'the copy that runs already looked for a newer version');
  assert.equal(Pattern.prototype.lino, first);
  assert.deepEqual(log, []);
});

test('a copy of another version leaves the first one running and says so', () => {
  const { page, Pattern, log } = fakePage();
  load(page, '1.0.0');
  const first = Pattern.prototype.lino;
  assert.equal(load(page, '1.1.0'), false);
  assert.equal(Pattern.prototype.lino, first);
  assert.equal(log.length, 1);
  assert.match(log[0]!, /1\.0\.0.*1\.1\.0.*reload/i);
});

/** A page with a Device: the settings it gets without a note, and a note of `block` with these controls. */
function delaying() {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const set: [number, Record<string, number>][] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, [], set));
  const lino = line(Pattern);
  const play = (block: string, value: object, seconds = 2, cps = 0.5) =>
    note(lino, { ...A2, value: { ...A2.value as object, ...value }, context: { lino: { block, sent: true } } } as typeof A2, seconds, cps);
  return { log, set, evaluate, play };
}

test('Blocks that ask for different settings of the one delay are told once at each evaluation', () => {
  const { log, evaluate, play } = delaying();
  for (const evaluation of [1, 2]) {
    evaluate();
    for (let i = 0; i < 3; i++) {
      play('bass', { delay: 0.5, delaytime: 0.2 });
      play('lead', { delay: 0.2, delaytime: 0.3 });
      play('pad', { delaytime: 0.7 }); // (without a send it asks nothing)
    }
    assert.deepEqual(log, Array(evaluation).fill(
      '[lino] The Device has one delay for all: "bass" and "lead" ask for a different delaytime, and the latest note with delay decides.'));
  }
});

test('Blocks that ask for different sizes of the one reverb are told too', () => {
  const { log, evaluate, play } = delaying();
  evaluate();
  play('bass', { room: 0.5 });
  play('lead', { room: 0.2, size: 4 });
  assert.deepEqual(log, ['[lino] The Device has one reverb for all: "bass" and "lead" ask for a different roomsize, and the latest note with room decides.']);
});

test('Blocks that agree, or one whose own delay changes, are told nothing', () => {
  const { log, evaluate, play } = delaying();
  evaluate();
  for (const delaytime of [0.2, 0.3, 0.2]) play('bass', { delay: 0.5, delaytime });
  play('lead', { delay: 0.1, delaytime: 0.2, delayfeedback: 0.5 });
  assert.deepEqual(log, []);
});

test('a new tempo moves a delay that follows it, also when no note uses it, and not one in seconds', () => {
  const { set, play } = delaying();
  play('bass', {}, 1, 1);
  assert.deepEqual(set, [], 'no note has used the delay');
  play('bass', { delay: 0.5 }, 2);
  play('bass', {}, 3);
  assert.deepEqual(set, [], 'the same tempo');
  play('bass', {}, 4, 1);
  play('bass', {}, 5, 1);
  assert.equal(set.length, 1);
  assert.deepEqual(set[0]![1], { delaytime: 0.1875 });
  assert.ok(set[0]![0] > 4007, 'after the notes already sent');
  play('bass', { delay: 0.5, delaytime: 0.3 }, 6, 1);
  play('bass', {}, 7, 2);
  assert.equal(set.length, 1);
});

test('a connected Device leaves the log alone', () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  loadOn(page, '1.0.0', () => device('connected'));
  evaluate();
  note(line(Pattern));
  assert.deepEqual(log, []);
});

test('the notice follows the Device: nothing while the Library looks, then why the lines are silent', () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  let now = device('looking');
  loadOn(page, '1.0.0', () => ({ get state() { return now.state; }, notice: () => now.notice(), why: () => undefined, goodbye() {}, play() {}, settings() {}, duck() {}, row: () => true, page: () => true, knob: () => true, keys: () => true, release() {} }));
  const lino = line(Pattern);
  evaluate();
  note(lino);
  assert.deepEqual(log, []);
  now = device('refused', 'No Device is connected: MIDI access was refused.');
  note(lino);
  note(lino);
  assert.deepEqual(log, ['[lino] No Device is connected: MIDI access was refused.']);
});

test('a Device that goes is told once, also when the Blocks play on, and again if it goes after coming back', () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const gone = device('absent', 'No Device is connected: Blocks with .lino() are silent.');
  let now = device('connected');
  let warn!: (key: string, message: string) => void;
  loadOn(page, '1.0.0', (_page, w) => {
    warn = w;
    return { get state() { return now.state; }, notice: () => now.notice(), why: () => undefined, goodbye() {}, play() {}, settings() {}, duck() {}, row: () => true, page: () => true, knob: () => true, keys: () => true, release() {} };
  });
  const lino = line(Pattern);
  evaluate();
  note(lino);
  const unplug = () => {
    now = gone;
    warn('notice', gone.notice()!); // (as the Device says it when its ports go)
    note(lino);
  };
  unplug();
  now = device('connected');
  note(lino);
  unplug();
  assert.deepEqual(log, Array(2).fill('[lino] No Device is connected: Blocks with .lino() are silent.'));
});

test('the Library looks for the Device once, and not when another copy is already running', () => {
  const { page } = fakePage();
  let looked = 0;
  const looking = () => (looked++, absent);
  loadOn(page, '1.0.0', looking);
  loadOn(page, '1.0.0', looking);
  loadOn(page, '1.1.0', looking);
  assert.equal(looked, 1);
});

test("a connected Device gets each note at the page's time, with Strudel's length, pitch and level", () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const played: Timed[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  const lino = line(Pattern);
  evaluate();
  note(lino);                                       // a2 of half a cycle at 0.5 cycles a second, at second 2
  note(lino, { value: { note: 60, s: 'saw', gain: 0.5, velocity: 0.5 }, duration: { valueOf: () => 0.125 } }, 2.5, 1);
  assert.deepEqual(played, [
    { at: 2007, part: 1, sound: 'sawtooth', pitch: 45, duration: 1, gain: 0.8, controls: {} },
    { at: 2507, part: 1, sound: 'sawtooth', pitch: 60, duration: 0.125, gain: 0.25, controls: {} },
  ]);
  assert.deepEqual(log, []);
});

test('a sound the Device lacks is silent, with one message per name at each evaluation', () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const played: Timed[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  const lines = [line(Pattern), line(Pattern)];
  for (const evaluation of [1, 2]) {
    evaluate();
    for (let i = 0; i < 3; i++) {
      note(lines[0]!, { value: { note: 'a2', s: 'perc' }, duration: 1 });
      note(lines[1]!, { value: { note: 'a2', s: 'gm_piano' }, duration: 1 });
    }
    assert.equal(log.length, 2 * evaluation, log.join('\n'));
  }
  assert.deepEqual(log.slice(0, 2), [
    '[lino] The Device has no sound "perc": its notes are silent.',
    '[lino] The Device has no sound "gm_piano": its notes are silent.',
  ]);
  assert.deepEqual(played, []);
});

test('drums go to their own Part, also from .lino(2), and play to their end without clip', () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const played: Timed[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  const lines = [line(Pattern, 2), line(Pattern), ...['a', 'b', 'c', 'd'].map(() => line(Pattern))];
  evaluate();
  note(lines[0]!, { value: { s: 'bd' }, duration: 1 });
  note(lines[1]!, { value: { s: 'hh', clip: 0.5 }, duration: 0.25 });
  note(lines[2]!, { value: { s: 'cr', clip: 0 }, duration: 0 });
  for (const [k, s] of ['saw', 'square', 'sine', 'pulse'].entries()) note(lines[2 + k]!, { value: { note: 'a2', s }, duration: 1 });
  assert.deepEqual(played.map((n) => [n.sound, n.part, n.duration]), [
    ['bd', 0, 0], ['hh', 0, 0.5], ['cr', 0, 0.001], ['sawtooth', 1, 2], ['square', 2, 2], ['sine', 3, 2], ['pulse', 4, 2]]);
  assert.deepEqual(log, []);
});

test("a supersaw's own controls go with it, and on another sound they are named once at each evaluation", () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const played: Timed[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  const own = line(Pattern);
  for (const evaluation of [1, 2]) {
    evaluate();
    for (const s of ['supersaw', 'saw', 'square']) note(own, { value: { note: 'a2', s, unison: 9, spread: 1 }, duration: 1 });
    assert.deepEqual(played.splice(0).map((n) => n.controls), [{ unison: 7, spread: 1 }, {}, {}]);
    assert.deepEqual(log.splice(0), [
      '[lino] The Device plays at most 7 oscillators: notes with a higher unison play with 7.',
      '[lino] The Device plays unison on supersaw only: the notes of other sounds play without it.',
      '[lino] The Device plays spread on supersaw only: the notes of other sounds play without it.',
    ], `evaluation ${evaluation}`);
  }
});

test("a note's envelope, pan and postgain go with it", () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const played: Timed[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  evaluate();
  note(line(Pattern), { value: { note: 'a2', s: 'sawtooth', attack: 0.1, release: 0.3, pan: 0.2, postgain: 0.5 }, duration: 1 });
  assert.deepEqual(played[0]!.controls, { postgain: 0.5, pan: 0.2, attack: 0.1, decay: 0.001, sustain: 1, release: 0.3 });
  assert.deepEqual(log, []);
});

test('a control the Device does not play gives one message per name at each evaluation, and the note plays', () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const played: Timed[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  const lines = [line(Pattern), line(Pattern)];
  for (const evaluation of [1, 2]) {
    evaluate();
    for (let i = 0; i < 3; i++) {
      note(lines[0]!, { value: { note: 'a2', s: 'sawtooth', phaserrate: 0.1 * i, vowel: 'a' }, duration: 1 });
      note(lines[1]!, { value: { note: 'a2', s: 'sawtooth', phaserrate: 0.9, attack: 'slow' }, duration: 1 });
    }
    assert.deepEqual(log.splice(0), [
      '[lino] The Device does not play phaser: the notes play without it.',
      '[lino] The Device does not play vowel: the notes play without it.',
      '[lino] attack takes a number, not "slow": the notes play without it.',
    ]);
    assert.equal(played.length, 6 * evaluation);
  }
});

/** A page with a Device, and what it turns down: the time on the page's clock, and the orbit. */
function ducking(state: State = 'connected') {
  const all = fakePage();
  const down: [number, Duck][] = [];
  loadOn(all.page, '1.0.0', () => device(state, undefined, [], [], down));
  return { ...all, down };
}

test('a kick turns down each orbit that it names, once, even with .lino() twice', () => {
  const { Pattern, down, log, note } = ducking();
  const kick = line(Pattern).lino!();
  note(kick, { value: { s: 'bd', duckorbit: [2, 3], duckattack: 0.2, duckdepth: [1, 0.5] }, duration: 0.25 }, 2);
  assert.deepEqual(down, [[2007, { orbit: 2, attack: 0.2, depth: 1 }], [2007, { orbit: 3, attack: 0.2, depth: 0.5 }]]);
  note(kick, { value: { s: 'nothing', duckorbit: 2 }, duration: 0.25 }, 3); // (as in Strudel, also if its sound does not exist)
  assert.deepEqual(down.slice(2), [[3007, { orbit: 2, attack: 0.1, depth: 1 }]]);
  assert.equal(log.length, 1);
});

test('a note that plays in the browser turns the Device down too, at its time, and one with .lino() does it once', async () => {
  const { Pattern, down, log, note, scheduler } = ducking();
  const kick = { value: { s: 'bd', duckorbit: 2, duckonset: 0.1 }, duration: 0.25 };
  await scheduler.setPattern(new Pattern());
  const plays = scheduler.pattern as InstanceType<typeof Pattern>;
  assert.equal(plays.dominant, false, 'it still plays in the browser');
  note(plays, kick, 2);
  note(plays, { value: { s: 'bd' }, duration: 0.25 }, 3);
  note(plays, { value: 'bd', duration: 0.25 }, 3);
  assert.deepEqual(down.splice(0), [[2007, { orbit: 2, attack: 0.1, depth: 1 }]]);
  assert.deepEqual(log, [], 'what the Device does not play of it, the browser plays');
  await scheduler.setPattern(line(Pattern));
  note(scheduler.pattern as typeof plays, kick, 4);
  assert.deepEqual(down, [[4007, { orbit: 2, attack: 0.1, depth: 1 }]]);
});

test('without a Device the notes of the browser say and send nothing', async () => {
  const { Pattern, down, log, note, scheduler } = ducking('absent');
  await scheduler.setPattern(new Pattern());
  note(scheduler.pattern as InstanceType<typeof Pattern>, { value: { s: 'bd', duckorbit: 2 }, duration: 0.25 });
  assert.deepEqual([down, log], [[], []]);
});

test("the page's gain curve acts on gain, velocity and postgain one by one, also when it changes", () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const played: Timed[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  const lino = line(Pattern);
  evaluate();
  const curves = [(x: number) => x, (x: number) => x * x, (x: number) => x + 1];
  for (const curve of curves) {
    page.applyGainCurve = curve;
    note(lino, { value: { note: 'a2', s: 'sawtooth', gain: 0.5, velocity: 0.25, postgain: 0.5 }, duration: 1 });
  }
  assert.deepEqual(played.map((n) => [n.gain, n.controls!.postgain]), [[0.125, 0.5], [0.015625, 0.25], [1.875, 1.5]]);
  assert.deepEqual(log, []);
});

test('without a gain curve to read the Library loads, says so once and takes levels as they are', () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const played: Timed[] = [];
  delete page.applyGainCurve;
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  for (let i = 0; i < 2; i++) {
    evaluate();
    note(line(Pattern));
  }
  assert.deepEqual(played.map((n) => n.gain), [0.8, 0.8]);
  assert.equal(log.length, 1);
  assert.match(log[0]!, /gain curve cannot be read/);
});

test('a gain curve that throws or gives no number is left out, with one message at each evaluation', () => {
  const { page, Pattern, log, evaluate, note } = fakePage();
  const played: Timed[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  for (const broken of [() => { throw new Error('a mistake'); }, () => NaN, () => undefined]) {
    page.applyGainCurve = broken;
    evaluate();
    note(line(Pattern));
    note(line(Pattern));
    assert.equal(log.splice(0).filter((m) => m.includes('setGainCurve()')).length, 1);
  }
  assert.deepEqual(played.map((n) => n.gain), Array(6).fill(0.8));
});

test('a note whose time the page cannot yet tell is left out', () => {
  const { page, Pattern, evaluate, note } = fakePage();
  const played: Timed[] = [];
  page.getClockBridge = () => ({ getPerformanceTime: () => undefined });
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  evaluate();
  note(line(Pattern));
  assert.deepEqual(played, []);
});

// --- stop, evaluating again, latency ---------------------------------------------------------------------------

/** lets the page's timers and promises run */
const later = () => new Promise((resolve) => setTimeout(resolve, 5));

test('stop releases the Device, and so does pause; play does not', async () => {
  const { page, scheduler, repl } = fakePage();
  const played: (Timed | 'release')[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  await repl.evaluate('song');
  await later();
  assert.deepEqual(played, []);
  scheduler.stop();
  assert.deepEqual(played, ['release']);
  scheduler.setStarted(false); // (Strudel's pause)
  assert.deepEqual(played, ['release', 'release']);
  assert.equal(scheduler.started, false, "Strudel's own stop still happens");
});

/** Evaluations started before the Library has loaded, as during its download: each waits for it, then goes on. */
function downloading(page: ReturnType<typeof fakePage>, codes: string[]) {
  let arrived!: () => void;
  const download = new Promise<void>((resolve) => (arrived = resolve));
  for (const code of codes) page.programs[code] ??= () => download;
  const evaluations = codes.map((code) => page.repl.evaluate(code));
  return { arrived, done: () => Promise.all(evaluations).then(later) };
}

test('evaluating several times during the download plays the last code once: evaluated again alone', async () => {
  const p = fakePage();
  const d = downloading(p, ['one', 'two', 'three']);
  loadOn(p.page, '1.0.0', () => device('connected'));
  d.arrived();
  await d.done();
  await later();
  assert.deepEqual(p.repl.evaluated, ['one', 'two', 'three', 'three']);
  assert.deepEqual(p.scheduler.set, [{ code: 'three', evaluation: 4 }], 'none of the doubled patterns plays');
  assert.equal(p.scheduler.started, true);
  await p.repl.evaluate('four');
  await later();
  assert.deepEqual(p.repl.evaluated.slice(4), ['four'], 'later evaluations are left alone');
});

test('one evaluation during the download plays as it is', async () => {
  const p = fakePage();
  const d = downloading(p, ['one']);
  loadOn(p.page, '1.0.0', () => device('connected'));
  d.arrived();
  await d.done();
  assert.deepEqual(p.repl.evaluated, ['one']);
  assert.deepEqual(p.scheduler.set, [{ code: 'one', evaluation: 1 }]);
});

test('evaluations during the download that end at different moments are evaluated again too', async () => {
  const p = fakePage();
  let samples!: () => void;
  const more = new Promise<void>((resolve) => (samples = resolve)); // (as more to download after the Library)
  p.programs.two = () => more;
  const d = downloading(p, ['one', 'two']);
  loadOn(p.page, '1.0.0', () => device('connected'));
  d.arrived();
  await later();
  assert.deepEqual(p.scheduler.set, [{ code: 'one', evaluation: 1 }]);
  samples();
  await d.done();
  await later();
  assert.deepEqual(p.repl.evaluated, ['one', 'two', 'two']);
  assert.deepEqual(p.scheduler.set.at(-1), { code: 'two', evaluation: 3 });
});

/** A connected page whose code `latency` calls lino.latencyMs as it is evaluated. */
function shifting() {
  const p = fakePage();
  const played: (Timed | 'release')[] = [];
  loadOn(p.page, '1.0.0', () => device('connected', undefined, played));
  const lino = line(p.Pattern);
  const ats = () => played.map((n) => (n === 'release' ? n : n.at));
  const latency = (ms: unknown) => () => p.page.lino.latencyMs(ms);
  return { ...p, played, lino, ats, latency };
}

test('lino.latencyMs() shifts the notes of the whole song from its evaluation on, and goes back to 0 without it', async () => {
  const s = shifting();
  s.programs.later = s.latency(30);
  s.programs.earlier = s.latency(-100);
  for (const code of ['later', 'earlier', 'plain']) {
    await s.repl.evaluate(code);
    await later();
    s.note(s.lino);
  }
  assert.deepEqual(s.ats(), [2037, 1907, 2007]);
});

test('an evaluation that fails keeps the latency that plays', async () => {
  const s = shifting();
  s.programs.later = s.latency(30);
  s.programs.broken = () => { s.page.lino.latencyMs(500); throw new Error('a mistake'); };
  await s.repl.evaluate('later');
  await later();
  await s.repl.evaluate('broken');
  s.note(s.lino);
  assert.deepEqual(s.ats(), [2037]);
});

test('lino.latencyMs() takes -100 to 1000', async () => {
  const s = shifting();
  s.programs.most = s.latency(1000);
  await s.repl.evaluate('most');
  await later();
  s.note(s.lino);
  assert.deepEqual(s.ats(), [3007]);
});

for (const wrong of [-100.5, 1001, NaN, Infinity, '30', undefined, { pattern: true }]) {
  test(`lino.latencyMs(${typeof wrong === 'object' ? 'a pattern' : String(wrong)}) gives a clear message`, () => {
    const { page } = fakePage();
    loadOn(page, '1.0.0', () => device('connected'));
    assert.throws(() => page.lino.latencyMs(wrong), (e: Error) =>
      /^\[lino\] lino\.latencyMs\(\) takes a number of milliseconds from -100 to 1000/.test(e.message));
  });
}

test('lino applies .lino() to a pattern, as all(lino) needs', () => {
  const { page, Pattern } = fakePage();
  load(page, '1.0.0');
  assert.equal(page.lino(new Pattern()).dominant, true);
});

test('all(lino) sends a Block that already ends with .lino() once', () => {
  const { page, Pattern, note } = fakePage();
  const played: Timed[] = [];
  loadOn(page, '1.0.0', () => device('connected', undefined, played));
  const song = page.lino(line(Pattern)); // what all(lino) makes of $: ….lino()
  note(song);
  note(song, A2, 3);
  note(song, A2, 3); // (another note at the same time)
  assert.deepEqual(played.map((n) => n.at), [2007, 3007, 3007]);
});

// --- Parts: which one is chosen is tested in parts.test.ts ------------------------------------------------------

/** A page whose code 'song' plays `blocks`, each with its name, as Strudel does. `all`: what all() is given. */
function song(blocks: [name: string, part?: unknown][], all?: (page: Record<string, any>, pattern: any) => any) {
  const p = fakePage();
  const played: Timed[] = [];
  loadOn(p.page, '1.0.0', () => device('connected', undefined, played));
  let joined: InstanceType<typeof p.Pattern>[] = [];
  p.programs.song = () => {
    joined = blocks.map(([name, part]) => {
      const block = line(p.Pattern, part);
      block.haps = [A2];
      const named = block.withState((state) => ({ ...state, controls: { ...state.controls, id: name } }));
      return all ? all(p.page, named) : named;
    });
    const stack = new p.Pattern();
    stack.queryArc = () => joined.flatMap((block) => block.queryArc());
    return stack;
  };
  return {
    ...p,
    evaluate: async () => { await p.repl.evaluate('song'); await later(); },
    /** plays a note of each Block, from the last to the first, and gives their Parts in the order of the Blocks */
    parts: () => {
      played.length = 0;
      [...joined].reverse().forEach((block) => p.note(block));
      return played.map((note) => note.part).reverse();
    },
  };
}

test('Blocks play on Parts of their own, in their order and not in the order of their notes', async () => {
  const s = song([['bass'], ['$0'], ['lead'], ['$1']]);
  await s.evaluate();
  assert.deepEqual(s.parts(), [1, 2, 3, 2]);
  assert.deepEqual(s.log, []);
});

test('all(lino) keeps the labels and the Parts chosen by hand, and all(x => x.lino(3)) the latter', async () => {
  const s = song([['bass'], ['lead', 2]], (page, pattern) => page.lino(pattern));
  await s.evaluate();
  assert.deepEqual(s.parts(), [1, 2]);
  const t = song([['bass'], ['lead', 2]], (_page, pattern) => pattern.lino(3));
  await t.evaluate();
  assert.deepEqual(t.parts(), [3, 2]);
});

test('a fifth line is named with its Part, once per evaluation', async () => {
  const s = song([['a'], ['b'], ['c'], ['d'], ['pad']]);
  for (const evaluation of [1, 2]) {
    await s.evaluate();
    s.parts();
    assert.deepEqual(s.parts(), [1, 2, 3, 4, 1]);
    assert.equal(s.log.length, evaluation);
  }
  assert.equal(s.log[0], '[lino] No Part is left for "pad": the Device has 4 synth Parts. It shares Part 1.');
});

// --- .keys() ----------------------------------------------------------------------------------------------------

/** A page whose code plays `blocks`: each with its name, the value of its note, and whether it ends with .keys(). */
function forKeys(state: State = 'connected') {
  const p = fakePage();
  const played: Timed[] = [], given: KeysSound[][] = [];
  let hands: Hands = {}, room = true;
  loadOn(p.page, '1.0.0', (_page, _warn, h) => {
    hands = h;
    return { ...device(state, undefined, played), keys: (all) => (room && given.push(all), room) };
  });
  let joined: InstanceType<typeof p.Pattern>[] = [];
  return {
    ...p, played, given,
    connected: () => hands.connected!(),
    full: (is: boolean) => (room = !is),
    async evaluate(...blocks: [name: string, value: object, how?: 'keys' | 'lino' | 'both'][]) {
      p.programs.song = () => {
        joined = blocks.map(([name, value, how = 'keys']) => {
          const block = new p.Pattern();
          block.haps = [{ value, duration: 1 }];
          const made = how === 'keys' ? (block as any).keys() : how === 'lino' ? block.lino!() : (block as any).lino().keys().lino();
          return made.withState((state: any) => ({ ...state, controls: { ...state.controls, id: name } }));
        });
        const stack = new p.Pattern();
        stack.queryArc = () => joined.flatMap((block) => block.queryArc());
        return stack;
      };
      await p.repl.evaluate('song');
      await later();
    },
    /** plays a note of each Block, and says which of them the browser plays too */
    play: () => joined.map((block) => (p.note(block), !block.dominant)),
  };
}
const LEAD = { s: 'supersaw', cutoff: 2000, room: 0.4, gain: 0.5, note: 'c2' };

test('a Block that ends with .keys() is silent, and is a sound for the keys', async () => {
  const s = forKeys();
  await s.evaluate(['bass', { s: 'sawtooth', note: 'a1' }, 'lino'], ['lead', LEAD], ['both', { s: 'sine' }, 'both']);
  assert.deepEqual(s.given, [[
    { part: 2, name: 'lead', sound: 'supersaw', controls: { gain: 0.5, lpf: 2000, room: 0.4 } },
    { part: 3, name: 'both', sound: 'sine', controls: { gain: 0.8 } },
  ]]);
  assert.deepEqual(s.play(), [false, false, false]);
  assert.deepEqual(s.played.map(({ part }) => part), [1]);
  assert.deepEqual(s.log, []);
});

test('the sounds for the keys go when one changes, after each welcome, and when there is room', async () => {
  const s = forKeys();
  await s.evaluate(['lead', LEAD]);
  await s.evaluate(['lead', LEAD]);
  assert.equal(s.given.length, 1);
  await s.evaluate(['lead', { ...LEAD, cutoff: 900 }]);
  assert.equal(s.given.at(-1)![0]!.controls.lpf, 900);
  s.connected();
  assert.equal(s.given.length, 3);
  s.full(true);
  await s.evaluate();
  assert.equal(s.given.length, 3);
  s.full(false);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(s.given.slice(3), [[]], 'none is left, said once');
});

test('a mistake leaves the sounds of the keys as they are', async () => {
  const s = forKeys();
  await s.evaluate(['lead', LEAD]);
  s.programs.wrong = () => { throw new Error('no'); };
  await s.repl.evaluate('wrong');
  await later();
  assert.equal(s.given.length, 1);
});

test('drums for the keys play on the drum Part, and what the Device lacks is named', async () => {
  const s = forKeys();
  await s.evaluate(['kit', { s: 'bd', gain: 0.5 }], ['odd', { s: 'piano' }], ['loud', { s: 'sine', gain: 'x' }], ['lead', { s: 'sine', note: 'not a note' }]);
  assert.deepEqual(s.given.at(-1)!.map(({ part, name, sound }) => [part, name, sound]), [[0, 'kit', 'bd'], [1, 'lead', 'sine']]);
  assert.deepEqual(s.log, [
    '[lino] The Device has no sound "piano": the keys do not get it.',
    '[lino] "x" is not a level: the keys do not get that sound.',
  ]);
});

test('the Device keeps four sounds for the keys: a fifth is named, and so is one that shares a Part', async () => {
  const s = forKeys();
  const sine = { s: 'sine' };
  await s.evaluate(['bass', sine, 'lino'], ['a', sine], ['b', sine], ['c', sine], ['d', sine], ['e', sine]);
  assert.deepEqual(s.given.at(-1)!.map(({ part, name }) => [part, name]), [[2, 'a'], [3, 'b'], [4, 'c'], [2, 'd']]);
  assert.deepEqual([...s.log].sort(), [
    '[lino] No Part is left for "d": the Device has 4 synth Parts. It shares Part 2.',
    '[lino] The Device keeps 4 sounds of .keys(): "e" is left out.',
  ]);
});

test('something else on the page that is called keys stops the Library, with a message', () => {
  const { page, Pattern } = fakePage();
  Object.assign(Pattern.prototype, { keys() {} });
  assert.throws(() => load(page, '1.0.0'), /already uses the name \.keys\(\)/);
  assert.equal(Pattern.prototype.lino, undefined);
});

test('.lino() with a Part that is not one stops the evaluation with a message', () => {
  const { page, Pattern } = fakePage();
  load(page, '1.0.0');
  assert.throws(() => line(Pattern, 5), /^Error: \[lino\] \.lino\(\) takes a Part from 1 to 4/);
});

test("the browser's sound is never quite silent while a pattern plays, once for each audio context", async () => {
  const { page, repl, log } = fakePage();
  const context = () => {
    const made: { offset: { value: number }; to?: unknown; started: boolean }[] = [];
    return {
      made,
      destination: {},
      createConstantSource() {
        const source = { offset: { value: 1 }, to: undefined as unknown, started: false, connect(to: unknown) { this.to = to; }, start() { this.started = true; } };
        made.push(source);
        return source;
      },
    };
  };
  let now = context();
  const first = now;
  page.getAudioContext = () => now;
  load(page, '1.0.0');
  assert.equal(first.made.length, 0);
  await repl.evaluate('a');
  await repl.evaluate('b');
  now = context(); // (Strudel made another)
  await repl.evaluate('c');
  for (const c of [first, now]) {
    assert.equal(c.made.length, 1);
    const [source] = c.made;
    assert.ok(source!.started && source!.to === c.destination);
    assert.ok(source!.offset.value > 0 && source!.offset.value < 2 ** -16 / 100, 'not silence, and far below what can be heard');
  }
  page.getAudioContext = () => { throw new Error('gone'); };
  await repl.evaluate('d');
  assert.ok(!log.some((m) => /error/.test(m)), 'the pattern plays all the same');
});
