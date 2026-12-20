// PROTOTYPE, throwaway. Question: what does the user write to play the Device from a pattern?
// Runs inside the unmodified strudel.cc. The Device is fake: it shows what it would receive. No MIDI is opened.
// "lino" is a placeholder name. Three APIs live side by side here so that they can be compared on one page:
//   A  .lino(part, { fuzz })      an output, used like .midi()
//   B  all(lino)                  one line sends the whole song
//   C  .bank('lino')              the Device's sounds are Strudel sounds
const G = globalThis;
const NEEDS = ['Pattern', 'Hap', 'reify', 'registerControl', 'registerSound', 'logger', 'getPattern', 'getIsStarted', 'getTime', 'getCps', 'getClockBridge', 'getAudioContext', 'ensureMinimalOutput', 'superdough'];
const gone = NEEDS.filter((n) => G[n] === undefined);
if (gone.length) throw new Error(`[lino] strudel.cc has changed and this version of the Library cannot run on it (missing: ${gone.join(', ')}). Look for a newer version: https://example.org/lino`);

if (G.__lino) throw new Error('[lino] another copy of the Library is already running on this page. Reload the page to use this one.');

// ---------- placeholders: what the Device can do is decided in other tickets ----------
const PARTS = 4; // drums take the last one, unless the pattern says otherwise
const SYNTHS = ['sawtooth', 'supersaw', 'triangle', 'square', 'sine'];
const ALIASES = { saw: 'sawtooth', tri: 'triangle', sqr: 'square', sin: 'sine' };
const DRUMS = ['bd', 'sd', 'hh', 'oh', 'cp', 'rim', 'cr', 'rd', 'lt', 'mt', 'ht'];
const KITS = { lino: undefined, lino909: 'RolandTR909', lino808: 'RolandTR808' };
const EXTRAS = { fuzz: 'per Part, 0 to 1', drift: 'per note, 0 to 1' }; // controls without a Strudel name
const CONTROLS = new Set(('gain velocity cutoff resonance hcutoff hresonance ftype lpenv lpattack lpdecay lpsustain lprelease attack decay sustain release '
  + 'pan room size delay delaytime delayfeedback detune unison spread distort ' + Object.keys(EXTRAS).join(' ')).split(' '));
const NOT_SOUND = new Set('s n note freq bank part clip duration orbit color cps fromKeys'.split(' ')); // used elsewhere, or only for the page

// ---------- the fake Device ----------
const say = (m, type) => { st.messages.push(m); G.logger(`[lino] ${m}`, type); draw(); };
const st = (G.__lino = { version: 'prototype', messages: [], sent: [], parts: {}, warned: new Set(), sound: true, held: new Map() });
const once = (key, m, type) => { if (!st.warned.has(key)) { st.warned.add(key); say(m, type); } };
const round = (x) => (typeof x === 'number' ? +x.toPrecision(3) : x);

function send(e) { // e: { part, who, s, note, ms, at, controls, how }
  st.sent.push(e); if (st.sent.length > 5000) st.sent.shift();
  st.parts[e.part] = e;
  setTimeout(draw, Math.max(0, e.at - performance.now()));
}
function standIn(v, s, t, seconds, cps) { // the browser plays instead of the Device, so that there is something to hear
  if (!st.sound) return;
  const { part, fuzz, drift, fromKeys, ...rest } = v;
  if (fuzz) rest.distort = fuzz * 3;
  Promise.resolve(G.superdough({ ...rest, s }, t, seconds, cps)).catch((e) => once(e.message, e.message));
}

// ---------- which Part plays a sound ----------
// Runs once per evaluation: looks at the next 8 cycles, so that Parts do not depend on which sound comes first.
let seen, owners = {};
const soundOf = (v) => { const s = String(v.s ?? 'triangle').toLowerCase().replace(/^lino(909|808)?_/, ''); return ALIASES[s] ?? s; };
const isNote = (v) => ['s', 'note', 'n', 'freq'].some((k) => v[k] !== undefined);
const canPlay = (v) => !isNote(v) || SYNTHS.includes(soundOf(v)) || DRUMS.includes(soundOf(v));
// A label (bass: ...) names a Part. Without one, the sound does: $: blocks are only numbered, and numbers shift on edit.
const nameOf = (v, id) => (DRUMS.includes(soundOf(v)) ? 'drums' : id && !id.includes('$') ? id : soundOf(v));
const ours = (hap) => hap.context.lino ?? (/^lino(909|808)?_/i.test(hap.value?.bank ? `${hap.value.bank}_` : hap.value?.s) ? {} : undefined);

