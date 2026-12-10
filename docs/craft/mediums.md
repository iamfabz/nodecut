# Mediums — what each beat is made of

The single biggest decision in a short film, and the one most often left to habit. If you do not choose a medium per beat,
every beat becomes the same thing: a clip with a caption on it. That is what makes a film look generated.

## The set

`plan.json` allows exactly these, and the checker knows which ones feel different from each other:

| medium | best when | watch out |
|---|---|---|
| `footage` | the subject is real and the camera is the point | needs real motion; a still shot held for 3 s is a photograph |
| `image_to_video` | **the default move for any still you made. A photograph that has been on screen for a moment should start breathing** | every clip starts from a plate: make the still first with `hub_generate_plate`. Full-frame by default: it is the shot, never an inset |
| `kinetic_type` | **the words are the idea** | only if the line is short enough to read once. Never a brand's logo — a mark is an asset, not a drawing |
| `motion_graphics` | you need to show how something is built, assembled or measured | hand-drawn, so it must be designed rather than defaulted. Never a trademark or a packshot |
| `diagram` | the subject is a process, a structure or a set of parts | needs labels or it is decoration |
| `chart` | you are making a numeric claim | a bar with no number is an illustration, not an argument |
| `none` | a deliberate black frame or a pure-light beat | rare; use it as punctuation, not as filler |

## The variety rule

Three beats in a row on the **same family** is refused. The families the checker uses:

| family | members |
|---|---|
| live | `footage`, `image_to_video` — both are moving photographs |
| type | `kinetic_type`, `chart` — both are led by words or numbers |
| graphic | `motion_graphics`, `diagram` — both are drawn |

So `footage → image_to_video → footage` is still one family three times over. It will be refused, and it should be.
Generated clips do not count as variety: alternating two machine-made clips is the machine version of the caption film.

## Choosing a generated clip

The row of stills is what makes a film look like a slideshow: the right picture, held, while the voice does the talking.
So the default assumption is now the other way round — **a still you made is something you can bring to life.** A beat
that has a plate behind it is expected to move. A held frame has to justify being held.

A still earns `image_to_video` when:

- it is **already in the film** and only exists as a photograph — the object, the place, the face, the wide
- it is **the best frame you have** of a subject you cannot film, and the beat needs more than a pan
- the **motion is the turn**: something cooling, opening, filling, drifting, arriving — the thing the caption was
  describing and could not show

Ask, in this order:

1. **Is the point a word or a number?** → `kinetic_type` or `chart`. A clip behind it is a caption film.
2. **Could I draw this more clearly than I could film it?** → `diagram` or `motion_graphics`. Draw it.
3. **Do I already have the still?** → `image_to_video`. Describe the **motion only**: which way the camera pushes, what
   changes, what the light does. Do not re-describe the picture — the plate already is the picture.
4. **Is there a real thing moving that carries the idea, and I have no still?** → make the still first with
   `hub_generate_plate` (1920x1080 for a 16:9 film), look at it, then animate it. There is no clip without a plate.

**How many.** One to three is the normal range for a fifteen- to thirty-second film, and it is measured against *how many
still beats there are*, not against the whole plan. A film with five still beats and no moving ones is the failure this
section exists to prevent; a film with five moving stills that each carry a different idea is the target. Four or more
generated clips is a montage, and the checker says so.

**Full-frame, always.** A generated clip is the shot: `grid.layout: 'full'` (the default), drawn through
`VHGRID.zoneFor(g, GRID, beat, …)` with `cover`. Composing one into a cell is refused as `small_media` before a frame is
bought, because the result is a small paid picture in a corner with the rest of the frame black. If a clip is meant to be
an inset, it is not the beat — it is a layer inside a beat that already fills the frame.

**A brand's own mark is never drawn.** A logo, wordmark or packshot in `kinetic_type`, `motion_graphics`, `diagram` or
`chart` is refused: the letterforms and proportions are the brand, and a hand-drawn approximation is a knock-off. Use the
real asset the user has, or a generated still of the product animated with `image_to_video`. The checker only fires when
the beat names the film's own brand — a made-up lockup for a film that never names a trademark is a design, not a copy.

**A named product needs a reference.** "A Coca-Cola bottle" invented from a prompt with no still on record is flagged:
with nothing to look at, the model invents a bottle with the wrong label. The fix is one still of the real thing, then
`image_to_video`. A plate in `plan.plates` is the record that the reference exists.

**Cost.** p-video is priced per second: $0.04/s at 1080p (the default) and $0.02/s at 720p, so a five-second 1080p clip
is twenty cents and a ten-second one is forty. A beat under a second still buys the one-second minimum, and a beat over
ten seconds needs more than one clip. The planner prices the whole plan before anything is generated and says so in the
summary. If the plan is refused on cost, the fix is fewer clip beats, not cheaper ones.

## The chain: a moving beat is a still you brought to life

An `image_to_video` beat is not one step. It is three, and skipping the middle one is why moving beats come out wrong:

