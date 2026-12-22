# SPDX-License-Identifier: GPL-3.0-or-later
"""Prints the tables of oscillators.c: of round_jump(), what to add to a sawtooth's samples near its jump so that it aliases
less, and of round_corner(), the same for a triangle's corners.

    uv run --with numpy python tools/fit_round_jump.py

A jump sampled as it is contains every frequency, and those above half the sample rate fold back as wrong tones. So the
jump is rounded: smoothed by a short pulse, up to REACH samples each side, that keeps what is heard and removes what
would fold back below 16 kHz. The pulse is a cubic polynomial in each sample's stretch, fitted by least squares on its
spectrum. The table holds twice its integral from t samples after the jump to REACH: 1 at the jump, 0 at REACH.

A triangle is the integral of a square, so its corners take the integral of that table, again from t to REACH.
"""
import numpy as np

RATE = 44100.0
REACH = 4                    # samples each side of the jump
DEGREE = 3                   # of the pulse: its integral has one more
KEPT = 16000.0               # Hz: flat up to here, and nothing may fold back below it
FLATNESS = 0.01              # how much an uneven response counts against aliasing


def hearing(f):
    return f ** 2 / (f ** 2 + 38.0 ** 2) * (1 + 0.585 * f ** 2 / (f ** 2 + 1500.0 ** 2))


def fit():
    """The pulse: a row of coefficients, lowest power first, for each sample's stretch of its right half."""
    fine, terms = 200, DEGREE + 1
    t = (np.arange(REACH * fine) + 0.5) / fine
    piece = t.astype(int)
    basis = np.stack([np.where(piece == p, (t - p) ** d, 0) for p in range(REACH) for d in range(terms)], 1)
    kept = np.arange(0, KEPT + 1, 250)
    high = np.arange(RATE - KEPT, RATE * 5, 250)
    folded = np.abs(high - RATE * np.round(high / RATE))
    high, folded = high[(folded > 0) & (folded < KEPT)], folded[(folded > 0) & (folded < KEPT)]
    f = np.concatenate([kept, high])
    wanted = (f <= KEPT).astype(float)
    # a sawtooth's harmonics fall as 1/f, and what folds back counts as it is heard
    weight = np.concatenate([np.full(len(kept), FLATNESS), hearing(folded) * 2000 / high])
    response = 2 * np.cos(2 * np.pi * np.outer(f / RATE, t)) @ basis / fine
    # exactly: an area of 1, no steps between the stretches or at the end, and a flat top
    rules, values = [2 * basis.sum(0) / fine], [1.0]
    for p in range(REACH):
        rule = np.zeros(REACH * terms)
        rule[p * terms:(p + 1) * terms] = 1
        if p + 1 < REACH:
            rule[(p + 1) * terms] = -1
        rules.append(rule)
        values.append(0.0)
    top = np.zeros(REACH * terms)
    top[1] = 1
    rules, values = np.array([*rules, top]), np.array([*values, 0.0])
    a = response * weight[:, None]
    system = np.block([[a.T @ a, rules.T], [rules, np.zeros((len(rules), len(rules)))]])
    solution = np.linalg.lstsq(system, np.concatenate([a.T @ (wanted * weight), values]), rcond=1e-14)[0]
    return solution[:REACH * terms].reshape(REACH, terms)


def table(pulse):
    powers = np.arange(1, DEGREE + 2)
    areas = (pulse / powers).sum(1)
    areas /= 2 * areas.sum()
    return np.array([[2 * areas[p:].sum(), *(-2 * pulse[p] / powers)] for p in range(REACH)])


def corners(jump):
    """The integral of the jump's table, from t samples after the corner to REACH."""
    powers = np.arange(1, jump.shape[1] + 1)
    areas = (jump / powers).sum(1)
    return np.array([[areas[p:].sum(), *(-jump[p] / powers)] for p in range(REACH)])


if __name__ == "__main__":
    jump = table(fit())
    for name, rows in (("rounding", jump), ("cornering", corners(jump))):
        print(name)
        for row in rows:
            print("    {" + ", ".join(f"{v:.8f}f" for v in row) + "},")
