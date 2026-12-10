# NodeCut — the 38-second promo

**[▶ Watch `nodecut-promo.mp4`](nodecut-promo.mp4)** (6.4 MB, 1920×1080, 30 fps, 37.5 s)

![The wordmark hold at the end of the film](poster.jpg)

This is the film NodeCut's own craft notes ask for, made the way NodeCut asks for it: written as a
page that draws every frame from `t`, cut on the beat, and captured from the running app rather than
drawn as a fake.

## What it shows

| | |
|---|---|
| **0:00 – 0:05** | The mark draws itself, the wordmark crystallises. |
| **0:05 – 0:11** | The projects grid — seven films, one folder, 3.6 GB on disk, 613 MB reclaimable. |
| **0:11 – 0:17** | The review page: the light finds the live preview. Watch first, render later. |
| **0:17 – 0:23** | A note lands on an exact frame, with the reticle on the frame it names. |
| **0:23 – 0:28** | Timeline travel into a partial re-render: only the seconds that changed. |
| **0:28 – 0:32** | The render dialog, field by field, with each quality's price on screen. |
| **0:32 – 0:38** | The UI strips away, the wordmark holds. |

## How it was made

- **Picture:** Remotion, 1124 frames at 30 fps. Every motion is a pure function of the frame — no
  `Date.now()`, no `Math.random()` — so a re-render at any frame matches the master exactly.
- **Timing:** cut to a 122 BPM bed. Shot starts are beat indices (`beatF(n)`), not magic frame
  numbers, and the three whole-frame slams are the only ones that hit the frame as an event.
- **Footage:** real 2× screenshots of NodeCut's own surfaces (projects, review, notes, render), used
  as textures, with the film's own overlays on top. Screenshots were retouched only for transient UI
  state, never to invent a feature.
- **Design:** NodeCut's own tokens — `#0a0a0c` canvas, `#38bdf8` accent, `#a68cff` violet, glass
  borders, Montserrat / Open Sans / a mono for numbers.
- **Sound:** CC0 Freesound cues pinned to the same beats the picture uses, plus a music bed. Two
  masters exist: the bed mix (−14.1 LUFS, −1.0 dBTP) and an SFX-only cut for anyone who wants to
  lay their own music under it.
- **Captions:** 60 px mono strips in the app's own info-strip voice, held clear of the bottom edge
  so they never sit on the thing being described.

The project lives outside this repo (a Remotion workspace); this folder keeps the deliverable and
the poster for the README.
