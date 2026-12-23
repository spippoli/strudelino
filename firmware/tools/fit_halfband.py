# SPDX-License-Identifier: GPL-3.0-or-later
"""Prints the table of lowpass.c: the halfband filter that doubles the rate before the clips, and halves it after them.

    python3 tools/fit_halfband.py

An elliptic halfband low-pass is the mean of two chains of all-passes, (a + z^-2) / (1 + a z^-2), the second one a sample
late, so each output costs one multiplication for each a. The a's follow in closed form from the order and from how far up
it must be flat: the classic design of elliptic filters, through the series of the theta functions. What the clips make
above RATE - KEPT is what would fold back below KEPT, so that is where it must be down.
"""
import cmath
import math

RATE = 44100.0
KEPT = 16000.0               # Hz: flat up to here, and nothing may fold back below it
SECTIONS = 4                 # all-passes: two in each chain


def fit():
    k = math.tan(math.pi * KEPT / (2 * RATE)) ** 2           # how sharp: 1 would be a wall at RATE / 2
    root = (1 - k * k) ** 0.25
    e = 0.5 * (1 - root) / (1 + root)
    q = e + 2 * e ** 5 + 15 * e ** 9 + 150 * e ** 13         # the nome
    order, found = 2 * SECTIONS + 1, []
    for i in range(1, SECTIONS + 1):
        above = sum((-1) ** m * q ** (m * (m + 1)) * math.sin((2 * m + 1) * math.pi * i / order) for m in range(6))
        below = 0.5 + sum((-1) ** m * q ** (m * m) * math.cos(2 * m * math.pi * i / order) for m in range(1, 6))
        w = (q ** 0.25 * above / below) ** 2
        c = math.sqrt((1 - w * k) * (1 - w / k)) / (1 + w)
        found.append((1 - c) / (1 + c))
    return found


def response(table, f):
    """In dB, at f Hz."""
    z = cmath.exp(-2j * math.pi * f / (2 * RATE))
    chains = [1, z]
    for i, a in enumerate(table):
        chains[i % 2] *= (a + z * z) / (1 + a * z * z)
    return 20 * math.log10(abs(sum(chains)) / 2 + 1e-12)


if __name__ == "__main__":
    table = fit()
    print("static const float halfband[4] = {" + ", ".join(f"{a:.8f}f" for a in table) + "};")
    kept = min(response(table, f) for f in range(0, int(KEPT) + 1, 50))
    folds = max(response(table, f) for f in range(int(RATE - KEPT), int(RATE) + 1, 20))
    print(f"/* {kept:.4f} dB up to {KEPT:.0f} Hz, {folds:.1f} dB from {RATE - KEPT:.0f} Hz up */")
