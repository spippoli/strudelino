// SPDX-License-Identifier: AGPL-3.0-or-later
// The notice above the code on the live https://strudel.cc: one for each reason that leaves the Device silent, where it is, and when it goes. The
// Device is the firmware in the simulator. Needs the network, a build and `make setup simulator` in firmware/. Its pictures go to SHOTS, if given.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { type Browser, chromium, type Page } from 'playwright-core';
import { write } from './fake-device.ts';
import { ADDRESS, FILE, LOAD, wait } from './hands.ts';
import { Simulator } from './simulator.ts';
import { openStrudel } from './strudel-page.ts';

const { SHOTS } = process.env;
const SONG = `${LOAD}$: note("c3*4").s("sawtooth").lino()\n`;
const BROWSER_ONLY = `${LOAD}$: note("c3*4").s("sawtooth").gain(.1)\n`;

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(() => browser?.close());

/** strudel.cc with whatever stands in for MIDI, or the browser's own. */
async function open(prepare?: (page: Page) => Promise<unknown>, more?: Parameters<typeof openStrudel>[4]) {
  const s = await openStrudel(browser, { address: ADDRESS, file: FILE }, [], prepare, more);
  const { page } = s;
  const notice = () => page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('[data-strudelino=notice]');
    return (bar?.offsetHeight && bar.querySelector('span')!.innerText) || '';
  });
  return {
    ...s,
    notice,
    async says(what: RegExp | '', ms = 4000) {
      const deadline = Date.now() + ms;
      let now = await notice();
      while (!(what ? what.test(now) : now === '')) {
        assert.ok(Date.now() < deadline, `it says "${now}", not ${what || 'nothing'}`);
        await wait(50);
        now = await notice();
      }
    },
    /** It covers neither the code nor Strudel's header, it is whole in the window, and the keyboard is still the code's. */
    async inItsPlace(name: string) {
      const found = await page.evaluate(() => {
        const box = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
        const bar = document.querySelector('[data-strudelino=notice]')!;
        const button = bar.querySelector('button')!;
        return {
          bar: box(bar), code: box(document.querySelector('.cm-editor')!), header: box(document.querySelector('nav, header')!), button: box(button), width: innerWidth,
          role: bar.getAttribute('role'), label: button.getAttribute('aria-label'), keyboard: document.activeElement?.className.includes('cm-content'),
          text: bar.scrollWidth <= bar.clientWidth,
        };
      });
      assert.ok(found.bar.height >= 28 && found.bar.height < 140, `${found.bar.height} px high`);
      assert.ok(found.code.top >= found.bar.bottom - 0.5, 'above the code');
      assert.ok(found.bar.top >= found.header.bottom - 0.5, 'under the header');
      assert.ok(found.bar.left >= 0 && found.bar.right <= found.width + 0.5 && found.button.right <= found.width && found.text, 'whole');
      assert.ok(found.keyboard, 'the keyboard is the code');
      assert.equal(found.role, 'status');
      assert.equal(found.label, 'Close this notice');
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `notice_${name}.png`) });
    },
  };
}

/** The same with a Device in the simulator. */
async function withDevice(check: (s: Awaited<ReturnType<typeof open>>, device: Simulator) => Promise<void>) {
  const device = new Simulator();
  try {
    const s = await open((page) => device.attach(page));
    await check(s, device);
    assert.deepEqual(s.errors, []);
  } finally {
    await device.stop();
  }
}

const midi = (how: string) => (page: Page) => page.addInitScript(`Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: ${how} })`);
const NO_PORTS = midi('async () => ({ inputs: new Map(), outputs: new Map(), addEventListener() {} })');

