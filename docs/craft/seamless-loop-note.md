# Seamless loop technique — note

Not shipped code. A side experiment (Nov 2026) that proves a way to turn one short clip into a clean 30 s loop,
kept as a reference for later craft work. Do not commit the built sample or the scripts from that run; this note
is the only keep.

## The trick

Do not repeat the clip. Repeat it a few times *forward*, then play the **whole result backwards**:

```
A = 5 s forward x3, dissolved at each join   (~14.3 s)
film = A + reverse(A)                        (~28.7 s)
```

The last frame **is** the first frame, so the restart has no seam. Nothing has to match by luck.

## Three things that must be true, or it fails

1. **Flat light.** Any brightness drift becomes a slow "breathing" pulse once the shot plays both ways — visible
   even when every cut is perfect. Level the light first (`eq`), then the spread across the film stays small.
2. **Directionless motion.** Nothing travels across frame, no people, no cars, no birds, no moving sun. If the
   camera pushes or things walk left-to-right, the reverse half reads as a rewind instantly. This is the real
   constraint — the technique cannot rescue the wrong footage.
3. **No cuts at the joins.** Dissolve over each internal join; keep the turn frame-exact (drop the duplicate frame).

## Measuring whether it worked

- **First vs last frame difference** (mean absolute, `blend=all_mode=difference`). 0 = closes perfectly.
  Before the fix it was 9.18; after, 0.48.
- **Scene-score curve.** Compare the largest frame-to-frame change against the 99th percentile of ordinary
  motion. A real cut is hundreds of times normal motion; a good join sits inside it.
- **Luma curve per second.** A pulse shows as a slow swing across the whole film.

## Traps hit while building it

- **Chained `xfade` loses time.** Each fade overlaps two clips and eats duration, so three 10 s passes gave a
  19.8 s film. Measure the duration after every step; never hard-code offsets.
- **`loop=` filter returned one pass.** It silently produced 10 s instead of 30. Plain repeat-then-concat is
  reliable; `loop` is not.
- **Trim before `setpts` cuts against the old clock.** Resample the speed first, trim second, or the film
  reports 30 s and plays 28.6 s.
- **Odd frame sizes.** 1280x704 with a 44:45 pixel aspect played in ffmpeg but QuickTime refused to open it.
  Re-encode to 16:9 with a set DAR before showing anyone.
