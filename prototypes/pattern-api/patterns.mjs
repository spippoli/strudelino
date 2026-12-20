// The same patterns in each variant. Used by the page and by both tests.
const LOAD = "await import('http://localhost:8124/lino.js')";
const line = `note("a1 a1 a2 a1 c2 a1 a1 c3 a1 a2 a1 g1 a1 c2 g2 a2")
  .s("sawtooth").lpf(sine.range(300, 2400).slow(4)).lpq(12)
  .decay(.15).sustain(0)`;
const chords = `note("<[a3,c4,e4,a4] [f3,c4,f4,a4] [g3,c4,e4,g4] [g3,b3,d4,g4]>")
  .struct("x ~ x x ~ x x ~ x ~ x x ~ x x x")
  .s("supersaw").lpf(1800).release(.2).room(.5).delay(.3)`;
const beat = `s("bd*4, [~ hh]*4, ~ cp ~ cp")`;
const garage = `note("f1 ~ ~ f1 ~ ~ ab1 ~ ~ ~ ~ eb1 ~ ~ f1 ~")`;

export const variants = {
  A: 'Like .midi(): end each pattern with .lino()',
  B: 'One line for the whole song: all(lino)',
  C: "The Device as a sound bank: .bank('lino')",
};

export const patterns = [
  {
    id: 'drums', title: 'Drums with a bank', tempo: 134,
    note: 'C uses .bank() itself, so it needs its own kit names.',
    A: `${beat}.bank("RolandTR909").gain(.8)\n  .lino()`,
    B: `all(lino)\n\n$: ${beat}.bank("RolandTR909").gain(.8)`,
    C: `${beat}.bank("lino909").gain(.8)`,
  },
  {
    id: 'line', title: 'Techno line, with fuzz and a chosen Part', tempo: 134,
    note: 'Fuzz has no Strudel name. B does not choose a Part, but could with .part(1).',
    A: `${line}\n  .lino(1, { fuzz: .7 })`,
    B: `all(lino)\n\n$: ${line}\n  .fuzz(.7)`,
    C: `${line}\n  .lino_fuzz(.7).part(1).bank("lino")`,
  },
  {
    id: 'chords', title: 'Trance chords', tempo: 138,
    note: 'Only Strudel names. In B the pattern itself is plain Strudel: without the first lines it plays anywhere.',
    A: `${chords}\n  .lino()`,
    B: `all(lino)\n\n$: ${chords}`,
    C: `${chords}\n  .bank("lino")`,
  },
  {
    id: 'garage', title: 'A stack, with a sound and a control the Device does not have', tempo: 132,
    note: 'gm_epiano1 and vowel are not on the Device. A: the piano is silent, the bass plays without vowel. B: the piano plays in the browser. C: the piano plays in the browser, the bass stops with an error.',
    A: `stack(\n  ${garage}\n    .s("sawtooth").lpf(500).vowel("a"),\n  s("bd ~ ~ hh ~ ~ cp ~"),\n  note("<[ab3,c4,eb4] [g3,bb3,eb4]>").s("gm_epiano1").gain(.5)\n).lino()`,
    B: `all(lino)\n\n$: stack(\n  ${garage}\n    .s("sawtooth").lpf(500).vowel("a"),\n  s("bd ~ ~ hh ~ ~ cp ~"),\n  note("<[ab3,c4,eb4] [g3,bb3,eb4]>").s("gm_epiano1").gain(.5)\n)`,
    C: `stack(\n  ${garage}\n    .s("lino_sawtooth").lpf(500).vowel("a"),\n  s("bd ~ ~ hh ~ ~ cp ~").bank("lino"),\n  note("<[ab3,c4,eb4] [g3,bb3,eb4]>").s("gm_epiano1").gain(.5)\n)`,
  },
  {
    id: 'song', title: 'A song in separate blocks', tempo: 138,
    note: 'In A the Library sees the names bass and lead, and gives each a Part. In B and C it sees only the sounds, so the two sawtooth lines share a Part.',
    A: `$: ${beat}.lino()\n\nbass: note("a1*8").s("sawtooth").lpf(600).lino()\n\nlead: note("e4 ~ g4 a4 ~ e4 d4 ~").s("sawtooth").delay(.4).lino()\n\n$: note("<[a3,c4,e4] [f3,a3,c4]>").s("supersaw").room(.5).lino()`,
    B: `all(lino)\n\n$: ${beat}\n\nbass: note("a1*8").s("sawtooth").lpf(600)\n\nlead: note("e4 ~ g4 a4 ~ e4 d4 ~").s("sawtooth").delay(.4)\n\n$: note("<[a3,c4,e4] [f3,a3,c4]>").s("supersaw").room(.5)`,
    C: `$: ${beat}.bank("lino")\n\nbass: note("a1*8").s("lino_sawtooth").lpf(600)\n\nlead: note("e4 ~ g4 a4 ~ e4 d4 ~").s("lino_sawtooth").delay(.4)\n\n$: note("<[a3,c4,e4] [f3,a3,c4]>").s("lino_supersaw").room(.5)`,
  },
  {
    id: 'keys', title: 'Keys on the Device (hold the buttons in the panel)', tempo: 134,
    note: 'A: each key press goes through the pattern. B: the keys play the chords sound on the Device itself, with no delay. C: the pattern plays the held chord as an arpeggio.',
    A: `$: ${beat}.lino()\n\n$: linokeys().s("supersaw").lpf(1500).room(.5).lino()`,
    B: `all(lino)\n\n$: ${beat}\n\n$: note("<[a3,c4,e4] [f3,a3,c4]>").s("supersaw").lpf(1500).room(.5).keys()`,
    C: `$: ${beat}.bank("lino")\n\n$: held("[a2,e3]").arp("0 1 2 1 0 1 2 3").s("lino_sawtooth").lpf(1500)`,
  },
];

export const codeOf = (p, v) => `${LOAD}\nsetcpm(${p.tempo}/4)\n\n${p[v]}\n`;
export const linkOf = (code) => `https://strudel.cc/#${encodeURIComponent(btoa(String.fromCharCode(...new TextEncoder().encode(code))))}`;