describe('the notice', { concurrency: 4 }, () => {
  for (const [name, how, says] of [
    ['refused', midi("async () => { throw new DOMException('no', 'NotAllowedError'); }"), /this site may not use MIDI devices\. Allow them/],
    ['unsupported', (page: Page) => page.addInitScript('delete Navigator.prototype.requestMIDIAccess'), /no Web MIDI\. Use Chrome or Edge/],
    ['failed', midi("async () => { throw new DOMException('no', 'AbortError'); }"), /MIDI could not be opened\. Close other programs/],
    ['absent', NO_PORTS, /^No FM-1 with Strudelino is connected.* How to install it$/],
  ] as const) {
    test(`says why nothing plays: ${name}`, async () => {
      const s = await open(how);
      await s.evaluate(SONG);
      await s.says(says);
      await s.inItsPlace(name);
      assert.equal((await s.lino()).filter((line) => /No Device is connected/.test(line)).length, 1, 'and the log says it');
      assert.equal(await s.evalError(), undefined);
      await s.evaluate(BROWSER_ONLY);
      await s.says('');
      assert.deepEqual(s.errors, []);
    });
  }

  test('comes only with code for the Device, closes with a click, and is back with another reason', () =>
    withDevice(async (s, device) => {
      await s.evaluate(BROWSER_ONLY);
      await device.unplug();
      await wait(300);
      assert.equal(await s.notice(), '');
      await s.evaluate(SONG);
      await s.says(/^The FM-1 is no longer connected\. Plug it in again/);
      await s.inItsPlace('lost');
      await s.page.click('[data-strudelino=notice] button');
      assert.equal(await s.notice(), '');
      await s.page.keyboard.type('// typed'); // (the click left the keyboard with the code)
      assert.match(await s.page.evaluate(() => (globalThis as any).strudelMirror.code), /\/\/ typed/);
      await s.evaluate(SONG);
      assert.equal(await s.notice(), '', 'closed, for the same reason');
      await device.plug();
      await wait(1500);
      assert.equal(await s.notice(), '');
      await device.unplug();
      await s.says(/no longer connected/);
      await device.plug(true);
      await s.says('');
    }));

  test('says that another tab has the Device, in the tab that lost it', () =>
    withDevice(async (s, device) => {
      await s.evaluate(SONG);
      assert.equal(await s.notice(), '');
      const other = await open((page) => device.attach(page));
      await other.evaluate(SONG);
      await s.says(/^Another tab plays the FM-1.*Reload this page/);
      assert.equal(await other.notice(), '');
    }));

  test('says when nothing comes from a Device that is there, and goes when it is heard', () =>
    withDevice(async (s, device) => {
      await s.evaluate(SONG);
      device.silent('lost');
      await s.says(/^Nothing comes from the FM-1/, 9000);
      device.silent();
      await s.says('', 9000);
    }));

  test('says that an FM-1 does not answer, and which side to update when the versions do not match', () =>
    withDevice(async (s, device) => {
      device.silent('lost');
      await s.evaluate(SONG);
      await s.says(/^The FM-1 does not answer\. Is it running Strudelino\?.* How to install it$/);
      const welcome = (major: number) =>
        [...write.welcome({ major, minor: 1, session: 0, firmware: [0, 1, 0], question: 1, time: 5000, encoders: [0, 0, 0, 0, 0, 0, 0] })];
      await s.page.evaluate((data) => (globalThis as any).strudelinoDeliver(data, 0), welcome(9));
      await s.says(/needs a newer Strudelino.* New versions$/);
      assert.ok((await s.lino()).some((line) => /The Device speaks protocol 9/.test(line)));
    }));

  test('says that Strudel has changed, when the Library cannot run on it, until the code no longer names it', async () => {
    const s = await open(NO_PORTS);
    await s.page.evaluate(() => delete (globalThis as any).getClockBridge);
    await s.evaluate(SONG);
    await s.says(/^The FM-1 is silent: Strudel has changed/);
    await s.inItsPlace('strudel');
    assert.match((await s.evalError())!, /Strudel has changed/);
    await s.evaluate('$: note("c3*4").gain(.1)');
    await s.says('', 2500);
  });

  test('names what an FM-1 with another firmware runs', async () => {
    // F0, 00 59 11 with "FM-1_015" in 27 bytes and its sum in groups of seven bits, F7
    const answer = write.identity('FM-1_015');
    const s = await open(midi(`async () => {
      const heard = new Set();
      const port = { name: 'FM-1', state: 'connected', open: async () => {}, close: async () => {}, addEventListener: (_, l) => heard.add(l), removeEventListener: (_, l) => heard.delete(l) };
      const output = { ...port, send: (data) => { (globalThis.asked ??= []).push([...data]); setTimeout(() => heard.forEach((l) => l({ data: new Uint8Array(${JSON.stringify([...answer])}) })), 20); } };
      return { inputs: new Map([['a', port]]), outputs: new Map([['a', output]]), addEventListener() {} };
    }`));
    await s.evaluate(SONG);
    await s.says(/^The FM-1 runs the official firmware \(V15\), not Strudelino.* How to install it$/);
    await s.inItsPlace('other');
    assert.deepEqual(await s.page.evaluate(() => (globalThis as any).asked.length), 1);
    assert.deepEqual(s.errors, []);
  });

  for (const [name, theme, more] of [
    ['light', 'githubLight', {}],
    ['narrow', 'strudelTheme', { viewport: { width: 420, height: 700 } }],
    ['embedded', '', { address: 'https://strudel.cc/embed', viewport: { width: 700, height: 400 } }],
  ] as const) {
    test(`has its place: ${name}`, async () => {
      const s = await open(async (page) => {
        await NO_PORTS(page);
        if (theme) await page.addInitScript((t) => {
          localStorage.setItem('strudel-settingstheme', t);
          localStorage.setItem('strudel-settingsisPanelOpen', 'false'); // (in a narrow window it hides the code)
        }, theme);
      }, more);
      await s.evaluate(SONG);
      await s.says(/^No FM-1/);
      await s.inItsPlace(name);
    });
  }

  test('plays the browser lines all the same on a page where it finds no place', async () => {
    const s = await open(NO_PORTS);
    await s.page.evaluate(() => {
      const mirror = (globalThis as any).strudelMirror;
      mirror.editor = new Proxy(mirror.editor, {
        get: (editor, name) => (name === 'dom' ? undefined : typeof editor[name] === 'function' ? editor[name].bind(editor) : editor[name]),
      });
    });
    await s.evaluate(`${SONG}$: freq(440).s("sine").sustain(1).gain(.5)`);
    assert.equal(await s.notice(), '');
    assert.ok((await s.levels([440]))[0]! > -50);
    assert.ok((await s.lino()).some((line) => /No Device is connected/.test(line)));
    assert.deepEqual(s.errors, []);
  });
});
