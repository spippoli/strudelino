// SPDX-License-Identifier: AGPL-3.0-or-later
// An FM-1 that runs another firmware: when there is no Strudelino FM-1, the ports that are named as an FM-1 can be are asked who they are, so
// that the notice in the page says what is missing. How it was worked out: docs/research/telling-an-fm1-with-another-firmware.md.

/**
 * What a port's name has in it, in any case, when it is that of an FM-1: M-VAVE's firmwares, the update loaders, and those of others, by fm1-base's
 * list (web/fm1ports.js at the pinned commit). Other gear is never asked.
 */
const NAMES = /fm-?1(?!\d)|felucca|\bota\b|composite|sinco|usb-midi|optimist|sloop|melodee|loom-?8/i;
/**
 * What Windows puts before the name of a second unit of the same model: `2- `, or `2 - ` in some of Microsoft's own examples
 * (https://microsoft.github.io/MIDI/kb/how-midi1-port-names-are-generated/).
 */
export const UNIT = /^\d+ ?- /;
/** It answers nothing there. */
const BLUETOOTH = /bluetooth/i;

/**
 * "Who are you?", in the framing of M-VAVE's updates. The answer is all that it causes. The message that starts an update is another one, and it is
 * nowhere in the Library.
 */
export const QUERY = [0xf0, 0x00, 0x32, 0x45, 0x00, 0x00, 0x00, 0x40, 0x7f, 0xf7];
/** An answer comes from the FM-1's main loop, which can be drawing. */
const WAIT_MS = 1000;
const TEXT = { from: 6, bytes: 27 };
/** Strudelino's own (firmware/fm1.toml), as the three digits that an answer has. */
const OURS = 'FM-1_546';

/** The identity in an answer, such as `FM-1_015`. undefined: not an answer, or a damaged one. */
export function identity(data: Uint8Array): string | undefined {
  if (data[0] !== 0xf0 || data.at(-1) !== 0xf7) return undefined;
  // The bits of the bytes, from the lowest, seven to each byte of MIDI: 0, 59, 11, the length in three bytes, that many bytes, and a sum.
  const bytes: number[] = [];
  let bits = 0, held = 0;
  for (const b of data.subarray(1, -1)) {
    held |= b << bits;
    bits += 7;
    if (bits < 8) continue;
    bytes.push(held & 0xff);
    held >>= 8;
    bits -= 8;
  }
  const { from, bytes: size } = TEXT;
  if (bytes.length !== from + size + 1 || [0, 0x59, 0x11, size, 0, 0].some((b, k) => bytes[k] !== b)) return undefined;
  const text = bytes.slice(from, from + size);
  if ((~text.reduce((sum, b) => sum + b, 0) & 0xff) !== bytes.at(-1)) return undefined;
  const end = text.indexOf(0);
  const said = String.fromCharCode(...text.slice(0, end < 0 ? size : end));
  return /^[\x21-\x7e]{3,}$/.test(said) ? said : undefined;
}

export interface Other {
  /** what the FM-1 runs, as the notice says it. undefined: an update that did not end */
  firmware?: string;
}

/** What an identity says of a port with this name. undefined: nothing that helps. */
export function told(id: string, port: string): Other | undefined {
  if (id.toLowerCase().startsWith('ota-')) return {};
  if (id.startsWith(OURS)) return undefined; // (ours, under a name that we do not know: it is not that another firmware is there)
  const official = /^FM-1_0(\d\d)$/.exec(id);
  if (official && official[1] !== '99') return { firmware: `the official firmware (V${Number(official[1])})` }; // (99 is another installer's)
  if (/^FM1_(OFFICIAL_OPEN|COMMUNITY_\d+)$/.test(id)) return { firmware: 'FM1 Open' };
  if (!/^FM-1_\d+$/.test(id)) return undefined;
  // Many share the start of an identity, but most name their port after themselves. Systems add " MIDI 1" and the like, and Windows a "2- " before it.
  const name = port.replace(UNIT, '').replace(/\s+((MIDI|Port)\s*)?\d+$/i, '').replace(/\s*\bFM-?1$/i, '').trim();
  return { firmware: name && !/^(composite|sinco|usb-midi|ota)/i.test(name) ? `"${name}"` : 'another firmware' };
}

const there = (port: MIDIPort) => (port.state ?? 'connected') === 'connected';
const known = ({ name }: MIDIPort) => NAMES.test(name ?? '') && !BLUETOOTH.test(name ?? '');

/** The other FM-1s among the ports. Each is asked once, until it is unplugged. */
export class Others {
  private readonly asked = new Map<MIDIOutput, Other | undefined>();
  private readonly changed: () => void;

  constructor(changed: () => void) {
    this.changed = changed;
  }

  /** One that has answered and is still there. */
  get found(): Other | undefined {
    return [...this.asked.values()].find((other) => other);
  }

  /** `ask`: false only forgets those that have gone. */
  look(access: MIDIAccess, ask: boolean) {
    const outputs = [...access.outputs.values()].filter((port) => there(port) && known(port));
    for (const port of this.asked.keys()) if (!outputs.includes(port)) this.asked.delete(port);
    if (!ask) return;
    for (const output of outputs) {
      if (this.asked.has(output)) continue;
      const inputs = [...access.inputs.values()].filter((port) => there(port) && port.name === output.name);
      if (inputs.length !== 1) continue; // (not here yet, or two alike)
      this.asked.set(output, undefined);
      void this.ask(inputs[0]!, output).catch(() => {}); // (taken by another program, or gone)
    }
  }

  private async ask(input: MIDIInput, output: MIDIOutput) {
    let done = () => {};
    const heard = (e: MIDIMessageEvent) => {
      const id = e.data && identity(e.data);
      if (!id) return;
      done();
      if (!this.asked.has(output)) return;
      this.asked.set(output, told(id, output.name ?? ''));
      this.changed();
    };
    await input.open();
    input.addEventListener('midimessage', heard);
    const waited = new Promise<void>((resolve) => {
      done = resolve;
      setTimeout(resolve, WAIT_MS);
    });
    try {
      output.send(QUERY);
      await waited;
    } finally {
      input.removeEventListener('midimessage', heard);
      await Promise.allSettled([input.close(), output.close()]); // (on Windows a port has one program at a time: the installer may need it)
    }
  }
}
