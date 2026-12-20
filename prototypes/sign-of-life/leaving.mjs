// PROTOTYPE. Does the goodbye arrive when a page leaves, and what happens when it is frozen, blocked or comes back? node leaving.mjs
import { sink, browser, tab, sleep, gaps } from './lib.mjs';
const s = sink(); await sleep(300);
const last = (n, t) => { const x = s.beats.filter((e) => e.tab === n && e.t >= t - 3000), bye = x.filter((e) => e.way === 4 && e.t >= t).map((e) => e.t - t), after = x.filter((e) => e.way !== 4 && e.t > t + 300).length; return `goodbye after ${bye.join()||'-'} ms, signs later than 300 ms: ${after}`; };
const ways = {
  close: (b, p) => b.c('Target.closeTarget', { targetId: p.targetId }),
  reload: (b, p) => p('Page.reload'),
  leave: (b, p) => p('Page.navigate', { url: 'https://example.com/' }),
  crash: (b, p) => p('Page.crash'),
  quit: (b) => b.c('Browser.close'),
};
let n = 0;
for (const [name, go] of Object.entries(ways)) {
  const b = await browser(), p = await tab(b, n); await sleep(2000); const t = Date.now(); go(b, p).catch(() => {}); await sleep(5000);
  console.log(name.padEnd(8), last(n, t));
  if (name === 'leave') { await p('Page.navigateToHistoryEntry', { entryId: (await p('Page.getNavigationHistory')).entries.at(-2).id }); const t2 = Date.now(); await sleep(5000); console.log('back     page kept alive:', await p.ev('typeof L!=="undefined"'), 'signs', gaps(s.beats, n, 3, t2, t2 + 5000).n); }
  await b.close(); n++;
}
const b = await browser(), p = await tab(b, 9); await sleep(1500);
let t = Date.now(); await p.ev('(()=>{const e=performance.now()+4000;while(performance.now()<e);})()'); await sleep(2000);
console.log('blocked 4 s: longest silence', [1, 2, 3].map((w) => gaps(s.beats, 9, w, t - 1000, t + 5500).worst).join(' '));
t = Date.now(); await p('Page.setWebLifecycleState', { state: 'frozen' }); await sleep(8000); const t1 = Date.now(); await p('Page.setWebLifecycleState', { state: 'active' }); await sleep(3000);
console.log('frozen 8 s: signs while frozen', [1, 2, 3].map((w) => gaps(s.beats, 9, w, t + 300, t1).n).join(' '), '| in the first 100 ms after', [1, 2, 3].map((w) => gaps(s.beats, 9, w, t1, t1 + 100).n).join(' '), '| in the next 3 s', [1, 2, 3].map((w) => gaps(s.beats, 9, w, t1, t1 + 3000).n).join(' '));
console.log(JSON.stringify((await p.ev('L.ev')).slice(-4)));
await b.close(); s.stop(); process.exit();
