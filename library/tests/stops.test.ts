// SPDX-License-Identifier: AGPL-3.0-or-later
// Many stops of different lengths, on the real firmware in the simulator, looking for a session lost after a stop
// (spippoli/strudelino#82). The session of src/device.ts runs here, without a browser, and both sides follow one clock
// that this file moves: hundreds of stops take a minute, and the same SEED gives the same stops.
//   STOPS=1000 SEED=7 node --test tests/stops.test.ts
// Needs `make setup simulator` in firmware/.
import assert from 'node:assert/strict';
import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { connect, type Device, PORT_NAME } from '../src/device.ts';
import { SIMULATOR } from './simulator.ts';

const STOPS = Number(process.env.STOPS ?? 40);
const SEED = Number(process.env.SEED ?? 82);
/** The Device asks every second: a page that hears nothing for longer has a silence. */
const SILENCE_MS = 1100;
const QUESTION_MS = 1000;

/** Numbers from 0 to 1, the same for the same seed (mulberry32). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** The firmware and a page on one clock, in ms, which moves only in `run`. */
class Pair {
  now = 0;
  readonly log: string[] = [];
  /** when each question reached the page, and its session */
  readonly questions: { at: number; session: number }[] = [];
  /** when the last question left the Device */
  asked = 0;
  device!: Device;
  private readonly process: ChildProcessWithoutNullStreams;
  private readonly lines: AsyncIterator<string>;
  private readonly onWire: { at: number; go: () => void }[] = [];
  private listener?: (e: { data: Uint8Array; timeStamp: number }) => void;
  private readonly travel: () => number;

  /** `travel`: ms a message takes, either way */
  constructor(travel: () => number) {
    this.travel = travel;
    this.process = spawn(SIMULATOR, ['--serve', mkdtempSync(join(tmpdir(), 'strudelino-'))]);
    this.lines = createInterface(this.process.stdout)[Symbol.asyncIterator]();
  }

  async connect() {
    const input = {
      name: PORT_NAME, state: 'connected', removeEventListener() {}, open: async () => input,
      addEventListener: (_type: string, listener: Pair['listener']) => (this.listener = listener),
    };
    const send = (data: Uint8Array) => {
      const hex = Buffer.from(data).toString('hex').toUpperCase();
      this.wire(() => this.process.stdin.write(`sx ${hex}\n`), 'out');
    };
    const access = { inputs: new Map([['in', input]]), outputs: new Map([['out', { name: PORT_NAME, state: 'connected', send }]]) };
    this.device = connect({
      midi: async () => access as unknown as MIDIAccess, log: (m) => this.log.push(m), version: '0.0.0', now: () => this.now,
    });
    await new Promise((resolve) => setImmediate(resolve)); // (MIDI access, the port's opening)
    await this.run(100);
  }

  /** `ms` of both sides, a millisecond at a time. */
  async run(ms: number) {
    for (const end = this.now + ms; this.now < end;) {
      const { lines } = await this.command('run 1', (line) => line.startsWith('ok '));
      this.now++;
      for (const line of lines) if (line.startsWith('sx F07D55')) this.fromDevice(Buffer.from(line.slice(3), 'hex'));
      while (this.onWire.length && this.onWire[0]!.at <= this.now) this.onWire.shift()!.go();
      await null; // (the notes of a pass leave in a microtask)
    }
  }

  /** The number of note records the Device has read since the last call. */
  async notes() {
    return (await this.command('expect notes_read', (line) => line === 'ok')).lines.length;
  }

  end() {
    this.process.stdin.end('quit\n');
  }

  async command(line: string, last: (line: string) => boolean) {
    this.process.stdin.write(`${line}\n`);
    const lines: string[] = [];
    for (;;) {
      const { value, done } = await this.lines.next();
      if (done) throw new Error(`The simulator ended after: ${line}`);
      if (last(value.trim())) return { lines };
      lines.push(value.trim());
    }
  }

  private readonly lastOnWire = { in: 0, out: 0 };
  /** A message that arrives after its travel, never before the one sent earlier the same way. */
  private wire(go: () => void, way: 'in' | 'out') {
    const at = (this.lastOnWire[way] = Math.max(this.lastOnWire[way], this.now + this.travel()));
    const later = this.onWire.findIndex((m) => m.at > at);
    this.onWire.splice(later < 0 ? this.onWire.length : later, 0, { at, go });
  }

  private fromDevice(data: Uint8Array) {
    const session = data[3] === 0x42 ? (data[4]! << 7) | data[5]! : undefined;
    if (session !== undefined) this.asked = this.now;
    this.wire(() => {
      if (session !== undefined) this.questions.push({ at: this.now, session });
      this.listener?.({ data, timeStamp: this.now });
    }, 'in');
  }
}

/** Plays a note every 125 ms for `ms`, as Strudel's scheduler does: every 100 ms, those due 200 to 300 ms later. */
async function play(pair: Pair, ms: number) {
  let done = pair.now + 200;
  for (const end = pair.now + ms; pair.now < end;) {
    for (const until = pair.now + 300; done < until; done += 125) {
      pair.device.play({ at: done, part: 1, sound: 'sawtooth', pitch: 45, duration: 0.125, gain: 0.8 });
    }
    await pair.run(Math.min(100, end - pair.now));
  }
}

test(`${STOPS} stops of different lengths leave the session as it was, and the notes after each play reach the Device`, async (t) => {
  const pick = random(SEED);
  const between = (from: number, to: number) => from + Math.floor(pick() * (to - from + 1));
  // mostly 1 to 3 ms, and now and then a message that takes longer
  const pair = new Pair(() => (pick() < 0.05 ? between(4, 40) : between(1, 3)));
  try {
    // the FM-1's clock also moves in the middle of the main loop's pass, which the simulator's does only when asked
    await pair.command('expect pass_ms 1', (line) => line === 'ok');
    await pair.connect();
    assert.equal(pair.device.state, 'connected');
    const seen = { nearQuestion: 0, longest: 0 };
    for (let i = 0; i < STOPS; i++) {
      await play(pair, between(300, 1300));
      // half of the stops come while a question or its answer is on its way: from 5 ms before it leaves to 10 after
      if (i % 2) {
        const to = pair.asked + QUESTION_MS + between(-5, 10) - pair.now;
        await play(pair, to > 0 ? to : to + QUESTION_MS);
        seen.nearQuestion++;
      }
      pair.device.release();
      const length = [1000, 5000, 7000, between(100, 10_000)][i % 4]! + between(-30, 30);
      await pair.run(length);
      await pair.notes();
      await play(pair, 500);
      assert.ok((await pair.notes()) >= 4, `stop ${i}, of ${length} ms: the notes after it reach the Device`);
      assert.equal(pair.log.filter((line) => line.includes('Connected')).length, 1, `stop ${i}, of ${length} ms: ${pair.log.join('\n')}`);
    }
    for (const [k, q] of pair.questions.entries()) {
      if (!k) continue; // (the first may come before the hello)
      seen.longest = Math.max(seen.longest, q.at - pair.questions[k - 1]!.at);
      assert.notEqual(q.session, 0, `the session was lost at ${q.at} ms`);
    }
    assert.ok(seen.longest <= SILENCE_MS, `nothing reached the page for ${seen.longest} ms`);
    t.diagnostic(`${STOPS} stops, ${seen.nearQuestion} around a question, in ${Math.round(pair.now / 1000)} s of the Device: ` +
      `${pair.questions.length} questions, at most ${seen.longest} ms apart`);
  } finally {
    pair.end();
  }
});
