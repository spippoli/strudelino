// SPDX-License-Identifier: AGPL-3.0-or-later
// The songs of the site's examples, whole, on the firmware in the simulator: that they have a shape, that the Device can play them, how loud they are, and
// that they stand a person: every mute, and every slider at both its ends. How they start from their links is in live-examples.test.ts, with the other
// examples. Whether they are good only an ear can say: `npm run render-songs` writes them to listen to. Needs what live-device.test.ts needs.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { chromium } from 'playwright-core';
import { KITS } from '../src/controls.ts';
import { isDrum } from '../src/notes.ts';
import type { Sent } from './offline.ts';
import * as recording from './recording.ts';
import { open, render, sliders, type Song, SONGS } from './songs.ts';

const NAMES = Object.keys(SONGS) as (keyof typeof SONGS)[];
/** On one core: how many notes, in % of all, make way before their end. As measured, and one more. */
const LOST_ON_ONE_CORE = { techno: 14, trance: 15, garage: 18, punk: 29 };
/**
 * How long the processor takes, in % of what firmware/costs.c says, while the songs are played. On 2026-12-27 an FM-1 (firmware 0.0.2, two cores) played each
 * once with no hands on it, and cut short 4 notes of techno and 9 of trance as they were then. The simulator cuts 0 and 3 at 123, 15 and 10 at 124, 19 and 32
 * at 125: at 124 in the same bars of techno, and from 125 in those of trance. This is a little more, for hands and for what else the FM-1 does.
 */
const SLOW = 128;
/** How many notes are cut short at SLOW. The FM-1 cut none of garage and punk that day: there the simulator is too strict, and these only must not grow. */
const CUT_SHORT = { techno: 0, trance: 0, garage: 16, punk: 36 };
/** And in trance with a Block muted, or a slider at an end: in its break, where a wide chord fades into the next. At 124 they are two at most. */
const WITH_HANDS: Partial<typeof CUT_SHORT> = { trance: 5 };
/** How far the songs' loudness may be from each other, and from the example "knobs", in dB. */
const APART = 1;
/** How much a slider changes some octave of the whole song, from one end to the other, in dB. (Echoes fill what is between the notes: they change less.) */
const HEARD = 2;
const LIMITED = 20 * Math.log10(0.94); // (the limiter holds back what is louder)

