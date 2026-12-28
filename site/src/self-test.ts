// SPDX-License-Identifier: AGPL-3.0-or-later
// The self-test: a guided page for someone who has Strudelino on an FM-1 and knows nothing else of it (docs/spec/first-release.md, section 8). It speaks to the Device with
// the Library's own code, so what it measures is what the Library gets. It never writes on the FM-1: all that it sends are frames of our protocol, and to an FM-1 with
// another firmware the question of who it is (library/src/other.ts). What it finds goes in a text that the tester copies: nothing leaves the page by itself.
import { connect, LATENCY, type Measured } from '../../library/src/device.ts';
import type { Why } from '../../library/src/notice.ts';
import { SETTLED } from '../../library/src/output.ts';
import type { Status, Welcome } from '../../library/src/protocol.ts';
import { Silence } from '../../library/src/silence.ts';
import { Cable, type Pull } from './cable.ts';
import { Clicks, type Told } from './clicks.ts';
import { Controls, CONTROLS, named, noteOf } from './controls.ts';
import { AHEAD_MS, DRIFT_PPM, ERROR_MS, Minute, type Result, type Verdict } from './minute.ts';
import { MELODY, notes } from './song.ts';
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
/** This close the two are together: a rhythm does not show it, and the ear that turned the slider is no surer. */
const TOGETHER_MS = 10;
/** Its last counts come at most this long after they changed. */
const COUNTS_MS = 1200;

const $ = <T extends HTMLElement | null = HTMLElement>(id: string) => document.getElementById(id) as T;
const bar = $<HTMLProgressElement>('bar'), text = $<HTMLTextAreaElement>('report');
const chip = $<HTMLSelectElement>('chip'), bought = $<HTMLSelectElement>('bought');
const speaker = $<HTMLSelectElement>('output'), shift = $<HTMLInputElement>('shift');
/** Not there while no example can be opened. */
const played = $<HTMLSelectElement | null>('played'), moved = $<HTMLSelectElement | null>('moved');
const buttons = ['go', 'second', 'third', 'fourth', 'fifth'].map((id) => $<HTMLButtonElement>(id));
/** Only what changes is written: a screen reader reads it again each time. */
const put = (id: string, words: string) => {
  if ($(id).textContent !== words) $(id).textContent = words;
};

