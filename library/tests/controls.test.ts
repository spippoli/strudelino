// SPDX-License-Identifier: AGPL-3.0-or-later
// The controls of a note's value into the Device's, by Strudel's rules, and against the shared protocol examples.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { controls } from '../src/controls.ts';
import * as protocol from '../src/protocol.ts';
import type { SoundName } from '../src/protocol.ts';

const NOTE = { note: 'a2', s: 'sawtooth' };
const played = (value: Record<string, unknown>, curve?: (x: number) => number) => controls({ ...NOTE, ...value }, curve).controls;
const said = (value: Record<string, unknown>) => controls({ ...NOTE, ...value }).messages.map((m) => m.message);

test('a note without controls sends none: the Device has the defaults', () => {
  assert.deepEqual(controls(NOTE), { controls: {}, messages: [] });
  assert.deepEqual(played({ postgain: 1 }), {});
});

// [what is set, what Strudel's getADSRValues makes of it]
const ENVELOPES: [Record<string, number>, number[]][] = [
  [{ release: 0.2 }, [0.001, 0.001, 1, 0.2]],
  [{ attack: 0.2 }, [0.2, 0.001, 1, 0.01]],
  [{ decay: 0.2 }, [0.001, 0.2, 0.001, 0.01]],
  [{ attack: 0.1, decay: 0.2 }, [0.1, 0.2, 0.001, 0.01]],
  [{ sustain: 0.5 }, [0.001, 0.001, 0.5, 0.01]],
  [{ decay: 0.2, sustain: 0 }, [0.001, 0.2, 0, 0.01]],
  [{ attack: 0, decay: 0, sustain: 1.5, release: 0 }, [0.001, 0.001, 1, 0.01]],
];
for (const [value, [attack, decay, sustain, release]] of ENVELOPES) {
  test(`${JSON.stringify(value)} drops the defaults of the others`, () => {
    assert.deepEqual(played(value), { attack, decay, sustain, release });
  });
}

test('parts of adsr() not given, which Strudel sets to undefined, are not set', () => {
  assert.deepEqual(played({ attack: 0.1, decay: 0.2, sustain: undefined, release: undefined }), {
    attack: 0.1, decay: 0.2, sustain: 0.001, release: 0.01,
  });
  assert.deepEqual(played({ attack: undefined, decay: undefined, sustain: undefined, release: undefined }), {});
});

// [what is set besides the cutoff, what Strudel's createFilter makes of it: attack, decay, sustain, release and lpenv]
const FILTER_ENVELOPES: [Record<string, number>, number[]][] = [
  [{ lpenv: 3 }, [0.005, 0.14, 0, 0.1, 3]],
  [{ lpenv: -2 }, [0.005, 0.14, 0, 0.1, -2]],
  [{ lpenv: 0 }, [0.005, 0.14, 0, 0.1, 0]],
  [{ lpdecay: 0.2 }, [0.001, 0.2, 0.001, 0.01, 1]],
  [{ lpattack: 0.2 }, [0.2, 0.001, 1, 0.01, 1]],
  [{ lpsustain: 0.5, lpenv: 2 }, [0.001, 0.001, 0.5, 0.01, 2]],
  [{ lprelease: 0.3, lpenv: 2 }, [0.001, 0.001, 1, 0.3, 2]],
  [{ lpattack: 0, lpdecay: 0, lpsustain: 1.5, lprelease: 0 }, [0.001, 0.001, 1, 0.01, 1]],
];
for (const [value, [lpattack, lpdecay, lpsustain, lprelease, lpenv]] of FILTER_ENVELOPES) {
  test(`${JSON.stringify(value)} on a low-pass is the envelope that Strudel makes`, () => {
    assert.deepEqual(played({ cutoff: 500, ...value }), { lpf: 500, lpenv, lpattack, lpdecay, lpsustain, lprelease });
  });
}

test('the low-pass goes to 20 kHz, and without a cutoff there is none', () => {
  assert.deepEqual(played({ cutoff: 500 }), { lpf: 500 });
  assert.deepEqual(played({ cutoff: 500, resonance: 8 }), { lpf: 500, lpq: 8 });
  assert.deepEqual(played({ cutoff: 22000, resonance: -3 }), { lpf: 20000, lpq: 0 });
  assert.deepEqual(controls({ ...NOTE, resonance: 8, lpenv: 3, lpattack: 0.1, lpdecay: 0.1, lpsustain: 1, lprelease: 0.1 }), {
    controls: {}, messages: [],
  });
});

