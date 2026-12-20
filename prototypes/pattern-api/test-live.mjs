// PROTOTYPE check on the live https://strudel.cc, in a separate headless Chrome with a new profile, muted and without MIDI.
// Needs playwright-core and serve.py running:  node test-live.mjs <path to playwright-core>
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { patterns, codeOf } from './patterns.mjs';
const { chromium } = await import(pathToFileURL(path.join(path.resolve(process.argv[2]), 'index.mjs')).href);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--mute-audio'] });
console.log('Chrome', browser.version(), new Date().toISOString());
const open = async (permissions) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  if (permissions) await ctx.grantPermissions(permissions, { origin: 'https://strudel.cc' });
  const p = await ctx.newPage();
  p.log = []; p.on('console', (m) => p.log.push(m.text().replace(/^%c| background-color.*$/g, ''))); p.on('pageerror', (e) => p.log.push(`PAGEERROR ${e.message}`));
  p.midi = 0; await p.exposeFunction('__midiAsked', () => { p.midi++; });
  await p.addInitScript(() => { const f = navigator.requestMIDIAccess; navigator.requestMIDIAccess = (...a) => { globalThis.__midiAsked(); return f.apply(navigator, a); }; });
  await p.goto('https://strudel.cc/'); await p.waitForFunction(() => globalThis.strudelMirror && globalThis.registerSound, null, { timeout: 60000 });
  await p.waitForTimeout(5000); await p.mouse.click(600, 400); await p.waitForTimeout(500);
  return p;
};
const run = async (p, code, ms = 4000) => {
  p.log.length = 0;
  await p.evaluate((c) => { const s = globalThis.__lino; if (s) { s.sent.length = 0; s.messages.length = 0; } strudelMirror.setCode(c); return strudelMirror.evaluate(); }, code);
  await p.waitForTimeout(ms);
};
const read = (p) => p.evaluate(() => {
  const s = globalThis.__lino; if (!s) return 'the Library is not loaded';
  const by = {}; for (const e of s.sent) if (e.who) (by[e.part] ??= new Set()).add(e.who);
  const late = s.sent.filter((e) => e.ms).map((e) => e.at).sort((a, b) => a - b);
  return { events: s.sent.length, parts: Object.entries(by).map(([k, v]) => `${k}: ${[...v]}`).join(' | '), messages: [...s.messages], last: late.length ? Math.round(late.at(-1) - performance.now()) : undefined };
});
const show = (name, x) => console.log(`\n== ${name}\n  `, typeof x === 'string' ? x : JSON.stringify(x));
const errors = (p) => [...new Set(p.log.filter((l) => /error|fail|not found|CORS|blocked|PAGEERROR/i.test(l)))].map((l) => l.slice(0, 260));

// 1. first use, with no permission given and then with it
const plain = await open(); await run(plain, codeOf(patterns[0], 'A'), 3000);
show('first load, local network permission not answered', { state: await read(plain), errors: errors(plain) }); await plain.context().close();

