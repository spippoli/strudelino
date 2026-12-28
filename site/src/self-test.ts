// SPDX-License-Identifier: AGPL-3.0-or-later
// The self-test: a guided page for someone who has Strudelino on an FM-1 and knows nothing else of it (docs/spec/first-release.md, section 8). It speaks to the Device with
// the Library's own code, so what it measures is what the Library gets. It never writes on the FM-1: all that it sends are frames of our protocol, and to an FM-1 with
// another firmware the question of who it is (library/src/other.ts). What it finds goes in a text that the tester copies: nothing leaves the page by itself.
import { connect, type Measured } from '../../library/src/device.ts';
import type { Why } from '../../library/src/notice.ts';
import type { Status, Welcome } from '../../library/src/protocol.ts';
import { Silence } from '../../library/src/silence.ts';
import { Controls, CONTROLS, named, noteOf } from './controls.ts';
import { AHEAD_MS, DRIFT_PPM, ERROR_MS, Minute, type Result, type Verdict } from './minute.ts';
import { notes } from './song.ts';
import { computer, FORMAT, inShort, type Line, report, trouble } from './words.ts';

/** The commit that the page is made from: build.mjs. */
declare const PAGE: string;

const MINUTE_MS = 60_000;
/** The notes are given in passes, as Strudel's scheduler does. */
const PASS_MS = 100;
/** A page that did not run for this long was stopped, or the computer slept. */
const STOPPED_MS = 1000;
/** The Device asks every second. */
const UNHEARD_MS = 2500;
/** Its last counts come at most this long after they changed. */
const COUNTS_MS = 1200;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const bar = $<HTMLProgressElement>('bar'), text = $<HTMLTextAreaElement>('report');
const chip = $<HTMLSelectElement>('chip'), bought = $<HTMLSelectElement>('bought');
const buttons = ['go', 'second', 'third'].map((id) => $<HTMLButtonElement>(id));
/** Only what changes is written: a screen reader reads it again each time. */
const put = (id: string, words: string) => {
  if ($(id).textContent !== words) $(id).textContent = words;
};

type Step = 'start' | 'ready' | 'minute' | 'controls' | 'master' | 'end';
let step: Step = 'start';
/** Where to go once the FM-1 is there. */
let next: 'ready' | 'controls' = 'ready';

// --- what is known, for the page and for the report --------------------------------------------------------------------
let device: Measured | undefined;
let welcome: Welcome | undefined;
let status: Status | undefined;
let silence = new Silence();
let connected = false; // the last that was seen
let everConnected = false;
let drops = 0;
let minute: Minute | undefined;
let stopMinute = (_why: string) => {};
/** Each time that the minute was done: a bad one is not hidden by a good one after it. `stopped`: why it did not end. */
const minutes: (Result | { stopped: string })[] = [];
const controls = new Controls();
let touched = false; // the controls have been begun
let master: 'works' | 'does nothing' | undefined;
let last = ''; // what was touched last
let told = { system: 'not told', browser: 'not told' };

const HANDS = {
  turned: (name: Parameters<Controls['turned']>[0], clicks: number) => touch(() => controls.turned(name, clicks)),
  pressed: (name: Parameters<Controls['pressed']>[0], down: boolean) => touch(() => controls.pressed(name, down)),
  key: (note: number, down: boolean) => touch(() => controls.key(note, down)),
  connected: greet,
};
function touch(what: () => string | undefined) {
  if (step !== 'controls') return;
  last = what() ?? last;
  draw();
}

/** What the FM-1 shows and plays during the test: the knobs by their names, and a soft sound for the keys, whatever they played before. */
function greet() {
  [1, 2, 3, 4].forEach((knob, row) => device?.row({ row, empty: false, soundOnly: false, group: 0, groups: 1, position: 8192, name: `KNOB ${knob}`, block: 'self-test', value: '' }));
  device?.keys([{ part: 1, name: 'self-test', sound: 'triangle', controls: { gain: 0.4, attack: 0.005, release: 0.15 } }]);
}

function open(then: typeof next) {
  close();
  next = then;
  welcome = status = undefined;
  silence = new Silence();
  const mine: Measured = connect({
    midi: () => navigator.requestMIDIAccess({ sysex: true }),
    version: PAGE,
    log: () => {},
    warn: () => {},
    hands: HANDS,
    changed: () => queueMicrotask(() => mine === device && changed()), // (it may come before connect() has returned, and before why() knows it all)
    heard(frame, arrived) {
      if (mine !== device) return;
      if (frame.type === 'status') {
        status = frame;
        queueMicrotask(draw); // (the cores)
      }
      else silence.asked(frame, arrived, performance.now());
      if (frame.type === 'welcome') welcome = frame;
      minute?.heard(frame, arrived);
    },
  });
  device = mine;
  draw();
}

