// SPDX-License-Identifier: AGPL-3.0-or-later
// The page that installs, updates and leaves the firmware (docs/adr/0009-install-from-our-own-page.md). It says what the FM-1 runs before
// anything is written, and one button goes on from wherever it is, also from an install that stopped.
import { type Phase, Device, froze, Stopped } from './device.ts';
import { type Found, type Offer, offer, takesOfficial, versionOf } from './found.ts';
import { bootloader, type Meta, official, ours, type Package } from './packages.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $('status'), alert = $('alert'), care = $('care'), bar = $<HTMLProgressElement>('bar');
const go = $<HTMLButtonElement>('go'), consent = $('consent'), kept = $<HTMLInputElement>('kept');
const bootOption = $('boot-option'), bootTick = $<HTMLInputElement>('boot');
const officialGo = $<HTMLButtonElement>('official-go'), officialKept = $<HTMLInputElement>('official-kept'), officialFile = $<HTMLInputElement>('official');

const read = (id: string) => JSON.parse($(id).textContent!) as Meta | null;
const meta = read('package');
const version = meta ? versionOf(meta.product) : undefined;

let pkg: Package | undefined; // read and checked, as the two that follow
let boot: Package | undefined;
let stock: Package | undefined; // M-VAVE's
let device: Device | undefined; // once the browser gives MIDI
let found: Found = { kind: 'none' };
let busy: 'looking' | 'writing' | undefined;

const say = (text: string) => {
  if (status.textContent !== text) status.textContent = text;
};
const complain = (text: string) => {
  alert.textContent = text;
};
const log = (line: string) => {
  const pre = $('log'), end = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 24;
  pre.append(`${line}\n`);
  if (end) pre.scrollTop = pre.scrollHeight;
};

const FAILED: Record<string, string> = {
  notfound: 'The FM-1 was not found. Check the cable, and press the button again.',
  model: 'This is not an FM-1, so nothing was written.',
  noloader: 'The FM-1 did not come back to take the firmware. Unplug the cable, plug it in again, and press the button.',
  noreturn: 'The firmware is written, but the FM-1 did not come back. Switch it off and on.',
  foreign: "The FM-1 is in the middle of an update of M-VAVE's own firmware, so nothing was written.",
  open: "FM1 Open only takes M-VAVE's own packages, so nothing was written.",
  bootrefused: 'Strudelino is installed, but m-bootloader could not be written. Nothing else changed.',
  badreq: 'The FM-1 asked for something that the package does not have.',
};

function why(e: unknown): string {
  if (!(e instanceof Stopped)) return `Something went wrong: ${(e as Error)?.message ?? e}`;
  if (e.code === 'mismatch') return `The firmware is written, but the FM-1 answers "${e.detail}". Press the button to write it again.`;
  if (e.code === 'lost' || e.code === 'stopped') {
    const what = e.code === 'lost' ? 'The connection was lost' : 'The FM-1 stopped answering';
    return e.written
      ? `${what} before the end. Leave the FM-1 on, unplug the cable, plug it in again, and press the button: it goes on from there. If it went off, read "If something goes wrong", further down.`
      : `${what}. Nothing was written. Unplug the cable, plug it in again, and press the button.`;
  }
  return FAILED[e.code] ?? `Something went wrong: ${e.detail || e.code}`;
}

/** What the page offers for what is connected. Nothing can be installed from a page without a package. */
const what = (): Offer => (meta ? offer(found, version) : { says: offer(found, version).says });

/** The button and the question before it, for what is connected. */
function draw() {
  const now = what();
  if (!device) go.textContent = 'Find my FM-1';
  else go.textContent = now.button ?? 'Look again';
  const writes = Boolean(device && now.button);
  consent.hidden = !(writes && now.asks) || busy === 'writing';
  $('test').hidden = found.kind !== 'ours' || Boolean(busy);
  go.disabled = Boolean(busy) || (writes && (!pkg || (Boolean(now.asks) && !kept.checked)));
  bootOption.hidden = !(writes && pkg && boot) || busy === 'writing';
  const clears = found.kind === 'other';
  $('official-consent').hidden = !(stock && clears) || busy === 'writing';
  $('official-after').hidden = found.kind !== 'stopped';
  officialGo.disabled = Boolean(busy) || !stock || !device || !takesOfficial(found) || (clears && !officialKept.checked);
  officialGo.textContent = stock ? `Install the official firmware (V${Number(stock.product.slice(5))})` : 'Install the official firmware';
  officialFile.disabled = busy === 'writing';
  care.hidden = bar.hidden = busy !== 'writing';
  $('before').hidden = busy === 'writing';
  go.classList.toggle('quiet', found.kind === 'ours' && Boolean(version) && found.version === version); // (it is all done: what comes next is above it)
}