const p = await open(['local-network-access', 'loopback-network'].slice(0, 1));
for (const pat of patterns) for (const v of ['A', 'B', 'C']) {
  await run(p, codeOf(pat, v)); show(`${pat.id} ${v}`, { ...(await read(p)), errors: errors(p) });
  if (process.argv[3]) await p.screenshot({ path: path.join(process.argv[3], `${pat.id}-${v}.png`) });
  if (pat.id === 'keys') {
    const r = await p.evaluate(async () => {
      const s = globalThis.__lino, n = s.sent.length, wait = (ms) => new Promise((f) => setTimeout(f, ms));
      for (const k of ['c3', 'g3']) linoPress(k); await wait(2500); const down = s.sent.slice(n); for (const k of ['c3', 'g3']) linoRelease(k);
      await wait(50); return { how: [...new Set(down.map((e) => `${e.how} ${e.s} ${e.part} ${e.note ?? ''}`))], off: s.sent.filter((e) => e.off).map((e) => `${e.part} ${e.off}`) };
    });
    show(`keys ${v}: c3 and g3 held for 2.5 s`, r);
  }
}
// 2. evaluate again while playing
await run(p, codeOf(patterns[4], 'A')); const before = await read(p);
await p.evaluate(async () => { for (let i = 0; i < 3; i++) await strudelMirror.evaluate(); }); await p.waitForTimeout(500);
const count = () => p.evaluate(async () => { const s = globalThis.__lino; s.sent.length = 0; await new Promise((f) => setTimeout(f, 8000)); const c = {}; for (const e of s.sent) { const k = `${e.part} ${e.s} ${e.note ?? ''} ${Math.round(e.at)}`; c[k] = (c[k] ?? 0) + 1; } return { events: s.sent.length, perSecond: s.sent.length / 8, doubled: Object.values(c).filter((x) => x > 1).length }; });
const n = await count();
show('evaluated three more times: same Parts, no doubled events', { before: before.parts, after: (await read(p)).parts, ...n, expectedPerSecond: (26 * 138) / 4 / 60 });
// Evaluations that overlap: any code with an await in it can stack its $: blocks, with or without the Library.
const COUNT = '$: s("bd*4").onSchedule(() => { globalThis.__n = (globalThis.__n ?? 0) + 1 })';
const rate = async () => { await p.evaluate(() => { globalThis.__n = 0; }); await p.waitForTimeout(6000); return p.evaluate(() => globalThis.__n / 6); };
for (const [name, l] of [['no await', ''], ['await 0, no Library', 'await 0\n'], ['load line', "await import('http://localhost:8124/lino.js')\n"]]) {
  const r = {}; await run(p, l + COUNT, 1000); r.once = await rate();
  await p.evaluate(() => Promise.all([0, 1, 2].map(() => strudelMirror.evaluate()))); await p.waitForTimeout(500); r.threeAtOnce = await rate();
  for (const gap of [0, 33, 120]) {
    await run(p, l + COUNT, 1000); await p.click('.cm-content');
    for (let i = 0; i < 3; i++) { await p.keyboard.press('Control+Enter'); await p.waitForTimeout(gap); }
    await p.waitForTimeout(500); r[`ctrlEnter3xEvery${gap}ms`] = await rate();
  }
  show(`events per second when evaluations overlap: ${name}`, r);
}
await run(p, codeOf(patterns[4], 'A'));
await run(p, codeOf(patterns[4], 'A').replace('lead:', '$:').replace('$: s(', '$: note("c3").s("triangle").lino()\n\n$: s(')); show('a block added above: the others keep their Parts', await read(p));
// 3. stop, and play again
show('stop', await p.evaluate(async () => { const s = globalThis.__lino; strudelMirror.stop(); const at = performance.now(); await new Promise((f) => setTimeout(f, 300)); const n = s.sent.length, ahead = Math.round(Math.max(...s.sent.map((e) => e.at)) - at); await new Promise((f) => setTimeout(f, 2000)); return { newEventsLater: s.sent.length - n, lastEventAfterStopMs: ahead }; }));
await run(p, codeOf(patterns[4], 'A'), 2000); show('play again', await read(p));
// 4. loads that fail while a pattern plays
const still = () => p.evaluate(async () => { const n = globalThis.__lino.sent.length; await new Promise((f) => setTimeout(f, 1500)); return globalThis.__lino.sent.length > n; });
const body = '\ns("bd*4").lino()';
for (const [name, l] of [['missing file', "await import('http://localhost:8124/nothing.js')"], ['server not reachable', "await import('http://localhost:8125/lino.js')"], ['double quotes', 'await import("http://localhost:8124/lino.js")'], ['no load line', '']]) {
  await run(p, l + body, 1500); show(`load: ${name}`, { errors: errors(p), oldPatternStillPlays: await still() });
}
const fresh = await open(['local-network-access']);
await run(fresh, 's("bd*4").lino()', 1500); show('new page without the load line', errors(fresh));
await fresh.route('**/lino.js', (r) => r.abort()); await run(fresh, codeOf(patterns[0], 'A'), 1500); show('network failure', errors(fresh));
await fresh.unroute('**/lino.js'); await run(fresh, codeOf(patterns[0], 'A'), 2500); show('same line once the network is back', { ...(await read(fresh)), errors: errors(fresh) });
await run(fresh, codeOf(patterns[0], 'A').replace('lino.js', 'lino.js?v=2'), 1500); show('a second copy from another address', { ...(await read(fresh)), errors: errors(fresh) });
const slow = await open(['local-network-access']); // a slow first download, and an impatient second Ctrl+Enter
await slow.route('**/lino.js', async (r) => { await new Promise((f) => setTimeout(f, 1500)); await r.continue(); });
await slow.evaluate((c) => strudelMirror.setCode(c), codeOf({ tempo: 120, A: '$: s("bd*4").lino()' }, 'A')); await slow.click('.cm-content');
const beats = async () => { await slow.evaluate(() => { __lino.sent.length = 0; }); await slow.waitForTimeout(6000); return slow.evaluate(() => __lino.sent.length / 6); };
for (let i = 0; i < 2; i++) { await slow.keyboard.press('Control+Enter'); await slow.waitForTimeout(400); }
await slow.waitForTimeout(4000); const twice = await beats(); await slow.keyboard.press('Control+Enter'); await slow.waitForTimeout(1000);
show('Ctrl+Enter twice during a slow first download: events per second, 2 expected', { twice, afterOneMore: await beats() });
const changed = await open(['local-network-access']); await changed.evaluate(() => { delete globalThis.getClockBridge; globalThis.getClockBridge = undefined; });
await run(changed, codeOf(patterns[0], 'A'), 1500); show('Strudel has changed', errors(changed));
console.log('\nMIDI access requested:', p.midi + fresh.midi + changed.midi, 'times');
await browser.close();
