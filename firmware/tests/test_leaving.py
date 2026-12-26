# SPDX-License-Identifier: GPL-3.0-or-later
"""Leaving Strudel and coming back, at random, over the dense songs: pages that say goodbye, load again, stop for a while, take the Device from each
other, a cable, a restart, and what the hands and plain MIDI do meanwhile. The same seed does the same things: LEAVING=40 for more seeds."""
import os
import random
import tempfile
import unittest
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import protocol
import sound
from dense_songs import seconds, SONGS
from protocol import answer, bundle, goodbye, hello, keys_sounds, page, release, slider
from test_budget import ALWAYS, CEILING, COSTS
from test_dense import records
from test_link import Device

SEEDS = int(os.environ.get("LEAVING", 4))
STEPS = 14
STEP_MS = 20                                       # how long the simulator runs at a time
AHEAD_MS = 120                                     # how long before its time a note goes
GONE_MS = 5000
FRAME_ROOM = 220                                   # bytes of records in a bundle
LOCAL = {"lpf", "lpq", "release", "room", "attack", "decay", "delay", "fuzz", "distort"}
CCS = (7, 10, 71, 72, 73, 74, 75, 91)
EFFECTS = sum(COSTS[c] for c in ("DELAY", "DELAY_MOVE", "REVERB"))
KEYS_SOUND = {"name": "lead", "sound": "supersaw", "part": 2, "lpf": 1500, "release": 0.3}
SLIDERS = ["cut", "wet", "bite", "far"]


class Page:
    """A page with the Library, as far as the Device sees it: a song, answers, a screen."""

    def __init__(self, session, song):
        self.session, self.seq, self.welcomed, self.sent = session, 0, False, 0
        self.song = list(records(song))
        self.length = 1000 * seconds(song)
        self.start = None                          # when its song starts, on the Device's time

    def bundle(self, *what):
        self.seq += 1
        return bundle(self.session, self.seq - 1, *what)

    def notes(self, now):
        """The frames due by now, as full as they can be, their times moved from those of `records` to when the song started here."""
        out, room = [], 0
        while True:
            turn, k = divmod(self.sent, len(self.song))
            at, record = self.song[k]
            at += self.start + turn * self.length
            if at > now + AHEAD_MS:
                return [self.bundle(*some) for some in out]
            self.sent += 1
            if at < now + 20:
                continue                           # (missed while the page did not run: never sent late)
            place = 3 if record[0] == 0x02 else 4  # (a duck starts with its time, a note with its Part)
            if len(record) > room:
                out.append([])
                room = FRAME_ROOM
            room -= len(record)
            out[-1].append([*record[:place], *protocol.u14(round(4 * at) & 16383), *record[place + 2:]])


