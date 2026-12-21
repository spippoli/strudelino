// SPDX-License-Identifier: AGPL-3.0-or-later
// The Library on a small stand-in for strudel.cc. What the real page does is checked by live.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Device, State } from '../src/device.ts';
import { load as loadOn } from '../src/load.ts';

/** A Device in a fixed state, with the notice that state has. */
const device = (state: State, notice?: string): Device => ({ state, notice: () => notice, goodbye() {} });
const absent = device('absent', 'No Device is connected: lines with .lino() are silent.');
const load = (page: object, version: string) => loadOn(page, version, () => absent);

type OnSchedule = () => void;

/** A page with only what the Library uses. `evaluate` starts a pattern, `note` schedules one of its notes. */
function fakePage() {
  const log: string[] = [];
  class Pattern {
    schedules: OnSchedule[] = [];
    dominant = false;
    onSchedule(play: OnSchedule, dominant = true) {
      const pattern = new Pattern();
      pattern.schedules = [...this.schedules, play];
      pattern.dominant = this.dominant || dominant;
      return pattern;
    }
    declare lino: (() => Pattern) | undefined;
  }
  const scheduler: { pattern?: unknown } = {};
  const page = { Pattern, logger: (message: string) => log.push(message), strudelMirror: { repl: { scheduler } } };
  return {
    page: page as Record<string, any>,
    Pattern,
    log,
    /** the pattern that plays is a new object at every evaluation, as in Strudel */
    evaluate: () => { scheduler.pattern = {}; },
    note: (pattern: Pattern) => pattern.schedules.forEach((play) => play()),
  };
}

const line = (Pattern: ReturnType<typeof fakePage>['Pattern']) => {
  const { lino } = Pattern.prototype;
  assert.ok(lino, 'patterns have .lino()');
  return lino.call(new Pattern());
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
    for (let i = 0; i < 5; i++) lines.forEach(note);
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
  ['logger', 'logger', (page) => { delete page.logger; }],
  ['strudelMirror', 'strudelMirror.repl.scheduler', (page) => { delete page.strudelMirror; }],
] as [string, string, (page: Record<string, any>) => void][]) {
  test(`a missing page internal is named: ${gone}`, () => {
    const { page, Pattern } = fakePage();
    remove(page);
    assert.throws(() => load(page, '1.0.0'), (e: Error) => e.message.includes(path) && e.message.includes('1.0.0'));
    assert.equal(Pattern.prototype.lino, undefined);
  });
}

test('several missing internals give one message', () => {
  assert.throws(() => load({}, '1.0.0'), /Pattern\.prototype\.onSchedule, logger, strudelMirror\.repl\.scheduler/);
});

test('a name already taken is named and left alone', () => {
  const { page, Pattern } = fakePage();
  const theirs = () => new Pattern();
  Pattern.prototype.lino = theirs;
  assert.throws(() => load(page, '1.0.0'), /\.lino\(\)/);
  assert.equal(Pattern.prototype.lino, theirs);
});

test('a second copy of the same version changes nothing and says nothing', () => {
  const { page, Pattern, log } = fakePage();
  load(page, '1.0.0');
  const first = Pattern.prototype.lino;
  load(page, '1.0.0');
  assert.equal(Pattern.prototype.lino, first);
  assert.deepEqual(log, []);
});

test('a copy of another version leaves the first one running and says so', () => {
  const { page, Pattern, log } = fakePage();
  load(page, '1.0.0');
  const first = Pattern.prototype.lino;
  load(page, '1.1.0');
  assert.equal(Pattern.prototype.lino, first);
  assert.equal(log.length, 1);
  assert.match(log[0]!, /1\.0\.0.*1\.1\.0.*reload/i);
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
  loadOn(page, '1.0.0', () => ({ get state() { return now.state; }, notice: () => now.notice(), goodbye() {} }));
  const lino = line(Pattern);
  evaluate();
  note(lino);
  assert.deepEqual(log, []);
  now = device('refused', 'No Device is connected: MIDI access was refused.');
  note(lino);
  note(lino);
  assert.deepEqual(log, ['[lino] No Device is connected: MIDI access was refused.']);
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
