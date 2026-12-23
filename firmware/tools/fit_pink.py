# SPDX-License-Identifier: GPL-3.0-or-later
"""Prints the table of the pink noise in oscillators.c: white noise through a few one-pole low-passes, added together.

    uv run --with numpy python tools/fit_pink.py

Each low-pass falls by 6 dB an octave above its own corner. With corners evenly spaced on a logarithmic scale, the right
gains make their sum fall by 3 dB an octave. The gains are fitted on the response's logarithm, from LOWEST to HIGHEST.
"""
import numpy as np

RATE = 44100.0
CORNERS = np.geomspace(12.0, 9000.0, 6)      # Hz
LOWEST, HIGHEST = 20.0, 18000.0              # Hz
LEVEL = 0.518                                # the amplitude response at 1 kHz: Strudel's own pink against its white


def fit():
    """The poles and gains, and how far from -3 dB an octave the sum is at worst, in dB."""
    poles = np.exp(-2 * np.pi * CORNERS / RATE)
    f = np.geomspace(LOWEST, HIGHEST, 400)
    z = np.exp(-2j * np.pi * f / RATE)
    parts = (1 / (1 - poles[:, None] * z)).T
    wanted = LEVEL * np.sqrt(1000.0 / f)
    logs = np.log((1 - poles) * LEVEL)
    for _ in range(200):                     # Gauss-Newton on the logarithm of positive gains
        total = parts @ np.exp(logs)
        slope = ((parts * np.exp(logs)) * (total.conj() / abs(total) ** 2)[:, None]).real
        logs += 0.5 * np.linalg.lstsq(slope, np.log(wanted / abs(total)), rcond=None)[0]
    gains = np.exp(logs)
    return poles, gains, 20 * np.log10(abs(parts @ gains) / wanted)


if __name__ == "__main__":
    poles, gains, off = fit()
    for pole, gain in zip(poles, gains):
        print(f"    {{{pole:.7f}f, {gain:.7f}f}},")
    print(f"within {abs(off).max():.2f} dB")
