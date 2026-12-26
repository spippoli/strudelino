// SPDX-License-Identifier: AGPL-3.0-or-later
// The knobs and buttons of the simulated Device on the sliders and the code of the live https://strudel.cc. Needs what live-device.test.ts needs.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import type { Button } from '../src/front.ts';
import { KINDS } from '../src/protocol.ts';
import { readBundle } from './fake-device.ts';
import * as recording from './recording.ts';
import { Simulator } from './simulator.ts';
import { openStrudel } from './strudel-page.ts';

const FILE = fileURLToPath(new URL('../dist/strudelino.min.js', import.meta.url));
const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0'; // (the browser gets FILE)
const LOAD = `await import('${ADDRESS}')\n`;

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** strudel.cc playing `code`, with a connected Device. */
async function playing(code: string, check: (s: Awaited<ReturnType<typeof ready>>) => Promise<void>) {
  const device = new Simulator();
  try {
    const s = await ready(device, code);
    await check(s);
    assert.equal(await s.evalError(), undefined);
    assert.deepEqual(s.errors, []);
    assert.deepEqual((await s.lino()).filter((line) => /changed|never|damaged/.test(line)), []);
  } finally {
    await device.stop();
  }
}

async function ready(device: Simulator, code: string) {
  let index = 0;
  const s = await openStrudel(browser, { address: ADDRESS, file: FILE }, [], async (page) => {
    index = await device.attach(page);
  });
  await s.evaluate(LOAD + code);
  assert.ok((await s.lino()).some((line) => line.startsWith('[lino] Connected')), 'the Device is connected');
  return {
    ...s,
    device,
    /** turns a knob one click at a time, `every` ms apart, and waits until the page has them */
    async turn(knob: 1 | 2 | 3 | 4 | 'SELECT', clicks: number, every = 0) {
      for (let i = 0; i < Math.abs(clicks); i++) {
        await device.turn(knob === 'SELECT' ? knob : `KNOB ${knob}`, Math.sign(clicks));
        await wait(every);
      }
      await wait(150);
    },
    /** presses buttons one after the other, `every` ms apart, and waits until the page has them */
    async press(buttons: Button[], every = 30) {
      for (const button of buttons) {
        await device.hold(button);
        await wait(every);
        await device.hold();
        await wait(every);
      }
      await wait(300);
    },
    started: () => s.page.evaluate(() => (globalThis as any).strudelMirror.repl.scheduler.started as boolean),
    evaluations: async () => (await s.log()).filter((message) => message.startsWith('[eval]')).length,
    /** how many notes the pattern that is set has in its first cycle */
    haps: () => s.page.evaluate(() => (globalThis as any).strudelMirror.repl.scheduler.pattern.queryArc(0, 1).length as number),
    releases: () => device.traffic.filter((t) => t.from === index && t.data[0] === 0xf0 && t.data[3] === 0x10 && t.data[7] === 0x05).length,
    /** the code after the line that loads the Library */
    code: async () => (await s.page.evaluate(() => (globalThis as any).strudelMirror.code as string)).slice(LOAD.length),
    /** each slider's number in the code, its value and what its control shows. undefined: out of view */
    sliders: () => s.page.evaluate(() => {
      const g = globalThis as any;
      const v = g.strudelMirror.editor;
      const found: { text: string; value: number; control?: number; from?: number; at: number }[] = [];
      for (const all = v.plugin(g.sliderPlugin).decorations.iter(); all.value; all.next()) {
        const { widget } = all.value;
        const drawn = widget.slider?.isConnected ? widget.slider : undefined;
        found.push({
          at: all.from, text: v.state.sliceDoc(all.from, all.from + 20).split(/[,)]/)[0], value: g.sliderValues[`slider_${widget.originalFrom}`],
          control: drawn && Number(drawn.value), from: drawn?.from,
        });
      }
      return found;
    }),
    /** the lpf of the notes sent since `since`, in Hz */
    cutoffs: (since: number) => device.traffic
      .filter((t) => t.from === index && t.at >= since && t.data[0] === 0xf0 && t.data[3] === 0x10)
      .flatMap((t) => readBundle(t.data).notes.map((n) => n.controls)),
  };
}