test('what is not a number in lpf or lpq is named as people write it', () => {
  assert.deepEqual(controls({ ...NOTE, cutoff: 'low', resonance: 'much' }), {
    controls: {},
    messages: [
      { key: 'invalid lpf', message: 'lpf takes a number, not "low": the notes play without it.' },
      { key: 'invalid lpq', message: 'lpq takes a number, not "much": the notes play without it.' },
    ],
  });
});

test('ftype chooses the ladder by name or by number, and drive goes with it only', () => {
  const ladder = { lpf: 500, ftype: 1 };
  for (const ftype of ['ladder', '24db', 1, 2, 1.5]) assert.deepEqual(played({ cutoff: 500, ftype }), ladder, `${ftype}`);
  for (const ftype of ['12db', 0, 0.9]) assert.deepEqual(played({ cutoff: 500, ftype }), { lpf: 500 }, `${ftype}`);
  assert.deepEqual(played({ cutoff: 500, ftype: 'ladder', drive: 2 }), { ...ladder, drive: 2 });
  assert.deepEqual(played({ cutoff: 500, ftype: 'ladder', drive: -1 }), { ...ladder, drive: 0 });
  assert.deepEqual(played({ cutoff: 500, resonance: 20, lpenv: 2, ftype: '24db' }), {
    ...ladder, lpq: 20, lpenv: 2, lpattack: 0.005, lpdecay: 0.14, lpsustain: 0, lprelease: 0.1,
  });
  for (const value of [{ cutoff: 500, drive: 2 }, { cutoff: 500, ftype: '12db', drive: 2 }]) {
    assert.deepEqual(controls({ ...NOTE, ...value }), { controls: { lpf: 500 }, messages: [] }, 'as in Strudel, only the ladder has a drive');
  }
  assert.deepEqual(controls({ ...NOTE, ftype: 'ladder', drive: 2 }), { controls: {}, messages: [] }, 'without a cutoff there is no filter');
});

test('any other ftype is named, and gives the default filter', () => {
  for (const ftype of ['moog', 'Ladder', 'toString', '', 3, -1, NaN, true]) {
    assert.deepEqual(controls({ ...NOTE, cutoff: 500, ftype, drive: 2 }), {
      controls: { lpf: 500 },
      messages: [{ key: 'invalid ftype', message: `ftype takes 12db, ladder or 24db, not "${ftype}": the notes play without it.` }],
    });
  }
});

// [what is set, what Strudel's getPitchEnvelope makes of it: penv, pattack and pdecay, 0 if it ends at its top]
const PITCH_ENVELOPES: [Record<string, number>, number[]][] = [
  [{ penv: 12 }, [12, 0.2, 0]],
  [{ penv: -7 }, [-7, 0.2, 0]],
  [{ penv: 12, pdecay: 0.1 }, [12, 0.001, 0.1]],
  [{ penv: -7, pdecay: 0.1 }, [-7, 0.001, 0.1]],
  [{ penv: 12, pattack: 0.1 }, [12, 0.1, 0]],
  [{ penv: 12, pattack: 0.1, pdecay: 0.3 }, [12, 0.1, 0.3]],
  [{ penv: 12, pattack: 0, pdecay: 0 }, [12, 0.001, 0.001]],
  [{ pattack: 0.1 }, [1, 0.1, 0]],
  [{ pdecay: 0.1 }, [1, 0.001, 0.1]],
];
for (const [value, [penv, pattack, pdecay]] of PITCH_ENVELOPES) {
  test(`${JSON.stringify(value)} is the pitch envelope that Strudel makes`, () => {
    assert.deepEqual(controls({ ...NOTE, ...value }), { controls: { penv, pattack, pdecay }, messages: [] });
  });
}

