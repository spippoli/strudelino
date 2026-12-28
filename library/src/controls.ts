// SPDX-License-Identifier: AGPL-3.0-or-later
// The controls of a note's value, as Strudel's patterns give them, into the ones the Device plays, in the units of
// protocol/protocol.md (section 8): Strudel's rules for level, pan and envelope (superdough.mjs and getADSRValues in
// helpers.mjs, superdough). Aliases and colon forms need nothing here: Strudel has turned them into these names.
// To play one more control: a rule in PLAYED, and a row on the Reference page (site/pages/reference.md).

import { DUCKING, LAST_ORBIT } from './ducks.ts';
import { LONGEST, SYNC } from './effects.ts';
import { isDrum } from './notes.ts';
import type { SoundName } from './protocol.ts';

/** Strudel's gain curve, which setGainCurve() sets: it is applied to each level on its own. */
export type Curve = (level: number) => number;
export const linear: Curve = (level) => level;

/** The controls that Strudel does not have: load() registers them. */
export const OURS = ['drift', 'fuzz'] as const;

const HIGHEST_CUTOFF = 20000; // Hz: Strudel's, for a filter and for the top of its envelope

export interface Rule {
  /** the names in a note's value */
  from: readonly string[];
  /**
   * Their numbers, undefined for those not set, into the Device's controls. undefined: the defaults, nothing to send. fed: whether
   * a slider feeds that name, so that a knob can move it while the note sounds: it is then sent also at its default, or at 0.
   */
  to(values: (number | undefined)[], curve: Curve, cps: number, fed: (name: string) => boolean): Record<string, number> | undefined;
  /** The drums have these controls too, or only they. A rule without it is for the other sounds: on a drum they are named, and not sent. */
  drums?: 'too' | 'only';
  /** the one sound that has them: on another, they are named and not sent */
  only?: SoundName;
  /** the names that a control takes, in the order of Strudel's numbers for them, which it takes too */
  words?: Readonly<Record<string, readonly string[]>>;
  /** a control that chooses a kind of `of`, and the values that the Device plays as they are: any other is named, if `of` is set */
  kind?: { name: string; of: string; played: readonly unknown[] };
  /** the most the Device plays: a higher number is named, and becomes this one */
  most?: { value: number; of: string };
}

/** The most sawtooths of one supersaw, as protocol.md says. */
const SAWS = 7;

/** Strudel's filter types. Its 24db is two filters of 12: here it is the ladder too. */
const FILTERS = ['12db', 'ladder', '24db'] as const;

/** Strudel's limits for the volume after a distortion (worklets.mjs). */
const volume = (level: number) => Math.min(1, Math.max(0.001, level));

