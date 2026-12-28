// SPDX-License-Identifier: AGPL-3.0-or-later
// Builds the site into dist/: the pages of pages/*.md, the self-test, and the install page with the package it installs, which is checked here too. A link or an anchor of
// ours that leads nowhere stops it.
//   node build.mjs --package FILE.fwsc --library X.Y.Z
// The package and the version are those that are published. Without them the pages say that there are none.
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { productOf, sha256hex } from '../firmware/fm1-base/web/fm1pkg.js';
import { pick } from './library.mjs';
import { dead } from './links.ts';
import { choose, escape, examples, write } from './markdown.ts';
import { panel } from './panel.ts';
import { bootloader, ours } from './src/packages.ts';
import { versionOf } from './src/found.ts';

/**
 * The pages, in the order of the navigation. `at` is the page's address. `from` is its text, in pages/. The install page has none: `html` is its own, in src/.
 * Only what exists goes here.
 */
const PAGES = [
  { name: 'Start', at: '', from: 'start.md' },
  { name: 'Install', at: 'install/', html: 'install.html' },
  { name: 'Play', at: 'play/', from: 'play.md' },
  { name: 'Reference', at: 'reference/', from: 'reference.md' },
  { name: 'Examples', at: 'examples/', from: 'examples.md' },
  { name: 'Problems', at: 'problems/', from: 'problems.md' },
];
/** Not in the navigation: other pages lead to it. */
const SELF_TEST = { name: 'Self-test', at: 'self-test/', html: 'self-test.html' };
/** The Device's screens that the pages show, as /screens/NAME.png: the approved ones of the firmware's tests, so they are what the Device draws. */
const SCREENS = ['four_sliders', 'second_group', 'alone_start'];

