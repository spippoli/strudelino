// Prints every figure used in ../usb-protocol.md.   node measure.mjs STRUDEL_CHECKOUT FM1_BASE_CHECKOUT
// SPDX-License-Identifier: GPL-3.0-or-later
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as p from './protocol.mjs';
import { tunes, reference } from './corpus.mjs';

const [strudel, base] = process.argv.slice(2);
const BLOCK = 256 / (24e6 / 544);
const med = (a) => quant(a, 0.5), max = (a) => a.reduce((m, x) => Math.max(m, x), 0), sum = (a) => a.reduce((s, x) => s + x, 0);
const quant = (a, q) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0;
const table = (rows) => { const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length))); for (const r of rows) console.log(r.map((c, i) => (i ? String(c).padStart(w[i]) : String(c).padEnd(w[i]))).join('  ')); console.log(); };
const fix = (x, d = 1) => Number(x).toFixed(d);

// Sets of events: each tune, each reference pattern, and an artificial worst case
const T = tunes(strudel), R = reference();
const SET = { name: 'all six together', events: R.flatMap((r, k) => r.events.map((e) => ({ ...e, sound: k }))).sort((a, b) => a.time - b.time) };
const all = p.CONTROLS.filter((c) => !c.name.startsWith('follow')).slice(0, 20);
const worst = { name: 'artificial', events: Array.from({ length: 16 }, (_, i) => ({ time: 0, seconds: 1, sound: 1, pitched: true, value: { note: 40 + i, velocity: 1, gain: 1.5, ...Object.fromEntries(all.slice(1).map((c) => [c.name, 0.3])) } })) };
const devNote = (e) => p.resolve(e.value, e.seconds, { part: e.sound % 8, sound: e.sound & 127 });

// Each candidate: sends = [{ t (s), messages, commits (note indexes known once message i is read) }]
// A and B send when the note is due. C sends once per scheduler pass, everything starting in the next 0.1 s.
const CANDIDATES = {
  'A, 14 bits': (ev) => plain(ev, 14), 'A, 7 bits': (ev) => plain(ev, 7),
  B: (ev) => ev.map((e, i) => ({ t: e.time, messages: [p.encodeB(devNote(e))], commits: [i] })),
  C: (ev) => {
    const out = [], st = { seq: 0 };
    for (let i = 0; i < ev.length; ) {
      const pass = Math.floor(ev[i].time / 0.1 + 1e-9), recs = [], first = i;
      while (i < ev.length && Math.floor(ev[i].time / 0.1 + 1e-9) === pass) recs.push(p.note(devNote(ev[i]), ev[i++].time));
      const messages = p.bundle(recs, st); let k = first;
      out.push({ t: pass * 0.1, messages, commits: messages.map((f) => Array.from({ length: p.decodeC(f).records.length }, () => k++)) });
    }
    return out;
  },
};
function plain(ev, bits) {
  const st = {}, out = [];
  ev.forEach((e, i) => { const { on, off } = p.encodeA(devNote(e), st, bits); out.push({ t: e.time, messages: on, commits: [...on.slice(1).map(() => -1), i] }, { t: e.time + e.seconds, messages: off, commits: [-1] }); });
  return out.sort((a, b) => a.t - b.t);
}
const size = (s) => ({ t: s.t, bytes: sum(s.messages.map((m) => m.length)), events: sum(s.messages.map((m) => p.usbEvents(m).length)) });
function windowPeak(xs, w, key) { let best = 0, acc = 0, j = 0; for (let i = 0; i < xs.length; i++) { acc += xs[i][key]; while (xs[i].t - xs[j].t >= w - 1e-9) acc -= xs[j++][key]; best = Math.max(best, acc); } return best; }

console.log('== corpus');
const te = T.flatMap((t) => t.events);
console.log(`${T.length} tunes, ${te.length} notes, ${te.filter((e) => !e.pitched).length} without note; ${T.filter((t) => t.events.some((e) => !e.pitched)).length} tunes have some, ${T.filter((t) => t.events.every((e) => !e.pitched)).length} have only those`);
console.log(`controls per note after resolve(): median ${med(te.map((e) => Object.keys(devNote(e).controls).length))}, max ${max(te.map((e) => Object.keys(devNote(e).controls).length))}; reference: ${med(R.flatMap((r) => r.events).map((e) => Object.keys(devNote(e).controls).length))}`);
console.log(`gain x velocity above 1: ${te.filter((e) => (e.value.gain ?? 1) * (e.value.velocity ?? 0.9) > 1).length} notes (stock .midi() throws)`);
const ones = (w) => max(T.map((t) => windowPeak(t.events.map((e) => ({ t: e.time, n: 1 })), w, 'n')));
console.log(`most notes at one instant ${ones(1e-6 + 2e-9)}, in 1 s ${ones(1)}, in 0.375 s (the longest lead) ${ones(0.375)}; the six reference patterns together: ${windowPeak(SET.events.map((e) => ({ t: e.time, n: 1 })), 0.375, 'n')}\n`);

