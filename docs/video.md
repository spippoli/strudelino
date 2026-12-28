# The video

A plan for the one video of the first release: 75 seconds, the code on strudel.cc and the FM-1 moving each other. The sound is the FM-1's own, over USB. Short English
captions, no voice ([why](https://github.com/spippoli/strudelino/issues/37)). One person films it, with a phone and the computer.

**The code is [Four knobs](../site/examples/knobs.js)**, as it is on the Examples page: one line to add, four sliders with a comment each, two Blocks to mute, and a sound for the keys.
It all fits on one screen. The shots that have a knob or a mute were rehearsed in the simulator. Nothing was filmed yet.

## The shots

The code is above, the FM-1 below, both in every shot. At 126 bpm a bar lasts 1.9 seconds, so a shot is 4 to 7 bars: change on the first beat of one.

| Seconds | What the hands do | What is seen | Caption |
|---|---|---|---|
| 0–7 | KNOB 1 slowly up. The music already plays | the slider, the number and the row on the FM-1's screen move together | **This knob moves the code** |
| 7–14 | Stop. Select the line `await import(…)` with the mouse | that line, marked | **Strudel, plus one line** |
| 14–21 | Ctrl+Enter. Hands off | the notes light up in the code, and the four rows come on the FM-1 | **Every sound is made in the FM-1** |
| 21–35 | KNOB 1 from dark to bright, then KNOB 2 | `lpf`, then `lpq` | **Four knobs, four sliders** |
| 35–42 | KNOB 3 up, and back | `distort` | none |
| 42–49 | On the computer, change `bd*4` to `bd*8`. Ctrl+Enter | the kick doubles | **Change the code while it plays** |
| 49–59 | FX: the bass goes. FX: it is back. Then SEL, twice, for the drums | `acid:` becomes `_acid:` in the code | **Buttons mute** |
| 59–68 | SEL, so that the drums go. Play four or five keys, slowly | the keys, with the sound of the bass | **The keys play the same sound** |
| 68–75 | PLAY: silence. Hands away | the last picture stays | **Strudelino. A free firmware for the FM-1, experimental** and the site's address |

Film the whole of it two or three times without a stop, then each shot again by itself. The best shots are often in the long takes.

## Before filming

1. The FM-1 charged, wiped, on a plain dark table. Light from one side, and none that shines on its screen.
2. Open the example: from the site, once the Library is published. Before that `node bench/site.mjs --library X.Y.Z`, with the version that will be published: the line in the picture
   must be one that works later.
3. In that window only strudel.cc: no other tabs, bookmarks or account picture. Notifications off, on the phone too. Close Strudel's panel on the right, and in its settings make the
   text larger, until the code fills the width.
4. The phone on a stand, sideways, straight above the FM-1 or a little in front. Fix its focus and its exposure on the FM-1's screen, or they change at every light. 1080p, 30 frames a second.

## Picture and sound

- **The computer**: [OBS](https://obsproject.com/) takes the window and the sound in one file, so the two are already together. Add the window, and as audio input `Strudelino FM-1`: the
  [USB recording](https://spippoli.github.io/strudelino/problems/#record-the-fm-1). Take away the computer's own sound and the microphone. MASTER does not change that recording, so keep it low.
- **The phone** films the FM-1 and hears it from a speaker. That sound is only for the editing.
- **Together**: in any video editor put both files one above the other, and move the phone's until its kicks fall on those of the USB sound. Do it for each shot by itself, not
  once for all: the clocks drift apart. Then silence the phone.
- **Check**: the slider and the hand must move together. If the hand is late, move the picture and never the sound.
- No other effect on the sound, and nothing that was not played there: people will judge the FM-1 by it. Bring it to about -14 LUFS.

## The files

| For | File |
|---|---|
| r/MVaveFM1, and a video site for the links | 1920×1080, 30 frames a second, MP4 with H.264 and AAC |
| The Tidal Club forum and the Elektronauts thread | the link to it |
| `#strudel` on the TidalCycles Discord | a copy below 10 MB, which also free accounts can send |

```sh
ffmpeg -i video.mp4 -vf scale=1280:-2 -c:v libx264 -preset slow -b:v 850k -maxrate 1000k -bufsize 2000k -c:a aac -b:a 128k -movflags +faststart small.mp4
```

Captions are part of the picture: a video starts silent in most places. Large, two lines at most, at least three seconds each. Look at it once on a phone, without sound.
The limits of each place change: read them when the posts are written.

The video goes out with the public beta, and it is the owner's to publish.
