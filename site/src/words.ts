// SPDX-License-Identifier: AGPL-3.0-or-later
// The self-test's report: a line for each thing, "name: value", always the same names in the same order, so that two reports can be laid side by side. Plain text, to
// paste in public: nothing in it says who the tester is, or what else is connected.
import type { Cause, Why } from '../../library/src/notice.ts';

export type Line = [name: string, value: string];
export const TITLE = 'Strudelino self-test';
/** Goes up when a name goes away or changes its meaning, and not when one is added. */
export const FORMAT = '1';

export const report = (lines: readonly Line[]) => [TITLE, ...lines.map(([name, value]) => `${name}: ${value}`)].join('\n');

interface Told {
  userAgent: string;
  userAgentData?: {
    platform: string;
    brands: { brand: string; version: string }[];
    getHighEntropyValues?(hints: string[]): Promise<{ platformVersion?: string }>;
  };
}

/** The system and the browser, as the browser tells them to every page that asks. */
export async function computer(navigator: Told): Promise<{ system: string; browser: string }> {
  const told = navigator.userAgentData;
  if (!told) return { system: /\(([^)]*)\)/.exec(navigator.userAgent)?.[1] ?? 'not told', browser: navigator.userAgent.split(') ').at(-1)! };
  const known = told.brands.filter(({ brand }) => !/not.?a.?brand/i.test(brand)), brand = known.find(({ brand }) => brand !== 'Chromium') ?? known[0];
  const { platformVersion = '' } = (await told.getHighEntropyValues?.(['platformVersion']).catch(() => undefined)) ?? {};
  // Microsoft's numbers: 13 and up is Windows 11, and 1 to 10 is Windows 10.
  const major = parseInt(platformVersion), windows = major >= 13 ? ' 11' : major > 0 ? ' 10' : '';
  const system = told.platform === 'Windows' ? `Windows${windows}${platformVersion && ` (${platformVersion})`}` : `${told.platform} ${platformVersion}`.trim();
  return { system, browser: brand ? `${brand.brand} ${brand.version}` : 'not told' };
}

/** Why the page does not have the FM-1. Those of the notice on strudel.cc (library/src/notice.ts), for someone who is not there: a new cause needs its words here too. */
const CAUSES: Record<Exclude<Cause, 'mismatch' | 'other' | 'strudel'>, string> = {
  unsupported: 'This browser cannot reach the FM-1. Open this page in Chrome or Edge, on a computer.',
  refused: "The browser does not let this page use MIDI devices. Click the icon to the left of the address, open the site settings, allow MIDI devices, then press the button.",
  failed: 'Another program holds the FM-1. Close strudel.cc, the install page and music programs, then press the button.',
  absent: 'No FM-1 with Strudelino is connected. Switch it on, and plug it in with a USB cable that carries data: some only charge. This page finds it by itself.',
  lost: 'The FM-1 is no longer connected. Plug it in again: this page finds it by itself.',
  silent: 'The FM-1 is there, but it does not answer. Plug it in again. If that does not help, switch it off and on.',
  quiet: 'Nothing comes from the FM-1. Wait a moment, then plug it in again.',
  replaced: 'Another tab has taken the FM-1. Close it, then press the button.',
};
/** `install`: the install page helps. */
export function trouble(why: Why): { text: string; install?: boolean } {
  if (why.cause === 'other') {
    return { install: true, text: why.firmware ? `This FM-1 runs ${why.firmware}, not Strudelino. This test needs Strudelino.` : 'An update of this FM-1 did not end. Leave it on, and go on with the installation.' };
  }
  if (why.cause === 'mismatch') {
    return why.update === 'firmware' ? { install: true, text: 'The firmware of this FM-1 is too old for this test. Update it.' } : { text: 'This page is older than the firmware of this FM-1. Reload it.' };
  }
  return { text: CAUSES[why.cause as keyof typeof CAUSES], install: why.cause === 'absent' };
}
/** The same in the report. */
export const inShort = (why: Why) =>
  why.cause === 'other' ? `other firmware: ${why.firmware ?? 'an update that did not end'}` : why.cause === 'mismatch' ? `${why.update === 'firmware' ? 'firmware' : 'page'} too old` : why.cause;
