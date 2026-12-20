# Prototype: how far apart are the Device and Strudel's own sound?

Throwaway code for [Measure the delay between the Device and Strudel's own sound](https://github.com/spippoli/strudelino/issues/34). A pattern on
the live strudel.cc plays a click in the browser and, a third of a second later, a closed hat on the FM-1 at the time Strudel gives
to outside synths. The laptop's microphone records the laptop's speakers and the FM-1's speaker together.

**Run on the user's FM-1 on 2026-12-20**, with the benchmark of `prototype/effects-cost` (`FM-1_9900`) already installed. Nothing was
written to flash. That app plays notes on arrival, not by time stamp: the results below say so.

| Case | Device against browser, settled | First 10 s |
|---|---|---|
| Laptop speakers, 6 fresh Chrome sessions | -1.2 to +1.3 ms | -7.4 to +4.9 ms |
| One session of 4 minutes | within 2 ms, but for one 10 s stretch at -5.8 | -8.9 ms, settled after 20 s |
| Another program asking for short buffers, 3 sessions | +1.1 to +1.5 ms | +0.5 to +1.0 ms |
| Heavy pattern, 2 sessions | medians +0.5 and +0.7 ms, recordings noisy | +1.1 and +3.1 ms |
| Browser playing through the FM-1 as a USB sound card, 3 sessions | medians -28, -29, -36 ms | -23 to -45 ms |

Minus: the Device is heard first. "Settled" is the mean of the last 10 whole seconds analysed. A note played by time stamp is
heard 3.2 to 3.8 ms earlier than on arrival (`timed.py`, on the recordings of `prototype/usb-protocol`).

```sh
export CLAUDE_JOB_DIR=$(mktemp -d); mkdir $CLAUDE_JOB_DIR/tmp            # for Chrome's temporary profile
node bench.mjs OUT speaker --sessions 6 --secs 40                        # FM-1 beside the laptop, MASTER at half
node bench.mjs OUT heavy --secs 40 --heavy
node bench.mjs OUT throughfm1 --secs 40 --sink <PulseAudio sink of the FM-1>
pacat -p --latency-msec=3 --format=s16le --rate=48000 --channels=2 /dev/zero & node bench.mjs OUT shortbuf --secs 40
uv run --with numpy --with scipy python analyse.py OUT
uv run --with numpy python timed.py DIR                                  # DIR/run2, DIR/run3: clicks-*.wav of the USB protocol test
```

`cdp.mjs` comes from `prototype/usb-protocol`, unchanged. Recordings are of a room, so they are not published. GPL-3.0-or-later.
