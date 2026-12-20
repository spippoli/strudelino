// Runs one Strudel pattern without sound and prints its events as JSON.
//   node extract.mjs STRUDEL_CHECKOUT CYCLES < pattern.js
// Pattern files are untrusted code: run this inside the sandbox of corpus.py.
// SPDX-License-Identifier: GPL-3.0-or-later
import { registerHooks } from 'node:module';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

registerHooks({
  resolve(s, c, next) {
    if (/\?(audioworklet|worker|url|raw)/.test(s)) return { url: 'stub:empty', shortCircuit: true };
    try { return next(s, c); } catch (e) { if (s.startsWith('.')) return next(s + '.mjs', c); throw e; }
  },
  load(u, c, next) {
    if (u === 'stub:empty') return { format: 'module', source: 'export default ""', shortCircuit: true };
    if (u.endsWith('.json') && !c.conditions?.includes('require')) return { format: 'module', source: 'export default ' + fs.readFileSync(new URL(u), 'utf8'), shortCircuit: true };
    return next(u, c);
  },
});
const [root, cyclesArg] = process.argv.slice(2);
const code = fs.readFileSync(0, 'utf8');
const R = pathToFileURL(root + '/packages/').href;
const quiet = () => {};
for (const k of ['log', 'warn', 'error', 'info', 'debug']) console[k] = quiet;

// a page that does nothing
class El extends EventTarget { constructor() { super(); this.style = {}; this.classList = { add: quiet, remove: quiet }; this.children = []; }
  setAttribute() {} appendChild(c) { return c; } append() {} removeChild() {} getContext() { return new Proxy({}, { get: () => quiet }); } querySelector() { return null; } }
globalThis.window = globalThis;
globalThis.document = Object.assign(new El(), { createElement: () => new El(), head: new El(), body: new El(), getElementById: () => null });
globalThis.addEventListener ??= quiet;

const core = await import(R + 'core/index.mjs');
const load = async (p) => { try { return await import(R + p); } catch (e) { missing.push(p + ': ' + e.message); return {}; } };
const missing = [];
const mini = await import(R + 'mini/index.mjs');
const { transpiler } = await import(R + 'transpiler/index.mjs');
const { Pattern } = core;
mini.miniAllStrings?.();
const mods = [core, mini, await load('tonal/index.mjs'), await load('edo/index.mjs'), await load('xen/index.mjs'), await load('draw/index.mjs')];
const nothing = async () => {};
await core.evalScope(...mods, {
  samples: nothing, initAudio: nothing, loadSoundfont: nothing, loadOrc: nothing, initHydra: nothing, initDough: nothing, tables: nothing, aliasBank: nothing, soundAlias: nothing,
  H: () => core.pure(0), sliderWithID: (id, v) => core.ref(() => v), midin: async () => () => core.ref(() => 0), midikeys: async () => () => core.silence,
  getDrawContext: () => new El().getContext(), getAudioContext: () => ({ currentTime: 0, sampleRate: 48000 }),
});
const self = function () { return this; };
for (const m of ['scope', 'fscope', 'tscope', 'spectrum', 'pianoroll', 'punchcard', 'wordfall', 'spiral', 'pitchwheel', 'draw', 'onPaint', 'animate', 'markcss', 'midi', 'osc', 'csound', 'mqtt', 'log', 'logValues', 'color'])
  { Pattern.prototype[m] = self; Pattern.prototype['_' + m] = self; }
// website/src/repl/piano.jsx, without its panning
Pattern.prototype.piano = function () { return this.clip(1).s('piano').release(0.1); };

const mocked = [];
let repl, error, line = 0;
for (let tries = 0; tries < 25; tries++) {
  line = 0;
  repl = core.repl({ onSchedule: quiet, getTime: () => 0, transpiler, beforeEval() {
    const p = Pattern.prototype.p; // remember which `$:` line an event comes from
    Pattern.prototype.p = function (id) { const k = line++; return p.call(this.fmap((v) => (v && typeof v === 'object' ? { ...v, _line: k } : v)), id); };
  } });
  await repl.evaluate(code, false);
  error = repl.state.evalError?.message;
  // a visual or page-only function that Node does not have: do nothing in its place, and say so
  const m = error && (/\.(\w+) is not a function/.exec(error) ?? /^(\w+) is not (?:defined|a function)/.exec(error));
  if (!m || mocked.includes(m[1])) break;
  mocked.push(m[1]);
  Pattern.prototype[m[1]] ??= self; globalThis[m[1]] ??= () => core.silence;
}
const out = { error, mocked, missing, cps: repl.scheduler.cps, cycles: 0, events: [] };
if (!error && repl.state.pattern) {
  const KEEP = 's bank n note freq gain velocity postgain cutoff release attack decay sustain clip duration orbit unison ftype distort shape fmi hcutoff cut pan delay room speed loop legato penv vib _line'.split(' ');
  const stop = Date.now() + 25000;
  try {
    for (let c = 0; c < +cyclesArg && Date.now() < stop; c++) { // one cycle at a time, so a slow pattern still gives its first cycles
      for (const h of repl.state.pattern.queryArc(c, c + 1, { _cps: out.cps })) {
        if (!h.hasOnset()) continue;
        const v = typeof h.value === 'object' && h.value !== null ? h.value : { note: h.value };
        if (['-', '~', '_'].includes(v.s)) continue;
        const o = { t: +h.whole.begin / out.cps, d: +h.duration / out.cps, keys: Object.keys(v).filter((k) => k !== '_line').sort().join(' ') };
        for (const k of KEEP) if (v[k] !== undefined) o[k] = v[k]?.valueOf?.() ?? v[k];
        out.events.push(o);
      }
      out.cycles = c + 1;
    }
  } catch (e) { out.error = 'query: ' + e.message; }
}
fs.writeSync(1, JSON.stringify(out)); // console.log is silenced
process.exit(0);
