// SPDX-License-Identifier: AGPL-3.0-or-later
// Which Part each line gets, evaluation after evaluation.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { names } from '../src/keys.ts';
import { byHand, type Line, Parts } from '../src/parts.ts';

/** A line from a short form: 'bass' or '$0' is its Block, ':' and a sound may follow, and '@2' a Part by hand. */
function read(short: string): { line: Line; sound: string } {
  const [, block, sound, part] = short.match(/^([^:@]*)(?::(\w+))?(?:@(\d))?$/)!;
  return { line: { sent: true, ...(block && { block }), ...(part && { part: Number(part) }) }, sound: sound ?? 'sawtooth' };
}

/** Evaluates `song`, and gives the Part of each line: '1', or '1 shared' with the message's name for the line. */
function evaluate(parts: Parts, song: string) {
  const lines = song.split(' ').map(read);
  parts.plan(lines);
  return lines.map(({ line, sound }) => {
    const { part, sharing } = parts.place(line, sound);
    return sharing ? `${part} shared by ${sharing}` : part;
  });
}

for (const [what, song, expected] of [
  ['labels with the same sound get different Parts', 'bass lead', [1, 2]],
  ['$: Blocks with the same sound share one', '$0 $1 $2:square $3', [1, 1, 2, 1]],
  ['a pattern without a Block goes by its sound', ':sawtooth', [1]],
  ['a label keeps one Part for all its sounds', 'bass bass:square lead', [1, 1, 2]],
  ['a label named as a sound is not that sound', 'sawtooth $0', [1, 2]],
  ['automatic lines leave the Parts chosen by hand, also by a later Block', 'bass lead@1 pad@2', [3, 1, 2]],
  ['two lines may choose the same Part', 'bass@2 lead@2 pad', [2, 2, 1]],
  ['a fifth line shares, and so does a sixth, on another Part', 'a b c d e $0', [
    1, 2, 3, 4, '1 shared by "e"', '2 shared by the Blocks without a label that play "sawtooth"',
  ]],
  ['Parts chosen by hand count among the four', 'a@1 b@2 c@3 d@4 e', [1, 2, 3, 4, '1 shared by "e"']],
] as [string, string, unknown[]][]) {
  test(what, () => assert.deepEqual(evaluate(new Parts(), song), expected));
}

for (const [what, ...songs] of [
  ['new Blocks above and new positions', ['bass lead', [1, 2]], ['pad lead $0 bass', [3, 2, 4, 1]]],
  ['a $: Block whose number changes', ['$0 bass', [1, 2]], ['$0:square $1 bass', [3, 1, 2]]],
  ['a muted Block that comes back', ['bass lead', [1, 2]], ['lead pad', [2, 3]], ['bass lead pad', [1, 2, 3]]],
  ['a Block that plays alone, as Sbass:', ['lead bass', [1, 2]], ['Sbass', [2]], ['lead bass', [1, 2]]],
  ['a Part taken by hand moves only its line', ['bass lead', [1, 2]], ['bass lead pad@2', [1, 3, 2]], ['bass lead', [1, 3]]],
  ['with no free Part, a line stays where it was', ['a b c d', [1, 2, 3, 4]], ['a b c d e@2', [1, '2 shared by "b"', 3, 4, 2]]],
  ['a line that shares gets the Part that becomes free, and moves nobody',
    ['a b c d e', [1, 2, 3, 4, '1 shared by "e"']], ['e a b c d', ['1 shared by "e"', 1, 2, 3, 4]], ['a b c e', [1, 2, 3, 4]]],
] as [string, ...[string, unknown[]][]][]) {
  test(`across evaluations: ${what}`, () => {
    const parts = new Parts();
    for (const [song, expected] of songs) assert.deepEqual(evaluate(parts, song), expected, song);
  });
}

test('a line that the plan did not see gets a Part at its first note, and moves nobody', () => {
  const parts = new Parts();
  parts.plan(['bass', 'lead'].map(read));
  const place = (short: string) => parts.place(read(short).line, 'sawtooth').part;
  assert.deepEqual(['pad', 'bass', 'lead', 'pad'].map(place), [3, 1, 2, 3]);
});

test('.lino() takes 1 to 4 or nothing', () => {
  assert.deepEqual([undefined, 1, 4].map(byHand), [undefined, 1, 4]);
  for (const [wrong, named] of [[0, '0'], [5, '5'], [1.5, '1.5'], [NaN, 'NaN'], ['2', "'2'"], [null, 'null'], [{}, 'a pattern or an object']] as const) {
    assert.throws(() => byHand(wrong), (e: Error) =>
      e.message === `[lino] .lino() takes a Part from 1 to 4, such as .lino(2), or nothing: ${named} is not one.`);
  }
});

/** Evaluates `song`, and gives the Parts of its lines for the keys, written after '|'. */
function withKeys(parts: Parts, song: string) {
  const [lines, keys] = song.split('|').map((half) => half.trim().split(' ').filter(Boolean).map(read)) as [ReturnType<typeof read>[], ReturnType<typeof read>[]];
  parts.plan(lines);
  const own = parts.planKeys(keys).map(({ part, sharing }) => (sharing ? `${part} shared by ${sharing}` : part));
  return [lines.map(({ line, sound }) => parts.place(line, sound).part), own];
}

for (const [what, ...songs] of [
  ['take a Part that is free', ['bass lead | pad', [[1, 2], [3]]], ['bass lead | pad other', [[1, 2], [3, 4]]]],
  ['share one when none is, and get one when it is', ['a b c d | pad', [[1, 2, 3, 4], ['1 shared by "pad"']]], ['a b d | pad', [[1, 2, 4], [3]]]],
  ['give way to a new line of the patterns', ['a b | x y', [[1, 2], [3, 4]]], ['a b c | x y', [[1, 2, 3], ['3 shared by "x"', 4]]]],
  ['leave a muted Block its Part, if they can', ['a b | x', [[1, 2], [3]]], ['b | x', [[2], [3]]], ['a b | x', [[1, 2], [3]]]],
  ['play where the hand says', ['a b | pad@2', [[1, 2], [2]]]],
] as [string, ...[string, unknown[]][]][]) {
  test(`the lines for the keys ${what}`, () => {
    const parts = new Parts();
    for (const [song, expected] of songs) assert.deepEqual(withKeys(parts, song), expected, song);
  });
}

test('the names of the sounds for the keys are the labels, or the sounds, and never the same twice', () => {
  const named = (...all: string[]) => names(all.map(read));
  assert.deepEqual(named('lead', 'Spad', '$0:supersaw', '$1:supersaw', '$2:supersaw'), ['lead', 'pad', 'supersaw', 'supersaw 2', 'supersaw 3']);
  assert.deepEqual(named('averyveryverylongname', 'averyveryverylongother'), ['averyveryver', 'averyveryv 2']);
});
