# SPDX-License-Identifier: GPL-3.0-or-later
"""Are all our frames read in the FM-1's USB interrupt, and none in the platform's SysEx queue? Run it again after any
update of fm1-base: its keep_from_platform() in firmware/link.c relies on a private variable of fm1-base's USB code.

    uv run --with mido --with python-rtmidi python bench/frames.py [--frames 10000] [--rate 100] [--notes 3]

It takes the session as the Library does, answers the Device's questions, and sends numbered bundles of short, quiet
notes 200 ms ahead, at RATE frames a second (the Library's limit is 100). Then it compares the Device's counters with
the ones it had at the start: damaged, lost, late, too late, full, refused and queued must not have grown. Keep
Strudel's tab closed meanwhile: a page takes the session back. Exit code 0: all read. 1: something grew. 2: no FM-1.
"""
import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "firmware" / "tests"))
import mido  # noqa: E402
from protocol import answer, bundle, goodbye, hello, note, read  # noqa: E402

PORT = "Strudelino FM-1"
SESSION = 5466                           # any number but 0; this one is easy to tell from a page's in a trace
TICKS_PER_S = 4000                       # Device time: ticks of 0.25 ms (protocol.md, section 3)
# what a frame lost, damaged or late on its way shows in; skipped, dropped voices and late blocks are not about frames
MUST_STAY = ["damaged", "lost", "late", "too late", "full", "refused", "queued"]


class Device:
    def __init__(self):
        outs = [n for n in mido.get_output_names() if PORT in n]
        ins = [n for n in mido.get_input_names() if PORT in n]
        if not outs or not ins:
            print(f"no {PORT} among the MIDI ports: {mido.get_output_names()}")
            sys.exit(2)
        self.out, self.inp = mido.open_output(outs[0]), mido.open_input(ins[0])
        for _ in self.inp.iter_pending():
            pass                                   # questions left from before
        self.time = None                           # (Device ticks, our monotonic seconds) at the last question
        self.status = []
        self.welcome = None

    def send(self, frame):
        self.out.send(mido.Message("sysex", data=list(frame[1:-1])))

    def poll(self):
        """Reads what arrived: answers questions at once, keeps statuses and the Device's time."""
        for m in self.inp.iter_pending():
            if m.type != "sysex" or bytes(m.data[:2]) != b"\x7d\x55":
                continue
            arrived = time.monotonic()
            f = read(bytes([0xF0, *m.data, 0xF7]))
            if f.get("type") in ("welcome", "question"):
                self.time = (f["time"], arrived)
            if f.get("type") == "question" and f["session"] == SESSION:
                self.send(answer(SESSION, f["question"], 0))
            elif f.get("type") == "status" and f["session"] == SESSION:
                self.status.append(f)
            elif f.get("type") == "welcome":
                self.welcome = f

    def ticks(self, ahead_s):
        """The Device time ahead_s from now."""
        t, at = self.time
        return t + round((time.monotonic() - at + ahead_s) * TICKS_PER_S)

    def wait(self, s):
        end = time.monotonic() + s
        while time.monotonic() < end:
            self.poll()
            time.sleep(0.002)


def main():
    a = argparse.ArgumentParser(description="Checks that every frame of ours is read in the FM-1's USB interrupt.")
    a.add_argument("--frames", type=int, default=10000)
    a.add_argument("--rate", type=float, default=100, help="frames a second")
    a.add_argument("--notes", type=int, default=3, help="notes in each bundle")
    o = a.parse_args()

    if o.rate * o.notes * 0.2 > 64:
        print(f"note: about {o.rate * o.notes * 0.2:.0f} notes will wait, past the 64 places: some count as full")
    d = Device()
    d.send(hello(0, 1, SESSION))
    d.wait(1.5)
    if not d.welcome or d.welcome["session"] != SESSION or not d.status:
        print(f"no session: welcome {d.welcome}, status {d.status[:1]}")
        return 1
    w = d.welcome
    print(f"protocol {w['major']}.{w['minor']}, firmware {'.'.join(map(str, w['firmware']))}, cores {d.status[-1]['cores']}")
    if "queued" not in d.status[-1]["counters"]:
        print("this firmware has no queued counter: build and install the current one")
        return 1
    start = d.status[-1]["counters"]

    size, began = 0, time.monotonic()
    for seq in range(o.frames):
        due = began + seq / o.rate
        while time.monotonic() < due:
            d.poll()
            time.sleep(0.0005)
        at = d.ticks(0.2)
        f = bundle(SESSION, seq, *[note(at + k * 8, 93 + k, 0.01, 0.1) for k in range(o.notes)])
        size = len(f)
        d.send(f)
        if seq and seq % max(1, round(o.rate * 10)) == 0:
            print(f"  {seq} sent")
    took = time.monotonic() - began
    d.wait(2.0)                                    # a status comes when a counter changes, at most twice a second
    d.send(goodbye(SESSION))
    if time.monotonic() - d.time[1] > 1.5:        # no status is no change, if the Device still asks every second
        print("the Device stopped asking: its counters are not known")
        return 1
    end = d.status[-1]["counters"]
    grown = {k: (end[k] - start[k]) % 16384 for k in end}
    print(f"{o.frames} frames of {size} bytes in {took:.1f} s ({o.frames / took:.0f} a second)")
    print("counted meanwhile: " + ", ".join(f"{k} {v}" for k, v in grown.items()))
    bad = {k: grown[k] for k in MUST_STAY if grown[k]}
    print("FAIL: " + ", ".join(f"{k} {v}" for k, v in bad.items()) if bad else "ok: every frame read in the interrupt")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
