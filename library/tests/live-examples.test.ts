// SPDX-License-Identifier: AGPL-3.0-or-later
// The site's examples (site/examples/) and Start's own code, each opened on the live https://strudel.cc by the page's own link, and played on the firmware in
// the simulator. A new example is tested without a line here: what is particular to one goes in OWN. Needs what live-device.test.ts needs, and `npm ci` in site/.
// WHOLE=1 plays the songs to their end: songs.test.ts does it much faster, without the page.
// WAVS=DIR keeps what the Device played, as a computer records it over USB: DIR/first-note.wav and so on.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright-core';
import { CONTROLS, SOUNDS } from '../src/protocol.ts';
import { readBundle } from './fake-device.ts';
import { agree, FILE, hands, wait } from './hands.ts';
import * as recording from './recording.ts';
import { Simulator } from './simulator.ts';
import { openStrudel } from './strudel-page.ts';

const SITE = fileURLToPath(new URL('../../site/', import.meta.url));
const VERSION = '1.0.0'; // (the browser gets FILE: nothing is asked to jsDelivr)
const ADDRESS = `https://cdn.jsdelivr.net/npm/strudelino@${VERSION}`;
const PLAYS_MS = process.env.WHOLE ? 62_000 : 12_000;

const dir = mkdtempSync(join(tmpdir(), 'strudelino-')); // (short: the simulator cuts a long path)
execFileSync('node', [`${SITE}build.mjs`, '--out', `${dir}/site`, '--library', VERSION], { stdio: 'pipe' });
const page = (at: string) => readFileSync(`${dir}/site/${at}index.html`, 'utf8');
/** the code that each link of a page opens, and the link */
const links = (at: string) => new Map([...page(at).matchAll(/href="(https:\/\/strudel\.cc\/#([^"]+))"/g)]
  .map(([, link, hash]) => [Buffer.from(decodeURIComponent(hash!), 'base64').toString(), link!]));

const examples = readdirSync(`${SITE}examples`).filter((file) => file.endsWith('.js')).map((file) => file.slice(0, -3));
const onPage = links('examples/');

let browser: Browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
});
after(async () => {
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
});

type Played = ReturnType<typeof hands> & { notes: (since?: number) => ReturnType<typeof readBundle>['notes'] };