/** Lets the FM-1 go: strudel.cc can have it. */
function close() {
  const was = device;
  device = undefined; // (what it says from here on is not news)
  if (connected) was?.keys([]);
  was?.close();
  connected = false;
}

/** Why the FM-1 is not there, and nothing while the page looks for it. */
const why = (): Why | undefined => {
  const now = device?.why();
  return now === 'looking' ? undefined : now;
};
const REASONS: Partial<Record<Why['cause'], string>> = {
  lost: 'the cable came out, or the FM-1 went off', absent: 'the cable came out, or the FM-1 went off', replaced: 'another tab took the FM-1', quiet: 'nothing came from the FM-1',
};
function changed() {
  const is = device?.state === 'connected', before = connected;
  connected = is;
  if (before && !is) drops++;
  const now = why();
  if (step === 'minute' && (!is || now)) stopMinute(now ? REASONS[now.cause] ?? inShort(now) : `the FM-1 let the page go: ${silence.why()}`);
  if (is && !before) {
    everConnected = true;
    if (step === 'start') step = next;
  }
  draw();
}

// --- the minute ---------------------------------------------------------------------------------------------------------
async function measure() {
  if (!device || !connected || !status) return;
  const playing = device, began = performance.now(), beganAt = Date.now();
  const mine = (minute = new Minute(playing, status, began));
  step = 'minute';
  let stopped: string | undefined, done = () => {};
  const ends = new Promise<void>((resolve) => (done = resolve));
  stopMinute = (why) => {
    stopped ??= why;
    done();
  };
  const hidden = () => document.hidden && stopMinute('the tab was not in front');
  document.addEventListener('visibilitychange', hidden);
  hidden();
  let until = began + AHEAD_MS, due = began, timer = 0;
  const pass = () => {
    const now = performance.now(), held = now - due;
    if (held > STOPPED_MS || Date.now() - beganAt - (now - began) > STOPPED_MS) return stopMinute('the page did not run for a while, or the computer slept');
    mine.holds(held);
    if (now - mine.lastHeard > UNHEARD_MS) return stopMinute('nothing came from the FM-1');
    bar.value = (100 * (now - began)) / MINUTE_MS;
    put('note', `${Math.max(0, Math.ceil((began + MINUTE_MS - now) / 1000))} seconds left`);
    if (now - began >= MINUTE_MS) return done();
    const to = now + AHEAD_MS + PASS_MS;
    for (const note of notes(until - began, to - began)) playing.play({ ...note, at: began + note.at });
    until = Math.max(until, to);
    due = now + PASS_MS;
    timer = window.setTimeout(pass, PASS_MS);
  };
  draw();
  pass();
  await ends;
  clearTimeout(timer);
  playing.release(); // (its number shows whether those just before it arrived)
  if (!stopped) await Promise.race([new Promise((resolve) => setTimeout(resolve, COUNTS_MS)), new Promise<void>((resolve) => (done = resolve))]);
  if (!stopped && performance.now() - mine.lastHeard > UNHEARD_MS) stopped = 'nothing came from the FM-1';
  document.removeEventListener('visibilitychange', hidden);
  stopMinute = () => {};
  minute = undefined;
  minutes.push(stopped ? { stopped } : mine.result(performance.now()));
  step = 'ready';
  put('note', '');
  draw();
}

// --- what the page says -------------------------------------------------------------------------------------------------
const verdicts = (r: (typeof minutes)[number]) => ('stopped' in r ? 'not measured' : `frames ${r.frames}, clock ${r.clock}`);
const ms = (x: number) => `${Math.round(x * 100) / 100} ms`;

