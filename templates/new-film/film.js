// A new film, written as code. Start here; see docs/PROJECT-CONTRACT.md (NodeCut folder) for the rules.
//
//   window.renderOut(t)  must draw second t of the film synchronously on the fixed-size canvas (#c, 1920x1080)
//   window.READY = true  once every asset is loaded (images, fonts, …)
//   window.VH_SCENES     the film's scenes [{name, t0, t1}] — they show up on NodeCut's timeline
//
// Golden rule: the picture is a pure function of t (no Date.now(), no state carried from frame to frame, no unseeded
// Math.random()). Then the live preview can jump anywhere, frame stepping works, and a partial re-render of one chunk
// matches its neighbours exactly.
//
// The craft library (engine-hooks/vhcraft.js — 22 easing curves, keyframe tracks, beat pulses, crossfade/wipe/slide/iris,
// scrim/vignette/grain/letterbox, captions and kinetic type) is served next to any film by NodeCut itself, so you can
// use it without copying it in. Everything in it obeys the golden rule.
//
// The cinematic type rig (engine-hooks/vhcine.js) is the one to reach for when the beat is words. It builds the shot the
// way an image-to-video clip is built — a camera, a world it moves through, and a lens in front of it — but drawn in
// code, so it costs nothing, renders instantly and never re-draws a letter.
(function () {
  'use strict';
  const W = 1920, H = 1080;
  const DUR = 15;                      // keep in step with render.env.DUR (hub_project) and the length of audio/mix.wav
  const cv = document.getElementById('c'), g = cv.getContext('2d');

  const SCENES = [
    { name: 'Opening', t0: 0, t1: 5 },
    { name: 'Moving beat', t0: 5, t1: 10 },
    { name: 'Ending', t0: 10, t1: DUR },
  ];
  window.VH_SCENES = SCENES;

  // ---- assets: load everything before READY (example: const img = await loadImage('assets/logo.png'))
  const loadImage = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

  // The craft library. Opened inside NodeCut it always loads; opened as a bare file:// page it may not, so the two
  // helpers used below have a plain fallback and the film runs either way.
  const loadCraft = async () => { try { return (await import('./vhcraft.js')).VHCRAFT; } catch { return null; } };
  // The cinematic type rig: camera, world and lens for a word beat. Same rule — optional, with a fallback.
  const loadCine = async () => { try { return (await import('./vhcine.js')).VHCINE; } catch { return null; } };
  // The shot grid (engine-hooks/vhgrid.js). A film saved from a plan.json gets its cells from the plan; this template has
  // no plan, so the cells are written down here. Either way every beat draws THROUGH the grid — zone() clips to the
  // cell, so a picture or a word cannot spill into the next shot.
  const loadGrid = async () => { try { return (await import('./vhgrid.js')).VHGRID; } catch { return null; } };
  // The beat map (engine-hooks/vhbeats.js + audio/beats.json, written by hub_beats). It is measured from the film's own
  // track, so cuts land on the real beats instead of a guessed 120 BPM. Optional: with no map the film falls back to
  // VHCRAFT.pulse(t, bpm), and either way the picture stays a pure function of t.
  const loadBeats = async () => {
    try {
      const lib = (await import('./vhbeats.js')).VHBEATS;
      let map = { beat_times: [] };
      try { map = await (await fetch('./audio/beats.json')).json(); } catch { }
      return { lib, map };
    } catch { return { lib: null, map: { beat_times: [] } }; }
  };
  const CELLS = { opening: 'A1', moving: 'B2', ending: 'C3' };
  // Two different things, and mixing them up is the classic mistake: VHGRID is the library (zone, gridKinetic, gridCine),
  // GRID is this frame's geometry (cells, safe area). Every drawing call takes both.
  let VHGRID = null, VHCINE = null, GRID = null, VHBEATS = null, BEATS = { beat_times: [] };
  // Generated clips (NodeCut's gen/ folder) are sprite atlases, drawn one cell per moment: still a pure function of t.
  // A film with none is the normal case, so GEN is empty and the beat below draws its fallback panel instead.
  let GEN = new Map();
  const loadGen = async () => {
    try {
      const { VIHATLAS } = await import('./vhatlas.js');
      GEN = await VIHATLAS.load('./gen/atlas');
    } catch { }
  };

  // ---- a type beat, built like a shot -----------------------------------------------------------------------------
  //
  // This is the default way to put words on screen. gridCine() clips to the beat's cell and hands the drawing to
  // VHCINE, which does what a camera and a lens would do to the words:
  //
  //   camera   a slow push with gate weave, a hair of roll and a drift off centre, then a snap into the cut
  //   world    a light pool that comes up with the shot, dust at two depths, the type rising word by word
  //   lens     bloom, a channel split, an anamorphic flare, a blade of light, vignette, grain
  //
  // `preset` picks the move: 'push' (the house move), 'slam' (a hard hit for one word), 'quiet' (the type breathes and
  // nothing else moves), 'hold' (a card that just sits there). Everything is a pure function of t.
  function typeBeat(t, cell, spec) {
    if (VHGRID && GRID && VHCINE) {
      VHGRID.gridCine(g, GRID, cell, { preset: 'push', ...spec, t0: spec.t0 ?? 0 }, t, { cine: VHCINE });
      return true;
    }
    return false;
  }

  // ---- an image-to-video beat, written the way a real one is built --------------------------------
  //
  // A clip is a plate you generated and then animated, so the beat works in two states and the film never breaks:
  //
  //   CLIP_ID is an atlas id in the film's gen/ folder. Make one with hub_generate_plate (the plate), then
  //   hub_generate_clip with that still's id (the motion), and GEN.get(CLIP_ID) draws it here.
  //
  //   With no clip baked yet the beat still draws a designed panel, not a black frame, so the film is watchable while
  //   the clip is being made and a failed bake is a panel rather than a hole.
  //
  // The clip's own second is (film time - where the beat starts): the shot plays from its first frame every time the
  // film is scrubbed back to this beat. Nothing is stored between frames — the picture stays a pure function of t.
  const CLIP_ID = '';                  // e.g. 'clip_0007': the atlas id hub_gen_list reports
  const CLIP_IN = 5;                   // where the moving beat starts, in film time
  // A generated clip is the SHOT, so this beat is full-frame by default: zoneFor() reads `layout` from the beat (an
  // image_to_video beat is 'full') and clips to the whole frame. A paid clip is never a postage stamp in a cell.
  const MOVING_BEAT = { id: 'b2', medium: 'image_to_video', grid: { cell: CELLS.moving, layout: 'full' } };
  function moving(t, C) {
    const s = t - CLIP_IN;
    const clip = CLIP_ID ? GEN.get(CLIP_ID) : null;
    // the track's own beat, when a beat map exists; a guessed tempo when it does not. The map is in FILM time, so it is
    // asked with t, not with the clip's local time s.
    const hit = VHBEATS ? VHBEATS.pulseMap(t, BEATS.beat_times, { fallback: C ? C.pulse(t, 120) : 0 }) : (C ? C.pulse(t, 120) : 0);
    // The clip is drawn through a slow push of this film's own. A generated shot arrives with a small move already;
    // adding the beat's own scale makes it belong to the film instead of looking pasted in, and it costs one transform.
    const push = 1 + Math.min(0.06, Math.max(0, s) * 0.012) + hit * 0.006;
    g.fillStyle = '#0e1118'; g.fillRect(0, 0, W, H);
    const drawBeat = (gg, cell) => {
      if (clip) {
        gg.save();
        gg.translate(cell.lw / 2, cell.lh / 2); gg.scale(push, push); gg.translate(-cell.lw / 2, -cell.lh / 2);
        clip.drawFit(gg, s, 0, 0, cell.lw, cell.lh, 'cover');
        gg.restore();
      } else {
        const k = C ? C.ease('outCubic', Math.min(1, Math.max(0, s) / 0.8)) : Math.min(1, Math.max(0, s) / 0.8);
        gg.save();
        gg.translate(cell.lw / 2, cell.lh / 2); gg.scale(push, push); gg.translate(-cell.lw / 2, -cell.lh / 2);
        gg.globalAlpha = 0.16 + 0.06 * k + hit * 0.08; gg.fillStyle = '#ff7a3d';
        gg.beginPath(); gg.arc(cell.lw / 2, cell.lh / 2, 120 + k * 20, 0, Math.PI * 2); gg.fill();
        gg.restore();
        gg.globalAlpha = 1;
      }
    };
    if (VHGRID && GRID) VHGRID.zoneFor(g, GRID, MOVING_BEAT, drawBeat);
    else drawBeat(g, { lw: W, lh: H });
    if (C) C.vignette(g, W, H, { amount: 0.3 });
  }

  function opening(t, C) {
    g.fillStyle = '#05060a'; g.fillRect(0, 0, W, H);
    if (typeBeat(t, CELLS.opening, { text: 'Your film starts here', dur: 5, color: '#f5efe3', accent: '#e8a34a' })) return;
    // no rig on the page: plain type, still inside the cell
    const k = C ? C.ease('outCubic', t / 0.8) : Math.min(1, t / 0.8);
    if (VHGRID && GRID) {
      VHGRID.gridKinetic(g, GRID, CELLS.opening, [{ w: 'Your film starts here', t0: 0, t1: 5 }], t, { craft: C, size: 92, color: '#f3efe6', dim: 1 });
      return;
    }
    g.globalAlpha = k;
    g.fillStyle = '#f3efe6'; g.font = '800 120px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('Your film starts here', W / 2, H / 2 - (1 - k) * 40);
    g.globalAlpha = 1;
  }

  function ending(t, C) {
    const s = t - 10;
    g.fillStyle = '#05060a'; g.fillRect(0, 0, W, H);
    // a card: no camera move, no blade — the type just sits there and then goes. Same rig, different preset.
    // t0 is where the beat starts in FILM time: gridCine subtracts it, so the card plays from its first frame.
    if (typeBeat(t, CELLS.ending, { text: 'The end', t0: 10, dur: DUR - 10, preset: 'hold', bg: '#ff7a3d', color: '#101320', accent: '#101320', dust: false, ignite: false })) return;
    if (VHGRID && GRID) {
      g.fillStyle = '#ff7a3d'; g.fillRect(0, 0, W, H);
      VHGRID.gridKinetic(g, GRID, CELLS.ending, [{ w: 'The end', t0: 0, t1: DUR }], s, { craft: C, size: 96, color: '#101320', dim: 1 });
    } else {
      g.fillStyle = '#ff7a3d'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#101320'; g.font = '700 90px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('The end', W / 2, H / 2 + Math.sin(s * 2) * 10);
    }
    if (C) C.vignette(g, W, H, { amount: 0.35 });   // a free look: dark edges, no extra code per frame
  }

  window.renderOut = function (t) {
    t = Math.max(0, Math.min(DUR, +t || 0));
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    const C = window.VHCRAFT;
    if (t < 5) opening(t, C); else if (t < 10) moving(t, C); else ending(t, C);
  };

  (async () => {
    // await loadImage(...), document.fonts.load('700 90px MyFont'), …
    await loadCraft();
    VHCINE = await loadCine();
    await loadGen();
    const gridLib = await loadGrid();
    if (gridLib) { VHGRID = gridLib; GRID = gridLib.buildGrid({ w: W, h: H }); }
    const beats = await loadBeats();
    VHBEATS = beats.lib; BEATS = beats.map;
    await document.fonts.ready;
    window.renderOut(0);
    window.READY = true;
  })();
})();