async function look() {
  if (!device || busy) return;
  busy = 'looking';
  say('Looking for the FM-1…');
  draw();
  try {
    const before = JSON.stringify(found);
    found = await device.look();
    if (JSON.stringify(found) !== before) kept.checked = officialKept.checked = false; // (what was said of one FM-1 does not hold for another)
  } catch (e) {
    found = { kind: 'none' };
    log(String(e));
  }
  busy = undefined;
  const lost = found.kind === 'none' && 'No FM-1 found. Is it on, with a USB data cable, and are strudel.cc and other programs that use it closed?';
  say(lost || offer(found, version).says);
  drawPorts();
  draw();
}

function drawPorts() {
  const names = found.kind === 'none' && device ? device.others() : [];
  $('ports').hidden = !names.length;
  $('port-status').textContent = '';
  $('port-list').replaceChildren(...names.map((name) => {
    const item = document.createElement('li'), label = document.createElement('span'), button = document.createElement('button');
    label.textContent = name;
    button.type = 'button';
    button.className = 'quiet';
    button.textContent = 'Try';
    button.setAttribute('aria-label', `Try ${name}`);
    button.addEventListener('click', async () => {
      if (busy || !device) return;
      button.disabled = true;
      $('port-status').textContent = `Asking ${name}…`;
      const answered = await device.tryPort(name).catch(() => false);
      button.disabled = false;
      if (answered) await look();
      else $('port-status').textContent = `${name} is not an FM-1, or it does not answer.`;
    });
    item.append(label, button);
    return item;
  }));
}

/** Asks the browser for MIDI. Needs a click, unless the page has had it before. */
async function open(): Promise<boolean> {
  if (device) return true;
  let midi: MIDIAccess;
  try {
    midi = await navigator.requestMIDIAccess({ sysex: true });
  } catch (e) {
    log(String(e));
    complain("The browser does not let this page use MIDI devices. Allow them in the site's settings, next to the address, then press the button again.");
    return false;
  }
  complain('');
  device = new Device(midi, log);
  // Ports that come and go, and not those that are only opened or closed.
  const plugged = () => JSON.stringify([...midi.inputs.values(), ...midi.outputs.values()].filter((p) => p.state === 'connected').map((p) => p.id).sort());
  let before = plugged(), timer = 0;
  midi.onstatechange = () => {
    clearTimeout(timer);
    timer = window.setTimeout(function changed() {
      if (busy) return void (timer = window.setTimeout(changed, 500));
      const now = plugged();
      if (now === before) return;
      before = now;
      void look();
    }, 500);
  };
  return true;
}

const PHASES: Record<Phase, string> = {
  checking: 'The FM-1 checks the package',
  restarting: 'The FM-1 gets ready to be written',
  writing: 'Writing',
  'coming back': 'The FM-1 starts again',
  bootloader: 'Writing m-bootloader',
};

async function write(chosen: Package, thenBoot?: Package) {
  if (!device || busy || (chosen !== pkg && !takesOfficial(found))) return;
  // Another FM-1 may be there by now, or the same one with something else on it.
  const before = JSON.stringify(found);
  await look();
  if (JSON.stringify(found) !== before) return complain('What is connected has changed. Look at it, then press the button again.');
  complain('');
  busy = 'writing';
  let said = '', saidAt = -10;
  const progress = (phase: Phase, percent: number) => {
    bar.value = percent;
    if (phase === said && percent < saidAt + 10) return; // (a screen reader hears every tenth)
    said = phase;
    saidAt = percent;
    say(`${PHASES[phase]}${phase === 'writing' ? `, ${Math.floor(percent)} %` : ''}…`);
  };
  progress('checking', 0);
  draw();
  $('screen').scrollIntoView({ block: 'nearest' });
  let trouble: unknown;
  try {
    await device.write(chosen, found.kind === 'stopped' || found.kind === 'foreign', progress, thenBoot);
  } catch (e) {
    trouble = e;
  }
  busy = undefined;
  kept.checked = officialKept.checked = bootTick.checked = false;
  await look(); // what the page says at the end is what the FM-1 answers
  const runs = found.kind === 'ours' || found.kind === 'official' ? found.id : undefined;
  // Once its loader has started, an FM-1 runs a firmware again only when all of it is written. So one that came back late is done too.
  const late = trouble instanceof Stopped && trouble.written && trouble.code !== 'bootrefused' && runs === chosen.product;
  if (trouble && !late) complain(why(trouble));
  else say(`Done. ${runs ? offer(found, version).says.replace(' That is the version on this page.', '') : ''}`.trim());
}

