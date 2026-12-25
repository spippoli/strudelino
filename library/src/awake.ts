// SPDX-License-Identifier: AGPL-3.0-or-later
// Keeps Chrome's audio clock from stepping. After 30 seconds with nothing but silence Chrome stops the sound card, and
// its audio clock moves by about 10 ms against the page's: Strudel's time follows it, and the Device's notes with it
// (spippoli/strudelino#80, #81). That happens when the whole pattern plays on the Device. A constant, far too small to
// be heard, is not silence to Chrome.

/** -140 dB of full scale: less than a hundredth of the last bit of 16. */
const LEVEL = 1e-7;

/** A constant goes to the output of this audio context, once for each context, from now on also while Strudel is stopped. */
const awake = new WeakSet<object>();

export function keepAwake(context: BaseAudioContext) {
  if (awake.has(context)) return;
  awake.add(context);
  const constant = context.createConstantSource();
  constant.offset.value = LEVEL;
  constant.connect(context.destination);
  constant.start();
}
