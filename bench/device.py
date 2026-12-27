# SPDX-License-Identifier: GPL-3.0-or-later
"""An FM-1 running Strudelino, on USB, for the scripts of bench/: or the simulator (`make simulator` in firmware/), to try a
script without one. Both read our frames, fm1-base's development readout (firmware/late.c) and the switches of the package that
`make package-bench` builds (firmware/bench.c)."""
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

FIRMWARE = Path(__file__).resolve().parents[1] / "firmware"
sys.path.insert(0, str(FIRMWARE / "tests"))
from protocol import answer, BUTTONS, bundle, ENCODERS, goodbye, hello, read, read_plain  # noqa: E402

PORT = "Strudelino FM-1"
SESSION = 5466                           # any number but 0; this one is easy to tell from a page's in a trace
TICKS_PER_S = 4000                       # Device time: ticks of 0.25 ms (protocol.md, section 3)
COSTS = re.findall(r"^    X\((\w+), (\d+), (MEASURED|ESTIMATED)\)", (FIRMWARE / "costs.c").read_text(), re.M)   # (name, cost, how)
TURNED = {"SELECT": 0, "ALGORITHM": 1, "PRESETS": 2, "KNOB 1": 3, "KNOB 2": 4, "KNOB 3": 5, "KNOB 4": 6}   # fm1-base's numbers,
PANEL = ["FX", "SEL", "ENV", "LFO", "EDIT", "GLO", "HOME", "SAVE", "ARP", "SEQ", "PLAY", "REC", "OCT-", "OCT+"]   # and its bits
SWITCHES = re.findall(r"^    X\((\w+), (\d+), \"(.*)\"\)", (FIRMWARE / "bench.c").read_text(), re.M)   # (name, at the start, what)


