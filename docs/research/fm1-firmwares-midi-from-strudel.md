# FM-1 firmwares that stock strudel.cc can play over MIDI

Research date and access date of every source: **2026-12-24**. Nothing here was tested on an FM-1, in a simulator or
in Strudel: it comes from reading source code and makers' documents. Code links are pinned to the commit that was read,
which is not always the commit a release was built from.

## Short answer

Most of them can: of the 577 firmwares in the Firmware Hub's catalogue, **about 451 play notes that arrive over MIDI**.
Strudel's own `.midi()` in Chrome is enough, with no library to load. The ones to try first:

| For | Firmware | Why |
| --- | --- | --- |
| Playing notes, nothing to install | **Official V16** | Eight Voices, 20 notes, a channel per Voice. The CCs cover effects and performance, not the synth's own parameters. |
| Playing notes, with an open firmware | **SLOOP 2.8.5** | Three synth tracks on channels 1–3, GM drums on 10, a short standard CC map. Ignores Strudel's Start by default. |
| A large sound library | **Clipper 1.3.1** | 23 engines and 407 sounds by Program Change, on any channel, with standard CCs. Ignores Start by default. |
| Deep CC control of one synth | **J6 1.4.0** | Every sound parameter has a documented CC, on any channel. No Start problem. **PROBLEM 6 1.8.0** goes deeper, with one more voice, but Start runs its sequencer. |
| Deep CC control of FM | **OPN-1 2.0.1** | The Mega Drive's FM chip with every operator parameter on a CC, plus PSG and drums. No sequencer. |
| Deep CC control, several parts | **Adrift 0.4.0** | Up to six groups, 16 voices, about 80 CCs handled in the code. |
| Drums and a whole track | **FOMAJAM 0.1.12** | Nine tracks on channels 1–9, each a drum machine or a synth, with one fixed CC map. Ignores Start by default. **FLOOR 0.1** is simpler: a sound module with no sequencer at all. |
| Deep CC control of drums | **Elixir 1.7.1** | Seven drum tracks on channels 1–7, with CC and NRPN for the voices. |
| General MIDI, 16 channels | **GM-1 0.6.1** | 128 programs by Program Change, drums on 10. Ignores Start. |

