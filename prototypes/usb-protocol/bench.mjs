// PROTOTYPE. node bench.mjs OUT TEST...   tests: packets numbers clicks clock knob strudel closing | feel (stays open for the user)
// Drives the live strudel.cc in a private Chrome with a temporary profile.
import fs from 'node:fs'; import { spawn } from 'node:child_process'; import { launch, sleep } from './cdp.mjs';
const [out, ...tests] = process.argv.slice(2), feel = tests.includes('feel'); fs.mkdirSync(out, { recursive: true });
const here = new URL('.', import.meta.url).pathname, read = (f) => fs.readFileSync(here + f, 'utf8');
const strip = (s) => s.replace(/^export /gm, '').replace(/^import .*$/gm, '');
const code = `(async()=>{const P={};${strip(read('protocol.mjs'))}\n${strip(read('frames.mjs'))}\n${read('page.js')}\nreturn true})()`;
const HEAVY = `setcpm(34)
$: note("<[c2 c3 c2 eb2] [g1 g2 bb1 c2]>*4").s('supersaw').unison(7).lpf(sine.range(300,4000).slow(8)).room(.5).delay(.4).scope()
$: note("<[c4,eb4,g4,bb4] [ab3,c4,eb4,g4]>*2").s('supersaw').lpf(1200).release(.8).room(.8).phaser(2).pianoroll()
$: s("white*16").decay(.04).hpf(6000).room(.3)
$: note("c5 eb5 g5 bb5 c6 g5 eb5 bb4".fast(2)).s('triangle').delay(.6).room(.7).juxBy(.6, rev).pianoroll()`;
const b = await launch(fs.mkdtempSync(process.env.CLAUDE_JOB_DIR + '/tmp/chrome-'), 'about:blank', feel ? ['--autoplay-policy=no-user-gesture-required'] : ['--headless=new', '--mute-audio', '--autoplay-policy=no-user-gesture-required']);
const res = {}, save = (k, v) => { res[k] = v; fs.writeFileSync(`${out}/${k}.json`, JSON.stringify(v)); };
const q = (a, p) => { a = [...a].sort((x, y) => x - y); return +(a[Math.min(a.length - 1, Math.floor(p * a.length))] ?? NaN).toFixed(2); };
const dist = (a) => ({ n: a.length, min: q(a, 0), median: q(a, 0.5), p95: q(a, 0.95), p99: q(a, 0.99), max: q(a, 1) });
const card = fs.readFileSync('/proc/asound/cards', 'utf8').split('\n').find((l) => /USBPROTO/.test(l)).trim().split(/\s+/)[0];
const rec = (name, secs) => spawn('arecord', ['-q', '-D', `hw:${card},0`, '-f', 'S16_LE', '-r', '44100', '-c', '2', '-d', String(secs), `${out}/${name}.wav`], { stdio: 'inherit' });
try {
  const open = async () => { const p = await b.page('https://strudel.cc/'); await sleep(8000); await p.ev(code);
    for (const type of ['mousePressed', 'mouseReleased']) await p('Input.dispatchMouseEvent', { type, x: 500, y: 400, button: 'left', clickCount: 1 }); // Strudel starts its audio at the first click
    await sleep(1500); return p; };
  const p = await open(), ev = (s) => p.ev(`(async()=>{${s}})()`);
  const play = (c) => ev(`strudelMirror.setCode(${JSON.stringify(c)}); await strudelMirror.evaluate(); await T.sleep(3000); return strudelMirror.repl?.scheduler?.started`);
  const stop = () => ev(`strudelMirror.stop(); await T.sleep(500)`);
  const device = (load, redraw) => ev(`T.cc(1,${load});T.cc(2,${redraw});await T.sleep(300)`);
  await ev(`await T.clock()`); console.log('connected, round trip', await ev(`return T.pings.map(p=>+p.rtt.toFixed(2))`));
  if (tests.includes('packets')) { const r = []; for (const [l, d] of [[0, 0], [20, 1], [85, 1]]) { await device(l, d); for (const how of ['one', 'many', 'plain']) { const runs = []; for (let i = 0; i < 12; i++) runs.push(await ev(`return T.chord('${how}')`)); r.push({ load: l, how, ...runs[0], packets: q(runs.map((x) => x.packets), 0.5), medianMs: q(runs.map((x) => x.ms), 0.5), worstMs: q(runs.map((x) => x.ms), 1) }); } } console.table(r); save('packets', r); await device(0, 0); }
  if (tests.includes('numbers')) { const r = []; for (const [l, d] of [[20, 1], [90, 1]]) for (const rate of [200, 500]) { await device(l, d); await ev(`await T.clear()`); await ev(`await T.numbers(${rate === 200 ? 2000 : 10000},${rate})`); const s = await ev(`return T.stats()`); r.push({ load: l, perSec: rate, sent: rate === 200 ? 2000 : 10000, unique: s.unique, dup: s.dup, order: s.order, bad: s.badcheck + s.badform, leaked: s.platform, late: s.xruns, redraws: s.redraws }); console.log(JSON.stringify(r.at(-1))); } save('numbers', r); await device(0, 0); }
  if (tests.includes('clicks')) for (const [name, l, d, heavy, block] of [['idle', 0, 0, 0, 0], ['device-busy', 85, 1, 0, 0], ['page-heavy', 20, 0, 1, 0], ['both', 85, 1, 1, 0], ['page-blocked', 20, 0, 0, 1]].filter((x) => !process.env.ONLY || process.env.ONLY.includes(x[0]))) {
    await device(l, d); if (heavy) console.log('playing', await play(HEAVY), 'frames a second', await ev(`let n=0,on=1;const f=()=>{n++;on&&requestAnimationFrame(f)};f();await T.sleep(2000);on=0;return n/2`)); if (block) await ev(`T.block(100,300)`);
    await ev(`await T.clear()`); const a = rec('clicks-' + name, 56); await sleep(500); await ev(`await T.clicks(400,125)`); const s = await ev(`return T.stats()`), lg = await ev(`return T.log()`);
    const lead = lg.filter((x) => x.type === 1).map((x) => (x.b | 0) / 1000); console.log(name, 'late', s.late, 'xruns', s.xruns, 'seqgap', s.seqgap, 'lead ms', JSON.stringify(dist(lead)), 'sched err us', s.errmin / 24, s.errmax / 24, 'shift', s.shift / 24);
    save('clicks-' + name, { stats: s, lead: dist(lead) }); await ev(`T.block(0)`); if (heavy) await stop(); a.kill(); await sleep(300);
  }
  if (tests.includes('strudel')) { // clicks made by a pattern: Strudel's scheduler, its clock bridge, our clock
    await device(20, 0); const pat = (h) => `setcpm(30)\n$: note("c4*16").s('click').pan(0).proto()\n` + (h ? HEAVY.replace('setcpm(34)', '') : '');
    for (const h of [0, 1]) { const n = h ? 'strudel-heavy' : 'strudel-idle'; await play(pat(h)); await ev(`await T.clear(); T.leads.length=0`); const a = rec(n, 40); await sleep(41000); const s = await ev(`return T.stats()`), l = await ev(`return T.leads`); save(n, { stats: s, lead: dist(l) }); console.log(n, 'late', s.late, 'notes', s.notes, 'lead ms', JSON.stringify(dist(l))); await stop(); a.kill(); } }
  if (tests.includes('clock')) for (const h of [0, 1]) {
    const mins = +(process.env.MINS ?? 10), n = h ? 'clock-heavy' : 'clock-idle'; await device(h ? 60 : 20, h); await play(h ? HEAVY : 'silence'); await ev(`await T.clock()`); await sleep(mins * 60000);
    const pg = await ev(`return T.pings`); save(n, pg); console.log(n, pg.length, 'round trip ms', JSON.stringify(dist(pg.map((x) => x.rtt)))); await stop(); await device(0, 0); }
  if (tests.includes('knob')) { await ev(read('knob-slider.js')); const r = [];
    for (const [name, l, d, c, how, block] of [['idle', 20, 0, `note("a1").s('sawtooth').lpf(slider(800,100,8000)).gain(.01)`, 'now'], ['idle, value after the screen', 20, 0, `note("a1").s('sawtooth').lpf(slider(800,100,8000)).gain(.01)`, 'frame'], ['heavy pattern', 20, 0, `const cut = slider(800,100,8000)\n` + HEAVY, 'now'], ['heavy pattern, Device busy', 85, 1, `const cut = slider(800,100,8000)\n` + HEAVY, 'now'], ['page blocked 100 of 300 ms', 20, 0, `const cut = slider(800,100,8000)\nsilence`, 'now', 1]]) {
      await device(l, d); await play(c); await ev(`T.knob.value=800;knobProto.opt.accel='off';T.follow='${how}';T.knob.count=null;${block ? 'T.block(100,300);' : ''}await T.clear();T.cc(4,40);await T.sleep(30000);T.cc(4,0);await T.sleep(500);T.block(0)`);
      const lg = (await ev(`return T.log()`)).filter((x) => x.type === 2).slice(2).map((x) => x.b / 1000); r.push({ name, ...dist(lg), frames: await ev(`let n=0,on=1;const f=()=>{n++;on&&requestAnimationFrame(f)};f();await T.sleep(2000);on=0;return n/2`), slider: await ev(`return strudelMirror.code.match(/slider\\(([\\d.]+)/)?.[1]`) }); console.log(JSON.stringify(r.at(-1))); await stop(); }
    save('knob', r); await device(0, 0); }
  if (tests.includes('closing')) { const r = []; // a stock .midi() note held over the end of its page
    for (const how of ['stock', 'ours']) { const q2 = await open(); await q2.ev(`(async()=>{strudelMirror.setCode(${JSON.stringify(how === 'stock' ? `setcpm(30)\n$: note("a3").slow(2).midi('USBPROTO')` : `setcpm(30)\n$: note("a3").slow(2).proto()`)});${how === 'ours' ? 'await T.clock();' : ''}await strudelMirror.evaluate();await T.sleep(4600)})()`);
      const h0 = (await ev(`return T.stats()`)).held; await b.c('Target.closeTarget', { targetId: q2.targetId }); const held = []; for (const w of [500, 4500, 5000]) { await sleep(w); held.push((await ev(`return T.stats()`)).held); } r.push({ how, before: h0, 'after 0.5 s': held[0], 'after 5 s': held[1], 'after 10 s': held[2] }); console.log(JSON.stringify(r.at(-1))); await ev(`T.O.send([0xb0,120,0]);await T.sleep(500)`); }
    save('closing', r); }
  if (feel) { await ev(read('knob-slider.js')); await device(20, 1); const m = Math.random() < 0.5 ? 1 : 0; fs.writeFileSync(out + '/feel-key.txt', `A is ${m ? 'the Device at once' : 'through the page'}\n`);
    await play(`note("a1").s('sawtooth').lpf(slider(800,100,8000)).gain(0.0001)`); await ev(`T.knob.value=800;knobProto.opt.accel='off';T.follow='now';await T.clear();T.cc(6,${m});T.cc(5,1)`); console.log('ready: turn KNOB 1, FX switches A and B, PLAY the drone'); await sleep(+(process.env.MINS ?? 30) * 60000); }
  process.exitCode = 0;
} catch (e) { console.log('ERR', e); } finally { await b.close(); }
process.exit();
