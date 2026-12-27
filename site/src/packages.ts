// SPDX-License-Identifier: AGPL-3.0-or-later
// A firmware package, checked before anything is sent to the FM-1. The format is read by fm1-base's code.
import { checkUfw, logicalImage, productOf, sha256hex, stockChecksum, ufwEntries } from '../../firmware/fm1-base/web/fm1pkg.js';
import { hasLoader } from '../../firmware/fm1-base/web/fm1ota.js';

/** What the page knows of a package it was built with (build.mjs). */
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

/** Throws when the bytes are not those that the page was built with. */
async function known(raw: Uint8Array, meta: Meta): Promise<Package> {
  const sha256 = await sha256hex(raw);
  if (raw.length !== meta.size || sha256 !== meta.sha256) throw new Error('its SHA-256 is another one');
  const product: string = productOf(raw);
  if (product !== meta.product) throw new Error(`its identity is ${product}`);
  const image: Uint8Array = logicalImage(raw);
  checkUfw(image);
  return { product, sha256, image };
}

/** Our firmware. Without its update loader it could not be left again, so it is refused. */
export async function ours(raw: Uint8Array, meta: Meta): Promise<Package> {
  const pkg = await known(raw, meta);
  if (!hasLoader(pkg.image)) throw new Error('it has no update loader');
  return pkg;
}

/** m-bootloader, which has no firmware: only what writes the boot area. */
export async function bootloader(raw: Uint8Array, meta: Meta): Promise<Package> {
  const pkg = await known(raw, meta);
  if (pkg.product !== 'FM-1_099' || 0 in ufwEntries(pkg.image)) throw new Error('it is not m-bootloader');
  return pkg;
}

/**
 * M-VAVE's own file, chosen by the user. Only the versions whose SHA-256 fm1-base knows are taken, V15 and V16: any other file can say that it is
 * M-VAVE's. The error is for the user.
 */
export async function official(raw: Uint8Array): Promise<Package> {
  let product = '';
  try {
    product = productOf(raw);
  } catch {} // (not a package at all)
  if (!/^FM-1_0\d\d$/.test(product) || product === 'FM-1_099') throw new Error("This is not M-VAVE's firmware for the FM-1. Its file is called FM-1.fwsc.");
  const sha256 = await sha256hex(raw), version = `V${Number(product.slice(5))}`;
  let pinned = false;
  try {
    pinned = stockChecksum(product, raw.length, sha256);
  } catch {
    throw new Error(`This file says that it is M-VAVE's ${version}, but it is damaged or changed. Download it again.`);
  }
  if (!pinned) throw new Error(`This file says that it is M-VAVE's ${version}. This page knows only V15 and V16, so it cannot tell whether that is true.`);
  const image: Uint8Array = logicalImage(raw);
  checkUfw(image);
  return { product, sha256, image };
}