function plan() {
  const pattern = G.getPattern?.();
  if (!pattern || pattern === seen) return;
  seen = pattern; st.warned.clear(); st.parts = {};
  const wanted = new Set(), taken = new Set();
  const from = Math.floor(G.getTime());
  for (const hap of pattern.queryArc(from, from + 8)) {
    const o = ours(hap);
    if (!o || typeof hap.value !== 'object' || !isNote(hap.value) || !canPlay(hap.value)) continue;
    if (hap.value.part !== undefined) taken.add(Number(hap.value.part)); else wanted.add(nameOf(hap.value, o.id));
  }
  const before = owners; owners = {};
  const free = [...Array(PARTS)].map((_, i) => i + 1).filter((p) => !taken.has(p));
  const give = (name, p) => { owners[name] = p; free.splice(free.indexOf(p), 1); };
  if (wanted.has('drums') && free.length) give('drums', free.includes(PARTS) ? PARTS : free[free.length - 1]);
  for (const n of wanted) if (!owners[n] && free.includes(before[n])) give(n, before[n]); // keep the Part across evaluations
  for (const n of wanted) if (!owners[n] && free.length) give(n, free[0]);
  const left = [...wanted].filter((n) => !owners[n]);
  for (const n of left) {
    owners[n] = 1;
    say(`no Part left for "${n}": the Device has ${PARTS}. It shares Part 1.`);
  }
}
function partOf(v, id) {
  if (v.part !== undefined) {
    const p = Number(v.part);
    if (p >= 1 && p <= PARTS) return p;
    once(`part${v.part}`, `there is no Part ${v.part}: the Device has Parts 1 to ${PARTS}. Those notes are not played.`, 'error');
    return undefined;
  }
  return (owners[nameOf(v, id)] ??= DRUMS.includes(soundOf(v)) ? PARTS : 1);
}

// ---------- one event ----------
function play(v, { how, id, strict, t, at, seconds, cps }) {
  const s = soundOf(v);
  if (!canPlay(v)) return once(`s${s}`, `the Device has no sound "${s}": those notes are not played. It has: ${SYNTHS.join(' ')} ${DRUMS.join(' ')}`);
  const controls = {}, unknown = [];
  for (const k in v) if (v[k] !== undefined && !NOT_SOUND.has(k)) CONTROLS.has(k) ? (controls[k] = round(v[k])) : unknown.push(k);
  if (unknown.length && strict) return once(`c${unknown}`, `the Device has no ${unknown.map((k) => `"${k}"`).join(', ')}: "${s}" is not played until you remove it.`, 'error');
  for (const k of unknown) once(`c${k}`, `the Device has no "${k}": "${s}" plays without it.`);
  const part = partOf(v, id); if (!part) return;
  const note = DRUMS.includes(s) ? undefined : isNote(v) ? v.note ?? (v.freq ? `${round(v.freq)} Hz` : 'c2') : undefined;
  const bank = KITS[v.bank?.toLowerCase?.()] ?? (v.bank && !(v.bank.toLowerCase?.() in KITS) ? v.bank : KITS[v.s?.split('_')[0]]);
  send({ part, how, who: isNote(v) ? nameOf(v, id) : 'controls only', s: isNote(v) ? s : undefined, kit: bank, note, ms: seconds && Math.round(seconds * 1000), at, controls });
  if (isNote(v)) standIn({ ...v, bank }, s, t, seconds ?? 0.3, cps);
  return part;
}
const schedule = (how, strict) => (hap, t, cps) => {
  try {
    plan();
    hap.ensureObjectValue();
    const at = G.getClockBridge().getPerformanceTime(t); if (!at) return;
    play(hap.value, { how, strict, id: hap.context.lino?.id, t, at, seconds: hap.duration.valueOf() / cps, cps });
  } catch (e) { once(e.message, e.message, 'error'); } // nothing else reports an error from here
};
const mark = (pat) => new G.Pattern((state) => pat.query(state).map((h) => h.setContext({ ...h.context, lino: { id: state.controls.id } })));

// ---------- A: an output ----------
G.Pattern.prototype.lino = function (part, options = {}) {
  if (part && typeof part === 'object' && !G.isPattern(part)) [part, options] = [undefined, part];
  let pat = part === undefined ? this : this.part(part);
  for (const k in options) {
    if (!EXTRAS[k]) throw new Error(`.lino() has no option "${k}". It has: ${Object.keys(EXTRAS).join(', ')}`);
    pat = pat.set(G.reify(options[k]).withValue((x) => ({ [k]: x })));
  }
  G.ensureMinimalOutput();
  return mark(pat).onSchedule(schedule('A'));
};

// ---------- B: the whole song. What the Device cannot play stays in the browser ----------
G.lino = (pat) => {
  G.ensureMinimalOutput();
  const here = (h) => typeof h.value === 'object' && !h.context.dominantSchedule && canPlay(h.value) && !ours(h);
  return G.stack(mark(pat.filterHaps(here)).onSchedule(schedule('B')), pat.filterHaps((h) => !here(h)));
};
for (const k of ['part', ...Object.keys(EXTRAS)]) {
  if (typeof G.Pattern.prototype[k] === 'function') say(`Strudel now has its own "${k}": the Device uses that one.`);
  else Object.assign(G, G.registerControl(k));
}

