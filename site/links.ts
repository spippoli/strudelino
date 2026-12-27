// SPDX-License-Identifier: AGPL-3.0-or-later
// Every link of the built site that leads to something of ours: another page, a file or an anchor of the site, or a file of this repository on GitHub.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { anchorsOf } from './markdown.ts';

const SITE = 'https://spippoli.github.io/strudelino/';
const SOURCE = /^https:\/\/github\.com\/spippoli\/strudelino\/(?:blob|tree)\/main\/([^#?]*)(?:#(.*))?$/;

/** What is wrong, a line for each: links and anchors that lead nowhere, and anchors that a page has twice. `source` is the folder of the repository. */
export function dead(site: string, source: string): string[] {
  const pages = readdirSync(site, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.html'));
  const read = new Map(pages.map((page) => {
    const html = readFileSync(join(site, page), 'utf8').replace(/<!--.*?-->/gs, '');
    const all = (name: string) => [...html.matchAll(new RegExp(`\\s(?:${name})="([^"]*)"`, 'g'))].map((m) => m[1]!.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
    return [page, { ids: all('id'), links: all('href|src') }] as const;
  }));
  const wrong: string[] = [];
  for (const [page, { ids, links }] of read) {
    for (const id of new Set(ids.filter((id, k) => ids.indexOf(id) !== k))) wrong.push(`${page}: two places have the anchor #${id}`);
    for (const link of links) {
      const file = SOURCE.exec(link);
      if (file) {
        const path = join(source, decodeURIComponent(file[1]!)), at = file[2];
        if (!existsSync(path)) wrong.push(`${page}: ${link}: the repository has no such file`);
        else if (at && path.endsWith('.md') && !anchorsOf(readFileSync(path, 'utf8')).has(decodeURIComponent(at))) wrong.push(`${page}: ${link}: the file has no such heading`);
        continue;
      }
      const to = new URL(link, SITE + page);
      if (!to.href.startsWith(SITE)) {
        if (to.origin === new URL(SITE).origin) wrong.push(`${page}: ${link} leaves the site`);
        continue;
      }
      let path = decodeURIComponent(to.pathname.slice(new URL(SITE).pathname.length));
      if (path === '' || path.endsWith('/')) path += 'index.html';
      if (!existsSync(join(site, path)) || statSync(join(site, path)).isDirectory()) wrong.push(`${page}: ${link} leads to no page`);
      else if (to.hash && !read.get(path)?.ids.includes(decodeURIComponent(to.hash.slice(1)))) wrong.push(`${page}: ${link}: the page has no such anchor`);
    }
  }
  return wrong;
}
