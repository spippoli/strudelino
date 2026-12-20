// PROTOTYPE - throwaway. Which button actions can a Library really do on the unmodified strudel.cc?
//   npm i playwright-core   (anywhere node can resolve it)
//   node strudel-hooks.mjs [url]
// Fresh headless profile, muted, with a FAKE Web MIDI: it never reaches a real device.
import { chromium } from 'playwright-core';

const url = process.argv[2] ?? 'https://strudel.cc/';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
const page = await (await browser.newContext()).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.addInitScript(() => {
  const port = (id, type) => Object.assign(new EventTarget(), {
    id, name: 'FAKE', manufacturer: 'test', type, state: 'connected', connection: 'open', version: '1',
    open() { return Promise.resolve(this); }, close() { return Promise.resolve(this); }, send() {}, clear() {}, onmidimessage: null,
  });
  const input = port('in1', 'input'), output = port('out1', 'output');
  const access = Object.assign(new EventTarget(), {
    inputs: new Map([['in1', input]]), outputs: new Map([['out1', output]]), sysexEnabled: true, onstatechange: null,
  });
  navigator.requestMIDIAccess = async () => access;
  window.fakeMidi = (...bytes) => {
    const e = new Event('midimessage');
    e.data = new Uint8Array(bytes);
    input.dispatchEvent(e);
    input.onmidimessage?.(e);
  };
});

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`); };
const wait = (ms) => page.waitForTimeout(ms);
const st = () => page.evaluate(() => {
  const m = strudelMirror, s = m.repl.state;
  return { started: m.repl.scheduler.started, cps: m.repl.scheduler.cps, dirty: s.isDirty, pending: s.pending, err: s.evalError?.message, code: m.code };
});
const setCode = (c) => page.evaluate((c) => strudelMirror.setCode(c), c);
const evaluate = () => page.evaluate(() => Promise.race([strudelMirror.evaluate().then(() => 'done'), new Promise((r) => setTimeout(() => r('timeout'), 4000))]));
// what the running pattern plays in cycle 8
const sounds = () => page.evaluate(() => [...new Set(strudelMirror.repl.scheduler.pattern.queryArc(8, 9).map((h) => h.value.s))].sort());

await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => globalThis.strudelMirror?.code && !/LOADING/.test(strudelMirror.code), null, { timeout: 60000 });
await wait(3000);
console.log('browser', browser.version(), '-', url, new Date().toISOString());

const CODE = "$: s('sine')\n\ndrums: s('square')\n\nbass: s('triangle').lpf(slider(500,100,2000))\n";
await setCode(CODE);

// 1. Play before anyone has clicked on the page
const early = await evaluate();
check('play before any click does not start', early === 'timeout' && !(await st()).started, early);

// 2. After one click: play, stop, evaluate
await page.mouse.click(5, 5);
await wait(3000);
await evaluate();
check('play: strudelMirror.evaluate()', (await st()).started);
await page.evaluate(() => strudelMirror.stop());
check('stop: strudelMirror.stop()', !(await st()).started);
await page.evaluate(() => strudelMirror.toggle());
await page.waitForFunction(() => strudelMirror.repl.scheduler.started, null, { timeout: 4000 }).catch(() => {});
check('toggle: strudelMirror.toggle()', (await st()).started);

// 3. State a Library can read for the lights
check('clean after evaluation', (await st()).dirty === false);
await page.evaluate(() => strudelMirror.editor.dispatch({ changes: { from: 0, insert: '// x\n' } }));
check('repl.state.isDirty tells unevaluated edits', (await st()).dirty === true);
await evaluate();

// 4. Mute and solo by rewriting the label, then evaluating
check('all three sound', (await sounds()).length === 3, await sounds());
const relabel = (from, to) => page.evaluate(([from, to]) => {
  const v = strudelMirror.editor, at = v.state.doc.toString().indexOf(from);
  v.dispatch({ changes: { from: at, to: at + from.length, insert: to } });
}, [from, to]);
await relabel('drums:', '_drums:');
await evaluate();
check('mute: drums: -> _drums:', !(await sounds()).includes('square'), await sounds());
await relabel('_drums:', 'drums:');
await relabel('bass:', 'Sbass:');
await evaluate();
check('solo: bass: -> Sbass:', String(await sounds()) === 'triangle', await sounds());
await relabel('Sbass:', 'bass:');
await relabel('$:', '_$:');
await evaluate();
check('mute: $: -> _$:', !(await sounds()).includes('sine'), await sounds());
await relabel('_$:', '$:');
await relabel('drums:', 'Synth:');
await evaluate();
check('a name starting with S is a solo by accident', String(await sounds()) === 'square', await sounds());
await relabel('Synth:', 'drums:');
await evaluate();

const muteMs = await page.evaluate(async () => {
  const v = strudelMirror.editor, all = [];
  for (let i = 0; i < 10; i++) {
    const on = i % 2, from = on ? '_drums:' : 'drums:', to = on ? 'drums:' : '_drums:', t0 = performance.now();
    const at = v.state.doc.toString().indexOf(from);
    v.dispatch({ changes: { from: at, to: at + from.length, insert: to } });
    await strudelMirror.evaluate();
    all.push(performance.now() - t0);
  }
  return Math.max(...all);
});
check('mute takes effect in the scheduler quickly (worst of 10, ms)', muteMs < 100, Math.round(muteMs));

// 5. A mute while the code holds an unfinished edit
await page.evaluate(() => strudelMirror.editor.dispatch({ changes: { from: strudelMirror.code.length, insert: "\n$: s('" } }));
await relabel('drums:', '_drums:');
await evaluate();
check('mute on broken code: error readable, old sound goes on', !!(await st()).err && (await sounds()).length === 3, { err: (await st()).err, sounds: await sounds() });

// 6. Undo without knowing the key bindings
const undo = (inputType) => page.evaluate((inputType) => {
  strudelMirror.editor.contentDOM.dispatchEvent(new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
}, inputType);
for (const keys of ['codemirror', 'vim', 'emacs', 'vscode']) {
  await page.evaluate((k) => strudelMirror.reconfigureExtension('keybindings', k), keys);
  await setCode(CODE);
  await wait(700);
  await page.evaluate(() => strudelMirror.editor.dispatch({ changes: { from: 0, insert: '// added\n' }, userEvent: 'input' }));
  const before = (await st()).code;
  await undo('historyUndo');
  const undone = (await st()).code;
  await undo('historyRedo');
  check(`undo and redo by a beforeinput event, ${keys} keys`, before !== undone && undone === CODE && (await st()).code === before);
}
await page.evaluate(() => strudelMirror.reconfigureExtension('keybindings', 'codemirror'));

// 7. Tempo
await setCode(CODE);
await evaluate();
await page.evaluate(() => strudelMirror.repl.setCps(0.6));
check('tempo: repl.setCps() while playing', (await st()).cps === 0.6);
await evaluate();
check('tempo stays after an evaluation without setcpm()', (await st()).cps === 0.6);
await setCode('setcpm(30)\n' + CODE);
await evaluate();
await page.evaluate(() => strudelMirror.repl.setCps(0.6));
await evaluate();
check('setcpm() in the code wins at the next evaluation', (await st()).cps === 0.5, (await st()).cps);

// 8. A button defined in the code: switched without an evaluation
await setCode("globalThis.testButton ??= false\ns('sine').when(ref(() => globalThis.testButton), x => x.s('square'))");
await evaluate();
const before = await sounds();
await page.evaluate(() => { globalThis.testButton = true; });
check('a button read with ref() changes the running pattern, no evaluation', String(before) === 'sine' && String(await sounds()) === 'square', await sounds());

// 9. Stock midikeys() with a fake keyboard: what reaches the sound scheduler
await setCode("const kb = await midikeys('FAKE')\n$: kb().s('sine')\n$: s('square')");
await evaluate();
await wait(1000);
const keys = await page.evaluate(async () => {
  const seen = [];
  const real = getScheduleFunc();
  setScheduleFunc((hap, t, cps) => { seen.push({ note: hap.value.note, at: performance.now(), ahead: t - getAudioContext().currentTime, dur: Number(hap.duration) / cps }); return real(hap, t, cps); });
  const t0 = performance.now();
  fakeMidi(0x90, 60, 100);
  await new Promise((r) => setTimeout(r, 100));
  const on = seen.filter((x) => x.note === 60).map((x) => ({ handlerMs: x.at - t0, aheadMs: x.ahead * 1000, seconds: x.dur }));
  seen.length = 0;
  fakeMidi(0x80, 60, 0);
  await new Promise((r) => setTimeout(r, 400));
  const off = seen.length;
  strudelMirror.stop();
  fakeMidi(0x90, 62, 100);
  await new Promise((r) => setTimeout(r, 400));
  const stopped = seen.length - off;
  setScheduleFunc(real);
  return { on, off, stopped };
});
check('midikeys(): a key is scheduled at once, with a fixed length', keys.on.length === 1, keys.on);
check('midikeys(): note-off does nothing', keys.off === 0);
check('midikeys(): silent while stopped', keys.stopped === 0);

// 10. Writing notes into the code
await setCode(CODE);
await wait(700); // edits closer than 500 ms share one undo step
await page.evaluate(() => strudelMirror.appendCode("\n$: note('c3 e3 g3 ~')"));
await evaluate();
check('recording: a new block inserted and playing', !(await st()).err && (await st()).code.includes("note('c3"));
await undo('historyUndo');
check('recording: one undo removes it', (await st()).code === CODE);

await page.evaluate(() => strudelMirror.stop());
check('the last pattern can still be queried while stopped', (await sounds()).length >= 3);

// 11. Globals
const names = ['strudelMirror', 'sliderPlugin', 'sliderValues', 'WebMidi', 'getIsStarted', 'getTime', 'getCps', 'getPattern', 'getScheduleFunc', 'Vim', 'StrudelMirror'];
console.log('globals', JSON.stringify(await page.evaluate((n) => Object.fromEntries(n.map((x) => [x, typeof globalThis[x]])), names)));
console.log('page errors', JSON.stringify(errors));
console.log(`${results.filter(Boolean).length} of ${results.length} as expected`);
await browser.close();