export const PLAYED: readonly Rule[] = [
  {
    from: ['postgain'],
    to: ([postgain = 1], curve, _cps, fed) => {
      const level = Math.max(0, curve(postgain));
      return level === 1 && !fed('postgain') ? undefined : { postgain: level };
    },
    drums: 'too',
  },
  {
    from: ['pan'], // (0.5 too: the centre is 3 dB below no pan)
    to: ([pan]) => (pan === undefined ? undefined : { pan }),
    drums: 'too',
  },
  {
    from: ['orbit'], // (it only says what turns the note down: ducks.ts. Strudel's default is 1)
    to: ([orbit = 1]) => (orbit === 1 ? undefined : { orbit: Math.min(LAST_ORBIT, Math.max(0, Math.round(orbit))) }),
    drums: 'too',
  },
  {
    from: ['decay'], // (a sample's envelope in Strudel, with a sustain of 0.001 when there is a decay)
    to: ([decay]) => (decay === undefined ? undefined : { decay: Math.max(decay, 0.001) }),
    drums: 'only',
  },
  {
    from: ['attack', 'decay', 'sustain', 'release'],
    to: (values) => {
      const envelope = adsr(values);
      return envelope && { attack: envelope[0], decay: envelope[1], sustain: envelope[2], release: envelope[3] };
    },
  },
  {
    // (createFilter in helpers.mjs, and getFilterType in superdough.mjs)
    from: ['cutoff', 'resonance', 'ftype', 'drive', 'lpenv', 'lpattack', 'lpdecay', 'lpsustain', 'lprelease'],
    to: ([cutoff, resonance, ftype, drive, lpenv, ...envelope]) => {
      if (cutoff === undefined) return undefined; // the others alone do nothing
      const filter = { lpf: Math.min(cutoff, HIGHEST_CUTOFF), ...(resonance !== undefined && { lpq: Math.max(0, resonance) }) };
      const ladder = ftype ? { ftype: 1, ...(drive !== undefined && { drive: Math.max(0, drive) }) } : {}; // (only it has a drive)
      const values = adsr(envelope);
      if (lpenv === undefined && !values) return { ...filter, ...ladder };
      const [lpattack, lpdecay, lpsustain, lprelease] = values ?? [0.005, 0.14, 0, 0.1];
      return { ...filter, lpenv: lpenv ?? 1, lpattack, lpdecay, lpsustain, lprelease, ...ladder };
    },
    words: { ftype: FILTERS },
  },
  {
    // (their envelopes are not played, and with ftype 24db Strudel doubles these two filters too: here they stay single)
    from: ['hcutoff', 'hresonance'],
    to: ([hcutoff, hresonance], _curve, _cps, fed) => {
      if (hcutoff === undefined || (hcutoff <= 0 && !fed('hcutoff'))) return undefined; // (at 0 it lets everything through)
      return { hpf: Math.min(hcutoff, HIGHEST_CUTOFF), ...(hresonance !== undefined && { hpq: Math.max(0, hresonance) }) };
    },
  },
  {
    from: ['hcutoff'], // (a drum's has no resonance of its own)
    to: ([hcutoff], _curve, _cps, fed) => (hcutoff !== undefined && (hcutoff > 0 || fed('hcutoff')) ? { hpf: Math.min(hcutoff, HIGHEST_CUTOFF) } : undefined),
    drums: 'only',
  },
  {
    from: ['bandf', 'bandq'],
    to: ([bandf, bandq]) => {
      if (bandf === undefined) return undefined;
      return { bpf: Math.min(bandf, HIGHEST_CUTOFF), ...(bandq !== undefined && { bpq: Math.max(0, bandq) }) };
    },
  },
  {
    // (getPitchEnvelope in helpers.mjs: without a decay it ends at its top, the note's pitch, which a pdecay of 0 says)
    from: ['penv', 'pattack', 'pdecay'],
    to: ([penv, pattack, pdecay], _curve, _cps, fed) => {
      const alone = pattack === undefined && pdecay === undefined;
      if (!(penv ?? !alone) && !fed('penv')) return undefined; // (0 semitones too)
      if (alone) return { penv: penv!, pattack: 0.2, pdecay: 0 };
      return { penv: penv ?? 1, pattack: Math.max(pattack ?? 0, 0.001), pdecay: pdecay === undefined ? 0 : Math.max(pdecay, 0.001) };
    },
  },
  {
    from: ['vib', 'vibmod'], // (a negative vibmod is the same vibrato, starting downwards)
    to: ([vib = 0, vibmod], _curve, _cps, fed) => (vib > 0 || fed('vib') ? { vib: Math.max(0, vib), ...(vibmod !== undefined && { vibmod: Math.abs(vibmod) }) } : undefined),
  },
  {
    // (shape comes first, then distort: superdough.mjs, and the two curves in worklets.mjs and helpers.mjs)
    from: ['distort', 'distortvol', 'shape', 'shapevol', 'distorttype'],
    to: ([distort, distortvol = 1, shape, shapevol = 1], curve, _cps, fed) => {
      if (distort === undefined && shape === undefined) return undefined; // the others alone do nothing
      const after = volume(curve(distort === undefined ? shapevol : distortvol));
      const sent: Record<string, number> = after === 1 && !fed('distortvol') && !fed('shapevol') ? {} : { distortvol: after };
      if (distort !== undefined) sent.distort = Math.max(0, distort);
      if (shape !== undefined) {
        sent.shape = Math.min(0.999, Math.max(0, shape));
        const between = distort === undefined ? 1 : volume(curve(shapevol)); // (it only changes how hard distort is driven)
        if (between !== 1) {
          const drive = Math.max(1, (between * (1 + sent.shape)) / (1 - sent.shape));
          sent.shape = (drive - 1) / (drive + 1);
        }
      }
      return sent;
    },
    kind: { name: 'distorttype', of: 'distort', played: ['scurve', 0] },
    drums: 'too',
  },
  {
    from: ['pw'], // (Strudel's goes from -1 to 1, and the pulse of a negative one is the other upside down: it sounds the same)
    to: ([pw]) => (pw === undefined ? undefined : { pw: Math.min(1, Math.abs(pw)) }),
  },
  {
    from: ['unison'], // (Strudel plays a part of a sawtooth more as a whole one)
    to: ([unison]) => (unison === undefined ? undefined : { unison: Math.max(1, Math.ceil(unison)) }),
    only: 'supersaw',
    most: { value: SAWS, of: 'oscillators' },
  },
  {
    from: ['detune'], // (its alias det is this name already)
    to: ([detune]) => (detune === undefined ? undefined : { detune: Math.max(0, detune) }),
    only: 'supersaw',
  },
  {
    from: ['spread'],
    to: ([spread]) => (spread === undefined ? undefined : { spread: Math.min(1, Math.max(0, spread)) }),
    only: 'supersaw',
  },
  {
    // (applyFM in helpers.mjs. A negative fm is the same sine the other way round)
    from: ['fmi', 'fmh', 'fmenv', 'fmattack', 'fmdecay', 'fmsustain'],
    to: ([fmi = 0, fmh = 1, fmenv, ...envelope], _curve, _cps, fed) => {
      if (!fmi && !fed('fmi')) return undefined; // the others alone do nothing
      const values = adsr(envelope);
      return {
        fm: Math.abs(fmi), ...((fmh !== 1 || fed('fmh')) && { fmh: Math.abs(fmh) }),
        ...(values && { ...(fmenv && { fmenv: 1 }), fmattack: values[0], fmdecay: values[1], fmsustain: Math.max(0, values[2]) }),
      };
    },
    words: { fmenv: ['exp', 'lin'] },
  },
  {
    from: ['drift'], // ours: see OURS
    to: ([drift]) => (drift === undefined ? undefined : { drift: Math.max(0, drift) }),
  },
  {
    from: ['fuzz'], // ours too: 0 is none
    to: ([fuzz = 0], _curve, _cps, fed) => (fuzz > 0 || fed('fuzz') ? { fuzz: Math.min(1, Math.max(0, fuzz)) } : undefined),
  },
  {
    // (superdough.mjs: without a time or a feedback above 0 there is no delay at all, and the curve is applied to the send)
    from: ['delay', 'delaytime', 'delaysync', 'delayfeedback'],
    to: ([delay = 0, delaytime, delaysync = SYNC, delayfeedback = 0.5], curve, cps, fed) => {
      const send = Math.max(0, curve(delay));
      const seconds = delaytime ?? delaysync / cps;
      if (!((send > 0 || fed('delay')) && seconds > 0 && delayfeedback > 0)) return undefined;
      return { delay: send, delaytime: seconds, ...((delayfeedback !== 0.5 || fed('delayfeedback')) && { delayfeedback: Math.min(0.98, delayfeedback) }) };
    },
    drums: 'too',
  },
  {
    from: ['room', 'roomsize', 'size'], // (Strudel's room("a:b") sets size. Its gain curve does not touch the send)
    to: ([room = 0, roomsize, size], _curve, _cps, fed) => {
      const seconds = roomsize ?? size ?? 2;
      if (!(room > 0) && !fed('room')) return undefined;
      return { room: Math.max(0, room), ...((seconds !== 2 || fed('roomsize') || fed('size')) && { roomsize: seconds }) };
    },
    drums: 'too',
  },
];

