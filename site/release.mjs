// SPDX-License-Identifier: AGPL-3.0-or-later
// The firmware that the page installs: the highest version among the published releases. Reads GitHub's list of releases (its REST API's JSON) from the
// standard input, and prints the tag, or nothing when there is none. A beta after 1.0 has no .fwsc, and is not for everybody.
//   gh api --paginate --slurp repos/OWNER/REPO/releases | node release.mjs
import { compare } from './src/found.ts';

export function pick(releases) {
  let best;
  for (const { tag_name: tag, draft, prerelease, assets } of releases) {
    const version = /^firmware-v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
    if (!version || draft || prerelease || !assets.some((a) => a.name === `strudelino-${version}.fwsc`)) continue;
    if (!best || compare(best, version) < 0) best = version;
  }
  return best && `firmware-v${best}`;
}

if (import.meta.main) {
  let text = '';
  for await (const part of process.stdin) text += part;
  console.log(pick(JSON.parse(text).flat()) ?? '');
}
