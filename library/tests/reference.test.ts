// SPDX-License-Identifier: AGPL-3.0-or-later
// The tables of the site's Reference page say what the Library knows, no more and no less: every control with its unit, range and default, every sound and
// Kit, and what is not played. The names that only Strudel knows, as the short ones, are checked on the live site (live.test.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { controls, KITS, linear, MOVED, OURS, PLAYED, RENAMED } from '../src/controls.ts';
import { DUCKING, ducks, LAST_ORBIT } from '../src/ducks.ts';
import { isDrum, sound, SOUNDS } from '../src/notes.ts';
import { CONTROLS, KINDS, type SoundName } from '../src/protocol.ts';
import { names, section, table } from './reference.ts';

const written = (key: string) => RENAMED.get(key) ?? key;
const first = (cell: string) => names(cell)[0]!;
const ROWS = new Map(table(section('Every control')).map((row) => [first(row.Control!), row]));
/** The name in a note's value of a control as people write it. */
const KEYS = new Map([...RENAMED].map(([key, name]) => [name, key]));
const key = (name: string) => KEYS.get(name) ?? name;

/** What a note has besides the rules of PLAYED: notes.ts, ducks.ts and load.ts read them. */
const ELSEWHERE = ['s', 'note', 'freq', 'octave', 'gain', 'velocity', 'clip', 'bank', ...DUCKING.filter((name) => name !== 'duckonset')];
/** Names of PLAYED that are not controls of their own for who writes a pattern: the second number of shape(), another name of roomsize, and what is not played. */
const NOT_ROWS = ['shapevol', 'size', 'distorttype'];

/** protocol.md's own table: a control's unit, default and Engines. */
const SPECIFIED = new Map(table(readFileSync(new URL('../../protocol/protocol.md', import.meta.url), 'utf8').split('### Controls\n')[1]!)
  .map((row) => [first(row.Control!), row]));

/** What a control needs beside it to do something. */
const WITH: Record<string, Record<string, unknown>> = {
  lpq: { cutoff: 800 }, lpenv: { cutoff: 800 }, lpattack: { cutoff: 800 }, lpdecay: { cutoff: 800 }, lpsustain: { cutoff: 800 }, lprelease: { cutoff: 800 },
  ftype: { cutoff: 800 }, drive: { cutoff: 800, ftype: 1 }, hpq: { hcutoff: 800 }, bpq: { bandf: 800 }, vibmod: { vib: 4 }, distortvol: { distort: 1 },
  fmh: { fmi: 1 }, fmenv: { fmi: 1, fmdecay: 1 }, fmattack: { fmi: 1 }, fmdecay: { fmi: 1 }, fmsustain: { fmi: 1 }, delaytime: { delay: 1 }, delaysync: { delay: 1 }, delayfeedback: { delay: 1 },
  roomsize: { room: 1 },
};
const own = (name: string): SoundName => (name.startsWith('fm') ? 'fm' : ROWS.get(name)?.['Plays on'] === '`supersaw`' ? 'supersaw' : 'sawtooth');
/** What the Device gets of a control at this value, as the number that travels. */
function gets(name: string, value: number) {
  if (name === 'duckdepth') return KINDS.level(ducks({ duckorbit: 2, duckdepth: value }).ducks[0]!.depth);
  if (name === 'note') return KINDS.small((sound({ s: 'sine', note: value }) as { pitch: number }).pitch);
  const control = MOVED[key(name)] ?? name;
  const sent = controls({ s: 'sawtooth', ...WITH[name], [key(name)]: value }, linear, own(name)).controls[control];
  return KINDS[CONTROLS[control]!.kind](sent ?? Number(ROWS.get(name)!['Without it'])); // (the Library leaves out the default)
}