/**
 * An envelope as Strudel completes it: setting one of the four drops the defaults of the others. undefined: none is
 * set, and the defaults hold.
 */
function adsr([attack, decay, sustain, release]: (number | undefined)[]): [number, number, number, number] | undefined {
  if ([attack, decay, sustain, release].every((v) => v === undefined)) return undefined;
  const held = sustain ?? (decay === undefined ? 1 : 0.001);
  return [Math.max(attack ?? 0, 0.001), Math.max(decay ?? 0, 0.001), Math.min(held, 1), Math.max(release ?? 0, 0.01)];
}

/** 'cutoff:lpf pan': Strudel's name in a note's value, and the one people write if it is another. */
const names = (list: string) => new Map(list.split(/\s+/).map((entry) => {
  const [key, name = key] = entry.split(':');
  return [key!, name!];
}));

/** Other controls whose name in a note's value is not the one people write: played, or never. */
export const RENAMED = names('fmi:fm cutoff:lpf resonance:lpq hcutoff:hpf hresonance:hpq bandf:bpf bandq:bpq phaserrate:phaser');

/**
 * What a knob moves while a note sounds, by its name in the note's value: the Device's control that it is (protocol/protocol.md, section 7).
 * The others wait for the next note.
 */
export const MOVED: Readonly<Record<string, string>> = Object.fromEntries(names(
  'gain velocity postgain pan cutoff:lpf resonance:lpq lpenv drive hcutoff:hpf hresonance:hpq bandf:bpf bandq:bpq ' +
    'penv vib vibmod detune spread pw drift fmi:fm fmh distort distortvol shape shapevol:distortvol fuzz delay room ' +
    'delaytime delaysync:delaytime delayfeedback roomsize size:roomsize',
));
/** Names that do nothing in a note that has another one, and one that does nothing without another. */
const INSTEAD: Readonly<Record<string, string>> = { shapevol: 'distort', delaysync: 'delaytime', size: 'roomsize' };
const NEEDS: Readonly<Record<string, string>> = { distortvol: 'distort' };
/** The Device's control that this name is in this note. undefined: a knob does not move it there. */
export function movedBy(key: string, value: Record<string, unknown>): string | undefined {
  const instead = INSTEAD[key], needs = NEEDS[key];
  return (instead && value[instead] != null) || (needs && value[needs] == null) ? undefined : MOVED[key];
}

