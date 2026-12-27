// SPDX-License-Identifier: AGPL-3.0-or-later
// The site's Play page says what the Library does with the knobs and buttons, and what protocol.md says of plain MIDI. What the firmware does by itself is
// checked in firmware/tests/test_play.py, and the drawing of the panel in site/tests/pages.test.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BUTTONS, ENCODERS } from '../src/front.ts';
import { FEEL } from '../src/knobs.ts';
import { PORT_NAME } from '../src/device.ts';
import { ROW_TEXT } from '../src/protocol.ts';
import { blocks, names, section, table } from './reference.ts';

const play = (heading: string) => section(heading, 'play');
const PROTOCOL = readFileSync(new URL('../../protocol/protocol.md', import.meta.url), 'utf8').split('## 11. ')[1]!.split('\n## ')[0]!;
const load = readFileSync(new URL('../src/load.ts', import.meta.url), 'utf8');
/** A list, whatever the order: `35, 36` */
const set = (text: string) => text.split(',').map((one) => one.trim()).sort().join();

test('every control of the FM-1 has its row, and those that do nothing are those that nobody listens to', () => {
  const rows = new Map(table(play('Every control')).flatMap((row) => row.Control!.split(', ').map((name) => [name, row] as const)));
  assert.deepEqual([...rows.keys()].sort(), ['MASTER', 'Keys', ...ENCODERS, ...BUTTONS].sort());
  const mutes = /MUTE_BUTTONS: Button\[\] = \[(.*)\]/.exec(load)![1]!.match(/\w+/g)!;
  assert.equal(rows.get(mutes[0]!)!.Control, mutes.join(', '), 'in the order of the Blocks');
  const inPage = [...load.matchAll(/(?:encoder|button) === '(.+?)'/g)].map(([, name]) => name!);
  assert.deepEqual(inPage.sort(), ['ALGORITHM', 'HOME', 'PLAY', 'SAVE', 'SELECT']);
  const inDevice = ['MASTER', 'Keys', 'PRESETS', 'OCT-', 'OCT+'];
  for (const [name, row] of rows) {
    const does = name.startsWith('KNOB') || [...mutes, ...inPage, ...inDevice].includes(name);
    assert.equal(row['With Strudel'] !== 'nothing', does, name);
    if (inDevice.includes(name)) assert.equal(row['Without Strudel'], 'the same', name);
  }
  for (const name of [...mutes, 'SAVE', 'ALGORITHM']) assert.equal(rows.get(name)!['Without Strudel'], 'nothing', name);
});

test('the numbers of the knobs and of the screen are those of the Library', () => {
  const [, clicks, times] = /there are (\d+) slow clicks\. A fast turn goes up to (\d+) times/.exec(play('Knobs'))!;
  assert.deepEqual([Number(clicks), Number(times)], [FEEL.sweep, FEEL.fastest]);
  assert.equal(Number(/Names are cut at (\d+) characters/.exec(play('The screen'))![1]), ROW_TEXT);
});

test('plain MIDI: the drums, the CCs and the map of the protocol', () => {
  const drums = (text: string, note: string, drum: string) => table(text).map((row) => `${set(row[note]!)} ${names(row[drum]!)[0]}`);
  assert.deepEqual(drums(play('Drums by note'), 'Note', 'Drum'), drums(PROTOCOL.split('### Drums')[1]!, 'Notes', 'Sound'));
  const ccs = (text: string) => table(text).map((row) => `${set(row.CC!)} ${names(row.Control!)[0] ?? ''}`);
  assert.deepEqual(ccs(play('Control changes')), ccs(PROTOCOL.split('### Control changes')[1]!));
  assert.deepEqual(blocks(play('Control changes'))[0], blocks(PROTOCOL)[0]);
  const ports = blocks(play('Plain MIDI')).join('').match(/midi\('.*?'\)/g)!;
  assert.deepEqual([...new Set(ports)], [`midi('${PORT_NAME}')`]);
});