**The main trap:** Strudel sends MIDI Start with every event that begins at cycle 0. On many firmwares that starts the
FM-1's own sequencer on top of the pattern. The "Start" column [below](#comparison) says which, and
[Start and Stop](#start-and-stop) says what to do.

**Port names mislead.** Several firmwares call themselves `Felucca` over USB, SLOOP and OberVave included. Use the name
Strudel logs.

## How complete this is

- [The Firmware Hub](https://thefirmwarehub.com)'s [catalogue](https://thefirmwarehub.com/catalog.json), updated
  2026-12-24 09:02 UTC, lists **577 firmwares** from 575 repositories. Every one is classified in the
  [appendix](#appendix-every-firmware-in-the-catalogue). Versions, dates and licences come from it unless another
  source is given.
- The official firmware comes from [M-VAVE's download page](https://www.m-vave.com/download). The catalogue still has
  V15; the maker's page has **V16**.
- 55 firmwares, 53 of them from the catalogue, were read for channels, controls and Start: the tables below. The rest were only classified, so one of
  them may be as good as those recommended.
- Outside the Hub only a [short list](#outside-the-hub) was checked. That part is **not exhaustive**.

### Classes

| Class | Firmwares | Meaning |
| --- | --- | --- |
| Plays notes | 451 | A synth, groovebox, drum machine, sampler or musical toy that sounds the notes it receives |
| Notes change parameters | 18 | Receives notes, but uses them to change a scale, key, drone or similar |
| Other MIDI only | 16 | Clock, transport, CC, Program Change or SysEx, but no notes |
| No MIDI input found | 31 | An instrument whose published source shows no handling of incoming MIDI |
| Not an instrument | 58 | Game, tutor, tool, effect, controller, MIDI sequencer or video; some still react to notes |
| Source unavailable | 3 | No source, or not the part that would show it |

How the class was found, which is the "Evidence" column of the appendix:

- A script looked for the function that takes incoming MIDI and for a note branch inside it. It found one in 489
  firmwares. A match on the byte `0x90` alone did not count.
- **read** (189): the handler was read by eye. This covers the firmwares in the tables below, all 88 where the
  script found no note branch, and a random sample of 60 where it did.
- **line** (287): only the matched lines were read by eye, not what happens to the note afterwards.
- **script** (97): the script alone, by matching the handler of a known family (Felucca, SLOOP or the dinghy kit).
- **docs** (4): the maker's text, because the published source does not show it.

**Error rate of the script**, from the random sample of 60 positives: 2 (3%) do not handle notes at all, and 3 more
receive them without playing them, so **5 of 60 (8%) were wrong for this page's question**. None of the 5 came from the
20 family matches in the sample. With 60 cases the true rate could be roughly 3–18%. In the other direction the script
missed note input in 15 of its 88 negatives. Every error found is corrected in the counts, but the **line** and
**script** entries can still hold a few: read 451 as "about".

## Comparison

"Start" is what Strudel's MIDI Start does with the firmware's default settings, unless a setting is named. "—" means
not established. **code** means that the handling of incoming MIDI was read; **docs** that it is the maker's statement.

### Synths

| Firmware (version, date) | Licence | Notes: channels and polyphony | Sound control | Start | Evidence |
| --- | --- | --- | --- | --- | --- |
| J6 1.4.0 (2026-10-29) | MPL-2.0 | any channel; 6 voices | the whole synth by CC, bend, pressure, PC | ignored | code |
| Adrift 0.4.0 (2026-11-15) | MPL-2.0 | up to 6 groups on channels set by the preset; 16 voices | about 80 CCs, bend, pressure, PC | restarts the arps only | code |
| DUELL 1.6.1 (2026-12-24) | GPL-3.0 | 1 and 2 → parts 1 and 2 | 77 CCs, bend, bank + PC | **starts it** | code |
| S1Vave 2.0.1 (2026-11-13) | GPL-3.0 | omni, or a channel for A and the next for B; 8 voices | about 40 CCs, PC | **starts it** | code |
| M-VANCE 4.5 (2026-12-22) | GPL-3.0 | two parts, channels per program; 12 voices | about 40 CCs, bend, PC | **starts it** | code |
| ANTHEM 0.1 (2026-12-14) | MPL-2.0 | any channel; one voice | about 40 CCs, bend, pressure | restarts gate and delay | code |
| DX747 0.1 (2026-11-06) | GPL-3.0 + SDK exception | 8 parts on 1–8; 16 voices | CC 1, 2, 4, 7, 10, 11, 64, 71/74, 91; bend, PC; DX7 SysEx | ignored | routing in code; engine closed |
| PROBLEM 6 1.8.0 (2026-12-12) | MPL-2.0 | one channel, set in GLO; 7 voices | about 70 CCs, bend, pressure, PC | **starts it** | [code](https://github.com/swtdr34mz-afk/PROBLEM-6/blob/f2594ba9e7f69a7a6214d51008715df13af25325/dsp/clock.c#L250-L280), [CCs](https://github.com/swtdr34mz-afk/PROBLEM-6/blob/f2594ba9e7f69a7a6214d51008715df13af25325/README.md#L200-L281) |
| OPN-1 2.0.1 (2026-11-13) | GPL-3.0 | 1–6 and 12–15 → part 1; 7–9 PSG, 10 drums, 11 noise | every FM operator by CC, bend, PC | no handler found | [code](https://github.com/putchdev/opn-1/blob/9651acd3b415ef64dfbf201bd23950c2f4a43393/firmware/src/opn1.c#L2287-L2291), [docs](https://github.com/putchdev/opn-1/blob/9651acd3b415ef64dfbf201bd23950c2f4a43393/docs/MIDI.md#L15-L110) |
| Clipper 1.3.1 (2026-11-04) | GPL-3.0 | omni; two layers in MULTI; MPE | macros on CC 16–19, about 20 standard CCs, bend, pressure, bank + PC | ignored | [code](https://github.com/isod89/clipper-fm1/blob/7bc15a950a8b3fd51aec280514905448e4faaf1b/firmware/src/seq.c#L3283-L3292) |
| Stallion 1.1 (2026-11-17) | GPL-3.0 | as Clipper; 26 engines | as Clipper, plus two free CCs into its matrix | ignored | [code](https://github.com/EberonLtd/stallion-fm1/blob/869b759e4dbdf3e85d37e074c5d3243a7eb13422/firmware/src/seq.c#L3965-L3975), [docs](https://github.com/EberonLtd/stallion-fm1/blob/869b759e4dbdf3e85d37e074c5d3243a7eb13422/docs/midi.md) |
| CS-1 2026.10.22 | GPL-3.0 | omni | CC 5, 7, 64, 80–87, 16 learnable; bend, pressure, PC | resets the LFO only | [code](https://github.com/twochannels/CS-1/blob/5dce8fadd3aa86cf47a3290289ee1c10b7c102e4/firmware/src/cs1.c#L1222-L1240) |
| M-Vsynth2 1.8 (2026-12-20) | GPL-3.0 | one channel or any; 8 voices | a CC per knob, bend, bank + PC | ignored | [code](https://github.com/bk40-home/M-Vsynth2/blob/63e327ca947439f72e0450d07bc792b66a28af1d/firmware/src/mvsynth2.c#L335-L351) |
| OberVave 4.0 (2026-12-13) | GPL-3.0 | tracks on consecutive channels | CC 1, 5, 7, 64, 71–74 and the rest from CC 20 up; bend, PC | **starts it** unless SYNC INTERNAL | [code](https://github.com/zvenson/obervave/blob/230af04fdd4b14d275f154dc1bf30ed9d0bed1b3/firmware/src/obervave.c#L2181-L2210) |
| MB-1 0.25.1 (2026-11-25) | MIT | any channel; mono | a CC per parameter | **starts it** | [code](https://github.com/leonardolopezchavira/minibrute-fm1/blob/169912f97daaece5a8b591e9efee9cd80c025edb/app/app.c#L600-L623) |
| GATOR 0.6 (2026-10-17) | GPL-3.0 | mono | CC 1, 16–19; bend, pressure | no handler found | [code](https://github.com/npi3pak/fm1-gator/blob/92f923e0b9fe6101d5cd422cffa5946ce20d785a/firmware/apps/gator/app.c#L800), [docs](https://github.com/npi3pak/fm1-gator/blob/92f923e0b9fe6101d5cd422cffa5946ce20d785a/docs/MANUAL.md#L278-L289) |
| h1 0.4.0 (2026-11-27) | MIT | any channel | CC 20–23; bend, wheel and pedal opt-in | no handler found | [code](https://github.com/jakehandy/h1/blob/144e131c909aeb47dbd3bfa72fbbc2de2a3383e9/core/ui.c#L570), [docs](https://github.com/jakehandy/h1/blob/144e131c909aeb47dbd3bfa72fbbc2de2a3383e9/README.md#L164-L170) |
| Jekyll/Hyde 1.0.1 (2026-12-06) | not given | 3 and 4, a mono synth each | about 50 CCs | restarts running sequences only | [docs](https://github.com/Wonderboy100/jekyll-hyde/blob/3941073c36d9aa33ef8b2034ad54e47051754b1f/README-JEKYLL-HYDE.md#L247-L300) |
| SY1 1.0.0 (2026-11-21) | MIT | one synth, two parts, or four on 1–4 | few CCs, by mode; bend, pressure, PC | resets the arps only | [code](https://github.com/fenderberg/fm1-sy1/blob/d21543fc27e4e9c32cf4222e91fc1196671d2556/app/app.c#L428-L431) |
| FMav-1 0.6.4 (2026-11-20) | GPL-3.0 | — | CC from 20 up, NRPN, PC | restarts arp and clock | [code](https://github.com/wootr0p/fmav1/blob/945edb2257c9729314c772a6a32cee7948402349/firmware/src/fmav1.c#L807-L817) |
| Crescent 2.2.0 (2026-12-16) | MPL-2.0 | one channel | CCs; PC picks the oscillator | starts it in SEQ mode STEP or TAPE | [code](https://github.com/dr-saff/crescent/blob/f0edd80af36b170e66eb11000ad47456df680042/crescent/app.c#L1718-L1740) |
| DEEP FIELD 1.11 (2026-11-17) | MPL-2.0 | drone, or 8 voices | macros on CC 16–19 and a CC map; bend, pressure, PC | read as clock start | [code](https://github.com/WisestWizard/deepfield/blob/f6d635c615f38c89839327748cd8cac45eb2aa7b/deepfield/app.c#L124-L138) |
| Bark EP 20261206.0 | GPL-3.0 | all channels | 67 parameters by CC | **starts it** | [code](https://github.com/areichow/bark-ep/blob/6b37d431d588bef535034af257dd56ae04bd4591/firmware/src/bark-ep.c#L1869-L1875) |
| Frodhes 1.0.0 (2026-12-20) | GPL-3.0 | 14 voices | — | **starts it** | [clock](https://github.com/leonardoMirabal/frodhes/blob/ab55b06487722bb3f13c830bf80086cad27a985d/firmware/src/tempo.c#L166), [default](https://github.com/leonardoMirabal/frodhes/blob/ab55b06487722bb3f13c830bf80086cad27a985d/firmware/src/params.c#L367) |

### Grooveboxes and multi-part instruments

| Firmware (version, date) | Licence | Notes: channels and polyphony | Sound control | Start | Evidence |
| --- | --- | --- | --- | --- | --- |
| Official V16 (2026-10-21) | closed | 8 Voices, a channel each; 20 notes shared | FX on CC 70–93; CC 1, 2, 4, 7, 11, 64; bend; PC | may start the sequencer | docs |
| FM1 Open V14 (2026-10-19) | GPL-3.0 app, closed engine | 1–7 → tracks 1–7, 10 → track 8 | about 15 CCs, by engine | probably starts it | docs; code in part |
| SLOOP 2.8.5 (2026-11-04) | GPL-3.0 | 1–3 synths, 10 drums, others the selected track | 12 CCs, 16 learnable, bend, PC | ignored | code |
| Skiff 2.8 (2026-12-12) | GPL-3.0 | 1–6 → tracks 1–6 | about 11 CCs, 10 learnable, bend, bank + PC | ignored | code |
| Felucca 1.8.6 (2026-12-22) | GPL-3.0 | 1–4 → tracks 1–4 | about 11 CCs, bend, PC | ignored | code |
| JIANT V10.9.61 (2026-12-23) | GPL-3.0 | 1–6 → tracks 1–6 (5 and 6 need TRACKS 6) | 23 mapped CCs, bend, PC; NRPN per the docs only | ignored | code, except NRPN |
| FLOOR 0.1 (2026-12-14) | MPL-2.0 | 10 drums, 1 bass, 2 pad, 3 pluck, 4 risers | CCs on every part | no sequencer | code |
| X0X 1.3.1 (2026-11-29) | GPL-3.0 | 10 = 909, 11 = 808, 2 and 3 = 303s, 4 = break | CCs on every part and the mixer | **starts it** | code |
| FOMAJAM 0.1.12 (2026-11-10) | GPL-3.0 | 1–9 → tracks 1–9, 10 the selected track | about 25 CCs a track, song and effects on 16 | ignored | [code](https://github.com/konsumer/fomajam/blob/bf21d39510f9d38752560c17f2fba93639ccfcc0/src/main.c#L1837-L1899), [CCs](https://github.com/konsumer/fomajam/blob/bf21d39510f9d38752560c17f2fba93639ccfcc0/CC.md) |
| cursed os 0.21.0 (2026-12-11) | GPL-3.0 | 1–6 → six tracks | about 25 CCs, bend, PC | ignored unless CLOCK is USB or TRS | [code](https://github.com/cursedsound-music/CS_FM1/blob/20541eb120986b377e3474199efa7a406b771755/firmware/src/midi_control.c#L583), [docs](https://github.com/cursedsound-music/CS_FM1/blob/20541eb120986b377e3474199efa7a406b771755/docs/MANUAL.es.md#L2259-L2293) |
| LOOM-8 0.43 (2026-12-24) | MPL-2.0 | 1–8 → T1–T8; kits on notes 36–46 | about 20 CCs a track, mixer and effects on 9–11 | **starts it**; CLOCK internal stops that | [code](https://github.com/charlesvestal/fm1-loom/blob/98ba14c6bfefccdc3d291b2591b2e3b3378db9bc/app/engine.c#L1214-L1240), [CCs](https://github.com/charlesvestal/fm1-loom/blob/98ba14c6bfefccdc3d291b2591b2e3b3378db9bc/docs/MANUAL.md#L1556-L1590) |
| BLOOM 0.7 (2026-12-12) | MPL-2.0 | 1–4 sounds, 10 kit, 5 and 6 tape decks; 8 voices | CCs on every part and the effects, bend, PC | **starts it** | [code](https://github.com/alextrzyna/fm1-bloom/blob/cc7594fd42215357503739ebd93e35bb9f4cdc11/app/app.c#L641), [docs](https://github.com/alextrzyna/fm1-bloom/blob/cc7594fd42215357503739ebd93e35bb9f4cdc11/app/docs/MANUAL.md#L340-L405) |
| MONO2K 1.13 (2026-11-20) | GPL-3.0 | 1–6 → tracks 1–6 | about 40 CCs a track, Monomachine numbers | **starts it** | [code](https://github.com/InigoHernandez/mono2k/blob/b814b0a12a60ff6aa5ea9e7d2a3c66e2c3c2838f/firmware/src/m2k_seq.c#L1149-L1157), [CCs](https://github.com/InigoHernandez/mono2k/blob/b814b0a12a60ff6aa5ea9e7d2a3c66e2c3c2838f/README.md#L89) |
| Mutable Dreams 2.5 (2026-12-10) | GPL-3.0 | 1–6 → six tracks | about 10 CCs a track, macros on channel 16 | — | [code](https://github.com/kidbee85-beep/mutable-dreams/blob/8729227dc0c2111034d408712b426d18c91b7bbf/app/dsp/dreams.cpp#L3278), [docs](https://github.com/kidbee85-beep/mutable-dreams/blob/8729227dc0c2111034d408712b426d18c91b7bbf/DEVELOPMENT-NOTES-BLE.md#L31) |
| BoopBox 1.9.10 (2026-11-23) | GPL-3.0 | a channel per track, 10 drums | about 12 CCs, 16 learnable, NRPN for every parameter | only with SYNC USB or TRS | [code](https://github.com/Josh-McFarlin/boopbox/blob/75d2a5989072024dcf54fbeb50389387e5f42594/project/firmware/src/seq.c#L3502-L3511), [docs](https://github.com/Josh-McFarlin/boopbox/blob/75d2a5989072024dcf54fbeb50389387e5f42594/GUIDE.md#L1136-L1160) |
| Melodee 1.6.1 (2026-11-02) | GPL-3.0 | 1–4 → tracks 1–4, 10 drums | — | probably ignored: clock INT | [code](https://github.com/keremimo/melodee/blob/73b54d4946c945a17b28bd99462dbaa07afecca2/firmware/src/midi_control.c#L389) |
| Bass Something 2 0.9.6 (2026-12-19) | MPL-2.0 | 1 bass, 10 drums, 3 piano, 4 organ | about 70 CCs, bend, pressure | **starts it** unless CLOCK INT | [code](https://github.com/imijes/bass-something-2/blob/5638d6cb102d827c4b6f2c8e0c9babde8aa2eff9/app.c#L1505-L1521), [docs](https://github.com/imijes/bass-something-2/blob/5638d6cb102d827c4b6f2c8e0c9babde8aa2eff9/docs/MANUAL.md#L1326-L1345) |
| SIDOU 2.1.2 (2026-12-23) | GPL-3.0 | omni; four parts in MULTI | CC and NRPN for every parameter, PC | plays the song, once a clock arrives | [docs](https://github.com/dsablic/sidou/blob/191142995d98eebc6bc88e3c1727e21fa8988152/docs/reference/midi.md#L336-L352) |
| PT/FM 1.3 (2026-12-19) | GPL-3.0 | — | — | **plays the song** | [code](https://github.com/hitosu/ptfm/blob/ebb23b83161b6f53f7e27e75d7439e83ca51b932/fw/core/midi/midi.c#L466-L485) |

### Drums and samplers

| Firmware (version, date) | Licence | Notes: channels and polyphony | Sound control | Start | Evidence |
| --- | --- | --- | --- | --- | --- |
| Elixir 1.7.1 (2026-12-03) | GPL-3.0 | 1–7 → D1 D2 D3 SN CY CH OH, 10 global | CC and NRPN for the voices, PC | ignored | code |
| fm1-tonic 1.9.13 (2026-12-14) | GPL-3.0 | drums on GM notes, by part | CCs behind a setting | **starts it** | code |
| Electro Six 1.0 (2026-12-21) | GPL-3.0 | six voices, a channel each; the pitch is not used | a CC per parameter, NRPN | **starts it** | [code](https://github.com/hexcode-records/Electro-SIx/blob/54d5f4d3e7447504bafcaad9eaa300799e3dfe6f/Firmware/elixir-six-release-upstream/firmware/src/ed_runtime.c#L320-L333) |
| Son of Perk 1.0 (2026-12-20) | GPL-3.0 | drums on notes 36–39, bass from 48 | CC 16–55, eight a voice; modes on 56–70 | **starts it** unless SYNC is off | [code](https://github.com/ShadyBaklawa/son-of-perk/blob/f689f6198bacff2ec5134e8a2587a11cb8913c63/firmware/src/perk.c#L1403-L1409), [docs](https://github.com/ShadyBaklawa/son-of-perk/blob/f689f6198bacff2ec5134e8a2587a11cb8913c63/README.md#L166-L169) |
| Phreak 0.9.216 (2026-12-23) | GPL-3.0 | 1–4 → tracks 1–4 | a large CC map | ignored | [code](https://github.com/Phreak-o-Mat/Phreak/blob/4b2f52214b44a901fdb7b3e0e417803a6aa588db/firmware/src/seq.c#L1505-L1514), [CCs](https://github.com/Phreak-o-Mat/Phreak/blob/4b2f52214b44a901fdb7b3e0e417803a6aa588db/MIDI_CC.md) |
| zp12 3.0 (2026-11-27) | GPL-3.0 | any channel, notes 36–67 = 32 sample pads | none; PC picks a loop | ignored | [code](https://github.com/zvenson/zp12/blob/70972d2dc0f25decec6e28b2b35f85b3f55dc491/firmware/src/zp12.c#L356-L363) |

### General MIDI and MT-32 modules

| Firmware (version, date) | Licence | Notes: channels and polyphony | Sound control | Start | Evidence |
| --- | --- | --- | --- | --- | --- |
| GM-1 0.6.1 (2026-12-07) | GPL-3.0 | 16 channels, drums on 10; 24 voices | GM controllers, bend, PC | ignored | code |
| fm1-sf2 1.2.0 (2026-11-19) | not given in the catalogue | 16 channels, drums on 10; 40 voices | GM controllers, bend, bank + PC | ignored | code |
| Polly 0.6.5 (2026-11-29) | GPL-3.0 | 16 channels | GM controllers, PC | **starts the arranger** | code |
| FM1-GM 1.2.0 (2026-11-08) | GPL-3.0 | the selected track, or 16 channels in MULTI | GM controllers, bend, PC in MULTI | **starts it** | code |
| EMPTY32 1.0 (2026-12-15) | GPL-2.0 | MT-32 with 9 parts, or GM/GS on 16 channels | PC, MT-32 SysEx | no sequencer | [docs](https://github.com/msaarna/empty32/blob/f44b55d8e83600bb8900183842d4c4183976a459/README.md#L50-L60) |
| MTvave-32 1.0.1 (2026-11-30) | MIT | MT-32 parts; 16 voices + 8 drum voices | PC, MT-32 SysEx | ignored | [code](https://github.com/dani-the-alien/MTvave-32/blob/34fedc499c9892422623cd45eb46e7c685457c9e/core/src/mtv_synth.c#L506-L517) |

[Dinghy](https://github.com/zvenson/dinghy/blob/14cda7a85d867d9fce7fdc1359b811866cad360e/firmware/src/kit_midi.h#L77-L110), the platform under many of these, also has a small synth: notes,
bend and CC 1, 7, 64, 120 and 123.

USB: felucca-bsp, the hardware layer under Felucca and many of these firmwares, presents a
[class-compliant USB-MIDI interface](https://github.com/hugelton/felucca-bsp/blob/c29b16931fa017a0ec4ede14c96d4176b1fa294f/chip/usb.c#L4-L25).
The official manual says the FM-1 ["appears as a standard USB MIDI device"](https://m.media-amazon.com/images/I/A1WOydif9HL.pdf).
Chrome should therefore see them without a driver (inferred).

### USB port names

Read in the USB descriptor or build settings, except where noted. They are what `.midi('…')` must contain.

| Port | Firmwares |
| --- | --- |
| `Felucca` | Felucca, SLOOP, Skiff, S1Vave, M-VANCE, M-Vsynth2, OberVave, CS-1, SIDOU, FMav-1, GATOR, Son of Perk |
| Own name + ` FM-1` | `J6`, `FLOOR`, `X0X`, `ANTHEM`, `Polly`, `Adrift`, `PROBLEM 6`, `OPN-1`, `LOOM-8`, `BLOOM`, `MONO2K`, `MB-1`, `h1`, `Melodee`, `Phreak`, `zp12`, `CRESCENT`, `DEEP FIELD`, `Mutable Dreams`, `Bass Something 2`, `Bark-EP`, `Frodhes` |
| Own name | `Elixir`, `Clipper`, `Stallion`, `FOMAJAM`, `FM1-GM`, `FM1 Tonic` |
| Other | `GM-1 FM1`, `FM-1 DUELL`, `FM-1 PT/FM`, `FM-1 MTvave-32`, `BoopBox FM-1`, `Electro Six`, `SY1 QUAD Experiment`, cursed os `FM-1` (its manual says `JIANT FM`), JIANT `FM-1` or `JIANT` |
| Not found | Official firmware, FM1 Open, DX747, fm1-sf2, Jekyll/Hyde, EMPTY32 |

## The Strudel side

Read from Strudel at commit
[`6a80d7b`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs),
2026-12-24. The file served by strudel.cc that day,
[`midi.fBYZZUvw.js`](https://strudel.cc/_astro/midi.fBYZZUvw.js), was read side by side with that source: the
paths for notes, CC, `midimap`, Program Change, NRPN, SysEx, bend, pressure, clock, Start and Stop are equivalent.

### What `.midi()` sends

- **Port.** A name matches any output that [contains it](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/util.mjs#L27-L45).
  With no name it takes a port with "IAC" in it, else the first output, which may not be the FM-1. Always pass the
  name. The log prints the ports found.
- **Notes.** Note on with velocity = [`gain` × `velocity`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L397),
  which must stay [between 0 and 1](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L279-L280),
  and a note off just before the event ends. The default velocity is 0.9 and the
  [default channel 1](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L329-L332).
  Drums need note numbers in `note("36 38")`: `s("bd")` sends no note.
- **Channel.** [`midichan`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/website/src/pages/learn/input-output.mdx#L63), 1–16.
- **CC.** `ccn` is the number and `ccv` a value [from 0 to 1, sent as 0–127](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L205-L215).
  For a raw value *v* write `ccv(v/127)`. One event carries one `ccn`. A
  [`midimaps`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L130-L163)
  entry sends one CC for **every** mapped control on the event, all with the same timestamp; see the
  [J6 example](#j6-140-a-whole-synth-by-cc).
- **Ranges in a midimap.** `min` and `max` default to 0 and 1, so a control in other units, such as `lpf` in Hz, needs
  them. The value is [clamped to the range, then raised to `exp`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L168-L176).
- **Smoothness.** A CC goes out once per event. A sweep needs `segment(n)`, and it moves in steps.
- **Order.** In one event, `midimap` CCs go [before the note; Program Change, `ccn`/`ccv`, NRPN and bend after it](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L399-L455).
  A Program Change on the same event as a note therefore arrives after the note.
- **Others.** `progNum` 0–127, `midibend` −1 to 1, `miditouch` 0 to 1 (channel pressure), `sysexid`/`sysexdata`, and
  [`nrpnn("msb:lsb")` with `nrpv`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/core/controls.mjs#L3305-L3325).
  Unlike `ccv`, `nrpv` is a raw 0–127 number.

### Start and Stop

- Every event that begins at cycle 0 also sends
  [MIDI Start](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L457-L461).
  Several `$:` lines send several Starts.
- Stopping the pattern sends
  [MIDI Stop to every MIDI output](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/packages/midi/midi.mjs#L78-L82) of the computer.
- MIDI clock is **not** sent unless the pattern asks, for example with
  [`midicmd("clock*48")`](https://codeberg.org/uzu/strudel/src/commit/6a80d7b5564f6df46c5c402ca4e8e3bde82dcdcf/website/src/pages/learn/input-output.mdx#L97-L103).
  A sequencer started this way runs at its own tempo or waits for a clock, depending on the firmware.

What to do on a firmware that obeys Start, safest first:

1. Turn it off, where a setting exists: DUELL's *MIDI START/STOP OFF*, M-VANCE's *CLK IN OFF*, LOOM-8's *CLOCK
   internal*, Son of Perk's *SYNC* off, and the internal clock of Polly, OberVave, Bass Something 2, Bark EP and Frodhes.
2. Leave the FM-1's own pattern empty.
3. Shift every line so that nothing begins at cycle 0, for example with `.late(1/128)`. This follows from the code and
   is untested.

## Recommended firmwares

All snippets are **untested**. Check port names against the ones Strudel logs. In Strudel, use single quotes for the
port name: double quotes become mini-notation.

### Official V16: notes with nothing to install

- [V16 release notes](https://yms-file-store.oss-cn-hongkong.aliyuncs.com/software/releaseNote/firmware/FM-1.txt): eight
  Voices, each with its own MIDI channel, level and pan, sharing 20 notes. The V15 notes in the same file say V15 had
  one part and 12 notes.
- The notes give these CCs: FX on **CC 70–93**, only on the **Effect Ch** (Filter 70–73, Reverb 74–77, Delay 78–81,
  Distortion 82–85, Chorus 86–89, Phaser 90–93); CC 1, 2 and 4 for modulation; CC 7 master volume; CC 11 expression.
- **The maker's [MIDI document](https://yms-file-store.oss-cn-hongkong.aliyuncs.com/software/releaseNote/firmware/FM-1%20MIDI%20EN.docx)
  is out of date for V16.** It still lists the FX on CC 0–23, which the V16 notes say no longer work. It is the source
  for the rest: notes on all channels by default, Effect Ch 2, Program Change 0–127, bend, sustain, and single DX7
  parameters by SysEx. Whether V16 kept those defaults was not found.
- On the Effect Ch, V16 uses notes 0–26 to light the key LEDs and they make no sound.
- No CC for the FM synth's own parameters (operators, envelopes) was found.
- Start: the MIDI document says it plays from step 0, and the V16 notes say external MIDI follows its own
  start-position rules. So expect Start to run the sequencer. Whether that depends on the clock setting is not stated.
- In a [thread on M-VAVE's forum](https://forum.m-vave.com/bbs/api/forum/topics/23/replies?lang=en&currentPage=1&pageSize=20&authorOnly=false&order=asc),
  a user reports two V16 problems: CC 7 now overrides the output volume, whatever the MASTER knob says, and many notes
  sent at once can stop the sound. One report, not confirmed by the maker: **avoid CC 7**, and start with few notes.

```js
// Untested. USB port name not found: replace 'FM-1' with the one Strudel logs.
$: note("<c3 a2 f2 g2>*2").midichan(1).midi('FM-1')
// Effect Ch (2 in the older document). CC 72 should be the filter's cutoff: order inferred from V15.
$: ccn(72).ccv(sine.segment(16).slow(4)).midichan(2).midi('FM-1')
```

### SLOOP 2.8.5: an easy open groovebox

- Channels [1, 2, 3 for the synths and 10 for the drums](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/GUIDE.md#L958-L982);
  any other channel plays the selected track. Drums use GM notes (36 kick, 38 snare, 42 hat, 46 open hat).
- [CCs](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/GUIDE.md#L1005-L1034): 5 glide,
  7 level, 10 pan, 11 expression, 71 resonance, 72 release, 73 attack, 74 cutoff or brightness, 75 decay, 91 reverb,
  93 chorus, 94 delay. MIDI LEARN binds up to 16 others.
- Code: [notes and CCs](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/firmware/src/seq.c#L3437-L3530);
  Start is [ignored](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/firmware/src/seq.c#L3176-L3180)
  with SYNC at INT, [the default](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/firmware/src/params.c#L170).

```js
// Untested. The USB port is called 'Felucca', not 'SLOOP'.
$: note("c2 [c2 eb2] g1 bb1").midichan(1).midi('Felucca')
$: ccn(74).ccv(sine.range(.2,.9).segment(16).slow(4)).midichan(1).midi('Felucca')
$: note("36 42 38 42").midichan(10).midi('Felucca')
```

### J6 1.4.0: a whole synth by CC

- A six-voice Juno-style synth that listens on [any channel](https://github.com/JackieAlacrity2373/fm1-j6/blob/daa88230233cc3db9cc478f3e22e4449aa6d2f77/docs/MIDI_CC.md#L11).
- [Full CC chart](https://github.com/JackieAlacrity2373/fm1-j6/blob/daa88230233cc3db9cc478f3e22e4449aa6d2f77/docs/MIDI_CC.md):
  20 range, 21 saw, 22 pulse, 23 sub, 24 noise, 25 pulse width, 27 filter envelope, 31 high-pass, 74 cutoff,
  71 resonance, 73/75/70/72 ADSR, 76–79 LFO, 93 chorus, and more. Values above a control's maximum are clamped, so for
  the chorus (0–3) send `ccv(2/127)`, not `ccv(.5)`.
- Code: [input](https://github.com/JackieAlacrity2373/fm1-j6/blob/daa88230233cc3db9cc478f3e22e4449aa6d2f77/src/app.c#L174-L191).
  It drops every status from `0xF0` up, so Start and Stop do nothing.
- The chart asks for CCs [about 2 ms apart](https://github.com/JackieAlacrity2373/fm1-j6/blob/daa88230233cc3db9cc478f3e22e4449aa6d2f77/docs/MIDI_CC.md#L125):
  a long burst can overflow the input. A midimap sends its CCs with no gap, so keep it to a few controls.

```js
// Untested.
$: note("<[c3,eb3,g3] [ab2,c3,eb3]>").midichan(1).midi('J6 FM-1')
$: ccn(74).ccv(sine.range(.2,.8).segment(32).slow(4)).midichan(1).midi('J6 FM-1')
$: ccn(93).ccv(2/127).midichan(1).midi('J6 FM-1')
```

With a midimap, Strudel's named controls drive the synth. The ranges are a choice, not the J6's real units: here
`lpf(8000)` is the CC's maximum, not 8000 Hz.

```js
// Untested.
midimaps({ j6: {
  lpf:     { ccn: 74, min: 0, max: 8000, exp: 0.5 },
  lpq:     { ccn: 71, min: 0, max: 50 },
  attack:  { ccn: 73, min: 0, max: 2, exp: 0.5 },
  release: { ccn: 72, min: 0, max: 4, exp: 0.5 },
} })
$: note("<[c3,eb3,g3] [ab2,c3,eb3]>*2")
  .lpf(sine.range(400,4000).slow(4)).lpq(10).attack(.01).release(.5)
  .midimap('j6').midichan(1).midi('J6 FM-1')
```

Each CC goes out once per note event. For a smooth sweep under a held chord, use the `segment` line above instead.

### Adrift 0.4.0: deep CC on up to six parts

- A 16-voice resonator synth split into up to six groups. Each group answers on its own channel, and groups may share
  one. The channels are [set by the preset](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/src/synth/presets.c#L1617-L1630),
  so check the GRP page before using more than channel 1.
- [CC chart](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/README.md#L217-L240): exciter 14–21, envelope 1
  on 22–28, LFOs 31–38 and 83–86, filter 74/71, resonator feedback 75, envelope 2 on 73/80/81/72, arps 102–109, effects
  110–119. Program Change 0–23 loads the factory presets.
- Code: [CCs](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/src/synth/midi.c#L11-L225) and
  [messages](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/src/synth/midi.c#L233-L308).
  Start [only resets the arpeggiators](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/src/synth/arp.c#L332-L350).

```js
// Untested.
$: note("c3 g3 eb3 bb3").midichan(1).midi('Adrift FM-1')
$: ccn(75).ccv(sine.range(.3,.8).segment(16).slow(8)).midichan(1).midi('Adrift FM-1')
```

### OPN-1 2.0.1: FM by CC

- The Mega Drive's YM2612. By default one patch answers on channels 1–6 and 12–15; 7–9 are the PSG tones, 10 the drums
  and 11 noise. **Keep off channels 15 and 16**: they also carry its data transfers.
- [Every operator parameter has a CC](https://github.com/putchdev/opn-1/blob/9651acd3b415ef64dfbf201bd23950c2f4a43393/docs/MIDI.md#L77-L110): 14 algorithm, 15 feedback, 16–19 operator levels,
  20–23 multiples, 43–46 attack, 59–62 release. Program Change 0–127 picks a sound from its library.
- Leave its MIDI setting on the default, *Normal*: in *PANEL* mode it [ignores CCs](https://github.com/putchdev/opn-1/blob/9651acd3b415ef64dfbf201bd23950c2f4a43393/firmware/src/opn1.c#L2290-L2295).
- No sequencer, and no Start handler was found in the code.

```js
// Untested.
$: note("c2 c3 eb2 g2").midichan(1).midi('OPN-1 FM-1')
$: ccn(16).ccv(sine.range(.4,.9).segment(16).slow(4)).midichan(1).midi('OPN-1 FM-1')
$: ccn(15).ccv("<0 .4 .8>").midichan(1).midi('OPN-1 FM-1')
```

### PROBLEM 6 1.8.0: more voices and CCs than J6, with a catch

- Seven Prophet-6-style voices and [about 70 CCs](https://github.com/swtdr34mz-afk/PROBLEM-6/blob/f2594ba9e7f69a7a6214d51008715df13af25325/README.md#L200-L281), mostly with the Prophet-6's own
  numbers: 102 low-pass cutoff, 103 resonance, 106 high-pass, 43–46 amp envelope, 50–53 filter envelope, 85–90 chorus
  and reverb, 115–119 delay. **Cutoff is CC 102, not 74.**
- CCs edit the sound of the track on screen. Start [runs its sequencer](https://github.com/swtdr34mz-afk/PROBLEM-6/blob/f2594ba9e7f69a7a6214d51008715df13af25325/dsp/clock.c#L250-L280), so keep its
  sequence empty. That is why J6 stays first.

```js
// Untested.
$: note("<[c3,eb3,g3,bb3] [ab2,c3,eb3,g3]>").midichan(1).midi('PROBLEM 6 FM-1')
$: ccn(102).ccv(sine.range(.3,.8).segment(32).slow(4)).midichan(1).midi('PROBLEM 6 FM-1')
```

### Clipper 1.3.1: many sounds, little setup

- 23 engines and 407 sounds. It listens on every channel by default. Program Change picks a sound, with CC 0 as
  the bank.
- [CCs](https://github.com/isod89/clipper-fm1/blob/7bc15a950a8b3fd51aec280514905448e4faaf1b/docs/midi.md): 74 cutoff or brightness, 71 resonance, 73/75/72 envelope, 16–19 four macros, 91/93/94 effect sends.
- Start is [ignored](https://github.com/isod89/clipper-fm1/blob/7bc15a950a8b3fd51aec280514905448e4faaf1b/firmware/src/seq.c#L3283-L3288) with SYNC at internal,
  [the default](https://github.com/isod89/clipper-fm1/blob/7bc15a950a8b3fd51aec280514905448e4faaf1b/firmware/src/params.c#L235). Stallion 1.1 is a fork with more engines and the same MIDI.

```js
// Untested.
$: note("c2 eb2 g2 bb2").midichan(1).midi('Clipper')
$: ccn(16).ccv(sine.segment(16).slow(4)).midichan(1).midi('Clipper')
```

### FOMAJAM 0.1.12: drums and synths on nine channels

- Channels 1–9 play tracks 1–9. In a new song [tracks 1–7 are drum machines, 8 is a saw lead and 9 a sub bass](https://github.com/konsumer/fomajam/blob/bf21d39510f9d38752560c17f2fba93639ccfcc0/src/main.c#L1944-L1990).
  Drum tracks take [General MIDI drum notes](https://github.com/konsumer/fomajam/blob/bf21d39510f9d38752560c17f2fba93639ccfcc0/src/main.c#L1837-L1857), so one track is a whole kit.
- [One CC map for every track](https://github.com/konsumer/fomajam/blob/bf21d39510f9d38752560c17f2fba93639ccfcc0/CC.md): 7 level, 14 machine, 20–27 the engine's eight parameters, 28 tune,
  29 decay, 30 tone, 73/75/70/72 envelope, 91/93/94 sends. Channel 16 has the song's tempo and effects.
  Of these, 20–27 and the envelope work on synth tracks only, 29 and 30 on drum tracks only; a track ignores the others.
- Start is [dropped](https://github.com/konsumer/fomajam/blob/bf21d39510f9d38752560c17f2fba93639ccfcc0/platform/clock.c#L102-L109) with SYNC at INT, [the default](https://github.com/konsumer/fomajam/blob/bf21d39510f9d38752560c17f2fba93639ccfcc0/src/main.c#L1921-L1925).
  Its version number is still 0.1.

```js
// Untested.
$: note("36 42 38 42").midichan(1).midi('FOMAJAM')
$: note("a1*8").midichan(9).midi('FOMAJAM')
$: note("<a3 c4 e4 g4>*4").midichan(8).midi('FOMAJAM')
$: ccn(20).ccv(sine.range(.2,.9).segment(16).slow(4)).midichan(8).midi('FOMAJAM')
```

### FLOOR 0.1: drums, bass and chords together

- A sound module with no sequencer. [Parts](https://github.com/alextrzyna/fm1-floor/blob/adbaac8f44487e2ecb971bbfefa930b31951fcc5/app/docs/MANUAL.md#L37-L47):
  channel 10 kick (36, 35) and drums (38 snare, 39 clap, 42 hat, 46 open hat), 1 bass, 2 pad and 3 pluck with six notes
  each, 4 risers.
- [CCs](https://github.com/alextrzyna/fm1-floor/blob/adbaac8f44487e2ecb971bbfefa930b31951fcc5/app/docs/MANUAL.md#L107-L164):
  74 and 71 are cutoff and resonance on channels 1, 2 and 3; on channel 10, 20–24 shape the kick. CC 85 sets each
  part's pump depth.
- Code: [input](https://github.com/alextrzyna/fm1-floor/blob/adbaac8f44487e2ecb971bbfefa930b31951fcc5/app/app.c#L86-L105).
- It is a first version, 0.1.

```js
// Untested.
$: note("36*4").midichan(10).midi('FLOOR FM-1')
$: note("~ 42 ~ 42").midichan(10).midi('FLOOR FM-1')
$: note("c2*8").midichan(1).midi('FLOOR FM-1')
$: ccn(74).ccv(saw.range(.2,.8).segment(16).slow(4)).midichan(1).midi('FLOOR FM-1')
$: note("<[c3,eb3,g3] [ab2,c3,eb3]>").midichan(2).midi('FLOOR FM-1')
```

### Elixir 1.7.1: drums shaped by CC

- Tracks D1 D2 D3 SN CY CH OH on [channels 1–7, global on 10](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/firmware/src/engine.c#L24-L34).
  By default a note plays its track at [the note's pitch](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/MANUAL.md#L1728),
  so GM drum notes on channel 10 do not make a kit.
- [Voice CCs](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/MANUAL.md#L1784-L1792), in the order
  D1 D2 D3 SN CY HH: filter 38–43, resonance 44–49, volume 89–94. **NRPN** *n*
  [sets parameter *n* + 128](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/MANUAL.md#L1730).
- **Do not send CC 0 or stray Program Changes:** they can load kits and patterns.
- Code: [CC and messages](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/firmware/src/midi.c#L253-L362);
  Start is [ignored](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/firmware/src/seq.c#L2989-L2992)
  unless the tempo is turned down to MIDI.

```js
// Untested.
$: note("c3*4").midichan(1).midi('Elixir')
$: note("~ c3").midichan(4).midi('Elixir')
$: ccn(38).ccv(sine.segment(16).slow(4)).midichan(1).midi('Elixir')
```

### GM-1 0.6.1: General MIDI

- [16 channels, drums on 10, 128 programs](https://github.com/Bat51/gm-1/blob/3826849ddd63dcac290d655b8ca6dc3f1ec915ca/docs/MANUAL.md#L148-L162),
  with modulation, volume, pan, expression, sustain, reverb, chorus and bend. Bank select is ignored.
- Code: [input](https://github.com/Bat51/gm-1/blob/3826849ddd63dcac290d655b8ca6dc3f1ec915ca/app/gmctl.c#L152-L190). It has no filter CC in its documentation.
  The code reads channel messages and SysEx only, so Start does nothing.

```js
// Untested. Send the program on its own line: on the note's event it would arrive after the note.
$: progNum(33).midichan(2).midi('GM-1 FM1')
$: note("c2 g2").midichan(2).midi('GM-1 FM1')
$: note("36 42 38 42").midichan(10).midi('GM-1 FM1')
```


## Usable, with something to know first

- **X0X 1.3.1**, port `X0X FM-1`. [Channels](https://github.com/charlesvestal/fm1-x0x/blob/ce13c53c5c6d0effcdc4b87c4f4c41eed73d713b/docs/MANUAL.md#L1034-L1052):
  909 on 10, 808 on 11, two 303s on 2 and 3, a break on 4. On the 303s CC 74 is cutoff, 71 resonance and 18 envelope;
  overlapping notes slide and velocity 100 or more is an accent. **Strudel's default velocity of 0.9 is 114, so every
  303 note is accented**: use `.velocity(.7)`. Start [runs its sequencer](https://github.com/charlesvestal/fm1-x0x/blob/ce13c53c5c6d0effcdc4b87c4f4c41eed73d713b/firmware/src/app/engine.c#L719-L729)
  whatever the settings, so use an empty pattern.
- **fm1-tonic 1.9.13**, port `FM1 Tonic`. Drums on GM notes, with the same [unconditional Start](https://github.com/luigirossi-music/fm1-tonic/blob/8e6b1f6639fc755f784086d4b91ee31940468081/firmware/src/app/engine.c#L591-L601).
- **DUELL 1.6.1**, port `FM-1 DUELL`. Two parts and a [77-CC map](https://github.com/oscillr/DUELL/blob/c46b0e8e507102f24b603c7912ddac089df863dd/README.md#L105-L190):
  74 and 71 filter, 44–51 the engine's eight values, 70 morph. The clock defaults to
  [AUTO](https://github.com/oscillr/DUELL/blob/c46b0e8e507102f24b603c7912ddac089df863dd/duell/firmware/src/params.c#L405), which
  [obeys Start](https://github.com/oscillr/DUELL/blob/c46b0e8e507102f24b603c7912ddac089df863dd/duell/firmware/src/midi_clock.c#L212-L216):
  set [MIDI START/STOP OFF](https://github.com/oscillr/DUELL/blob/c46b0e8e507102f24b603c7912ddac089df863dd/README.md#L91). In LAYER
  mode channel 1 plays both parts.
- **S1Vave 2.0.1**, port `Felucca`. An S-1-style synth with a [CC for nearly every knob](https://github.com/AndrewGG88/S1Vave/blob/e8370184f85b05f7c50f7e9f65cb3f6b69642d30/README.md#L126-L172).
  Start [runs its sequencer](https://github.com/AndrewGG88/S1Vave/blob/e8370184f85b05f7c50f7e9f65cb3f6b69642d30/firmware/src/s1vave.c#L1631-L1636).
- **M-VANCE 4.5**, port `Felucca`. Two JP-8080-style parts; [CC table](https://github.com/bk40-home/M-vance/blob/15f8788c36782a9072c73ea02310d707077ad3d7/firmware/gen/mv_params.h#L217-L275):
  74 cutoff, 71 resonance, 82/83/28/29 filter envelope, 73/75/31/72 amp envelope. Start
  [runs its sequencer](https://github.com/bk40-home/M-vance/blob/15f8788c36782a9072c73ea02310d707077ad3d7/firmware/src/mvance.c#L943-L950):
  set [CLK IN to OFF](https://github.com/bk40-home/M-vance/blob/15f8788c36782a9072c73ea02310d707077ad3d7/README.md#L57-L65).
- **JIANT V10.9.61**, port `FM-1` or `JIANT`, see below. [Channels 1–6](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/docs/MIDI.md)
  and a [CC map](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/firmware/src/midi_control.c#L201-L208)
  that includes 16–23 for the engine's eight values and 102/103 for the filter. Its [NRPN document](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/docs/NRPN.md)
  promises every automatable parameter, but the published `firmware/src` has **no NRPN handler that could be found**:
  [CC 98 and 99 only cancel the RPN](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/firmware/src/midi_control.c#L340-L342).
  The port name disagrees in the same way: the manual says `FM-1`, the
  [public source](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/firmware/src/usb.c#L489-L502) says `JIANT`.
  So the package was probably built from newer source than the repository shows. Rely on the CCs until NRPN is tried.
- **Skiff 2.8**, port `Felucca`. [MIDI chapter](https://github.com/illuminus5/skiff/blob/8df2d05dd7ded400a22a272ad514db3619814a8b/README.md#L835-L870);
  [code](https://github.com/illuminus5/skiff/blob/8df2d05dd7ded400a22a272ad514db3619814a8b/firmware/src/midi_control.c#L464-L512).
  Six tracks and the same short CC map as Felucca. The clock is [internal by default](https://github.com/illuminus5/skiff/blob/8df2d05dd7ded400a22a272ad514db3619814a8b/firmware/src/params.c#L209).
- **Felucca 1.8.6**, port `Felucca`. [Channels 1–4 by default](https://github.com/hugelton/Felucca/wiki/Menu);
  [CC map](https://github.com/hugelton/Felucca/blob/b8e9fde1197b7491d96a0f1cd992a5b0729f3ff4/firmware/src/midi_control.c#L216) and
  [events](https://github.com/hugelton/Felucca/blob/b8e9fde1197b7491d96a0f1cd992a5b0729f3ff4/firmware/src/midi_control.c#L398-L414).
- **ANTHEM 0.1**, port `ANTHEM FM-1`. One supersaw voice with a [long CC list](https://github.com/alextrzyna/fm1-anthem/blob/db349fd3259151bbe497352abf43c0845beec486/app/docs/MANUAL.md#L113-L170).
  Good for a lead, not for chords. [Code](https://github.com/alextrzyna/fm1-anthem/blob/db349fd3259151bbe497352abf43c0845beec486/app/app.c#L59-L100).
- **DX747 0.1.** [Eight DX7 parts on channels 1–8](https://github.com/esbenvb/fm1-dx747/blob/68e6808826a35bfe25bdba174334c560f2d641c1/DX747.md#L48).
  The [router](https://github.com/esbenvb/fm1-dx747/blob/68e6808826a35bfe25bdba174334c560f2d641c1/app/midi_router.c#L88-L98)
  drops clock and Start. CC 74 or 71 sets a part's brightness, with 64 as the centre. The
  [MIDI reference](https://github.com/esbenvb/fm1-dx747/blob/68e6808826a35bfe25bdba174334c560f2d641c1/docs/MIDI.md) warns that some
  voices stay silent until a controller arrives.
- **FM1 Open V14.** M-VAVE's open firmware. [Channels 1–7 and 10](https://github.com/m-vave/fm1_open/blob/b108106635303cba1303393f4bb7e387c41e5ded/README.md#L18-L26).
  Its app [accepts transport even on internal clock](https://github.com/m-vave/fm1_open/blob/b108106635303cba1303393f4bb7e387c41e5ded/app/midi_router.c#L306-L309)
  unless CLK OUT is on, and the simulator's engine [passes Start to the sequencer](https://github.com/m-vave/fm1_open/blob/b108106635303cba1303393f4bb7e387c41e5ded/web/engine/sound.c#L863-L871).
  The FM-1 uses a closed library instead, so on hardware this is inferred. CCs are in the manual inside the
  [Workbench](https://open.m-vave.com/fm1-workbench).
- **fm1-sf2 1.2.0.** [16 channels, 40 voices](https://github.com/mwedmark/fm1-sf2/blob/3bf0074fd03bd8f889e54609657a70af3f0c3a15/README.md#L407-L426),
  and needs a sound bank loaded. Its [input](https://github.com/mwedmark/fm1-sf2/blob/3bf0074fd03bd8f889e54609657a70af3f0c3a15/fm1_open/app/transfer.c#L376-L424)
  handles only channel messages, so Start does nothing.
- **Polly 0.6.5**, port `Polly FM-1`. [All 16 channels](https://github.com/charlesvestal/fm1-polly/blob/ba2a8dd3a2b0eb423b883c6b1487fbc59e1e6ec2/app/ui.c#L4316-L4346).
  It ignores Start only on internal clock, which is [not the default](https://github.com/charlesvestal/fm1-polly/blob/ba2a8dd3a2b0eb423b883c6b1487fbc59e1e6ec2/app/project.c#L46).
- **FM1-GM 1.2.0**, port `FM1-GM`. By default every channel plays the selected track, without velocity: set **MULTI** for 16 channels.
  Start [plays its song](https://github.com/jartificer/fm1-gm/blob/7a40a75adcae898e345c5bb6072fa0f69902e3a2/firmware/src/app/ui.c#L579-L617).
  Its README has a [safety notice](https://github.com/jartificer/fm1-gm/blob/7a40a75adcae898e345c5bb6072fa0f69902e3a2/README.md#L4): versions up to 0.9.8 can make a sudden, very loud noise.

## Outside the Hub

Repositories found by GitHub search and not in the catalogue. Only the README or the note handler was read.

| Firmware | State | MIDI |
| --- | --- | --- |
| [fm1-d50](https://github.com/mwedmark/fm1-d50/blob/ad78244a2cb2378caf2af5f51b437212ab51b92b/fm1base/app.c#L122-L190) | 0.95 | Roland D-50 emulation: omni by default, bend, pressure, PC, the D-50's controllers and mono mode |
| [Saadet](https://github.com/keremimo/saadet/blob/68f34362e85e93014bda605afd0922bec4e75053/README.md) | 1.1.0, MPL-2.0 | six engines, two parts by MIDI channel |
| [Fune](https://github.com/hugelton/Fune/blob/7f9386df2dd4f05f29d579cffad910728881e714/src/kreisel_io.c#L10-L16) | beta, MPL-2.0 | notes play the track in hand; on the FM-1 only CC 100 and 102 do anything |
| [Speak37](https://github.com/genkigenki/Speak37/tree/81fa061b40e6b6305e3672c671ead2552c9b8569) | 1.0, GPL-3.0 | speech synth: any channel, bend, CC 1, PC |
| [BOP-1](https://github.com/devrvega/BOP-1/tree/1bf0a68ad0ef73e40d17c52cb37fcd321afe316d) | 1.0.0, GPL-3.0 | receives notes |
| [siren-fm1](https://github.com/isod89/siren-fm1/blob/c842e69b5d249a6058f65e87877286ad2371a398/firmware/src/seq.c#L3515) | no release, GPL-3.0 | receives notes |

Also found and not read: [Fantasma](https://github.com/Gadlele/Fantasma/tree/babfa5c8cdc175fd1eabde55170cb93cc78c43a3), [fm1-p6](https://github.com/Jonbenderr/fm1-p6/tree/8e7108bce690107f99b218f8cfa829e1417c0bf4),
[fm1-lofi-sampler](https://github.com/ferluht/fm1-lofi-sampler/tree/f21410d006896d83fbe152ba35c93d2543e1ef60), [gnomad-firmware](https://github.com/kpalaniuk/gnomad-firmware/tree/3675315d9962464b2eccbb0da7f2ec48fe15e3a9) and an
[MPE fork of Felucca](https://github.com/monch1962/mvave-fm1-mpe/tree/2aaeae37eef590dacdac609e76d84fc821c5c698).

## Gaps and uncertainties

- **No hardware test.** Timing, CC density, stuck notes and port names in Chrome are all unverified.
- **Classification.** Most entries of the appendix rest on a few lines or on the script. See the error rate above.
- **Official V16:** M-VAVE's texts give neither the current default note channels and Effect Ch nor a table for CC 70–93.
  The V15 document's order is only an inference. A user on the forum also found no detailed V16 manual.
- **USB port names** still missing for six firmwares. Four of them (FM1 Open, DX747, fm1-sf2, Jekyll/Hyde) use M-VAVE's
  closed library, which would hold the name.
- **JIANT:** whether the released package handles NRPN, and its port name.
- **Defaults not established:** Start on Mutable Dreams; polyphony of several firmwares.
- **Source and release may differ.** For the recommended ones the code read was compared with the release tag. SLOOP,
  Clipper, FOMAJAM, OPN-1, PROBLEM 6 and GM-1 are identical. J6, Elixir and FLOOR have later commits that do not touch
  the firmware's code. Adrift has one later commit, to presets and speech tables. SIDOU, X0X, BoopBox, Crescent,
  Bark EP, Son of Perk, Phreak and MTvave-32 have later code changes. CS-1, zp12 and JIANT have no release tag to compare.

## Appendix: every firmware in the catalogue

Classes and evidence are explained [above](#classes). Channels are the defaults, given only where they were read. The
link goes to the note handler where one was found, else to the repository, at the commit that was read.

| Firmware | Class | Channels | Evidence | Link |
| --- | --- | --- | --- | --- |
| 386DX | plays notes |  | line | [code](https://github.com/seajaysec/386-DX-FM1-KaraokeBot/blob/fcb848108332d409d3e3c5e2d24c66e32717a694/firmware/src/app/ui.c#L2632) |
| 6❄7 (6 Snowflake 7) | plays notes |  | line | [code](https://github.com/sfrey/6snowflake7/blob/a42a52722f961c393c91c1400b3baa77d18da2d9/firmware/src/6snowflake7.c#L499) |
| A22 | plays notes |  | line | [code](https://github.com/abektes/a22/blob/b9ba0b8679d4099fb2a7e85b42f4beefecd52ab3/core/ui.c#L939) |
| ABYSS | plays notes |  | line | [code](https://github.com/Tentacletunes/abyss/blob/5473ef19761e57d22bf572718fa6b5b36d40896d/firmware/src/ui.c#L432) |
| Adrift | plays notes | by preset | read | [code](https://github.com/romainguy/adrift/blob/2f8c3596f64b35e0a45b07a0965247304552104b/src/synth/midi.c#L289) |
| AERIAL | plays notes |  | read | [code](https://github.com/ejtb76/aerial/blob/9af8b3c1ae19067169f6362beee245ec4f9fe29a/app/app.c#L384) |
| AETHER-FM1 | plays notes |  | line | [code](https://github.com/Flierelier/aether-fm1/blob/6e6055920570bb0e5bf9ea38c3d3a190fddc4c4b/app/aether_fm1_ui.c#L1352) |
| AFFINE | plays notes |  | line | [code](https://github.com/InigoHernandez/affine/blob/f3df03d28adc6ce577411d6054b3aa6376fef8a1/app/app.c#L1554) |
| AFTAB (The SUN) | plays notes |  | line | [code](https://github.com/saeen007/AFTAB/blob/a6faefc7c08ea13c903a6b870f19954a5228b8ed/aftab/app.c#L448) |
| After Images | plays notes |  | read | [code](https://github.com/TheGrizard/After-Images/blob/3ff4281a4aac2debd2c9103f90bb3b7e5d51ef92/app/app.c#L268) |
| AFTERBURNER | plays notes |  | script | [code](https://github.com/kink80/afterburner-fm1/blob/3dbbf04247e07c2756c7a396015d648b098a07d4/firmware/src/midi_control.c#L411) |
| AISLING | plays notes |  | line | [code](https://github.com/stephencummins/fm1-aisling/blob/75a1a324a1fdf889804168adba60833fda6cec87/firmware/src/app/ui.c#L1741) |
| ALTER | plays notes |  | script | [code](https://github.com/Forban5929/Alter-FM1/blob/c461e051fbc8b97d07f0ea2bf1837ca8b7835228/firmware/src/midi_control.c#L407) |
| ALTR | plays notes |  | script | [code](https://github.com/tdurham442/altr/blob/e8bfc6e9f2fdd3e3e85b010e0ff238ba4efd6732/firmware/src/kit_midi.h#L85) |
| AMASS-20 | plays notes |  | read | [code](https://github.com/krachmaninoff/amass-20/blob/2d0bac41880c32109570cbef61b56ce995fb9e50/platform/fm1/app.c#L300) |
| AmperBeats | plays notes |  | line | [code](https://github.com/Zedehzedeh/AmperBeats/blob/e0d1b8b803a907fc8c15beac7852a3de3a4e77f4/app/app.c#L564) |
| ANDROMEDA | plays notes |  | script | [code](https://github.com/drophlex/ANDROMEDAFM1/blob/78c167675641eef7143314babbb9cbefbd351ed5/firmware-src/firmware/src/midi_control.c#L402) |
| Anemoïa | plays notes |  | script | [code](https://github.com/HijolGit/Anemoia/blob/41878b7b7dd843b8fd611a1814bbfc8eae461e3f/firmware/src/kit_midi.h#L85) |
| ANTHEM | plays notes | any | read | [code](https://github.com/alextrzyna/fm1-anthem/blob/db349fd3259151bbe497352abf43c0845beec486/app/app.c#L77) |
| Araminta | plays notes |  | script | [code](https://github.com/Wulgaren/Araminta/blob/e6de3b800c69f1a7e7ff95cd9a6ce5335b55ceff/firmware/src/midi_control.c#L428) |
| Arctic Scream | plays notes |  | line | [code](https://github.com/PolarPatch/Arctic-scream-FM-1/blob/9bb81cb2bf0ceed7f37daf29be0cbc906a8fae23/firmware/src/arctic.c#L3047) |
| Argo | plays notes |  | script | [code](https://github.com/echoe/argo_fm1/blob/068612ebf09b2aac1e0b1a7196fde36d889dcf88/firmware/src/midi_control.c#L412) |
| ArpAttack | plays notes |  | read | [code](https://github.com/TechRabble/ArpAttack/blob/b441eba14eb592a343a526cdaa6b93eb6b1b6f41/arp-attack/port/fm1/aa_fm1_midiin.inc#L198) |
| ASS-ID | plays notes |  | line | [code](https://github.com/altessproduction/ASS-ID_FM1/blob/13d8ae5dea9220d286ce9fe3bdf42790553a8f19/atek303/app/app.c#L1133) |
| Astra | plays notes |  | line | [code](https://github.com/MichaelAPerry/ASTRA-FM-1/blob/fd679894bf92e543c88a53b7d1a47339985fd0e9/core/app/app.c#L229) |
| ATEK303 | plays notes |  | line | [code](https://github.com/animatek/FM1-Animatek/blob/3eaf19b9efa72d1da53faf5eb5344edca7827695/atek303/app/app.c#L824) |
| Aurora | plays notes |  | line | [code](https://github.com/andrewdamelio/aurora-fm1/blob/2d7823a41c569414a8cb6651a3738a07df2dceef/firmware/src/aurora.c#L2201) |
| AutoJam FM-1 | plays notes |  | script | [code](https://github.com/nasonliu/AutoJam-FM1/blob/714ac4af6ff298f19f81fe97fd6da910f55b264d/firmware/src/midi_control.c#L402) |
| B1 | plays notes |  | line | [code](https://github.com/SikkenWorks/B1-Drawbar-Organ/blob/d4d8e9c769108bb6e41709ed831c7d04d92d1e12/firmware/b1_main.c#L141) |
| B3 ORGAN | plays notes |  | line | [code](https://github.com/R-Jeb/setBfree-fm1/blob/ca464d9038b71bdd3d98534fb9e270c6a89fa8a9/firmware/src/dinghy.c#L985) |
| BA-55 | plays notes |  | line | [code](https://github.com/swtdr34mz-afk/BA-55/blob/d722f745032383429babe23fe289e4ee9d0e8365/app.c#L2395) |
| BAILE | plays notes |  | line | [code](https://github.com/saulofilho/baile-fm1/blob/be0213ee4771bef6bd25fe030eb2ee0aa6568d18/source/firmware/src/kawa_ui.c#L3541) |
| Balsas Groovebox | plays notes |  | line | [code](https://github.com/jordanaftermidnight/balsas-groovebox/blob/3947f34c059aaa32f5acaeb7373fbfb8a96240d1/firmware/midi.inc#L37) |
| Bark EP | plays notes | all | read | [code](https://github.com/areichow/bark-ep/blob/6b37d431d588bef535034af257dd56ae04bd4591/firmware/src/bark-ep.c#L1674) |
| Bass Something 2 | plays notes | 1, 3, 4, 10 | read | [code](https://github.com/imijes/bass-something-2/blob/5638d6cb102d827c4b6f2c8e0c9babde8aa2eff9/app.c#L1460) |
| Batuque BR | plays notes |  | line | [code](https://github.com/heronvitor/batuquebr/blob/4f220a8484538131cf994c5e50a605cd8117f04b/app/app.c#L177) |
| BB1 | plays notes |  | script | [code](https://github.com/TexasRADIO/bb1-firmware/blob/7d74cc158d161d75ca9086ed76912b128fc4846e/firmware/src/midi_control.c#L398) |
| BBL JAM BOX | plays notes |  | script | [code](https://github.com/UnkleBlairy/BBL-JAM-BOX/blob/a21d638f60848c4c6995612bdcd7b0262d43d405/firmware/src/midi_control.c#L345) |
| BEETLE | plays notes |  | line | [code](https://github.com/SikkenWorks/BEETLE/blob/63e2cfd064c7e76c2604b06bbd720225767df765/firmware/fm1-native/audio_core.c#L208) |
| BEETLE BLUE | plays notes |  | line | [code](https://github.com/SikkenWorks/BEETLE-BLUE/blob/3f674a8a0bfece577ace73e0dc4ccdc64d062d0e/firmware/fm1-native/audio_core.c#L208) |
| bgirl-fm1 | plays notes |  | script | [code](https://github.com/track-forge/bgirl-fm1/blob/05b1347caedcb6ca2349d27ed64459c53e594a7e/felucca/firmware/src/midi_control.c#L409) |
| BIANCOSARTI | plays notes |  | line | [code](https://github.com/gmpanzironi/biancosarti/blob/5110936305d3e2049f3d2d0f900f4e5513039eda/app/app.c#L42) |
| BIG SCREEN CLASSICAL | plays notes |  | line | [code](https://github.com/pfkellogg/fm1-classical/blob/a7891001f05ffa6ddc42c7c0f3769bfde1299382/app/app.c#L615) |
| Bigorna | plays notes |  | read | [code](https://github.com/nzimas/bigorna/blob/dae0ab519de4745d8de8836d214c572e2f604b69/firmware/src/ui.c#L1588) |
| BLOOM | plays notes | 1–6, 10 | read | [code](https://github.com/alextrzyna/fm1-bloom/blob/cc7594fd42215357503739ebd93e35bb9f4cdc11/app/app.c#L777) |
| Blueberry | plays notes |  | line | [code](https://github.com/Jonathon-S/FM1-Blueberry/blob/e53f79da15a6a37674088efdbaf54f46d0f2a1f5/firmware/src/minimal_midi.c#L198) |
| Blues Box | plays notes |  | line | [code](https://github.com/provostprovost/blues/blob/8303a5c8171b0e6692a893ef86e2f37490e2ee4d/firmware/src/dinghy.c#L92) |
| BoarO | plays notes |  | line | [code](https://github.com/BridgeTech-Agent-Lab/boaro/blob/cc3cb8dbccfd1d3baaadb5900791a9f75368906f/foundation/app.c#L164) |
| bocjuhn | plays notes |  | line | [code](https://github.com/IanP06/bocjuhn/blob/7ed67887722c83146bda569de28dab1b11388488/firmware/src/setup.c#L330) |
| BODHI FM-1 | plays notes |  | line | [code](https://github.com/aastaneh/bodhi/blob/68051a95f0adf9491db0944ed8abcc4bcf8d941f/app/app.c#L277) |
| bon bloop | plays notes |  | read | [code](https://github.com/henribon/bonbloop/blob/841b830cbdcd0e1815de1a24272dd44cf31230f2/firmware/src/seq.c#L3620) |
| BoopBox | plays notes | per track, 10 | read | [code](https://github.com/Josh-McFarlin/boopbox/blob/75d2a5989072024dcf54fbeb50389387e5f42594/project/firmware/src/seq.c#L3861) |
| BRUSSELS | plays notes |  | read | [code](https://github.com/fadyOne/brussels-fm1/blob/82bdadf73d73f8e631a4d2cdaba9f3202ba4ab14/firmware/src/midi_control.c#L399) |
| Bubba Machine | plays notes |  | line | [code](https://github.com/Erbubar23/bubba-machine/blob/cf5ae9cca98f3bea8e9e07e768bfb75a5ea60c4c/core/bm_audio.c#L137) |
| Bunker Evolved | plays notes |  | read | [code](https://github.com/kidbee85-beep/bunker-evolved/blob/c9bb0b1ac4a7dbb420a3f452fc75b705981ab0f4/firmware/firmware/src/midi_control.c#L399) |
| Burger Studio FM-1 | plays notes |  | script | [code](https://github.com/perawoga2-coder/Fm1sampa/blob/673ef140cf2184682d1b9e5ab6ae035432834e0f/firmware/src/midi_control.c#L404) |
| Bytemania | plays notes |  | line | [code](https://github.com/llozd/bytemania/blob/1e0347ac3a26807af22930560c248d514b6e234a/firmware/src/bytemania.c#L1356) |
| Camel Groove | plays notes |  | line | [code](https://github.com/JiannisCamel/camel-groove/blob/3fb0771ab0edd617c99b825bbeaaabbf6d3aedc7/firmware/src/app/engine.c#L2288) |
| Caravel | plays notes |  | line | [code](https://github.com/bonszaimusic/caravel/blob/030cc44fb90a22034e253f93bd6023b556a8950e/firmware/src/midi_control.c#L482) |
| Carnac OS | plays notes |  | line | [code](https://github.com/OwenKirby/carnac-os/blob/1637ac7ba5ad93d0dc861c75a4b3ac9259f8d27c/src/hardware/synth_main_fm1.c#L293) |
| Chimes | plays notes |  | line | [code](https://github.com/adamcharleswilsonmusic-code/chimes/blob/84e4264f10e32cfc10510c9f9fdb64b10b660886/firmware/src/app/cherry_app.c#L672) |
| Chipbox | plays notes |  | line | [code](https://github.com/pbarilla/chipbox/blob/aaf681620dc395e7aa42f1ee1b964ec673e22acc/firmware/src/chipbox.c#L1181) |
| CHIPTRACK | plays notes |  | read | [code](https://github.com/SerejaChip/CHIPTRACK/blob/91727799a40ef14c76b52240e1db89ead33d6fa9/app/chip/midi.inc#L78) |
| CHOPPAH | plays notes |  | line | [code](https://github.com/profikid/fm1-break-choppah/blob/8081cd83e038baafbd207bfd59cf456bad5e42af/app/app.c#L3087) |
| ChoralRoot | plays notes |  | line | [code](https://github.com/Quixotic7/ChoralRootFM1/blob/173ae225efe0ccd14572d59a7b3c9988d6ab9b24/firmware/src/cr_out.c#L168) |
| Chord Jam FM-1 | plays notes |  | script | [code](https://github.com/winniegotmilk/ChordJam-FM1/blob/4e428b64cf39608d8cc5d4a4d570d5f51ea96cf8/firmware/src/kit_midi.h#L85) |
| ChordCompanion | plays notes |  | read | [code](https://github.com/Radio32/ChordCompanion/blob/f37e03914274bdd0fcc2a35b38a7a9a4830372db/app/midi.c#L97) |
| Clair Piano | plays notes |  | line | [code](https://github.com/tokumine/fm1-claire-piano/blob/68d303f0afe3ecba3b1c9f0db2dcc2780283432c/app/app.c#L144) |
| CLATTER Pocket | plays notes |  | line | [code](https://github.com/clickysteve/clatter-pocket/blob/90cce204a99db97af85c21e0c5998df5c1bb7df0/firmware/fm1/replace/clatter_pocket_app.c#L292) |
| Clavioline | plays notes |  | line | [code](https://github.com/MammothCheese/clavioline/blob/1d0192259dcd29b18a91f8911ef2268c4dd48d64/firmware/src/clavioline.c#L767) |
| Clipper | plays notes | omni | read | [code](https://github.com/isod89/clipper-fm1/blob/7bc15a950a8b3fd51aec280514905448e4faaf1b/firmware/src/seq.c#L3557) |
| Coastline | plays notes |  | line | [code](https://github.com/rogerkl/coastline/blob/4488b5746a13bc592657a535cce0496a6ccf39fe/app/app.c#L782) |
| COLD CASE | plays notes |  | line | [code](https://github.com/saulofilho/cold-case-fm1/blob/7efdb8c1e6d879417e19455e88a5a1c32fa1360f/firmware/src/seq.c#L2792) |
| COLLAPSE | plays notes |  | line | [code](https://github.com/swtdr34mz-afk/COLLAPSE/blob/a8ddb44ad8f3735b15e92997906b79d9454b51ee/app.c#L942) |
| Come and Play | plays notes |  | script | [code](https://github.com/FranPeeeee/come-and-play-fm1/blob/99aa32659ed70ced467777c642ce48037b7e6ff4/firmware/src/kit_midi.h#L85) |
| COMPOSER | plays notes |  | read | [code](https://github.com/cindulasai/fm1-composer/blob/3222d4822e9689ae8e8585adf169d316e25bdbda/app/firmware/src/live.c#L404) |
| CONDUCTOR | plays notes |  | line | [code](https://github.com/MammothCheese/conductor/blob/0654c9277cff6ab58ac11d3fe2ec35aee3a106ae/firmware/src/conductor.c#L3211) |
| COQUÍ | plays notes |  | line | [code](https://github.com/saulofilho/coqui-fm1/blob/8190fc0f63d434944421c8b4ec73cf87cfe257b1/firmware/src/coqui.c#L2437) |
| Coracle | plays notes |  | script | [code](https://github.com/slicetwo/Coracle/blob/62558b54dc0722eb6798cfcbafe63709ee0fcb79/firmware/src/midi_control.c#L456) |
| CoralFlower | plays notes |  | script | [code](https://github.com/FicusFicusov/CoralFlower/blob/4c7196952ad2be99c695f506b8a1d05f2018ac8c/firmware/src/midi_control.c#L268) |
| CORD | plays notes |  | read | [code](https://github.com/chasedeanda/cord-fm1/blob/1eef7c736af1b2903c09022a9ec0f5c9edd7fada/firmware/src/midi_control.c#L268) |
| Crescent | plays notes | one | read | [code](https://github.com/dr-saff/crescent/blob/f0edd80af36b170e66eb11000ad47456df680042/crescent/app.c#L1740) |
| CS-1 | plays notes | omni | read | [code](https://github.com/twochannels/CS-1/blob/5dce8fadd3aa86cf47a3290289ee1c10b7c102e4/firmware/src/cs1.c#L1229) |
| CULTBOX | plays notes |  | line | [code](https://github.com/beatcult/CULTBOX/blob/afc6d8943bb3d4ad677f09171ba9c00da8b03191/firmware/src/cultbox.c#L1262) |
| CUMBIA | plays notes |  | read | [code](https://github.com/alandaf-lab/cumbia-fm1/blob/fe4e62dd91304ffec4bafe18e443e1e0dab2c88d/firmware/src/midi_control.c#L402) |
| Cursed Chalice | plays notes |  | line | [code](https://github.com/daniel-mueller/cursed-chalice/blob/5d1a0b7ebe2df099227da1e2ec81f214baf3e240/platforms/fm1/app.c#L1321) |
| cursed os | plays notes | 1–6 | read | [code](https://github.com/cursedsound-music/CS_FM1/blob/20541eb120986b377e3474199efa7a406b771755/firmware/src/midi_control.c#L583) |
| Cut-A-Dor | plays notes |  | line | [code](https://github.com/kidbee85-beep/cut-a-dor-release/blob/d9799abb84fef0cc59deb05e2f6a4c41032c32f1/firmware/src/app/ui.c#L116) |
| DABKE | plays notes |  | line | [code](https://github.com/wissamsader/dabke/blob/5db3a6ba176879ef74b3579a660386c14b0ec198/app/app.c#L2373) |
| Dark Funk Durcal Synt | plays notes |  | script | [code](https://github.com/drophlex/dark-funk-durcal-synt-fm1/blob/39b1f738ef83fb6169be4d2e19fd4dc67bc0dbc3/firmware-src/firmware/src/midi_control.c#L402) |
| Daurade | plays notes |  | read | [code](https://github.com/delirioux/daurade/blob/de033d400db88c08e8112e715ffcc5f929d68b7e/firmware/src/midi_control.c#L399) |
| David's choirs | plays notes |  | line | [code](https://github.com/crystalin/fm1choirs/blob/9596b167ffbf8fcd01c2f2b8d08ce169efd2c668/app/app.c#L421) |
| DAYV-X | plays notes |  | script | [code](https://github.com/halfman73/dayv-x/blob/e3f5cd08a815774b9f6ac9491bc2539bcdcbe852/firmware/src/midi_control.c#L405) |
| DCO-2 | plays notes |  | line | [code](https://github.com/fredconte-code/dco-2/blob/8d1bc194c2598d5c03bc3f431afd8aa9223ebf12/app/ui/aj_app.c#L159) |
| DEAF | plays notes |  | script | [code](https://github.com/gilhorevai/DEAF/blob/6cff9b0dfe13dba6e45b6ec0d4fdbe6ffaace0ce/firmware/src/midi_control.c#L402) |
| DEEP FIELD | plays notes |  | read | [code](https://github.com/WisestWizard/deepfield/blob/f6d635c615f38c89839327748cd8cac45eb2aa7b/deepfield/app.c#L138) |
| Demake | plays notes |  | line | [code](https://github.com/InigoHernandez/demake-synth/blob/037dbbfcca6a893efc416704729759c4e5054c6f/firmware/src/dmk_ui.c#L3603) |
| Desert Island | plays notes |  | line | [code](https://github.com/kgillis1992/desert-island/blob/2bdd5689169bff163c44994abef57a6fd63a309a/firmware/src/cr_out.c#L168) |
| DEVIANT | plays notes |  | line | [code](https://github.com/aastaneh/deviant/blob/7748b7ee8ed89324a52cde6a23cd32e7ce9bfeda/app/app.c#L558) |
| DFD ACID ENGINE | plays notes |  | script | [code](https://github.com/drophlex/DFD-ACID-ENGINE/blob/86207f5f3bae8dcf9a34b9a3cafddabff90a8271/fm1/firmware/firmware-src/firmware/src/midi_control.c#L402) |
| DIMMA | plays notes |  | line | [code](https://github.com/psjostrom/dimma/blob/2e4071f6646b99321fc254df5e735ddf7783b876/app/ui.c#L346) |
| Dinghy | plays notes |  | read | [code](https://github.com/zvenson/dinghy/blob/14cda7a85d867d9fce7fdc1359b811866cad360e/firmware/src/kit_midi.h#L85) |
| Double Rainbow | plays notes |  | script | [code](https://github.com/joshbartlettband-web/Double-Rainbow/blob/fb8006f311481f4995d8eff7ac1eea438a593b6c/firmware/src/midi_control.c#L284) |
| DP3OYB | plays notes |  | script | [code](https://github.com/DP3OYB/DP3OYB/blob/44741fba6fe06a40fe0a9af110fa0131c4dcb3c0/firmware/src/midi_control.c#L408) |
| DRIFT | plays notes |  | read | [code](https://github.com/FBNFRTG/drift-fm1/blob/5cc3673eea20d194c51ff2b1fa76414826e55b2f/firmware/src/midi_control.c#L399) |
| DRIFT STATE | plays notes |  | line | [code](https://github.com/signalstate-studio/drift-state-public/blob/9e03b3804f7761aa05b55e40c053eaea929a7039/src/main.c#L2219) |
| DRIFTLAND | plays notes |  | script | [code](https://github.com/PonkFM/driftland/blob/7d80c62266474afa7b7bc274593e165c4bf68917/firmware/src/kit_midi.h#L85) |
| Drumlab | plays notes |  | line | [code](https://github.com/pbarilla/drumlab/blob/f8c86cce1cc82a93b1dc763f9d1b2f8068e8f62f/firmware/src/chipbox.c#L757) |
| Drumtonic | plays notes |  | line | [code](https://github.com/fc79/drumtonic/blob/082f49e2a919709864ea3c99e28e298a9254c25b/firmware/src/drumtonic.c#L226) |
| DRⓄNE | plays notes |  | script | [code](https://github.com/MatejGyarfas/drone-fm1/blob/400f323d02c221f753eb8bb11cb463e3ef989d11/firmware/src/kit_midi.h#L85) |
| DUELL | plays notes | 1, 2 | read | [code](https://github.com/oscillr/DUELL/blob/c46b0e8e507102f24b603c7912ddac089df863dd/duell/firmware/src/midi_control.c#L747) |
| Dungeon Tracker | plays notes |  | script | [code](https://github.com/BourbonWX/Dungeon-Tracker/blob/a1b9de8175bfa0d7624a94b9bc92a16e60fe0804/firmware/src/midi_control.c#L425) |
| DWGS-8000 | plays notes |  | line | [code](https://github.com/fredconte-code/dwgs-8000/blob/52f0e8e31bd1d7289bdcc7789a24ac1fec48f4c0/app/ui/dw_app.c#L143) |
| DX747 | plays notes | 1–8 | read | [code](https://github.com/esbenvb/fm1-dx747/blob/68e6808826a35bfe25bdba174334c560f2d641c1/app/dx747/route.inc#L298) |
| DØG-5 | plays notes |  | line | [code](https://github.com/vincentzsk-prod/dog5/blob/c7942bd4a88999287caedef88b7b9c3ad8e48622/firmware/src/obervave.c#L696) |
| EAR-Training | plays notes |  | line | [code](https://github.com/saeen007/EAR-Training/blob/591ca4422ba911eb2a3d7f1dac06d60b7fe015c8/app/timbre/synth.c#L75) |
| ECHOFIELD | plays notes |  | line | [code](https://github.com/Philip-Bos/echofield-fm1/blob/5ad3e187d47e012c4b947c89f769103f5edf5359/app/app.c#L808) |
| Electro Six | plays notes | per voice | read | [code](https://github.com/hexcode-records/Electro-SIx/blob/54d5f4d3e7447504bafcaad9eaa300799e3dfe6f/Firmware/elixir-six-release-upstream/firmware/src/midi.c#L337) |
| Elixir | plays notes | 1–7, 10 | read | [code](https://github.com/dmajka/elixir/blob/da9417eca9453e227a42b40f313aef5e5c097767/firmware/src/midi.c#L346) |
| Emerald YM | plays notes |  | read | [code](https://github.com/caspiuslabs/emerald-ym/blob/c4b21c8009748463d11db6d1afab2353335617fc/firmware/src/ym/ym_midi.c#L23) |
| EMPTY32 | plays notes | 1–16 | read | [code](https://github.com/msaarna/empty32/blob/f44b55d8e83600bb8900183842d4c4183976a459/src/mt32/mt32_midi.c#L1) |
| ESS-1 | plays notes |  | read | [code](https://github.com/Doriru-Music/FM1-ESS1/blob/6a739d7460bdabffb35382eb2db908700fd51b89/fm1-esq/app.c#L214) |
| ESTAMPIE | plays notes |  | script | [code](https://github.com/ocean/estampie/blob/bdf34c1ac88263c3a2a54a04f5a13de675079a89/firmware/src/midi_control.c#L406) |
| ESTELA | plays notes |  | line | [code](https://github.com/carloslpf/estela/blob/fb923ef1dccc3526b597f29f1ebdf56ebbc0fca6/app/ui.c#L706) |
| ETCH | plays notes |  | line | [code](https://github.com/SikkenWorks/ETCH/blob/19166366f1a3b4b18b1ef68ece87d2f8f85a2be9/firmware/fm1-native/audio_target.c#L203) |
| ETHER | plays notes |  | line | [code](https://github.com/lelacnoir-lab/Ether-FM1/blob/b479190261764fb417417e407d73c3d69bcf5833/firmware/src/seq.c#L3869) |
| Evander's Music Box | plays notes |  | line | [code](https://github.com/MikeTsak/Evanders-Music-Box--FM-1-LARP-firmware/blob/53c32342efb4b06c7f40ae4758279c5c361c5535/src/emb_ui.c#L945) |
| Evenkeel FM1 | plays notes |  | read | [code](https://github.com/BestChickCorea/evenkeel-fm1/blob/40421af2550119b180127560c69fee6753077147/engine/evkp_fm1.c#L222) |
| EVIL GENIUS | plays notes |  | read | [code](https://github.com/Quixotic7/evilgenius/blob/28995448d136b4949c6325a59bff09f96f07a72c/core/app/app.c#L332) |
| Faded Signal | plays notes |  | read | [code](https://github.com/aveycole/faded-signal-fm1/blob/63c4fbb5e79f2c18a94dc93553cd86c12a28edcf/firmware/src/kit_midi.h#L92) |
| Fart Machine One | plays notes |  | line | [code](https://github.com/adamcharleswilsonmusic-code/Fart-Machine-One/blob/5e49a216c18c6e0a7e5e42bef43843b40ad9ea5f/firmware/src/app/ui.c#L69) |
| Felucca | plays notes | 1–4 | read | [code](https://github.com/hugelton/Felucca/blob/b8e9fde1197b7491d96a0f1cd992a5b0729f3ff4/firmware/src/midi_control.c#L402) |
| Felucca 8 Patterns | plays notes |  | script | [code](https://github.com/echoe/Felucca_8_patterns/blob/068612ebf09b2aac1e0b1a7196fde36d889dcf88/firmware/src/midi_control.c#L412) |
| Felucca (Salt) | plays notes |  | script | [code](https://github.com/ChanceTheMaker/Felucca/blob/1a345338f6eb8fadc239a043cb96c8a34e8a6c69/firmware/src/midi_control.c#L225) |
| FiendBOX | plays notes |  | script | [code](https://github.com/emilystgeist/fiendbox/blob/3a280269d7b5c37370b442e73bd39e5e6fa3ca8c/firmware/src/midi_control.c#L341) |
| FIKH-S | plays notes |  | line | [code](https://github.com/swtdr34mz-afk/FIKH-S/blob/91289405bd6b26873dba4f75cf773d54924d0eb2/app.c#L1476) |
| FiMba-1 | plays notes |  | line | [code](https://github.com/jadamsowers/fm1-fimba/blob/838aa1d233d934c8a388acaaa47358655d6bfffe/firmware/src/app/ui.c#L556) |
| FINGERPAINT | plays notes |  | line | [code](https://github.com/ewlusky/fingerpaint-fm1/blob/f4c5d4f9b22bfb478fcac843ada895a0e1fdfbac/fm1/app/fpm_play.c#L427) |
| FIZZ | plays notes |  | line | [code](https://github.com/Quixotic7/FIZZ/blob/7647770dfb621e782ec0b7d9468d44d52b8e57ce/core/app/app.c#L327) |
| FLAT-20 | plays notes |  | line | [code](https://github.com/thenewwazoo/FLAT-20/blob/38ab7267066c705b20310f0d966e8fa5f7398db7/firmware/src/flat20.c#L199) |
| FLOOR | plays notes | 1–4, 10 | read | [code](https://github.com/alextrzyna/fm1-floor/blob/adbaac8f44487e2ecb971bbfefa930b31951fcc5/app/app.c#L99) |
| Flyfish | plays notes |  | script | [code](https://github.com/delirioux/flyfish/blob/dff1117ac0410937ce179e0f793b812faa024823/firmware/src/midi_control.c#L399) |
| FM Lab | plays notes |  | line | [code](https://github.com/jsmith13/fm_lab/blob/bc1ec0e0b23935ffab2106a0fce944ae7fbd8433/firmware/src/fmlab.c#L4837) |
| FM-1 Again | plays notes |  | read | [code](https://github.com/PolarPatch/FM-1-Again/blob/810d48bafdb58e43fa422577d95d1c38cf9cfefe/app/app.c#L137) |
| FM-1 Chimera Vocal | plays notes |  | line | [code](https://github.com/shan-sherif/fm-1-chimera-vocal/blob/482e18add3e94443bc18b3731ff6105518549543/lab/fdtd-test/app.c#L165) |
| FM-1 Multiverse | plays notes |  | line | [code](https://github.com/matiasg-rgb/fm1-multiverse-combined/blob/ceca2d8a29c7288e9cde53bdf00693919ee5c75b/instruments/bolete/firmware/src/ktea.c#L36) |
| FM-1 SID | plays notes |  | line | [code](https://github.com/joakimeriksson/fm1-sid/blob/677c0fbb6faa0fb0769c84f4d0a2baff8a5ea084/firmware/main.c#L1383) |
| FM-106 | plays notes |  | line | [code](https://github.com/PatttF/fm-106/blob/a17aeb58bb248933faab1075954cdc2753f8f344/firmware/src/fm106.c#L4307) |
| FM-2000 | plays notes |  | line | [code](https://github.com/Disorientator/fm2000/blob/f521d896f1afba53e8eaa99896e335aaa1c46298/app/ms1/ms1_app.c#L249) |
| FM-FAM | plays notes |  | line | [code](https://github.com/davidamomusic/fm-fam/blob/0f82e155420380711c09bfe40907b0d6a007c6c5/fam/app.c#L1534) |
| FM-KICK | plays notes |  | line | [code](https://github.com/davidamomusic/fm-kick/blob/2da5383c633288b4c5b5104c4a923c7e6f22c2f5/kick/app.c#L1166) |
| FM1 Dark | plays notes |  | line | [code](https://github.com/cindulasai/fm1-dark/blob/26864c890a5549527e9cfaaf91b25d5243071bcf/firmware/src/app/ui.c#L1439) |
| FM1 Quest | plays notes |  | script | [code](https://github.com/hericdk/fm1-quest/blob/70bc92765fe1559de4a038c983eabf9ed8c7f759/firmware/src/seq.c#L3545) |
| FM1 TONIC | plays notes |  | read | [code](https://github.com/luigirossi-music/fm1-tonic/blob/8e6b1f6639fc755f784086d4b91ee31940468081/firmware/src/app/engine.c#L603) |
| FM1-800 | plays notes |  | script | [code](https://github.com/morbious22/FM1-800/blob/bfddaf5249d6734eda4fa60cbdd6de6eea0b7e33/firmware/src/midi_control.c#L417) |
| fm1-amy | plays notes |  | read | [code](https://github.com/dpwe/fm1-amy/blob/013ce02adef0d5bf9ae5e0b5a0482714b8ff3d3b/firmware/src/app/engine_amy.c#L382) |
| fm1-chord | plays notes |  | script | [code](https://github.com/math0ne/fm1-chord/blob/5117c27f094f9aa028dc663abaa2b3d61a3dbaa5/firmware/src/midi_control.c#L266) |
| fm1-dock | plays notes |  | line | [code](https://github.com/joakimeriksson/fm1-dock/blob/2358f4f54eb515f7dc9096b0ee8c732c1b96ac8e/firmware/src/dinghy.c#L171) |
| FM1-GM | plays notes | 1–16 in MULTI | read | [code](https://github.com/jartificer/fm1-gm/blob/7a40a75adcae898e345c5bb6072fa0f69902e3a2/firmware/src/app/ui.c#L602) |
| fm1-sf2 | plays notes | 1–16 | read | [code](https://github.com/mwedmark/fm1-sf2/blob/3bf0074fd03bd8f889e54609657a70af3f0c3a15/fm1_open/app/transfer.c#L385) |
| FM1-TRAX | plays notes |  | line | [code](https://github.com/jartificer/fm1-trax/blob/0a5c54771a2c155273947b1b759245185eceb5e9/firmware/src/app/ui.c#L671) |
| FM338 | plays notes |  | script | [code](https://github.com/quadracollision/fm338/blob/ff2f9d004b06e3a244ae41cdc355807c366f322c/firmware/src/midi_control.c#L402) |
| FMav-1 | plays notes |  | read | [code](https://github.com/wootr0p/fmav1/blob/945edb2257c9729314c772a6a32cee7948402349/firmware/src/fmav1.c#L817) |
| FMDj | plays notes |  | script | [code](https://github.com/DeadActive/FMDj/blob/10f98c0cc24677f3bdf0f89570bffdb033d3a68b/firmware/src/midi_control.c#L291) |
| FMEL-1 | plays notes |  | line | [code](https://github.com/AntonioAltea/fmel-1/blob/cb21b680568a1239c0705c5e6b33730241c50d97/firmware/src/mel.c#L1376) |
| FMini-1 | plays notes |  | script | [code](https://github.com/ruppert/fmini-1/blob/193f47f39cccb9e6f3b45ba98399faa5031bc9a3/firmware/src/midi_control.c#L432) |
| FMini-1 Pro | plays notes |  | script | [code](https://github.com/glamcoder/fmini-1-pro/blob/ec8d381371d4b6d359e966145f54d875c546982b/firmware/src/midi_control.c#L443) |
| FMLarynx | plays notes |  | line | [code](https://github.com/ejtb76/FMLarynx/blob/0a1ef67d2ec60f19e0f568473b2caa9c13b29a39/app/app.c#L1397) |
| FMLOOP | plays notes |  | line | [code](https://github.com/ewlusky/fmloop-fm1/blob/70abdcbe594dc6c3d94ea3a82a9e2ad36ff96b7f/fmloop/app/app.c#L285) |
| FMM-O))) | plays notes |  | line | [code](https://github.com/Tower0fSilence/FMM-O-/blob/a41be979cace6417e6a4d23357b8b192513197f1/app/app.c#L211) |
| FMPC3000 | plays notes |  | line | [code](https://github.com/jazzyrhythmer/fmpc3000/blob/af422bdfdc1a6146656e314c6c7d482bf35326a8/firmware/src/seq.c#L604) |
| FMTRON | plays notes |  | script | [code](https://github.com/Tower0fSilence/FMtron/blob/61f5c215f7d1eaefe86e532a04668cbf180e9d43/firmware/src/seq.c#L3520) |
| FMY262 | plays notes |  | line | [code](https://github.com/jpark-spec/fmy262/blob/12e14942aaabf5823ab54b03c2cfe8ea1bc9d134/firmware/ui/ui.c#L1551) |
| FNTSMG-1 | plays notes |  | line | [code](https://github.com/fantasmogenesis/fntsmg-1/blob/7608e8a84a64f9d3b57e32a34f4e51c6d283e20c/motores/src/fg_box.c#L3274) |
| FOMAJAM | plays notes | 1–9, 10 | read | [code](https://github.com/konsumer/fomajam/blob/bf21d39510f9d38752560c17f2fba93639ccfcc0/src/main.c#L1866) |
| FoMni | plays notes |  | line | [code](https://github.com/charlesvestal/fm1-fomni/blob/ba4797684aa09496f8a8b533396468221559ef1f/firmware/src/app/ui.c#L449) |
| FractalScope | plays notes |  | line | [code](https://github.com/bitmat1/FractalScope/blob/3c9d55bb7f65e2861baed5ee6949229294ba71a5/app/contract.c#L97) |
| FRASIL | plays notes |  | line | [code](https://github.com/styvesgoupil/frasil/blob/caf52c70cf71a96765976b0e668b9f6a3e1fbbc2/engine/core.c#L5074) |
| FREITAKT | plays notes |  | line | [code](https://github.com/StripedBear/freitakt/blob/6cb132b3805689cb07566be37077f88abc098704/firmware/src/seq.c#L1185) |
| Frodhes | plays notes |  | read | [code](https://github.com/leonardoMirabal/frodhes/blob/ab55b06487722bb3f13c830bf80086cad27a985d/firmware/src/frodhes.c#L2079) |
| FuMi-1 | plays notes |  | line | [code](https://github.com/cartesive/fumi-1/blob/fc1aa4d5dfd01fd32f5d74334f39d6c0bc833e8b/firmware/src/app/ui.c#L306) |
| Gabare | plays notes |  | line | [code](https://github.com/jpa67/Gabare/blob/2e135f11aa02f49696d576d1542a2fbb1224fedb/source/firmware/src/kawa_ui.c#L3798) |
| GABBERKIX | plays notes |  | line | [code](https://github.com/ejtb76/gabberkix/blob/8557faffcc10f2cc90e247938befd0997527a9bc/app/app.c#L432) |
| GARGOYLE | plays notes |  | line | [code](https://github.com/swtdr34mz-afk/GARGOYLE/blob/0dba7fa59e52a9d4ac1df0ce14baeac0262c8adf/app.c#L1674) |
| GATOR | plays notes |  | read | [code](https://github.com/npi3pak/fm1-gator/blob/92f923e0b9fe6101d5cd422cffa5946ce20d785a/firmware/apps/gator/app.c#L800) |
| GENER8 | plays notes |  | line | [code](https://github.com/gcoulby/gener8-fm1/blob/13c9daf55f41efc1e9cb28b0716cb8364ffca08a/app/app.c#L174) |
| GENO-1 | plays notes |  | line | [code](https://github.com/cybrcafe/geno-1/blob/8a2ce7b7f06445e80505d8343c943e8c95e8860b/dock/firmware/src/dinghy.c#L171) |
| GEOMEUSIC | plays notes |  | read | [code](https://github.com/jdr377/geomeusic/blob/ea53bc779ad2a0fc4e092e7320f7480bddeebc76/firmware/src/midi_control.c#L333) |
| GHOULBOX | plays notes |  | script | [code](https://github.com/jasonpersinger/ghoulbox-fm1-dungeon-synth/blob/3b61f24384bcbe32b95c49c8e898c6a56ad92758/firmware/src/midi_control.c#L344) |
| glitch | plays notes |  | line | [code](https://github.com/saulofilho/glitch/blob/7944605d6ea0ea1be8fcbabc701e3a4e53981bc9/firmware/src/grimm.c#L2808) |
| GM-1 | plays notes | 1–16 | read | [code](https://github.com/Bat51/gm-1/blob/3826849ddd63dcac290d655b8ca6dc3f1ec915ca/app/gmctl.c#L157) |
| Golana | plays notes |  | script | [code](https://github.com/Gadlele/Golana/blob/6db5576da48dc01a014dd1f449e23f80b6d800fd/firmware/src/midi_control.c#L412) |
| Golana DZ Edition | plays notes |  | read | [code](https://github.com/dzwerg/Golana-DZ/blob/c612ca1abcfb69513d7a09da5abe622a15463aff/firmware/src/midi_control.c#L407) |
| Golf | plays notes |  | line | [code](https://github.com/barnierg76/golf-fm1/blob/4dd3a7a14dfc9aac8cfeb4da61d1170c4373979e/eigen/app.c#L133) |
| GR!MM | plays notes |  | line | [code](https://github.com/GRiMMBIENT/grimm/blob/9a947e8bcc79c9288bcfc53a8deb3f7cae443a2a/firmware/src/grimm.c#L2756) |
| GRAIN PIANO | plays notes |  | read | [code](https://github.com/swtdr34mz-afk/GRAIN_PIANO/blob/899bb76d42b74c7130d8834a14113dc773711aa2/app.c#L1472) |
| Guru-600 | plays notes |  | script | [code](https://github.com/MarcGoudy/guru-600/blob/543ce3ab40288a94181e0e2589fb96954d56226a/firmware/firmware/src/midi_control.c#L528) |
| GWAAN-1 | plays notes |  | line | [code](https://github.com/fedlic/fm1-gwaan1/blob/d1cf0bd8bb798add3fae2b40953e7a3168c7b954/app.c#L2127) |
| h1 | plays notes | any | read | [code](https://github.com/jakehandy/h1/blob/144e131c909aeb47dbd3bfa72fbbc2de2a3383e9/core/ui.c#L570) |
| HADAL-1 | plays notes |  | line | [code](https://github.com/sparky480v/hadal-1/blob/7909c72d5dfe78f1cc67defc86b5c44cc950466b/app/app.c#L1044) |
| HALATION | plays notes |  | read | [code](https://github.com/sog-maker/halation/blob/39982cd7cc9d39616f59b6406b33e6b0b76090b5/app/app.c#L563) |
| Harmodin | plays notes |  | line | [code](https://github.com/rod001-cmd/Harmodin/blob/a03a6f3e29c02ee6553b8c7a21f92e435b649e29/src/main.c#L3624) |
| hawk-chua | plays notes |  | line | [code](https://github.com/Plieuw/hawk-chua/blob/98ea5746bd196ae059d6e385f9f543f8e92737c2/firmware/src/keys.c#L301) |
| Helios | plays notes |  | script | [code](https://github.com/starmojo/Helios/blob/64173a9d252e74277f67373a89e016970640a0e5/firmware/src/kit_midi.h#L85) |
| Hexagon-78 | plays notes |  | read | [code](https://github.com/Flierelier/hexagon78-fm1-boc/blob/cc9c75582c83d6b6be739289edc1d98f9f1c1fa4/firmware_fm1/hexagon78_fm1.c#L307) |
| Hivegrind FM1 | plays notes |  | line | [code](https://github.com/BestChickCorea/hivegrind-fm1/blob/4109407812ac465bc02e1cad5fea7f5e520b80d4/app/dsp/drone_engine.c#L1139) |
| Hortator | plays notes |  | read | [code](https://github.com/deadactive/hortator/blob/44c9ad4aa57bebf63f412bd552e57143c30b4065/firmware/src/seq.c#L716) |
| Hortator (Bluetooth) | plays notes |  | line | [code](https://github.com/deadactive/hortator/blob/44c9ad4aa57bebf63f412bd552e57143c30b4065/firmware/src/seq.c#L716) |
| HV-303 90s Acid Dream Box | plays notes |  | line | [code](https://github.com/HanzVolt/HV-303/blob/78aec1f980363764096c2aaf39b33833e7108d46/smk37/firmware/src/tb303_app.c#L1753) |
| HYDRA | plays notes |  | line | [code](https://github.com/KOOBCeW/hydra/blob/de85720d52b31501fae225925030f3bf2d960d88/app.c#L377) |
| IDMachine PULSE | plays notes |  | line | [code](https://github.com/mikepodolak/IDMachine/blob/a8022bc1b88cab275c1c07760b643248d1f250c6/core/pulse_app.c#L3145) |
| InfeKt-FM1 | plays notes |  | line | [code](https://github.com/j0kerpack/InfeKt-FM1/blob/4caa12b82931f3a6400d534f7663be79e2c8f7ad/firmware/cleaner/fm1/app.c#L4881) |
| J6 | plays notes | any | read | [code](https://github.com/JackieAlacrity2373/fm1-j6/blob/daa88230233cc3db9cc478f3e22e4449aa6d2f77/src/juno.c#L619) |
| JamesOS | plays notes |  | line | [code](https://github.com/aarongrando/jamesos/blob/d8acfdc2eb33b13a5e391a444ad45336e0250dfe/firmware/src/instrument_ui.c#L4401) |
| Jangada | plays notes |  | line | [code](https://github.com/zednaked/jangada/blob/b546675f965b15704b0d9f56c38401c777d98048/firmware/src/seq.c#L1847) |
| JAZZY | plays notes |  | script | [code](https://github.com/jazzyrhythmer/jazzy/blob/f18bd9d2c0ce90e77cbecba50751822820f5900f/source/rhythmer/firmware/src/midi_control.c#L401) |
| Jekyll/Hyde | plays notes | 3, 4 | read | [code](https://github.com/Wonderboy100/jekyll-hyde/blob/3941073c36d9aa33ef8b2034ad54e47051754b1f/app/jekyllhyde/jh_bridge.c#L604) |
| JIANT FM | plays notes | 1–6 | read | [code](https://github.com/juanjiant-bit/JIANT/blob/c76e3188d85973bfa10c52067b3e13c02b8d566c/firmware/src/midi_control.c#L399) |
| JP-8*10^3_FP | plays notes |  | read | [code](https://github.com/vincenzzograpelli-cell/fm1-fingered-portamento/blob/a64789a95a4ff9f162fe27dc85f19c89f8a3345d/firmware/src/mvance.c#L583) |
| JT-80x0 | plays notes | by program | read | [code](https://github.com/bk40-home/M-vance/blob/15f8788c36782a9072c73ea02310d707077ad3d7/firmware/src/mvance.c#L910) |
| K-WASUB | plays notes |  | line | [code](https://github.com/Guizmoh/K-WASUB_Firmware_for_FM1/blob/576abd7b4859c51bcb436bdc91387d6a12a566c5/source/firmware/src/ksub_ui.c#L3858) |
| KALK | plays notes |  | line | [code](https://github.com/ShadyBaklawa/kalk-fm1/blob/3e5d32a124e2810d44ebdc39d08d3fcad537c689/firmware/src/kalk.c#L1132) |
| KARMA | plays notes |  | line | [code](https://github.com/eatyourgreensstudio-dotcom/karma-fm1/blob/446d6d9da6320b3de29dc7c9bd4185238c05f53a/firmware/src/seq.c#L2853) |
| KAWA | plays notes |  | line | [code](https://github.com/Guizmoh/Kawa-Tracker-Fm1/blob/bc7dcf8ff56fd69a93967e4fcdee56ee2af65027/source/firmware/src/kawa_ui.c#L3515) |
| keySTEP ONE | plays notes |  | line | [code](https://github.com/dzwerg/keySTEP-ONE/blob/9438d510ea618cd543aadfeba5a7f3cb5ed97702/app/ui.c#L380) |
| Khoomei | plays notes |  | script | [code](https://github.com/chughes87/khoomei-fm1/blob/6560f5f73455bccc3eb74b92f91660865d6c7a06/firmware/src/kit_midi.h#L85) |
| KIFRAME | plays notes |  | line | [code](https://github.com/kiframe/kiframe-fm1/blob/24014bd709dd571b422243a8c7ff35636d1925f5/app/app.c#L98) |
| Kitten Rack | plays notes |  | line | [code](https://github.com/BlackKittenDevices/kitten-rack/blob/3b1149079cdc664f16d35a672993e62d74b291d9/firmware/src/midi_input.h#L87) |
| Kitten Synths | plays notes |  | docs | [repo](https://github.com/BlackKittenDevices/Kitten-Synths/tree/53e94d77443d80357223b0fc851de1e0b49b0586) |
| KLP Darkvave | plays notes |  | line | [code](https://github.com/Kaikani/klp-darkvave/blob/12a2afd19997fd535d27d6180f88154aa19d1747/app/app.c#L938) |
| KLP Music Bank | plays notes |  | line | [code](https://github.com/Kaikani/klp-music-bank/blob/24e9b40e734a2a5ab2003d9faf3d20977f4a5dbb/app/app.c#L1380) |
| KOI | plays notes |  | line | [code](https://github.com/ephemeralwaves/koi-fm1/blob/e4fe8085e7e279059832492478d580238395e4e7/app/app.c#L374) |
| KRIECHSTROM | plays notes |  | script | [code](https://github.com/Xforsa/kriechstrom/blob/49bb20301062d011a5acc6af341bab53584de7a4/firmware/src/midi_control.c#L406) |
| KUBYZ BREAKER | plays notes |  | line | [code](https://github.com/fortunto2/kubyz-breaker/blob/1dafa63822b20b1df5391574287909d3c26ee0b4/app/app.c#L2987) |
| Kurzhaar, der Basshund | plays notes |  | line | [code](https://github.com/kurzhaar168/kurzhaar/blob/f2292a90858ada7b2f9773ffa28ff933d8de4cc9/firmware/src/dinghy.c#L235) |
| L/RRY | plays notes |  | script | [code](https://github.com/oscillr/LRRY/blob/9ca007d6bb1aee1d02b24ad75e3ed3c9d31815bf/lrry/firmware/src/midi_control.c#L539) |
| LANTERN | plays notes |  | line | [code](https://github.com/PhillipAmend/lantern/blob/b78a9b66cf54b447154e9d73dc6e9b60826b38d8/src/seq.c#L498) |
| Lezvie | plays notes |  | line | [code](https://github.com/MaxMaximoff/lezvie/blob/f27082893e1cade078ed441fc938a6e4accc777f/firmware/src/lezvie.c#L258) |
| LIVEnPERF | plays notes |  | script | [code](https://github.com/jimmhyaraya/livenperf/blob/43da07f6a8be4607a8e921ec3cc2c794dbebaa40/firmware/src/seq.c#L3666) |
| LOAF BREAKER | plays notes |  | line | [code](https://github.com/FLEXOR-R/loaf-breaker/blob/6ef8e77a44a82237a659a828acd351f779486cd3/app/app.c#L4665) |
| LoFM-1 | plays notes |  | line | [code](https://github.com/stephencummins/fm1-lofm/blob/097accf132f8e2d5327a95099dca5ce0c443c8df/app/app.c#L130) |
| Loom FM-1 | plays notes |  | script | [code](https://github.com/Co-oscillator/Loom-FM-1/blob/726d69f2586b0ac824e7dcec5de23969e38447e6/firmware/src/midi_control.c#L400) |
| LOOM-8 | plays notes | 1–8 | read | [code](https://github.com/charlesvestal/fm1-loom/blob/98ba14c6bfefccdc3d291b2591b2e3b3378db9bc/app/engine.c#L1243) |
| LOOPHEADS | plays notes |  | read | [code](https://github.com/jaak-stjaaques/LOOPHEADS-public/blob/cfbfcf7bd838a44c171a01747e2e71713b19636a/firmware/src/dinghy.c#L479) |
| Lowrey FM | plays notes |  | read | [code](https://github.com/dialAdrone/Lowrey-FM-v-1.0/blob/4e57e58a5580daa1533457d0f523a8c752c82984/main.c#L8794) |
| LSDJ Burrito | plays notes |  | read | [code](https://github.com/dreamsofbacon/lsdj-burrito-src/blob/349630195ab1c6201dee0f7d0682e806004c92f5/firmware/lsdj_midi.h#L86) |
| LUCID TAPE | plays notes |  | script | [code](https://github.com/PonkFM/lucid-tape/blob/2535a7de1e2723507bdf31109bb2de2c92051785/firmware/src/kit_midi.h#L85) |
| LUMEN | plays notes |  | line | [code](https://github.com/tronciraffaele-ops/lumen-fm1/blob/cc18a9210c399a2a9f11918a94433219bcf7f078/app/app.c#L3415) |
| LUXR | plays notes |  | line | [code](https://github.com/orbitator/LUXR/blob/42f99a08adc5b49e19ede5e1ec01b986487d0e26/firmware/src/oc_seq.c#L134) |
| M-PYRE | plays notes |  | script | [code](https://github.com/HistoryOfSky/m-pyre/blob/6c24af63aa993fc3eb514de2c70053974c6e8bb4/firmware/src/seq.c#L3280) |
| M-Vsynth2 | plays notes |  | read | [code](https://github.com/bk40-home/M-Vsynth2/blob/63e327ca947439f72e0450d07bc792b66a28af1d/firmware/src/mvsynth2.c#L351) |
| Makohai | plays notes |  | read | [code](https://github.com/delirioux/makohai/blob/b97c7377915f1974bbb187d7005a9beac464d836/firmware/src/makohai_ui.c#L2448) |
| MAKU | plays notes |  | read | [code](https://github.com/okumurari2/maku/blob/fa6d95aa4c28941d06c724385ed8bb96a880e8c9/firmware/src/midi_control.c#L343) |
| Manifold | plays notes |  | line | [code](https://github.com/stets43/Manifold/blob/b46e4a6d630f5f2f6693380412f09c376f897dc7/app.c#L454) |
| Manta | plays notes |  | script | [code](https://github.com/delirioux/manta/blob/bb3171480bee967695a13ab8c74c246853ea21f7/firmware/src/midi_control.c#L399) |
| Matrix 6000 | plays notes |  | line | [code](https://github.com/fredconte-code/matrix-6000/blob/6ce6b02af29be1882dcca16eb03a006d7fdeac89/app/ui/perform.c#L162) |
| Matryoshka | plays notes |  | line | [code](https://github.com/glvno/matryoshka/blob/23d66496025c070964091491f57e9889d6cb3aa6/firmware/src/midi_input.h#L127) |
| MB-1 | plays notes | any | read | [code](https://github.com/leonardolopezchavira/minibrute-fm1/blob/169912f97daaece5a8b591e9efee9cd80c025edb/app/app.c#L623) |
| MC-1 | plays notes |  | line | [code](https://github.com/dspaudio/mc-1/blob/10a2240d7f3c63e3ed551774a8e17fb24ed002b8/src/midi.c#L110) |
| MDMA | plays notes |  | line | [code](https://github.com/mdmarinato/MDMA/blob/5895f833b5c69d6b6b75c9da0457769f998955ca/firmware/src/dinghy.c#L320) |
| MEDIEVAL MONSTERS SOUNDS | plays notes |  | line | [code](https://github.com/saulofilho/medieval-monsters-sounds/blob/66ef4817e063b7679442c8330f053a5478aac886/core/app/app.c#L332) |
| mellodron | plays notes |  | line | [code](https://github.com/eduskii/mellodron/blob/d73508964ae0d97bb0a63de7e1d4b5d82c95e5a1/firmware/src/mel.c#L1452) |
| Melodee | plays notes | 1–4, 10 | read | [code](https://github.com/keremimo/melodee/blob/73b54d4946c945a17b28bd99462dbaa07afecca2/firmware/src/midi_control.c#L389) |
| MemCard | plays notes |  | line | [code](https://github.com/alb-bis/MemCard/blob/e9ce84280fd681245547c3166d09c70851f83d7e/app/app.c#L618) |
| Mighty Arp | plays notes |  | read | [code](https://github.com/NickCulbertson/FM1-Mighty-Arp/blob/e2ea08111c80bef6e51b28c03493e8c3d0ef6f1e/app/app.c#L1563) |
| Miku-FM | plays notes |  | read | [code](https://github.com/MichaelAPerry/MIKU-FM1/blob/33a234402ca672fe93634f3c0a8aca0814ec3d80/native/dinghy.c#L703) |
| Mini-Grain | plays notes |  | line | [code](https://github.com/eldontyrellcorp/Mini-Grain/blob/3bd6ebeb95a9de3005d78e6a818ab980d26b6698/firmware/src/gr_midi.c#L148) |
| Mini-Ju08 | plays notes |  | script | [code](https://github.com/eldontyrellcorp/Mini-Ju08/blob/a152fd7eb8f81e39c6eeeafc3c69d07aa911c235/firmware/src/midi_control.c#L425) |
| Mini-Tone | plays notes |  | script | [code](https://github.com/eldontyrellcorp/Mini-Tone/blob/6803c6c29e3402fcc0c4af7c2050df987d9b66b5/firmware/src/midi_control.c#L425) |
| MINO-LAB | plays notes |  | line | [code](https://github.com/salamattder/mino-lab/blob/664f5d604a2cad17b1865fe32fc0478b13a3a7a3/fm1-dock/firmware/src/dinghy.c#L171) |
| MNM-1 | plays notes |  | line | [code](https://github.com/galfaroth/mnm1/blob/d797506d388e17627392dae2e030336b221fb00b/firmware/src/seq.c#L684) |
| Modular Compagnon FM-1 | plays notes |  | read | [code](https://github.com/bunglesociety/modular-compagnon-fm1/blob/e67f1cac07548055a587c10438c3cd639e67e18d/firmware/src/midi_control.c#L399) |
| Modular Koi | plays notes |  | script | [code](https://github.com/bunglesociety/modular-koi/blob/e00a52ecc896d1f6c713e89fe4c107e587b47f96/firmware/src/midi_control.c#L399) |
| Modular Landscape | plays notes |  | script | [code](https://github.com/bunglesociety/modular-landscape/blob/c806e0d17f3d935789e5bf6660038618436825ff/smk37/firmware/src/midi_control.c#L399) |
| Modular One | plays notes |  | line | [code](https://github.com/bunglesociety/modular-one/blob/0982e62a9eca266c02841f397838ab69d557cd76/firmware/src/seq.c#L1010) |
| Modular-1 | plays notes |  | line | [code](https://github.com/wiggismodular/modular-1/blob/3d520b413109c6d507c77b0adf4af15e7a8b8a7d/firmware/src/main.c#L576) |
| MONK-1 | plays notes |  | line | [code](https://github.com/charlesvestal/fm1-monk/blob/dfb4daa089da741fdf8d226594493e9d6d691ad6/firmware/src/app/ui.c#L336) |
| MONO2K | plays notes | 1–6 | read | [code](https://github.com/InigoHernandez/mono2k/blob/b814b0a12a60ff6aa5ea9e7d2a3c66e2c3c2838f/firmware/src/m2k_seq.c#L1195) |
| Monodrone | plays notes |  | line | [code](https://github.com/monoeater/FM-1_Monodrone/blob/201864e028017692b6aed856a02b99b004a9dca3/app/app.c#L636) |
| Monohull | plays notes |  | line | [code](https://github.com/markterm/monohull/blob/d0b5f72d1ee4dc8055b0ada6dc85063c9e56cc61/firmware/main.c#L114) |
| MONSUN | plays notes |  | line | [code](https://github.com/swtdr34mz-afk/MONSUN/blob/bdb64a83178be9c2a665993051af05bc8975bd41/app.c#L1989) |
| MOPE-1 | plays notes |  | line | [code](https://github.com/slothpallas/mope-1/blob/eaa2539e3551a8967969ffdd8b182c26a64a01cd/firmware/src/app/ui.c#L1327) |
| MOSS-1 | plays notes |  | line | [code](https://github.com/theowecker/fm1-moss/blob/ee713ea74b30948b1bc19b313f953361deddc953/app/app.c#L379) |
| MTvave-32 | plays notes |  | read | [code](https://github.com/dani-the-alien/MTvave-32/blob/34fedc499c9892422623cd45eb46e7c685457c9e/core/src/mtv_synth.c#L506) |
| Mutable Dreams | plays notes | 1–6 | read | [code](https://github.com/kidbee85-beep/mutable-dreams/blob/8729227dc0c2111034d408712b426d18c91b7bbf/app/dsp/dreams.cpp#L3278) |
| mvane yard | plays notes |  | line | [code](https://github.com/Enkerli/mvane-yard/blob/af1de0bb1de02dd16025d34c3485acd08cf5a308/app/app.c#L4097) |
| NACHTFAHRT | plays notes |  | read | [code](https://github.com/FartyPants/fm1-nachtfahrt/blob/f2de0d6f884d02ef29be58c010056224ef5dd98d/firmware/src/app/ui.c#L1218) |
| Nano Freak | plays notes |  | script | [code](https://github.com/Virusiinstaller/nano-freak-fm1/blob/9b4484c73ee7d20e4c6ad61e00b1ffac16f00e9c/firmware/src/midi_control.c#L435) |
| Nauclerus | plays notes |  | line | [code](https://github.com/Mr-Roboto/nauclerus/blob/e4578775515ab3ac3ccc5a0fc2f45cc7411760f5/firmware/src/seq.c#L634) |
| NCC – Novation Circuit Companion | plays notes |  | script | [code](https://github.com/fenderberg/fm1-nc-companion/blob/e53faf201a866e212cf742c918aa721cbf3c6561/firmware/src/midi_control.c#L451) |
| ND-07 // MONOLITH | plays notes |  | line | [code](https://github.com/richcer87/ND07-MONOLITH-FM-1/blob/76c50a638c9e1809997ea338c3c03572dec268d5/firmware/src/nd07/session.c#L366) |
| NEON | plays notes |  | script | [code](https://github.com/LotionOnTheSkin/NEON/blob/d8eddc8a452e3dcd722823120a69d38c8f5a3e63/firmware/src/midi_control.c#L402) |
| Niagara Drift | plays notes |  | line | [code](https://github.com/evanyerburgh/niagara-drift/blob/81168471bc6f6247245d8a53b22cf3d93c14c4e2/firmware/src/app/ui.c#L2870) |
| No Man Sky FM | plays notes |  | script | [code](https://github.com/hericdk/nomanskyFM/blob/8ba483368b3b230fb5f097efb8790d3237606ba7/firmware/firmware/src/seq.c#L3625) |
| NOCLIP | plays notes |  | line | [code](https://github.com/isaacdemeers/noclip/blob/0ad5457a6ea1931dfeb7cbc976ffd9f7884ab035/firmware/src/seq.c#L3689) |
| Noeulim | plays notes |  | read | [code](https://github.com/Uendeligh/noeulim-fm1-source/blob/3e7adccfcceb58eb8f0e2ae368e79e3a382971ee/firmware/src/app/ui.c#L394) |
| NOIZ DEMONS | plays notes |  | script | [code](https://github.com/SPIKE-the-Percussionist/noiz_demons/blob/09dc080da7a26c81c69f70ba2c7094e0a06ac12a/firmware/src/midi_control.c#L398) |
| NRDLR / The Nerdler | plays notes |  | line | [code](https://github.com/BridgeTech-Agent-Lab/nrdlr/blob/ec1dde874efeaee06aaea65ba50b44083180f428/app.c#L1131) |
| nullwave fm1 | plays notes |  | line | [code](https://github.com/nullwave-cc/fm1/blob/25c242da5f7f43885b7ebcef28bdc12de64e7b3f/app/app.c#L256) |
| NYMA | plays notes |  | line | [code](https://github.com/Tentacletunes/nyma/blob/77bd862d955907c3d94a198bbaf878f45893dd58/firmware/src/ui.c#L794) |
| OberVave | plays notes |  | read | [code](https://github.com/zvenson/obervave/blob/230af04fdd4b14d275f154dc1bf30ed9d0bed1b3/firmware/src/obervave.c#L2210) |
| ObsSynth FM-1 | plays notes |  | line | [code](https://github.com/orianbsilva/obssynth-fm1/blob/7f0c2b35c9429339f5277b84da8e18075712dfad/firmware/src/midi.c#L42) |
| OFFWORLD | plays notes |  | line | [code](https://github.com/swtdr34mz-afk/OFFWORLD/blob/1e587ef49d42a73771b4e9a1191af6a54410e592/app.c#L2147) |
| OG Synth | plays notes |  | docs | [repo](https://github.com/mikejohnsonbeats/OG-Synth-source/tree/e0bbcde70d6f9ffcc606ba423600ae4f4509268e) |
| Ombak | plays notes |  | line | [code](https://github.com/MadMooneyham/Ombak/blob/d62ef969ffadecc5b77c66812cabf0a9325cc296/firmware/src/app/engine.c#L1219) |
| OP dream | plays notes |  | script | [code](https://github.com/bertrandhustle2/skiff/blob/763e939dda9596b3ee54c7bd9c2975e52596abc2/firmware/src/midi_control.c#L452) |
| OPN-1 | plays notes | 1–15 | read | [code](https://github.com/putchdev/opn-1/blob/9651acd3b415ef64dfbf201bd23950c2f4a43393/firmware/src/opn1.c#L2291) |
| Optimist | plays notes |  | line | [code](https://github.com/w0ts/optimist/blob/209c1f7fc9e443b0552cf80447cb45c07b2c65a7/firmware/src/seq/seq.c#L1972) |
| ORBIT | plays notes |  | line | [code](https://github.com/dspaudio/orbit/blob/1dbb77d61236d77ef363af1f4c8620e0c2996480/firmware/src/seq.c#L2919) |
| ORBITA | plays notes |  | script | [code](https://github.com/drophlex/ORBITA/blob/0257725c44e3bf10b7ac261a08ef03111073b201/firmware/firmware-src/firmware/src/midi_control.c#L402) |
| OrganVave | plays notes |  | read | [code](https://github.com/ruppert/organvave/blob/1684d235b35f02120c49ffc2209ed6a7c0b98d68/firmware/src/midi_control.c#L218) |
| OrGigs | plays notes |  | line | [code](https://github.com/orgelbobo/orgigs/blob/5c21ee792793d155d582358529f86cadfbe43ea1/firmware/core/orgigs_midi_zones.c#L510) |
| orrery | plays notes |  | line | [code](https://github.com/itsmikato/orrery/blob/a40da135d9eca09ad871227c101d7e7399fe3afd/src/app.c#L1141) |
| Overfall FM | plays notes |  | script | [code](https://github.com/delirioux/overfall-fm/blob/a13da9493401aa2e0621f14c4565d556dfd1af58/firmware/src/midi_control.c#L287) |
| Oxide | plays notes |  | line | [code](https://github.com/toonvank/fm1-oxide/blob/7ad1f999b47ac846aa8ff9fd4c25df3fce1d9534/oxide/standalone.c#L138) |
| P-Vox | plays notes |  | read | [code](https://github.com/HanzVolt/P-Vox/blob/ede929b49f6f3855db678b3e8538308068d30b47/smk37/firmware/src/polivoks_limited.c#L365) |
| PALEOTONE | plays notes |  | script | [code](https://github.com/fantasmoslam/Paleotone/blob/0291882c983b52f5b072c345816aac85cbac8ce0/firmware/src/seq.c#L3882) |
| Patchwerk | plays notes |  | line | [code](https://github.com/MattKuebrich/patchwerk/blob/3e55960d83cf45ad0c3956d0803e6a715c5e8699/app/core/pw_engine.c#L2357) |
| Penumbra | plays notes |  | line | [code](https://github.com/MadMooneyham/Penumbra/blob/8bfb359dec9c2becede7050b6957dd30f722abd1/firmware/src/app/engine.c#L1001) |
| PERF-1 | plays notes |  | line | [code](https://github.com/deamonSLINKY/PERF-1/blob/81c2c4e8f43bea6510204770d33413ac84262280/firmware/src/app/ui.c#L4457) |
| Phreak | plays notes | 1–4 | read | [code](https://github.com/Phreak-o-Mat/Phreak/blob/4b2f52214b44a901fdb7b3e0e417803a6aa588db/firmware/src/midi_control.c#L490) |
| PIGEON | plays notes |  | script | [code](https://github.com/TheShrimpBlimp/pigeon/blob/036fb2625c6416c1841a0bf9021a52015d4c662b/firmware/src/midi_control.c#L420) |
| PIKOVIBE | plays notes |  | read | [code](https://github.com/ewlusky/pikovibe-fm1/blob/21cdb65505d1917dc429832dcb3b495f0574e161/fm1/app/app.c#L1174) |
| PING OS-1 | plays notes |  | line | [code](https://github.com/PINGAUDIO/PING-OS-1/blob/2101ff54d77b4f5e9de6ed9ac25986c20830fb86/app/app.c#L1410) |
| Piterfly | plays notes |  | script | [code](https://github.com/piotrwozniak/piterfly/blob/5c39adca5aebef7fb665d77d73f2e62666ec3c1b/firmware/src/seq.c#L3572) |
| PLAYA | plays notes |  | line | [code](https://github.com/juan-ms2lab/playa/blob/98a356e5a902af9b0d1691d937ee4075a591d922/firmware/src/seq/seq.c#L1868) |
| PlayLoop FM | plays notes |  | line | [code](https://github.com/PerplexOn/playloop-fm/blob/29c20c814d0f4fa575a603f67d3eff7ad1b350fd/firmware/playloop/fm1_main.c#L1005) |
| Pocket Band | plays notes |  | script | [code](https://github.com/elpabl0/pocketband/blob/b973f9e67bfc1e7af6f65020018c5b21f6d65825/firmware/src/seq.c#L3520) |
| Pocket GammaWave | plays notes |  | script | [code](https://github.com/fvalente/GammaWave-FM1/blob/8bf1a12cdb7c70e86eba81e63cb374d14f9d43e2/firmware/src/midi_control.c#L325) |
| Polly | plays notes | 1–16 | read | [code](https://github.com/charlesvestal/fm1-polly/blob/ba2a8dd3a2b0eb423b883c6b1487fbc59e1e6ec2/app/ui.c#L4333) |
| POLY5 | plays notes |  | line | [code](https://github.com/questron5000/poly5/blob/d6ba72b326dde2cc6a32a944e4866e51a8d0f841/dinghy/firmware/src/poly5.c#L2828) |
| PRISM | plays notes |  | line | [code](https://github.com/shipbuilding/prism-fm1/blob/13474fb914f664dcc2e774a94959f6db3f9c4647/src/main.c#L2829) |
| PROBLEM 6 | plays notes | one, set in GLO | read | [code](https://github.com/swtdr34mz-afk/PROBLEM-6/blob/f2594ba9e7f69a7a6214d51008715df13af25325/app.c#L1735) |
| PT/FM | plays notes |  | read | [code](https://github.com/hitosu/ptfm/blob/ebb23b83161b6f53f7e27e75d7439e83ca51b932/fw/core/ctl.h#L350) |
| PULHRA | plays notes |  | read | [code](https://github.com/646timur-cell/pulhra_main/blob/a60daac39e691ba39031aff9f5e3b2c5be568f44/firmware/src/midi_control.c#L425) |
| PULSAR | plays notes |  | script | [code](https://github.com/drophlex/pulsar-fm1/blob/140785f95f2b9d3aa7ae6633eac3af45c1f0c237/firmware/src/midi_control.c#L402) |
| PurpleMonkey | plays notes |  | read | [code](https://github.com/Quixotic7/PurpleMonkeyFM1/blob/8c9bba141fea1a12ab1b65d429a0d226b7e0b451/firmware/src/midi_control.c#L268) |
| QC-33 | plays notes |  | line | [code](https://github.com/quadracollision/qc33/blob/5acde2d2032e29eac675e6da5bd43160a3404d91/app/playback.inc#L357) |
| Quantum GammaWave | plays notes |  | script | [code](https://github.com/Guillel51/Quantum-GammaWave/blob/393a2400d23521b4862cef56466e85160675eac1/firmware/src/midi_control.c#L424) |
| Quartet | plays notes |  | line | [code](https://github.com/MammothCheese/quartet/blob/28f691575def3050ebf939b979c3664d54b96477/firmware/src/quartet.c#L3750) |
| r10.groove | plays notes |  | line | [code](https://github.com/r10makesbeats/r10.groove/blob/d2de8f8cce07bb13f5d0f27020a4a6f458695e35/app/src/core/core.c#L2221) |
| Rainbow Mode | plays notes |  | script | [code](https://github.com/joshbartlettband-web/felucca-rainbow/blob/1c7328455a09d7876e04fd5ab098e2ebb44b4b73/firmware/src/midi_control.c#L339) |
| RAKT | plays notes |  | script | [code](https://github.com/chasedeanda/rakt-fm1/blob/eabe2e8a014db314ebb6acfcccf36986d31e2632/firmware/src/midi_control.c#L268) |
| RAND | plays notes |  | read | [code](https://github.com/swtdr34mz-afk/RAND/blob/f3eb271377f25d5fe89ffa4632c9125c9c047b9f/app.c#L1452) |
| RANDOM-SLEIGHT | plays notes |  | line | [code](https://github.com/salamattder/random-sleight/blob/a6d3b4e4dab86fd9303f1f5c72cb3a2b3caed69b/fm1-dock/firmware/src/dinghy.c#L171) |
| RAVE FM 2 | plays notes |  | script | [code](https://github.com/MorrisKraken/ravefm2/blob/6d06fe52a4749255907f49ee7acf40ce972f2678/firmware/src/midi_control.c#L488) |
| Ravel | plays notes |  | line | [code](https://github.com/De-Pattern/Ravel_FM1/blob/62626d9dcf279014827601eaf54f19a744738cf7/firmware/app/rv_engine.c#L675) |
| RDPNO | plays notes |  | line | [code](https://github.com/R-Jeb/rdpno-fm1/blob/fe5fdbc3b60654d3251b31cad617b1f28f6e33bb/firmware/src/rdpno.c#L376) |
| REEL-1 | plays notes |  | line | [code](https://github.com/rubenbass/fm1-reel1/blob/e12ec1ae2920a2619812da46d49b8197325b0566/app/app.c#L1434) |
| RemoteFM1 | plays notes |  | line | [code](https://github.com/Quixotic7/RemoteFM1/blob/3c11686e7ec671e5f39c6c30eeddf458767f0705/firmware/sa/sa_main.c#L821) |
| RhinoTiger | plays notes |  | line | [code](https://github.com/hacha/rhinotiger/blob/12e25d68c422c4b9710d9b099bd3fdb84a9b8c68/app/app.c#L966) |
| Rhythmer | plays notes |  | script | [code](https://github.com/JazzyRhythmer/Rhythmer/blob/8068ba1e2298a00dfeed99692c3f73eab286c0cb/rhythmer/firmware/src/midi_control.c#L404) |
| Rick Wright | plays notes |  | line | [code](https://github.com/rodrigoalbanovfx/rick-wright/blob/b253579f0ec22b06b65249b83a01f4cccfd5a5fa/firmware/src/rickwright.c#L211) |
| RMI-74 | plays notes |  | line | [code](https://github.com/DanielB2810/rmi74-fm1/blob/8de994f4044b7fcc93343980b7fa0cc778270b2e/app/app.c#L78) |
| ROCK-1 | plays notes |  | line | [code](https://github.com/youlsaion/ROCK-1/blob/ff1f1b249ad6159e4c3ae1772110972cd708d3ce/firmware/src/app/ui.c#L4713) |
| Rooster BB-1 | plays notes |  | script | [code](https://github.com/basarunder/rooster-bb1-fm1/blob/3e82c250a235bb25f1f089460b3ad753758201b0/firmware/src/kit_midi.h#L85) |
| Ruido | plays notes |  | read | [code](https://github.com/miguelhd/ruido/blob/76e42a9f9bbf7a7bc12000dd88dd411f13d5400a/src/core/MidiNoteEngine.cpp#L129) |
| RUPTURE | plays notes |  | line | [code](https://github.com/SikkenWorks/RUPTURE/blob/358433b775285efb67f4717ec89840f082528498/src/rupture_midi.c#L10) |
| S1Vave | plays notes | omni | read | [code](https://github.com/AndrewGG88/S1Vave/blob/e8370184f85b05f7c50f7e9f65cb3f6b69642d30/firmware/src/s1vave.c#L1640) |
| Sardine | plays notes |  | read | [code](https://github.com/delirioux/sardine/blob/bc4fc2113d6f06ea605c156ff3cf05019ad06efd/firmware/src/midi_control.c#L409) |
| SATIE-1 | plays notes |  | line | [code](https://github.com/OCKM-STUDIO/SATIE-1/blob/56aadeb12a88be438e7163ead3b5c338753f2c5d/firmware/src/app/ui.c#L3166) |
| Schéma Sound-1 | plays notes |  | line | [code](https://github.com/domjancik/schema-fm1/blob/0d22cb6acd126e86a9a462af0f2d7b25e69aec9d/app/midi_routes.h#L133) |
| Scintilla | plays notes |  | line | [code](https://github.com/joakimeriksson/scintilla-fm1/blob/276f501e31ab75e89956e9fe667ffc5728eb6662/firmware/firmware/src/scintilla.c#L1085) |
| Seamonster Choir | plays notes |  | line | [code](https://github.com/cofab-apps/abyss-1/blob/04aff1e783bf1953877b368a39725057f6144073/monster-keys/duet.h#L35) |
| SEBASTIAN | plays notes |  | line | [code](https://github.com/Choom-engineering/JFM-SEBASTIAN/blob/e0df81a46d9368e3768b3bd5d8c7d0c5d7081a96/app/app.c#L601) |
| SEQ-1 | plays notes |  | line | [code](https://github.com/PaoloQuaranta/SEQ-1/blob/99c1c8c814156ec2763371a72c750949ebd2a6a1/app/seq/seq_core.c#L1114) |
| shifl | plays notes |  | line | [code](https://github.com/schwartzworld/shifl/blob/8ac3879956433dab4c5f8c70230435040193f374/firmware/src/seq.c#L3171) |
| Shine On | plays notes |  | line | [code](https://github.com/zvenson/shineon/blob/4687e018b8be13d71a82868b8ac0838024dddd68/firmware/src/shineon.c#L1966) |
| Shorelines | plays notes |  | line | [code](https://github.com/MisterRaw/shorelines/blob/3acece16dee5ea59726dc744212b8d659d3aa9cd/app/ui.c#L397) |
| SID-1 | plays notes |  | line | [code](https://github.com/putchdev/sid-1/blob/d73d09dce5cb22023ca7618a88d6fd5132ab0eeb/firmware/src/sid1.c#L1431) |
| SIDOU | plays notes | omni | read | [code](https://github.com/dsablic/sidou/blob/191142995d98eebc6bc88e3c1727e21fa8988152/app/midi_route.c#L721) |
| Sill | plays notes |  | script | [code](https://github.com/delirioux/sill/blob/8dd4484d38a63b486e04a729d5f95c3709d470cf/firmware/src/midi_control.c#L399) |
| Sillage | plays notes |  | script | [code](https://github.com/lelacnoir-lab/Sillage/blob/c8c65afbbe1fd0b159a6b2cebef59c7569a4928b/firmware/src/midi_control.c#L453) |
| Sillon | plays notes |  | line | [code](https://github.com/gtredlink/sillon/blob/86061d2693da1490d15a44f6fe89c1e4287c2ff2/firmware/src/app/ui.c#L3230) |
| Simurgh | plays notes |  | line | [code](https://github.com/du-song/fm1-simurgh/blob/95addb44c5a9d592c59ea7565dc353b9d7542616/src/rfm1.c#L41) |
| Skiff | plays notes | 1–6 | read | [code](https://github.com/illuminus5/skiff/blob/8df2d05dd7ded400a22a272ad514db3619814a8b/firmware/src/midi_control.c#L487) |
| Skiff Atlatl | plays notes |  | script | [code](https://github.com/LIkst4/skiff-atlatl/blob/4661aa1d6b3a763aaf344dc5a2bf94c8464df2a0/firmware/src/midi_control.c#L461) |
| Skrewell-FM1 | plays notes |  | read | [code](https://github.com/GomSamurai/skrewell-fm1/blob/78316606f70a20dfef687d27607e43a65f2173fb/firmware/src/kit_midi.h#L87) |
| SLOOP | plays notes | 1–3, 10 | read | [code](https://github.com/isod89/sloop-fm1/blob/bac9c05ea7627449405aa10e48da21d75b6c8c56/firmware/src/seq.c#L3520) |
| SLOOP DX7 Banks | plays notes |  | line | [code](https://github.com/majnikool/sloop-fm1/blob/d691ba7b2d922f1a1f41a3622cffe29ce41c5506/firmware/src/seq.c#L1677) |
| SLOOP Floyd FM | plays notes |  | line | [code](https://github.com/renebohne/sloop-fm1/blob/a1c5d68767ae10fafb6821dc63b9b1fc490342d2/firmware/src/seq.c#L2225) |
| sloop-DUB | plays notes |  | read | [code](https://github.com/altessproduction/sloop-dub-fm1/blob/0a7a47c8e871beeeb26e1d1621319c9a7a2bd9dc/firmware/src/seq.c#L3625) |
| sloopDX | plays notes |  | script | [code](https://github.com/zvenson/dxsloop/blob/42ed8e59a04237dd578f1dfaf92f7fec45f01070/firmware/src/seq.c#L2707) |
| sm-87 | plays notes |  | line | [code](https://github.com/rogerkl/sm-87/blob/9a3af9761d3c0775ff2270921da5ae4156d20caa/app/app.c#L499) |
| Smileyface | plays notes |  | line | [code](https://github.com/pbarilla/smileyface/blob/340fe78786761e0236ec0c81636be03fbfb64218/firmware/src/smileyface.c#L242) |
| SOEDOKU — ORBIT × TRIBE | plays notes |  | line | [code](https://github.com/soedoku1312/soedoku-fm1-public/blob/37ed50ddcddcdbba679cb8cd82b0f74bd815fad8/firmware/src/app/engine.c#L469) |
| Son of Perk | plays notes |  | read | [code](https://github.com/ShadyBaklawa/son-of-perk/blob/f689f6198bacff2ec5134e8a2587a11cb8913c63/firmware/src/perk.c#L1409) |
| SPAMPY | plays notes |  | read | [code](https://github.com/Spampy-Droid/SPAMPY-0.0-r949/blob/36200a3cafdfa80def2aff70a88ad7e507a8b124/firmware/src/seq.c#L3078) |
| SPELLBOX | plays notes |  | line | [code](https://github.com/pjac1810/spellbox/blob/d1b90ea5d22200d424fbf2ab154bf52923378abe/src/main.c#L652) |
| SPLITMILK | plays notes |  | line | [code](https://github.com/MammothCheese/SPLITMILK/blob/96bb9e8dcb3e3c4c56ad6b6a8687c80ae2fced59/firmware/src/splitmilk.c#L379) |
| SQ-80 | plays notes |  | line | [code](https://github.com/leonardolopezchavira/sq80-fm1/blob/44d34e0ea789ca6e900170c1cd8663cc2d1335bc/app/app.c#L393) |
| STACK | plays notes |  | read | [code](https://github.com/perawoga2-coder/stack/blob/09dec0541aeccf364ae2d5d2c071cc7b69bd3b1c/stack/app/app.c#L759) |
| Stallion | plays notes | omni | read | [code](https://github.com/EberonLtd/stallion-fm1/blob/869b759e4dbdf3e85d37e074c5d3243a7eb13422/firmware/src/seq.c#L4247) |
| Star Distroyer | plays notes |  | line | [code](https://github.com/joakimskurk/fm1stardistroyer/blob/4720f421e1232351330b99db5e18ce27d656c4cf/firmware/src/stardistroyer.c#L7966) |
| Starfish | plays notes |  | line | [code](https://github.com/Grandsummoner/starfish/blob/46ec6b3458606c9e91b1b528f5a03c8a3abdb8a6/app/app.c#L1923) |
| STRANGER SYNTH | plays notes |  | line | [code](https://github.com/swtdr34mz-afk/STRANGER_SYNTH/blob/49567e25075a4653c89e1b8eb056a2dbab8a0415/app.c#L2271) |
| Subtract 101 | plays notes |  | line | [code](https://github.com/BestChickCorea/subtract-101/blob/a970ff6fc841d5537fcebfeb3f5de1c485e46d4a/app/app.c#L138) |
| SwitchBlade 2.0 | plays notes |  | script | [code](https://github.com/OllieNicklinUK/switchblade/blob/cb46cf0a2181675351c49e21211fc5aedf695b90/firmware/src/midi_control.c#L703) |
| SY1 | plays notes |  | read | [code](https://github.com/fenderberg/fm1-sy1/blob/d21543fc27e4e9c32cf4222e91fc1196671d2556/app/app.c#L373) |
| TA1WAN | plays notes |  | line | [code](https://github.com/RealTalkCompany/ta1wan/blob/f64c1bfd13d60305cbfa168ac0aeeac04398a60b/core/ui.c#L617) |
| Tack | plays notes |  | line | [code](https://github.com/oikoaudio/tack/blob/277abd9472f7d01b47c84d1b34de525a3624abc4/firmware/fm1/app.c#L284) |
| TastyWaves | plays notes |  | line | [code](https://github.com/marksweiss/tastywaves/blob/12d3499d056ae4c93908783748ca3ddb5d4d61fc/firmware/src/engine.h#L78) |
| Tekstuur | plays notes |  | line | [code](https://github.com/barnierg76/tekstuur-fm1/blob/d8519eb54965c14d8e692b53c78c8cf541b3ed91/eigen/app.c#L126) |
| Telegram 101 | plays notes |  | line | [code](https://github.com/TexasRADIO/telegram-101-fm1-firmware/blob/aae832e680e3abcfd1c00ebee30dffc576c07b8f/synth/midi101.c#L69) |
| Tessera Synth | plays notes |  | script | [code](https://github.com/Rastapopolix/tessera/blob/41a1a42ade56bf9b97537057ebcf120fea201d8c/firmware/src/midi_control.c#L517) |
| Textura | plays notes |  | line | [code](https://github.com/leonardoMirabal/textura/blob/8190f6583a73549d84f1655c58f4f44c6102c5a1/bench/calib/ref/firmware/src/frodhes.c#L313) |
| The tech Bilionaire molester | plays notes |  | read | [code](https://github.com/Casabonitaproductions/the-tech-bilionaire-molester/blob/ef8918f9f3cf400a29e93936bcd299fb93690eeb/firmware/src/dinghy.c#L1954) |
| TODDLER JAMS | plays notes |  | script | [code](https://github.com/PonkFM/toddler-jams/blob/29935068264d411654399d0495a15cf7e1a11365/firmware/src/kit_midi.h#L85) |
| TOMBA-1 | plays notes |  | line | [code](https://github.com/pour-over/tomba-fm1/blob/19f2accb3fcbe3955714755b8f5ff65023b8fe32/app/tomba_dsp.c#L670) |
| Tonitor | plays notes |  | line | [code](https://github.com/nzimas/tonitor/blob/a1d716d93a6161aed2ca9fe2e1f7e70cf3722169/firmware/src/setup.c#L378) |
| Tono | plays notes |  | script | [code](https://github.com/pietrobolcato/tono/blob/5ed6d6dbcfa84c588f69b14c9978531720dcfabc/firmware/src/midi_control.c#L403) |
| TRAPSTATION OS | plays notes |  | script | [code](https://github.com/sog-maker/trapstation-os/blob/8db4dfbdea21d32e3a1ecb3ddd4aca758605009c/firmware/src/midi_control.c#L319) |
| TRIBE | plays notes |  | line | [code](https://github.com/apiel/fm1-tribe/blob/29664b28c9d8b8eb043de0739bf9dd64869958c4/firmware/src/app/engine.c#L469) |
| Tuna | plays notes |  | script | [code](https://github.com/delirioux/tuna/blob/88e714ec8236da57d07049f2d37ebee0fecdfe58/firmware/src/midi_control.c#L399) |
| Twirl | plays notes |  | script | [code](https://github.com/euskali/FM1-TWIRL/blob/4fb2950f9598d501742d8097df8f6ab1c022a60c/firmware/src/kit_midi.h#L85) |
| TĀLA | plays notes |  | line | [code](https://github.com/krachmaninoff/TALA-FM1/blob/5d546e98036d1eb469c4a23b56ce35e7e1d78519/src/ingress.c#L66) |
| U0U | plays notes |  | script | [code](https://github.com/youlisse/U0U/blob/ab778aa64743ad4fcb4d3c554b06208c1d0fc146/firmware/src/midi_control.c#L402) |
| Unholy Union | plays notes |  | script | [code](https://github.com/actuallysparky/FM-1-Unholy-Union-generative-drone-firmware/blob/b9c66f374521a910486ebd0f3f46f99fd3ac57b2/firmware/src/midi_control.c#L399) |
| Vallée | plays notes |  | script | [code](https://github.com/tammygucci/valee/blob/019778f54a5dbdb5ea919a0feb21b033beb60705/firmware/src/midi_control.c#L454) |
| VCS-FM1 | plays notes |  | line | [code](https://github.com/DanielB2810/VCS-FM1/blob/6322b8af8dd8ac09a193974586449d6ab62ed15c/app.c#L196) |
| Vector37 | plays notes |  | read | [code](https://github.com/genkigenki/Vector37/blob/08742a4198f99e2db2846b00b70ed6808239c447/firmware/src/ui.c#L1140) |
| Veffbox | plays notes |  | line | [code](https://github.com/galfaroth/veffbox/blob/4efcfd77bbf4b2577b12301fa836f113629c62be/fw/vb_app.c#L2067) |
| Verbalizer | plays notes |  | line | [code](https://github.com/antfriend/fm1-verbalizer/blob/5a087a825f0830de26baea95e081a5c9ca6ac822/app/verbalizer/fm1_verbalizer.c#L174) |
| VESPER | plays notes |  | read | [code](https://github.com/fatcatstudios-hub/vesper-fm1/blob/1bf40faad80f5453acde15aff3b554af5b1fdbd7/app/vesper/web/engine/sound.c#L744) |
| VIBEMACHINE BEAT EDITION | plays notes |  | line | [code](https://github.com/nykshox-dot/vibemachine-beat-edition/blob/a73c780c7b8e4950e86409ffb9697d937354ce2a/app/vd/vd_audio.c#L1199) |
| VIBEMACHINE WAVE EDITION | plays notes |  | line | [code](https://github.com/nykshox-dot/vibemachine-wave-edition/blob/d600eeadcfef9f0356cf102a610ed90eef864069/app/vd/vd_audio.c#L1355) |
| Viber | plays notes |  | script | [code](https://github.com/ant25fr/viber/blob/7e9380c639a4517fd0f11fe4abdad4d988ffe971/firmware/src/midi_control.c#L452) |
| Vintage Module | plays notes |  | script | [code](https://github.com/jazzfolderPARLA/VintageS/blob/53ce54a656fff96f2328cbca7d8cbf774f275607/firmware/src/midi_control.c#L343) |
| VISCERA:TAPE | plays notes |  | line | [code](https://github.com/De-Pattern/viscera/blob/9c25e5e416bdc5eda967fed99ab8f4dc03dfb163/core/vsc_midi.c#L29) |
| Volna | plays notes |  | line | [code](https://github.com/MaxMaximoff/volna/blob/b12e2224bfe650a6b05c7d9f1a91fa2ba4d5e220/firmware/src/volna.c#L2642) |
| VOXBORG | plays notes |  | line | [code](https://github.com/svlachos91-max/VOXBORG/blob/819db30940ce82fe5d1102872e053bf34ef5031a/app/app.c#L817) |
| Walkstation | plays notes |  | line | [code](https://github.com/diegoolivas27/walkstation/blob/6be837bce442dd56ccd8c7b480b1243ca071f719/app/ui.c#L4725) |
| Wanderer | plays notes |  | line | [code](https://github.com/spinnicholas/lvm-wanderer-fm1/blob/bb0d3fe0a3b60f1ef8dcca43fb2e52a02cb2c248/firmware/src/wanderer_midi.c#L54) |
| Warehouse Planet | plays notes |  | line | [code](https://github.com/BooleanMuse/Warehouse-Planet/blob/4065e98a1f90227b7619f64930388d703291d395/app/app.c#L977) |
| WAVE | plays notes |  | script | [code](https://github.com/kiframe/wave-fm1/blob/289d402cf541074c8b6a0797489565ca18450334/firmware/src/seq.c#L3521) |
| WaveLoop FM-1 | plays notes |  | read | [code](https://github.com/ELI7VH/Felucca/blob/8e5c90b3a192712efc699559334c896a892442c2/firmware/src/midi_control.c#L523) |
| winampFM Synth | plays notes |  | script | [code](https://github.com/hericdk/winampFM/blob/9e3c73f969665a22b50df55d7649f414752db96b/firmware/firmware/src/seq.c#L3545) |
| Wirfahrn | plays notes |  | line | [code](https://github.com/alb-bis/Wirfahrn/blob/f9009079d1c3cd118a7ba2c9827678e57fadf03f/amb_test.c#L120) |
| WT-2 | plays notes |  | line | [code](https://github.com/DedrichVonDorn/WT-2/blob/1035c9a488fa7c4d1dd84508a3ea6334158316c2/core/wt_seq.c#L759) |
| X0X | plays notes | 2–4, 10, 11 | read | [code](https://github.com/charlesvestal/fm1-x0x/blob/ce13c53c5c6d0effcdc4b87c4f4c41eed73d713b/firmware/src/app/engine.c#L748) |
| X0X-RMX | plays notes |  | line | [code](https://github.com/Mr-Roboto/fm1-x0x-rmx/blob/6f2f63aea0adbf89b7e70fb5818eef5918473e8b/firmware/src/app/engine.c#L540) |
| Xchord | plays notes |  | line | [code](https://github.com/xrcstrecords/fm1-xchord/blob/5333c632654868245a57e04f5c184812a487fb71/firmware/src/app/xc_main.c#L178) |
| XENOLITH | plays notes |  | line | [code](https://github.com/CaptainChronosis/XENOLITH/blob/77483a9e74a9aebf12da07551411f8e0337c7b08/app/app.c#L1764) |
| XMOD | plays notes |  | line | [code](https://github.com/KotMorderca/XMOD/blob/03666a563b49903f2d76fcd83122a082fc160a48/firmware/pages.c#L1593) |
| XORBIT | plays notes |  | line | [code](https://github.com/soggywaffleplate/xorbit/blob/23017fc354509a6795828d5fc87e8e310314c5fe/app/app.c#L3234) |
| Yehnah | plays notes |  | read | [code](https://github.com/Mello-D/yehnah/blob/8edf62d1e9743e136e850a4ff7bc3847dfff65da/firmware/src/midi_control.c#L413) |
| ZEN-1 | plays notes |  | read | [code](https://github.com/aceyprime/zen-1/blob/ec9295233ea64ddac224b58b4d07216706c1b8ee/firmware/src/app/ui.c#L298) |
| ZENITH-1 | plays notes |  | line | [code](https://github.com/sparky480v/zenith-1/blob/0d11f228f47c2c814451459039cdf63d2cbac3ac/app/ui.c#L550) |
| Zodiac | plays notes |  | line | [code](https://github.com/stephencummins/fm1-zodiac/blob/1fb296483c379f71062825438ff40309ba73eb6c/app/app.c#L55) |
| zp12 | plays notes | any | read | [code](https://github.com/zvenson/zp12/blob/70972d2dc0f25decec6e28b2b35f85b3f55dc491/firmware/src/zp12.c#L360) |
| 丝竹 SiZhu | plays notes |  | script | [code](https://github.com/du-song/fm1-sizhu/blob/9025cbf9229122143b8babc55a5711765144fc8f94d65d8ac43fb22351970c1a/src/firmware/src/midi_control.c#L404) |
| ALEMAJER33 | notes change parameters |  | read | [code](https://github.com/alemajer/ALEMAJER33/blob/f94d39f2283dfa43763973df51f9802b3f61ac5b/app/ui.c#L785) |
| AMB-1 | notes change parameters |  | line | [code](https://github.com/charlesvestal/fm1-amb/blob/9157f7687812ac7128564d96264036e701131587/app/ui.c#L359) |
| amb-pond | notes change parameters |  | line | [code](https://github.com/superxor/amb-pond/blob/957fa034d9b8316ac65e433af6e4e70afcc2cf72/app/ui.c#L369) |
| ARTIHIVE | notes change parameters |  | line | [code](https://github.com/KHAVld/ARTIHIVE/blob/ecfa1f5be43656bc553a6a9d56944143211be240/firmware/src/artihive.c#L598) |
| Aspen Breeze | notes change parameters |  | line | [code](https://github.com/SalteeDog/mvave-fm1-garden/blob/b6636a9a2376a1c09c459ad0c66115935ddd35b0/app/ui.c#L771) |
| BAP-1 | notes change parameters |  | line | [code](https://github.com/Sinka48/BAP-1/blob/e2d9c876533aff67d95d11e67af67e5f36320f4e/eco1/firmware/src/app/ui.c#L337) |
| DARK-1 | notes change parameters |  | line | [code](https://github.com/sparky480v/Dark-1/blob/6c0cc34677c4188575158c9ea5f53c95200be4a0/firmware/src/app/ui.c#L2924) |
| DRILL-16 | notes change parameters |  | line | [code](https://github.com/Doriru-Music/FM1-DRILL16/blob/913b40687bbb38060d525e6fc5f2d3f81ba1c11f/fm1-drill/app.c#L43) |
| DUB-1 | notes change parameters |  | read | [code](https://github.com/sbegueria/fm1-dub/blob/d6a40fdb2285069521ea5cda0a9e8c1b08286b55/firmware/src/app/ui.c#L2118) |
| DUBPLATE | notes change parameters |  | line | [code](https://github.com/KyleWerle/DUBPLATE/blob/0b8067aad830f526e5477614b9e342b09a61cb89/firmware/src/app/buttons.c#L322) |
| GIO-1 | notes change parameters |  | line | [code](https://github.com/GuinanNo1/fm1-gio/blob/6de7f6ccd6b16370560a30e6b40c358e4e06f2da/app/ui.c#L632) |
| GOA1 | notes change parameters |  | line | [code](https://github.com/fabianv78/goa1/blob/ce5c814cc8bb1837e2ef39a47c10406ca694ce49/goa1/app.c#L216) |
| HERA | notes change parameters |  | line | [code](https://github.com/benbadio/hera-fm1/blob/76b7ee8484d24163587cfbca759f7b19f7457105/firmware/src/morpheus_app.c#L35) |
| HYP-1 | notes change parameters |  | line | [code](https://github.com/RustyPawz/fm1-HYP1/blob/825bf72f1748a8f3db25edc12b9147e12799e5a6/eco1/firmware/src/app/ui.c#L337) |
| Ison | notes change parameters |  | line | [code](https://github.com/Akashic-Trance-Machines/Ison/blob/7eafe9e02bfd41f6110bd67e8706f09f24d3540d/fm1/app.c#L527) |
| Jam Playground | notes change parameters |  | line | [code](https://github.com/BunnyOrchard/jam-playground/blob/c400d548f0ae100e8e524a704d404cf2b2710fdd/eco1/firmware/src/app/ui.c#L337) |
| MODELAR | notes change parameters |  | read | [code](https://github.com/hirakos999/MODELAR/blob/89475ca2586d6861cc35cd62ea2e1f23a574d9cc/app/engine.c#L463) |
| SAMSARA | notes change parameters |  | line | [code](https://github.com/tomorrowsman/fm1-samsara/blob/f88dab1ada9eea67814f60525856d91406d383ea/app/ui.c#L399) |
| Amenity | other MIDI only |  | read | [repo](https://github.com/ejtb76/amenity/tree/f60470cb90ddf7fcdc7240d4c21d86c29675ec67) |
| Arcturus S6 | other MIDI only |  | line | [repo](https://github.com/zeptosecond-dsp/Arcturus-S6/tree/1ad7f6016e75a6f27fe3d69ebb4c606cce45d8cc) |
| Blop | other MIDI only |  | read | [repo](https://github.com/OSR-Experiment/OSR-1/tree/e6f1a2fd013a66901daf3d79d393702ce183385d) |
| Castletunia | other MIDI only |  | line | [repo](https://github.com/provostprovost/castletunia/tree/675ea4a07cc06eecfd9537f883318ca979876755) |
| CHORD RUN | other MIDI only |  | read | [repo](https://github.com/swtdr34mz-afk/CHORD_RUN/tree/236324d165ffbae20d68b61b6d4b1ab3484a0d8f) |
| Compás | other MIDI only |  | read | [repo](https://github.com/TexasRADIO/compas-firmware/tree/ec98a61b17c5978619741a54e5e638cefb4a79fb) |
| ELEMENTS | other MIDI only |  | read | [repo](https://github.com/benwager/fm1-elements/tree/492123d43056af0dbfcc2fe7fe96dcb9525dfd7f) |
| HAKKE | other MIDI only |  | read | [repo](https://github.com/Lazersnake21/hakke/tree/6878701ffdd99b62a98f20a5963a62a039cea13a) |
| INSERT COIN | other MIDI only |  | read | [repo](https://github.com/swtdr34mz-afk/INSERT_COIN/tree/7b82b4de2ebd391c8df8cdd11ae41196e0932789) |
| JAMTRACK | other MIDI only |  | read | [repo](https://github.com/Philip-Bos/jamtrack-fm1/tree/c51e87a01b6fece051323b9e5423b64b0764bcd0) |
| Juicy | other MIDI only |  | read | [repo](https://github.com/DanielGilbert/Juicy/tree/15752213be9ba5cd930c3e690d7592389c1d80fc) |
| Mumble | other MIDI only |  | read | [repo](https://github.com/kdziamura/fm1-mumble/tree/a49b263f5c6dd5dd77a480d5fc242963ad89af71) |
| OpenVALive | other MIDI only |  | docs | [repo](https://github.com/Tom-Rfid/OpenVALive_FM-1/tree/227cf59c1e9e74444b020727c0e4510da8020ccc) |
| Pocket | other MIDI only |  | read | [repo](https://github.com/chalybion37/fm1-pocket/tree/ab4c93160112b035a322b75d366e13e96171f99d) |
| RHYTM-SEC-1 | other MIDI only |  | docs | [repo](https://github.com/hamperj/rhytm-sec-1/tree/83a67fafdc4536046e669b772a94f2325c78cc15) |
| SIX MACHINES | other MIDI only |  | read | [repo](https://github.com/swtdr34mz-afk/SIX_MACHINES/tree/7635c8c008a4079d4d7fe28f9042bc0804ccd15f) |
| ARP WAV 09 | no MIDI input found |  | read | [repo](https://github.com/wav0902/wav-fm1/tree/7e0ceb0725c566d45228d5d2b90284142c5ce24f) |
| BB-BOB | no MIDI input found |  | read | [repo](https://github.com/TexasRADIO/bb-bob-firmware/tree/422b50619fcb8fc6dd0332751d2206de0e52f132) |
| BOURDON | no MIDI input found |  | read | [repo](https://github.com/kevinsint/bourdon/tree/b69ffd533a2f2f33a467419cef97ba902cffe9c2) |
| CLMNT | no MIDI input found |  | read | [repo](https://github.com/mordiegoam-sys/CLMNT/tree/4870a227d7bbe5828e8eae9846957576c3de47aa) |
| DEAD AIR | no MIDI input found |  | read | [repo](https://github.com/toonvank/fm1-dead-air/tree/c702427cbd3905d69eae77847da9f8beb46270ab) |
| Del Rio | no MIDI input found |  | read | [repo](https://github.com/jsopdebeeck/fm1-delrio/tree/bfef63bf38779c94c6ada8529e18e79959028ece) |
| DREAM | no MIDI input found |  | read | [repo](https://github.com/sethgraves/fm1-dream/tree/4dece38f623070caadbdcc8518d1dca4217233d5) |
| FROST-1 | no MIDI input found |  | read | [repo](https://github.com/DoctorHobel/frost-1/tree/ce3d0c496872be8d1b98d458407c3301005fe828) |
| GlyphBox: FM-1 Pocket | no MIDI input found |  | read | [repo](https://github.com/NoxBright/GlyphBox-FM-1-Pocket/tree/0685c980e83b037410e542263b6ee7b08edb88bc) |
| GRANULAR-1 | no MIDI input found |  | line | [repo](https://github.com/psharp5/granular-1/tree/c106ddca5f6798c54b581686a3cb24ca4511957b) |
| GuitChordi | no MIDI input found |  | read | [repo](https://github.com/stoogs/guitchordi/tree/9b169345cd9b091849164945954dee2747af6304) |
| KickSide SideKick | no MIDI input found |  | read | [repo](https://github.com/kjs4discovery/kicksidesidekick/tree/9cca385faf3d6fad0841f3aab80645d1e98ddf37) |
| KRATER-KAT Vol. 01 — Day Shift | no MIDI input found |  | read | [repo](https://github.com/Julian071799/KRATER-KAT/tree/ce9a8d6400b2b4fd2b5476f1a6853f020f3b9eb7) |
| NIMB-101 | no MIDI input found |  | read | [repo](https://github.com/Tower0fSilence/NIMB-101/tree/1d01ac515215f214a48f06cda314737a47cc4cc5) |
| NOEL-1 | no MIDI input found |  | read | [repo](https://github.com/fabianv78/noel1/tree/06ab419f3de7239a17570a1a8db7e4bc0696e882) |
| NULL CHANNEL | no MIDI input found |  | read | [repo](https://github.com/hacha/nullchannel/tree/98300573f91b836db6daadb2d63cbea219fb9cc1) |
| OPLBend Tracker | no MIDI input found |  | read | [repo](https://github.com/AudrenThibault/OPLBend-Tracker/tree/03cc8afc61a2aa310797cde542b996c0c2579682) |
| PaperLagoon | no MIDI input found |  | read | [repo](https://github.com/hacha/paperlagoon/tree/9e7b56992b2a110f29cfc3e9e2efe5d31b63b670) |
| Playroom | no MIDI input found |  | line | [code](https://github.com/BrianGreenbaum/fm-1-playroom/blob/0578ef508d57cbb6323b3b656c9437a38436ba35/app/sound.c#L2295) |
| Plissken | no MIDI input found |  | read | [repo](https://github.com/dustekin/plissken/tree/e00d8992041d43b480a4ffab4d7ade393771f55b) |
| Porchlight | no MIDI input found |  | read | [repo](https://github.com/andreashxc/porchlight/tree/a81f4d57f9d33382554adda36eebad867e232201) |
| QUARTZ | no MIDI input found |  | read | [repo](https://github.com/F0nski/quartz/tree/b08e855815b7a6eb4f9191de21fdc39876d7cc04) |
| RAVE 93 | no MIDI input found |  | read | [repo](https://github.com/RossFader93/rave93/tree/ed961881296d30bf904f2f2ce4149b0c8004904b) |
| Redoutable | no MIDI input found |  | read | [repo](https://github.com/gtredlink/redoutable/tree/91492367c320c4c2902b690737c817396491a393) |
| Slow Drift | no MIDI input found |  | read | [repo](https://github.com/ctro/slow-drift/tree/cc45a9ab9fb727f72a95c784bfbce7664a6d7f3c) |
| Submerged | no MIDI input found |  | read | [repo](https://github.com/alb-bis/Submerged/tree/7ff780930bae6cc56e16b57d96ac02476c7e6121) |
| Sunset Driver | no MIDI input found |  | read | [repo](https://github.com/Judiction/FM-Sunset-Driver/tree/717b7071ddd9d785348d76826a41309a3ef4983d) |
| Tranquility Bass | no MIDI input found |  | read | [repo](https://github.com/smogdog/tranquilitybass/tree/944d8391cbebbbac32fe0897547ff0de041fc95e) |
| Vibe Zoo | no MIDI input found |  | read | [repo](https://github.com/hiddenforest-ent/vibe-zoo/tree/0d7022d5c835aadb6b6fa3e728b44d8ff2f15000) |
| VNL-1 | no MIDI input found |  | read | [repo](https://github.com/pianomansam/fm1-vnl/tree/27c3c44c38f2df426442aef10c0a14f95ce7c7f3) |
| WaveGraph FM1 | no MIDI input found |  | read | [repo](https://github.com/fm1-rust/wavegraph/tree/cb10445eba7ffa694c9a23124334147fc63ff2ff) |
| AGTDECK | not an instrument |  | read | [repo](https://github.com/kevinelliott/fm-1-agent-deck/tree/c107d203a8da47a10618397bc6d461bf805b3982) |
| AISLING FX-1 | not an instrument (reacts to notes) |  | line | [code](https://github.com/stephencummins/fx1-aisling/blob/f209bd04766c48ce48b8d9435bff64cdbb2635db/firmware/src/app/ui.c#L1662) |
| Atl-Atl: The Atltuner | not an instrument |  | read | [repo](https://github.com/jasonbot/atl-atl/tree/d29219c7c5c77e1ccbc39d36d97ce90edb475e4e) |
| BeatBoxed | not an instrument (reacts to notes) |  | line | [code](https://github.com/MadMooneyham/BeatBoxed/blob/18eab506f3fb9ade4f3eda4ed75145bf461bc9a4/firmware/fw/src/app/controller.c#L77) |
| Beiwagen | not an instrument |  | read | [repo](https://github.com/DPangerl/beiwagen/tree/d12750d4f7781da59390a85a1229139b32652db4) |
| Berlinan | not an instrument |  | line | [code](https://github.com/jiripisa/fm1-berlinan/blob/e05f2de15e0e5005bd74fc37271f93eae45f5fbe/app/runtime.c#L375) |
| BIG SCREEN BIRDS OF THE WORLD | not an instrument (reacts to notes) |  | line | [code](https://github.com/pfkellogg/fm1-birds/blob/51f0896a591b062fb5083c5462f3a78c0c1e36a6/app/app.c#L452) |
| BIG SCREEN DEEP LIGHT | not an instrument (reacts to notes) |  | line | [code](https://github.com/pfkellogg/fm1-deep-light/blob/b761072a87e2ab11b0b5a2e427f258e698b145ff/app/app.c#L403) |
| BIG SCREEN SFX | not an instrument (reacts to notes) |  | line | [code](https://github.com/pfkellogg/fm1-sfx/blob/eef48f6347f4e739885345dd3fd0624afa2fed35/app/app.c#L638) |
| cozy-fm1-games | not an instrument |  | read | [repo](https://github.com/gaskb/cozy-fm1-games/tree/f7f326966f8237bda3346766851509ffec0f9cc9) |
| CTL-1 | not an instrument (reacts to notes) |  | line | [code](https://github.com/charlesvestal/fm1-ctl/blob/57fac24b5c1c6f1d013f655cdc703e17ca0120f9/app/ui.c#L408) |
| DUB-BOX | not an instrument |  | read | [repo](https://github.com/altessproduction/DUB-BOX-FM1/tree/24b6e9978f0318e89a5f5b1f4dce3164eeba10b5) |
| DuBStatioN | not an instrument |  | read | [repo](https://github.com/altessproduction/DuB-StatioN-FM1/tree/88c65a3b721ded03e970bc448b5996e94f81d3fd) |
| Fernbedienung | not an instrument |  | read | [repo](https://github.com/DPangerl/fernbedienung/tree/d8388635ea29c394cb033acaca793eff526f16f4) |
| FM-1 Midi-Mania | not an instrument (reacts to notes) |  | script | [code](https://github.com/shan-sherif/fm-1-midi-mania/blob/6b2c168f61d3a272704946edca57674b66a45f00/firmware/src/midi_control.c#L399) |
| FM-1 ZX | not an instrument |  | read | [repo](https://github.com/okulik/fm1-zx/tree/964acf174f4ec1a7995785226f7e0cd35552f572) |
| FM-ARCAVE | not an instrument (reacts to notes) |  | line | [code](https://github.com/mystic-arcave/FM-Arcave/blob/599a099a891ca2502e97dc9b6fd0957bbafad44a/firmware/src/dinghy.c#L197) |
| FM-ATARI | not an instrument |  | read | [repo](https://github.com/saeen007/FM-ATARI/tree/d88d3fe73ea2b2a1ff1a1bcd6e7c1e498b584e92) |
| FM1 Audio Router | not an instrument |  | read | [repo](https://github.com/maxravedj/fm1-audio-router/tree/db71f370aa3b327e298b818855ba952dd3b9948f) |
| FM1 Foundation | not an instrument |  | read | [repo](https://github.com/BridgeTech-Agent-Lab/foundation/tree/fbacfbf88882e27f17225c557acc288650508d78) |
| FM1 Pocket Tutor | not an instrument (reacts to notes) |  | line | [code](https://github.com/wellingtonsaam/fm1-pocket-tutor/blob/297e1a8f2b5a7b76a13606d76fce4a09c5c0508c/firmware/src/dinghy.c#L171) |
| FM1 YOGA | not an instrument |  | read | [repo](https://github.com/michamilz/fm1-yoga/tree/fc85dab3bc261248f986a73a02a5a6637f4fbedd) |
| FM1-GTA Multiplayer | not an instrument |  | read | [repo](https://github.com/mlwilki/FM1_GTA_multiplayer/tree/b9de53715c67f82a4a1312ffbdd779069a8f3ab6) |
| FM1-Hero | not an instrument (reacts to notes) |  | line | [code](https://github.com/mlwilki/FM1-Hero/blob/5765b9654ac724cc5489d3964f6be10f71fcd2ce/src/main.c#L2050) |
| FM1_GTA | not an instrument |  | read | [repo](https://github.com/mlwilki/FM1_GTA/tree/4a5b480beb5acce1e6450e940211e92ad42a5b9a) |
| HUE-1 | not an instrument (reacts to notes) |  | line | [code](https://github.com/ghaliela/hue-1/blob/d0262bfa92bd24fec200a09face5c891c8b4f0b9/hue1/app.c#L2389) |
| Hungry Travis | not an instrument |  | read | [repo](https://github.com/adamcharleswilsonmusic-code/Hungry-Travis/tree/d32278e66409b63c6cd9d2b50cb7b1d0042073a8) |
| Kris Jangle | not an instrument (reacts to notes) |  | line | [code](https://github.com/doohinkus/kris-jangle/blob/4142c77c0bd08a5b47c566cb9101d44149e72c2c/kris-jangle/app.c#L2105) |
| Laboratory | not an instrument |  | read | [repo](https://github.com/BridgeTech-Agent-Lab/foundation-laboratory/tree/db846f6a714e270fea2a4fe262caea14cd80277d) |
| Little Guys | not an instrument (reacts to notes) |  | script | [code](https://github.com/theymightbe/little-guys/blob/a66e94609ddd3a88245bce7b13a7b2cf1b6f11ac/source/firmware/src/kit_midi.h#L85) |
| METRONOME | not an instrument |  | read | [repo](https://github.com/daviddwlee84/fm1-metronome/tree/fadfb68d370ace5f8aa537ec8bb2f136ca4c6b39) |
| MIDIMON | not an instrument |  | read | [repo](https://github.com/ignis32/midimonitor_fm1/tree/acde38e61c9678dfc7a1c3e73e1427e9874426d4) |
| Mighty Arcade | not an instrument |  | read | [repo](https://github.com/NickCulbertson/FM1-Mighty-Arcade/tree/128c34716706a474d660665fd63d2b65525de48e) |
| MIN-1 | not an instrument (reacts to notes) |  | line | [code](https://github.com/Reytian/fm1-min1/blob/85c26d3055c22e43c88c6605144e4cd9f1d03b9b/firmware/src/app/ui.c#L756) |
| MORPHEUS | not an instrument (reacts to notes) |  | line | [code](https://github.com/benbadio/morpheus-fm1/blob/945c40c299273903922e5da75f79b559f621d8c4/firmware/src/morpheus_app.c#L35) |
| MORSE | not an instrument (reacts to notes) |  | line | [code](https://github.com/daviddwlee84/fm1-morse/blob/8467a08295fcd6c3609e2483869f0e2908815866/app.c#L527) |
| Obscura Line | not an instrument |  | read | [repo](https://github.com/MammothCheese/obscuraline/tree/30956d488b8ed5e06073c58c70f380b7f06b8058) |
| PERILCROSSER | not an instrument (reacts to notes) |  | line | [code](https://github.com/PerilCrosser/perilcrosser-fm1/blob/6ee8c65827b611072677b8644d796edd1f922d0b/app/app.c#L989) |
| PETAL | not an instrument (reacts to notes) |  | line | [code](https://github.com/killerboof/petal-fm1/blob/99f7b429abcf1ca8b5bd2ff27a44e2178bf92c5a/app/ui.c#L400) |
| Phosphor FM | not an instrument (reacts to notes) |  | line | [code](https://github.com/PerplexOn/phosphor-fm/blob/1c79f424407fa1cb2dba88acf5ddc3c06e295727/app/pf_core.c#L366) |
| Quietude | not an instrument |  | read | [repo](https://github.com/tongatron/quietude/tree/a756b656091fd76c2c8e32be5f317647509b407a) |
| Radio To Drone | not an instrument |  | read | [repo](https://github.com/MatiasBrunacci/radio-to-drone/tree/fc9bd7373bb930239cd97f574367afdf6f645fb4) |
| RAMBEAVER | not an instrument |  | read | [repo](https://github.com/adamcharleswilsonmusic-code/RAMBEAVER/tree/7968694463475be1495727f8acfafa4776518bbd) |
| RoboSeq | not an instrument |  | read | [repo](https://github.com/joakimskurk/fm1roboseq/tree/e6554c294fff547e0097fd4e303ee77b29a8fd5a) |
| SENPAI PLAYER | not an instrument |  | read | [repo](https://github.com/kosshii01/senpai-player/tree/4e428968aed4be270280b5ebad5520416ba8de8f) |
| SiDJ | not an instrument (reacts to notes) |  | line | [code](https://github.com/thomasj/fm1-sidj/blob/95d1fb661991894e30be35954347e7c95c33f235/firmware/src/app/ui.c#L472) |
| Somewhere Else | not an instrument (reacts to notes) |  | line | [code](https://github.com/MammothCheese/somewhereelse/blob/3d023b5f49b37a888e7d741b6212e72980f8ed44/firmware/src/somewhere.c#L4679) |
| SUM-1 | not an instrument |  | read | [repo](https://github.com/grownseed/sum-1/tree/aedd44a20c9fc34e450f16050462b7f8d385c3a9) |
| Tangram | not an instrument |  | line | [code](https://github.com/Mr-Roboto/fm1-tangram/blob/6e43b38491857064a0f717d1b65e62cbf5ccd4d9/app/runtime.c#L589) |
| Tessera MIDI | not an instrument (reacts to notes) |  | script | [code](https://github.com/Rastapopolix/tessera/blob/41a1a42ade56bf9b97537057ebcf120fea201d8c/firmware/src/midi_control.c#L517) |
| Tether | not an instrument |  | line | [code](https://github.com/utopick/fm1-pocket/blob/70dde7fde2e4567808fb1f4e4a4aecbed6b9f5c4/pocket/firmware/firmware/src/tether.c#L532) |
| Tiny Waves | not an instrument (reacts to notes) |  | line | [code](https://github.com/du-song/fm1-tinywaves/blob/12c73434b79072334cab62eab8f3212d80143d29/src/rfm1.c#L38) |
| Trombone Trainer | not an instrument |  | read | [repo](https://github.com/Phantazometha/trombone_trainer/tree/52e069cdc341b1d79ba879b50ec5ea18bfe3a4a8) |
| Trumpagotchi | not an instrument (reacts to notes) |  | read | [code](https://github.com/adamcharleswilsonmusic-code/Trumpagotchi/blob/8d1dc5a7293656b8c49ea051367481f11206d378/firmware/src/app/ui.c#L398) |
| VaveHero | not an instrument (reacts to notes) |  | read | [code](https://github.com/joakimskurk/fm1vavehero/blob/6117c3f51136e8839b4aa4fa4ae884ead8a02de7/firmware/src/vavehero.c#L242) |
| VIBE FM Link | not an instrument |  | read | [repo](https://github.com/zvenson/vibe-link/tree/4adc7e9e7d020ff51ab8a37b6409f073976ed735) |
| VizardFM | not an instrument (reacts to notes) |  | line | [code](https://github.com/grownseed/vizardfm/blob/4d4cbe40343110100173ff4d4361210d44eca91e/src/usb/usb_host_fm1.c#L83) |
| ZX/FM | not an instrument |  | read | [repo](https://github.com/hitosu/zxfm/tree/4c897d1f7f78ece76012be22661fe486dfe2e932) |
| MUCKE FM | source unavailable |  | read | [repo](https://github.com/marcvannuffel/MuckeFM/tree/32f54b40cbbec0111e905f2c9a4b03173c8b303d) |
| Walzwerk | source unavailable |  | read | [repo](https://github.com/hacha/walzwerk/tree/a0bc6124493323cd068679a8930dbde01236f54c) |
| πToresQ | source unavailable |  | read | [repo](https://github.com/timomacquis/piToresQ-FM1-Public/tree/1b1acb36c93abb9302607b2441f61ac369e3c79e) |

Firmware list, versions and dates: The Firmware Hub, <https://thefirmwarehub.com>, CC BY 4.0.