// ---------- C: Strudel sounds ----------
for (const kit in KITS) for (const s of [...(kit === 'lino' ? [...SYNTHS, ...Object.keys(ALIASES)] : []), ...DRUMS]) {
  G.registerSound(`${kit}_${s}`, (t, value, onended, cps = 0.5) => {
    try {
      plan();
      const at = G.getClockBridge().getPerformanceTime(t); if (!at) return;
      const v = {}; for (const k in value) v[k.replace(/^lino_/, '')] = value[k];
      play({ ...v, bank: kit }, { how: 'C', strict: true, t, at, seconds: Number(value.duration), cps });
    } catch (e) { once(e.message, e.message, 'error'); }
  }, { type: 'synth', tag: 'lino' });
}
for (const k in EXTRAS) Object.assign(G, G.registerControl(`lino_${k}`));

// ---------- keys on the Device, in three ways ----------
let pressing, heldAsked = -1e9, keysPart;
// A: key presses are events, like midikeys()
G.linokeys = () => new G.Pattern((state) => (pressing ? [new G.Hap(state.span, state.span, { ...pressing }, {})] : []));
// B: the keys play this Part on the Device itself, without a trip through the browser
G.Pattern.prototype.keys = function () { return this.withHap((h) => h.setContext({ ...h.context, linoKeys: true })); };
// C: the chord held on the Device, as a pattern
G.held = (otherwise = '~') => {
  const fallback = G.reify(otherwise).withValue((v) => (typeof v === 'object' ? v : { note: v }));
  return new G.Pattern((state) => {
    heldAsked = performance.now();
    const notes = [...st.held.keys()].sort((a, b) => G.noteToMidi(a) - G.noteToMidi(b));
    return (notes.length ? G.stack(...notes.map((note) => G.pure({ note }))) : fallback).query(state);
  });
};
G.linoPress = (note, velocity = 0.8) => { // stands for a key on the Device
  st.held.set(note, undefined);
  const at = performance.now(), cps = G.getCps() ?? 0.5, t = G.getAudioContext().currentTime + 0.02;
  if (G.getIsStarted() && G.getPattern()) {
    const now = G.getTime();
    pressing = { note, velocity, fromKeys: note };
    let haps; try { haps = G.getPattern().queryArc(now, now + 1e-4, { _cps: cps }); } finally { pressing = undefined; }
    plan();
    const mine = haps.filter((h) => h.value?.fromKeys);
    if (mine.length) return st.held.set(note, mine.map((h) => play(h.value, { how: 'key through the pattern', id: h.context.lino?.id, strict: !h.context.lino, t, at, cps })).filter(Boolean));
    if (performance.now() - heldAsked < 1000) return draw();
    keysPart = undefined;
    for (const h of G.getPattern().queryArc(Math.floor(now), Math.floor(now) + 8)) if (h.context.linoKeys && h.context.lino) keysPart ??= partOf(h.value, h.context.lino.id);
  }
  const p = keysPart ?? Object.keys(st.parts)[0], last = st.parts[p];
  if (!last?.s) return say('a key was pressed, but the Device has no sound yet.');
  send({ ...last, how: 'key on the Device itself', note, ms: undefined, at });
  standIn({ ...last.controls, note }, last.s, t, 0.3, cps);
  st.held.set(note, [Number(p)]);
};
G.linoRelease = (note) => {
  for (const part of st.held.get(note) ?? []) st.sent.push({ part, how: 'key released', off: note, at: performance.now() });
  st.held.delete(note); draw();
};

// ---------- the panel ----------
let root;
function draw() {
  if (!root) return;
  const text = (e) => [e.who.padEnd(20), [e.kit, e.s].filter(Boolean).join(' '), e.note ?? '', e.how.startsWith('key') ? `<${e.how}>` : '', Object.entries(e.controls).map(([k, v]) => `${k} ${v}`).join('  ')].filter(Boolean).join('  ');
  root.querySelector('pre').textContent = [...Array(PARTS)].map((_, i) => `Part ${i + 1}  ${st.parts[i + 1] ? text(st.parts[i + 1]) : '-'}`).join('\n') + '\n\n' + st.messages.slice(-4).map((m) => `! ${m}`).join('\n');
}
if (typeof document !== 'undefined' && document.body) {
  root = document.createElement('div');
  root.style.cssText = 'position:fixed;left:12px;bottom:12px;width:min(680px,60vw);z-index:9999;background:#111;color:#eee;border:1px solid #777;padding:8px;font:12px/1.5 monospace';
  root.innerHTML = '<b>Fake Device</b> <label style="float:right"><input type="checkbox" checked> play it in the browser</label><pre style="white-space:pre-wrap;margin:6px 0"></pre><span>Hold a key: </span>';
  root.querySelector('input').onchange = (e) => { st.sound = e.target.checked; };
  for (const n of ['a2', 'c3', 'd3', 'e3', 'g3', 'a3', 'c4', 'e4']) {
    const b = document.createElement('button');
    b.textContent = n; b.style.cssText = 'margin-right:4px;padding:4px 10px;border:1px solid #777;background:#333;color:#eee';
    b.onpointerdown = () => { b.style.background = '#a50'; G.linoPress(n); };
    b.onpointerup = b.onpointerleave = () => { b.style.background = '#333'; if (st.held.has(n)) G.linoRelease(n); };
    root.append(b);
  }
  document.body.append(root);
}
say('ready. The Device is fake: nothing is sent over MIDI.');
