// PROTOTYPE - throwaway. Question: does turning a knob feel as if it were turning the slider in the code?
// Loaded into the unmodified strudel.cc. See README.md. Not the Library: no protocol, no error handling.
(() => {
  if (globalThis.knobProto) return;

  const opt = {
    number: 'live', // live | settle | never : when the number in the code follows the knob
    bind: 'sticky', // sticky | order : what a knob holds on to when the code changes
    undo: 'gesture', // gesture | none : does Ctrl+Z take back a knob turn
    sweep: 256, // detents for the full range, turned slowly
    accel: 'mild', // off | mild | strong
    curve: 'auto', // auto (log for wide positive ranges) | linear
  };
  const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?=\s*[,)])/i;
  const COLOURS = ['#ff6b5e', '#ffc14d', '#5fd38d', '#5db7ff'];
  const SETTLE_MS = 400;
  const view = () => globalThis.strudelMirror?.editor;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  // --- what can be turned: sliders in the code, then knob('name', ...) -------------------------------------------
  const own = new Map(); // name -> item; survives evaluation
  let ownPending = [], ownLive = [];
  globalThis.knob = (name, value, min = 0, max = 1, step) => {
    const it = own.get(name) ?? { own: name, label: name, value };
    Object.assign(it, { min, max, step });
    own.set(name, it);
    ownPending.push(it);
    return ref(() => it.value);
  };

  const realArgs = {}; // the transpiler loses negative ranges; the running code still passes them
  const inner = globalThis.sliderWithID;
  globalThis.sliderWithID = (id, value, min = 0, max = 1, step) => {
    realArgs[id] = { min, max, step };
    return inner(id, value, min, max, step);
  };

  function labelAt(v, from) { // name of the call around the slider: .lpf(slider(500)) -> lpf
    const text = v.state.sliceDoc(Math.max(0, from - 300), from);
    const names = [];
    for (let i = text.length - 1, depth = 0; i >= 0 && names.length < 2; i--) {
      if (text[i] === ')') depth++;
      else if (text[i] === '(' && depth-- === 0) {
        names.push(/([\w$]+)\s*$/.exec(text.slice(0, i))?.[1] ?? '?');
        depth = 0;
      }
    }
    const line = v.state.doc.lineAt(from).text;
    return names[1] ?? /(?:const|let|var)\s+([\w$]+)/.exec(line)?.[1] ?? 'slider';
  }

  function items() {
    const v = view();
    const deco = v?.plugin(globalThis.sliderPlugin)?.decorations;
    const found = [];
    for (const it = deco?.iter(); it?.value; it.next()) {
      const widget = it.value.widget;
      const id = `slider_${widget.originalFrom}`;
      const a = realArgs[id] ?? widget;
      found.push({
        widget, id, from: it.from, min: a.min, max: a.max, step: a.step ?? widget.step,
        label: labelAt(v, it.from), value: globalThis.sliderValues[id],
      });
    }
    return [...found, ...ownLive];
  }

  // --- bindings ----------------------------------------------------------------------------------------------------
  let page = 0;
  let slots = []; // slot -> { key, from }; KNOB n reaches slot page * 4 + n
  let lastWidgets;
  const keyOf = (it) => it.widget ?? it.own;

  function bound() {
    const list = items();
    if (globalThis.strudelMirror?.widgets !== lastWidgets) { // evaluated
      lastWidgets = globalThis.strudelMirror.widgets;
      ownLive = ownPending;
      ownPending = [];
      return bound();
    }
    if (opt.bind === 'order') {
      slots = list.map((it) => ({ key: keyOf(it), from: it.from }));
      return list;
    }
    // Sticky: same widget, else (after an evaluation) the widget now at the position the old one had.
    const free = new Set(list);
    const out = [];
    slots.forEach((s, i) => {
      const it = s && (list.find((x) => keyOf(x) === s.key) ?? list.find((x) => x.widget && x.from === s.from));
      if (it && free.delete(it)) out[i] = it;
    });
    for (const it of free) { // new sliders take the first free knob
      let i = 0;
      while (out[i]) i++;
      out[i] = it;
    }
    if (list.length) slots = Array.from(out, (it) => it && { key: keyOf(it), from: it.from });
    return out;
  }

  // --- value <-> knob position ---------------------------------------------------------------------------------------
  const isLog = (it) => opt.curve === 'auto' && it.min > 0 && it.max / it.min >= 10;
  const toPos = (it, x) =>
    isLog(it) ? Math.log(x / it.min) / Math.log(it.max / it.min) : (x - it.min) / (it.max - it.min);
  const toValue = (it, p) =>
    isLog(it) ? it.min * (it.max / it.min) ** p : it.min + p * (it.max - it.min);
  function tidy(it, x) {
    if (it.step) return clamp(Number((it.min + Math.round((x - it.min) / it.step) * it.step).toFixed(6)), it.min, it.max);
    if (isLog(it)) return clamp(Number(x.toPrecision(3)), it.min, it.max);
    const digits = Math.max(0, 3 - Math.ceil(Math.log10(it.max - it.min)));
    return clamp(Number(x.toFixed(digits)), it.min, it.max);
  }

  // --- writing ---------------------------------------------------------------------------------------------------------
  const state = new Map(); // key -> { pos, value, before, timer }
  const stats = { steps: 0, writes: 0, ms: 0, max: 0 };

  function writeText(it, text, history) {
    const v = view();
    const old = NUMBER.exec(v.state.sliceDoc(it.from, it.from + 40));
    if (!old) return false;
    const { addToHistory, userEvent } = v.state.update({}).constructor;
    it.widget.value = text;
    if (it.widget.slider) it.widget.slider.originalValue = text;
    v.dispatch({
      changes: { from: it.from, to: it.from + old[0].length, insert: text },
      annotations: history ? userEvent.of(`knob.${performance.now()}`) : addToHistory.of(false),
    });
    items().forEach((s) => s.widget && (s.widget.from = s.from));
    return true;
  }
  const readText = (it) => it.widget && NUMBER.exec(view().state.sliceDoc(it.from, it.from + 40))?.[0];

  function setValue(it, value) {
    if (it.own) return void (own.get(it.own).value = value);
    globalThis.sliderValues[it.id] = value;
    const el = it.widget.slider;
    if (el) {
      el.min = it.min;
      el.max = it.max;
      el.value = String(value);
    }
  }

  function turn(it, detents, gain) {
    const key = keyOf(it);
    const s = state.get(key) ?? {};
    state.set(key, s);
    const current = Number(it.own ? own.get(it.own).value : it.value);
    if (s.value !== current) s.pos = clamp(toPos(it, current), 0, 1); // moved by mouse or evaluation
    const oneStep = it.step ? it.step / (it.max - it.min) : 0;
    const d = oneStep > 1 / opt.sweep ? oneStep * detents : (detents * gain) / opt.sweep;
    s.pos = clamp(s.pos + d, 0, 1);
    const value = tidy(it, toValue(it, s.pos));
    s.value = value;
    stats.steps += Math.abs(detents);

    const t0 = performance.now();
    s.before ??= readText(it);
    setValue(it, value);
    if (it.widget && opt.number === 'live' && value !== current) {
      writeText(it, String(value), false);
      stats.writes++;
    }
    const ms = performance.now() - t0;
    stats.ms += (ms - stats.ms) * 0.1;
    stats.max = Math.max(stats.max, ms);
    clearTimeout(s.timer);
    s.timer = setTimeout(() => settle(key), SETTLE_MS);
  }

  const gestures = []; // { key, before, after } so that undo can bring the sound back too
  function settle(key) {
    const s = state.get(key);
    const it = items().find((x) => keyOf(x) === key);
    const before = s.before;
    s.before = undefined;
    if (!it?.widget || before === undefined || opt.number === 'never') return;
    const after = String(s.value);
    if (after === before) return;
    if (opt.undo === 'gesture') { // put the old number back unseen, then make one undoable change
      if (readText(it) !== before) writeText(it, before, false);
      writeText(items().find((x) => keyOf(x) === key), after, true);
      gestures.push({ key, before, after });
    } else if (opt.number === 'settle') writeText(it, after, false);
  }

  function followUndo() { // the number went back to one end of a past gesture: value and control go along
    if (opt.undo !== 'gesture' || opt.number === 'never') return;
    for (const it of items()) {
      if (!it.widget || state.get(it.widget)?.before !== undefined) continue;
      const text = readText(it);
      if (text === undefined || Number(text) === it.value) continue;
      if (!gestures.some((g) => g.key === it.widget && (g.before === text || g.after === text))) continue;
      setValue(it, Number(text));
      it.widget.value = text;
      if (it.widget.slider) it.widget.slider.originalValue = text;
    }
  }

  // --- knob input --------------------------------------------------------------------------------------------------------
  const pending = [0, 0, 0, 0];
  const speed = [0, 0, 0, 0].map(() => ({ t: 0, rate: 0 }));
  const gains = [1, 1, 1, 1];
  let scheduled = false;

  function knobTurn(k, detents) {
    const now = performance.now();
    const s = speed[k];
    const dt = now - s.t;
    s.rate = dt > 250 ? 0 : s.rate * 0.6 + 0.4 * ((1000 * Math.abs(detents)) / Math.max(dt, 5));
    s.t = now;
    const over = Math.max(0, s.rate - 8); // detents per second above a slow, deliberate turn
    gains[k] = opt.accel === 'off' ? 1 : 1 + Math.min(over * (opt.accel === 'mild' ? 0.06 : 0.2), opt.accel === 'mild' ? 3 : 8);
    pending[k] += detents;
    if (document.hidden) flush();
    else if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  }
  function flush() {
    scheduled = false;
    for (let k = 0; k < 4; k++) {
      if (!pending[k]) continue;
      const it = bound()[page * 4 + k]; // read again: the previous write moved positions
      if (it) turn(it, pending[k], gains[k]);
      pending[k] = 0;
    }
    draw();
  }
  function turnPage(d) {
    page = clamp(page + Math.sign(d), 0, Math.max(0, Math.ceil(bound().length / 4) - 1));
    draw();
  }

  // The stock fm1-base template has no knob CCs, but it tells a screen reader the running count of each encoder:
  // F0 7D 53 52 10 flags "K1 12" F7, as long as it gets a HELLO at least every 5 s.
  let midi = 'not connected';
  const counts = {};
  async function connect() {
    try {
      const access = await navigator.requestMIDIAccess({ sysex: true });
      const pick = (m) => [...m.values()].find((p) => /fm-?1|template/i.test(p.name));
      const input = pick(access.inputs), output = pick(access.outputs);
      if (!input || !output) return void (midi = 'FM-1 not found');
      input.addEventListener('midimessage', ({ data }) => {
        if (data[0] !== 0xf0 || data[1] !== 0x7d || data[2] !== 0x53 || data[3] !== 0x52 || data[4] !== 16) return;
        const m = /^(K[1-4]|SELECT) (-?\d+)$/.exec(String.fromCharCode(...data.slice(6, -1)));
        if (!m) return;
        const n = Number(m[2]);
        const d = n - (counts[m[1]] ?? n - 1); // the very first click has no reference: taken as +1
        counts[m[1]] = n;
        if (!d) return;
        if (m[1] === 'SELECT') turnPage(d);
        else knobTurn(Number(m[1][1]) - 1, d);
      });
      const hello = () => output.send([0xf0, 0x7d, 0x53, 0x52, 1, 1, 0xf7]);
      hello();
      setInterval(hello, 2000);
      midi = input.name;
    } catch (e) {
      midi = `MIDI refused: ${e.message}`;
    }
    draw();
  }

  // --- panel ---------------------------------------------------------------------------------------------------------------
  document.head.insertAdjacentHTML('beforeend', `<style>
    #kp{position:fixed;right:16px;bottom:16px;z-index:99999;width:400px;padding:12px;border-radius:8px;background:#17181cf2;
      color:#e8e8ea;font:12px/1.5 ui-monospace,monospace;box-shadow:0 4px 24px #000a}
    #kp .ks{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:8px 0}
    #kp .k{padding:6px;border-radius:6px;background:#25272d;border-top:3px solid;cursor:ns-resize;overflow:hidden;white-space:nowrap}
    #kp .k b{display:block;font-size:14px} #kp .bar{height:3px;background:currentColor;margin-top:4px}
    #kp label{display:flex;justify-content:space-between;margin:2px 0} #kp select,#kp button{background:#25272d;color:inherit;
      border:1px solid #444;border-radius:4px;font:inherit;padding:0 6px} #kp small{color:#9a9ca5}
    .cm-slider[data-k]::before{content:attr(data-k);color:#111;background:var(--k);border-radius:3px;padding:0 4px;
      margin-right:3px;font-size:.7em;font-weight:bold}</style>`);
  const el = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'kp' }));
  const choice = (name, text, values) =>
    `<label>${text}<select data-o="${name}">${values.map(([v, t]) => `<option value="${v}" ${opt[name] == v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  el.innerHTML = `<div><b>PROTOTYPE</b> <span class="midi"></span> <button>Connect FM-1</button></div><div class="ks"></div>
    <div class="pg"></div>` +
    choice('number', 'Number in the code', [['live', 'follows live'], ['settle', 'when the knob stops'], ['never', 'does not follow']]) +
    choice('bind', 'After an edit, a knob keeps', [['sticky', 'its slider'], ['order', 'its place in the order']]) +
    choice('undo', 'Ctrl+Z', [['gesture', 'takes back a knob turn'], ['none', 'ignores knobs']]) +
    choice('sweep', 'Clicks for full range', [[32, 32], [64, 64], [128, 128], [256, 256]]) +
    choice('accel', 'Turning fast', [['off', 'same step'], ['mild', 'up to 4x'], ['strong', 'up to 9x']]) +
    choice('curve', 'Wide ranges (100-8000)', [['auto', 'logarithmic'], ['linear', 'linear']]) +
    `<small class="st"></small>`;
  el.querySelector('button').onclick = connect;
  el.addEventListener('change', (e) => {
    const name = e.target.dataset.o;
    opt[name] = name === 'sweep' ? Number(e.target.value) : e.target.value;
    draw();
  });
  el.addEventListener('wheel', (e) => { // no FM-1 at hand: the mouse wheel over a knob is one click
    const k = e.target.closest('.k');
    if (!k) return;
    e.preventDefault();
    knobTurn(Number(k.dataset.i), e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  function draw() {
    const list = bound();
    page = clamp(page, 0, Math.max(0, Math.ceil(list.length / 4) - 1));
    document.querySelectorAll('.cm-slider[data-k]').forEach((x) => delete x.dataset.k);
    el.querySelector('.ks').innerHTML = [0, 1, 2, 3].map((k) => {
      const it = list[page * 4 + k];
      if (!it) return `<div class="k" data-i="${k}" style="color:#666">K${k + 1}<b>-</b></div>`;
      const wrap = it.widget?.slider?.parentElement;
      if (wrap) {
        wrap.dataset.k = `K${k + 1}`;
        wrap.style.setProperty('--k', COLOURS[k]);
      }
      const value = it.own ? own.get(it.own).value : it.value;
      const p = clamp(toPos(it, value), 0, 1) * 100;
      const note = it.own ? 'knob()' : readText(it) === undefined ? 'value only' : '';
      return `<div class="k" data-i="${k}" style="color:${COLOURS[k]}">K${k + 1} ${it.label}<b>${value}</b><small>${note}&nbsp;</small><div class="bar" style="width:${p}%"></div></div>`;
    }).join('');
    const pages = Math.ceil(list.length / 4);
    el.querySelector('.pg').textContent = pages > 1 ? `page ${page + 1}/${pages} (${list.length} sliders) - turn SELECT` : '';
    el.querySelector('.midi').textContent = midi;
    el.querySelector('.st').textContent = `${stats.steps} clicks, ${stats.writes} writes, ${stats.ms.toFixed(1)} ms each, worst ${stats.max.toFixed(1)} ms`;
  }
  setInterval(() => { followUndo(); draw(); }, 150);
  connect();
  globalThis.knobProto = { opt, knobTurn, turnPage, bound, items, stats, gestures, connect };
})();
