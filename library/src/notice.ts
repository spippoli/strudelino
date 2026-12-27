// SPDX-License-Identifier: AGPL-3.0-or-later
// A small bar above the code that says why the Device is silent and what to do about it, as Strudel's log is easy to miss (docs/adr/0008). It
// takes a place of its own in the page, so it covers nothing, and never the keyboard. A page where it finds no place has the log only.

/** Why the Device is silent. The first are states of the session (device.ts). */
export type Cause = 'unsupported' | 'refused' | 'failed' | 'absent' | 'silent' | 'mismatch' | 'replaced' | 'lost' | 'other' | 'quiet' | 'strudel';

/** A cause, with what completes its text. */
export interface Why {
  cause: Cause;
  /** for 'mismatch': what is to be updated */
  update?: 'firmware' | 'Library';
  /** for 'other': what the FM-1 runs. undefined: an update that did not end */
  firmware?: string;
}

/** The page that installs and updates the firmware (site/). This address stays: published versions of the Library have it. */
export const INSTALL = 'https://spippoli.github.io/strudelino/update/';
export const NEW_VERSIONS = 'https://github.com/spippoli/strudelino/blob/main/docs/usage.md#15-new-versions';
interface Text {
  text: string;
  link?: { text: string; to: string };
}
const install = { text: 'How to install it', to: INSTALL };

const TEXTS: Record<Exclude<Cause, 'mismatch' | 'other'>, Text> = {
  unsupported: { text: 'This browser cannot reach the FM-1, as it has no Web MIDI. Use Chrome or Edge.' },
  refused: { text: "The FM-1 is silent: this site may not use MIDI devices. Allow them in the browser's site settings, then reload the page." },
  failed: { text: 'The FM-1 is silent: MIDI could not be opened. Close other programs that use the FM-1, then plug it in again or reload the page.' },
  absent: { text: 'No FM-1 with Strudelino is connected, so what plays on it is silent. Plug it in by USB.', link: install },
  lost: { text: 'The FM-1 is no longer connected. Plug it in again, and it goes on by itself.' },
  silent: { text: 'The FM-1 does not answer. Is it running Strudelino? If it is, plug it in again.', link: install },
  quiet: { text: 'Nothing comes from the FM-1, and it may be silent. If this stays, plug it in again.' },
  replaced: { text: 'Another tab plays the FM-1, so this one is silent on it. Reload this page to take it back.' },
  strudel: {
    text: 'The FM-1 is silent: Strudel has changed, and this version of Strudelino cannot run on it. Look for a newer one.',
    link: { text: 'New versions', to: NEW_VERSIONS },
  },
};

export function text(why: Why): Text {
  if (why.cause === 'other') {
    return why.firmware
      ? { text: `The FM-1 runs ${why.firmware}, not Strudelino, so what plays on it is silent.`, link: install }
      : { text: 'The FM-1 is silent: an update of its firmware did not end. Start the installation again.', link: install };
  }
  if (why.cause !== 'mismatch') return TEXTS[why.cause];
  return why.update === 'firmware'
    ? { text: 'The FM-1 is silent: its firmware is too old for this version of Strudelino. Update the firmware.', link: { ...install, text: 'How to update it' } }
    : { text: 'The FM-1 is silent: its firmware needs a newer Strudelino. Change the version in the import line.', link: { text: 'New versions', to: NEW_VERSIONS } };
}

/** The part of the page that it uses. None of it is needed for anything else. */
export interface NoticePage {
  document?: Document;
  strudelMirror?: { editor?: { dom?: HTMLElement; focus?(): void } };
}

const YELLOW = '#e0a000';

export class Notice {
  private readonly page: NoticePage;
  private bar: HTMLElement | undefined;
  private shown: string | undefined;
  private closed: string | undefined; // what the user has closed: it stays so until there is another reason, or none

  constructor(page: NoticePage) {
    this.page = page;
  }

  /** What it says from now on. undefined: nothing. */
  say(why: Why | undefined) {
    try {
      const what = why && text(why);
      if (what?.text !== this.closed) this.closed = undefined;
      const wanted = what && !this.closed ? what : undefined;
      if (wanted?.text === this.shown && (!wanted || this.bar?.isConnected)) return;
      this.shown = wanted?.text;
      if (wanted) this.draw(wanted);
      else this.bar?.replaceChildren();
    } catch {} // (the log has it)
  }

  private draw({ text, link }: Text) {
    const { document } = this.page;
    const bar = (this.bar ??= document?.createElement('div'));
    if (!document || !bar) return;
    if (!bar.isConnected && !this.place(bar)) return;
    const inside = document.createElement('div');
    Object.assign(inside.style, {
      display: 'flex', alignItems: 'center', gap: '12px', padding: '6px 8px 6px 12px', borderLeft: `4px solid ${YELLOW}`,
      background: `color-mix(in srgb, ${YELLOW} 16%, var(--background, #222))`, color: 'var(--foreground, #fff)', font: '14px/1.4 monospace', textAlign: 'left',
    });
    const says = document.createElement('span');
    Object.assign(says.style, { flex: '1', minWidth: '0', overflowWrap: 'anywhere' });
    says.textContent = text;
    if (link) {
      const a = document.createElement('a');
      a.textContent = link.text;
      a.href = link.to;
      a.target = '_blank'; // (the page plays on)
      a.rel = 'noopener';
      Object.assign(a.style, { color: 'inherit', textDecoration: 'underline', whiteSpace: 'nowrap' });
      says.append(' ', a);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close this notice');
    Object.assign(close.style, { flex: 'none', width: '28px', height: '28px', font: '20px/1 monospace', color: 'inherit', background: 'none', border: '0', cursor: 'pointer' });
    // A click leaves the keyboard with the code. Whoever comes here with the Tab key gets back there.
    close.addEventListener('mousedown', (e) => e.preventDefault());
    close.addEventListener('click', () => {
      const here = inside.contains(document.activeElement);
      this.closed = this.shown;
      this.shown = undefined;
      bar.replaceChildren();
      if (here) this.page.strudelMirror?.editor?.focus?.();
    });
    inside.append(says, close);
    bar.replaceChildren(inside);
  }

  /** Above the row that holds the editor and Strudel's panel, or, on a page made in another way, above the editor. */
  private place(bar: HTMLElement) {
    const editor = this.page.strudelMirror?.editor?.dom;
    const holder = editor?.parentElement;
    if (!editor || !holder) return false;
    // Screen readers tell what appears in it later, so it is there from now on, empty when there is nothing to say.
    bar.setAttribute('role', 'status');
    bar.dataset.strudelino = 'notice';
    bar.style.flex = 'none';
    const row = holder.parentElement;
    const column = row?.parentElement;
    const style = column && getComputedStyle(column);
    if (row && style && style.display.endsWith('flex') && style.flexDirection === 'column') column.insertBefore(bar, row);
    else holder.insertBefore(bar, editor);
    return true;
  }
}