function lines(): Line[] {
  const now = why(), result = minutes.at(-1), all: Line[] = [
    ['report format', FORMAT], ['page', PAGE], ['date', new Date().toLocaleDateString('sv')], ['system', told.system], ['browser', told.browser],
    ['firmware', welcome ? (welcome.firmware.some(Boolean) ? welcome.firmware.join('.') : 'a development build') : 'not known'],
    ['protocol', welcome ? `${welcome.major}.${welcome.minor}` : 'not known'],
    ['connection', everConnected ? 'good' : now ? `bad, ${inShort(now)}` : 'not done'],
    ['connection lost', String(drops)],
    ['cores', status ? String(status.cores) : 'not known'],
  ];
  if (!result) all.push(['frames', 'not done'], ['clock', 'not done']);
  else if ('stopped' in result) all.push(['frames', `not measured, ${result.stopped}`], ['clock', `not measured, ${result.stopped}`]);
  else {
    const r = result, says = (verdict: Verdict, why: string[]) => [verdict, ...why].join(', ');
    all.push(
      ['frames', says(r.frames, r.framesWhy)],
      ['bundles', `${r.bundles} sent in ${r.seconds} s, ${r.counters.lost} lost`],
      ['counters', Object.entries(r.counters).map(([name, n]) => `${name} ${n}`).join(', ')],
      ['questions', `${r.questions} arrived, ${r.questionsLost} lost, ${r.answersLost} answers lost`],
      ['page held up', `${r.held} ms at most`],
      ['clock', says(r.clock, r.clockWhy)],
      ['clock error', r.error ? `${ms(r.error.most)} at most in 4 of 5 readings, limit ${ERROR_MS} ms; ${ms(r.error.worst)} at worst` : 'not known'],
      ['clock drift', r.drift === undefined ? 'not known' : `${Math.round(r.drift)} ppm, limit ${DRIFT_PPM}`],
      ['round trip', r.roundtrip ? `${ms(r.roundtrip.middle)} in the middle, ${ms(r.roundtrip.least)} to ${ms(r.roundtrip.most)}` : 'not known'],
    );
  }
  all.push(['minutes', minutes.map((m, k) => `${k + 1} ${verdicts(m)}`).join('; ') || 'none']);
  const answered = controls.with('answered'), dead = controls.with('no answer'), left = CONTROLS.map(({ id }) => id).filter((id) => !answered.includes(id) && !dead.includes(id));
  all.push(
    ['controls', !touched ? 'not done' : dead.length ? 'bad' : left.length ? 'not finished' : 'good'],
    ['controls answered', `${answered.length} of ${CONTROLS.length}`],
    ['controls without an answer', named(dead, (id) => controls.half(id))],
    ['controls not tried', named(left)],
    ['MASTER', master ? `${master}, by ear` : 'not tried'],
    ['memory chip', chip.value ? `${chip.value}, told by the tester` : 'not known'],
    ['bought new', bought.value || 'not known'],
  );
  return all;
}

const WORDS: Record<Verdict, string> = { good: 'Good', bad: 'Not good', 'not measured': 'Could not be measured' };
function results() {
  const now = why(), r = minutes.at(-1);
  put('r-connection', everConnected ? `Good${status?.cores === 1 ? ', but one of the two cores of the FM-1 does not work: it plays fewer notes at once. Switch it off and on, and do the test again' : ''}` : now ? 'Not good' : 'Not done yet');
  const say = (id: string, verdict: Verdict, why: string[], good: string, advice: string) =>
    put(id, verdict === 'good' ? `Good: ${good}` : `${WORDS[verdict]}: ${why.join(', ')}. ${verdict === 'bad' ? advice : 'Do the minute again.'}`);
  if (r && 'stopped' in r) for (const id of ['r-frames', 'r-clock']) say(id, 'not measured', [r.stopped], '', '');
  else if (r) {
    say('r-frames', r.frames, r.framesWhy, `${r.bundles} messages with notes went, and none was lost or late`, 'Try another cable or port, without a hub, and do the minute again.');
    say('r-clock', r.clock, r.clockWhy, 'the FM-1 and the browser agree on the time', 'If the computer has just woken up, it needs some minutes. Then do the minute again.');
  }
  const answered = controls.with('answered').length, dead = controls.with('no answer');
  if (touched) {
    put('r-controls', `${dead.length ? 'Not good' : answered === CONTROLS.length ? 'Good' : 'Not finished'}: ${answered} of ${CONTROLS.length} answered${dead.length ? `. No answer from ${named(dead, (id) => controls.half(id))}` : ''}${master ? `. MASTER ${master}` : ''}`);
  }
}

type Action = [label: string, does: () => void];
/** The same buttons stay in their places, so that the keyboard stays where it is. */
function offer(...actions: Action[]) {
  const focused = buttons.indexOf(document.activeElement as HTMLButtonElement);
  buttons.forEach((button, k) => {
    button.hidden = !actions[k];
    if (actions[k] && button.textContent !== actions[k][0]) button.textContent = actions[k][0];
    button.onclick = actions[k]?.[1] ?? null;
  });
  if (focused > 0 && buttons[focused]!.hidden) buttons[0]!.focus();
}

const capital = (words: string) => words[0]!.toUpperCase() + words.slice(1);
function ask(): void {
  const { asked } = controls;
  if (!asked) {
    step = 'master';
    return draw();
  }
  const { id, kind, where } = asked, half = controls.half(id);
  if (kind === 'knob') put('status', half === 'right' ? `${id} turned right. Now turn it to the left.` : half === 'left' ? `${id} turned left. Now turn it to the right.` : `Turn ${id} to the right, then to the left. It is ${where}.`);
  else if (kind === 'button') put('status', half ? `Let go of ${id}.` : `Press ${id}. It is ${where}.`);
  else put('status', id === 'key 1' ? `Press the keys one at a time, from the left, those of both rows. First key 1, ${noteOf(id)}.` : `${capital(id)}, ${noteOf(id)}.`);
  const other = last && last !== id && controls.state(last) === 'answered' ? `${capital(last)} answered. ` : '';
  put('note', `${other}${controls.with('answered').length} of ${CONTROLS.length} have answered. You can touch them in any order.`);
  offer(['Skip it', () => (controls.skip(), draw())], ['It does nothing', () => (controls.noAnswer(), draw())], ['Skip the rest', () => (controls.skipAll(), draw())]);
}