for (const [title, sets] of [['31 tunes', T], ['reference patterns, each alone', R], ['reference patterns, all six at once', [SET]], ['artificial: 16 notes at once, 20 controls each', [worst]]]) {
  console.log(`== ${title}`);
  const rows = [['', 'bytes/note', 'events/note', 'USB B/note', 'p95 ev/note', 'max ev/note', 'peak ev/5.8ms', 'peak ev/s', 'peak B/s']];
  for (const [name, enc] of Object.entries(CANDIDATES)) {
    const per = sets.map((s) => enc(s.events).map(size)), n = sum(sets.map((s) => s.events.length)), flat = per.flat();
    const each = name === 'B' ? flat.map((x) => x.events) : name === 'C' ? sets.flatMap((s) => s.events.map((e) => p.note(devNote(e), 0).length / 3)) : sets.flatMap((s) => { const st = {}; return s.events.map((e) => p.encodeA(devNote(e), st, name.includes('14') ? 14 : 7).on.length + 1); });
    rows.push([name, fix(sum(flat.map((x) => x.bytes)) / n), fix(sum(flat.map((x) => x.events)) / n), fix((4 * sum(flat.map((x) => x.events))) / n), fix(quant(each, 0.95)), fix(max(each)), max(per.map((x) => windowPeak(x, BLOCK, 'events'))), max(per.map((x) => windowPeak(x, 1, 'events'))), max(per.map((x) => windowPeak(x, 1, 'bytes')))]);
  }
  table(rows);
}

// --- through fm1-base's real queue code
const dir = mkdtempSync(join(tmpdir(), 'usb-protocol-')), exe = join(dir, 'queues');
execFileSync('gcc', ['-std=gnu11', '-O1', '-w', `-I${base}/bsp/chip`, `-I${base}/bsp/tests/stub`, `-I${base}/bsp/tests`, '-DFELUCCA_SX_IN=648u', join(import.meta.dirname, 'queues.c'), '-o', exe]);
function run(sends, notes, { load, pass, hook, packed, phase, tick }) {
  let m = 0; const lines = [], at = [];
  for (const s of sends) s.messages.forEach((msg, i) => {
    const ev = p.usbEvents(msg), c = [s.commits[i]].flat(); m++;
    for (const k of c) if (k >= 0) at[k] = { t: s.t * 1e6, last: c.at(-1) };
    ev.forEach((e, j) => lines.push(`${Math.round(s.t * 1e6)} ${m} ${e.map((x) => x.toString(16).padStart(2, '0')).join('')} ${j === ev.length - 1 && c.at(-1) >= 0 ? c.at(-1) + 1 : 0}`));
  });
  const [head, ...r] = execFileSync(exe, [load, pass, hook, packed, phase, tick].map(String), { input: lines.join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 28 }).trim().split('\n');
  const ready = r.map(Number); // a bundle's notes are all known with its last one
  return { head, delay: Array.from({ length: notes }, (_, k) => (ready[at[k].last] - at[k].t) / 1000), ready: Array.from({ length: notes }, (_, k) => ready[at[k].last] / 1000) };
}
{ // reading in the interrupt: none of our frames may reach the platform's queue, and all of the platform's own still must
  const ours = p.encodeB(devNote(R[0].events[0])), theirs = [0xf0, 0x7d, 0x53, 0x52, 0x03, 0xf7], N = 500;
  const r = run(Array.from({ length: N }, (_, i) => ({ t: i * 0.003, messages: [ours, theirs], commits: [i, -1] })), N, { load: 50, pass: 1000, hook: 1, packed: 1, phase: 0, tick: 0 });
  const taken = Number(/taken-by-loop (\d+)/.exec(r.head)[1]);
  if (taken !== N || !r.delay.every((d) => d > 0 && d < 20)) throw new Error(`interrupt path: ${r.head}`);
  console.log(`== interrupt path: ${N} of our frames read there, ${taken} of ${N} platform frames mixed in still reached the main loop\n`);
}
const chordOf = (sets, w = 1e-6) => { let best = []; for (const s of sets) for (const e of s.events) { const c = s.events.filter((x) => Math.abs(x.time - e.time) < w); if (c.length > best.length) best = c; } return best.map((e) => ({ ...e, time: 0 })); };
// name, encoder, SysEx read in the interrupt, MIDI queue emptied by a 1 kHz tick
const PATHS = [['A, 14 bits', 'A, 14 bits', 0, 0], ['A, 14 bits, tick', 'A, 14 bits', 0, 1], ['A, 7 bits', 'A, 7 bits', 0, 0], ['A, 7 bits, tick', 'A, 7 bits', 0, 1], ['B, main loop', 'B', 0, 0], ['B, interrupt', 'B', 1, 0], ['C, main loop', 'C', 0, 0], ['C, interrupt', 'C', 1, 0]];
const LOADS = [['light: render 20 %, loop pass 1 ms', { load: 20, pass: 1000 }], ['heavy: render 85 %, loop pass 59 ms', { load: 85, pass: 59000 }], ['worst seen: render 95 %, pass 91 ms', { load: 95, pass: 91000 }]];
for (const [title, chord] of [['largest chord in the tunes', chordOf(T)], ['trance chord of the reference patterns', chordOf(R.filter((r) => r.name === 'chords'))], ['artificial chord', worst.events]]) {
  console.log(`== ${title}: ${chord.length} notes. Time until the last note is known to a render, and spread from first to last (ms, worst of 32 phases)`);
  for (const packed of [1, 0]) {
    const rows = [[packed ? 'full USB packets' : 'one packet per message', ...LOADS.map((l) => l[0])]];
    for (const [name, enc, hook, tick] of PATHS) rows.push([name, ...LOADS.map(([, l]) => {
      let last = 0, spread = 0;
      for (let k = 0; k < 32; k++) { const r = run(CANDIDATES[enc](chord), chord.length, { ...l, hook, tick, packed, phase: Math.round((k * 181.4 + (k % 8) * l.pass / 8) / 100) * 100 }); last = Math.max(last, max(r.delay)); spread = Math.max(spread, max(r.ready) - Math.min(...r.ready)); }
      return `${fix(last)} / ${fix(spread)}`;
    })]);
    table(rows);
  }
}
console.log('== played through: the busiest tune, then the six reference patterns at once. Delay from send to the render that knows the note: median / worst ms');
const busy = T.map((t) => ({ t, n: windowPeak(t.events.map((e) => ({ t: e.time, n: 1 })), 1, 'n') })).sort((a, b) => b.n - a.n)[0];
for (const [name, ev] of [[busy.t.name, busy.t.events], [SET.name, SET.events]]) {
  console.log(`${name}: ${windowPeak(ev.map((e) => ({ t: e.time, n: 1 })), 1, 'n')} notes in the busiest second, ${ev.length} in all`);
  const rows = [['full USB packets', ...LOADS.map((l) => l[0])]];
  for (const [name, enc, hook, tick] of PATHS) rows.push([name, ...LOADS.map(([, l]) => { const r = run(CANDIDATES[enc](ev), ev.length, { ...l, hook, tick, packed: 1, phase: 0 }); return `${fix(med(r.delay))} / ${fix(max(r.delay))}`; })]);
  table(rows);
}
rmSync(dir, { recursive: true });

