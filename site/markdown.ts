// SPDX-License-Identifier: AGPL-3.0-or-later
// The pages that are written as text, in pages/*.md. Markdown, and seven things of ours:
//   {{LIBRARY}}                     the version of the Library that is published. A page that shows it when there is none does not build
//   {{if firmware}} … {{else}} … {{end}}   what to say with a published firmware, and without. Also {{if library}}, and {{if nothing}}: neither is published
//   ```strudel                      code with a link that opens it on strudel.cc
//   ```js open                      code without the line that loads the Library, for who has it already. With a published one, a link opens both on strudel.cc.
//                                   `js open NAME` when a heading has two: the link is called as the heading, or NAME
//   {{example NAME}}                the code of examples/NAME.js, with that link. Without a published Library, the code without the line that loads it, and no link
//   [text](/install/#leave)         a page of this site, from its front page, wherever the link is
//   ![words](/panel)                the drawing of the FM-1's panel (panel.ts), and the same in words
import { Marked, type Tokens } from 'marked';
import { panel } from './panel.ts';

export interface Published {
  firmware: boolean;
  /** the Library's version */
  library?: string;
}

/** The parts of the text that are true today. */
export function choose(text: string, { firmware, library }: Published): string {
  const names: Record<string, boolean> = { firmware, library: !!library, nothing: !firmware && !library };
  const open: { name: string; shown: boolean; other: boolean }[] = [];
  const lines = text.split('\n').filter((line) => {
    const word = /^\s*\{\{(if .*|else|end)\}\}\s*$/.exec(line)?.[1];
    if (!word) return open.every((o) => o.shown);
    if (word.startsWith('if ')) {
      const name = word.slice(3).trim();
      if (!Object.hasOwn(names, name)) throw new Error(`{{if ${name}}}: there are only ${Object.keys(names).join(', ')}`);
      open.push({ name, shown: names[name]!, other: false });
      return false;
    }
    const last = open.at(-1);
    if (!last || (word === 'else' && last.other)) throw new Error(`{{${word}}} without its {{if}}`);
    if (word === 'end') open.pop();
    else Object.assign(last, { shown: !last.shown, other: true });
    return false;
  });
  if (open.length) throw new Error(`{{if ${open.at(-1)!.name}}} without its {{end}}`);
  return lines.join('\n').replace(/\{\{(.*?)\}\}/g, (all, name) => {
    if (name !== 'LIBRARY') throw new Error(`${all} is not a word of ours`);
    if (!library) throw new Error('{{LIBRARY}} shows a version, and none is published: put it in {{if library}}');
    return library;
  });
}