const BASE = '../firmware/fm1-base/web/';
const from = process.cwd();
process.chdir(import.meta.dirname);
const { values } = parseArgs({ options: { package: { type: 'string' }, library: { type: 'string' }, out: { type: 'string', default: `${import.meta.dirname}/dist` } } });
const { library } = values;
if (library !== undefined && pick([library]) !== library) throw new Error(`"${library}" is not a published version of the Library: X.Y.Z or X.Y.Z-beta.N`);
const out = resolve(from, values.out);
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/install`, { recursive: true });
mkdirSync(`${out}/firmware`);

let meta = null;
if (values.package) {
  const raw = new Uint8Array(readFileSync(resolve(from, values.package)));
  const product = productOf(raw);
  if (!/^FM-1_5466(00|\d{6})$/.test(product)) throw new Error(`${values.package}: ${product} is not Strudelino`);
  const file = `strudelino-${versionOf(product) ?? 'development'}.fwsc`;
  meta = { file: `../firmware/${file}`, product, sha256: await sha256hex(raw), size: raw.length };
  await ours(raw, meta);
  writeFileSync(`${out}/firmware/${file}`, raw);
  writeFileSync(`${out}/firmware/${file}.sha256`, `${meta.sha256}  ${file}\n`);
}

// m-bootloader, the version that fm1-base carries and its own installer offers
const BOOT = 'fm1-uboot-2.4.fwsc';
const bootRaw = new Uint8Array(readFileSync(`${BASE}m-bootloader/${BOOT}`));
const boot = { file: `../m-bootloader/${BOOT}`, product: productOf(bootRaw), sha256: await sha256hex(bootRaw), size: bootRaw.length };
if (boot.sha256 !== '28fb1336dbff22882f545169d57afbb5a732eeb6268331aaa444f1c657b286d3') throw new Error(`${BOOT} is another file: read what changed, then pin it here`);
await bootloader(bootRaw, boot);
mkdirSync(`${out}/m-bootloader`);
for (const file of [BOOT, 'LICENSE']) copyFileSync(`${BASE}m-bootloader/${file}`, `${out}/m-bootloader/${file}`);

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const script = (name, banner, define) => build({
  absWorkingDir: import.meta.dirname, // esbuild keeps the folder that this was started from
  entryPoints: [`src/${name}.ts`],
  outfile: `${out}/${name}/${name}.js`,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  legalComments: 'none',
  define,
  banner: { js: banner },
});
await script('install', '// SPDX-License-Identifier: AGPL-3.0-or-later AND MPL-2.0\n// The parts marked firmware/fm1-base/ are fm1-base\'s, unmodified: https://github.com/charlesvestal/fm1-base, MPL-2.0.\n// The source of the rest: https://github.com/spippoli/strudelino/tree/main/site');
// Its report says from which commit the page was made.
await script('self-test', '// SPDX-License-Identifier: AGPL-3.0-or-later\n// The source: https://github.com/spippoli/strudelino/tree/main/site, and library/', { PAGE: JSON.stringify(git('describe', '--always', '--dirty', '--exclude', '*').trim()) });

/** Puts the values in the template's {{NAMES}}. */
const fill = (template, values) => template.replace(/\{\{([A-Z]+)\}\}/g, (_, name) => {
  if (values[name] === undefined) throw new Error(`the template has {{${name}}}, and nothing to put there`);
  return values[name];
});
const src = (file) => readFileSync(`src/${file}`, 'utf8');
for (const page of [...PAGES, SELF_TEST]) {
  const ROOT = page.at && '../';
  const links = PAGES.map((p) => `<li><a href="${ROOT}${p.at}"${p === page ? ' aria-current="page"' : ''}>${p.name}</a></li>`.replace('href=""', 'href="./"'));
  const TOP = fill(src('top.html'), { ROOT, PAGES: links.join('') }).trimEnd();
  let html;
  if (page.from) {
    let written;
    try {
      const published = { firmware: !!meta, library };
      const text = examples(readFileSync(`pages/${page.from}`, 'utf8'), published, (name) => readFileSync(`examples/${name}.js`, 'utf8'));
      written = write(choose(text, published), ROOT, library);
    } catch (e) {
      throw new Error(`pages/${page.from}: ${e.message}`);
    }
    const { title, description, opening, body } = written;
    html = fill(src('page.html'), {
      ROOT, TOP, NAME: page.name.toLowerCase(), OPENING: opening, BODY: body,
      TITLE: escape(page.at ? `${title} - Strudelino` : `Strudelino: ${title}`), DESCRIPTION: escape(description),
    });
  } else {
    html = choose(fill(src(page.html), { ROOT, TOP, PACKAGE: JSON.stringify(meta), BOOTLOADER: JSON.stringify(boot), PANEL: panel('The panel of the FM-1, with the control that is asked for marked. The words above say where it is.') }), { firmware: !!meta, library });
  }
  mkdirSync(`${out}/${page.at}`, { recursive: true });
  writeFileSync(`${out}/${page.at}index.html`, html);
}
for (const file of ['style.css', 'icon.svg']) copyFileSync(`src/${file}`, `${out}/${file}`);
mkdirSync(`${out}/screens`);
for (const name of SCREENS) copyFileSync(`../firmware/tests/approved/${name}.png`, `${out}/screens/${name}.png`);
cpSync(`${BASE}fonts`, `${out}/fonts`, { recursive: true });
copyFileSync('LICENSE', `${out}/install/LICENSE.txt`);
copyFileSync('examples/LICENSE', `${out}/examples/LICENSE.txt`);
copyFileSync('../firmware/fm1-base/LICENSE', `${out}/install/LICENSE-fm1-base.txt`);

// The address for old firmware, which published versions of the Library have (ADR 0009).
mkdirSync(`${out}/update`);
writeFileSync(`${out}/update/index.html`, src('redirect.html').replaceAll('{{TO}}', '../install/'));

const wrong = dead(out, '..');
if (wrong.length) throw new Error(`links that lead nowhere:\n  ${wrong.join('\n  ')}`);

// The words that a screen reader says for the FM-1's screen (firmware/words.tsv). Each firmware names the file it was built with, so the files of every version
// that was tagged stay, with those of this commit.
const work = mkdtempSync(join(tmpdir(), 'strudelino-words-'));
for (const ref of [undefined, ...git('tag', '--list', 'firmware-v*').split('\n').filter(Boolean)]) {
  const words = ref ? git('show', `${ref}:firmware/words.tsv`) : readFileSync('../firmware/words.tsv', 'utf8');
  writeFileSync(join(work, 'words.tsv'), words);
  execFileSync('python3', ['../firmware/fm1-base/tools/gen_words.py', join(work, 'words.tsv'), `${out}/words`, join(work, 'words.h')]);
}
rmSync(work, { recursive: true });
writeFileSync(`${out}/.nojekyll`, '');
console.log(`${out}: the Library ${library ?? 'not published'}. The install page ${meta ? `${meta.product}, ${meta.size} bytes, SHA-256 ${meta.sha256}` : 'without a package'}`);
