// SPDX-License-Identifier: AGPL-3.0-or-later
// Builds the site into dist/: the install page with the package it installs, which is checked here too.
//   node build.mjs --package FILE.fwsc
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';
import { productOf, sha256hex } from '../firmware/fm1-base/web/fm1pkg.js';
import { ours } from './src/packages.ts';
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

await build({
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
const html = readFileSync('src/install.html', 'utf8').replace('{{PACKAGE}}', () => JSON.stringify(meta));
writeFileSync(`${out}/install/index.html`, html);
for (const file of ['style.css', 'icon.svg']) copyFileSync(`src/${file}`, `${out}/install/${file}`);
cpSync(`${BASE}fonts`, `${out}/fonts`, { recursive: true });
copyFileSync('LICENSE', `${out}/install/LICENSE.txt`);
copyFileSync('../firmware/fm1-base/LICENSE', `${out}/install/LICENSE-fm1-base.txt`);
writeFileSync(`${out}/.nojekyll`, '');
console.log(`${out}/install/: ${meta ? `${meta.product}, ${meta.size} bytes, SHA-256 ${meta.sha256}` : 'without a package'}`);
