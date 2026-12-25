# SPDX-License-Identifier: GPL-3.0-or-later
"""Reads the recordings of bench/strudel.ts.

    uv run --with numpy --with scipy python bench/analyse.py clicks OUT/clicks-*.wav
    uv run --with numpy --with scipy python bench/analyse.py delay OUT/delay-*.wav

    uv run --with numpy --with scipy python bench/analyse.py levels OUT

clicks: the FM-1's own USB recording of a note every 125 ms. Each start against the straight line that fits them all,
which is the shared clock's error, and the gaps between neighbours, which were 0.04 to 0.05 ms (standard deviation) in
the prototype of issue 21.
delay: the microphone's recording of the browser's click on the beat and the Device's note a third of a second later.
How much later than a third the Device is heard: minus means it is heard early. Issue 34's method.
levels: the same Block played by the Device and by the browser, OUT/levels-*-device.wav and -browser.wav. How loud each is, while it
sounds, and the Device against the browser. The computer's volume and other sounds count in the browser's.
"""
import sys
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfiltfilt

DEVICE_RATE = 44117.647                  # the FM-1's audio clock: its USB recording has one frame for each of its frames
GRID_MS = 125.0


def load(path):
    w = wave.open(str(path))
    x = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, w.getnchannels())[:, 0].astype(float)
    return x, w.getframerate()


def starts(x, quiet=1000):
    """Where each note starts: the first sample past a tenth of the loudest after at least `quiet` silent samples."""
    a = np.abs(x)
    th = max(a.max() * 0.1, 2)                # (the FM-1's USB audio is exactly 0 in silence)
    loud = np.flatnonzero(a > th)
    if not len(loud):
        return loud
    found = loud[np.insert(np.diff(loud) > quiet, 0, True)]
    return found[found >= quiet]          # a note under way when the recording began has no start in it


def clicks(path):
    x, _ = load(path)
    t = starts(x) / DEVICE_RATE * 1000
    if len(t) < 20:
        print(f"{Path(path).name}: only {len(t)} notes")
        return
    k = np.round((t - t[0]) / GRID_MS)
    p = np.polyfit(k, t, 1)
    for _ in range(3):                    # leave out what is far off the line, then fit again
        r = t - np.polyval(p, k)
        good = np.abs(r - np.median(r)) < 4 * max(np.std(r), 0.05)
        p = np.polyfit(k[good], t[good], 1)
    r = t - np.polyval(p, k)
    r -= np.median(r)
    gaps = np.diff(t)[np.diff(k) == 1] - p[0]
    missing = int(k[-1] + 1 - len(t))     # below 0: more starts than notes, the recording is not clean
    print(f"{Path(path).name}: {len(t)} notes over {t[-1] / 60000:.1f} min, {missing} missing | against the line: "
          f"sd {r.std():.3f}  p95 {np.percentile(np.abs(r), 95):.3f}  worst {np.abs(r).max():.3f} ms | "
          f"gap sd {gaps.std():.3f} ms | every {p[0]:.4f} ms ({(p[0] / GRID_MS - 1) * 1e6:+.0f} ppm)")


def onsets(x, fs):
    """The start of each bright sound: the loudest 1 ms in each quarter second, then back to a quarter of it."""
    x = sosfiltfilt(butter(4, 4000, "high", fs=fs, output="sos"), x)
    e = np.abs(x)
    k = int(fs * 0.0005)
    e = np.convolve(e, np.ones(k) / k, "same")
    floor, out, i, w = np.median(e), [], 0, int(0.25 * fs)
    while i + w <= len(e):
        s = e[i:i + w]
        if not (s > 8 * floor).any():
            i += w
            continue
        j = i + int(np.argmax(s > 8 * floor))
        seg = e[j:j + int(0.03 * fs)]
        a = j + int(np.argmax(seg > seg.max() * 0.25))
        out.append(a / fs * 1000)
        i = a + w
    return np.array(out)


def delay(path):
    x, fs = load(path)
    t = onsets(x[fs:], fs)
    if len(t) < 10:
        print(f"{Path(path).name}: only {len(t)} sounds")
        return
    # the browser's clicks sit on a 1000 ms grid: the phase most sounds share, with a partner a third later
    ph = t % 1000
    best = max(ph, key=lambda p: (np.abs((ph - p + 500) % 1000 - 500) < 4).sum()
               + (np.abs((ph - p - 1000 / 3 + 500) % 1000 - 500) < 60).sum())
    late = []
    for c in np.arange(best, t[-1], 1000):
        b, v = t[np.argmin(np.abs(t - c))], t[np.argmin(np.abs(t - c - 1000 / 3))]
        if abs(b - c) < 8 and abs(v - c - 1000 / 3) < 70:
            late.append(v - b - 1000 / 3)
    late = np.array(late)
    if len(late) < 10:
        print(f"{Path(path).name}: only {len(late)} pairs of a click and a note")
        return
    tens = " ".join(f"{late[j:j + 10].mean():+.1f}" for j in range(0, len(late) - 9, 10))
    print(f"{Path(path).name}: {len(late)} pairs, Device later by median {np.median(late):+.2f} ms, 5-95 % "
          f"{np.percentile(late, 5):+.2f} {np.percentile(late, 95):+.2f} | every 10 s: {tens}")


def loud(path):
    """The level of both channels while it sounds, in dB of full scale: the 100 ms within 30 dB of the loudest."""
    w = wave.open(str(path))
    x = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, w.getnchannels()).astype(float) / 32768
    n = w.getframerate() // 10
    e = (x[:len(x) // n * n].reshape(-1, n, x.shape[1]) ** 2).mean(axis=(1, 2))
    if not e.max():
        return -np.inf
    return 10 * np.log10(e[e > e.max() / 1000].mean())


def levels(folder):
    for device in sorted(Path(folder).glob("levels-*-device.wav")):
        name = device.name.split("-")[1]
        a, b = loud(device), loud(device.with_name(f"levels-{name}-browser.wav"))
        print(f"{name}: Device {a:.1f} dB, browser {b:.1f} dB of full scale, the Device {a - b:+.1f} dB")


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("clicks", "delay", "levels"):
        sys.exit(__doc__)
    if sys.argv[1] == "levels":
        levels(sys.argv[2])
        sys.exit()
    for f in sys.argv[2:]:
        (clicks if sys.argv[1] == "clicks" else delay)(f)