/**
 * What a note's value holds besides controls of its sound: what the rest of the Library reads (note, s, gain, clip, duckorbit...),
 * where the browser sends the sound, how notes are chosen and drawn, and what is for MIDI and OSC.
 */
const NOT_SOUND = new Set(
  ('s note freq octave gain velocity clip duration bank cps ' +
    'channels channel bus analyze fft color label activeLabel markcss id uid value val ' +
    'chord dictionary anchor offset octaves mode degree mtranspose ctranspose harmonic stepsPerOctave ' +
    'midichan midimap midiport midicmd midibend miditouch polyTouch ccn ccv ctlNum nrpnn nrpv progNum sysexid sysexdata ' +
    'oschost oscport songPtr hours minutes seconds frames frameRate').split(' ').concat(DUCKING),
);

/** A message for Strudel's log, once for each key at each evaluation. */
export interface Message {
  key: string;
  message: string;
}

/** A number, or the text of one: Strudel takes both. undefined: not set. NaN: something else. */
function number(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  return typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
}

/** The place of a name among those a control takes, from the name or, as in Strudel, from its number. NaN: neither. */
function word(value: unknown, words: readonly string[]): number | undefined {
  const at = words.indexOf(value as string);
  const v = at >= 0 ? at : number(value);
  return v === undefined ? v : words[Math.floor(v)] === undefined ? NaN : Math.floor(v);
}

const list = (words: readonly string[]) => `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`;

const RULED = new Set(PLAYED.flatMap((rule) => rule.from));
const ON_DRUMS = PLAYED.filter((rule) => rule.drums);
const ON_NOTES = PLAYED.filter((rule) => rule.drums !== 'only');

/** The Kits, the sets of drum sounds that `bank` chooses, in the order of their numbers. */
export const KITS = ['techno', 'trance', 'garage', 'punk'];
/** What a drum has not, although other sounds do and the rest of the Library reads it. */
const PITCH = ['note', 'freq', 'octave'];