/** After the minute, in this order. The delay comes before the cable: the browser's sound may move when an FM-1 is plugged in, and takes most of a minute to settle again. */
const ORDER = ['controls', 'master', 'sound', 'delay', 'cable'] as const;
type Later = (typeof ORDER)[number];
type Step = 'start' | 'ready' | 'minute' | Later | 'end';
let step: Step = 'start';
/** Where to go once the FM-1 is there. */
let next: 'ready' | Later = 'ready';
/** Those that were done, or skipped. */
const passed = new Set<Later>();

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
let sound: 'heard' | 'heard at the second try' | 'not heard' | undefined;
/** The melody was played, and it was not heard once. */
let melody = false, unheard = false;
let clicks: Clicks | undefined;
/** What the delay step is at: which output it is, then the clicks, then what they gave. */
let delay: 'asks' | 'clicks' | 'found' = 'asks';
/** The clicks were asked for without saying which output it is. */
let unsaid = false;
/** The clicks were not both heard. */
let missed = false;
/** Each time that they were lined up, or why they were not. */
const delays: ({ ms: number; output: string; told: Told } | { failed: string })[] = [];
let cable = new Cable();
const pulls: (Pull | { failed: string })[] = [];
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
      if (frame.type === 'status') return;
      cable.asked(frame, arrived);
      if (step === 'cable' && cable.out && frame.type === 'question' && frame.roundtrip !== null) queueMicrotask(isBack); // (once the Library has read it)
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
  clicks?.close();
  clicks = undefined;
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
  const now = why();
  if (step === 'cable' && now?.cause === 'lost') cable.gone(performance.now());
  else if (before && !is) drops++;
  if (step === 'cable' && device?.state === 'looking') cable.port(performance.now());
  if (step === 'minute' && (!is || now)) stopMinute(now ? REASONS[now.cause] ?? inShort(now) : `the FM-1 let the page go: ${silence.why()}`);
  if (is && !before) {
    everConnected = true;
    if (step === 'start') {
      if (next === 'ready') step = next;
      else begin(next);
    }
    // The browser's sound may have moved to the FM-1 as it was plugged in: what is known of it begins again.
    clicks?.close();
    clicks = passed.has('delay') ? undefined : hearOut();
    if (step === 'delay' && delay === 'clicks') listen();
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

// --- the sound, the delay and the cable --------------------------------------------------------------------------------
function sing() {
  const from = performance.now() + AHEAD_MS;
  for (const note of MELODY) device?.play({ ...note, at: from + note.at });
  melody = true;
  draw();
}
function hears(yes: boolean) {
  if (yes) {
    sound = unheard ? 'heard at the second try' : 'heard';
    return onward();
  }
  if (sound === 'not heard') return onward(); // (a second time)
  unheard = true;
  sound = 'not heard';
  draw();
}

const hearOut = () => new Clicks(() => step === 'delay' && draw());
/** The clicks, with the Device's where the slider is, as lino.latencyMs() moves the notes. */
function listen() {
  delay = 'clicks';
  clicks?.start((at) => device?.play({ at: at + shift.valueAsNumber, part: 0, sound: 'rim', pitch: 0, duration: 0, gain: 0.8 }));
  draw();
}
/** Without the output that it is for, the number says little: so the clicks wait for an answer, and not to know is one. */
function starts() {
  if (speaker.value) return listen();
  unsaid = true;
  draw();
  speaker.focus();
}
function hush() {
  clicks?.stop();
  device?.release();
}
const OUTPUT = () => ({ '': 'not told', 'I do not know': 'the tester does not know' })[speaker.value] ?? speaker.value;
function lined() {
  delays.push({ ms: shift.valueAsNumber, output: OUTPUT(), told: clicks!.told });
  hush();
  delay = 'found';
  draw();
}
/** The clicks came to nothing: the report says why. */
function unmeasured() {
  if (delay === 'clicks') delays.push({ failed: clicks?.fails ? { silent: 'the browser does not say when its sound is heard', unsteady: 'the sound of the browser did not settle' }[clicks.fails] : missed ? 'the tester did not hear both clicks' : 'skipped' });
}
function leaveDelay() {
  unmeasured();
  hush();
  onward();
}
/** The same for another output of the computer: what was learned of the one before does not hold. */
function another() {
  unmeasured();
  clicks?.close();
  clicks = hearOut();
  begin('delay');
}
const moves = () => {
  const ms = shift.valueAsNumber, words = ms ? `${Math.abs(ms)} ms ${ms > 0 ? 'later' : 'earlier'}` : 'as it is';
  put('shifted', words);
  shift.setAttribute('aria-valuetext', words);
};

/** The cable came out and went in again, and the FM-1 answers. */
function isBack() {
  if (step !== 'cable' || !connected || device?.ticks(performance.now()) === undefined) return;
  pulls.push(cable.works(performance.now()));
  cable = new Cable();
  onward();
}
function isLost() {
  pulls.push({ failed: cable.out ? 'the FM-1 did not come back' : 'the browser did not see it go' });
  cable = new Cable();
  onward();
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
    ['sound', sound ?? 'not done'],
    ...delayLines(),
    ...cableLines(),
    ['example on strudel.cc', played?.value || 'not tried'],
    ['knobs on strudel.cc', moved?.value || 'not tried'],
    ['memory chip', chip.value ? `${chip.value}, told by the tester` : 'not known'],
    ['bought new', bought.value || 'not known'],
  );
  return all;
}