test('vib and vibmod go as they are, and without a vib, or with no semitones of penv, there is nothing to send', () => {
  assert.deepEqual(played({ vib: 4 }), { vib: 4 });
  assert.deepEqual(played({ vib: 4, vibmod: 12 }), { vib: 4, vibmod: 12 });
  assert.deepEqual(played({ vib: 4, vibmod: -1 }), { vib: 4, vibmod: 1 }, 'the same, starting downwards');
  for (const value of [{ vibmod: 2 }, { vib: 0, vibmod: 2 }, { vib: -4 }, { penv: 0 }, { penv: 0, pdecay: 0.1 }]) {
    assert.deepEqual(controls({ ...NOTE, ...value }), { controls: {}, messages: [] }, JSON.stringify(value));
  }
});

test('the other controls of the pitch envelope are named, and the note plays with the rest', () => {
  assert.deepEqual(controls({ ...NOTE, penv: 12, pdecay: 0.1, pcurve: 1, panchor: 0.5, psustain: 0.5, prelease: 0.1 }), {
    controls: { penv: 12, pattack: 0.001, pdecay: 0.1 },
    messages: ['pcurve', 'panchor', 'psustain', 'prelease'].map(
      (name) => ({ key: `control ${name}`, message: `The Device does not play ${name}: the notes play without it.` })),
  });
});

test('the high-pass and the band-pass go to 20 kHz, and without a frequency there is none', () => {
  assert.deepEqual(played({ hcutoff: 500 }), { hpf: 500 });
  assert.deepEqual(played({ hcutoff: 22000, hresonance: 8 }), { hpf: 20000, hpq: 8 });
  assert.deepEqual(played({ bandf: 500 }), { bpf: 500 });
  assert.deepEqual(played({ bandf: 22000, bandq: 2.5 }), { bpf: 20000, bpq: 2.5 });
  assert.deepEqual(played({ hcutoff: 500, hresonance: -3, bandf: 900, bandq: -3 }), { hpf: 500, hpq: 0, bpf: 900, bpq: 0 });
  assert.deepEqual(controls({ ...NOTE, hresonance: 8, bandq: 8 }), { controls: {}, messages: [] });
});

test('an hpf of 0 lets everything through, as in Strudel: no filter', () => {
  for (const hcutoff of [0, -100]) assert.deepEqual(controls({ ...NOTE, hcutoff, hresonance: 8 }), { controls: {}, messages: [] });
});

test('the envelopes of the high-pass and of the band-pass are named, and the filters play without them', () => {
  const envelopes = ['hpenv', 'hpattack', 'hpdecay', 'hpsustain', 'hprelease', 'bpenv', 'bpattack', 'bpdecay', 'bpsustain', 'bprelease'];
  const { controls: sent, messages } = controls({ ...NOTE, hcutoff: 500, bandf: 900, ...Object.fromEntries(envelopes.map((name) => [name, 1])) });
  assert.deepEqual(sent, { hpf: 500, bpf: 900 });
  assert.deepEqual(messages.map((m) => m.message), envelopes.map((name) => `The Device does not play ${name}: the notes play without it.`));
});

test('what is not a number in hpf, hpq, bpf or bpq is named as people write it', () => {
  const { controls: sent, messages } = controls({ ...NOTE, hcutoff: 'a', hresonance: 'b', bandf: 'c', bandq: 'd' });
  assert.deepEqual(sent, {});
  assert.deepEqual(messages.map((m) => m.key), ['invalid hpf', 'invalid hpq', 'invalid bpf', 'invalid bpq']);
});

test('pan goes as it is, also at the centre, which in Strudel is not the same as no pan', () => {
  for (const pan of [0, 0.5, 1]) assert.deepEqual(played({ pan }), { pan });
});

test("pw is Strudel's, from -1 to 1, and drift is ours, from 0", () => {
  assert.deepEqual(played({ pw: 0.3, drift: 12 }), { pw: 0.3, drift: 12 });
  assert.deepEqual(played({ pw: 0, drift: 0 }), { pw: 0, drift: 0 }, 'a square, and a still note');
  assert.deepEqual(played({ pw: -0.3, drift: -1 }), { pw: 0.3, drift: 0 });
  assert.deepEqual(played({ pw: 2 }), { pw: 1 });
  assert.deepEqual(said({ pw: 0.3, pwrate: 2, pwsweep: 0.1 }), [
    'The Device does not play pwrate: the notes play without it.',
    'The Device does not play pwsweep: the notes play without it.',
  ]);
});

