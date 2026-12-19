"""PROTOTYPE. Aliasing of the fuzz on steady saws through filter C, at 1x / 2x / 4x. Run: uv run --with numpy python fuzz_alias.py"""
src = open('build.py').read(); a = src.index('combos ='); b = src.index('# ---- measurements'); c = src.index("F = 'ABCD'")
exec(src[:a] + src[b:c])
for kind, name in ((1, 'light'), (2, 'heavy'), (3, 'octave'), (4, 'torn')):
    for note, cut in ((33, 1500), (45, 1500), (52, 4000), (64, 4000), (76, 4000)):
        f0 = 440 * 2 ** ((note - 69) / 12)
        print(f'{name:7} note {note}', *('%7.1f' % inharmonic(run('tone', 0, 2, 1, o, note, cut, .5, 3, 2.9, kind), f0) for o in (1, 2, 4)))