```
1. still      hub_generate_plate {prompt, aspect}   the plate: the picture, posed the way you want it
2. motion     hub_generate_clip {plateId, beatId}   animate that plate: camera move, what changes
3. draw       GEN.get(id).drawFit(g, s)             the clip's own second is (film time - where the beat starts)
```

**The beat is the clock.** `hub_generate_clip` reads the beat's `t1 - t0` and makes the clip that long (1–10 s), so the
motion matches the edit instead of a guessed five seconds. Pass `beatId` when there is more than one moving beat. A beat
longer than ten seconds needs two clips; do not stretch one.

**Describe the plate fully and the motion narrowly.** The still prompt says what the picture is — subject, framing,
light, mood. The clip prompt says only what *moves*: "slow push in, steam rising faster, the light cools". Saying what
the picture already shows fights the model and it drifts away from the plate you chose.

**The plate sets the shape.** p-video has no aspect argument: a 1920x1080 plate makes a 16:9 clip and a 1080x1920 plate
makes a 9:16 clip. Make the plate in the film's shape — 16:9 by default, 9:16 only when the film is for vertical social.

**Two shots of the same idea share a plate, not a prompt.** If a beat needs two moving shots, make one plate and animate
it twice with different motion — or animate a plate and let a drawn beat separate them. A second clip invented from
words shares nothing with the first: different subject, different light, different lens, and next to each other it reads
as a montage.

**A beat with no clip yet still has to draw.** Write the fallback alongside the clip, so the film is watchable while the
clip is being made and a failed bake is a designed panel rather than a black frame. `templates/new-film/film.js` shows
the pattern.

**Planning without a still is a promise, not a plate.** `hub_plan` can accept `image_to_video` before any still exists.
That is fine as a plan, but the still is then the first thing to make — before writing that beat in `film.js`, because a
beat written against a clip that does not exist is a hole in the render.

## Choosing

Ask these in order:

1. **Is the point of this beat a word?** → `kinetic_type`. The line *is* the image; do not put a clip behind it and call
   that a design. Draw it with `VHGRID.gridCine` + `vhcine.js` (camera, dust, bloom, flare, grain), not flat type and
   never a generated clip: the rig is free and the words are never sent to a model.
2. **Is the point a number or a comparison?** → `chart`. Two bars prove a claim in half a second; a portrait never does.
3. **Is the point how something works, or what it is made of?** → `diagram` or `motion_graphics`.
4. **Is the point something real moving — heat, steam, liquid, a hand, a place?** → `image_to_video`: make the still
   with `hub_generate_plate` if you do not have it, then animate it. See *Choosing a generated clip* above.
5. **Is the point the object or the place itself?** → `footage` if you have it. If you do not, make a still and animate
   it with `image_to_video` — a plate you chose is closer to the film than a clip invented from words.
6. **Is the point the build of the brand itself?** → `motion_graphics`. A lockup assembling around the product *is* the
   product demo.

## Patterns that work

**The reveal ladder** — start literal, then draw, then type, and never two moving photographs in a row:

```
image_to_video → diagram → kinetic_type → motion_graphics
```

**The argument** — alternate claim and evidence, so the film never says the same thing twice in a row:

```
kinetic_type → chart → image_to_video → diagram
```

**The portrait** — one subject, four ways of looking at it (the two clips are separated by a drawn beat, because beside
each other they are one medium):

```
image_to_video (wide) → motion_graphics (its parts) → image_to_video (close) → kinetic_type (its name)
```

**The recipe** — a real thing shown, then explained in a drawing, then named in type:

```
image_to_video (the action) → diagram (why it works) → kinetic_type (the rule)
```

## Patterns that fail

- **The caption film.** Every beat a clip with a line of text at the bottom. The text is doing all the work and nothing on
  screen is designed. This is the failure the checker exists for.
- **The montage.** Three or more generated clips in a row, or a film that alternates clips to look varied. Generated clips
  are all the same family on purpose: the picture changes, the film does not.
- **The stock-film.** Every beat a generated clip because it was one tool call. Every clip is plausible and none of them
  is about anything.
- **The slideshow.** Same medium, different pictures. Changing the picture is not changing the beat.
- **The texture film.** Every beat is an abstract dark shot because the footage was easy to generate. Beautiful, and it
  says nothing.
- **The empty diagram.** A `diagram` beat with no labels, or a `chart` with no numbers. Drawn is not the same as designed.
- **The postage stamp.** A generated clip or the hero drawn small inside a cell while the rest of the frame stays empty.
  The money was spent and the shot is a thumbnail. Full-frame or don't buy it.
- **The drawn logo.** Code asked to redraw a brand's mark — the red disc, the ribbon, the script — and producing a
  knock-off. A trademark is a file, not a shape.

## Writing a beat that holds

Whatever the medium, a beat needs three things or it reads as filler:

- **a purpose** — the `why` line, in your own words, saying what the beat does for the viewer
- **a payoff** — what is different at the end of the beat than at the start
- **a support** — one secondary element that keeps the frame alive: a rule, a counter, a second layer, a small index label

A beat with a purpose but no payoff is a static frame. A beat with a payoff but no support is a diagram with a hole in it.
