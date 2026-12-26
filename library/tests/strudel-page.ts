// SPDX-License-Identifier: AGPL-3.0-or-later
// The live https://strudel.cc in Chrome, as the tests that need the network use it.
import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright-core';

/** Where the Library asks which versions are published. */
export const VERSIONS = 'https://data.jsdelivr.com/v1/packages/npm/strudelino';

/**
 * Makes `page` find only `versions` on jsDelivr when the Library looks for a newer one, so that tests do not depend on
 * what is published on npm.
 */
export const published = (page: Page, versions: readonly string[]) =>
  page.route(VERSIONS, (route) =>
    route.fulfill({
      json: { type: 'npm', name: 'strudelino', tags: {}, versions: versions.map((version) => ({ version, links: {} })) },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );

/**
 * Opens https://strudel.cc in a new context of `browser`, keeping Strudel's log and listening to the speakers.
 * With `serve`, the browser gets `serve.file` for any address that starts with `serve.address`, and asks nothing of it.
 * The Library finds `versions` published on jsDelivr, none by default, or with 'jsDelivr' what is really there.
 * `prepare` gets the page before it opens strudel.cc, for example to give it a Device.
 */
export async function openStrudel(
  browser: Browser,
  serve?: { address: string; file: string },
  versions: readonly string[] | 'jsDelivr' = [],
  prepare?: (page: Page) => Promise<unknown>,
  { address: at = 'https://strudel.cc/', viewport }: { address?: string; viewport?: { width: number; height: number } } = {},
) {
  const context = await browser.newContext({ serviceWorkers: 'block', ...(viewport && { viewport }) });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (serve) {
    const { address, file } = serve;
    await page.route(`${address}**`, (route) =>
      route.fulfill({ path: file, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }),
    );
  }
  if (versions !== 'jsDelivr') await published(page, versions);
  await page.addInitScript(listen);
  await prepare?.(page);
  await page.goto(at);
  await page.waitForFunction(() => {
    const g = globalThis as any;
    return g.strudelMirror && g.Pattern && g.registerSound;
  });
  await page.click('.cm-content'); // Chrome allows sound only after a click

  const log = () => page.evaluate(() => (globalThis as any).test.log as string[]);
  return {
    page,
    errors,
    log,
    lino: async () => (await log()).filter((message) => message.startsWith('[lino]')),
    /** evaluates as the user does, then lets it play for a while */
    async evaluate(code: string) {
      const evaluations = async () => (await log()).filter((message) => message.startsWith('[eval]')).length;
      const earlier = await evaluations();
      await page.evaluate((c) => (globalThis as any).strudelMirror.setCode(c), code);
      await page.keyboard.press('Control+Enter');
      const deadline = Date.now() + 15_000;
      while ((await evaluations()) === earlier) {
        assert.ok(Date.now() < deadline, 'Strudel did not evaluate the code');
        await page.waitForTimeout(50);
      }
      await page.waitForTimeout(4000);
    },
    evalError: () => page.evaluate(() => (globalThis as any).strudelMirror.repl.state.evalError?.message as string | undefined),
    /** the loudest level at each frequency over the next two seconds, in dB */
    levels: (frequencies: number[]) =>
      page.evaluate((hz) => (globalThis as any).test.levels(hz) as Promise<number[]>, frequencies),
  };
}

/** Runs in the page before Strudel: keeps its log, and listens to what reaches the speakers. */
export function listen() {
  const log: string[] = [];
  const analysers: AnalyserNode[] = [];
  document.addEventListener('strudel.log', (e) => log.push((e as CustomEvent).detail.message));

  const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown;
  const heard = new WeakMap<BaseAudioContext, AnalyserNode>();
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    if (args[0] instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      let analyser = heard.get(this.context);
      if (!analyser) {
        analyser = new AnalyserNode(this.context, { fftSize: 8192, smoothingTimeConstant: 0 });
        heard.set(this.context, analyser);
        analysers.push(analyser);
      }
      connect.call(this, analyser);
    }
    return connect.apply(this, args);
  } as typeof AudioNode.prototype.connect;

  (globalThis as any).test = {
    log,
    /** how loud (rms) the steady part of the notes of the next three seconds is: they last longer than 0.35 s */
    async level() {
      const found: number[] = [];
      const context = analysers[0]!.context;
      const tap = new AnalyserNode(context, { fftSize: 16384 });
      connect.call(analysers[0]!, tap);
      const x = new Float32Array(tap.fftSize);
      for (let i = 0; i < 75; i++) {
        await new Promise((resolve) => setTimeout(resolve, 40));
        tap.getFloatTimeDomainData(x);
        found.push(Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length));
      }
      analysers[0]!.disconnect(tap);
      return found.sort((a, b) => b - a)[10]!; // (not the very loudest, which may hold a click)
    },
    async levels(frequencies: number[]) {
      const loudest = frequencies.map(() => -200);
      for (let i = 0; i < 40; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        for (const analyser of analysers) {
          const bins = new Float32Array(analyser.frequencyBinCount);
          analyser.getFloatFrequencyData(bins);
          frequencies.forEach((hz, k) => {
            const bin = Math.round((hz * analyser.fftSize) / analyser.context.sampleRate);
            loudest[k] = Math.max(loudest[k]!, bins[bin]!);
          });
        }
      }
      return loudest;
    },
  };
}