/** What only one of them must do, while it plays. */
const OWN: Record<string, (s: Played) => Promise<void>> = {
  async knobs(s) {
    const said = [...page('examples/').split('<h3 ').find((part) => part.startsWith('id="four-knobs"'))!.matchAll(/<td>KNOB (\d)<\/td><td><code>(\w+)<\/code><\/td>/g)].map(([, knob, control]) => [Number(knob), control!] as const);
    assert.deepEqual(said.map(([knob]) => knob), [1, 2, 3, 4], 'the page says what each knob moves');
    const values = async () => (await s.sliders()).map(({ text }) => Number(text));
    /** the same once they stay: on a computer with few cores the last clicks can reach the page after the wait of `turn` */
    const settled = async () => {
      let now = await values();
      for (let tries = 0; tries < 20; tries++) {
        await wait(200);
        const next = await values();
        if (next.join() === now.join()) return now;
        now = next;
      }
      throw new Error(`the numbers still move: ${now}`);
    };
    /** the bytes of a control in the latest note that has it */
    const sent = (control: string, since: number) => {
      const { controls } = s.notes(since).filter((n) => n.sound === SOUNDS.sawtooth).at(-1)!;
      const at = controls.findIndex((b, i) => i % 3 === 0 && b === CONTROLS[control]!.id);
      return at < 0 ? undefined : controls.slice(at + 1, at + 3).join();
    };
    for (const [knob, control] of said) {
      assert.equal((await s.device.rows())[knob]!.split('|')[1], control, `the screen's row of KNOB ${knob}`);
      const before = await values(), was = sent(control, 0), code = await s.code();
      await s.turn(knob as 1, 24, 10);
      const now = await settled(), moved = now.map((v, k) => v !== before[k]);
      assert.deepEqual(moved, [1, 2, 3, 4].map((k) => k === knob), `KNOB ${knob} moves one number: ${before} to ${now}`);
      const written = new RegExp(`\\.${control}\\(slider\\(([\\d.]+)`);
      assert.equal(Number(written.exec(await s.code())![1]), now[knob - 1], `and it is that of ${control}`);
      assert.notEqual(written.exec(code)![1], written.exec(await s.code())![1]);
      const since = s.device.time;
      await wait(700);
      assert.notEqual(sent(control, since), was, `the FM-1 gets another ${control}`);
    }
    agree(await s.sliders(), [5, 0.02, 0.003, 0.001]);
  },

  async keys(s) {
    assert.equal(await s.device.keysPlay(), 'lead');
    const chord = [4, 7, 11, 14, 16]; // A3 C4 E4 G4 A4, with everything else
    for (const k of chord) await s.device.key(k, 100);
    await wait(2500);
    for (const k of chord) await s.device.key(k, 0);
    for (const k of [16, 14, 11, 9, 7, 6, 4, 2]) {
      await s.device.key(k, 100);
      await wait(150);
      await s.device.key(k, 0);
    }
    assert.deepEqual((await s.device.taken()).filter((how) => how === 'held'), [], 'no note makes way for the keys');

    // a key by itself: the pattern has stopped, and the keys go on
    await s.page.keyboard.press('Control+.');
    await wait(4000);
    const file = join(dir, 'key.wav');
    await s.device.record(file, true);
    await wait(300);
    await s.device.key(4, 100);
    await wait(600);
    await s.device.key(4, 0);
    await s.device.stopRecording();
    const { x, rate } = recording.read(file);
    const level = (from: number, to: number) => recording.tone(x.subarray(from * rate, to * rate), rate, 220);
    assert.ok(level(0.5, 0.8) > 0.01 && level(0.5, 0.8) > 30 * level(0, 0.2), `the key sounds: ${level(0, 0.2)}, then ${level(0.5, 0.8)}`);
  },

  async together(s) {
    const [a3, nothing] = await s.levels([220, 15_000]);
    assert.ok(a3! > -60 && a3! > nothing! + 20, `the piano plays in the browser: ${a3} dB`);
    assert.ok((await s.log()).some((line) => /^\[sampler\] load sound "piano.*done!/.test(line)), 'with its recordings');
    assert.deepEqual([...new Set(s.notes().map((n) => n.sound))].sort(), [SOUNDS.sawtooth, SOUNDS.bd, SOUNDS.cp, SOUNDS.hh].sort(), 'and the rest on the FM-1');
  },
};

/** Opens a link of the site, presses Ctrl+Enter, and checks what is true of every example. */
async function plays(name: string, link: string, code: string) {
  const device = new Simulator();
  try {
    let index = 0;
    const s = await openStrudel(browser, { address: ADDRESS, file: FILE }, [], async (p) => {
      index = await device.attach(p);
    }, { address: link });
    assert.equal(await s.page.evaluate(() => (globalThis as any).strudelMirror.code), code, 'the link opens this code');
    const file = join(dir, `${name}.wav`);
    await device.record(file, true);
    await s.page.keyboard.press('Control+Enter');
    await wait(PLAYS_MS);
    await device.stopRecording();
    if (process.env.WAVS) {
      mkdirSync(process.env.WAVS, { recursive: true });
      copyFileSync(file, join(process.env.WAVS, `${name}.wav`));
    }

    const notes = (since = 0) => device.traffic.filter((t) => t.from === index && t.at >= since && t.data[0] === 0xf0 && t.data[3] === 0x10).flatMap((t) => readBundle(t.data).notes);
    assert.ok(notes().length >= 8, `${notes().length} notes reached the Device`);
    // as loud as music is, with room for a turn of a knob, and never cut off
    const { left, right } = recording.readStereo(file);
    const peak = Math.max(...[left, right].map(({ x }) => x.reduce((most, v) => Math.max(most, Math.abs(v)), 0)));
    const { x, rate } = left, half = rate / 2, heard: number[] = [];
    for (let at = 0; at + half <= x.length; at += half) heard.push(recording.rms(x.subarray(at, at + half)));
    const first = heard.findIndex((level) => level > 0.003), level = 20 * Math.log10(recording.rms(x.subarray(first * half)));
    console.log(`${name}: ${level.toFixed(1)} dB, peak ${(20 * Math.log10(peak)).toFixed(1)} dB, from second ${first / 2}`);
    assert.ok(first >= 0 && first < 8, 'it is heard in the first seconds');
    assert.ok(heard.slice(first).every((v) => v > 0.003), 'and goes on');
    assert.ok(peak < 0.94, `the limiter would hold it back: ${peak}`);
    assert.ok(level > -26 && level < -12, `${level} dB`);

    await OWN[name]?.({ ...hands(s, device, index), notes });

    assert.equal(await s.evalError(), undefined);
    assert.deepEqual(s.errors, []);
    // everything that we say, but the welcome, is a fault or something that the Device lacks
    const said = await s.lino();
    assert.match(said[0] ?? '', /^\[lino\] Connected to the Device: /);
    assert.deepEqual(said.slice(1), []);
    assert.deepEqual((await s.log()).filter((line) => /error|not found|could not|warning/i.test(line)), []);
    assert.deepEqual((await device.taken()).filter((how) => how === 'held'), [], 'no note makes way for another before its end');
    assert.deepEqual(await device.lost(), { late: 0, dropped: 0 });
  } finally {
    await device.stop();
  }
}

test('the page has every example, each with its link', () => {
  const code = (name: string) => readFileSync(`${SITE}examples/${name}.js`, 'utf8').replace('{{LIBRARY}}', VERSION);
  assert.deepEqual([...onPage.keys()].sort(), examples.map(code).sort());
  for (const name of Object.keys(OWN)) assert.ok(examples.includes(name), `${name} is no example`);
});

describe('on the live strudel.cc, from its link', { concurrency: 3 }, () => {
  for (const [code, link] of links('')) test('Start', () => plays('start', link, code));
  for (const name of examples) {
    test(name, () => {
      const [code, link] = [...onPage].find(([code]) => code.replace(VERSION, '{{LIBRARY}}') === readFileSync(`${SITE}examples/${name}.js`, 'utf8'))!;
      return plays(name, link, code);
    });
  }
});