class Life:
    def __init__(self, name, cores, seed):
        self.pick, self.name, self.cores = random.Random(f"{name} {seed}"), name, cores
        self.sessions = 100
        self.inside = None                         # the page in control, as the Device should have it
        self.refused, self.answered = 0, 0
        self.running, self.told = True, []
        self.pages = []                            # all that still send
        self.cable = True
        self.down, self.stock = set(), set()
        self.device, self.counters = None, {}
        self.switch_on()

    # -- the Device
    def switch_on(self):
        if self.device:
            self.device.close()
        self.device = Device(f"leaving_{self.name}_{self.cores}")
        self.expect(f"cores {self.cores}")
        self.device.run(100)
        self.refused, self.dropped, self.counters = 0, 0, {}
        self.inside, self.answered = None, 0

    def expect(self, what):
        return self.device.command(f"expect {what}", lambda line: line == "ok")[0]

    def to_device(self, sender, frame):
        """A frame of a page. The Device refuses those of a page that is not in control: counted here as it should."""
        if not self.cable:
            return
        self.device.send(frame)
        if frame[3] == protocol.HELLO:
            self.inside, self.answered = sender, self.device.ms
        elif self.inside is not sender:
            self.refused += 1
        elif frame[3] == protocol.GOODBYE:
            self.inside = None
        elif frame[3] == protocol.ANSWER:
            self.answered = self.device.ms

    def go(self, ms):
        """Time passes: the pages that run answer and play."""
        end = self.device.ms + ms
        while self.device.ms < end:
            for p in self.pages if self.running else ():
                if p.welcomed:
                    for frame in p.notes(self.device.ms):
                        self.to_device(p, frame)
            for f in self.device.run(STEP_MS):
                if f["type"] == "status":
                    self.counters = f["counters"]
                if not (self.cable and self.running) or f["type"] not in ("welcome", "question"):
                    continue
                for p in self.pages:
                    if f["session"] == p.session:
                        self.to_device(p, answer(p.session, f["question"], 0))
                        if f["type"] == "welcome":
                            self.welcome(p)
            if self.inside and self.device.ms - self.answered >= GONE_MS + 2 * STEP_MS:
                self.inside = None

    def welcome(self, p):
        if not p.welcomed:
            p.welcomed, p.start = True, self.device.ms + 200
        for frame in (*keys_sounds(p.session, KEYS_SOUND), page(p.session, True, blocks=("sounds",) * 5),
                      *(slider(p.session, k, name=name, block="song", value=str(k), position=100 * k) for k, name in enumerate(SLIDERS))):
            self.to_device(p, frame)

    # -- pages
    def arrives(self, song=None):
        self.sessions += 1
        p = Page(self.sessions, song or self.name)
        self.pages.append(p)
        self.running = True
        self.to_device(p, hello(0, 1, p.session))
        self.go(200)
        assert p.welcomed, "no welcome"
        return p

    def closes(self):
        for p in self.pages:
            self.to_device(p, goodbye(p.session))
        self.pages = []

    def crashes(self):
        self.pages = []
        self.go(GONE_MS + 200)

    def reloads(self):
        self.closes()
        self.go(self.pick.choice((20, 300, 1500)))
        self.arrives()

    def freezes(self):
        """Longer than the Device waits, or not. Then the page is told by the questions that it was let go, and says hello with its session."""
        self.running = False
        self.go(self.pick.choice((1500, 3500, GONE_MS + 800)))
        self.running = True
        if not self.inside:
            for p in self.pages[-1:]:
                self.to_device(p, hello(0, 1, p.session))
                self.go(100)
                self.assert_screen()

    def another(self):
        """A second tab takes the Device, and the first goes on sending for a while."""
        self.arrives(self.pick.choice(list(SONGS)))
        self.go(600)
        self.pages = self.pages[-1:]

    def cable_out(self):
        self.cable = False
        self.go(GONE_MS + 200)
        self.assert_screen()
        self.hands()
        self.cable = True
        for p in self.pages[-1:]:
            self.to_device(p, hello(0, 1, p.session))
        self.go(200)

    def restarts(self):
        self.check_quiet()
        self.switch_on()
        for p in self.pages[-1:]:
            p.start, p.sent = self.device.ms + 200, 0
            self.to_device(p, hello(0, 1, p.session))
        self.go(200)

    # -- hands, and plain MIDI
    def midi(self, *b):
        b = (*b, 0, 0)[:3]
        self.device.command(f"midi {b[0] >> 4 | b[0] << 8 | b[1] << 16 | b[2] << 24:08X}", lambda line: line == "ok")

    def hands(self):
        pick = self.pick
        for _ in range(pick.randint(4, 14)):
            what = pick.choices(("knob", "key", "presets", "select", "octave", "home", "note", "drum", "cc", "stop"), (6, 6, 2, 2, 1, 1, 5, 2, 5, 1))[0]
            if what == "knob":
                for _ in range(pick.randint(1, 8)):
                    self.device.turn(f"KNOB {pick.randint(1, 4)}", pick.choice((-9, -3, -1, 1, 3, 9)))
                    self.go(STEP_MS)
            elif what == "key":
                k = pick.randrange(27)
                self.device.key(k, 0 if k in self.down else 100)
                self.down ^= {k}
            elif what in ("presets", "select"):
                self.device.turn(what.upper(), pick.choice((-1, 1)))
            elif what in ("octave", "home"):
                self.device.hold("HOME" if what == "home" else pick.choice(("OCT-", "OCT+")))
                self.go(STEP_MS)
                self.device.hold()
            elif what == "note":
                n = (pick.randrange(4), pick.randint(36, 84))
                self.midi(0x80 | n[0] if n in self.stock else 0x90 | n[0], n[1], 100)
                self.stock ^= {n}
            elif what == "drum":
                self.midi(0x99, pick.randint(35, 59), pick.randint(30, 127))
            elif what == "cc":
                channel, number = pick.choice((0, 1, 2, 3, 9)), pick.choice(CCS)
                for _ in range(pick.randint(1, 6)):
                    self.midi(0xB0 | channel, number, pick.randrange(128))
            else:
                self.midi(0xFC)
                self.stock.clear()
            self.go(pick.choice((20, 60, 200)))

    # -- what must be so
    def assert_screen(self):
        self.go(100)
        rows = [row.split("|") for row in self.expect("rows")[1:]]
        lights = self.expect("lights")[0].split()[1:]
        if self.inside:
            assert [r[1] for r in rows] == SLIDERS, f"a page has it: {rows}"
            assert "PLAY-green" in lights, lights
        else:
            assert {r[1] for r in rows} < LOCAL and all(r[2].startswith(("Part", "Drums", "lead")) for r in rows), f"alone: {rows}"
            assert not any(name.startswith(("PLAY", "SAVE", "FX", "SEL", "ENV")) for name in lights), lights

    def check(self):
        """While it plays: the budget, the blocks, the counters, the screen."""
        self.assert_screen()
        most = [int(v) for v in self.expect("load")[0].split()[1:]]
        assert max(most[2:4]) <= CEILING, f"load {most}"
        _, longest, late, dropped = self.expect("work")[0].split()
        # On one core the fuzz of a Part may end in the very block in which two others begin: that block would take too long, and late.c lets a
        # note or two go. The counters say so
        assert late == "0" and int(dropped) <= (3 if self.cores == 1 else 0), f"late {late}, dropped {dropped}, {longest}"
        self.dropped = int(dropped)

    def check_quiet(self):
        """The hands let go and the page's song stops: nothing goes on. Then the counters."""
        for k in self.down:
            self.device.key(k, 0)
        for part, n in self.stock:
            self.midi(0x80 | part, n)
        self.down, self.stock = set(), set()
        pages, self.pages = self.pages, []
        playing = self.running
        for p in pages:
            if p is self.inside:
                self.to_device(p, p.bundle(release()))
        for _ in range(4):                         # (the page answers, and its song waits. The local release may be 8 s)
            self.go_quiet(pages, 1000)
        for _ in range(12):
            self.expect("load")
            self.go_quiet(pages, 700)
            most = [int(v) for v in self.expect("load")[0].split()[1:]]
            if max(most[2:4]) <= ALWAYS + EFFECTS:
                break
        else:
            raise AssertionError(f"something hangs: load {most}")
        wrong = {k: v for k, v in self.counters.items() if v and k not in ("refused", "queued", "dropped voices")}
        assert not wrong, wrong
        if self.cable:
            assert self.counters.get("dropped voices", 0) == self.dropped, self.counters
            assert self.counters.get("refused", 0) == self.refused, f"refused {self.counters}, not {self.refused}"
        self.pages, self.running = pages, playing
        for p in pages:
            if p.welcomed:
                p.start, p.sent = self.device.ms + 100, 0

    def go_quiet(self, pages, ms):
        """As go(), with pages that only answer."""
        for _ in range(0, ms, STEP_MS):
            for f in self.device.run(STEP_MS):
                if f["type"] == "status":
                    self.counters = f["counters"]
                if self.cable and f["type"] == "question":
                    for p in pages:
                        if f["session"] == p.session:
                            self.to_device(p, answer(p.session, f["question"], 0))

    def session(self):
        self.arrives()
        ways = (self.closes, self.crashes, self.reloads, self.freezes, self.another, self.cable_out, self.restarts)
        order = [*ways, *self.pick.choices(ways, k=STEPS - len(ways))]
        self.pick.shuffle(order)
        for way in order:
            self.told.append(way.__name__)
            self.go(self.pick.choice((200, 700, 1500)))
            self.hands()
            way()
            self.check()
            self.hands()
            self.check()
            if self.pick.random() < 0.4:
                self.check_quiet()
            if not self.pages:
                self.arrives()
        self.check_quiet()

    # -- the sound, in the end
    def last_return(self):
        """The page is back and plays every Part and drum of the code once, then goes: what the Device plays alone, as its screen says it and as it
        sounds, one Part after the other."""
        self.closes()
        self.go(300)
        self.pages, p = [], Page(5000, "techno")
        p.song = [(0, protocol.note(0, 45 + 3 * part, 0.2, 0.4, part=part, sound=wave, drift=0, **more)) for part, wave, more in CODE] + \
                 [(0, protocol.note(0, 0, 0, 0.4, part=0, sound=wave, **more)) for wave, more in DRUM_CODE]
        self.pages, p.length = [p], 1e9
        self.to_device(p, hello(0, 1, p.session))
        self.go(900)
        self.closes()
        self.go(9000)                              # (every echo has gone)
        path = Path(tempfile.mkdtemp()) / "last.wav"
        self.expect(f"record24 {path}")
        self.go(500)
        begins = self.device.ms
        for channel, n in [(k, 45 + 3 * k) for k in range(4)] + [(9, n) for n in (36, 38, 42)]:
            self.midi(0x90 | channel, n, 100)
            self.go(500)
            self.midi(0x80 | channel, n)
            self.go(1500)
        self.expect("record24 stop")
        assert self.device.ms - begins == 7 * 2000
        says = {}
        self.device.turn("PRESETS", -9)
        self.device.hold("HOME")
        self.go(40)
        self.device.hold()
        for _ in range(8):
            self.go(40)
            for clicks in (-1, 1):
                self.device.turn("SELECT", clicks)
                self.go(40)
                for row in self.expect("rows")[1:]:
                    _, name, whose, value, _ = row.split("|")
                    says[whose, name] = value
            self.device.turn("PRESETS", 1)
        x = sound.read_stereo(path)
        return says, [levels(x, 2 * k + 0.3) for k in range(7)]


