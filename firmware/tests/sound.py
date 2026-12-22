# SPDX-License-Identifier: GPL-3.0-or-later
"""Measurements on the WAV files the simulator records."""
import cmath
import math
import sys
import wave
from array import array


def read(path):
    """The left channel as floats in -1..1, and the sample rate. Both channels must be equal."""
    with wave.open(str(path), "rb") as f:
        assert (f.getnchannels(), f.getsampwidth()) == (2, 2), "expected 16-bit stereo"
        rate, data = f.getframerate(), array("h", f.readframes(f.getnframes()))
    if sys.byteorder == "big":
        data.byteswap()
    left, right = data[0::2], data[1::2]
    assert left == right, "the channels differ"
    return [s / 32768.0 for s in left], rate


def read_stereo(path):
    """The left and right channels as floats in -1..1, and the sample rate."""
    with wave.open(str(path), "rb") as f:
        assert (f.getnchannels(), f.getsampwidth()) == (2, 2), "expected 16-bit stereo"
        rate, data = f.getframerate(), array("h", f.readframes(f.getnframes()))
    if sys.byteorder == "big":
        data.byteswap()
    return [s / 32768.0 for s in data[0::2]], [s / 32768.0 for s in data[1::2]], rate


def peak(x):
    return max(abs(s) for s in x)


def rms(x):
    return math.sqrt(sum(s * s for s in x) / len(x))


def tone(x, rate, freq):
    """The complex amplitude of freq in x, Hann-windowed."""
    n = len(x)
    w = [0.5 - 0.5 * math.cos(2 * math.pi * (i + 0.5) / n) for i in range(n)]
    s = sum(v * h * cmath.exp(-2j * math.pi * freq * i / rate) for i, (v, h) in enumerate(zip(x, w)))
    return 2 * s / sum(w)


def pitch(x, rate, near):
    """The frequency close to `near`, from how far the phase moves between two halves of x."""
    half = len(x) // 2
    turn = cmath.phase(tone(x[half:2 * half], rate, near) / tone(x[:half], rate, near))
    expected = 2 * math.pi * near * half / rate
    drift = (turn - expected + math.pi) % (2 * math.pi) - math.pi
    return near + drift * rate / (2 * math.pi * half)
