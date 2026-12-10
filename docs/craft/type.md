# Type — words on screen

In a code-drawn film the type is not a caption layer, it is a drawing like any other. It has the same problems: contrast,
timing, weight, and the question of whether it should be there at all.

## Before setting a word

Ask whether the beat wants text. A line of copy is an admission that the picture cannot carry the idea alone. That is
often true and fine — but a film where every beat is a caption is a film where nothing was designed.

Text earns its place when:

- it is **the idea** (`kinetic_type` is a medium, not a label),
- it **names** something the picture cannot (a brand, a price, a claim),
- it **measures** something (a number, a count, a comparison).

It does not earn its place when it describes what you can already see.

## Sizes at 1080p

| role | size | why |
|---|---|---|
| brand / end card | 64–96 px, weight 300–400, tracking 0.6–0.8 em | whispers; it is looked at longest |
| claim | 40–56 px, weight 500–600 | the boldest line, but not the biggest |
| supporting line | 20–24 px, weight 400–500 | must still be readable at 640 px wide |
| label (data only) | 11–13 px, weight 500, tracking 0.4 em | an axis label or a unit; never a beat number, a caption or a signature |

**Never below 19 px** for anything a viewer must read. **Never above ~100 px** — a giant word is a shout, and a shout is
what templates do.

## Tracking

Generous letter-spacing reads as expensive. Tight tracking reads as a tech product.

| feel | tracking |
|---|---|
| luxury, editorial | 0.5–0.8 em |
| modern brand | 0.3–0.5 em |
| technical, data | 0.2–0.3 em |
| a shout | 0 em — avoid |

## Two voices

Use at most two families, with a clear job split:

- **display** — the emotional voice: the brand, the claim.
- **machine** — the factual voice: numbers, labels, timecode, code. A mono or a neutral grotesque.

Three families is a mess. One family in two weights can be enough for a short film.

## The face

The house face is **Montserrat**, bundled as `montserrat-var.woff2` and copied into every new film, with Futura, Avenir
Next and Helvetica Neue behind it so the film still looks like an ad on a machine without the webfont. It is a dynamic
advertising grotesque — geometric, confident, made to be set large — not the system UI stack a browser falls back to.

Set the face once in `frame.md`, and pass it to the cinematic rig as `font` only when the film has its own. Never leave
the default to Helvetica or Arial "because it is neutral": neutral is what a document looks like, and looking like a
document is the failure.

**No rule under the type unless it is the idea.** The rig draws a hairline under the block only when the beat asks for it
(`rule: true`); no preset turns it on. A line under every line of copy is the tell of a template. The plan checker refuses
a beat whose copy asks for a rule under the words, because that is the decision being made before any code exists.

**Nothing in the corner.** No index, no timecode, no signature, no watermark. A film that numbers its own beats is
showing the viewer its storyboard; a film that signs itself is an advert for the tool that made it. A label is allowed
only when it is data — a chart's axis, a price, a measurement — and it sits where the data is, not in the corner of the
frame.

## The scrim

Text over a photograph needs separation or it will be unreadable on some frames and invisible on others.

- A **soft elliptical falloff** behind the line reads as depth of field. A hard rectangle reads as a pasted caption box and
  the eye finds its edges before the words.
- Aim for **contrast ≥ 200:1 luma range** in the band where the copy sits (measured, not guessed).
- Do not put text on a busy area and hope. Move the text, or move the picture.

## Kinetic entrances

Static type in a moving film looks dead. Every line should arrive:

| entrance | feel | use |
|---|---|---|
| rise + settle | clean, modern | most lines |
| per-letter cascade | alive, expensive | a brand name, a headline |
| brush / wipe fill | crafted, print-like | when the line is the whole beat |
| shear-straighten | energetic | short claims |
| mask reveal from behind a rule | editorial | section headings |

The rule for all of them: **a line must finish arriving at least 0.5 s before the cut.** An unfinished line is a mistake the
viewer sees.

## When type is the beat

For `kinetic_type`, the type *is* the image, so:

- make it **large** — this is the one place a 100 px word is right,
- **stack** it rather than running one long line; three short words beat a sentence,
- push the picture behind it almost to black so it reads as texture, not as a competing subject,
- give each word its own arrival, so the beat assembles instead of appearing.

Draw it with the cinematic rig, not as flat type: `VHGRID.gridCine(g, GRID, cell, { text, dur, preset }, t, { cine: VHCINE })`.
It builds the beat the way an image-to-video clip is built — a camera pushing through a lit world, dust at two depths,
bloom, a channel split, an anamorphic flare, a blade of light, grain and a cut — but in code, for nothing, and as a pure
function of `t`. Presets are the shorthand: `push` (the house move), `slam` (a one-word hit), `quiet` (the type breathes,
nothing else moves), `hold` (a card that just sits there). **Never send text to a generation model**: the rig exists so
the words are drawn, not bought.

## Accessibility

- Minimum contrast **WCAG AA** against what is actually behind it, not against black.
- Do not rely on colour alone to distinguish anything.
- Read every line out loud once. If it does not fit in the beat's duration, cut words, not time.

## Furniture

Small labels in the corners — a section index, a running timecode, a "01 / 06" — make a frame read as *designed*. They cost
almost nothing and fill the dead space that otherwise makes a film look empty. Keep them 11–13 px and put them where they
never compete with the copy.
