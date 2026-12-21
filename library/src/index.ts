// SPDX-License-Identifier: AGPL-3.0-or-later
// What strudel.cc runs on `await import('…')`.
import { load } from './load.ts';
import { fromJsDelivr, lookForNewer } from './newer.ts';

/** From package.json, written in by build.mjs. */
declare const LIBRARY_VERSION: string;

if (load(globalThis, LIBRARY_VERSION)) {
  // not awaited: the check never delays loading or sound
  void lookForNewer(LIBRARY_VERSION, fromJsDelivr, (message) => (globalThis as { logger?(m: string): void }).logger?.(message));
}
