// PROTOTYPE. The app in fm1-base's simulator: are the frames understood? No timing means anything here.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs';
import { bundle, note, live, encodeB, TICK } from './protocol.mjs'; import { stats, u35 } from './frames.mjs';
const hex = (f) => 'sysex ' + f.map((b) => b.toString(16).padStart(2, '0')).join(' ');
const host = process.argv[2], dir = process.argv[3]; fs.mkdirSync(dir, { recursive: true });
const run = (s) => { fs.writeFileSync(dir + '/s.txt', s.join('\n') + '\n'); return execFileSync(host, [dir + '/s.txt', dir], { encoding: 'utf8' }); };
const n = (part, sound, pitch, controls) => ({ part, sound, note: pitch, length: 0.1, controls: { gain: 0.5, ...controls } });
const q = [0xf0, 0x7d, 0x55, 0x60, 0xf7];
const out = run(['midi USB BF 03 01', 'wait 50', hex([0xf0, 0x7d, 0x55, 1, 9, 0xf7]), 'wait 20', hex(encodeB(n(0, 1, 60, { cutoff: 900, resonance: 10 }))),
  ...bundle([note(n(0, 0, 60, { pan: 0 }), 0), note(n(1, 1, 67.5, { cutoff: 500 }), 0), [...live(0, 'cutoff', 1234), 5]]).map(hex), hex([0xf0, 0x7d, 0x56, 1, 0xf7]),
  hex([0xf0, 0x7d, 0x55, 0x40, 0, 5, 0x40 ^ 0x7b, 0xf7]), 'midi USB 90 3C 64', 'wait 60', hex(q), 'wait 20', 'sysex_out']);
console.log(out);
for (const l of out.split('\n')) { const b = (l.match(/F0( ?[0-9A-F]{2})+/i)?.[0].replace(/ /g, '').match(/../g) ?? []).map((x) => parseInt(x, 16)); if (b[3] === 0x60) console.log(stats(b)); if (b[3] === 2) console.log('ping', b[4], u35(b, 5), u35(b, 10)); }