# (as the Library, which always says the time of a delay: without it that of the song before stays, protocol.md section 8)
CODE = [(1, "sawtooth", {"lpf": 900, "lpq": 3, "attack": 0.005, "release": 0.2, "room": 0.2}), (2, "supersaw", {"lpf": 2500, "delay": 0.3, "delaytime": 0.375}),
        (3, "fm", {"fm": 2, "decay": 0.3, "sustain": 0.2}), (4, "sine", {"pan": 0.3, "release": 0.4})]
DRUM_CODE = [("bd", {}), ("sd", {"decay": 0.1, "room": 0.2}), ("hh", {"distort": 0.5})]


def levels(x, second):
    """The level of each channel in octave bands, in dB, over a second and a half from there."""
    first = round(second * 44100)              # (0.2 s before the sound: the first window has it in its middle)
    return [band for side in x[:2] for band in sound.octaves(side[first:first + 65536], 44100, 80)]


def one(key):
    """What the last return plays after a random session, or without one (seed None), and what was done. Or what went wrong."""
    name, cores, seed = key
    life = Life(name, cores, seed)
    try:
        if seed is not None:
            life.session()
        return key, life.told, life.last_return()
    except AssertionError as e:
        return key, life.told, str(e)
    finally:
        life.device.close()


class Leaving(unittest.TestCase):
    def test_nothing_hangs_or_is_late_and_the_code_wins_in_the_end(self):
        names = list(SONGS)
        keys = [("trance", cores, None) for cores in (1, 2)] + [(names[s % len(names)], 1 + s % 2, s) for s in range(SEEDS)]
        clean = {}
        with ProcessPoolExecutor(4) as pool:
            for (name, cores, seed), told, found in pool.map(one, keys):
                with self.subTest(name, cores=cores, seed=seed, told=told):
                    self.assertIsInstance(found, tuple, found)
                    says, heard = found
                    says = {k: v for k, v in says.items() if k[0] != "lead"}   # (a sound of the other code's keys)
                    if seed is None:
                        clean[cores] = says, heard
                        continue
                    self.assertEqual(says, clean[cores][0])
                    for k, (now, then) in enumerate(zip(heard, clean[cores][1])):
                        for a, b in zip(now, then):   # (those that count in it. In the others two hits of a hi-hat are up to 6 dB apart)
                            self.assertLess(abs(a - b) if max(a, b) > max(then) - 15 else 0, 3, f"sound {k}: {a:.1f} dB, {b:.1f}")


if __name__ == "__main__":
    unittest.main()