test('fuzz is ours, from 0 to 1, with the pan and the postgain of its note beside it', () => {
  assert.deepEqual(played({ fuzz: 0.5 }), { fuzz: 0.5 });
  assert.deepEqual(played({ fuzz: '.5' }), { fuzz: 0.5 }, 'as the text of a number too');
  for (const fuzz of [0, -1]) assert.deepEqual(controls({ ...NOTE, fuzz }), { controls: {}, messages: [] }, 'none');
  assert.deepEqual(played({ fuzz: 3 }), { fuzz: 1 });
  assert.deepEqual(played({ fuzz: 1, pan: 0.2, postgain: 0.5, distort: 1 }), { fuzz: 1, pan: 0.2, postgain: 0.5, distort: 1 });
  assert.deepEqual(controls({ ...NOTE, fuzz: 'a lot' }), {
    controls: {},
    messages: [{ key: 'invalid fuzz', message: 'fuzz takes a number, not "a lot": the notes play without it.' }],
  });
});

const supersaw = (value: Record<string, unknown>) => controls({ note: 'a2', s: 'supersaw', ...value }, undefined, 'supersaw');

test('distort and shape are sent from 0, with the volume after them after the gain curve and within Strudel\'s limits', () => {
  assert.deepEqual(played({ distort: 2 }), { distort: 2 });
  assert.deepEqual(played({ distort: 0 }), { distort: 0 }, 'not the same as none');
  assert.deepEqual(played({ distort: -1, distortvol: 0.5 }), { distort: 0, distortvol: 0.5 });
  assert.deepEqual(played({ shape: 0.5 }), { shape: 0.5 });
  assert.deepEqual(played({ shape: -0.5 }), { shape: 0 });
  assert.deepEqual(played({ shape: 1 }), { shape: 0.999 });
  for (const [distortvol, sent] of [[1, undefined], [3, undefined], [0.4, 0.4], [0, 0.001], [-1, 0.001]] as const) {
    assert.deepEqual(played({ distort: 1, distortvol }), { distort: 1, ...(sent !== undefined && { distortvol: sent }) }, `${distortvol}`);
  }
  assert.deepEqual(played({ distort: 1, distortvol: 0.5 }, (x) => x * x), { distort: 1, distortvol: 0.25 });
  assert.deepEqual(played({ distort: 1 }, (x) => x / 2), { postgain: 0.5, distort: 1, distortvol: 0.5 }, 'on its default too');
  assert.deepEqual(controls({ ...NOTE, distortvol: 0.5, shapevol: 0.5, distorttype: 'fold' }), { controls: {}, messages: [] }, 'alone they do nothing');
});

test('the volume of shape is sent as distortvol, or as less drive when a distort comes after it', () => {
  assert.deepEqual(played({ shape: 0.5, shapevol: 0.8 }), { shape: 0.5, distortvol: 0.8 });
  assert.deepEqual(played({ shape: 0.5, shapevol: 0.5, distortvol: 0.2 }, (x) => x * x), { shape: 0.5, distortvol: 0.25 });
  // shape 0.5 is a drive of 3, and half of it is that of shape 0.2
  const both = played({ shape: 0.5, shapevol: 0.5, distort: 2, distortvol: 0.7 });
  assert.ok(Math.abs(both.shape! - 0.2) < 1e-9);
  assert.deepEqual({ ...both, shape: 0 }, { distort: 2, distortvol: 0.7, shape: 0 });
  assert.equal(played({ shape: 0.5, shapevol: 0.1, distort: 2 }).shape, 0, 'never less than no drive');
});

test("any distort shape but Strudel's default plays with ours, with a message", () => {
  for (const distorttype of [undefined, 'scurve', 0]) {
    assert.deepEqual(controls({ ...NOTE, distort: 2, distorttype }), { controls: { distort: 2 }, messages: [] }, `${distorttype}`);
  }
  for (const distorttype of ['soft', 'hard', 'cubic', 'diode', 'asym', 'fold', 'sinefold', 'chebyshev', 3, 'other']) {
    assert.deepEqual(controls({ ...NOTE, distort: 2, distortvol: 0.5, distorttype }), {
      controls: { distort: 2, distortvol: 0.5 },
      messages: [{ key: 'other distorttype', message: `The Device has one distort shape, its own: notes with the shape "${distorttype}" play with that one.` }],
    });
  }
});

