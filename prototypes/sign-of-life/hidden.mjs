// PROTOTYPE. Longest silence of each sign of life in a front, a hidden silent and a hidden playing tab. node hidden.mjs MINUTES [headed]
import { sink, browser, tab, sleep, gaps } from './lib.mjs';
const mins = +(process.argv[2] ?? 1), s = sink(), b = await browser(process.argv[3] === 'headed'); await sleep(500);
const song = 's("bd*4,hh*8").gain(0.02)';
const silent = await tab(b, 0), playing = await tab(b, 1, { play: song }), front = await tab(b, 2, { play: song });
await b.c('Target.activateTarget', { targetId: front.targetId }); await sleep(1500);
for (const [n, p] of [['silent', silent], ['playing', playing], ['front', front]]) console.log(n, await p.ev('document.visibilityState'));
const t0 = Date.now();
for (let m = 1; m <= mins; m++) { await sleep(60000); for (const [i, n] of ['hidden silent', 'hidden playing', 'front'].entries()) console.log(`min ${m}`, n.padEnd(15), ...[1, 2, 3].map((w) => { const g = gaps(s.beats, i, w, t0 + (m - 1) * 60000, t0 + m * 60000); return `${['timer', 'worker', 'answer'][w - 1]} ${g.n}/${g.worst}ms`; })); }
for (const p of [silent, playing, front]) console.log(JSON.stringify(await p.ev('L.ev')));
await b.close(); s.stop(); process.exit();
