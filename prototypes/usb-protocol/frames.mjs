// PROTOTYPE. Reads the test app's replies. Same order as the enum in app.c.
export const KEYS = 'frames badcheck badform test unique dup order platform packets full bytes first last chmsg chpackets notes late noroom seqgap waitmax live pings blocks redraws errmin errmax shift started chfirst chlast waiting held xruns cpu log now'.split(' ');
export const u35 = (b, i) => b[i] + b[i + 1] * 128 + b[i + 2] * 16384 + b[i + 3] * 2097152 + b[i + 4] * 268435456;
const signed = new Set(['errmin', 'errmax', 'shift']);
export const stats = (b) => Object.fromEntries(KEYS.map((k, i) => { const v = u35(b, 4 + 5 * i); return [k, signed.has(k) ? v | 0 : v]; }));
export const log = (b) => { const o = []; for (let i = 4; i + 10 < b.length + 0; i += 10) { const a = u35(b, i); o.push({ type: a & 255, a: a >>> 8, b: u35(b, i + 5) }); } return o; };
export const testFrame = (i, size) => { const b = [0x40, (i >> 7) & 127, i & 127]; while (b.length < size - 5) b.push((i * 7 + b.length) & 127); b.push((128 - (b.reduce((s, x) => s + x, 0) & 127)) & 127); return [0xf0, 0x7d, 0x55, ...b, 0xf7]; };
