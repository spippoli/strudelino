// SPDX-License-Identifier: AGPL-3.0-or-later
// Builds dist/strudelino.min.js: one file that loads no other code and contains only ours, with its source map.
// We minify it ourselves: jsDelivr would minify the default file of the package otherwise, and users would run a copy
// that no test has seen.
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { name, version, license } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));

const { metafile } = await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ['src/index.ts'],
  outfile: 'dist/strudelino.min.js',
  minify: true,
  // the map's address is absolute, since the address users write has no file path to resolve it from
  sourcemap: 'external',
  footer: { js: `//# sourceMappingURL=https://cdn.jsdelivr.net/npm/${name}@${version}/dist/strudelino.min.js.map` },
  bundle: true,
  format: 'esm',
  target: 'es2022',
  define: { LIBRARY_VERSION: JSON.stringify(version) },
  banner: { js: `// ${name} ${version}, ${license}, https://github.com/spippoli/strudelino` },
  metafile: true,
});

const foreign = Object.keys(metafile.inputs).filter((file) => !file.startsWith('src/'));
const imports = Object.values(metafile.outputs).flatMap((output) => output.imports.map(({ path }) => path));
if (foreign.length) throw new Error(`The Library contains code that is not ours: ${foreign.join(', ')}`);
if (imports.length) throw new Error(`The Library would load other code: ${imports.join(', ')}`);
