// PROTOTYPE. A virtual MIDI port that notes when each sign of life arrives, and strudel.cc tabs with page.js inside.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { launch, sleep } from './cdp.mjs';
export { sleep };
export function sink() {
  const p = spawn('stdbuf', ['-oL', 'aseqdump']), beats = []; let rest = '';
  p.stdout.on('data', (d) => { const t = Date.now(), ls = (rest + d).split('\n'); rest = ls.pop(); for (const l of ls) { const m = /Control change\s+(\d+), controller (\d+), value (\d+)/.exec(l); if (m) beats.push({ t, tab: +m[1], way: +m[2], k: +m[3] }); } });
  return { beats, stop: () => p.kill() };
}
export const src = (tab, name = 'FXCOST') => `(async()=>{const TAB=${tab},NAME=/${name}/;${fs.readFileSync(new URL('./page.js', import.meta.url), 'utf8')}\n})()`;
export const browser = (headed) => launch(fs.mkdtempSync(path.join(process.env.TMP_DIR ?? os.tmpdir(), 'chrome-')), 'about:blank', ['--autoplay-policy=no-user-gesture-required', ...(headed ? [] : ['--headless=new', '--mute-audio'])]);
export async function tab(b, n, { play, name } = {}) {
  const p = await b.page('https://strudel.cc/'); await sleep(7000);
  for (const type of ['mousePressed', 'mouseReleased']) await p('Input.dispatchMouseEvent', { type, x: 500, y: 400, button: 'left', clickCount: 1 });
  await p.ev(src(n, name));
  if (play) await p.ev(`(async()=>{strudelMirror.setCode(${JSON.stringify(play)});await strudelMirror.evaluate()})()`);
  return p;
}
export const gaps = (beats, tab, way, a, b) => { const x = beats.filter((e) => e.tab === tab && e.way === way && e.t >= a && e.t <= b).map((e) => e.t), g = [a, ...x, b].slice(1).map((t, i) => t - [a, ...x, b][i]); return { n: x.length, worst: Math.max(...g) }; };
