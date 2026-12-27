// SPDX-License-Identifier: AGPL-3.0-or-later
// The drawing of the FM-1's panel, for ![words](/panel) in a page. It is ours, made here from where things are: what is next to what is as in
// fm1-base's web/fm1panel.js and in the drawings of M-VAVE's manual, which agree. The sizes and the shapes are not theirs.
//
// It is three pictures, the left half, the right half and the keys, that style.css puts together: side by side as on the FM-1, or on a phone one under
// the other, so that the names stay large enough to read. The names are those printed on the FM-1, and under each is what it does with Strudel.

/** On the left: two rows of two knobs, over the two buttons. */
export const LEFT = [['MASTER', 'volume'], ['SELECT', 'next four'], ['PRESETS', "keys' sound"], ['ALGORITHM', 'undo, redo']] as const;
export const OCTAVES = [['OCT-', 'keys down'], ['OCT+', 'keys up']] as const;
/** On the right: four knobs, over two rows of six buttons. */
export const KNOBS = ['KNOB 1', 'KNOB 2', 'KNOB 3', 'KNOB 4'] as const;
const NOTHING = 'nothing';
export const BUTTONS = [
  ['FX', 'mute 1'], ['SEL', 'mute 2'], ['ENV', 'mute 3'], ['LFO', 'mute 4'], ['EDIT', 'mute 5'], ['GLO', 'mute 6'],
  ['HOME', 'first four'], ['SAVE', 'evaluate'], ['ARP', NOTHING], ['SEQ', NOTHING], ['PLAY', 'play/stop'], ['REC', NOTHING],
] as const;
/** The drums, on the first keys of the lower row. */
export const DRUMS = ['bd', 'sd', 'hh', 'oh', 'cp', 'rim', 'lt', 'mt', 'ht', 'cr', 'rd'] as const;
/** The 27 keys from the left, F3 to G5. */
export const KEYS = Array.from({ length: 27 }, (_, k) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][(k + 5) % 12]!);
/** What the four rows of the screen show, and how full their bars are. */
const ROWS = [['lpf', '1240', 0.55], ['lpq', '4.5', 0.22], ['gain', '0.8', 0.8], ['room', '0.25', 0.25]] as const;

const text = (x: number, y: number, words: string, name: string) => `<text x="${x}" y="${y}" class="${name}">${words}</text>`;
/** The shape of a control says which it is, for the self-test to mark it (src/self-test.ts). */
const is = (control?: string) => (control ? ` data-control="${control}"` : '');
const box = (x: number, y: number, w: number, h: number, r: number, name: string, control?: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" class="${name}"${is(control)}/>`;
const button = (x: number, y: number, w: number, h: number, [name, does]: readonly [string, string]) =>
  `<g${does === NOTHING ? ' class="idle"' : ''}>${box(x, y, w, h, 10, 'key', name)}${text(x + w / 2, y + h / 2 - 3, name, 'name')}${text(x + w / 2, y + h / 2 + 19, does, 'does')}</g>`;

function left() {
  const knobs = LEFT.map(([name, does], k) => {
    const x = 74 + 140 * (k % 2), y = 64 + 112 * Math.floor(k / 2);
    // (MASTER has two ends, the others turn for ever)
    const mark = name === 'MASTER' ? `<path d="M${x - 15} ${y + 26}A30 30 0 1 1 ${x + 15} ${y + 26}" class="ends"/><path d="M${x} ${y - 8}V${y - 20}" class="ends"/>` : '';
    return text(x, y - 38, name, 'name') + `<circle cx="${x}" cy="${y}" r="22" class="key"${is(name)}/>${mark}` + text(x, y + 46, does, 'does');
  });
  const rows = ROWS.map(([name, value, full], k) => {
    const y = 26 + 58 * k;
    return `<g class="k${k + 1}">${box(300, y, 34, 52, 0, 'colour')}${text(317, y + 34, String(k + 1), 'number')}${box(334, y + 44, 196, 8, 0, 'bar')}${box(334, y + 44, Math.round(196 * full), 8, 0, 'colour')}`
      + `${text(344, y + 32, name, 'row')}${text(522, y + 32, value, 'value')}</g>`;
  });
  return knobs.join('') + OCTAVES.map((it, k) => button(12 + 136 * k, 236, 124, 58, it)).join('') + box(290, 14, 250, 246, 12, 'screen') + rows.join('') + text(415, 286, 'a row for each knob', 'does');
}

function right() {
  const knobs = KNOBS.map((name, k) => {
    const x = 58 + 118 * k;
    return `<g class="k${k + 1}">${text(x, 26, name, 'name')}<circle cx="${x}" cy="66" r="26" class="colour"${is(name)}/>${text(x, 75, String(k + 1), 'number')}</g>`;
  });
  return knobs.join('') + text(235, 122, 'your sliders, each in the colour of its row', 'does')
    + BUTTONS.map((it, k) => button(4 + 78 * (k % 6), 146 + 76 * Math.floor(k / 6), 72, 70, it)).join('');
}

function keys() {
  let low = 0;
  const all = KEYS.map((note, k) => {
    const id = `key ${k + 1}`;
    if (note.includes('#')) return box(62.5 * low - 25, 8, 50, 92, 25, 'key', id);
    const x = 62.5 * low++, drum = DRUMS[low - 1];
    return box(x + 4, 112, 54.5, 128, 26, 'key', id) + (note === 'C' ? text(x + 31.25, 152, note, 'name') : '') + (drum ? text(x + 31.25, 216, drum, 'drum') : '');
  });
  return all.join('') + text(500, 276, 'the last sound of a Part, or with the drums these eleven', 'does');
}

const picture = (name: string, w: number, h: number, inside: string) => `<span class="${name}"><svg viewBox="0 0 ${w} ${h}">${inside}</svg></span>`;

/** `words`: the same for who does not see it, ready for an attribute. */
export const panel = (words: string) =>
  `<span class="panel" role="img" aria-label="${words}">${picture('left', 550, 300, left())}${picture('right', 470, 300, right())}${picture('keys', 1000, 290, keys())}</span>`;