class Device:
    """What both have in common. `now()`, `send(frame)` and `wait(s)` are theirs; what arrives goes to `heard(frame, at)`."""

    def __init__(self):
        self.time = None                 # (Device ticks, our seconds) at the last question
        self.status, self.welcome = [], None
        self.lines, self.values, self.costs = [], None, None
        self.touched = []                # what the hands did, as (meaning, our seconds)
        self.counts = None               # of the encoders, at the last question
        self.seq = 0

    def heard_plain(self, message, at):
        try:
            self.touched.append((read_plain(message), at))
        except (ValueError, KeyError) as e:
            self.touched.append(({"type": "unknown", "what": str(e)}, at))

    def heard(self, frame, at):
        if frame[1:4] == b"\x7d\x4c\x47":
            self.lines.append(bytes(frame[4:-1]).decode("ascii", "replace"))
        elif frame[1:3] == b"\x7d\x42":
            b = frame[3:-1]
            self.values = {name: b[2 * k] << 7 | b[2 * k + 1] for k, (name, *_) in enumerate(SWITCHES) if 2 * k + 1 < len(b)}
        elif frame[1:3] == b"\x7d\x43":
            b = frame[3:-1]
            self.costs = {name: b[2 * k] << 7 | b[2 * k + 1] for k, (name, *_) in enumerate(COSTS) if 2 * k + 1 < len(b)}
        elif frame[1:3] == b"\x7d\x55":
            f = read(frame)
            if f.get("type") in ("welcome", "question"):
                self.time = (f["time"], at)
                self.counts = dict(zip(ENCODERS, f["encoders"]))
            if f.get("type") == "question" and f["session"] == SESSION:
                self.send(answer(SESSION, f["question"], 0))
            elif f.get("type") == "status" and f["session"] == SESSION:
                self.status.append(f)
            elif f.get("type") == "welcome":
                self.welcome = f

    def until(self, ready, s, what):
        end = self.now() + s
        while not ready():
            if self.now() > end:
                sys.exit(what)
            self.wait(0.01)

    def connect(self):
        """Takes the session, as the Library does: close Strudel's tab first, or it takes it back."""
        self.send(hello(0, 1, SESSION))
        self.until(lambda: self.welcome and self.status, 3, "The FM-1 did not say welcome: is another page or script using it?")
        if self.welcome["session"] != SESSION:
            sys.exit("Another page has the FM-1: close it")

    def close(self):
        self.send(goodbye(SESSION))
        self.wait(0.05)

    def ticks(self, ahead_s):
        """The Device time ahead_s from now."""
        t, at = self.time
        return t + round((self.now() - at + ahead_s) * TICKS_PER_S)

    def play(self, notes):
        """Note records, a few in each frame, as many as fit in 240 bytes."""
        some, size = [], 0
        for n in [*notes, None]:
            if some and (n is None or size + len(n) > 225):
                self.send(bundle(SESSION, self.seq, *some))
                self.wait(0.01)          # (100 frames a second, the Library's limit)
                self.seq, some, size = self.seq + 1, [], 0
            if n is not None:
                some.append(n)
                size += len(n)

    def log(self):
        """fm1-base's development readout, as lines."""
        self.lines = []
        self.send(b"\xf0\x7d\x4c\x47\xf7")
        self.until(lambda: "end" in self.lines, 3, "No readout from the FM-1")
        return self.lines

    def load(self):
        """What it measured since the last call, in hundredths of a percent of a block, or of a core."""
        text = "\n".join(self.log())
        found = {}
        for name, shape in LOAD.items():
            m = re.search(shape, text, re.M)
            if not m:
                sys.exit(f"The readout has no {name}: this firmware is older than these scripts")
            found[name] = tuple(int(v) for v in m.groups())
        n, avg, worst = found["load"]
        return {"blocks": n, "avg": avg, "worst": worst, "plan": found["plan"], "second": found["second"], "cost": found["cost"],
                "taken": found["voices"][0], "dropped": found["voices"][1], "late": found["late"][0], "cores": found["late"][1],
                "why": found["late"][2], "stack": found["late"][3]}

    def switch(self, name=None, value=0, reset=False):
        """Sets a switch of the package for the checks, and returns them all. Without a name it only asks."""
        which = 127 if reset else 0 if name is None else [s[0] for s in SWITCHES].index(name) + 1
        self.values = None
        self.send(bytes([0xF0, 0x7D, 0x42, which, value >> 7 & 127, value & 127, 0xF7]))
        self.until(lambda: self.values, 2, "No switches: the FM-1 does not run the package that `make package-bench` builds")
        return self.values

    def table(self, costs=None):
        """The table of costs that the budget counts with, by name: first back to the one of costs.c, then with these. None only asks."""
        def ask(which, value=0):
            self.costs = None
            self.send(bytes([0xF0, 0x7D, 0x43, which, value >> 7 & 127, value & 127, 0xF7]))
            self.until(lambda: self.costs, 2, "No table: the FM-1 does not run the package that `make package-bench` builds, of this stage")
            return self.costs
        if costs is None:
            return ask(0)
        now = ask(127)
        for k, (name, *_) in enumerate(COSTS):
            if name in costs and costs[name] != now[name]:
                ask(k + 1, costs[name])
        return ask(0)


LOAD = {"load": r"^load n (\d+) avg (\d+) worst (\d+)$", "plan": r"^plan avg (\d+) worst (\d+)$",
        "second": r"^second avg (\d+) worst (\d+)$", "cost": r"^cost first (\d+) second (\d+)$",
        "voices": r"^voices taken (\d+) dropped (\d+)$", "late": r"^late (\d+) cores (\d+) why (\d+) stack (\d+)$"}


class Fm1(Device):
    def __init__(self):
        super().__init__()
        import mido
        import rtmidi
        self.mido = mido
        outs = [n for n in mido.get_output_names() if PORT in n]
        # Read straight from RtMidi: mido's input calls Python from RtMidi's own thread, and a message that comes while a script
        # ends left it waiting forever, or crashed it.
        self.inp = rtmidi.MidiIn()
        ins = [k for k, n in enumerate(self.inp.get_ports()) if PORT in n]
        if not outs or not ins:
            sys.exit(f"no {PORT} among the MIDI ports: {mido.get_output_names()}")
        self.out = mido.open_output(outs[0])
        self.inp.ignore_types(sysex=False)
        self.inp.open_port(ins[0])

    def now(self):
        return time.monotonic()

    def send(self, frame):
        self.out.send(self.mido.Message("sysex", data=list(frame[1:-1])))

    def plain(self, *message):
        """A plain MIDI message, as from another program. A channel message without its last byte has 0 there."""
        self.out.send(self.mido.Message.from_bytes(message if message[0] >= 0xF0 else (*message, 0)[:3]))

    def record(self, path):
        """The FM-1's USB audio into a WAV, until the function that this returns is called: it says what went wrong at the computer."""
        tape = subprocess.Popen(["arecord", "-D", "hw:CARD=FM1,DEV=0", "-f", "S16_LE", "-r", "44100", "-c", "2", str(path)],
                                stderr=subprocess.PIPE, text=True)

        def stop():
            if tape.poll() is not None:
                return "it ended by itself: " + tape.stderr.read().strip()
            tape.send_signal(signal.SIGINT)      # (so that arecord ends the file well)
            said = tape.communicate(timeout=10)[1]
            return f"{said.count('overrun')} overruns" if "overrun" in said else ""
        return stop

    def wait(self, s):
        end = self.now() + s
        while True:
            while message := self.inp.get_message():
                if message[0][0] == 0xF0:
                    self.heard(bytes(message[0]), self.now())
                elif len(message[0]) == 3 and message[0][0] < 0xF0:
                    self.heard_plain(bytes(message[0]), self.now())
            if self.now() >= end:
                return
            time.sleep(0.002)


