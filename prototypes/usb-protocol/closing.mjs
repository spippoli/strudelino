// PROTOTYPE. What the FM-1 still holds after the page of a held note goes away. node closing.mjs stock|ours close|reload|quit
import fs from 'node:fs'; import { launch, sleep } from './cdp.mjs';
const [how, way] = process.argv.slice(2), here = new URL('.', import.meta.url).pathname, read = (f) => fs.readFileSync(here + f, 'utf8').replace(/^export /gm, '').replace(/^import .*$/gm, '');
const code = `(async()=>{${read('protocol.mjs')}\n${read('frames.mjs')}\n${read('page.js')}\n})()`;
const b = await launch(fs.mkdtempSync(process.env.CLAUDE_JOB_DIR + '/tmp/chrome-'), 'about:blank', ['--headless=new', '--mute-audio', '--autoplay-policy=no-user-gesture-required']);
const p = await b.page('https://strudel.cc/'); await sleep(7000); await p.ev(code);
for (const type of ['mousePressed', 'mouseReleased']) await p('Input.dispatchMouseEvent', { type, x: 500, y: 400, button: 'left', clickCount: 1 });
await sleep(1500); await p.ev('T.clock()');
const pat = `setcpm(30)\n$: note("a3").slow(2).${how === 'stock' ? "midi('USBPROTO')" : 'proto()'}`; // four seconds a note
await p.ev(`(async()=>{strudelMirror.setCode(${JSON.stringify(pat)});await strudelMirror.evaluate();await T.sleep(5600)})()`);
const before = (await p.ev('T.stats()')).held;
if (way === 'close') b.c('Target.closeTarget', { targetId: p.targetId }).catch(() => {}); else if (way === 'reload') p('Page.navigate', { url: 'about:blank' }); else b.c('Browser.close').catch(() => {});
await sleep(1500); let alive = true; try { process.kill(b.pid, 0); } catch { alive = false; }
console.log(how, way, 'held before', before, 'Chrome still running', alive); try { process.kill(b.pid); } catch {} await sleep(6000); process.exit();
