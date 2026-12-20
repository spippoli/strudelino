// PROTOTYPE. Runs inside strudel.cc: three ways to send a sign of life, and what Chrome says about the ports. TAB and NAME are set by the bench.
globalThis.L = await (async () => {
  const A = await navigator.requestMIDIAccess({ sysex: true }), t0 = performance.timeOrigin;
  const L = { A, ev: [], got: 0, uses: 0, errors: 0, first: null, I: null, O: null };
  const say = (what, x = {}) => L.ev.push({ t: Math.round(t0 + performance.now()), what, ...x });
  const find = (m, re) => [...m.values()].find((x) => re.test(x.name) && x.state === 'connected');
  const sink = () => find(A.outputs, /aseqdump/);
  let k = 0; const beat = (way) => { try { sink()?.send([0xb0 + TAB, way, k = (k + 1) & 127]); } catch (e) { say('send failed', { way, e: String(e) }); } };
  L.beat = beat;
  setInterval(() => beat(1), 1000);                                                                     // 1: a plain page timer
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),1000)'])));        // 2: a worker's timer
  w.onmessage = () => beat(2); w.onerror = (e) => say('worker failed', { e: e.message });
  // 3: no timer at all, the Device asks and the page answers. The app reports every 100 ms; every tenth counts as a question
  const heard = (e) => { if (e.data[0] !== 0xf0) return; const d = e.data, up = d.length > 150 ? [0, 1, 2, 3, 4].reduce((a, i) => a + d[148 + i] * 2 ** (7 * i), 0) : null; if (L.waiting) { L.waiting = false; say('heard again', { up, before: L.up }); } L.up = up; if (L.got++ % 10 === 0) { beat(3); try { L.O?.send([0xbf, 119, k]); } catch (x) { L.errors++; } } };
  L.bind = () => { // take the Device's ports if they are there, whatever objects Chrome gives
    const I = find(A.inputs, NAME), O = find(A.outputs, NAME);
    if (I && I !== L.I) { if (L.I) L.I.onmidimessage = null; I.onmidimessage = heard; L.waiting = true; say('took input', { id: I.id, same: L.ids?.[0] === I.id }); }
    if (O && O !== L.O) say('took output', { id: O.id, same: L.ids?.[1] === O.id });
    if (I && O) L.ids = [I.id, O.id]; L.I = I ?? null; L.O = O ?? null;
  };
  A.onstatechange = (e) => { if (!NAME.test(e.port.name)) return; say('statechange', { type: e.port.type, state: e.port.state, connection: e.port.connection, known: e.port === L.I || e.port === L.O }); L.bind(); };
  L.bind();
  document.addEventListener('visibilitychange', () => say(document.visibilityState));
  for (const n of ['freeze', 'resume']) document.addEventListener(n, () => say(n));
  addEventListener('pageshow', (e) => { say('pageshow', { persisted: e.persisted }); beat(5); });
  addEventListener('pagehide', (e) => { say('pagehide', { persisted: e.persisted }); beat(4); });        // 4: goodbye
  return L;
})();