class Simulated(Device):
    """Its time moves only in wait(). Its processor takes what costs.c says: the measures tell whether a script counts well, and
    nothing about an FM-1."""

    def __init__(self, slow=100):
        super().__init__()
        self.ms = 0
        self.folder = tempfile.TemporaryDirectory()
        self.p = subprocess.Popen([FIRMWARE / "build/host/strudelino_host", "--serve", self.folder.name], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, text=True, bufsize=1)
        self.p.stdin.write(f"expect slow {slow}\n")
        self.p.stdout.readline()

    def end(self):
        self.p.stdin.write("quit\n")
        self.p.communicate()
        self.folder.cleanup()

    def now(self):
        return self.ms / 1000

    def send(self, frame):
        self.p.stdin.write(f"sx {bytes(frame).hex().upper()}\n")

    def plain(self, status, first=0, second=0):
        self.p.stdin.write(f"midi {status >> 4 | status << 8 | first << 16 | second << 24:08X}\n")
        if (said := self.p.stdout.readline().strip()) != "ok":
            sys.exit(f"midi: {said}")

    def record(self, path):
        short = Path(self.folder.name) / "usb.wav"        # (it takes 63 letters)
        self.p.stdin.write(f"expect record_usb {short}\n")
        if (line := self.p.stdout.readline().strip()) != "ok":
            sys.exit(line)

        def stop():
            self.p.stdin.write("expect record stop\n")
            if self.p.stdout.readline().strip() != "ok":
                return "it did not end"
            if str(path) != "/dev/null":
                shutil.copyfile(short, path)
            return ""
        return stop

    def wait(self, s):
        end = self.ms + max(1, round(1000 * s))
        while self.ms < end:             # (in short steps: what arrives is timed by the step it comes in)
            self.step(min(2, end - self.ms))

    def step(self, ms):
        self.p.stdin.write(f"run {ms}\n")
        while not (line := self.p.stdout.readline().strip()).startswith("ok "):
            if not line and self.p.poll() is not None:
                sys.exit("the simulator ended")
            if line.startswith("sx "):
                self.heard(bytes.fromhex(line[3:]), self.now())
        self.ms = int(line.split()[1])
        for line in self.ask("plain_out"):
            self.heard_plain(bytes.fromhex(line[3:]), self.now())

    def ask(self, what):
        """The lines that the simulator answers `expect what` with."""
        self.p.stdin.write(f"expect {what}\n")
        lines = []
        while (line := self.p.stdout.readline().strip()) != "ok":
            lines.append(line)
        return lines

    def hand(self, what, name, down=True):
        """A hand on the simulator's panel: a "key" 0 to 26 or a "button" that goes down or up, or an "encoder" turned by `down` clicks."""
        if what == "button":
            self.held = getattr(self, "held", 0) & ~(1 << PANEL.index(name)) | bool(down) << PANEL.index(name)
        line = {"key": f"key {name} {100 if down else 0}", "encoder": f"turn {TURNED.get(name)} {int(down)}",
                "button": f"buttons {getattr(self, 'held', 0)}"}[what]
        self.p.stdin.write(line + "\n")
        if (said := self.p.stdout.readline().strip()) != "ok":
            sys.exit(f"{line}: {said}")


def device(simulated, slow=100):
    return Simulated(slow) if simulated else Fm1()
