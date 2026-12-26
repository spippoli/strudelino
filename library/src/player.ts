// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device's PLAY, SAVE and ALGORITHM on Strudel's page, and how the page is, for the Device's lights (docs/adr/0006).
import type { PageState } from './protocol.ts';

/** What the buttons use of Strudel's page. */
export interface PlayerPage {
  strudelMirror: {
    /** The code in the editor. */
    code: string;
    /** Ctrl+Enter: evaluates the code in the editor, and plays. */
    evaluate(): Promise<unknown>;
    stop(): unknown;
    repl: {
      /** `activeCode`: the code of the last evaluation that worked. `evalError`: why the last one did not. */
      state: { activeCode?: string; evalError?: unknown; pending?: boolean };
      scheduler: { started?: boolean };
    };
    editor: { contentDOM?: EventTarget };
  };
  getAudioContext?(): { state: string };
  InputEvent?: new (type: string, init: object) => Event;
}

/** What must be there for each of the things that they do. */
export const PLAYER_NEEDS: Record<'play' | 'undo', { what: string; needs: string[] }> = {
  play: {
    what: 'PLAY and SAVE do nothing, and their lights stay off',
    needs: [
      'strudelMirror.evaluate', 'strudelMirror.stop', 'strudelMirror.code', 'strudelMirror.repl.state.activeCode',
      'strudelMirror.repl.state.pending', 'strudelMirror.repl.scheduler.started',
    ],
  },
  undo: { what: 'ALGORITHM does not undo', needs: ['strudelMirror.editor.contentDOM.dispatchEvent', 'InputEvent'] },
};

/** How often to `look` at the page, in ms, for what has no event of its own: an edit, or an evaluation that began before us. */
export const LOOK_EVERY = 100;

export class Player {
  private readonly page: PlayerPage;
  private readonly send: (state: PageState) => boolean;
  private readonly log: (message: string) => void;
  /** Evaluations under way that began after the Library. */
  private under = 0;
  /** What the buttons asked for while an evaluation was under way: the last wish only. */
  private wants?: 'play' | 'stop';
  /** What the Device has of the page. */
  private sent?: string;

  /** `send`: gives the page's state to the Device. false: it has to wait. */
  constructor(page: PlayerPage, send: Player['send'], log: Player['log']) {
    this.page = page;
    this.send = send;
    this.log = log;
  }

  /** PLAY: stops what plays or is about to, or else plays the code as it is. */
  play() {
    if (this.wants ? this.wants === 'play' : this.playing || this.busy) {
      this.wants = this.busy ? 'stop' : undefined;
      void this.page.strudelMirror.stop(); // (at once: an evaluation can take long)
    } else this.save();
  }

  /** SAVE: evaluates, as Ctrl+Enter does. */
  save() {
    this.wants = 'play';
    this.next();
  }

  /** The evaluation that ends now may start playing: nobody has pressed PLAY to stop meanwhile. */
  get mayStart() {
    return this.wants !== 'stop';
  }

  /** An evaluation has begun, after `ended` it has ended. Two at once would share Strudel's list of Blocks, and double them. */
  evaluating() {
    this.under++;
    if (this.wants === 'stop') this.wants = undefined; // (Ctrl+Enter after PLAY: to play)
  }
  ended() {
    this.under--;
    this.look();
  }

  /** The Device knows nothing of this page yet. */
  connected() {
    this.sent = undefined;
    this.look();
  }

  /** The page may have changed. */
  look() {
    this.next();
    const { code, repl } = this.page.strudelMirror;
    const { activeCode, evalError } = repl.state;
    const state: PageState = { playing: this.playing, edited: code !== activeCode, mistake: evalError != null, blocks: [] };
    const text = JSON.stringify(state);
    if (text !== this.sent && this.send(state)) this.sent = text;
  }

  private get playing() {
    return this.page.strudelMirror.repl.scheduler.started === true;
  }

  private get busy() {
    return this.under > 0 || this.page.strudelMirror.repl.state.pending === true;
  }

  /** What the buttons asked for, once no evaluation is under way. */
  private next() {
    if (!this.wants || this.busy) return;
    const { wants } = this;
    this.wants = undefined;
    if (wants === 'stop') return;
    if (this.page.getAudioContext?.().state === 'suspended') {
      return this.log('The browser lets Strudel play only after a click on the page: click on it once, then press the button again.');
    }
    this.page.strudelMirror.evaluate().catch((e) => this.log(`The code was not evaluated: ${(e as Error).message}`));
  }
}

/**
 * ALGORITHM: takes back so many steps of the code, or with clockwise clicks does them again. As the browser's own Undo does, so
 * that it works with every choice of keys in Strudel's settings.
 */
export function undo(page: PlayerPage, clicks: number) {
  const { strudelMirror: mirror } = page;
  for (let i = 0; i < Math.abs(clicks); i++) {
    const before = mirror.code;
    const inputType = clicks < 0 ? 'historyUndo' : 'historyRedo';
    mirror.editor.contentDOM!.dispatchEvent(new page.InputEvent!('beforeinput', { inputType, bubbles: true, cancelable: true }));
    if (mirror.code === before) return; // (no more steps)
  }
}
