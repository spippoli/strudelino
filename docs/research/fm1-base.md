# What fm1-base really offers

Research for [issue #2](https://github.com/spippoli/strudelino/issues/2), 2026-12-19. Read from source only: nothing was built, run or sent to an FM-1.

Labels on claims:

- **[source]**: what the code does at the commit below.
- **[docs claim]**: what a README, document or code comment says, including measurements its authors report. Not checked.
- **[measured elsewhere, where]**: measured on the user's FM-1, but with other firmware.
- **[inference]**: our calculation or conclusion from the above.
- **[to be measured]**: not known.

| Short name | Repository | Commit |
|---|---|---|
| (none) | [charlesvestal/fm1-base](https://github.com/charlesvestal/fm1-base/tree/3a1320992d02fc030cc195558d0dfad0368e1085) | `3a13209` (2026-12-19) |
| `bsp/` | [hugelton/felucca-bsp](https://github.com/hugelton/felucca-bsp/tree/033f8279df35af942973964fae01872be12759a1), the submodule of that commit | `033f827` |
| `ctl/` | [charlesvestal/fm1-ctl](https://github.com/charlesvestal/fm1-ctl/tree/57fac24b5c1c6f1d013f655cdc703e17ca0120f9) | `57fac24` (its fm1-base is `d5d27c6`, 150 commits older) |

## Summary

**fm1-base covers everything below our sound, and leaves most of the chip to us. It cannot run an app from RAM, and its SysEx input depends on our drawing code.**

- **Room**: 464 KB of RAM and a 581 KB app slot (up to 897 KB). The template without Bluetooth takes about 27 KB of RAM, 68 KB of buffer pool and 77 KB of flash.
- **CPU**: 360 MHz, single-precision hardware float, no double. How many voices that buys is unknown.
- **Fixed-point hazard**: inlined 32×32→64-bit multiplies next to 16-bit loads are reported to corrupt registers. Prefer float.
- **Second core**: usable through a small API, but some units misread memory on it. Treat it as a bonus.
- **Sound**: about 44,117.6 Hz, stereo, 24-bit. The default block is 256 frames. By calculation a note starts 1 to 2 blocks after it arrives: 6 to 12 ms at 256 frames, 3 to 6 ms at 128.
- **USB MIDI**: notes and CCs reach the audio code without passing through the main loop, so drawing cannot delay them. **SysEx is taken one frame per main-loop pass, so drawing does delay it. A full SysEx queue also blocks the notes behind it.**
- **USB audio to the computer**: on by default, class-compliant, 44.1 kHz stereo 16-bit; 24-bit and more channels are options.
- **RAM-only runs**: not supported. The "RAM-only first" rule needs our own linker script and a reduced app, or an exception.
- **Both flash chips**: accepted. The user's `0xB36014` unit also gets its own screen setup.
- **Licence**: compatible with GPL-3.0-or-later, **if we turn off Bluetooth**. The template turns it on, and it links closed libraries.

## CPU

- The start sets the stock 360 MHz clock, whichever bootloader ran. [source: `device/main_fm1.c:1531`] 396 MHz is an option, described as beyond the maker's rating for mass production. [docs claim: `docs/SECOND-CORE.md:138-140`]
- The FPU is single precision only. The build fails if a `double` routine is linked. [source: `tools/build.py:487,1835-1842`] There is no maths library: `include/fastmath.h` has float approximations for sine, exp2, log and similar. [source: `include/fastmath.h:5-18`]
- App code builds at `-Os`. Files listed as `o2` in `fm1.toml` build at `-O2`. [source: `tools/build.py:34-35,483,1528`]
- **Inlined 64-bit multiplies among 16-bit loads crashed a decoder within a minute; moving the multiply to a `noinline` function fixed it, at about 50% of the decoder's speed.** Which instruction pairs fail is not known, and float code never showed it. [docs claim: `bsp/docs/CPU.md:3-33`] The build prints a note for suspect functions. [docs claim: `tools/build.py:48-49`] This is the usual shape of Q31 maths on 16-bit tables. [inference]
- Code and constants run from flash through a cache. Hot functions can go to RAM with `PLAT_RAM_CODE`, within 32 KB in the default layout. [source: `device/app.ld:17-19`, `include/plat.h:27-45`]

**Time per block** is the block's length: 5.8 ms at 256 frames, 2.9 ms at 128. Out of it come:

- the 10 kHz input scan, about 7.5% of the core; a slower `input_hz` reduces it [docs claim: `tools/build.py:299-323`]
- USB work and USB audio [cost to be measured]
- whatever the screen needs: the render interrupts the main loop, so a heavy render slows the interface [source: `device/main_fm1.c:173-225,1660-1819`]

The platform measures the load itself: `plat_cpu_pct()` is the render's smoothed share of the block, and `plat_xruns()` counts late blocks. `APP_OVERLOAD` is called above 90%, to shed voices. [source: `device/main_fm1.c:140-153,221-222`]

The only voice count found is CTL-1's: 24 General MIDI sample-playback voices at about 60% CPU, rendered at 22.05 kHz. [docs claim: `ctl/app/dsp/gm.h:13`] It says little about ours.

### Second core

- `cpu2 = true` adds a worker that takes one job at a time from the render. A job must finish within 8 ms. It can start only in `app_init`. [source: `device/cpu2.c:14-36`; docs claim: `docs/SECOND-CORE.md:24-37,72`]
- **"Some FM-1 units misread memory on the second core."** By default a failure restarts the FM-1. With `cpu2_fallback = true` it carries on with one core. [docs claim: `docs/SECOND-CORE.md:102-112`]
- Maturity is disputed between documents. fm1-base says the LOOM-8 firmware renders half its voices this way (`docs/SECOND-CORE.md:3-7`). felucca-bsp calls it beta and says this version of the file "has not run on a device yet" (`bsp/docs/EXPERIMENTAL.md:11-22`). [docs claims] CTL-1 does not enable it. [source: `ctl/app/fm1.toml`]
- With the fallback, polyphony must still hold on one core. [inference]
- Whether the user's unit is one that misreads: [to be measured].

## RAM and flash

| | Size | Template without Bluetooth |
|---|---|---|
| `.data` + `.bss` | 96 KB | 27 KB |
| Pool (big buffers) | 336 KB | 68 KB |
| Code in RAM | 32 KB | not stated |
| App slot in flash | 581,564 B | 77 KB |

Sizes: [source: `device/app.ld:17-21`, `tools/fm1pkg_make.py:37`]. Template use: [docs claim: `README.md:210-218`].

- The three RAM regions add up to 464 KB, the figure in `CLAUDE.md`. `ram_layout = "packed"` merges them into one budget. The build keeps 8 KB spare. [source: `device/app_packed.ld:24-28`; docs claim: `README.md:211-213`]
- Most of the template's pool is probably the drawing canvas, 240×144 pixels or 69,120 bytes by default. `APP_CANVAS_PX` makes it smaller. [source: `device/gfx.c:18-21`; inference]
- Stacks are outside this budget. [source: `device/app.ld:59-60`]
- `app_end` can grow the slot to 896,956 bytes, at the cost of saved data. [docs claim: `README.md:255-269`; calculated from its formula]
- Saved objects hold up to 3,840 bytes each, in two copies with a checksum. [source: `include/plat.h:837-848`] **By default a save silences the sound while a flash sector is erased.** [source: `device/unity.c:408-422`] The erase is 17 ms by one measurement. [docs claim: `bsp/docs/EXPERIMENTAL.md:35-37`] Do not save while playing.

## Sound and latency

- The output clock is 24 MHz / 544 = 44,117.647 Hz, not exactly 44,100. No other rate is offered. [source: `bsp/boards/fm1/fm1_audio.h:4-10`] Tuning against 44,100 is 0.7 cents sharp. [inference]
- `app_render` fills stereo frames of signed 24-bit values in 32-bit integers, from the audio interrupt. [source: `device/main_fm1.c:116`, `bsp/boards/fm1/fm1_audio.h:5-6`]
- `APP_BLOCK` sets the block, 256 by default. [source: `include/fm1b_config.h:30-32`] Every app in the fm1-base repository and CTL-1 uses 256. The USB code has a branch for 128 and below, and its host tests compile with 128. [source: `bsp/chip/usb.c:369-375`, `bsp/tests/sysex_queue_test.c:66`] **We found no statement that fm1-base has run at 128 on a device.** Felucca, a different firmware, runs a 2.9 ms block on the user's unit. [measured elsewhere, Felucca 1.8.5, fm-strudel `research/fm1-midi-limits`]
- With USB audio on, the block must stay below 306 frames, or the build fails. [source: `bsp/chip/usb.c:363,371,461`; calculated]

**From a USB MIDI message to sound** [inference from the source, not a measurement]:

| Step | 256 frames | 128 frames |
|---|---|---|
| Message waits for the 2 kHz USB poll | 0 to 0.5 ms | same |
| Waits for the next render | 0 to 5.8 ms | 0 to 2.9 ms |
| Rendered block waits for its turn to play | 5.8 ms | 2.9 ms |
| **Total inside the FM-1, before the codec** | **about 6 to 12 ms** | **about 3 to 6 ms** |

Source for the steps: `device/main_fm1.c:217-222,304-336`. Browser, USB host and codec delays come on top: [to be measured].

- Notes handled at the start of a block are quantised to it, which is jitter. `midi_stamp = true` stamps each message to within 0.05 ms of arrival, so an app can place it inside the block for a steady delay. [docs claim: `include/plat.h:131-135`]
- `audio_ahead = true` tolerates an occasional slow render, for one more block of latency. Off by default. [docs claim: `tools/build.py:292-296`]

## USB MIDI

The FM-1 is a full-speed USB device. [source: `bsp/chip/usb.c:6`] MIDI uses one endpoint each way, with 64-byte packets of up to 16 events.

### Notes and CC in

1. A timer interrupt polls USB at 2 kHz and takes at most one packet per poll. **It does not poll while a block is rendering**; it catches up at the first tick after. [source: `device/main_fm1.c:304-336`, `bsp/chip/usb.c:4194-4197`]
2. Events go into a 64-slot queue, shared with the TRS jack. [source: `bsp/chip/usb.c:771-776`]
3. The app empties it with `plat_midi_in`. The template does so inside `app_render`, so **the screen plays no part**. [source: `template/app.c:45-70`]
4. **When the queue is nearly full, the packet is refused and the computer has to wait. Nothing is lost on the FM-1's side.** [source: `bsp/chip/usb.c:2254-2275`]

Ceiling, if the app empties the queue once per block: 48 events per block, so about 8,000 events/s at 256 frames and 16,000 at 128. A heavy render lowers it, because it leaves fewer polls. [inference; to be measured] An exact value by NRPN costs three or four events.

Only channel messages, clock, start, continue and stop reach the app. Other system messages from USB are dropped. [source: `bsp/chip/usb.c:2238-2251`]

### SysEx in

- Frames gather in a 648-byte queue, separate from notes. A longer frame (over 646 bytes between F0 and F7) is dropped. [source: `bsp/chip/usb.c:734-742,2188-2194`]
- **The main loop takes one frame per pass**, and `app_sysex` runs there. [source: `device/main_fm1.c:1722-1749`] The same pass calls `app_frame` up to about 60 times a second. [source: `device/main_fm1.c:1810-1818`] So a slow frame, a save or a heavy render delays SysEx by as long as it lasts.
- **When the queue has no room, the whole endpoint is refused, notes included, until the main loop takes a frame.** [source: `bsp/chip/usb.c:2257-2271`] The same effect was seen on Felucca: a note behind 100 writes was over 3 s late. [measured elsewhere, Felucca 1.8.5, fm-strudel `research/fm1-midi-limits`]
- `APP_SYSEX_BYTE` passes each byte to the app in the USB interrupt, so content can be used without waiting for the screen. [source: `bsp/chip/usb.c:2174-2178`] The frame still goes into the queue and still needs the main loop, so it does not remove the blocking. [source: `bsp/chip/usb.c:2189-2209`; inference]
- fm1-base does not force a redraw per SysEx message, which was Felucca's bottleneck. With that redraw removed, Felucca went from 11 to 611 writes/s. [measured elsewhere, fm-strudel `prototype/felucca-fast-params`] fm1-base's own rate: [to be measured].
- Avoid command numbers the platform owns: `F0 7D…` readouts and, in the update framing, `0x11`, `0x30`, `0x41-0x44`, `0x50-0x54`, `0x60-0x6F`. [source: `include/plat.h:747-752`, `device/main_fm1.c:1728-1742`]

### Out, towards the computer

- `plat_midi_send` queues 64 events, sent at the next poll. When the queue is full, the new event is dropped without a word; `plat_midi_out_room` tells first. [source: `bsp/chip/usb.c:816-832`, `device/plat_fm1.c:586-593`]
- SysEx goes before notes. If nobody reads for 50 ms, waiting notes and CCs are thrown away, so a page that connects later gets no stale burst. [source: `bsp/chip/usb.c:2409-2468,2472-2490`]
- `plat_sysex_send` can wait up to 200 ms for room. It belongs in the main loop only. [source: `bsp/chip/usb.c:2353-2383`, `include/plat.h:671-679`]
- `plat_usb_session` changes at each new connection and `plat_usb_alive` tells whether the computer is there. Both help with reconnection. [source: `include/plat.h:693-697`]
- The USB maker and product names are ours to set. The vendor and product ID `1209:0001` is shared by all these firmwares, so the Library should recognise the Device by name and by a protocol reply. [source: `bsp/chip/usb.c:14`, `template/fm1.toml:4-5`; inference]

## Screen

- Drawing uses a small canvas, not a full framebuffer. Each transfer runs by DMA, but the next screen access waits for it, in the main loop. [source: `device/gfx.c:4`, `device/lcd.c:4-8,51-61`]
- Time to send a full 240×240 screen, without drawing it: about 21 ms at the default clock, taking its stated 44 MHz effective rate, and about 77 ms at 12 MHz. [inference from `device/lcd.c:11-13`]
- **`lcd_slow_newer = true` selects 12 MHz for FM-1s with the `0xB36014` flash, for panels that show noise at the fast clock.** The default is fast. [source: `device/lcd.c:17-27`, `device/main_fm1.c:1533-1538`] The user's unit is of this type. Whether its panel is clean at the fast clock: [to be measured].
- Felucca's 87 ms redraw on that unit is consistent with the 12 MHz clock this file attributes to Felucca. [measured elsewhere, fm-strudel; inference] So 87 ms is not a limit of fm1-base.
- Redraw small areas and keep each pass short. This is the only protection SysEx has. [inference]

## USB audio towards the computer

- On by default: USB Audio Class 1, 44.1 kHz, stereo, 16-bit, asynchronous, so the computer follows the FM-1's clock. 48 kHz is not available. [source: `device/unity.c:186-205`, `bsp/chip/usb.c:332-336,1035-1062`]
- It carries the app's output only, never the computer's own playback. [source: `device/uac_mix.h:3-9`]
- **MASTER affects the recording by default.** `plat_usb_audio_full(1)` records at full level and leaves MASTER to the speaker. [source: `include/plat.h:758-760`]
- Options: 24-bit with the app's own channels (2 or 4), 16-bit with 8, or the master plus up to 8 app channels. Useful for one channel pair per Part. [docs claim: `tools/build.py:95-97,110-112`]
- **A render above about 40% of the block causes crackles in the recording**, though not in the FM-1's own output. They mostly stop after the first seconds. `FM1B_UAC_DEEP 1` avoids them for 5.8 ms more recording delay. [docs claim: `bsp/chip/usb.c:337-343`] It is a C define, not an `fm1.toml` setting. [source: `device/unity.c:232-236`]
- The other direction, computer to FM-1, is also on by default. Both rings together take 16 KB of RAM; `usb_audio_out = false` removes that half. [docs claim: `tools/build.py:92-94`]
- "No lost frame" on one FM-1. [docs claim: `device/unity.c:18-19`] Behaviour on the user's computer: [to be measured].

## Simulator and browser emulator

Both run the real app code: interface, engine and saved state. The emulator is the simulator compiled to WebAssembly. [source: `host/plat_host.c:3-6`, `web/emu/emu_web.c:3-9`]

**They can show**: the sound as a WAV file, at the same sample values if the code avoids `double` and fused multiply-add, which the builds arrange [docs claim: `tools/build.py:484-487`]; the screen as PNG; lights; scripted keys, knobs, MIDI and SysEx both ways; saving and restarting; USB audio recordings. [source: `host/plat_host.c:10-149`]

**They cannot show**:

- **CPU load or dropouts**: `plat_cpu_pct` is the host's speed and `plat_xruns` is always 0 [source: `host/plat_host.c:1830,1846,3146-3148`]
- real USB timing, queue limits under load, or latency; interrupts and the main loop run in turn, a millisecond at a time [source: `host/plat_host.c:3030-3062`; inference]
- the second core, whose jobs run one after the other [docs claim: `docs/SECOND-CORE.md:142-146`]
- flash cache misses, the multiply fault, the panel, the codec or analogue noise [inference]

**A useful find for the Library**: the emulator's `midi` part connects the emulated FM-1 to the browser's Web MIDI ports, SysEx included. [source: `web/emu/parts/midi.js:3-9`] With a virtual MIDI cable it could stand in for the Device with strudel.cc. [inference; not tried] The `port` part does the same without a cable, but only for pages on the same site. [source: `web/emu/parts/port.js:4-10`]

## Running from RAM, installing and leaving

### From RAM

- **fm1-base has no RAM-run target.** Apps are linked to run from flash at `0x02000120`, and their RAM starts at `0x01C00000`. [source: `device/app.ld:17-21`] A comment says the space once kept for RAM-run debugging was given away. [docs claim: `device/app.ld:7-8`] `tools/ram_run.py` is unrelated: it checks where functions are linked.
- `m-flasher run-ram` accepts only images inside `0x01C20000..0x01C7FD80`. [measured elsewhere, fm-sid `CLAUDE.md`] An fm1-base image does not fit that. [inference]
- RAM programs built directly on felucca-bsp do run on the user's unit, with sound, screen and keys. They use one region of 272 KB for code and data together. [measured elsewhere, fm-sid `ramtest/`]
- So RAM-only tests are possible for an engine or a CPU benchmark on felucca-bsp. The complete fm1-base app needs either an install or a port of its linker script and start-up code. [inference]
- A benchmark run from RAM has no flash cache misses, so it will look better than the installed firmware. [inference]

### Installing

- The FM-1 receives the update over USB MIDI from a web page or a Python tool. The running firmware checks the package, stages the package's own update loader, waits for the host's "success", then restarts into that loader, which writes the app. If checking fails, nothing is committed. [source: `bsp/chip/ota.c:15-21,383-491`]
- A package without an update loader is refused by the running firmware. [source: `bsp/chip/ota.c:392-393`] The build always makes one and puts it in the package. [source: `tools/build.py:968-1001`, `tools/fm1pkg_make.py:8-14`]
- The loader does not write the boot area. [source: `bsp/loader/loader.c:22-29`]
- Coming from M-VAVE's "FM1 Open" firmware, the stock firmware must go back first. [source: `web/fm1ota.js:491`]

### Leaving and recovering

- The running firmware accepts other authors' packages too, if they are well formed and their boot area is valid for an FM-1. [source: `bsp/chip/ota.c:394-411`] The installer page has a "Back to the stock firmware" section. [source: `web/installer.html:213-221`]
- Two failed starts bring up a safe mode with USB on. Failures there lead to the chip's update mode. A start counts as failed until 30 s have passed. [source: `device/bootguard.h:11-30`, `device/main_fm1.c:1408-1478,1679-1682`]
- Holding REC at power-on enters update mode, if the firmware gets that far. The message `F0 22 24 35 7D F7` does it over USB. [source: `device/main_fm1.c:1646-1650,1807-1809`]
- **OCT- and OCT+ do not enter download mode here, unlike on Felucca.** Held at power-on, they start the panel calibration. We found no while-running combination. [source: `device/main_fm1.c:1644-1645`] The user's unit has m-bootloader, which also answers to REC. [measured elsewhere, fm-sid `CLAUDE.md`]
- None of this replaces the full backup. Saved data of the previous firmware may be overwritten, and the web installer warns of it. [source: `web/installer.html:214`]
- Installing and leaving on the user's unit: [to be measured].

## Both flash chips

- `0x856014` and `0xB36014` are both accepted. Any other chip gets no saving and no updates from the firmware. [source: `device/fm1_flash_ok.h:5-22`, `device/main_fm1.c:1533-1534,1796`]
- The default panel setup is M-VAVE's own, which the newer FM-1s need for correct colours. [docs claim: `device/lcd.c:140-147`]
- Do not use the raw data window around `0xE8000`: an [open issue](https://github.com/charlesvestal/fm1-base/issues/14) says it covers the stock radio calibration.

## Licence obligations

- fm1-base and felucca-bsp are MPL-2.0 per file, without the notice that would forbid mixing with the GPL. A GPL-3.0-or-later firmware may use them. [docs claim: `LICENSING.md:3-16`] Changes to their files must be published under MPL-2.0.
- **Set `ble = false`.** The template has `ble = true`, which links JieLi's binary Bluetooth libraries. fm1-base says a GPL firmware cannot do that without an extra permission. [source: `template/fm1.toml:8-9`; docs claim: `LICENSING.md:12-16`] Bluetooth is out of scope anyway.
- Keep `link` off: it makes the whole firmware GPL-3.0-only. It is off by default. [docs claim: `LICENSING.md:18-22`]
- Every package contains three JieLi SDK files under Apache-2.0: ship that licence text. [docs claim: `bsp/LICENSING.md`, section "Tools"] The fonts are under SIL OFL 1.1. [docs claim: `LICENSING.md:117-120`]
- No Felucca GPL code comes in through fm1-base: its owners relicensed what is used, and a fork of Felucca is a different case. [docs claim: `LICENSING.md:26-32,76-78`]
- The build writes `firmware.json` for firmware hubs. The Hub's rules in our `CLAUDE.md` ask for `fmhub.json`. We found no `fmhub.json` in fm1-base. [source: `docs/FIRMWARE-JSON.md`, repository search]

This is a reading of the projects' own statements, not legal advice.

## Maturity

Beta: the README expects `plat.h` and `fm1.toml` to change before 1.0. [docs claim: `README.md:10-13`] There are no version tags, so pin a commit. [source: `git tag`] The host tests run on each push. [source: `.github/workflows/host-tests.yml`] Changes are daily, and CTL-1 ships on a commit 150 behind, so the commit read here has no known release behind it. [source: git history; inference]

## What remains to be measured

On the user's FM-1, each install needing the user's go-ahead and a backup:

1. The template without Bluetooth installs, starts and can be left again, on the `0xB36014` chip.
2. The panel is clean at the fast clock. If not, use `lcd_slow_newer`.
3. 128-frame blocks run without dropouts, with USB audio on.
4. CPU cost of one voice and of the platform when idle, from flash, with USB MIDI and USB audio active.
5. Delay and jitter from a browser MIDI message to sound, at 256 and 128 frames, with and without `midi_stamp`.
6. CC and NRPN rate without loss, at low and high render load.
7. SysEx rate and round trip while the screen redraws, and the delay of a note sent behind a burst.
8. USB recording with renders above 40%, with and without `FM1B_UAC_DEEP`.
9. Whether the second core misreads memory on this unit.

Not established, and not answerable from these sources: the codec's delay and noise, how many FM-1s have an unreliable second core, and whether anyone has shipped fm1-base at 128 frames.