const round = (x: number) => String(Math.round(x * 10) / 10);
function delayLines(): Line[] {
  const found = delays.at(-1), last = found && 'ms' in found ? found : undefined;
  return [
    ['delay', !found ? 'not done' : 'failed' in found ? `not measured, ${found.failed}` : `${found.ms} ms, by ear`],
    ['audio output', last ? last.output : OUTPUT()],
    ['browser sound', last ? `${last.told.rate} Hz, base latency ${round(last.told.base)} ms, output latency ${round(last.told.output)} ms` : 'not known'],
    ['delays', delays.map((d, k) => `${k + 1} ${'failed' in d ? 'not measured' : `${d.ms} ms, ${d.output}`}`).join('; ') || 'none'],
  ];
}
function cableLines(): Line[] {
  const last = pulls.at(-1);
  return [
    ['cable', !last ? 'not done' : 'failed' in last ? `bad, ${last.failed}` : 'good, it came back by itself'],
    ['cable back after', last && 'back' in last ? `${Math.round(last.back)} ms from the port to the session, away for ${round(last.away)} s` : 'not known'],
    ['FM-1 without the cable', last && 'off' in last ? (last.off ? 'went off' : 'stayed on') : 'not known'],
    ['cables', pulls.map((p, k) => `${k + 1} ${'failed' in p ? 'bad' : `good${p.off ? ', went off' : ''}`}`).join('; ') || 'none'],
  ];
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
  if (sound) put('r-sound', sound === 'not heard' ? 'Not good: nothing was heard. Say in the report what was plugged into the FM-1' : 'Good');
  const found = delays.at(-1), pull = pulls.at(-1);
  if (found) {
    put('r-delay', 'failed' in found ? `Could not be measured: ${found.failed}`
      : Math.abs(found.ms) <= TOGETHER_MS ? 'Good: the FM-1 and the browser are together, and there is nothing to set'
      : `The FM-1 has to play ${Math.abs(found.ms)} ms ${found.ms > 0 ? 'later' : 'earlier'} to be with the browser: lino.latencyMs(${found.ms})`);
  }
  if (pull) {
    put('r-cable', 'failed' in pull ? `Not good: ${pull.failed}. Switch it off and on, and load this page again` : `Good: it came back by itself${pull.off ? '. But it had gone off without the cable: its battery is empty or not well. Charge it before you update it' : ''}`);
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
  if (!asked) return onward();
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
  // With the cable out as it was asked, the page waits for nothing else.
  const pulled = step === 'cable' && cable.out && (!now || now.cause === 'lost');
  const settling = step === 'delay' && delay === 'clicks' && !!clicks && clicks.left > 0;
  bar.hidden = step !== 'minute' && !(settling && !clicks!.fails);
  $('delay').hidden = step !== 'delay' || !connected;
  $('drawing').hidden = !testing && !(step === 'end' && touched);
  let alert = '';
  $('to-install').hidden = true;
  buttons[0]!.classList.toggle('quiet', step === 'controls' || step === 'minute' || step === 'cable' || step === 'end' || (step === 'delay' && delay === 'clicks')); // (what goes on there is on the FM-1, or below)
  if (step !== 'minute') put('note', '');
  if (device && !connected && step !== 'minute' && step !== 'end' && !pulled) {
    // It is on its way, or it is not there: the Library goes on looking.
    const { text = '', install } = now ? trouble(now) : {};
    put('status', now ? 'The test waits for the FM-1.' : 'Looking for the FM-1. If the browser asks, allow this page to use MIDI devices.');
    alert = text;
    $('to-install').hidden = !install;
    offer(['Try again', () => open(next)], ...(step === 'cable' ? [['It does not come back', isLost] as Action] : []));
  } else if (step === 'start') offer(['Connect the FM-1', () => open('ready')]);
  else if (step === 'ready') {
    const r = minutes.at(-1);
    const minuteAction: Action = [r ? 'Do the minute again' : 'Start the minute', () => void measure()], controlsAction: Action = [r ? (passed.has('controls') ? 'Go on' : 'Go on to the knobs') : 'Skip the minute', onward];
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
    put('status', 'Now MASTER, at the top left. Hold a key and turn it: does the sound get louder and softer?');
    const answer = (is: typeof master) => () => ((master = is), onward());
    offer(['Yes', answer('works')], ['No', answer('does nothing')], ['Skip it', answer(undefined)]);
  } else if (step === 'sound') {
    const play: Action = [melody ? 'Play them again' : 'Play the notes', sing];
    if (!melody) {
      put('status', 'Now the FM-1 plays four soft notes by itself. Listen to where they come from.');
      offer(play, ['Skip it', onward]);
    } else if (sound !== 'not heard') {
      put('status', 'Did you hear four notes from the FM-1?');
      offer(['Yes', () => hears(true)], ['No', () => hears(false)], play);
    } else {
      put('status', 'Turn MASTER up, and look at the headphone jack: with a plug in, the speaker is off. Then play them again.');
      offer(play, ['I hear them now', () => hears(true)], ['Still nothing', () => hears(false)]);
    }
  } else if (step === 'delay') {
    if (delay === 'asks') {
      put('status', 'Is the FM-1 in time with this computer? First choose what the sound of the computer comes out of, and turn its volume up a little.');
      if (unsaid) alert = 'Choose an answer below, then start the clicks. "I do not know" is one too.';
      offer(['Start the clicks', starts], ['Skip it', leaveDelay]);
    } else if (delay === 'found') {
      const { ms } = delays.at(-1) as { ms: number }, near = Math.abs(ms) <= TOGETHER_MS;
      put('status', near ? 'Good: the two are together, and there is nothing to set.' : `For this sound output, the FM-1 has to play ${Math.abs(ms)} ms ${ms > 0 ? 'later' : 'earlier'}. The line below does it.`);
      put('note', 'With Bluetooth or a USB sound card it may be another number. If you have one, choose it in the sound settings of the computer, then do the test again.');
      offer(['Go on', onward], ['Do it again with another output', another]);
    } else if (clicks?.fails) {
      const silent = clicks.fails === 'silent';
      put('status', silent ? 'This browser does not say when its sound is heard, so the delay cannot be measured here.' : 'The sound of this browser does not settle, so the delay cannot be measured now.');
      if (!silent) put('note', 'Try again. If it stays so, choose another sound output in the settings of the computer.');
      offer(...(silent ? [] : [['Try again', another] as Action]), ['Go on', leaveDelay]);
    } else if (settling) {
      put('status', 'Wait a little: for most of a minute the browser is not sure when its own sound is heard.');
      put('note', clicks!.left > 1 ? `${clicks!.left} seconds left` : 'A moment more');
      bar.value = 100 - (100_000 * clicks!.left) / SETTLED;
      offer(['Skip it', leaveDelay]);
    } else {
      put('status', 'Two clicks: a high tick from the computer, and a low knock from the FM-1. Move the slider below until they are one.');
      put('note', 'If the knock comes first, play it later. If the tick comes first, play the knock earlier.');
      if (missed) alert = 'Turn up the volume of the computer, and MASTER on the FM-1. If one of them stays silent, skip this.';
      offer(['They are one', lined], ['I do not hear both', () => ((missed = true), draw())], ['Skip it', leaveDelay]);
    }
  } else if (step === 'cable') {
    if (!pulled) {
      put('status', 'Last, the cable. Leave the FM-1 on, and pull its USB cable out. It has a battery, so it stays on.');
      put('note', 'This page sees it by itself.');
      offer(['It is out, and nothing happens', isLost], ['Skip it', onward]);
    } else {
      put('status', 'It is out. Do not switch the FM-1 off. Plug the cable in again.');
      put('note', 'If the FM-1 went off by itself, switch it on once the cable is in.');
      offer(['It does not come back', isLost]);
    }
  } else {
    const left = CONTROLS.length - controls.with('answered').length;
    put('status', 'That is all, thank you. The FM-1 is free again.');
    const pull = pulls.at(-1);
    put('note', `${pull && 'back' in pull ? 'The FM-1 came back by itself. ' : ''}Now copy the report below.`);
    const again: Action[] = [['Do the minute again', () => restart('ready')]];
    if (left) again.unshift([`Ask again for ${left === 1 ? 'the one' : `the ${left}`} left`, () => (controls.again(), restart('controls'))]);
    if (!sound || sound === 'not heard') again.push(['Play the notes', () => restart('sound')]);
    again.push(['The delay again', () => restart('delay')], ['The cable again', () => restart('cable')]);
    offer(...again);
  }
  const found = step === 'delay' && delay === 'found' ? (delays.at(-1) as { ms: number }).ms : 0;
  $('aligning').hidden = step !== 'delay' || delay !== 'clicks' || settling;
  $('heard').hidden = step !== 'delay' || delay !== 'asks' || !connected;
  $('through').hidden = speaker.value !== 'the FM-1 itself';
  $('line').hidden = Math.abs(found) <= TOGETHER_MS;
  put('code', `lino.latencyMs(${found})`);
  put('alert', alert); // (once: a screen reader reads it out each time that it is written)
  marks();
  results();
  write();
}

function begin(then: Later) {
  passed.delete(then);
  step = then;
  if (then === 'controls') {
    touched = true;
    last = '';
  } else if (then === 'sound') {
    melody = unheard = false;
    sound = undefined;
  } else if (then === 'delay') {
    delay = 'asks';
    missed = unsaid = false;
    shift.value = '0';
    speaker.value = ''; // (another output, perhaps: what was said of the one before is not said of this)
    moves();
  }
  draw();
}
/** To the first step that was not done yet. */
function onward() {
  if (step !== 'ready') passed.add(step as Later);
  if (step === 'delay') {
    clicks?.close();
    clicks = undefined;
  }
  const then = ORDER.find((name) => !passed.has(name));
  if (then) begin(then);
  else end();
}
function restart(then: typeof next) {
  if (then !== 'ready') passed.delete(then);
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

for (const answer of [chip, bought, played, moved]) answer?.addEventListener('change', write);
speaker.addEventListener('change', () => {
  unsaid = false;
  draw();
});
[shift.min, shift.max] = [String(LATENCY.least), String(LATENCY.most)];
shift.addEventListener('input', moves);
moves();
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-by]')) button.addEventListener('click', () => {
  shift.valueAsNumber += Number(button.dataset.by);
  moves();
});
/** `select`: for a browser that does not let the page copy. */
async function copy(words: string, says: string, select: () => void) {
  try {
    await navigator.clipboard.writeText(words);
    put(says, '');
    put(says, 'Copied.');
  } catch {
    select();
    put(says, 'It is selected: copy it with the keyboard.');
  }
}
$('copy').addEventListener('click', () => {
  write();
  void copy(text.value, 'copied', () => (text.focus(), text.select()));
});
$('copy-line').addEventListener('click', () => void copy($('code').textContent!, 'line-copied', () => getSelection()?.selectAllChildren($<HTMLElement>('code'))));
addEventListener('pagehide', () => device?.goodbye());
void computer(navigator as unknown as Parameters<typeof computer>[0]).then((is) => {
  told = is;
  write();
});
draw();