/** Number, value and control say the same: the control only as finely as its own steps go. */
function agree(sliders: { text: string; value: number; control?: number; from?: number; at: number }[], steps: number[]) {
  sliders.forEach(({ text, value, control, from, at }, k) => {
    assert.equal(Number(text), value, `slider ${k + 1}`);
    if (control === undefined) return;
    assert.ok(Math.abs(control - value) <= steps[k]!, `slider ${k + 1}: ${control} on the screen, ${value}`);
    assert.equal(from, at);
  });
}

const SONG = 'bass: note("a1*8").s("sawtooth").lpf(slider(800, 100, 5000)).gain(slider(.5)).lino()\n' +
  'lead: note("a3*2").s("square").penv(slider(-5, -10, 10)).pan(slider(0.5, 0, 1, .1)).lino()';

describe('knobs on the live strudel.cc', { concurrency: 3 }, () => {
test('knobs move the number, the control, the value and the notes, and Ctrl+Z takes a turn back', () => playing(SONG, async (s) => {
  const steps = [5, 0.001, 0.02, 0.1];
  const before = s.cutoffs(0).at(-1);
  await s.turn(1, 20, 20);
  await s.turn(2, -5);
  await s.turn(3, 30);
  await s.turn(4, 2);
  const sliders = await s.sliders();
  agree(sliders, steps);
  assert.ok(sliders[0]!.value > 1100 && sliders[1]!.value < 0.5 && sliders[2]!.value > -3, JSON.stringify(sliders));
  assert.equal(sliders[3]!.value, 0.7);
  const since = s.device.time;
  await wait(1000);
  assert.notDeepEqual(s.cutoffs(since).at(-1), before, 'the notes follow');

  await wait(600);
  await s.page.click('.cm-content');
  const turned = await s.code();
  await s.turn(1, 10);
  assert.notEqual(await s.code(), turned);
  await s.page.keyboard.press('Control+z');
  assert.equal(await s.code(), turned);
  agree(await s.sliders(), steps);

  // two hands, and an evaluation in the middle
  const both = Promise.all([s.turn(1, 40, 25), s.turn(2, 40, 25)]);
  await wait(400);
  await s.page.keyboard.press('Control+Enter');
  await both;
  await wait(500);
  agree(await s.sliders(), steps);
  assert.match(await s.code(), /^bass: note\("a1\*8"\)\.s\("sawtooth"\)\.lpf\(slider\(\d+, 100, 5000\)\)\.gain\(slider\(0?\.\d+\)\)\.lino\(\)\n/);
}));

test('a knob is answered in the MIDI message itself: no timer, no drawing', () => playing(SONG, async (s) => {
  const { codes, ms } = await s.page.evaluate(() => {
    const g = globalThis as any;
    const codes: string[] = [];
    const times: number[] = [];
    for (let n = 1; n <= 200; n++) {
      const t = performance.now();
      const count = Math.abs((n % 20) - 10); // to and fro
      g.strudelinoDeliver([0xbf, 20, (count + 118) % 128], performance.timeOrigin + t);
      times.push(performance.now() - t);
      codes.push(g.strudelMirror.code);
    }
    return { codes, ms: times.sort((a, b) => a - b) };
  });
  assert.ok(codes.every((code, i) => code !== codes[i - 1]), 'each click changes the number before the message returns');
  console.log(`a click takes ${ms[100]!.toFixed(2)} ms on the page, the slowest of 200 ${ms.at(-1)!.toFixed(1)} ms`);
  assert.ok(ms[100]! < 5, `${ms[100]} ms`);
}));

test('a note that is held moves with the sliders that are all its controls get, by any of their names', () => playing(
  `pad: note("a2").slow(32).s("sawtooth").lpf(slider(200, 100, 5000)).velocity(slider(.5)).fuzz(slider(0)).hpf(slider(50, 20, 500).add(1))
.sz(slider(3, 1, 8)).room(.1).lino()`, async (s) => {
    const folder = mkdtempSync(join(tmpdir(), 'strudelino-'));
    const file = join(folder, 'held.wav');
    const turns = (since: number) => s.device.traffic
      .filter((t) => t.at >= since && t.data[0] === 0xf0 && t.data[3] === 0x10).flatMap((t) => readBundle(t.data).knobs);
    const notes = () => s.cutoffs(since).length;
    // (its only note may have come before the Device was there: from the start again)
    await s.page.keyboard.press('Control+.');
    await wait(500);
    await s.device.record(file);
    const since = s.device.time;
    await s.page.keyboard.press('Control+Enter');
    await wait(1500);
    assert.equal(notes(), 1);
    const began = Math.round(((s.device.time - since) / 1000) * 44100);
    await wait(1000);
    await s.turn(1, 60, 5);
    await s.turn(2, 20);
    await s.turn(3, 20);
    await s.turn(4, 20);
    await s.turn('SELECT', 1);
    await s.turn(1, 20);
    await wait(500);
    await s.device.stopRecording();
    const sliders = await s.sliders();
    const last = new Map(turns(since).map((knob) => [knob.control, knob]));
    assert.deepEqual([...last.keys()].sort(), ['fuzz', 'lpf', 'roomsize', 'velocity'], 'and not hpf, which gets more than the slider');
    assert.deepEqual(
      [last.get('lpf')!.value, last.get('velocity')!.value, last.get('fuzz')!.value, last.get('roomsize')!.value],
      [KINDS.freq(sliders[0]!.value), KINDS.gain(sliders[1]!.value), KINDS.level(sliders[2]!.value), KINDS.time(sliders[4]!.value)],
    );
    assert.equal(notes(), 1, 'the same note');
    const { x, rate } = recording.read(file);
    const high = (from: number) => recording.tone(x.subarray(from, from + rate / 2), rate, 110 * 9);
    assert.ok(high(x.length - rate / 2) > 5 * high(began), 'and it is brighter');
  },
));

test('PLAY plays and stops, SAVE evaluates, ALGORITHM undoes typing, and the lights show how the page is', () => playing(
  'bass: note("a1*4").s("sawtooth").lino()\nlead: note("a3*2").s("square")', async (s) => {
    const lights = async () => (await s.device.lights()).filter((name) => /PLAY|SAVE/.test(name)); // (the Blocks' are in the next test)
    assert.deepEqual([await s.started(), await lights(), await s.haps()], [true, ['PLAY-green'], 6]);
    const releases = s.releases();
    await s.press(['PLAY']);
    assert.deepEqual([await s.started(), await lights(), s.releases()], [false, [], releases + 1]);
    await s.press(['PLAY']);
    assert.deepEqual([await s.started(), await lights()], [true, ['PLAY-green']]);

    // the user stops and plays in the page
    await s.page.keyboard.press('Control+.');
    await wait(250);
    assert.deepEqual(await lights(), []);
    await s.page.keyboard.press('Control+Enter');
    await wait(400);
    assert.deepEqual(await lights(), ['PLAY-green']);

    // an edit, a mistake, and back
    const code = await s.code();
    await s.page.keyboard.press('Control+End');
    await wait(600);
    await s.page.keyboard.type('.nothing(');
    await wait(250);
    assert.deepEqual(await lights(), ['PLAY-green', 'SAVE']);
    const before = await s.evaluations();
    await s.press(['SAVE']);
    assert.deepEqual([await lights(), await s.started()], [['SAVE', 'PLAY-red'], true]);
    assert.equal(await s.evaluations(), before + 1);
    let steps = 0;
    for (; steps < 9 && (await s.code()) !== code; steps++) {
      await s.device.turn('ALGORITHM', -1);
      await wait(150);
    }
    assert.equal(await s.code(), code);
    assert.equal(await s.evaluations(), before + 1, 'undo does not evaluate');
    await s.device.turn('ALGORITHM', steps);
    await wait(150);
    assert.notEqual(await s.code(), code, 'and redo');
    await s.device.turn('ALGORITHM', -steps);
    await wait(150);
    assert.equal(await s.code(), code);
    await s.press(['SAVE']);
    assert.deepEqual([await lights(), await s.haps()], [['PLAY-green'], 6]);

    // faster than evaluations
    await s.press(['SAVE', 'SAVE', 'SAVE', 'SAVE', 'PLAY', 'PLAY', 'SAVE', 'SAVE'], 15); // (a press shorter than the Device's audio block may not be seen)
    assert.deepEqual([await s.started(), await s.haps()], [true, 6], 'no Block is there twice');

    await s.page.goto('https://strudel.cc/');
    await s.page.waitForFunction(() => (globalThis as any).strudelMirror);
    await wait(300); // (what the page said as it went is here only now: simulator.ts)
    assert.deepEqual(await lights(), [], 'the page has gone');
  },
));

test('the top buttons mute the Blocks of the Device and of the browser, in the code and in the sound', () => playing(
  'bass: note("a1*4").s("sawtooth").lino()\n$: note("a3*2").s("square")\n_hh: note("a4*3").s("triangle").lino()', async (s) => {
    const code = await s.code();
    /** the Parts of the notes of each second Block from now on */
    const parts = async (ms = 1500) => {
      await wait(300);
      const since = s.device.time;
      await wait(ms);
      return new Set(s.device.traffic.filter((t) => t.at >= since && t.data[0] === 0xf0 && t.data[3] === 0x10)
        .flatMap((t) => readBundle(t.data).notes.map((n) => n.part)));
    };
    assert.deepEqual([await s.device.lights(), await s.haps()], [['PLAY-green', 'FX', 'SEL', 'ENV-dim'], 6]);
    const [bass, ...others] = await parts();
    assert.deepEqual(others, []);

    await s.press(['ENV']);
    assert.equal(await s.code(), code.replace('_hh', 'hh'));
    assert.deepEqual([await s.device.lights(), await s.haps()], [['PLAY-green', 'FX', 'SEL', 'ENV'], 9]);
    await s.press(['FX', 'SEL']);
    assert.equal(await s.code(), code.replace('bass', '_bass').replace('$', '_$').replace('_hh', 'hh'));
    assert.deepEqual([await s.device.lights(), await s.haps()], [['PLAY-green', 'FX-dim', 'SEL-dim', 'ENV'], 3]);
    assert.ok(!(await parts()).has(bass!));
    await s.press(['FX']);
    assert.ok((await parts()).has(bass!), 'the Block has its Part again');
    for (let i = 0; i < 3; i++) await s.page.keyboard.press('Control+z');
    assert.equal(await s.code(), code.replace('_hh', 'hh'), 'one step for each press');
    await s.press(['SAVE']);

    // faster than evaluations
    await s.press(['FX', 'SEL', 'FX', 'ENV', 'ENV', 'SEL', 'SEL', 'FX', 'FX', 'FX'], 15);
    await wait(300);
    assert.equal(await s.code(), code.replace('bass', '_bass').replace('$', '_$').replace('_hh', 'hh'));
    assert.equal(await s.haps(), 3);
    await s.press(['FX', 'SEL']);

    // with a mistake
    await s.page.keyboard.press('Control+End');
    await wait(600);
    await s.page.keyboard.type('.nothing(1)');
    const wrong = await s.code();
    await s.press(['FX']);
    assert.equal(await s.code(), wrong);
    assert.deepEqual([await s.device.lights(), await s.haps()], [['FX', 'SEL', 'ENV', 'SAVE', 'PLAY-red'], 9]);
    for (let i = 0; i < 9 && (await s.code()).includes('.nothing'); i++) await s.page.keyboard.press('Control+z');
    await s.press(['FX', 'SEL', 'ENV']);
    assert.equal(await s.haps(), 0, 'all of them');
  },
));

test('.keys() gives the keys a sound of their own, that a knob moves, and that nobody else plays', () => playing(
  'bass: note("a1*4").s("sawtooth").lino()\nlead: s("sine").gain(slider(.2)).keys()', async (s) => {
    const { device, page } = s;
    /** starts in the browser of what sounds, in more than a cycle */
    const sounds = () => page.evaluate(async () => {
      const { prototype } = OscillatorNode, { start } = prototype;
      let count = 0;
      prototype.start = function (...args) {
        count++;
        return start.apply(this, args);
      };
      await new Promise((resolve) => setTimeout(resolve, 2500));
      prototype.start = start;
      return count;
    });
    const parts = (since: number) => new Set(device.traffic.filter((t) => t.at >= since && t.data[0] === 0xf0 && t.data[3] === 0x10)
      .flatMap((t) => readBundle(t.data).notes.map((n) => n.part)));
    const evaluate = async (code: string) => {
      await s.evaluate(LOAD + code);
      await wait(400);
    };
    const code = await s.code();
    const since = device.time;
    assert.equal(await sounds(), 0);
    assert.deepEqual([await device.keysPlay(), parts(since).size, await device.lights()], ['lead', 1, ['PLAY-green', 'FX']]);

    // a key is held while the knob of its slider turns
    const file = join(mkdtempSync(join(tmpdir(), 'strudelino-')), 'keys.wav');
    await s.press(['PLAY']);
    await device.record(file);
    const began = device.time;
    await device.key(4, 100);
    await wait(700);
    const turned = device.time;
    await s.turn(1, 40);
    await wait(700);
    await device.key(4, 0);
    await device.stopRecording();
    const { x, rate } = recording.read(file);
    const level = (ms: number) => recording.tone(x.subarray((ms / 1000) * rate, (ms / 1000 + 0.2) * rate), rate, 220);
    const [low, high] = [level(turned - began - 250), level(turned - began + 500)];
    const gain = (await s.sliders())[0]!.value;
    assert.ok(low > 0.001 && Math.abs(high / low / (gain / 0.2) - 1) < 0.05, `${low} to ${high}, with the slider from 0.2 to ${gain}`);

    // PRESETS leaves it, evaluating again does not bring it back, and without the Block it is no more
    await device.turn('PRESETS', -1);
    await wait(50);
    assert.equal(await device.keysPlay(), 'Part 1, sawtooth');
    await evaluate(code.replace('sine', 'square'));
    assert.equal(await device.keysPlay(), 'Part 1, sawtooth');
    await device.turn('PRESETS', 1);
    await wait(50);
    assert.equal(await device.keysPlay(), 'lead');
    await evaluate(code.replace('lead', '_lead'));
    assert.equal(await device.keysPlay(), 'Part 1, sawtooth');
    await evaluate(code);
    assert.equal(await device.keysPlay(), 'lead');
    await evaluate(code.replace('.keys()', ''));
    assert.ok(await sounds() > 0, 'a Block without it plays in the browser');
  },
));

test('turning while typing spoils nothing, and the cursor stays', () => playing(`${SONG}\n// `, async (s) => {
  await s.page.evaluate(() => {
    const { editor } = (globalThis as any).strudelMirror;
    editor.focus();
    editor.dispatch({ selection: { anchor: editor.state.doc.length } });
  });
  const words = 'the quick brown fox jumps over the lazy dog';
  await Promise.all([s.page.keyboard.type(words, { delay: 20 }), s.turn(1, 40, 15), s.turn(3, 40, 15)]);
  const code = await s.code();
  assert.ok(code.endsWith(`\n// ${words}`), code);
  agree(await s.sliders(), [5, 0.001, 0.02, 0.1]);
  // and inside the slider's own number
  await s.page.evaluate(() => {
    const { editor, code } = (globalThis as any).strudelMirror;
    editor.dispatch({ selection: { anchor: code.indexOf('slider(') + 8 } });
  });
  await Promise.all([s.page.keyboard.type('1', { delay: 20 }), s.turn(1, 10, 15)]);
  assert.match(await s.code(), /lpf\(slider\(\d+(\.\d+)?, 100, 5000\)\)/);
}));

test('a slider out of view moves too, and its control is right when it is seen again and dragged', () => playing(`${SONG}\n${'// a line\n'.repeat(200)}`, async (s) => {
  const scroll = (top: number) => s.page.evaluate((y) => {
    let e = (globalThis as any).strudelMirror.editor.scrollDOM as HTMLElement | null;
    for (; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 100) e.scrollTop = y;
  }, top);
  await scroll(5000);
  await wait(300);
  assert.equal((await s.sliders())[0]!.control, undefined, 'the slider is out of view');
  await s.turn(1, 60, 5); // three digits to four: what follows moves
  await s.turn(2, 10);
  await scroll(0);
  await wait(300);
  const sliders = await s.sliders();
  assert.ok(sliders.every(({ control }) => control !== undefined), 'they are back');
  agree(sliders, [5, 0.001, 0.02, 0.1]);
  await s.page.locator('.cm-slider input').nth(1).fill('0.25');
  await s.page.locator('.cm-slider input').nth(0).fill('198');
  await wait(100);
  assert.match(await s.code(), /lpf\(slider\(198, 100, 5000\)\)\.gain\(slider\(0\.25\)\)/, 'where the step of the control nearest to 200 is');
  await s.turn(1, 1);
  agree(await s.sliders(), [5, 0.001, 0.02, 0.1]);
}));

test('a slider that holds a variable moves the sound only, until the next evaluation', () => playing(
  'const cut = 300\nbass: note("a1*8").s("sawtooth").lpf(slider(cut, 100, 5000)).lino()', async (s) => {
    const code = await s.code();
    await s.turn(1, 50);
    assert.equal(await s.code(), code);
    assert.ok((await s.sliders())[0]!.value > 600);
    await s.evaluate(LOAD + code);
    assert.equal((await s.sliders())[0]!.value, 300);
  }));

test('knobs keep their sliders when the code changes, and SELECT and HOME change the four', () => {
  const line = (name: string, note: string) => `${name}: note("${note}*4").s("sawtooth").lpf(slider(500, 0, 1000)).lino()\n`;
  return playing(line('a', 'a1') + line('b', 'b1') + line('c', 'c2'), async (s) => {
    const cutoffs = async () => Object.fromEntries([...(await s.code()).matchAll(/^_?(\w+): .*?slider\((\d+)/gm)].map((m) => [m[1], Number(m[2])]));
    /** types at the start of a line, or cuts the line, with the keyboard, and evaluates */
    const at = (name: string) => s.page.evaluate((n) => {
      const { editor, code } = (globalThis as any).strudelMirror;
      editor.focus();
      editor.dispatch({ selection: { anchor: code.search(new RegExp(`^_?${n}:`, 'm')) } });
    }, name);
    const evaluate = async () => {
      await s.page.keyboard.press('Control+Enter');
      await wait(700);
    };
    await at('a');
    await s.page.keyboard.insertText(line('d', 'd2') + line('e', 'e2'));
    await at('b');
    await s.page.keyboard.type('_');
    await evaluate();
    await s.turn(2, 1, 260);
    assert.deepEqual(await cutoffs(), { d: 500, e: 500, a: 500, b: 504, c: 500 }, 'knob 2 is on b, also muted and further down');
    await s.turn(4, 2, 260);
    await s.turn('SELECT', 1);
    await s.turn(1, 3, 260);
    assert.deepEqual(await cutoffs(), { d: 508, e: 512, a: 500, b: 504, c: 500 });
    await s.device.hold('HOME');
    await wait(50);
    await s.device.hold();
    await wait(100);
    await s.turn(1, 4, 260);
    assert.deepEqual(await cutoffs(), { d: 508, e: 512, a: 516, b: 504, c: 500 });

    // cut b with the keyboard, paste it at the end
    await at('b');
    await s.page.keyboard.press('Shift+ArrowDown');
    await s.page.keyboard.press('Control+x');
    await s.turn(2, 5, 260);
    assert.deepEqual(await cutoffs(), { d: 508, e: 512, a: 516, c: 500 }, 'a knob without a slider does nothing');
    await s.page.keyboard.press('Control+End');
    await s.page.keyboard.press('Control+v');
    await evaluate();
    await s.turn(2, -1, 260);
    assert.deepEqual(await cutoffs(), { d: 508, e: 512, a: 516, c: 500, b: 500 });
  });
});

test("the Device's screen shows the sliders of the page in control, as they turn", () => playing(`const cut = slider(500, 0, 1000), half = 500
bass: note("a1*8").s("sawtooth").lpf(slider(800, 0, 1600)).gain(slider(.5)).lino()
$: s("bd*4").room(slider(half, 0, 1000)).lino()
$: note("a3*2").s("square").pan(slider(0.5, 0, 1)).lino()`, async (s) => {
  assert.deepEqual(await s.device.rows(), ['1/2', 'slider|cut||500|8192', 'slider|lpf|bass|800|8192', 'slider|gain|bass|.5|8192', 'sound|room|bd|500|8192']);
  await s.turn(2, 3, 260);
  const [, , lit] = await s.device.rows();
  assert.match(lit!, /^slider lit\|lpf\|bass\|8\d\d\|/);
  assert.equal(lit!.split('|')[3], (await s.sliders())[1]!.text);
  await s.turn(4, -2, 260);
  assert.match((await s.device.rows())[4]!, /^sound lit\|room\|bd\|49\d/);
  await s.turn('SELECT', 1);
  assert.deepEqual(await s.device.rows(), ['2/2', 'slider|pan|square|0.5|8192', 'empty||||0', 'empty||||0', 'empty||||0']);
  const rows = s.device.traffic.filter((t) => t.data[3] === 0x20);
  assert.ok(rows.length < 40, `${rows.length} rows sent`);
}));
});
