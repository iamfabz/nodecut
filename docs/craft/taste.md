# Taste — committing to a look, and banning the rest

A film that has not chosen a look gets one by default, and the default is the same for everyone: centred text, a soft
gradient, everything fading in. The fix is not more decisions — it is **fewer, made earlier, and written down.**

## The design read

Before a palette, before a font, say what the film is *supposed to feel like*, and why. One paragraph, specific, tied to the
audience and the promise:

> Premium expert explainer: calm authority, high trust, low ornament. The viewer should feel they are being told something
> true by someone who does not need to raise their voice.

> Youth science short: bright, curious, kinetic. Make the invisible feel tactile. Nothing should sit still for more than a
> second.

A weak read is where the rest of the film goes wrong: "modern and clean" is not a read, it is an absence of one.

## Three dials

Set these before you design anything. They stop the film drifting:

| dial | low | mid | high |
|---|---|---|---|
| **visual variance** | one tight system, repeated grammar | scene families, each with a look | every beat a different visual mode |
| **motion intensity** | calm holds, small transitions | clear accents and reveals | fast kinetic language, frequent direction changes |
| **information density** | one idea per frame | idea + support detail | layered diagrams, callouts, numbers |

A 20-second luxury ad might be variance 2, motion 3, density 2. A social explainer might be 4, 5, 4. Write the three
numbers in `frame.md` and hold to them.

## One look, written down

`frame.md` in the project holds:

- **palette** — 4–6 hex values, each with a role, never pure black or pure white
- **type** — two families, each with a job, and the sizes you will actually use
- **materials** — what the film is *made of*: glass, paper, ink, light, grain, chrome
- **motion register** — the entrance habit (snappy expo, springy overshoot, slow float, hard cuts)
- **the ban list** — see below

## The ban list

The part most people skip, and the part that makes films look different from each other.

Ban, explicitly:

1. **the generic AI look** — purple/blue gradients, glassmorphism cards, Inter as a display face, everything fading in at the
   same speed, centred text stacks on nothing;
2. **every look already used in this project folder** — open the other films and read their `frame.md`. If a film there is
   "warm amber, wide-tracked Helvetica, dark", then this one cannot be. Reusing a family is fine; reusing palette + type +
   signature technique is not;
3. **anything the user said they are tired of.**

A good ban list names hexes, not vibes: *"no `#6C63FF`–`#4A00E0` gradients, no white cards with blur, no Inter Display."*

## A film of words is not a look

Six cards in the same font is not a design system; it is a slideshow with a typeface. In a short film, an ad or anything
claiming cinematic treatment, more than 60 % text-led beats is refused outright — before a frame is drawn. If a plan needs
that many words, it needs a visual beat: a diagram, motion graphics, footage, a generated shot. The words can stay; they
just cannot be the only thing there is.

The same rule has a per-beat version: **a brand's mark is a file, not a drawing.** A logo, wordmark or packshot is never
rebuilt from shapes in `kinetic_type` or `motion_graphics` — it is the real asset, or a still of the product animated with
`image_to_video`. A hand-drawn approximation is a knock-off, and it is the fastest way to make a film look cheap.

## What actually makes a look feel designed

- **One accent, used rarely.** An accent that appears on every beat is the base colour.
- **A material, not a style.** "Backlit amber glass" produces decisions. "Clean and modern" produces nothing.
- **Consistency of grade.** One grade over the whole film, including the graphics and any data label, so they belong to
  the same lens.
- **Deliberate imperfection.** Grain, a slight vignette, a 4-frame burn on the cuts. Perfect frames look synthetic.
- **Nothing in the corners.** No section label, no timecode, no frame counter, no signature. A film that numbers its own
  beats is showing the viewer its storyboard. Dead space is composition: leave it, or move the subject into it.

## Filling the frame

A frame with a subject and nothing else looks like a template. Give every frame a second layer — a layer of the
**subject's world**, never a mark drawn around it:

| layer | example |
|---|---|
| a measure | a baseline under a chart, a scale beside the object — attached to data, not floating |
| a second subject | a hand entering frame, a reflection, the thing behind the thing |
| a gauge | a number that climbs, a bar that fills — measuring something real |
| light | a warm pool behind the subject, a rim that travels |
| texture | condensation, dust, a surface that catches the light |

Two of these per beat is plenty. Five is noise. A rule, a ring or a label is not a layer: it is furniture, and the plan
checker refuses it before the code that would draw it exists.

## The test

Hold the finished frame at arm's length and squint. If you can see the hierarchy — one thing dominant, one supporting, the
furniture receding — the composition works. If everything is the same weight, nothing is designed.