/**
 * The Device's controls of a note of this sound besides its gain, and what to say of those it does not play. The note
 * plays anyway. cps: the cycles a second when it plays. fed: the names that a knob can move while it sounds.
 */
export function controls(value: Record<string, unknown>, curve: Curve = linear, sound?: SoundName, cps = 0.5, fed: { has(name: string): boolean } = new Set()) {
  const messages: Message[] = [];
  const read = (name: string, { only, most, words, kind }: Rule) => {
    if (name === kind?.name) {
      const chosen = value[name] ?? kind.played[0];
      if (number(value[kind.of]) !== undefined && !kind.played.includes(chosen)) {
        messages.push({ key: `other ${name}`, message: `The Device has one ${kind.of} shape, its own: notes with the shape "${String(chosen)}" play with that one.` });
      }
      return undefined;
    }
    const taken = words?.[name];
    const v = taken ? word(value[name], taken) : number(value[name]);
    const written = RENAMED.get(name) ?? name;
    if (v === undefined) return v;
    if (name === 'fmi' && v && sound && sound !== 'fm') {
      messages.push({ key: 'no fm', message: 'The Device does not play fm on noises: those notes play without it.' });
      return undefined;
    }
    if (only && only !== sound) {
      messages.push({ key: `only ${name}`, message: `The Device plays ${name} on ${only} only: the notes of other sounds play without it.` });
      return undefined;
    }
    if (most && v > most.value) {
      messages.push({ key: `most ${name}`, message: `The Device plays at most ${most.value} ${most.of}: notes with a higher ${name} play with ${most.value}.` });
      return most.value;
    }
    if (Number.isFinite(v)) return v;
    messages.push({ key: `invalid ${written}`, message: `${written} takes ${taken ? list(taken) : 'a number'}, not "${String(value[name])}": the notes play without it.` });
    return undefined;
  };
  const drum = !!sound && isDrum(sound);
  const rules = drum ? ON_DRUMS : ON_NOTES;
  const played: Record<string, number> = Object.assign({}, ...rules.map((rule) => rule.to(rule.from.map((name) => read(name, rule)), curve, cps, (name) => fed.has(name))));
  if (played.delaytime! > LONGEST) {
    messages.push({ key: 'longest delay', message: `The Device's delay is at most ${LONGEST} second long: a longer delaytime plays as ${LONGEST}.` });
    played.delaytime = LONGEST;
  }
  const carrier = String(value.s ?? 'triangle').toLowerCase(); // (Strudel's default)
  if (sound === 'fm' && !['sine', 'sin'].includes(carrier)) {
    messages.push({ key: 'fm sine', message: `The Device plays fm with sines: notes with fm and another sound, as "${carrier}", play with a sine.` });
  }
  if (drum) {
    const has = new Set(rules.flatMap((rule) => rule.from));
    for (const key of [...PITCH, ...RULED]) {
      if (value[key] === undefined || value[key] === null || has.has(key)) continue;
      const name = RENAMED.get(key) ?? key;
      messages.push({ key: `drums ${name}`, message: `The Device does not play ${name} on drums: the hits play without it.${key === 'fuzz' ? ' Use distort, which each hit has for itself.' : ''}` });
    }
    const bank = value.bank;
    const kit = KITS.indexOf(String(bank ?? KITS[0]).toLowerCase()); // (Strudel finds a bank in capitals too)
    if (kit > 0) played.kit = kit;
    if (kit < 0) {
      messages.push({ key: `bank ${String(bank)}`, message: `The Device has no Kit "${String(bank)}": its drums play with ${KITS[0]}.` });
    }
  }
  for (const [key, v] of Object.entries(value)) {
    if (v === undefined || v === null || RULED.has(key) || NOT_SOUND.has(key) || /^[_^]/.test(key)) continue;
    if (key === 'n' && !Number(v)) continue; // (n is a number of harmonics here, and 0 is none: scale() takes its own n away)
    const name = RENAMED.get(key) ?? key;
    messages.push({ key: `control ${name}`, message: `The Device does not play ${name}: the notes play without it.` });
  }
  return { controls: played, messages };
}
