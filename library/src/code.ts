// SPDX-License-Identifier: AGPL-3.0-or-later
// Reads the code in the editor, as far as the Device's panel needs: its Blocks, and what is around each slider(). It is
// not a parser: strings, comments and brackets are told apart, and code that is half typed is read as far as it goes.

/** A Block: a labelled pattern, such as `bass: note("a1")`. */
export interface Block {
  /** Its label as written: `$`, `bass`, or `_bass` when it is muted. */
  label: string;
  /** Where the label starts. */
  at: number;
  /** The first sound that it names, `bd` in `$: s("bd*4")`. Without one, Strudel's own, a triangle. */
  sound: string;
  /** It ends with .keys(): it gives the Device's keys their sound, and has no button. */
  keys?: true;
}

/** What is around a slider(). */
export interface Around {
  /** The Block it is in. undefined: in none, as in `const cut = slider(500)`. */
  block?: Block;
  /** The call it is in: `lpf` in `.lpf(slider(500))`, also in `.lpf(slider(500).mul(2))`. */
  call?: string;
  /** It is all that the call gets. */
  alone: boolean;
  /** The variable that it gives its value to: `cut` in `const cut = slider(500)`. */
  variable?: string;
  /** Its line of code. */
  line: string;
  /** How many sliders come before it on that line. */
  nth: number;
}

export interface Code {
  blocks: Block[];
  /** By where the first argument of each slider() starts. */
  sliders: Map<number, Around>;
}

const WORD = /[\w$]+/y;
const QUIET = /(?:\s+|\/\/[^\n]*|\/\*[^]*?(?:\*\/|$))+/y; // spaces and comments
const TEXT = { "'": /'(?:\\[^]|[^'\\\n])*'?/y, '"': /"(?:\\[^]|[^"\\\n])*"?/y, '`': /`(?:\\[^]|[^`\\])*`?/y } as const;

/** Whether Strudel leaves the Block out: `_bass` or `bass_`. */
export const muted = ({ label }: Pick<Block, 'label'>) => /^_|_$/.test(label);

/** The Block's label muted, or not any more. */
export const toggled = ({ label }: Pick<Block, 'label'>) => (muted({ label }) ? label.replace(/^_+|_+$/g, '') || '$' : `_${label}`);

export function read(code: string): Code {
  const { left, ...found } = parse(code, false);
  if (!left) return found;
  // A bracket is still to be closed, and would hide every Block after it: a label at the start of a line begins one all the same.
  const { left: _, ...typed } = parse(code, true);
  return typed;
}

/** `left`: how many brackets are open at the end. `resume`: a label at the start of a line closes them all. */
function parse(code: string, resume: boolean): Code & { left: number } {
  const blocks: Block[] = [];
  const sliders: Code['sliders'] = new Map();
  /** the brackets open here, with the name before each: `lpf` in `lpf(`. `whole`: the slider that is all it has so far */
  const open: { call?: string; slider?: Around; whole?: Around }[] = [];
  let block: Block | undefined;
  let named = false; // it has named its sound
  let word = ''; // the last word, while nothing has come after it
  let before = ''; // what came before that word: a mark, or the end of another word
  let last = ''; // the last mark or word
  let variable: string | undefined; // `cut`, after `cut =`
  let line = -1, nth = 0;

  const match = (at: number, what: RegExp) => {
    what.lastIndex = at;
    return what.exec(code)?.[0] ?? '';
  };
  for (let i = 0; i < code.length; ) {
    const quiet = match(i, QUIET);
    i += quiet.length;
    const c = code[i];
    if (c === undefined) break;
    const w = match(i, WORD);
    // a statement ends with a line, unless what follows goes on with it
    if (!open.length && (!last || last === ';' || (quiet.includes('\n') && w && /[\w$)\]}'"`]$/.test(last)))) {
      block = undefined;
      variable = undefined;
      word = last = '';
    }
    if (resume && open.length && w && (!i || code[i - 1] === '\n') && code[i + w.length + match(i + w.length, QUIET).length] === ':') {
      open.length = 0;
      last = '';
    }
    if (w) {
      const next = i + w.length + match(i + w.length, QUIET).length;
      if (!open.length && !last && code[next] === ':') {
        block = { label: w, at: i, sound: 'triangle' };
        named = false;
        blocks.push(block);
        i = next + 1;
        last = ':';
        continue;
      }
      before = last;
      word = last = w;
      i += w.length;
      continue;
    }
    if (c in TEXT) {
      const written = match(i, TEXT[c as keyof typeof TEXT]);
      i += written.length;
      const first = /[A-Za-z]\w*/.exec(written)?.[0];
      if (block && !named && first && last === '(' && /^(?:s|sound)$/.test(open.at(-1)?.call ?? '')) {
        block.sound = first;
        named = true;
      }
      last = c;
      word = '';
      const around = open.at(-1);
      if (around) around.whole = undefined;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') {
      if (block && c === '(' && word === 'keys' && before === '.' && !open.length) block.keys = true;
      const around = open.at(-1);
      const bracket: (typeof open)[number] = c === '(' && word ? { call: word } : {};
      if (c === '(' && word === 'slider' && before !== '.') {
        const at = i + 1 + match(i + 1, QUIET).length;
        const from = code.lastIndexOf('\n', i) + 1;
        nth = from === line ? nth + 1 : 0;
        line = from;
        const end = code.indexOf('\n', i);
        const slider: Around = {
          block, call: open.findLast(({ call }) => call)?.call, alone: false, line: code.slice(from, end < 0 ? undefined : end), nth,
          variable: !open.length && before === '=' ? variable : undefined,
        };
        sliders.set(at, slider);
        bracket.slider = slider;
        if (around && before === '(') around.whole = slider;
      } else if (around) around.whole = undefined;
      open.push(bracket);
    } else if (c === ')' || c === ']' || c === '}') {
      const closed = open.pop();
      if (c === ')' && closed?.call && closed.whole) closed.whole.alone = true;
      const around = open.at(-1);
      if (around && around.whole !== closed?.slider) around.whole = undefined;
    } else {
      const around = open.at(-1);
      if (around) around.whole = undefined;
      else if (c === '=') variable = word || undefined;
    }
    word = '';
    last = c;
    i++;
  }
  return { blocks, sliders, left: open.length };
}
