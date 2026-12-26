# SPDX-License-Identifier: GPL-3.0-or-later
"""The limits of the sound, in dB: past one of them a PR is blocked. They are those of docs/spec/first-release.md, set in
https://github.com/spippoli/strudelino/issues/31, and test_sound.py checks that the two agree. A sound that misses one is
improved: the limit does not move."""

ALIASING = {                                       # the kind of sound: the limit, up to this MIDI note
    "without fuzz": (-60, 88),
    "with fuzz": (-55, 88),
    "FM": (-55, 69),
}
NOISE = -90
ZIPPER = -80                                       # the cutoff jumping every 10 ms

# Not in the spec
LEVEL_SPREAD = 1.0                                 # between the notes of one sound
SLOPES = {"white": 0, "pink": -3, "brown": -6}     # of the noises, in dB an octave
SLOPE_OFF = 0.3                                    # how far from it a noise may be
BAND_OFF = 1.5                                     # and one of its octaves from the straight line
DRUM_LEVEL_OFF = 1.0                               # how far a drum loop may be from the prototype's level
SAME = -60                                         # a render this close to the approved one has not changed


def spec_rows():
    """The spec's table, from the numbers above."""
    names = {"without fuzz": "Aliasing without fuzz", "with fuzz": "Aliasing with fuzz", "FM": "Aliasing of FM"}
    rows = [(f"{names[kind]}, up to note {note}", limit) for kind, (limit, note) in ALIASING.items()]
    return [*rows, ("Noise", NOISE), ("Zipper noise, cutoff jumping every 10 ms", ZIPPER)]
