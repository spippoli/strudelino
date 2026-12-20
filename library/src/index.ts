// SPDX-License-Identifier: AGPL-3.0-or-later
// What strudel.cc runs on `await import('…')`.
import { load } from './load.ts';

/** From package.json, written in by build.mjs. */
declare const LIBRARY_VERSION: string;

load(globalThis, LIBRARY_VERSION);