test('the orbit of a note goes with it, on drums too, unless it is the first: only a number that a duck record can name', () => {
  const orbit = (value: unknown, sound: SoundName = 'sawtooth') => controls({ ...NOTE, orbit: value }, undefined, sound).controls;
  assert.deepEqual([1, 2, '3', 0, 500, -1, 2.4].map((n) => orbit(n)), [{}, { orbit: 2 }, { orbit: 3 }, { orbit: 0 }, { orbit: 127 }, { orbit: 0 }, { orbit: 2 }]);
  assert.deepEqual(orbit(2, 'bd'), { orbit: 2 });
});

test("unison, detune and spread are Strudel's, within what it takes, and without them the Device has the defaults", () => {
  assert.deepEqual(supersaw({}), { controls: {}, messages: [] });
  assert.deepEqual(supersaw({ unison: 3, detune: 0.4, spread: 0.2 }), { controls: { unison: 3, detune: 0.4, spread: 0.2 }, messages: [] });
  assert.deepEqual(supersaw({ unison: 0, detune: -1, spread: 2 }).controls, { unison: 1, detune: 0, spread: 1 });
  assert.deepEqual(supersaw({ unison: 2.5, spread: -1 }).controls, { unison: 3, spread: 0 });
});

test('a unison above the most the Device plays becomes it, with a message', () => {
  assert.deepEqual(supersaw({ unison: 7 }), { controls: { unison: 7 }, messages: [] });
  for (const unison of [8, 7.5, '100']) {
    assert.deepEqual(supersaw({ unison }), {
      controls: { unison: 7 },
      messages: [{ key: 'most unison', message: 'The Device plays at most 7 oscillators: notes with a higher unison play with 7.' }],
    });
  }
});

test('on any other sound unison, detune and spread are named and not sent', () => {
  const { controls: sent, messages } = controls({ ...NOTE, unison: 9, detune: 0.3, spread: 1, pan: 0.2 }, undefined, 'sawtooth');
  assert.deepEqual(sent, { pan: 0.2 });
  assert.deepEqual(messages.map((m) => m.message), ['unison', 'detune', 'spread'].map(
    (name) => `The Device plays ${name} on supersaw only: the notes of other sounds play without it.`));
});

test('the gain curve acts on postgain, also on its default, and never below 0', () => {
  assert.deepEqual(played({ postgain: 0.5 }, (x) => x * x), { postgain: 0.25 });
  assert.deepEqual(played({}, (x) => x / 2), { postgain: 0.5 });
  assert.deepEqual(played({ postgain: -1 }), { postgain: 0 });
});

test('the text of a number is a number, as in Strudel, and anything else is named and left out', () => {
  assert.deepEqual(played({ pan: '.25' }), { pan: 0.25 });
  assert.deepEqual(controls({ ...NOTE, pan: 'left', release: 0.5 }), {
    controls: { attack: 0.001, decay: 0.001, sustain: 1, release: 0.5 },
    messages: [{ key: 'invalid pan', message: 'pan takes a number, not "left": the notes play without it.' }],
  });
});

test('controls that the Device does not play are named as people write them', () => {
  assert.deepEqual(said({ roomlp: 900, vowel: 'a', hpenv: 2, phaserrate: 1, n: 3 }), [
    'The Device does not play roomlp: the notes play without it.',
    'The Device does not play vowel: the notes play without it.',
    'The Device does not play hpenv: the notes play without it.',
    'The Device does not play phaser: the notes play without it.',
    'The Device does not play n: the notes play without it.',
  ]);
});

test('what is not a control of the sound gives no message', () => {
  assert.deepEqual(said({
    freq: 110, octave: 1, gain: 1, velocity: 0.5, clip: 0.5, duration: 1, bank: 'tr909', cps: 1, n: 0, analyze: 1,
    color: 'red', label: 'bass', activeLabel: 'b', id: 3, midichan: 2, ccn: 1, ccv: 0.5, chord: 'Am', _slices: 4, cutoff: undefined,
  }), []);
});

test('every control of the protocol is played, and says nothing', () => {
  // Strudel's names for the protocol's controls, where they differ; kit is bank
  const strudels: Record<string, string> = { lpf: 'cutoff', lpq: 'resonance', hpf: 'hcutoff', hpq: 'hresonance', bpf: 'bandf', bpq: 'bandq', fm: 'fmi' };
  for (const name of Object.keys(protocol.CONTROLS)) {
    const note = name === 'kit' ? { bank: 'techno' } : { s: name.startsWith('fm') ? 'sine' : 'supersaw', [strudels[name] ?? name]: 1 };
    assert.deepEqual(controls(note, undefined, name.startsWith('fm') ? 'fm' : 'supersaw').messages, [], name);
  }
});

