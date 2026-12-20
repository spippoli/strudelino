// PROTOTYPE. Tests 1 and 2 without a browser or ALSA's sequencer: bytes straight to the FM-1's port, which waits when the FM-1 does.
import fs from 'node:fs'; import { stats, testFrame } from './frames.mjs';
const card = fs.readFileSync('/proc/asound/cards', 'utf8').split('\n').find((l) => /USBPROTO/.test(l))?.trim().split(/\s+/)[0];
if (card === undefined) { console.log('USBPROTO is not running on a connected FM-1'); process.exit(1); }
const fd = fs.openSync(`/dev/snd/midiC${card}D0`, 'r+'), send = (b) => { const u = Uint8Array.from(b); let o = 0; while (o < u.length) o += fs.writeSync(fd, u, o); };
let buf = [], got = null;
(function read() { const b = Buffer.alloc(512); fs.read(fd, b, 0, 512, null, (e, n) => { if (e) return console.log(e.message); for (const x of b.subarray(0, n)) { if (x === 0xf0) buf = []; buf.push(x); if (x === 0xf7 && buf[3] === 0x60) got?.(stats(buf)); } read(); }); })();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), cc = (a, v) => send([0xbf, a, v]);
const query = () => new Promise((r, j) => { const t = setTimeout(() => j(Error('no answer')), 20000); got = (s) => { clearTimeout(t); r(s); }; send([0xf0, 0x7d, 0x55, 0x60, 0xf7]); });
const N = +(process.argv[2] ?? 10000), rows = [];
for (const load of [0, 20, 90]) for (const redraw of load ? [1] : [0]) for (const path of ['interrupt', 'platform']) {
  cc(1, load); cc(2, redraw); await sleep(300); cc(3, 1); await sleep(100);
  const n = path === 'interrupt' ? N : 300, x0 = (await query()).xruns, t0 = performance.now();
  for (let i = 0; i < n; i++) { const f = testFrame(i, 54); if (path === 'platform') f[2] = 0x56; send(f); }
  const t1 = performance.now(); await sleep(path === 'platform' ? 500 : 300); const s = await query();
  if (path === 'platform') for (let k = 0; k < 60 && s.platform < n; k++) { await sleep(500); Object.assign(s, await query()); if (s.platform >= n) break; }
  rows.push({ load, redraw, path, sent: n, unique: path === 'platform' ? s.platform : s.unique, dup: s.dup, order: s.order, bad: s.badcheck + s.badform, perSec: Math.round(n / (t1 - t0) * 1000), bytesPerPacket: +(s.bytes / s.packets).toFixed(1), late: s.xruns - x0, cpu: s.cpu, leaked: path === 'platform' ? '-' : s.platform });
  console.log(JSON.stringify(rows.at(-1)));
}
cc(1, 0); cc(2, 0); console.table(rows); fs.mkdirSync(process.argv[3] ?? '.', { recursive: true }); fs.writeFileSync((process.argv[3] ?? '.') + '/raw.json', JSON.stringify(rows, null, 1)); process.kill(process.pid, 'SIGKILL'); // the read still waiting would hold a normal exit
