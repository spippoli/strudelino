// SPDX-License-Identifier: AGPL-3.0-or-later
// A firmware package, checked before anything is sent to the FM-1. The format is read by fm1-base's code.
import { checkUfw, logicalImage, productOf, sha256hex } from '../../firmware/fm1-base/web/fm1pkg.js';
import { hasLoader } from '../../firmware/fm1-base/web/fm1ota.js';

/** What the page knows of the package it installs (build.mjs). */
export interface Meta {
  file: string;
  product: string;
  sha256: string;
  size: number;
}

/** What is written to the FM-1. */
export interface Package {
  product: string;
  sha256: string;
  /** as the FM-1 reads it during an update */
  image: Uint8Array;
}

/** Throws when the bytes are not those that the page was made for. */
export async function ours(raw: Uint8Array, meta: Meta): Promise<Package> {
  const sha256 = await sha256hex(raw);
  if (raw.length !== meta.size || sha256 !== meta.sha256) throw new Error('its SHA-256 is another one');
  const product: string = productOf(raw);
  if (product !== meta.product) throw new Error(`its identity is ${product}`);
  const image: Uint8Array = logicalImage(raw);
  checkUfw(image);
  if (!hasLoader(image)) throw new Error('it has no update loader');
  return { product, sha256, image };
}