test('a send to the delay goes with its time in seconds: from the tempo, unless delaytime gives it', () => {
  const sent = (value: Record<string, unknown>, cps?: number) => controls({ ...NOTE, ...value }, undefined, 'sawtooth', cps).controls;
  assert.deepEqual(sent({ delay: 0.5 }), { delay: 0.5, delaytime: 0.375 });
  assert.deepEqual(sent({ delay: 0.5 }, 1), { delay: 0.5, delaytime: 0.1875 });
  assert.deepEqual(sent({ delay: 0.5, delaysync: 1 / 8 }, 0.5), { delay: 0.5, delaytime: 0.25 });
  assert.deepEqual(sent({ delay: 0.5, delaytime: 0.2, delaysync: 1 / 8 }, 3), { delay: 0.5, delaytime: 0.2 });
  assert.deepEqual(sent({ delay: 0.5, delaytime: 0.2, delayfeedback: 1.5 }), { delay: 0.5, delaytime: 0.2, delayfeedback: 0.98 });
  assert.deepEqual(controls({ ...NOTE, delay: 0.5, delaytime: 0.2 }, (x) => x * x).controls, { delay: 0.25, delaytime: 0.2 });
});

test('without a send, or with a time or a feedback of 0, there is no delay, as in Strudel', () => {
  for (const value of [{ delaytime: 0.2 }, { delay: 0, delaytime: 0.2 }, { delay: 0.5, delaytime: 0 }, { delay: 0.5, delayfeedback: 0 }, { delay: -1 }]) {
    assert.deepEqual(controls({ ...NOTE, ...value }), { controls: {}, messages: [] }, JSON.stringify(value));
  }
});

test('a delay of more than a second plays as 1, with a message', () => {
  const messages = [{ key: 'longest delay', message: "The Device's delay is at most 1 second long: a longer delaytime plays as 1." }];
  assert.deepEqual(controls({ ...NOTE, delay: 0.5, delaytime: 1.5 }), { controls: { delay: 0.5, delaytime: 1 }, messages });
  assert.deepEqual(controls({ ...NOTE, delay: 0.5 }, undefined, 'sawtooth', 0.1), { controls: { delay: 0.5, delaytime: 1 }, messages });
});

test('fm goes with its envelope, completed by Strudel\'s rule, and nothing else without fm', () => {
  const sent = (value: Record<string, unknown>) => controls({ note: 'a2', s: 'sine', ...value }, undefined, 'fm');
  assert.deepEqual(sent({ fmi: 4 }), { controls: { fm: 4 }, messages: [] });
  assert.deepEqual(sent({ fmi: -4, fmh: 2 }).controls, { fm: 4, fmh: 2 });
  assert.deepEqual(sent({ fmi: 4, fmenv: 'lin' }).controls, { fm: 4 });
  assert.deepEqual(sent({ fmi: 4, fmdecay: 0.1 }).controls, { fm: 4, fmattack: 0.001, fmdecay: 0.1, fmsustain: 0.001 });
  assert.deepEqual(sent({ fmi: 4, fmattack: 0.1, fmenv: 'lin' }).controls, { fm: 4, fmenv: 1, fmattack: 0.1, fmdecay: 0.001, fmsustain: 1 });
  assert.deepEqual(sent({ fmh: 2, fmdecay: 1 }), { controls: {}, messages: [] });
  assert.deepEqual(sent({ fmi: 4, fmenv: 'log', fmwave: 'square' }).messages.map((m) => m.message), [
    'fmenv takes exp or lin, not "log": the notes play without it.', 'The Device does not play fmwave: the notes play without it.']);
});