/** The line of an example that loads the Library. */
const LOADS = /^await import\(.*\{\{LIBRARY\}\}'\)\n/m;

/** Puts the examples in a text, before `choose`. `read` gives the code of one: the page has no copy of it. */
export const examples = (text: string, { library }: Published, read: (name: string) => string) =>
  text.replace(/^\{\{example (.*)\}\}$/gm, (_, name) => {
    const code = read(name).trimEnd();
    if (!LOADS.test(code)) throw new Error(`the example ${name} has no line that loads the Library's {{LIBRARY}}`);
    return library ? `\`\`\`strudel\n${code}\n\`\`\`` : `\`\`\`js\n${code.replace(LOADS, '')}\n\`\`\``;
  });

/** A heading's anchor, as GitHub makes it: a text can move from docs/ to here and keep its links. */
export const anchor = (heading: string) => heading.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').trim().replaceAll(' ', '-');

/** The address that opens this code on strudel.cc, as Strudel's own "share" makes it when it stores nothing. */
export const onStrudel = (code: string) => `https://strudel.cc/#${encodeURIComponent(Buffer.from(code).toString('base64'))}`;

export const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
/** A heading or a paragraph without its marks. */
const plain = (tokens: Tokens.Generic[] = []): string => tokens.map((t) => (t.tokens ? plain(t.tokens) : t.type === 'br' ? ' ' : t.type === 'escape' ? t.text : (t.text ?? ''))).join('');

export interface Written {
  title: string;
  /** the first paragraph */
  description: string;
  /** what comes before the first "##", and the rest */
  opening: string;
  body: string;
}

/** The line that loads this version of the Library, for `js open`. */
const loads = (version: string) => `await import('https://cdn.jsdelivr.net/npm/strudelino@${version}')\n`;

/** `root` leads from the page to the front page: '' or '../'. `library`: the version that is published. */
export function write(text: string, root: string, library?: string): Written {
  let under = ''; // the last heading
  const ours = (href: string) => (href.startsWith('/') ? `${root}${href.slice(1)}` || './' : href);
  const marked = new Marked({
    renderer: {
      heading({ tokens, depth }) {
        under = plain(tokens);
        return `<h${depth} id="${escape(anchor(under))}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      link({ href, tokens }) {
        return `<a href="${escape(ours(href))}">${this.parser.parseInline(tokens)}</a>`;
      },
      image({ href, text }) {
        if (!text) throw new Error(`the picture ${href} has no words for who does not see it: ![words](${href})`);
        if (href === '/panel') return panel(escape(text));
        return `<img src="${escape(ours(href))}" alt="${escape(text)}">`;
      },
      code({ text, lang }) {
        // (long lines scroll, also with the keyboard)
        const code = `<pre tabindex="0" role="group" aria-label="Code"><code>${escape(text)}</code></pre>\n`;
        const open = /^js open(?: (.+))?$/.exec(lang ?? '');
        if (open ? !library : lang !== 'strudel') return code;
        const title = open ? (open[1] ?? under) : /@title (.*?)(?= @|$)/m.exec(text)?.[1]; // (as Strudel reads it: a page with many links says which is which)
        return `<div class="strudel">${code}<p><a class="button" href="${onStrudel(`${open ? loads(library!) : ''}${text}\n`)}" target="_blank" rel="noopener">Open in Strudel${title ? `<span class="unseen">: ${escape(title)}</span>` : ''}</a></p></div>\n`;
      },
      table(token) {
        const row = (cells: Tokens.TableCell[], tag: string) => `<tr>${cells.map((c) => `<${tag}>${this.parser.parseInline(c.tokens)}</${tag.split(' ')[0]}>`).join('')}</tr>\n`;
        // (as the code: a wide one scrolls, also with the keyboard)
        return `<div class="wide" tabindex="0" role="group" aria-label="${escape(under ? `Table: ${under}` : 'Table')}"><table>\n<thead>\n${row(token.header, 'th scope="col"')}</thead>\n<tbody>\n${token.rows.map((r) => row(r, 'td')).join('')}</tbody>\n</table></div>\n`;
      },
      html({ text }) {
        if (/^\s*(<!--.*?-->\s*)*$/s.test(text)) return '';
        throw new Error(`HTML in a page: ${text.trim()}. A "<" in the text goes in backticks`);
      },
    },
  });
  const tokens = marked.lexer(text);
  const [first] = tokens.filter((t): t is Tokens.Heading => t.type === 'heading');
  if (first?.depth !== 1) throw new Error('a page begins with its title: # Title');
  const from = tokens.findIndex((t) => t.type === 'heading' && t.depth > 1), end = from < 0 ? tokens.length : from;
  return {
    title: plain(first.tokens),
    description: plain((tokens.find((t) => t.type === 'paragraph') as Tokens.Paragraph | undefined)?.tokens),
    opening: marked.parser(tokens.slice(0, end)),
    body: marked.parser(tokens.slice(end)),
  };
}

/** The anchors of a text on GitHub, where a second heading with the same words gets -1. */
export function anchorsOf(text: string): Set<string> {
  const found = new Set<string>();
  for (const t of new Marked().lexer(text)) {
    if (t.type !== 'heading') continue;
    const name = anchor(plain(t.tokens));
    let own = name;
    for (let k = 1; found.has(own); k++) own = `${name}-${k}`;
    found.add(own);
  }
  return found;
}
