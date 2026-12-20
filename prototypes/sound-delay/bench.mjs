// PROTOTYPE. node bench.mjs OUT NAME [--sessions N] [--secs S] [--sink PULSE_SINK] [--heavy] [--reload]
// A pattern on the live strudel.cc plays a click in the browser on the beat and a closed hat on the Device a third of a second
// later, at the time Strudel gives to outside synths. The laptop's microphone records both. SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs'; import { spawn } from 'node:child_process'; import { launch, sleep } from './cdp.mjs';
const [out, name, ...o] = process.argv.slice(2), opt = (k, d) => (o.includes(k) ? o[o.indexOf(k) + 1] : d);
fs.mkdirSync(out, { recursive: true });
const N = +opt('--sessions', 1), S = +opt('--secs', 40); if (opt('--sink')) process.env.PULSE_SINK = opt('--sink');
const setup = `(async()=>{
  const A = await navigator.requestMIDIAccess({ sysex: true }), O = [...A.outputs.values()].find((x) => /FXCOST/.test(x.name));
  if (!O) throw new Error('FXCOST not found');
  for (const [c, v] of [[120, 0], [26, 0], [17, 1]]) O.send([0xbf, c, v]);
  globalThis.D = { O, log: [] };
  Pattern.prototype.device = function () { return this.onSchedule((hap, target) => {
    const due = getClockBridge().getPerformanceTime(target), ac = getAudioContext(), ts = ac.getOutputTimestamp();
    O.send([0x99, 42, 110], due);
    D.log.push({ target, due, now: performance.now(), raw: ts.performanceTime - ts.contextTime * 1000, cur: performance.now() - ac.currentTime * 1000, out: ac.outputLatency, base: ac.baseLatency, rate: ac.sampleRate });
  }); };
  return O.name })()`;
const HEAVY = `
$: note("<[c2 c3 c2 eb2] [g1 g2 bb1 c2]>*4").s('supersaw').unison(7).lpf(sine.range(300,4000).slow(8)).room(.5).delay(.4).gain(.0001).scope()
$: note("<[c4,eb4,g4,bb4] [ab3,c4,eb4,g4]>*2").s('supersaw').lpf(1200).release(.8).room(.8).phaser(2).gain(.0001).pianoroll()`;
const code = `setcpm(60)\n$: s("white ~ ~").attack(0).decay(.006).sustain(0).hpf(3000).gain(1)\n$: note("~ c4 ~").device()` + (o.includes('--heavy') ? HEAVY : '');
for (let i = 1; i <= N; i++) {
  const b = await launch(fs.mkdtempSync(process.env.CLAUDE_JOB_DIR + '/tmp/chrome-'), 'about:blank', ['--headless=new', '--autoplay-policy=no-user-gesture-required']);
  try {
    const p = await b.page('https://strudel.cc/'); await sleep(7000);
    const dev = await p.ev(setup);
    for (const type of ['mousePressed', 'mouseReleased']) await p('Input.dispatchMouseEvent', { type, x: 500, y: 400, button: 'left', clickCount: 1 });
    await sleep(1500);
    const play = () => p.ev(`(async()=>{strudelMirror.setCode(${JSON.stringify(code)}); await strudelMirror.evaluate(); await new Promise(r=>setTimeout(r,4000)); D.log.length=0; return strudelMirror.repl?.scheduler?.started})()`);
    const started = await play(), f = `${out}/${name}-${i}`;
    const r = spawn('parecord', ['--device=@DEFAULT_SOURCE@', '--rate=48000', '--channels=2', '--format=s16le', '--file-format=wav', f + '.wav'], { stdio: 'inherit' });
    await sleep(S * 1000); r.kill('SIGINT'); const log = await p.ev('D.log'); fs.writeFileSync(f + '.json', JSON.stringify(log));
    const l = log.at(-1); console.log(name, i, dev, 'playing', started, 'notes', log.length, 'outputLatency ms', (l.out * 1000).toFixed(1), 'base', (l.base * 1000).toFixed(1), 'rate', l.rate);
    await p.ev('strudelMirror.stop()'); await sleep(300);
  } catch (e) { console.log('ERR', e); } finally { await b.close(); }
}
process.exit();