test('fm on another sound plays with a sine, and on a noise not at all, with a message', () => {
  const said = (value: Record<string, unknown>, sound: SoundName) => controls({ note: 'a2', fmi: 4, ...value }, undefined, sound);
  assert.deepEqual(said({ s: 'saw' }, 'fm').messages.map((m) => m.message), ['The Device plays fm with sines: notes with fm and another sound, as "saw", play with a sine.']);
  assert.match(said({}, 'fm').messages[0]!.message, /as "triangle"/);
  assert.deepEqual(said({ s: 'sin' }, 'fm').messages, []);
  assert.deepEqual(said({ s: 'white' }, 'white'),
    { controls: {}, messages: [{ key: 'no fm', message: 'The Device does not play fm on noises: those notes play without it.' }] });
});

test('a drum has its own envelope, level and pan, and names what it does not play', () => {
  const drum = (value: Record<string, unknown>) => controls({ s: 'bd', ...value }, undefined, 'bd');
  const messages = (value: Record<string, unknown>) => drum(value).messages.map((m) => m.message);
  assert.deepEqual(drum({ postgain: 0.5, pan: 0.2, decay: 0.1, gain: 1, velocity: 0.5, clip: 1, bank: 'techno', n: 0 }),
    { controls: { postgain: 0.5, pan: 0.2, decay: 0.1 }, messages: [] });
  assert.deepEqual(drum({ decay: 0 }).controls, { decay: 0.001 });
  assert.deepEqual(messages({ note: 'c4', octave: 1, speed: 2, n: 3 }), [
    'The Device does not play note on drums: the hits play without it.',
    'The Device does not play octave on drums: the hits play without it.',
    'The Device does not play speed: the notes play without it.',
    'The Device does not play n: the notes play without it.',
  ]);
  assert.deepEqual(drum({ attack: 0.1, cutoff: 500, fmi: 3, fuzz: 0.5, unison: 3 }).controls, {});
  assert.deepEqual(messages({ attack: 0.1, cutoff: 500, bandf: 300, hresonance: 5, fmi: 3, unison: 3 }),
    ['attack', 'lpf', 'hpq', 'bpf', 'unison', 'fm'].map((name) => `The Device does not play ${name} on drums: the hits play without it.`));
  assert.deepEqual(messages({ fuzz: 0.5 }), ['The Device does not play fuzz on drums: the hits play without it. Use distort, which each hit has for itself.']);
  assert.deepEqual(drum({ hcutoff: 300, distort: 2, distortvol: 0.5, delay: 0.5, delaytime: 0.2, room: 0.3 }),
    { controls: { hpf: 300, distort: 2, distortvol: 0.5, delay: 0.5, delaytime: 0.2, room: 0.3 }, messages: [] });
  assert.deepEqual(messages({ bank: 'RolandTR909' }), ['The Device has no Kit "RolandTR909": its drums play with techno.']);
  for (const [bank, kit] of [['Techno', {}], ['trance', { kit: 1 }], ['Garage', { kit: 2 }], ['punk', { kit: 3 }]] as const) {
    assert.deepEqual(drum({ bank }), { controls: kit, messages: [] });
  }
});

test('a send to the reverb goes with its size, unless it is 2, and the gain curve does not touch it', () => {
  const sent = (value: Record<string, unknown>) => controls({ ...NOTE, ...value }, (x) => x * x);
  assert.deepEqual(sent({ room: 0.5 }), { controls: { room: 0.5 }, messages: [] });
  assert.deepEqual(sent({ room: 0.5, size: 4 }).controls, { room: 0.5, roomsize: 4 });
  assert.deepEqual(sent({ room: 0.5, roomsize: 2 }).controls, { room: 0.5 });
  assert.deepEqual(sent({ room: 0, roomsize: 4 }), { controls: {}, messages: [] });
  assert.deepEqual(sent({ roomsize: 4 }), { controls: {}, messages: [] });
});

