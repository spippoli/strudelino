// The events to encode: Strudel's 31 shipped tunes (its own test snapshot) and the six-pattern set of issue #7.
// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const fraction = (s) => { const [a, b = 1] = s.split('/').map(Number); return a / b; };
const NAMES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
export function pitch(x) {
  if (!Number.isNaN(Number(x))) return Number(x);
  const m = /^([a-gA-G])([#bsf]*)(-?\d+)?$/.exec(x);
  if (!m) return undefined;
  const acc = [...(m[2] ?? '')].reduce((s, c) => s + (c === '#' || c === 's' ? 1 : -1), 0);
  return NAMES[m[1].toLowerCase()] + acc + 12 * (Number(m[3] ?? 3) + 1);
}

export function tunes(strudel) {
  const snap = readFileSync(`${strudel}/test/__snapshots__/tunes.test.mjs.snap`, 'utf8');
  const source = readFileSync(`${strudel}/website/src/repl/tunes.mjs`, 'utf8');
  const out = [];
  for (const [, name, text] of snap.matchAll(/exports\[`renders tunes > tune: (\S+) 1`\] = `\n\[\n([\s\S]*?)\]\n`;/g)) {
    const code = source.split(`export const ${name} = `)[1]?.split('\nexport const ')[0] ?? '';
    const cps = Number(/^setcps\(([\d.]+)\)/m.exec(code)?.[1] ?? 0.5);
    const ids = new Map(), events = [];
    for (const line of text.split('\n')) {
      const m = /\[ (.*?) \| (.*) \]/.exec(line);
      if (!m || m[1].includes('⇜')) continue; // ⇜: a later piece of an event that already started
      const t = m[1].match(/-?\d+(?:\/\d+)?/g).map(fraction);
      const raw = Object.fromEntries([...m[2].matchAll(/(?:^| )([A-Za-z_]\w*):(\S+)/g)].map((x) => [x[1], x[2]]));
      const value = {};
      for (const [k, v] of Object.entries(raw)) if (k === 'note') value.note = pitch(v); else if (!Number.isNaN(Number(v))) value[k] = Number(v);
      const s = raw.s ?? 'triangle';
      if (!ids.has(s)) ids.set(s, ids.size);
      const begin = t[0], end = t.at(-1);
      events.push({ time: begin / cps, seconds: ((end - begin) * (value.clip ?? 1)) / cps, value, sound: ids.get(s), pitched: 'note' in raw });
    }
    events.sort((a, b) => a.time - b.time);
    out.push({ name, events });
  }
  return out;
}

// The reference patterns give time, pitch and level only. Each note gets a full set of controls, as code for that sound would.
const FULL = { cutoff: 800, resonance: 12, lpenv: 3, lpattack: 0.005, lpdecay: 0.2, attack: 0.002, decay: 0.2, sustain: 0.6, release: 0.15, distort: 1.2, room: 0.3, delay: 0.25, delaytime: 0.33, delayfeedback: 0.4, pan: 0.5, detune: 0.3 };
export function reference() {
  const py = execFileSync('git', ['show', 'origin/prototype/voice-cost:prototypes/voice-cost/patterns.py'], { encoding: 'utf8' });
  return ['line', 'garage', 'punkbass', 'chords', 'stab', 'lead'].map((name) => {
    const rows = execFileSync('python3', ['-I', '-c', py, name, '2'], { encoding: 'utf8' }).trim().split('\n').map((l) => l.split(' '));
    const events = [];
    for (const [t, what, a, v] of rows) {
      if (what === 'on') events.push({ time: +t, note: +a, value: { ...FULL, note: +a, gain: +v }, sound: 1, pitched: true });
      if (what === 'off') { const e = events.find((x) => x.note === +a && x.seconds === undefined); e.seconds = +t - e.time; }
    }
    return { name, events };
  });
}
