// PROTOTYPE. Runs inside strudel.cc, after protocol.mjs and frames.mjs (bench.mjs joins them). The Library's side of ADR 0005, roughly.
globalThis.T = await (async () => {
  const A = await navigator.requestMIDIAccess({ sysex: true }), f = (m) => [...m.values()].find((x) => /USBPROTO/.test(x.name));
  const I = f(A.inputs), O = f(A.outputs);
  if (!I || !O) throw new Error('USBPROTO not found');
  const now = () => performance.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const T = { O, now, sleep, pings: [], off: null, offs: [], follow: 'now', knob: { value: 800, count: null }, turned: 0, leads: [] };
  let wait = [];
  const ask = (cmd, bytes) => new Promise((r, j) => { const w = { cmd, r }; w.t = setTimeout(() => { wait = wait.filter((x) => x !== w); j(Error('no answer')); }, 5000); wait.push(w); O.send(bytes); });
  T.cc = (n, v) => O.send([0xbf, n, v]);
  T.stats = async () => stats(await ask(0x60, [0xf0, 0x7d, 0x55, 0x60, 0xf7]));
  T.log = async () => { const n = (await T.stats()).log, out = []; for (let i = 0; i * 16 < n; i++) out.push(...log(await ask(0x61, [0xf0, 0x7d, 0x55, 0x61, i >> 7, i & 127, 0xf7]))); return out; };
  T.clear = async () => { O.send([0xb0, 120, 0]); await sleep(100); T.cc(3, 1); await sleep(60); };
  // --- the shared clock: Device microseconds = page ms * 1000 + off
  let pn = 0; const sent = {};
  T.ping = () => { pn = (pn + 1) & 127; sent[pn] = now(); O.send([0xf0, 0x7d, 0x55, 1, pn, 0xf7]); };
  function pong(d, r) {
    const s = sent[d[4]], a = u35(d, 5), b = u35(d, 10); if (s === undefined) return; delete sent[d[4]];
    const p = { s, r, a, b, rtt: r - s - (b - a) / 1000, est: (a - s * 1000 + b - r * 1000) / 2 };
    T.pings.push(p);
    const best = T.pings.slice(-8).reduce((x, y) => (y.rtt < x.rtt ? y : x));
    T.off = T.off === null || T.pings.length < 8 ? best.est : T.off + (best.est - T.off) / 4; // gradually, so that a hi-hat stays even
    p.off = T.off;
  }
  T.clock = async () => { T.pings.length = 0; T.off = null; for (let i = 0; i < 10; i++) { T.ping(); await sleep(40); } T.timer ??= setInterval(T.ping, 1000); };
  // --- notes
  const seq = { seq: 0 };
  T.timed = (notes, ms) => { for (const b of bundle(notes.map((n) => note(n, (ms * 1000 + T.off) / 1e6)), seq)) O.send(b); };
  const click = (pan) => ({ part: 0, sound: 0, note: 60, length: 0.02, controls: { gain: 0.7, pan } });
  T.clicks = async (n, gap) => { // the same clicks twice: left by time stamp, right on arrival through Chrome's timer
    const t0 = now() + 400; let i = 0;
    while (i < n) { for (; i < n && t0 + i * gap < now() + 300; i++) { T.timed([click(0)], t0 + i * gap); O.send(encodeB(click(1)), t0 + i * gap); } await sleep(50); }
    await sleep(500);
  };
  const rich = (i) => ({ part: i % 4, sound: 0, note: 48 + i, length: 0.1, controls: { gain: 0.05, cutoff: 900, resonance: 8, pan: 0.5, room: 0.2, attack: 0.01, decay: 0.1, sustain: 0.5, release: 0.1, lpenv: 3, lpattack: 0.01, lpdecay: 0.1 } });
  T.chord = async (how, n = 15) => { // how: one (a send), many (sends), plain (candidate A, a send for each message)
    await T.clear(); const ns = Array.from({ length: n }, (_, i) => rich(i));
    const due = (now() * 1000 + T.off) / 1e6 + 0.2; // one due time, so the notes' leads differ by how far apart they were read
    if (how === 'one') for (const b of bundle(ns.map((x) => note(x, due)), seq)) O.send(b);
    if (how === 'many') ns.forEach((x) => O.send(bundle([note(x, due)], seq)[0]));
    if (how === 'plain') ns.forEach((x) => encodeA(x, {}).on.forEach((m) => O.send([(m[0] & 0xf0) | 5, ...m.slice(1)])));
    await sleep(400); O.send([0xb0, 120, 0]); const s = await T.stats();
    return how === 'plain' ? { msgs: s.chmsg, packets: s.chpackets, ms: ((s.chlast - s.chfirst) / 1000) } : { bytes: s.bytes - 5, packets: s.packets - 1, full: s.full, ms: ((l) => (Math.max(...l) - Math.min(...l)) / 1000)((await T.log()).filter((x) => x.type === 1).map((x) => x.b | 0)), notes: s.notes };
  };
  T.numbers = async (n, perSec, size = 54) => { // numbered frames, in clumps every 100 ms as the scheduler makes them
    const each = Math.round(perSec / 10), t0 = now(); let i = 0, k = 0;
    while (i < n) { for (let e = 0; e < each && i < n; e++, i++) O.send(testFrame(i, size)); await sleep(Math.max(0, t0 + ++k * 100 - now())); }
    await sleep(1500);
  };
  // --- a Strudel pattern on the Device
  Pattern.prototype.proto = function (sound = 1) {
    return this.onSchedule((hap, target, cps) => {
      const due = getClockBridge().getPerformanceTime(target), v = hap.value; if (!due || T.off === null) return;
      T.leads.push(due - now());
      const nn = typeof v.note === 'string' ? noteToMidi(v.note) : v.note ?? 60;
      T.timed([{ part: 0, sound: v.s === 'click' ? 0 : sound, note: nn, length: hap.duration / cps, controls: { gain: (v.gain ?? 0.5) * (v.velocity ?? 1), cutoff: v.cutoff ?? 8000, resonance: v.resonance ?? 0, pan: v.pan ?? 0.5 } }], due);
    });
  };
  // --- KNOB 1: 256 clicks for 100 to 8000. The page owns the value; the Device's own copy is only for the blind test.
  const K = T.knob, answer = (count) => { for (const b of bundle([[...live(0, 'cutoff', K.value), count]], seq)) O.send(b); };
  T.onKnob = (count) => {
    const d = K.count === null ? 1 : ((count - K.count + 64) & 127) - 64; K.count = count; T.turned += Math.abs(d);
    K.value = Math.min(8000, Math.max(100, K.value * 80 ** (d / 256)));
    if (T.follow === 'now') answer(count);
    globalThis.knobProto?.knobTurn(0, d);
    if (T.follow === 'frame') requestAnimationFrame(() => requestAnimationFrame(() => answer(count)));
  };
  I.onmidimessage = (e) => {
    const d = e.data, r = e.timeStamp;
    if (d[0] === 0xbf && d[1] === 23) return T.onKnob(d[2]);
    if (d[0] !== 0xf0 || d[1] !== 0x7d || d[2] !== 0x55) return;
    if (d[3] === 2) return pong(d, r);
    const k = wait.findIndex((w) => w.cmd === d[3]); if (k >= 0) { const [w] = wait.splice(k, 1); clearTimeout(w.t); w.r(d); }
  };
  // --- a page in trouble: blocked `on` ms of every `every`
  T.block = (on, every) => { clearInterval(T.blocker); if (on) T.blocker = setInterval(() => { const t = now(); while (now() - t < on); }, every); };
  return T;
})();
