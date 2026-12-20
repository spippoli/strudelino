// PROTOTYPE check in Node with Strudel's own packages, from a checkout of its repository with dependencies installed.
// node test-node.mjs <path to strudel>      No audio, no browser, no MIDI. The clock and the audio parts are stubs.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { patterns } from './patterns.mjs';
const root = path.resolve(process.argv[2]);
const load = (p) => import(pathToFileURL(path.join(root, 'packages', p)).href);
const core = await load('core/index.mjs'), mini = await load('mini/index.mjs'), { transpiler } = await load('transpiler/index.mjs');
await core.evalScope(core, mini);
mini.miniAllStrings?.();
const sounds = {}, played = [];
Object.assign(globalThis, {
  registerSound: (k, f) => { sounds[k] = f; }, ensureMinimalOutput() {}, getClockBridge: () => ({ getPerformanceTime: (t) => t * 1000 + 1 }),
  getAudioContext: () => ({ currentTime: 0 }), superdough: async (v) => { played.push(v); },
});
const browser = [];
const output = async (hap, t, cps) => { // the part of superdough that variant C relies on
  hap.ensureObjectValue(); const v = hap.value; v.duration = hap.duration.valueOf() / cps;
  if (v.bank && v.s) v.s = `${v.bank}_${v.s}`;
  const f = sounds[v.s?.toLowerCase()]; f ? f(t, v, () => {}, cps) : browser.push(v.s);
};
const noTimer = () => 0;
const repl = core.repl({ onSchedule: output, getTime: () => 0, transpiler, setInterval: noTimer, clearInterval: noTimer });
repl.scheduler.setPattern = async (p) => { repl.scheduler.pattern = p; }; // no clock: events are queried below
const run = async (code) => {
  const st = globalThis.__lino; st.sent.length = st.messages.length = browser.length = 0;
  const pat = await repl.evaluate(code, false); if (!pat) return [`eval error: ${repl.state.evalError.message}`];
  core.setTime(() => 0);
  const go = core.getSchedule({ onSchedule: output });
  for (const h of pat.sortHapsByPart().queryArc(0, 2, { cyclist: 'test' })) if (h.hasOnset()) await go(h, h.whole.begin.valueOf(), 1);
  const by = {}; for (const e of st.sent) (by[e.part] ??= new Set()).add(`${e.who}${e.controls.fuzz ? ' +fuzz' : ''}`);
  const out = Object.entries(by).map(([p, s]) => `Part ${p}: ${[...s].join(', ')}`);
  return [`${st.sent.length} events  ${out.join(' | ')}`, ...(browser.length ? [`browser: ${browser.length} x ${[...new Set(browser)]}`] : []), ...st.messages.map((m) => `! ${m}`)];
};
await import('./lino.js');
const show = async (name, code) => { console.log(`\n== ${name}`); for (const l of await run(code)) console.log('  ', l); };
for (const p of patterns) for (const v of ['A', 'B', 'C']) await show(`${p.id} ${v}`, p[v]);
await show('two Parts in one pattern', 'note("c3 e3 g3 b3").s("sawtooth").lino("1 2")');
await show('controls without notes', 'stack(note("c2").s("sawtooth").lino(1), lpf(sine.range(200,4000)).segment(8).lino(1))');
await show('Part that does not exist', 'note("c3").s("sawtooth").lino(7)');
await show('wrong option', 'note("c3").lino({ fuz: 1 })');
await show('more sounds than Parts', '$: s("bd").lino()\na: note("c3").s("sine").lino()\nb: note("c3").s("square").lino()\nc: note("c3").s("sawtooth").lino()\nd: note("c3").s("supersaw").lino()');
await show('B without labels, all() first', 'all(lino)\nnote("c3 e3").s("sawtooth")');
await show('B without labels, all() last', 'note("c3 e3").s("sawtooth")\nall(lino)');
await show('C unknown sound', 's("lino_kazoo")');
await show('slider-like value in options', 'note("c3*2").s("sawtooth").lino(1, { fuzz: "<0 .7>" })');
await show('A and B together: each event goes out once', 'all(lino)\n$: s("bd*4").lino(2)\n$: note("c3*4").s("sawtooth")');
await show('B leaves another output alone', 'all(lino)\n$: s("bd*4").onSchedule(() => {})\n$: note("c3*4").s("sawtooth")');
await show('plain control name in A', 'note("c3").s("sawtooth").fuzz(.7).lino()');
process.exit();
