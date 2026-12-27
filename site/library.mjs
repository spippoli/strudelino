// SPDX-License-Identifier: AGPL-3.0-or-later
// The version of the Library that the pages show: the highest stable one that is published, or before there is one the highest beta. Never a trial. By the
// Library's own rule for who is offered what (library/src/newer.ts). Reads npm's answer about the package from the standard input, and prints the version, or
// nothing when there is none. Any other answer is an error: "npm does not say" is not "none is published".
//   curl --fail https://registry.npmjs.org/strudelino | node library.mjs
import { newer } from '../library/src/newer.ts';

/** `versions`: the names of all the versions on npm. */
export const pick = (versions) => newer('0.0.0', versions) ?? newer('0.0.0-trial.0', versions);

export function fromNpm(answer) {
  const { name, versions } = JSON.parse(answer);
  if (name !== 'strudelino' || typeof versions !== 'object' || !versions) throw new Error('npm did not say which versions there are');
  return pick(Object.keys(versions));
}

if (import.meta.main) {
  let text = '';
  for await (const part of process.stdin) text += part;
  console.log(fromNpm(text) ?? '');
}
