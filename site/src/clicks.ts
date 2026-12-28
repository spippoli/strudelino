// SPDX-License-Identifier: AGPL-3.0-or-later
// The delay step of the self-test: a tick from the browser and a knock from the Device, meant for the same moment, for an ear to say how far apart they are.
//
// The browser's goes out as Strudel's sounds do: an audio context made with nothing said about it, and a source that starts at a second of its clock. superdough on strudel.cc
// adds nothing to the second that its scheduler gives, and the scheduler gives the Library the same one. When that second is heard is what the Library itself works out
// (library/src/output.ts). So what is left between the two is what lino.latencyMs() has to make up for.
//
// Chrome's answers about its sound are up to 20 ms off in the first half minute. The Library then uses what it kept from the visit before, once it has one. Here
// nothing is kept, so the clicks wait until the answers have settled. The sound starts long before this step, so that most testers wait for nothing.
import { keepAwake } from '../../library/src/awake.ts';
import { LOOK_EVERY, looked, Output, SETTLED } from '../../library/src/output.ts';

/** More than all that lino.latencyMs() can move: with clicks closer together two of them could meet that do not belong together, and sound right. */
export const EVERY_MS = 1200;
/** How long before their time they are given out: the Device's have then at least 100 ms, also with the lowest latency. */
const AHEAD_MS = 300;
/** Chrome should have settled by then. */
const GIVE_UP_MS = 20_000;

/** What the browser says of its sound, for the report. The two latencies are in ms. */
export interface Told {
  rate: number;
  base: number;
  output: number;
}

export class Clicks {
  private readonly context = new AudioContext();
  private kept?: number;
  private readonly memory = { read: () => this.kept, write: (delay: number) => void (this.kept = delay) };
  private output = new Output(this.memory);
  /** The first `output` has learned the delay, and another begins with it, as at the next visit of strudel.cc. */
  private learned = false;
  private readonly looking: number;
  /** When it last came closer to being settled. */
  private closer = performance.now();
  private readonly changed: () => unknown;
  private said = '';

  private readonly tick: AudioBuffer;
  private out?: GainNode;
  private next = 0;
  private play?: (at: number) => void;

  /** `changed`: `left` or `fails` is another. */
  constructor(changed: () => unknown) {
    this.changed = changed;
    keepAwake(this.context);
    void this.context.resume().catch(() => {}); // (closed before it began)
    const { sampleRate } = this.context;
    this.tick = this.context.createBuffer(1, sampleRate / 50, sampleRate);
    const samples = this.tick.getChannelData(0);
    // Far above the Device's knock, and as short: apart, the ear tells which one comes first. Both are at their loudest within a millisecond, so together they are one.
    for (let i = 0; i < samples.length; i++) samples[i] = 0.5 * Math.sin((2 * Math.PI * 3200 * i) / sampleRate) * Math.exp(-i / sampleRate / 0.004);
    this.looking = window.setInterval(() => this.look(), LOOK_EVERY);
  }

  private look() {
    const now = performance.now(), rest = this.output.settles(now);
    this.output.look(looked(this.context));
    if (!this.learned) {
      if (rest > 0 && rest < SETTLED) this.closer = now;
      if (this.kept !== undefined) {
        this.learned = true;
        this.output = new Output(this.memory);
      }
    }
    if (this.play) this.pass(this.play);
    const says = `${this.left} ${this.fails}`;
    if (says !== this.said) {
      this.said = says;
      this.changed();
    }
  }

  /** The seconds until the clicks can be trusted. */
  get left() {
    return this.learned ? 0 : Math.max(1, Math.ceil(this.output.settles(performance.now()) / 1000));
  }

  /** Why the clicks do not come: the browser does not say when its sound is heard, or the clock of its sound never holds still, as on some sound outputs. */
  get fails(): 'silent' | 'unsteady' | undefined {
    const now = performance.now();
    if (this.learned || now - this.closer <= GIVE_UP_MS) return undefined;
    return this.output.settles(now) > 0 ? 'silent' : 'unsteady';
  }

  get told(): Told {
    const { sampleRate, baseLatency, outputLatency } = this.context;
    return { rate: sampleRate, base: baseLatency * 1000, output: outputLatency * 1000 };
  }

  /** From now on they come, as soon as they can be trusted. `play` gets when each of the browser's is heard, on the page's clock in ms. */
  start(play: (at: number) => void) {
    this.stop();
    this.play = play;
    this.out = new GainNode(this.context);
    this.out.connect(this.context.destination);
  }

  stop() {
    this.play = undefined;
    this.out?.disconnect(); // (those that were given out too)
    this.next = 0;
  }

  close() {
    this.stop();
    clearInterval(this.looking);
    void this.context.close().catch(() => {});
  }

  private pass(play: (at: number) => void) {
    if (!this.learned) return;
    const now = this.context.currentTime * 1000;
    while (this.next < now + AHEAD_MS) {
      if (this.next < now + AHEAD_MS - 2 * LOOK_EVERY) { // the first one, or the page was held up: not late, but later
        this.next = now + AHEAD_MS;
        continue;
      }
      const at = this.output.at(this.next / 1000, performance.now());
      if (at === undefined) return; // (a moment after it has begun)
      const source = new AudioBufferSourceNode(this.context, { buffer: this.tick });
      source.connect(this.out!);
      source.start(this.next / 1000);
      play(at);
      this.next += EVERY_MS;
    }
  }
}
