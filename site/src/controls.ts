// SPDX-License-Identifier: AGPL-3.0-or-later
// Every knob, button and key of the FM-1 that says something to the page, in the order in which the self-test asks for them, and what came from each. They can be touched in
// any other order too. MASTER sends nothing: the page asks for it by ear.
import { BUTTONS, type Button, ENCODERS, type Encoder } from '../../library/src/front.ts';
import { BUTTONS as RIGHT, KEYS, KNOBS, LEFT, OCTAVES } from '../panel.ts';

export interface Control {
  /** as on the drawing (panel.ts): a name printed on the FM-1, or "key 1" from the left */
  id: string;
  kind: 'knob' | 'button' | 'key';
  /** where it is, for who does not see the drawing */
  where: string;
}
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'last'];
const whereIs = (name: string) => {
  const knob = KNOBS.indexOf(name as never), left = LEFT.findIndex(([n]) => n === name), octave = OCTAVES.findIndex(([n]) => n === name), button = RIGHT.findIndex(([n]) => n === name);
  if (knob >= 0) return `at the top right, the ${['first', 'second', 'third', 'last'][knob]} of the four`;
  if (left >= 0) return `left of the screen, ${left < 2 ? 'upper' : 'lower'} row`;
  if (octave >= 0) return 'at the left, under the knobs';
  return `on the right, ${button < 6 ? 'upper' : 'lower'} row, the ${ORDINAL[button % 6]} of six`;
};
/** OCT- comes just before OCT+, so that the keys stay where they were. */
const BUTTON_ORDER = [...RIGHT.map(([name]) => name), ...OCTAVES.map(([name]) => name)] as Button[];

export const CONTROLS: readonly Control[] = [
  ...ENCODERS.map((id) => ({ id, kind: 'knob' as const, where: whereIs(id) })),
  ...BUTTON_ORDER.filter((id) => BUTTONS.includes(id)).map((id) => ({ id, kind: 'button' as const, where: whereIs(id) })),
  ...KEYS.map((_, k) => ({ id: keyId(k), kind: 'key' as const, where: '' })),
];
function keyId(k: number) {
  return `key ${k + 1}`;
}
export const noteOf = (id: string) => KEYS[Number(id.slice(4)) - 1]!;

const LOWEST = 53; // the first key is F3 (firmware/front.c)
const OCTAVES_MOST = 4;

export class Controls {
  /** what came from each: 'right' and 'left', or 'down' and 'up' */
  private readonly came = new Map<string, Set<string>>();
  private readonly dead = new Set<string>();
  private readonly skipped = new Set<string>();
  /** How far OCT- and OCT+ have moved the keys. The Device does not say it: 0 until something shows that it is not. */
  private octave = 0;
  private readonly held = new Set<string>();

  state(id: string): 'answered' | 'no answer' | 'skipped' | undefined {
    if (this.came.get(id)?.size === 2) return 'answered';
    return this.dead.has(id) ? 'no answer' : this.skipped.has(id) ? 'skipped' : undefined;
  }

  /** What did come from one that did not answer whole: "right". */
  half(id: string) {
    const came = this.came.get(id);
    return came?.size === 1 ? [...came][0] : undefined;
  }

  /** The next one to ask for. undefined: none is left. */
  get asked() {
    return CONTROLS.find(({ id }) => !this.state(id));
  }

  /** The one that is asked for does nothing. */
  noAnswer() {
    if (this.asked) this.dead.add(this.asked.id);
  }
  skip() {
    if (this.asked) this.skipped.add(this.asked.id);
  }
  skipAll() {
    for (const { id } of CONTROLS) if (!this.state(id)) this.skipped.add(id);
  }
  /** All that did not answer or was skipped can be asked for again. */
  again() {
    this.dead.clear();
    this.skipped.clear();
  }

  with(state: ReturnType<Controls['state']>) {
    return CONTROLS.filter(({ id }) => this.state(id) === state).map(({ id }) => id);
  }

  private add(id: string, what: string) {
    if (!this.came.has(id)) this.came.set(id, new Set());
    this.came.get(id)!.add(what);
    return id;
  }

  turned(encoder: Encoder, clicks: number) {
    return this.add(encoder, clicks > 0 ? 'right' : 'left');
  }

  pressed(button: Button, down: boolean) {
    if (!down) this.held.delete(button);
    else {
      this.held.add(button);
      // as the firmware does: an octave a press, and both together back to the centre
      if (button === 'OCT-' || button === 'OCT+') {
        this.octave = this.held.has('OCT-') && this.held.has('OCT+') ? 0 : Math.max(-OCTAVES_MOST, Math.min(OCTAVES_MOST, this.octave + (button === 'OCT+' ? 1 : -1)));
      }
    }
    return this.add(button, down ? 'down' : 'up');
  }

  /** `note`: with the octave shift. Which key that is follows from the presses of OCT- and OCT+, but the FM-1 may have been moved before the test. */
  key(note: number, down: boolean) {
    const place = () => note - LOWEST - 12 * this.octave;
    if (down) {
      // The first key is asked for before any other, and an F comes: that is the first.
      const first = this.asked?.id === keyId(0) && !KEYS.some((_, k) => this.came.has(keyId(k)));
      if (first && place() % 12 === 0) this.octave += place() / 12;
      while (place() < 0) this.moves(-1);
      while (place() >= KEYS.length) this.moves(1);
    }
    const k = place();
    return KEYS[k] === undefined ? undefined : this.add(keyId(k), down ? 'down' : 'up');
  }

  /** The keys are an octave from where they were thought to be, and so are those that have answered. */
  private moves(by: number) {
    this.octave += by;
    const all = KEYS.map((_, k) => this.came.get(keyId(k)));
    all.forEach((_, k) => {
      const came = all[k + 12 * by];
      if (came) this.came.set(keyId(k), came);
      else this.came.delete(keyId(k));
    });
  }
}

/** Names for the report: "KNOB 1, key 4 to 27". `half`: what came from one. */
export function named(ids: string[], half: (id: string) => string | undefined = () => undefined) {
  const parts: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!, came = half(id);
    let end = i;
    if (id.startsWith('key ') && !came) while (ids[end + 1] === keyId(Number(ids[end]!.slice(4))) && !half(ids[end + 1]!)) end++;
    if (end > i + 1) {
      parts.push(`${id} to ${ids[end]!.slice(4)}`);
      i = end;
    } else parts.push(came ? `${id} (${came} only)` : id);
  }
  return parts.join(', ') || 'none';
}