function draw(): void {
  const now = why(), testing = step === 'controls' || step === 'master';
  bar.hidden = step !== 'minute';
  $('drawing').hidden = !testing && !(step === 'end' && touched);
  let alert = '';
  $('to-install').hidden = true;
  buttons[0]!.classList.toggle('quiet', step === 'controls' || step === 'minute'); // (what goes on there is on the FM-1)
  if (step !== 'minute') put('note', '');
  if (device && !connected && step !== 'minute' && step !== 'end') {
    // It is on its way, or it is not there: the Library goes on looking.
    const { text = '', install } = now ? trouble(now) : {};
    put('status', now ? 'The test waits for the FM-1.' : 'Looking for the FM-1. If the browser asks, allow this page to use MIDI devices.');
    alert = text;
    $('to-install').hidden = !install;
    offer(['Try again', () => open(testing ? 'controls' : 'ready')]);
  } else if (step === 'start') offer(['Connect the FM-1', () => open('ready')]);
  else if (step === 'ready') {
    const r = minutes.at(-1);
    const minuteAction: Action = [r ? 'Do the minute again' : 'Start the minute', () => void measure()], controlsAction: Action = [r ? 'Go on to the knobs' : 'Skip the minute', () => begin()];
    if (!r) put('status', `The FM-1 is connected${status?.cores === 1 ? ', but it works with one core only' : ''}. Now one minute of measuring. The FM-1 stays silent: the page sends it the notes of a whole song at volume zero.`);
    else put('status', 'stopped' in r ? `The minute could not be measured: ${r.stopped}.` : r.frames === 'good' && r.clock === 'good' ? 'Good: nothing was lost, and the clocks agree.' : 'The minute is over, and not all is well. The results below say what to do.');
    if (!r) put('note', 'Leave this tab in front, and do not touch the FM-1.');
    if (!r || 'stopped' in r) offer(minuteAction, controlsAction);
    else offer(controlsAction, minuteAction);
  } else if (step === 'minute') {
    put('status', 'Measuring. Leave this tab in front.');
    offer(['Stop', () => stopMinute('stopped by the tester')]);
  } else if (step === 'controls') ask();
  else if (step === 'master') {
    put('status', 'Last, MASTER, at the top left. Hold a key and turn it: does the sound get louder and softer?');
    const answer = (is: typeof master) => () => ((master = is), end());
    offer(['Yes', answer('works')], ['No', answer('does nothing')], ['Skip it', answer(undefined)]);
  } else {
    const left = CONTROLS.length - controls.with('answered').length;
    put('status', 'That is all, thank you. The FM-1 is free again.');
    put('note', 'Now copy the report below.');
    const again: Action = ['Do the minute again', () => restart('ready')];
    if (left) offer([`Ask again for ${left === 1 ? 'the one' : `the ${left}`} left`, () => (controls.again(), restart('controls'))], again);
    else offer(again);
  }
  put('alert', alert); // (once: a screen reader reads it out each time that it is written)
  marks();
  results();
  write();
}

function begin() {
  touched = true;
  step = 'controls';
  last = '';
  draw();
}
function restart(then: typeof next) {
  step = 'start';
  open(then);
}
function end() {
  step = 'end';
  close();
  draw();
}

/** The drawing: the control that is asked for, those that have answered, and those that did not. */
function marks() {
  for (const shape of document.querySelectorAll<SVGElement>('#drawing [data-control]')) {
    const id = shape.dataset.control!, state = controls.state(id);
    shape.classList.toggle('asked', (step === 'controls' && controls.asked?.id === id) || (step === 'master' && id === 'MASTER'));
    shape.classList.toggle('answered', state === 'answered' || (id === 'MASTER' && master === 'works'));
    shape.classList.toggle('dead', state === 'no answer' || (id === 'MASTER' && master === 'does nothing'));
  }
}

function write() {
  const now = report(lines());
  if (text.value !== now) text.value = now;
}

chip.addEventListener('change', write);
bought.addEventListener('change', write);
$('copy').addEventListener('click', async () => {
  write();
  try {
    await navigator.clipboard.writeText(text.value);
    put('copied', '');
    put('copied', 'Copied.');
  } catch {
    text.focus();
    text.select();
    put('copied', 'It is selected: copy it with the keyboard.');
  }
});
addEventListener('pagehide', () => device?.goodbye());
void computer(navigator as unknown as Parameters<typeof computer>[0]).then((is) => {
  told = is;
  write();
});
draw();
