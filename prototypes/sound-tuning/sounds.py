"""PROTOTYPE. The stabs and leads to judge: what one would write in Strudel, and the numbers behind it. Only what the Device is decided to have, except where `new` says so."""
TECHNO, TRANCE, GARAGE, PUNK = 60/134/4, 60/138/4, 60/132/4, 60/176/4
def fz(a): return dict(fuzz=2, fk75=3*25**a, fgain=1.3, low=.22, tone=.34)      # .fuzz(a): 3 to 75 times, level about the same
def chords(times, ln, f): return [(t, ln, f(i, t), .75 if i % 2 else 1.) for i, t in enumerate(times)]
def mono(m, step, ln, up=0): return [(i*step, ln*(2 if i % 8 == 6 else 1), (n+up,), .85 if i % 4 else 1.) for i, n in enumerate(m) if n]
RIFF = [52,0,52,55,0,52,50,0, 52,0,52,58,0,57,55,0, 52,0,52,55,0,52,50,0, 47,0,50,52,0,64,62,59]
ARP = [69,72,76,81,76,72,69,76, 69,72,77,81,77,72,69,77, 67,72,76,79,76,72,67,76, 67,71,74,79,74,71,67,74]
SY = dict(a=.001, sub=0, drv=1.76)
# key: title, hint, kit, backing (patch, pattern), bars, step length, oscillator, numbers, notes, space (delay, room, time in 16ths, feedback, tail), code
STABS = {
 'rave': ('Rave stab', 'largo, luminoso, da mani in alto', 'techno', 'linefuzz', 2, TECHNO, 'super', SY | dict(stereo=1, cut=2600, res=.35, env=1.5, fdec=.10, d=.5, s=.5, r=.05, hpf=160),
   chords((0,3,6,10,16,19,22,27), 1.1, lambda i, t: tuple(n+(3 if t >= 22 else 0) for n in (45,57,60,64,69))), (.25, .25, 3, .4, .86),
   'chord("<Am Cm>").voicing().s("supersaw").lpf(2600).lpenv(1.5).lpd(.1)\n  .decay(.5).sustain(.5).hpf(160).delay(.25).room(.25).lino()'),
 'grind': ('Grinding stab', "tutto l'accordo in un fuzz leggero", 'techno', 'line', 2, TECHNO, 'saws', SY | fz(.35) | dict(cut=1700, res=.45, env=1.8, fdec=.09, d=.4, s=.2, r=.06),
   chords((2,5,8,11,14,18,21,24,27,30), 1.1, lambda i, t: tuple(n+(-2 if t >= 24 else 0) for n in (45,57,64,67))), (.2, .2, 3, .35, .84),
   'note("[a2,a3,e4,g4]").s("supersaw").unison(3).lpf(1700).lpenv(1.8).lpd(.09)\n  .decay(.4).sustain(.2).fuzz(.35).delay(.2).room(.2).lino()'),
 'wreck': ('Wrecked stab', 'fuzz pesante su ottava e quinta', 'punk', 'punkbass', 2, PUNK, 'saws', SY | fz(.85) | dict(cut=2400, res=.5, env=1.2, fdec=.12, d=.5, s=.6, r=.05),
   chords((0,3,6,8,12,16,19,22,26,28), 1.8, lambda i, t: tuple(n+(0,0,3,5,-2)[int(t)//8 if t < 28 else 4] for n in (40,47,52))), (0, .15, 3, .3, .8),
   'note("[e2,b2,e3]").s("supersaw").unison(3).lpf(2400).lpenv(1.2).lpd(.12)\n  .sustain(.6).fuzz(.85).room(.15).lino()'),
 'dub': ('Dub chord', 'scuro, echi lunghi', 'techno', 'line', 2, TECHNO, 'saws', SY | dict(cut=480, res=.6, env=2.2, fdec=.14, a=.003, d=.5, s=0, r=.25, hpf=180),
   chords((3,11,14,19,27), 1.6, lambda i, t: (57,64,67,71,72)), (.75, .45, 3, .62, .9),
   'note("[a3,e4,g4,b4,c5]").s("supersaw").unison(3).lpf(480).lpq(12).lpenv(2.2).lpd(.14)\n  .decay(.5).sustain(0).release(.25).hpf(180).delay(.75).delayfeedback(.6).room(.45).lino()'),
 'organ': ('Organ stab', 'FM corta, 2-step', 'garage', 'garage', 2, GARAGE, 'fm', dict(filt=0, cut=2600, res=.2, env=1.4, fdec=.07, a=.001, d=.35, s=.12, r=.08, drv=1.3, fmi=.9, fmh=2, fmenv=2.2, sub=0, dist=.6, hpf=150),
   [(t, 1.2, c, .8 if i % 2 else 1.) for i, (t, c) in enumerate(((2, (53,56,60,63)), (5, (53,56,60,63)), (10, (53,56,60,63)), (13, (51,55,58,62)), (18, (49,53,56,60)), (21, (49,53,56,60)), (26, (51,55,58,62)), (29, (51,55,58,62))))], (.3, .35, 3, .45, .86),
   'chord("<Fm7 Eb^7 Db^7 Eb^7>").voicing().s("sine").fm(.9).fmh(2).fmenv(2.2).fmdecay(.08)\n  .lpf(2600).decay(.35).sustain(.12).distort(.6).delay(.3).room(.35).lino()'),
 'hoover': ('Hoover', 'scivola verso la nota. Richiede un controllo in più, penv, non ancora deciso', 'techno', 'linefuzz', 2, TECHNO, 'super', SY | dict(stereo=1, cut=2200, res=.5, env=1.0, fdec=.3, a=.002, d=.6, s=.8, r=.12, penv=-7, pdec=.045, dist=1),
   chords((0,6,10,16,22,27), 2.6, lambda i, t: tuple(n+(-2 if t >= 22 else 0) for n in (45,57,64))), (.2, .3, 3, .4, .88),
   'note("[a2,a3,e4]").s("supersaw").lpf(2200).lpq(8).lpenv(1).sustain(.8).release(.12)\n  .penv(-7).pdecay(.05).distort(1).delay(.2).room(.3).lino()'),
}
LEADS = {
 'saw': ('Fuzz saw', 'una sola sega, fuzz pesante', 'punk', 'punkbass', 4, PUNK, 'saw', SY | fz(.8) | dict(cut=3200, res=.45, env=1, fdec=.2, d=.6, s=.85, r=.05), mono(RIFF, 2, 1.9), (.35, .2, 1.35, .4, .84),
   'note("e3 ~ e3 g3 ~ e3 d3 ~").s("sawtooth").lpf(3200).lpenv(1).lpd(.2)\n  .fuzz(.8).delay(.35).delaytime(.115).room(.2).lino()'),
 'pulse': ('Fuzz pulse', 'cavo e nasale, fuzz più leggero', 'punk', 'punkbass', 4, PUNK, 'pulse', SY | fz(.45) | dict(cut=2600, res=.6, env=1.4, fdec=.16, d=.6, s=.8, r=.05), mono(RIFF, 2, 1.9), (.35, .2, 1.35, .4, .84),
   'note("e3 ~ e3 g3 ~ e3 d3 ~").s("pulse").pw(.38).lpf(2600).lpq(10).lpenv(1.4).lpd(.16)\n  .fuzz(.45).delay(.35).delaytime(.115).room(.2).lino()'),
 'scream': ('Screaming ladder', 'filtro ladder vicino al limite, poi distort', 'techno', 'line', 2, TECHNO, 'saw', SY | dict(filt=1, cut=900, res=.88, env=2.6, fdec=.13, d=.5, s=.7, r=.05, drv=2.2, dist=1.6), [(i, .8 if i % 3 else 1.7, (n,), 1. if i in (0,3,8,11,14,19,24,27) else .6) for i, n in enumerate([57,57,69,57,60,57,57,67,57,69,57,55,57,60,67,69]*2)], (.3, .2, 3, .45, .85),
   'note("a3 a3 a4 a3 c4 a3 a3 g4").s("sawtooth").ftype("ladder").lpf(900).lpq(30)\n  .lpenv(2.6).lpd(.13).drive(.7).distort(1.6).delay(.3).room(.2).lino()'),
 'trance': ('Trance lead', 'supersaw pulita, molto spazio', 'trance', None, 4, TRANCE, 'super', SY | dict(stereo=1, cut=4200, res=.3, env=.8, fdec=.2, d=.5, s=.6, r=.10, hpf=250), [(i*2, 1.7, (n,), .85 if i % 4 else 1.) for i, n in enumerate(ARP)], (.45, .4, 3, .5, .89),
   'note("a4 c5 e5 a5 e5 c5 a4 e5").s("supersaw").lpf(4200).lpenv(.8).lpd(.2)\n  .sustain(.6).release(.1).hpf(250).delay(.45).room(.4).lino()'),
 'metal': ('FM lead', 'metallico, ringhiante', 'techno', 'linefuzz', 4, TECHNO, 'fm', dict(filt=0, cut=3800, res=.4, env=.8, fdec=.2, a=.001, d=.5, s=.8, r=.05, drv=2.2, sub=0, fmi=2.2, fmh=.5, fmenv=1.2, dist=1), mono(RIFF, 2, 1.9, 5), (.3, .25, 3, .45, .85),
   'note("a3 ~ a3 c4 ~ a3 g3 ~").s("sine").fm(2.2).fmh(.5).fmenv(1.2).fmdecay(.08)\n  .lpf(3800).distort(1).delay(.3).room(.25).lino()'),
}
