// SPDX-License-Identifier: AGPL-3.0-or-later
// For the check of stage 6: builds two test versions of the firmware, 0.0.1 and 0.0.2, each with its install page, and serves both on this computer. It writes nothing to an
// FM-1. The pages do, when their button is pressed.
//   node bench/install.mjs [PORT]
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from '../site/serve.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BUILD = `${ROOT}firmware/build/`, OUT = `${BUILD}check-6/`;
const port = Number(process.argv[2] ?? 8000);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const [version, page] of [['0.0.1', 'old'], ['0.0.2', 'new']]) {
  execFileSync('make', ['-C', `${ROOT}firmware`, 'release', `VERSION=${version}`], { stdio: ['ignore', 'ignore', 'inherit'] });
  const file = `${OUT}strudelino-${version}.fwsc`;
  copyFileSync(`${BUILD}strudelino-${version}.fwsc`, file);
  execFileSync('node', [`${ROOT}site/build.mjs`, '--package', file, '--out', `${OUT}${page}`], { stdio: 'inherit' });
}
const { address } = await serve(OUT, port);
console.log(`
Version 0.0.1:  ${address}old/install/
Version 0.0.2:  ${address}new/install/
The packages:   ${OUT}
Ctrl+C ends it.`);
