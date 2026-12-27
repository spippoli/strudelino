// SPDX-License-Identifier: AGPL-3.0-or-later
// What an FM-1 runs, by the identity it answers with, and what the page can do about it. The identities are explained in
// docs/research/telling-an-fm1-with-another-firmware.md.
import { told } from '../../library/src/other.ts';

/** An identity as fm1-base's parseIdentity gives it. */
export interface Identity {
  text: string;
  model: string;
  /** M-VAVE's FM1 Open, which takes only M-VAVE's own packages */
  open?: boolean;
}

export type Found =
  /** Strudelino. Without a version: a development build */
  | { kind: 'ours'; id: string; version?: string }
  | { kind: 'official' | 'open' | 'other'; id: string; firmware: string }
  /** an update loader that takes our package: an installation that did not end */
  | { kind: 'stopped' }
  /** the update loader of M-VAVE's own firmware, which takes only M-VAVE's packages */
  | { kind: 'foreign' }
  /** something else that speaks the same protocol, such as an SMK-37. It is never written */
  | { kind: 'device'; id: string }
  | { kind: 'several' }
  /** its port is there, but another program has it */
  | { kind: 'taken' }
  | { kind: 'none' };

/** The version in one of our identities: FM-1_5466 and two digits each for X, Y and Z. undefined: a development build, or not ours. */
export function versionOf(id: string): string | undefined {
  const m = /^FM-1_5466(\d\d)(\d\d)(\d\d)$/.exec(id);
  return m ? m.slice(1).map(Number).join('.') : undefined;
}

export function whatRuns(id: Identity, port: string, foreign: (id: Identity) => boolean): Found {
  if (/^ota-/i.test(id.model)) {
    if (foreign(id)) return { kind: 'foreign' };
    return /^ota-FM-1$/i.test(id.model) ? { kind: 'stopped' } : { kind: 'device', id: id.text };
  }
  if (id.model !== 'FM-1') return { kind: 'device', id: id.text };
  if (id.open) return { kind: 'open', id: id.text, firmware: "M-VAVE's FM1 Open" };
  // A firmware of ours that is slow to give its whole identity gives the first three digits.
  if (/^FM-1_546(6\d*)?$/.test(id.text)) return { kind: 'ours', id: id.text, version: versionOf(id.text) };
  const official = /^FM-1_0(\d\d)$/.test(id.text) && id.text !== 'FM-1_099';
  return { kind: official ? 'official' : 'other', id: id.text, firmware: told(id.text, port)?.firmware ?? 'another firmware' };
}

/** -1: `a` comes before `b`. */
export function compare(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  for (let k = 0; k < 3; k++) if (x[k] !== y[k]) return x[k]! < y[k]! ? -1 : 1;
  return 0;
}

export interface Offer {
  /** what the FM-1 runs, for the user */
  says: string;
  /** what the button does. undefined: nothing can be installed now */
  button?: string;
  /** the user must say that nothing is lost before it can be pressed */
  asks?: boolean;
}

/** What the page offers when it finds this, to someone who wants version `ours` (undefined: a development build). */
export function offer(found: Found, ours: string | undefined): Offer {
  const name = `Strudelino ${ours ?? '(development build)'}`;
  switch (found.kind) {
    case 'ours': {
      const says = found.version ? `Your FM-1 runs Strudelino ${found.version}.` : 'Your FM-1 runs a development build of Strudelino.';
      if (!found.version || !ours) return { says, button: `Install ${name}` };
      const order = compare(found.version, ours);
      if (order === 0) return { says: `${says} That is the version on this page.`, button: 'Install it again' };
      return { says, button: order < 0 ? `Update to ${ours}` : `Go back to ${ours}` };
    }
    case 'official':
    case 'other':
      return { says: `Your FM-1 runs ${found.firmware}.`, button: `Install ${name}`, asks: true };
    case 'stopped':
      return { says: 'An installation on your FM-1 did not end. It waits for the rest.', button: `Go on with ${name}` };
    case 'open':
      return { says: "Your FM-1 runs M-VAVE's FM1 Open, which only takes M-VAVE's own packages. Go back to the official firmware first, further down." };
    case 'foreign':
      return { says: "Your FM-1 is in the middle of an update of M-VAVE's own firmware. Finish that one first, with M-VAVE's file, further down." };
    case 'device':
      return { says: `This is not an FM-1: it answers "${found.id}". Nothing is written to it.` };
    case 'several':
      return { says: 'There is more than one FM-1. Leave only the one to install on.' };
    case 'taken':
      return { says: 'Another program is using the FM-1. Close strudel.cc, your music programs and other pages that use it, then look again.' };
    case 'none':
      return { says: 'No FM-1 found.' };
  }
}

/**
 * Whether the official firmware can be written over this. Not when an update loader of ours waits: it writes the flash up to 0x93000, where our
 * firmware ends, while M-VAVE's V16 goes on to 0xA8071. The FM-1 would start a firmware without its end. Once a firmware runs, the package's own
 * loader writes it, all of it.
 */
export const takesOfficial = (found: Found) => ['ours', 'official', 'other', 'open', 'foreign'].includes(found.kind);