test('every control that the Library plays has its row, in the order of the alphabet, and no other', () => {
  const known = [...PLAYED.flatMap((rule) => rule.from).filter((name) => !NOT_ROWS.includes(name)).map(written), ...ELSEWHERE];
  assert.deepEqual([...ROWS.keys()], [...new Set(known)].sort());
  assert.deepEqual(names(/Only (.*) are Strudelino's own/.exec(section('Every control'))![1]!), [...OURS]);
});

test('the names that a value of a note has are among the short ones', () => {
  for (const [name, { Also }] of ROWS) if (key(name) !== name) assert.ok(names(Also!).includes(key(name)), `${name}: ${key(name)}`);
  assert.ok(names(ROWS.get('roomsize')!.Also!).includes('size'));
});

test('a knob moves on a held note what the table says', () => {
  for (const [name, row] of ROWS) assert.equal(row['With a knob'], MOVED[key(name)] ? 'held' : 'next', name);
});

test('each control plays on the sounds that the table says', () => {
  const engines: Record<string, string> = { 'S F D': 'all', all: 'all', 'S F': 'notes', F: 'notes', D: 'drums', 'S, `supersaw`': '`supersaw`', 'S, `pulse`': '`pulse`' };
  for (const [name, row] of ROWS) {
    const specified = SPECIFIED.get(name);
    if (specified) assert.equal(row['Plays on'], engines[specified.Engines!], name);
    if (['bank', 's'].includes(name)) continue; // (a synth has no bank, and does not complain: the names of Strudel's drum machines)
    const refused = controls({ s: 'bd', [key(name)]: 1 }, linear, 'bd').messages.some(({ message }) => message.includes(`does not play ${name} on drums`));
    assert.equal(refused, row['Plays on'] !== 'all', `${name} on a drum`);
  }
  assert.equal(ROWS.get('bank')!['Plays on'], 'drums');
});

test('the units and the defaults are those of the protocol', () => {
  let units = 0, defaults = 0;
  for (const [name, row] of ROWS) {
    const specified = SPECIFIED.get(name), unit = row['Unit and range']!, unset = row['Without it']!;
    if (!specified) continue;
    const [says] = /^(?:Hz|s|octaves|semitones|cents|dB)\b/.exec(specified.Unit!) ?? [];
    if (says) assert.equal(unit.split(',')[0], says, name), units++;
    const number = /^(?:S F )?([\d.]+)/.exec(specified.Default!);
    if (number && name !== 'delaytime') assert.equal(name === 'ftype' ? '0' : name === 'fmenv' ? '0' : /^[\d.]+/.exec(unset)?.[0], number[1], name), defaults++;
  }
  assert.ok(units > 20 && defaults > 20, `${units} units, ${defaults} defaults`);
  // what the Library fills in: the envelope of the low-pass with lpenv alone, the slide, the echo, the kinds
  const { lpattack, lpdecay, lpsustain, lprelease } = controls({ cutoff: 800, lpenv: 1 }).controls;
  for (const [name, value] of Object.entries({ lpattack, lpdecay, lpsustain, lprelease, pattack: controls({ penv: 1 }).controls.pattack })) assert.equal(Number(ROWS.get(name)!['Without it']), value, name);
  const [part, whole] = ROWS.get('delaysync')!['Without it']!.split('/').map(Number) as [number, number];
  assert.equal(controls({ delay: 1 }, linear, undefined, 0.5).controls.delaytime, part / whole / 0.5);
  assert.deepEqual(ducks({ duckorbit: 2 }).ducks, [{ orbit: 2, attack: Number(ROWS.get('duckattack')!['Without it']), depth: Number(ROWS.get('duckdepth')!['Without it']) }]);
  assert.deepEqual(sound({}), { sound: first(ROWS.get('s')!['Without it']!), pitch: 36, gain: Number(ROWS.get('gain')!['Without it']) });
  assert.deepEqual(sound({ note: first(ROWS.get('note')!['Without it']!) }), sound({}));
});

test('a range is as far as a control goes: at its ends it still changes, and past them it does not', () => {
  // delay and room go on to 2, twice what anyone needs. The Device itself ends roomsize (REVERB_LEAST and REVERB_MOST in firmware/reverb.c)
  const beyond = ['delay', 'room', 'roomsize'];
  let seen = 0;
  for (const [name, row] of ROWS) {
    const range = /(?:^|, )(?:(-?[\d.]+) to (-?[\d.]+)|up to ([\d.]+))$/.exec(row['Unit and range']!);
    if (!range || beyond.includes(name)) continue;
    const low = Number(range[1] ?? 0), high = Number(range[2] ?? range[3]), whole = ['orbit', 'unison'].includes(name);
    const step = whole ? 1 : (high - low) / 20;
    if (name === 'duckorbit') {
      assert.deepEqual([low, high], [0, LAST_ORBIT]);
      continue;
    }
    seen++;
    const same = (a: number, b: number) => Math.abs(gets(name, a) - gets(name, b)) <= (whole ? 0 : 1); // (a step of the number that travels)
    assert.ok(same(high + step, high), `${name} above ${high}`);
    assert.ok(!same(high - step, high), `${name} below ${high}`);
    if (['delaytime', 'delayfeedback', 'pw'].includes(name)) continue; // (at 0 there is no echo, and a negative pw is the same pulse)
    assert.ok(same(name === 'hpf' ? low / 2 : low - step, low), `${name} under ${low}`); // (an hpf of 0 is none)
    assert.ok(!same(low + step, low), `${name} over ${low}`);
  }
  assert.ok(seen > 15, `${seen} ranges`);
});

test('the names that a control takes', () => {
  for (const { words = {} } of PLAYED) for (const [name, taken] of Object.entries(words)) assert.deepEqual(names(ROWS.get(name)!['Unit and range']!), [...taken], name);
  assert.deepEqual(table(section('The four Kits')).map((row) => first(row.Kit!)), KITS);
  assert.equal(first(ROWS.get('bank')!['Without it']!), KITS[0]);
});

test('every sound that the Library plays has its row, with its other names, and no other', () => {
  const rows = table(section('Every sound'));
  const said = rows.flatMap((row) => [first(row.Sound!), ...names(row.Also!)].map((name) => [name, first(row.Sound!)]));
  assert.deepEqual(new Map(said as [string, string][]), new Map(SOUNDS));
  assert.equal(said.length, SOUNDS.size);
  assert.equal([...new Set(SOUNDS.values())].filter(isDrum).length, 11);
});

test('what is said not to play is named in the log, and nothing else is', () => {
  const rows = table(section('What the FM-1 does not play'));
  const ignored = rows.filter((row) => /plays? without|stay still|keeps its width|goes on without|go down at once|own \[distortion\]/.test(row['On the FM-1']!) && !/another sound|on a drum/.test(row['In your code']!))
    .flatMap((row) => names(row['In your code']!.replace(/`n` with `scale\(\)`.*/, '')));
  assert.ok(ignored.length > 40, `${ignored.length} names`);
  for (const name of new Set(ignored)) {
    if (name.endsWith('()') || name === 'detune') continue; // (functions of Strudel that set distorttype)
    assert.ok(!ROWS.has(name), `${name} is in both tables`);
    const value = { s: 'sawtooth', cutoff: 800, fmi: 1, distort: 1, duckorbit: 2, [key(name)]: 1 };
    const messages = [...controls(value, linear, 'fm').messages, ...ducks(value).messages].map(({ message }) => message);
    assert.ok(messages.some((message) => message.includes(`play ${name}`) || (name === 'distorttype' && message.includes('its own'))), `${name}: ${messages}`);
  }
  const drums = names(rows.find((row) => row['In your code']!.includes('on a drum'))!['In your code']!);
  for (const name of drums) assert.match(controls({ s: 'bd', [key(name)]: 1 }, linear, 'bd').messages.map(({ message }) => message).join(), new RegExp(`does not play ${name}\\b`));
  // and the limits
  const most = (name: string) => Number(new RegExp(`\`${name}\` above (\\d+)`).exec(section('What the FM-1 does not play'))![1]);
  assert.equal(controls({ s: 'supersaw', unison: 100 }, linear, 'supersaw').controls.unison, most('unison'));
  assert.equal(controls({ delay: 1, delaytime: 100 }).controls.delaytime, most('delaytime'));
});