// --- time stamps: a model, not a measurement
console.log('== clock model: two clocks 100 ppm apart, ping every 1 s, random one-way delays. Error of the Device time the Library uses (ms)');
{
  let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647), exp = (m) => -m * Math.log(1 - rnd());
  const rows = [['mean extra delay each way', 'median', 'p99', 'worst', 'no correction, after 10 min']];
  for (const [label, d] of [['0.5 ms', 0.5], ['3 ms', 3], ['10 ms (busy page)', 10]]) {
    const ppm = 100e-6, dev = (t) => t * (1 + ppm) + 1234, hist = [], err = [];
    for (let t = 0; t < 600000; t += 1000) {
      const up = 0.3 + exp(d), down = 0.3 + exp(d), t1 = dev(t + up); // the Device stamps arrival and departure; here at once
      hist.push({ at: t + (up + down) / 2, rtt: up + down, offset: t1 - (t + (up + down) / 2) });
      if (hist.length > 8) hist.shift();
      const doubt = (h) => h.rtt / 2 + (t - h.at) * 200e-6, bestH = hist.reduce((a, b) => (doubt(b) < doubt(a) ? b : a)); // quick and recent, of the last eight
      if (hist.length === 8) for (let k = 0; k < 1000; k += 250) err.push(Math.abs(t + k + up + down + bestH.offset - dev(t + k + up + down)));
    }
    rows.push([label, fix(med(err), 2), fix(quant(err, 0.99), 2), fix(max(err), 2), '60']);
  }
  table(rows);
}
console.log('== other messages, in USB events');
table([['message', 'bytes', 'events'], ...[['knob value to a held note (C)', p.bundle([p.live(0, 'cutoff', 700)])[0]], ['slider name and value', p.slider(0, 9000, 'cutoff', '1234')], ['hello', p.hello(1, 0, 5)], ['hello reply', p.helloReply({ major: 1, minor: 0, session: 5, firmware: [0, 1, 0], parts: 4, voices: 14, counters: [0, 0, 0, 0, 0, 0, 0], name: 'Strudelino' })], ['error report', p.error(1, 3)], ['encoder', p.encoder(0, 5)], ['key', [0x90, 60, 100]]].map(([n, m]) => [n, m.length, p.usbEvents(m).length])]);
