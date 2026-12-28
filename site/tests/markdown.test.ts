// SPDX-License-Identifier: AGPL-3.0-or-later
// How a text becomes a page.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchor, anchorsOf, choose, examples, onStrudel, write } from '../markdown.ts';

const none = { firmware: false }, both = { firmware: true, library: '1.2.3' };
const text = ['a', '{{if nothing}}', 'none', '{{else}}', '{{if library}}', 'v{{LIBRARY}}', '{{else}}', 'no line', '{{end}}', '{{end}}', 'z'].join('\n');

test('a text says what is published', () => {
  assert.equal(choose(text, none), 'a\nnone\nz');
  assert.equal(choose(text, both), 'a\nv1.2.3\nz');
  assert.equal(choose(text, { firmware: true }), 'a\nno line\nz');
});

test('a version cannot be shown when there is none', () => {
  assert.throws(() => choose('strudelino@{{LIBRARY}}', none), /none is published/);
});

test('conditions that are written wrong', () => {
  assert.throws(() => choose('{{if firmwear}}\n{{end}}', both), /there are only/);
  assert.throws(() => choose('{{if firmware}}', both), /without its \{\{end/);
  assert.throws(() => choose('{{end}}', both), /without its \{\{if/);
  assert.throws(() => choose('{{if firmware}}\n{{else}}\n{{else}}\n{{end}}', both), /without its \{\{if/);
  assert.throws(() => choose('{{VERSION}}', both), /not a word of ours/);
});

test('the anchors are those of GitHub', () => {
  assert.equal(anchor('11. Timing and lino.latencyMs()'), '11-timing-and-linolatencyms');
  assert.equal(anchor('Go back: `a` & b'), 'go-back-a--b');
  assert.deepEqual([...anchorsOf('# One\n## `.lino()` *today*\n## One\n```\n# not one\n```')], ['one', 'lino-today', 'one-1']);
  assert.match(write('# T\n## `<a>` & [b](#t)', '').body, /<h2 id="a--b">/);
});

test('tables, code, links and pictures', () => {
  const page = write('# The *title*\n\nFirst `one`.\n\n## Then\n\n| A | B |\n|---|---|\n| `x<y>` | [i](/install/#leave) |\n\n```js\ns("a") // <b>\n```\n\n![A key](/screens/k.png) [s](/)', '../');
  assert.equal(page.title, 'The title');
  assert.equal(page.description, 'First one.');
  assert.match(page.opening, /<h1 .*First/s);
  assert.match(page.body, /^<h2 id="then">/);
  assert.match(page.body, /<th scope="col">A<\/th>.*<td><code>x&lt;y&gt;<\/code><\/td><td><a href="\.\.\/install\/#leave">/s);
  assert.match(page.body, /<pre tabindex="0" role="group" aria-label="Code"><code>s\(&quot;a&quot;\) \/\/ &lt;b&gt;<\/code><\/pre>/);
  assert.match(page.body, /<img src="\.\.\/screens\/k\.png" alt="A key"> <a href="\.\.\/">/);
  assert.match(write('# T\n[s](/)', '').opening, /href="\.\/"/);
});

test('the drawing of the panel says the same in words', () => {
  assert.match(write('# T\n\n![Two "keys" & a knob](/panel)', '../').opening, /<span class="panel" role="img" aria-label="Two &quot;keys&quot; &amp; a knob"><span class="left"><svg /);
  assert.throws(() => write('# T\n\n![](/panel)', ''), /has no words/);
});

test('a table can be reached with the keyboard, and says what it is about', () => {
  const table = '| A |\n|---|\n| b |';
  assert.match(write(`# T\n\n## The \`x\`\n\n${table}`, '').body, /<div class="wide" tabindex="0" role="group" aria-label="Table: The x"><table>/);
});

test('code that opens with the line that loads the Library, which is not in the code', () => {
  const text = '# T\n\n### A `b`\n\n```js open\ns("bd").lino()\n```\n\n```js open Another\ns("sd").lino()\n```\n';
  assert.doesNotMatch(write(text, '').body, /href|import/);
  const { body } = write(text, '', '1.2.3');
  const links = [...body.matchAll(/href="https:\/\/strudel\.cc\/#([^"]+)"[^>]*>(.*?)<\/a>/g)];
  assert.deepEqual(links.map(([, link]) => Buffer.from(decodeURIComponent(link!), 'base64').toString()),
    ['bd', 'sd'].map((s) => `await import('https://cdn.jsdelivr.net/npm/strudelino@1.2.3')\ns("${s}").lino()\n`));
  assert.deepEqual(links.map(([, , words]) => words), ['A b', 'Another'].map((title) => `Open in Strudel<span class="unseen">: ${title}</span>`));
  assert.match(body, /<code>s\(&quot;bd&quot;\)\.lino\(\)<\/code>/);
});

test('code for Strudel has a link that opens it there', () => {
  const code = 'note("c2 é")\n  .lino()';
  const link = /href="https:\/\/strudel\.cc\/#([^"]+)"/.exec(write(`# T\n\n\`\`\`strudel\n${code}\n\`\`\``, '').opening)![1]!;
  assert.equal(Buffer.from(decodeURIComponent(link), 'base64').toString(), `${code}\n`);
  assert.ok(onStrudel(`${code}\n`).endsWith(link));
});

test('an example is the code of its file, with the line that loads the Library only when there is one', () => {
  const file = "// @title A <b> @by C\nawait import('https://x/strudelino@{{LIBRARY}}')\n\ns(\"$& bd\").lino()\n", read = (name: string) => (assert.equal(name, 'a-b'), file);
  const put = (published: typeof none) => choose(examples('# T\n\n{{example a-b}}\n\nz', published, read), published);
  assert.equal(put(none), '# T\n\n```js\n// @title A <b> @by C\n\ns("$& bd").lino()\n```\n\nz');
  assert.equal(put(both), `# T\n\n\`\`\`strudel\n${file.replace('{{LIBRARY}}', '1.2.3')}\`\`\`\n\nz`);
  assert.match(write(put(both), '').opening, />Open in Strudel<span class="unseen">: A &lt;b&gt;<\/span><\/a>/);
  assert.throws(() => examples('{{example a}}', both, () => 's("bd")'), /no line that loads/);
});

test('what a page cannot have', () => {
  assert.throws(() => write('no title', ''), /begins with its title/);
  assert.throws(() => write('# T\n\n![](/a.png)', ''), /has no words/);
  assert.throws(() => write('# T\n\nlpf <b>loud</b>', ''), /HTML in a page/);
  assert.throws(() => write('# T\n\n<div>\n</div>', ''), /HTML in a page/);
  assert.doesNotThrow(() => write('<!-- a note -->\n\n# T\n\na < b', ''));
});
