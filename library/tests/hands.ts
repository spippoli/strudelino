// SPDX-License-Identifier: AGPL-3.0-or-later
// The live strudel.cc playing on the firmware in the simulator, for the tests that have their hands on the Device.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright-core';
import type { Button } from '../src/front.ts';
import { readBundle } from './fake-device.ts';
import { Simulator } from './simulator.ts';
import { openStrudel } from './strudel-page.ts';

export const FILE = fileURLToPath(new URL('../dist/strudelino.min.js', import.meta.url));
export const ADDRESS = 'https://cdn.jsdelivr.net/npm/strudelino@0.0.0'; // (the browser gets FILE)
export const LOAD = `await import('${ADDRESS}')\n`;

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** strudel.cc playing `code`, with a connected Device. */
export async function playing(browser: Browser, code: string, check: (s: Awaited<ReturnType<typeof ready>>) => Promise<void>) {
  const device = new Simulator();
  try {
    const s = await ready(browser, device, code);
    await check(s);
    assert.equal(await s.evalError(), undefined);
    assert.deepEqual(s.errors, []);
    assert.deepEqual((await s.lino()).filter((line) => /changed|never|damaged/.test(line)), []);
  } finally {
    await device.stop();
  }
}

export async function ready(browser: Browser, device: Simulator, code: string) {
  let index = 0;
  const s = await openStrudel(browser, { address: ADDRESS, file: FILE }, [], async (page) => {
    index = await device.attach(page);
  });
  await s.evaluate(LOAD + code);
  assert.ok((await s.lino()).some((line) => line.startsWith('[lino] Connected')), 'the Device is connected');
  return hands(s, device, index);
}

/** An open strudel.cc and its Device, with hands for its knobs and buttons. `index`: what `device.attach` said. */
export function hands(s: Awaited<ReturnType<typeof openStrudel>>, device: Simulator, index: number) {
  return {
    ...s,
    device,
    /** turns a knob one click at a time, `every` ms apart, and waits until the page has them */
    async turn(knob: 1 | 2 | 3 | 4 | 'SELECT', clicks: number, every = 0) {
      for (let i = 0; i < Math.abs(clicks); i++) {
        await device.turn(knob === 'SELECT' ? knob : `KNOB ${knob}`, Math.sign(clicks));
        await wait(every);
      }
      await wait(150);
    },
    /** presses buttons one after the other, `every` ms apart, and waits until the page has them */
    async press(buttons: Button[], every = 30) {
      for (const button of buttons) {
        await device.hold(button);
        await wait(every);
        await device.hold();
        await wait(every);
      }
      await wait(300);
    },
    started: () => s.page.evaluate(() => (globalThis as any).strudelMirror.repl.scheduler.started as boolean),
    evaluations: async () => (await s.log()).filter((message) => message.startsWith('[eval]')).length,
    /** how many notes the pattern that is set has in its first cycle */
    haps: () => s.page.evaluate(() => (globalThis as any).strudelMirror.repl.scheduler.pattern.queryArc(0, 1).length as number),
    releases: () => device.traffic.filter((t) => t.from === index && t.data[0] === 0xf0 && t.data[3] === 0x10 && t.data[7] === 0x05).length,
    /** the code after the line that loads the Library */
    code: async () => (await s.page.evaluate(() => (globalThis as any).strudelMirror.code as string)).slice(LOAD.length),
    /** each slider's number in the code, its value and what its control shows. undefined: out of view */
    sliders: () => s.page.evaluate(() => {
      const g = globalThis as any;
      const v = g.strudelMirror.editor;
      const found: { text: string; value: number; control?: number; from?: number; at: number }[] = [];
      for (const all = v.plugin(g.sliderPlugin).decorations.iter(); all.value; all.next()) {
        const { widget } = all.value;
        const drawn = widget.slider?.isConnected ? widget.slider : undefined;
        found.push({
          at: all.from, text: v.state.sliceDoc(all.from, all.from + 20).split(/[,)]/)[0], value: g.sliderValues[`slider_${widget.originalFrom}`],
          control: drawn && Number(drawn.value), from: drawn?.from,
        });
      }
      return found;
    }),
    /** the lpf of the notes sent since `since`, in Hz */
    cutoffs: (since: number) => device.traffic
      .filter((t) => t.from === index && t.at >= since && t.data[0] === 0xf0 && t.data[3] === 0x10)
      .flatMap((t) => readBundle(t.data).notes.map((n) => n.controls)),
  };
}

/** Number, value and control say the same: the control only as finely as its own steps go. */
export function agree(sliders: { text: string; value: number; control?: number; from?: number; at: number }[], steps: number[]) {
  sliders.forEach(({ text, value, control, from, at }, k) => {
    assert.equal(Number(text), value, `slider ${k + 1}`);
    if (control === undefined) return;
    assert.ok(Math.abs(control - value) <= steps[k]!, `slider ${k + 1}: ${control} on the screen, ${value}`);
    assert.equal(from, at);
  });
}