// The values a pattern gives, and the example of protocol/examples.json that they become.
const DRUMS = 'a distorted kick, a hat through the high-pass, a clap into the delay and the reverb';
const EXAMPLES: [string, Record<string, unknown>, number?][] = [
  [DRUMS, { distort: 2, distortvol: 0.5 }],
  [DRUMS, { hcutoff: 6000, shape: 0.5 }, 1],
  [DRUMS, { bank: 'trance', delay: 0.5, delaytime: 0.375, delayfeedback: 0.25, room: 0.25, size: 4 }, 2],
  ['a slow start to the left, as attack, release and pan of a pattern give it', { attack: 0.1, release: 0.3, pan: 0.2 }],
  ['postgain, and pan at the centre, which is not the same as no pan', { postgain: 0.5, pan: 0.5 }],
  ['a supersaw with its oscillator controls and drift; pulse width', { unison: 7, detune: 0.3, spread: 0.8, drift: 10 }],
  ['a pulse with its width and no drift, a triangle with more drift', { pw: 0.25, drift: 0 }],
  ['the default low-pass alone, at 20 kHz, its highest cutoff', { cutoff: 22000 }],
  ['the default low-pass with resonance and an envelope, as lpf, lpq and lpenv of a pattern give it', { cutoff: 800, resonance: 8, lpenv: 3 }],
  ['a filter envelope that runs backwards', { cutoff: 300, lpenv: -2.5, lpattack: 0.1 }],
  ['an acid note: lpenv 9 is sent as 8 octaves, the most, and both reach 20 kHz from 100 Hz',
    { cutoff: 100, lpenv: 9, lpsustain: 0.2, lpdecay: 0.12, resonance: 2 }],
  ['the low-pass with its envelope, the 24 dB ladder and its drive', { cutoff: 300, resonance: 8, lpenv: 4, ftype: 'ladder', drive: 2 }],
  ['the 24 dB ladder at its default drive, which is not sent', { cutoff: 600, resonance: 20, ftype: '24db' }],
  ['a pitch envelope alone: it rises to the note from below, and its pdecay is 0', { penv: 12 }],
  ['a stab that slides: with pdecay the pitch starts at the note, goes to penv in 1 ms and comes back', { penv: -7, pdecay: 0.1 }],
  ['a vibrato at its default depth, which is not sent', { vib: 4 }],
  ['a ladder with the least drive: a negative one is sent as 0', { cutoff: 1200, ftype: 'ladder', drive: -1 }],
  ['the high-pass alone, at its default resonance, which is not sent', { hcutoff: 500 }],
  ['the high-pass with resonance, as hpf("2000:12") of a pattern gives it', { hcutoff: 2000, hresonance: 12 }],
  ['the band-pass at 20 kHz, its highest frequency', { bandf: 22000, bandq: 0.5 }],
  ['the three filters on one note', { cutoff: 3000, resonance: 4, hcutoff: 200, bandf: 1000, bandq: 2.5 }],
  ['distort with its volume, as distort("2:.5") of a pattern gives them', { distort: 2, distortvol: 0.5 }],
  ['distort 0, which is not the same as no distort: a negative one is sent as 0', { distort: -1 }],
  ['shape alone, whose own volume travels as distortvol', { shape: 0.5, shapevol: 0.8 }],
  ['the bass line of the spec: lpf from a slider, fuzz on the Part, two notes', { cutoff: 800, fuzz: 0.5 }],
  ['a fuzz, which has the pan and the postgain of its latest note', { postgain: 0.5, pan: 0.25, fuzz: 0.8 }],
  ['a note into the delay, as delay("0.4:0.3:0.6") of a pattern gives it', { delay: 0.4, delaytime: 0.3, delayfeedback: 0.6 }],
  ['an FM note with its envelope, distort and shape', { fmi: 2, fmh: 1.5, fmenv: 'lin', fmattack: 0.01, fmdecay: 0.2, fmsustain: 0.3, distort: 1.5, distortvol: 0.8, shape: 0.3 }],
  ['a note into the reverb, as room("0.5:4") of a pattern gives it', { room: 0.5, size: 4 }],
  ['a fuzz whose Part goes into the delay, with 3/16 of a cycle of 2 s', { fuzz: 0.5, delay: 0.25 }],
];
const { examples } = JSON.parse(readFileSync(new URL('../../protocol/examples.json', import.meta.url), 'utf8'));
for (const [name, value, record = 0] of EXAMPLES) {
  test(`${JSON.stringify(value)} becomes the shared example: ${name}`, () => {
    const example = examples.find((e: { name: string }) => e.name === name);
    assert.ok(example, 'the example exists');
    const { sound, controls: want } = example.meaning.records[record];
    // (in the numbers that travel: a kind has its limits)
    const sent = (c: Record<string, number>) => Object.fromEntries(
      Object.entries(c).map(([name, v]) => [name, protocol.KINDS[protocol.CONTROLS[name]!.kind](v)]));
    assert.deepEqual(sent(controls(value, undefined, sound).controls), sent(want));
  });
}
