# Composition — decide the frame once, then put every beat inside it

## TLDR

The frame is cut into a grid of named cells before anything is made. Every beat gets one cell and draws inside it.
One composition for the film, not a new one per beat. The grid is drawn as an image (`shotgrid.png`) before a single
still or clip is generated, and the hub refuses generation until that image exists.

There is one exception, and it is the one people get wrong: **generated media and the hero moment are full-frame.** A
paid clip is the shot, not a picture in a corner. Its cell still records where it sits in the walk, but it draws over
the whole frame.

## Why

A film that looks amateur is usually not badly drawn. It is composed differently on every beat: the subject drifts, the
words land wherever the last beat left them, nothing lines up with anything, and the eye has to re-find the frame every
few seconds. That is the visual equivalent of a band where everyone is playing in a different key.

A senior editor does not solve this per shot. They decide the frame, then every shot is cut to fit it.

## The grid

Rows are letters, columns numbers. A 3×3 grid:

```
A1  A2  A3
B1  B2  B3
C1  C2  C3
```

`B2` is the centre. The four corners and four edges are the rest. That is enough: nine places is more composition than
most one-minute films use.

## The six rules

1. **One cell per beat, and the cell is written down.** `plan.json` carries `grid.cell` on every beat. Do not invent a
   position in `film.js` that the plan does not have.
2. **Generated media and the hero are full-frame.** `image_to_video`, `text_to_video` and any `hero_moment` beat carry
   `grid.layout: 'full'` (the default) and cover the whole frame. An explicit `layout: 'cell'` on one of them is refused
   as `small_media` — that is the postage-stamp film: one small paid shot in a corner and a black frame around it.
3. **Draw through the grid.** `VHGRID.zone(g, GRID, 'B2', (g, cell) => …)` clips the canvas to the cell, so the picture
   physically cannot spill. A word beat goes through `VHGRID.gridCine(...)`, which puts a camera in front of the type and
   still sizes it to fit the cell; `gridKinetic(...)` is the fallback, not the default. For a beat that knows its own
   layout, `VHGRID.zoneFor(g, GRID, beat, …)` is the call: it reads `grid.layout` and does the right thing.
4. **Never repeat a cell three beats running.** The planner walks the grid so neighbours differ. Three beats in one place
   is a slideshow with a fixed camera.
5. **The hero moment is `B2`.** The centre is the strongest place in the frame. Spend it once, on the beat the film is
   for — the product, the face, the number. If everything is centred, nothing is.
6. **No frame inside the frame.** A stroked rectangle, a ring around the subject, a border tracing the shot — that is a
   slide border, not a shot, and the plan checker refuses a beat whose copy asks for one. The frame is already the frame.
   If the subject needs isolating, do it with light, depth, a crop or the edit, never with a line drawn on the picture.

## What good looks like

- The subject sits **on** a third or the centre, not near it. Near is what looks like an accident.
- Type stays inside the safe area, which the grid image draws for you. Nothing important within ~5% of any edge.
- A wide shot breathes: the subject occupies one cell and the rest is space. A close-up fills its cell and nothing else.
- A generated clip fills the frame, edge to edge, and is drawn with `cover`, never `contain` — a letterboxed clip is a
  paid shot with black bars around it.
- Consecutive beats that share a subject keep it in the **same** cell, so the cut reads as a cut and not as a jump.
  Consecutive beats that change subject move cell, so the change reads as a change.

## The check

Open `shotgrid.png` in the project folder. It shows every cell, every beat's timecode and the cell it lives in, the
full-frame beats as a band over the grid (not a chip in a cell), and the signature that generation is gated on. If a
beat's chip is not in the place the film puts it, the film and the plan have drifted — fix the plan, rebuild with
`hub_shotgrid({rebuild:true})`, then fix the code.

A render also lints the source: a film that never loads `vhgrid.js`, never names a plan beat, loads `contain` and never
`cover`, or leaves sound on disk that it never loads, gets a note on the job. And after the render, a few frames are
measured across the film: if half of them are near-black or a single flat colour, the job says so, with the times. A
film that renders cleanly can still be empty; that check is the one that catches it.