go.addEventListener('click', async () => {
  if (!device) {
    if (await open()) await look();
  } else if (what().button && pkg) await write(pkg, bootTick.checked ? boot : undefined);
  else {
    complain('');
    await look();
  }
});
officialGo.addEventListener('click', () => stock && void write(stock));
officialFile.addEventListener('change', async () => {
  const file = officialFile.files?.[0], out = $('official-status');
  stock = undefined;
  out.textContent = '';
  draw();
  if (!file) return;
  try {
    const checked = await official(new Uint8Array(await file.arrayBuffer()));
    if (officialFile.files?.[0] !== file) return; // (another was chosen meanwhile)
    stock = checked;
    out.className = '';
    out.textContent = `This is M-VAVE's V${Number(stock.product.slice(5))}, unchanged.`;
  } catch (e) {
    out.className = 'bad';
    out.textContent = (e as Error).message;
  }
  draw();
});
kept.addEventListener('change', draw);
officialKept.addEventListener('change', draw);
window.addEventListener('beforeunload', (e) => {
  if (busy === 'writing') e.preventDefault();
});

const reportGo = $<HTMLButtonElement>('report-go'), reportCopy = $<HTMLButtonElement>('report-copy'), report = $<HTMLTextAreaElement>('report');
reportGo.addEventListener('click', async () => {
  const says = (text: string) => ($('report-status').textContent = text);
  if (busy) return;
  if (!(await open())) return says('The browser does not let this page use MIDI devices.');
  busy = 'looking'; // (nothing is written meanwhile)
  draw();
  reportGo.disabled = true;
  report.hidden = reportCopy.hidden = true;
  says('Reading…');
  const lines = await device!.report().catch((e) => void log(String(e)));
  busy = undefined;
  reportGo.disabled = false;
  draw();
  if (!lines) return says('No answer. Is it Strudelino that the FM-1 runs, is it on, with a USB data cable, and are strudel.cc and other programs that use it closed?');
  report.value = lines.join('\n');
  report.hidden = reportCopy.hidden = false;
  says(!lines.includes('no crash recorded') ? 'It remembers a crash. Copy this into your report, with what you were doing.'
    : froze(lines) ? 'It had stopped, and started again by itself. Copy this into your report, with what you were doing.'
    : 'It remembers no crash: there was none since it was switched on. Copy this into your report all the same: it says how the FM-1 is.');
});
reportCopy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(report.value);
    $('report-status').textContent = 'Copied.';
  } catch {
    report.select();
  }
});

async function load({ file }: Meta) {
  const response = await fetch(file);
  if (!response.ok) throw new Error(`the server answers ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function start() {
  if (!navigator.requestMIDIAccess) {
    go.disabled = reportGo.disabled = true;
    say('This browser cannot reach the FM-1. Open this page in Chrome or Edge, on a computer.');
    return;
  }
  $('unpublished').hidden = Boolean(meta);
  draw();
  if (meta) {
    try {
      pkg = await ours(await load(meta), meta);
    } catch (e) {
      complain(`The firmware could not be loaded: ${(e as Error).message}. Reload the page.`);
    }
    draw();
    const bootMeta = read('bootloader')!;
    boot = await load(bootMeta).then((raw) => bootloader(raw, bootMeta)).catch((e) => void log(`m-bootloader: ${e.message}`)); // (without it, no option)
    draw();
  }
  const allowed = await navigator.permissions.query({ name: 'midi', sysex: true } as unknown as PermissionDescriptor).catch(() => undefined);
  if (allowed?.state === 'granted' && (await open())) await look();
}
void start();
