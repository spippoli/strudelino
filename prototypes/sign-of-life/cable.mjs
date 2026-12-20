// PROTOTYPE. Prints what Chrome says while a person pulls the cable or switches the FM-1 off and on. node cable.mjs MINUTES
// "up" is the Device's own clock in ms: if it goes on from "before", the Device never restarted.
import fs from 'node:fs'; import { browser, tab, sleep } from './lib.mjs';
const onBus = () => fs.readdirSync('/sys/bus/usb/devices').some((d) => { try { return /FXCOST/.test(fs.readFileSync(`/sys/bus/usb/devices/${d}/product`, 'utf8')); } catch { return false; } });
const b = await browser(), p = await tab(b, 0, { play: 's("bd*4").gain(0.02)' });
const hid = await b.page('about:blank'); await b.c('Target.activateTarget', { targetId: hid.targetId }); // the strudel.cc tab stays hidden
const end = Date.now() + (process.argv[2] ?? 10) * 60000; let seen = 0, was = onBus(); console.log('ready; on the bus:', was);
while (Date.now() < end) {
  const now = onBus(); if (now !== was) { was = now; console.log(Date.now() % 1e7, 'USB BUS', now ? 'appeared' : 'gone'); }
  if (Date.now() % 500 < 30) { const ev = await p.ev('L.ev'); for (const e of ev.slice(seen)) { const { t, what, id, ...x } = e; console.log(t % 1e7, what, JSON.stringify(x)); } seen = ev.length; }
  await sleep(20);
}
console.log('ports now', await p.ev('[...L.A.inputs.values(),...L.A.outputs.values()].map(x=>x.name+" "+x.state+" "+x.connection).join("; ")'), 'playing', await p.ev('strudelMirror.repl.scheduler.started'));
await b.close(); process.exit();
