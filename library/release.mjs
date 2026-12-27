// SPDX-License-Identifier: AGPL-3.0-or-later
// Whether a tag is a version of the Library that can be published from here (PUBLISHING.md). Prints version= and label= lines for the workflow.
//   node release.mjs library-v1.0.0
import { readFileSync } from 'node:fs';

/** The npm label for each kind of version. A trial is published by hand, and gets no tag. */
const LABELS = { '': 'latest', beta: 'next' };

export function check(tag, pkg) {
  const m = /^library-v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([a-z]+)\.(?:0|[1-9]\d*))?)$/.exec(tag);
  if (!m) throw new Error(`${tag}: a Library tag is library-vX.Y.Z or library-vX.Y.Z-beta.N`);
  const [, version, kind = ''] = m;
  if (!(kind in LABELS)) throw new Error(`${tag}: only stable versions and betas have a tag`);
  if (pkg.version !== version) throw new Error(`the tag says ${version}, and package.json says ${pkg.version}`);
  if (pkg.publishConfig?.tag !== LABELS[kind]) throw new Error(`${version} goes under "${LABELS[kind]}", and package.json says "${pkg.publishConfig?.tag}"`);
  return { version, label: LABELS[kind] };
}

if (import.meta.main) {
  try {
    const { version, label } = check(process.argv[2] ?? '', JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')));
    console.log(`version=${version}\nlabel=${label}`);
  } catch (e) {
    console.error(`FAIL  ${e.message}`);
    process.exit(1);
  }
}
