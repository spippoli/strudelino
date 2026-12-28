// SPDX-License-Identifier: AGPL-3.0-or-later
// The site's Problems page (site/pages/problems.md) has every message that the Library can write, in the notice or in Strudel's log, and none that it no longer has.
// The messages are read from the source, where they are written: whoever adds or changes one is told here which words the page lacks.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { transformSync } from 'esbuild';
import { section, table } from './reference.ts';

const SRC = new URL('../src/', import.meta.url);
/** Texts that are not for the log or the notice. */
const NOT_SAID = ['Close this notice', ' lists no versions'];

/** The fixed parts of the messages in a source, those of three words or more: what stands between two values. Shorter ones are keys, and units. */
function said(source: string): string[] {
  // Without types, and with every template as strings: `a ${b} c` becomes "a ".concat(b, " c"). What was joined with + is one string.
  const { code } = transformSync(source, { loader: 'ts', minifySyntax: true, supported: { 'template-literal': false }, charset: 'utf8' });
  const plain = code.replace(/^\s*(\/\/|\/?\*).*$/gm, '');
  return [...plain.matchAll(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')(\.split\()?/g)]
    .filter(([, , split]) => !split) // (a list of names)
    .map(([, text]) => (0, eval)(text!) as string)
    .filter((text) => !/\dpx|\w:\w+ /.test(text) && text.split(' ').filter((word) => /[a-z]/i.test(word)).length >= 3 && !NOT_SAID.includes(text)) // (no style, no names of controls)
    .map((text) => text.replace(/^\[lino\] /, '').trim());
}

const files = readdirSync(SRC).filter((file) => file !== 'code.ts'); // (it reads code: it says nothing, and has quotes in its patterns)
const texts = files.flatMap((file) => said(readFileSync(new URL(file, SRC), 'utf8')).map((text) => ({ file, text })));

const problems = (heading: string) => section(heading, 'problems');
/** The messages in the first column of every table under a heading. */
const rows = (heading: string) =>
  problems(heading).split(/^###? /m).filter((part) => /^\|/m.test(part)).flatMap((part) => table(part))
    .flatMap((row) => [...(row.Message ?? row['The bar says'])!.matchAll(/`([^`]+)`/g)].map(([, message]) => message!));
const bar = rows('The FM-1 is silent'), log = rows('What the log says');
const page = section('Problems', 'problems');

test('the source gives its messages: whole, in pieces, and those that stop an evaluation', () => {
  const found = new Set(texts.map(({ text }) => text));
  for (const text of ['The FM-1 is no longer connected. Plug it in again, and it goes on by itself.', 'cut short: the Device had too much to render to be on time.', 'The Device has no Kit "',
    '.lino() takes a Part from 1 to 4, such as .lino(2), or nothing:', 'it sent nothing for']) assert.ok(found.has(text), text);
  assert.ok(texts.length > 90, `only ${texts.length}`);
});

test('a new message is found, however it is written', () => {
  const written = 'log(`The Device ${name} does ${n === 1 ? \'one new thing\' : `${n} new things today`} here now.`); warn("k", \'A plain one, \' +\n "on two lines."); f("late blocks");';
  assert.deepEqual(said(written).sort(), ['A plain one, on two lines.', 'new things today', 'one new thing']);
});

test('every message is on the page, with the words that somebody searches for', () => {
  const missing = texts.filter(({ file, text }) => !(file === 'notice.ts' ? bar : log).some((row) => row.includes(text)) && !page.includes(text));
  assert.deepEqual(missing.map(({ file, text }) => `${file}: "${text}"`), [], 'no place in site/pages/problems.md');
});

test('the notice is in the first table, and the log in the others', () => {
  const inBar = texts.filter(({ file, text }) => file === 'notice.ts' && /[.]$|^The FM-1 runs/.test(text));
  assert.ok(inBar.length > 11);
  for (const { text } of inBar) assert.ok(bar.some((row) => row.includes(text)), text);
  for (const { file, text } of texts) if (file === 'device.ts' && text !== 'a development build') assert.ok(log.some((row) => row.includes(text)), text);
});

test('every message on the page is one that the Library has', () => {
  assert.ok(bar.length > 11 && log.length > 45, `${bar.length} and ${log.length}`);
  for (const [all, from] of [[bar, texts.filter(({ file }) => file === 'notice.ts')], [log, texts]] as const)
    for (const row of all) assert.ok(from.some(({ text }) => row.includes(text)), row);
});

// A published version keeps its addresses for ever. That they lead somewhere is checked on the built site: site/tests/build.test.ts.
test('the Library has these addresses of ours, and no other', () => {
  const found = readdirSync(SRC).flatMap((file) => readFileSync(new URL(file, SRC), 'utf8').match(/https:\/\/(spippoli\.github\.io|github\.com\/spippoli)[\w./#-]*/g) ?? []);
  assert.deepEqual(found.sort(), [
    'https://github.com/spippoli/strudelino/issues', 'https://spippoli.github.io/strudelino/problems/#new-versions', 'https://spippoli.github.io/strudelino/update/',
  ]);
});
