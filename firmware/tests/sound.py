# SPDX-License-Identifier: GPL-3.0-or-later
"""Measurements on the WAV files the simulator records.

Aliasing, noise and zipper noise are measured as in https://github.com/spippoli/strudelino/issues/31, on a held note
without drift. The limits are in limits.py. No numpy: the tests run on fm1-base's own Python environment.
"""
import cmath
import functools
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
    """Both channels of a 16- or 24-bit recording, as floats in -1..1, and the sample rate."""
    with wave.open(str(path), "rb") as f:
        channels, width = f.getnchannels(), f.getsampwidth()
        assert channels == 2 and width in (2, 3), "expected 16- or 24-bit stereo"
        rate, data = f.getframerate(), f.readframes(f.getnframes())
    wide = bytearray(len(data) // width * 4)       # each sample at the top of 32 bits
    for b in range(width):
        wide[4 - width + b::4] = data[b::width]
    samples = array("i", bytes(wide))
    if sys.byteorder == "big":
        samples.byteswap()
    x = [s / 2147483648.0 for s in samples]
    return x[0::2], x[1::2], rate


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


def db(ratio):
    """A ratio of energies in dB."""
    return 10 * math.log10(ratio + 1e-20)


# ------------------------------------------------------------------ spectrum ---
WINDOW = 32768                                     # samples a held note is measured on: 0.74 s
NEAR = 12.0                                        # Hz each side of a harmonic that count as the harmonic
LOWEST, HIGHEST = 25.0, 16000.0                    # Hz: what is measured
FULL_SCALE = 0.9999                                # of a sample that the output has cut, in 16 or 24 bits


@functools.lru_cache(4)
def _window(n):
    """A Kaiser window (beta 18): what leaks 8 Hz away from a tone is 170 dB below it."""
    def bessel(x):
        total = term = 1.0
        k = 1
        while term > 1e-17 * total:
            term *= (x / (2 * k)) ** 2
            total += term
            k += 1
        return total
    half = [bessel(18.0 * math.sqrt(1 - (2 * i / (n - 1) - 1) ** 2)) for i in range(n // 2)]
    return half + half[::-1]


@functools.lru_cache(32)
def _turns(n):
    return [cmath.exp(-2j * math.pi * k / n) for k in range(n // 2)]


def _fft(x):
    n = len(x)
    if n == 1:
        return x
    even = _fft(x[0::2])
    odd = [a * b for a, b in zip(_fft(x[1::2]), _turns(n))]
    return [a + b for a, b in zip(even, odd)] + [a - b for a, b in zip(even, odd)]


def spectra(left, right):
    """The energy of each channel at i * rate / n Hz, for i below n / 2. n, their length, is a power of two."""
    n = len(left)
    assert n == len(right) and n & (n - 1) == 0, "expected a power of two"
    both = _fft([complex(a * w, b * w) for a, b, w in zip(left, right, _window(n))])   # two real signals in one go
    pairs = [(both[i], both[-i].conjugate()) for i in range(n // 2)]
    return [abs(a + b) ** 2 / 4 for a, b in pairs], [abs(a - b) ** 2 / 4 for a, b in pairs]


def hearing(f):
    """How much a frequency counts, as an amplitude."""
    return f * f / (f * f + 38.0 ** 2) * (1 + 0.585 * f * f / (f * f + 1500.0 ** 2))


@functools.lru_cache(4)
def _weights(n, rate):
    return [hearing(i * rate / n) ** 2 for i in range(n // 2)]


def off_harmonics(left, right, rate, *freqs):
    """A held note's energy off its harmonics against the energy on them, in dB, weighted for hearing. The worse channel,
    against the louder one's harmonics: a channel almost silent is not judged on its own. Several oscillators have a
    frequency each, and what is near a harmonic of any of them is on it."""
    n = len(left)
    on, off = [], []
    for spectrum in spectra(left, right):
        tone = wrong = 0.0
        for i, (energy, weight) in enumerate(zip(spectrum, _weights(n, rate))):
            f = i * rate / n
            if any(abs(f - round(f / freq) * freq) < NEAR for freq in freqs):
                tone += energy * weight if f > min(freqs) / 2 else 0.0
            elif LOWEST < f < HIGHEST:
                wrong += energy * weight
        on.append(tone)
        off.append(wrong)
    assert max(on) > 0, "silence"
    return db(max(off) / max(on))


def noise_pitch(near, rate):
    """The pitch close to `near`, a MIDI note in the protocol's 1/128, to measure noise on. Its period is a whole number
    of samples, so what aliases falls on the harmonics, and what is left off them is noise."""
    def miss(pitch):
        period = rate / frequency(pitch)
        return abs(period - round(period)) / period
    return min((near + k / 128 for k in range(-256, 257)), key=miss)


def frequency(pitch):
    return 440.0 * 2 ** ((pitch - 69) / 12)


def zipper(moving, still, rate, limit):
    """The zipper noise, in dB, of a held note whose control jumps every 10 ms: the energy above 2 kHz against the whole.
    `moving` and `still`, the same note with the control at rest, are (left, right). The note must have nothing of its
    own up there, so it is a low sine: `still` proves it, 10 dB below the limit."""
    def high(channels):
        found = spectra(*channels)
        first = math.ceil(2000 * 2 * len(found[0]) / rate)
        return db(max(sum(s[first:]) for s in found) / max(sum(s) for s in found))
    own = high(still)
    if own > limit - 10:
        raise ValueError(f"the note itself has {own:.0f} dB above 2 kHz: zipper noise cannot be heard apart from it")
    return high(moving)


def above(recording, frequency, rate):
    """The energy above a frequency of a recording, (left, right), of WINDOW samples, in dB."""
    found = spectra(*recording)
    return db(sum(sum(s[math.ceil(frequency * 2 * len(s) / rate):]) for s in found))


def octaves(x, rate, lowest=300.0):
    """The level of each octave from `lowest` Hz up, in dB for each Hz, averaged over the whole windows in x."""
    windows = [x[i:i + WINDOW] for i in range(0, len(x) - WINDOW + 1, WINDOW)]
    found = [spectra(w, w)[0] for w in windows]
    bands, low = [], lowest
    while 2 * low < rate / 2:
        a, b = (round(f * WINDOW / rate) for f in (low, 2 * low))
        bands.append(db(sum(sum(s[a:b]) for s in found) / (b - a)))
        low *= 2
    return bands


def slope(bands):
    """The straight line closest to octaves(): its dB an octave, and how far the worst octave is from it."""
    n = len(bands)
    middle, mean = (n - 1) / 2, sum(bands) / n
    fall = sum((i - middle) * b for i, b in enumerate(bands)) / sum((i - middle) ** 2 for i in range(n))
    return fall, max(abs(b - mean - fall * (i - middle)) for i, b in enumerate(bands))


def clipped(left, right):
    """How many samples are at full scale."""
    return sum(abs(s) >= FULL_SCALE for x in (left, right) for s in x)


def level(left, right):
    """The level of both channels together, in dB of full scale."""
    return db((rms(left) ** 2 + rms(right) ** 2) / 2)


def difference(a, b, rate):
    """How far apart two recordings are, each (left, right): the loudest 10 ms of their difference against the level of
    the louder recording, in dB. The shorter one ends in silence."""
    n, span = max(len(a[0]), len(b[0])), rate // 100
    a, b = ([[*x, *[0.0] * (n - len(x))] for x in recording] for recording in (a, b))
    apart = [[p - q for p, q in zip(x, y)] for x, y in zip(a, b)]
    worst = max(rms(x[i:i + span]) for x in apart for i in range(0, n, span))
    loudest = max(rms(x) for x in (*a, *b))
    return db((worst / loudest) ** 2) if loudest else -200.0
