// SPDX-License-Identifier: AGPL-3.0-or-later
// The Device's six top buttons, which mute the first six Blocks by writing `_` before their labels (docs/adr/0006), so that
// the code says what is heard. The buttons follow the code in the editor, also where it does not play yet.
import { type Block, muted, read, toggled } from './code.ts';
import { BLOCKS, type BlockState } from './protocol.ts';

/** The editor, as far as the labels need it. */
export interface MutesPage {
  strudelMirror: { code: string; editor: { dispatch(spec: object): void } };
}

export const MUTE_NEEDS = ['strudelMirror.editor.dispatch'];

/** A label that a button wrote, until an evaluation tells whether the code around it is right. */
interface Written {
  /** Which of the Blocks with a button. */
  k: number;
  label: string;
}

export class Mutes {
  private readonly page: MutesPage;
  private readonly undo: (steps: number) => void;
  /** The code that `blocks` are read from. */
  private code?: string;
  private blocks: Block[] = [];
  /** Labels that no evaluation has read yet, and those that the one under way reads. */
  private waiting: Written[] = [];
  private evaluated: Written[] = [];
  /** The code as the last button left it. */
  private left?: string;

  /** `undo`: takes back so many steps of the code. */
  constructor(page: MutesPage, undo: Mutes['undo']) {
    this.page = page;
    this.undo = undo;
  }

  /** What each button's light shows. */
  states(): BlockState[] {
    return this.buttons().map((block) => (muted(block) ? 'muted' : 'sounds'));
  }

  /** The Block's label changes in the code, as one step of undo. false: there is no such Block. */
  press(k: number) {
    const block = this.buttons()[k];
    if (!block) return false;
    this.waiting.push({ k, label: this.write(block) });
    this.left = this.page.strudelMirror.code;
    return true;
  }

  /** An evaluation begins. */
  evaluating() {
    this.evaluated.push(...this.waiting.splice(0));
  }

  /** It has ended. With a mistake in the code nothing has changed in what plays: the labels go back to how they were. */
  ended(mistake: boolean) {
    const written = this.evaluated.splice(0);
    if (!mistake || !written.length) return;
    if (this.page.strudelMirror.code === this.left && !this.waiting.length) return this.undo(written.length); // (and the undo history forgets them)
    for (const { k, label } of written.reverse()) {
      const now = this.buttons();
      const block = now[k]?.label === label ? now[k] : now.find((other) => other.label === label); // (the code may have changed since)
      if (block) this.write(block);
    }
  }

  private buttons() {
    const { code } = this.page.strudelMirror;
    if (code !== this.code) {
      this.code = code;
      this.blocks = read(code).blocks.filter(({ keys }) => !keys).slice(0, BLOCKS);
    }
    return this.blocks;
  }

  private write(block: Block) {
    const label = toggled(block);
    const { at } = block, end = at + block.label.length;
    // Only the `_` comes or goes, so that a cursor in the label stays where it is.
    const from = at + block.label.indexOf(label);
    const changes = label.length > block.label.length ? { from: at, insert: '_' }
      : from < at ? { from: at, to: end, insert: label }
      : [{ from: at, to: from }, { from: from + label.length, to: end }];
    this.page.strudelMirror.editor.dispatch({ changes, userEvent: 'mute' }); // (an event of its own is a step of its own)
    return label;
  }
}