const dir = mkdtempSync(join(tmpdir(), 'strudelino-'));
const songs = new Map<string, Song>();
/** Each song with one slider at one end, or all of them. */
const turned = new Map<string, { low: Sent[]; high: Sent[] }[]>();
let knobs: Song;
before(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
  try {
    await Promise.all([...NAMES, 'knobs'].map(async (name) => {
      const s = await (await open(browser))(name); // (a page for each)
      if (name === 'knobs') return void (knobs = s);
      const all = sliders(s.code), each = all.map((_, k) => [k]), ends = [];
      for (const some of [...each, each.flat()]) {
        const to = (end: 'min' | 'max') => s.turned(Object.fromEntries(some.map((k) => [k, all[k]![end]])));
        ends.push({ low: await to('min'), high: await to('max') });
      }
      songs.set(name, s);
      turned.set(name, ends);
    }));
  } finally {
    await browser.close();
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** Each song as it is, on two cores. */
const whole = new Map<string, ReturnType<typeof plays>>();
const asItIs = (name: string) => {
  if (!whole.has(name)) whole.set(name, plays(songs.get(name)!, 'whole', songs.get(name)!.notes));
  return whole.get(name)!;
};

/** Renders some notes of a song and checks what must be true whatever the hands do: at SLOW too, for a song that loses nothing there. */
async function plays(song: Song, tag: string, notes: Sent[], { cores = 2, hands = false } = {}) {
  const name = song.name as keyof typeof SONGS, slow = cores === 2 && !CUT_SHORT[name] ? SLOW : 100;
  const made = await render(join(dir, `${song.name}-${tag.replaceAll(' ', '-')}.wav`), notes, song.seconds, { cores, slow });
  const { loudness, peak } = recording.level(made.file);
  if (cores === 2) assert.deepEqual(made.held, [], `${tag}: no note makes way for another before its end`);
  assert.equal(made.late, 0, `${tag}: late blocks`);
  assert.ok(made.dropped.length <= (hands && slow === SLOW ? WITH_HANDS[name] ?? 0 : 0), `${tag}: notes cut short at ${made.dropped} s`);
  assert.ok(peak < LIMITED, `${tag}: ${peak.toFixed(1)} dBFS, the limiter would hold it back`);
  assert.ok(Math.abs(loudness + 16) < 4, `${tag}: ${loudness.toFixed(1)} LUFS`);
  return { ...made, loudness, peak };
}

describe('each song', { concurrency: 2 }, () => {
  for (const name of NAMES) {
    describe(name, { concurrency: true }, () => {
      test('has Blocks for the mute buttons, sliders for the knobs, its Kit, and a shape', () => {
        const { code, blocks, cycles, cps, notes } = songs.get(name)!;
        assert.ok(cycles >= 16 && cycles <= 32, `it goes round after ${cycles} bars`);
        assert.ok(blocks.length >= 5 && blocks.length <= 6, `${blocks} have a button each`);
        assert.deepEqual(new Set(notes.map((n) => n.block)), new Set(blocks));
        for (const n of notes) assert.equal(isDrum(n.sound) ? KITS[n.controls?.kit ?? 0] : SONGS[name], SONGS[name], 'the Kit');
        const knobs = sliders(code);
        assert.ok(knobs.length >= 2 && knobs.length <= 4);
        for (const { control, value, min, max } of knobs) assert.ok(value >= min && value <= max, control);
        // which Blocks play in each four bars: something enters, leaves and comes back
        const fours = Array.from({ length: cycles / 4 }, (_, k) => blocks.filter((b) => notes.some((n) => n.block === b && Math.floor((n.at / 1000) * cps / 4 + 1e-6) === k)).join(' '));
        assert.ok(new Set(fours).size >= 3, fours.join('\n'));
        assert.ok(blocks.some((b) => fours.some((now, k) => k && !now.split(' ').includes(b) && fours[k - 1]!.split(' ').includes(b) && fours.slice(k).some((later) => later.split(' ').includes(b)))), fours.join('\n'));
      });

      test('on two cores every note plays, as loud as the others and as the small examples, with its low end', async () => {
        const song = songs.get(name)!;
        const { file, loudness, peak, most } = await asItIs(name);
        await plays(song, 'seam', song.seam);
        const small = await render(join(dir, `${name}-knobs.wav`), knobs.notes, knobs.seconds), reference = recording.level(small.file).loudness;
        console.log(`${name}: ${song.cycles} bars, ${song.seconds.toFixed(1)} s, ${loudness.toFixed(1)} LUFS (knobs ${reference.toFixed(1)}), peak ${peak.toFixed(1)} dBFS, at most ${most.join(' and ')} % of each core`);
        assert.ok(Math.abs(loudness - reference) <= APART / 2 + 0.25, `${loudness} LUFS, knobs ${reference}`);
        const { left } = recording.readStereo(file), half = left.rate / 2;
        for (let at = 0; at + half <= left.x.length; at += half) assert.ok(recording.rms(left.x.subarray(at, at + half)) > 0.003, `silent at ${at / left.rate} s`);
        // while the kick plays, a good part of the sound is below 125 Hz
        const kick = song.blocks[0]!, bar = left.rate / song.cps;
        for (let k = 0; k < song.cycles; k += 4) {
          const hits = song.notes.filter((n) => n.block === kick && n.sound === 'bd' && Math.floor((n.at / 1000) * song.cps / 4 + 1e-6) === k / 4).length;
          if (hits < 6) continue;
          const [lowest, low, ...rest] = recording.octaves(left.x.subarray(k * bar, (k + 4) * bar), left.rate);
          const share = (lowest! + low!) / [lowest!, low!, ...rest].reduce((a, b) => a + b, 0);
          assert.ok(share > 0.3, `bars ${k} to ${k + 3}: ${(100 * share).toFixed()} % is low`);
        }
      });

      test('on a slower processor than ours, as the FM-1 can be', async () => {
        const song = songs.get(name)!, { late, dropped } = await render(join(dir, `${name}-slow.wav`), song.notes, song.seconds, { slow: SLOW });
        console.log(`${name} at ${SLOW} %: ${dropped.length} notes cut short, in bars ${dropped.map((s) => (s * song.cps).toFixed(1)).join(' ')}`);
        assert.equal(late, 0);
        assert.ok(dropped.length <= CUT_SHORT[name], `${dropped.length}`);
      });

      test('on one core it goes on, without some of its notes', async () => {
        const song = songs.get(name)!, { held } = await plays(song, 'one', song.notes, { cores: 1 }), lost = (100 * held.length) / song.notes.length;
        console.log(`${name} on one core: ${held.length} of ${song.notes.length} notes make way, ${lost.toFixed(1)} %`);
        assert.ok(lost <= LOST_ON_ONE_CORE[name], `${lost} %`);
      });

      test('without any one of its Blocks', async () => {
        const song = songs.get(name)!;
        for (const muted of song.blocks) await plays(song, `no ${muted}`, song.notes.filter(({ block }) => block !== muted), { hands: true });
      });

      test('with each slider at both its ends, and all of them: one can hear it', async () => {
        const song = songs.get(name)!, all = sliders(song.code);
        for (const [k, { low, high }] of turned.get(name)!.entries()) {
          const which = all[k] ? `${k + 1} ${all[k].control}` : 'all';
          const [a, b] = await Promise.all([plays(song, `${which} low`, low, { hands: true }), plays(song, `${which} high`, high, { hands: true })]);
          // four bars at a time, as its Block may not always play: how much an octave of the whole song changes
          const four = Math.round((4 * 44_100) / song.cps), [x, y] = [a, b].map(({ file }) => recording.read(file).x);
          const changes = Array.from({ length: song.cycles / 4 }, (_, k) => {
            const [p, q] = [x!, y!].map((all) => recording.octaves(all.subarray(k * four, (k + 1) * four), 44_100));
            return Math.max(...p!.map((energy, i) => Math.abs(10 * Math.log10(energy / q![i]!))));
          });
          console.log(`${name}, slider ${which}: ${a.loudness.toFixed(1)} to ${b.loudness.toFixed(1)} LUFS, peak at most ${Math.max(a.peak, b.peak).toFixed(1)} dBFS, an octave changes by ${changes.map((c) => c.toFixed(1)).join(' ')} dB`);
          assert.ok(Math.max(...changes) > HEARD, `${which}: ${changes} dB`);
        }
      });
    });
  }
});

test('the four are as loud as each other', async () => {
  const levels = await Promise.all(NAMES.map(async (name) => (await asItIs(name)).loudness));
  assert.ok(Math.max(...levels) - Math.min(...levels) <= APART, String(levels));
});
