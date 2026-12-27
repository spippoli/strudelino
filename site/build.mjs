// SPDX-License-Identifier: AGPL-3.0-or-later
// Builds the site into dist/: the install page with the package it installs, which is checked here too.
//   node build.mjs --package FILE.fwsc
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { productOf, sha256hex } from '../firmware/fm1-base/web/fm1pkg.js';
import { bootloader, ours } from './src/packages.ts';
import { versionOf } from './src/found.ts';

const BASE = '../firmware/fm1-base/web/';
const from = process.cwd();
process.chdir(import.meta.dirname);
const { values } = parseArgs({ options: { package: { type: 'string' }, out: { type: 'string', default: `${import.meta.dirname}/dist` } } });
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

await build({
  absWorkingDir: import.meta.dirname, // esbuild keeps the folder that this was started from
  entryPoints: ['src/install.ts'],
  outfile: `${out}/install/install.js`,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  legalComments: 'none',
  banner: {
    js: '// SPDX-License-Identifier: AGPL-3.0-or-later AND MPL-2.0\n// The parts marked firmware/fm1-base/ are fm1-base\'s, unmodified: https://github.com/charlesvestal/fm1-base, MPL-2.0.\n// The source of the rest: https://github.com/spippoli/strudelino/tree/main/site',
  },
});
const html = readFileSync('src/install.html', 'utf8').replace('{{PACKAGE}}', () => JSON.stringify(meta)).replace('{{BOOTLOADER}}', () => JSON.stringify(boot));
writeFileSync(`${out}/install/index.html`, html);
for (const file of ['style.css', 'icon.svg']) copyFileSync(`src/${file}`, `${out}/install/${file}`);
cpSync(`${BASE}fonts`, `${out}/fonts`, { recursive: true });
copyFileSync('LICENSE', `${out}/install/LICENSE.txt`);
copyFileSync('../firmware/fm1-base/LICENSE', `${out}/install/LICENSE-fm1-base.txt`);

// The Library and old addresses lead to the install page. So does the front page, until the documentation has one.
const redirect = readFileSync('src/redirect.html', 'utf8');
mkdirSync(`${out}/update`);
writeFileSync(`${out}/update/index.html`, redirect.replaceAll('{{TO}}', '../install/'));
writeFileSync(`${out}/index.html`, redirect.replaceAll('{{TO}}', 'install/'));

// The words that a screen reader says for the FM-1's screen (firmware/words.tsv). Each firmware names the file it was built with, so the files of every version
// that was tagged stay, with those of this commit.
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const work = mkdtempSync(join(tmpdir(), 'strudelino-words-'));
for (const ref of [undefined, ...git('tag', '--list', 'firmware-v*').split('\n').filter(Boolean)]) {
  const words = ref ? git('show', `${ref}:firmware/words.tsv`) : readFileSync('../firmware/words.tsv', 'utf8');
  writeFileSync(join(work, 'words.tsv'), words);
  execFileSync('python3', ['../firmware/fm1-base/tools/gen_words.py', join(work, 'words.tsv'), `${out}/words`, join(work, 'words.h')]);
}
rmSync(work, { recursive: true });
writeFileSync(`${out}/.nojekyll`, '');
console.log(`${out}/install/: ${meta ? `${meta.product}, ${meta.size} bytes, SHA-256 ${meta.sha256}` : 'without a package'}`);
