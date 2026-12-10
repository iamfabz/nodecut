// vhgrid.js — the shot grid: the frame cut into named cells, fixed BEFORE anything is generated.
//
// A film that looks amateur is usually not badly drawn. It is composed differently on every beat: the subject drifts,
// the type lands wherever the last beat left it, and nothing lines up with anything. The fix is the one a photographer
// makes before the first frame — decide the frame, then put things in it.
//
// So a NodeCut film has a shotgrid: one grid, one image of it (shotgrid.png), and every beat pinned to a named cell.
// The grid is a hard gate, not advice:
//
//   - plan.json is saved with a grid cell on every beat (this module assigns them, deterministically);
//   - shotgrid.json + shotgrid.png are written from that plan;
//   - no still, clip or text-to-video is generated until that image exists and still matches the plan;
//   - drawing goes through zone() / gridKinetic(), which CLIP to the cell, so a beat physically cannot spill.
//
// One exception, and it is the important one: generated media (image_to_video, text_to_video) and the hero moment are
// FULL-FRAME by default. Their cell still records the walk position, but the picture covers the whole frame — a paid
// clip is the subject of its shot, never a postage stamp in a corner with the rest of the frame black. A beat can opt
// into a cell with grid.layout: 'cell', and checkGrid() refuses that for generated or hero beats.
//
// Kinetic type is included on purpose. Type is the beat that drifts most, so it is the one that most needs a cell.
//
// Pure functions, no browser, no clock, no randomness: the same plan always produces the same grid and the same
// signature, in Node and in the film page.
//
//   import { buildGrid, assignBeats, gridSignature, zone, gridKinetic, gridSVG } from './vhgrid.js';

export const GRID_VERSION = 1;

// A preset is just "how many cells". The cell NAMES are the contract: rows are letters, columns are numbers, so A1 is
// top-left and C3 is bottom-right on a 3x3 grid.
export const GRID_PRESETS = {
  thirds: { cols: 3, rows: 3, label: 'rule of thirds — 9 cells' },
  cinematic: { cols: 4, rows: 3, label: 'wide — 12 cells' },
};
export const DEFAULT_PRESET = 'thirds';

// The order cells are handed out in. It is a composition, not a list: the film opens on the centre, then the eye is
// walked corner to corner so consecutive beats never sit in the same place. A 4x3 grid has its own walk.
const CELL_ORDER = {
  thirds: ['B2', 'A1', 'C3', 'A3', 'C1', 'B1', 'B3', 'A2', 'C2'],
  cinematic: ['B2', 'A1', 'C4', 'A4', 'C1', 'B1', 'B3', 'A2', 'C2', 'A3', 'C3', 'B4'],
};

// Generated video is not a sticker. A clip or a hero shot is the frame's subject, so it defaults to FULL-FRAME:
// the cell still records where it sits in the walk, but the picture covers the whole frame. This is the rule that
// stops the failure where a paid product shot is drawn as a postage stamp in a corner while 90% of the frame is black.
// A director can still ask for an inset with grid.layout: 'cell' — checkGrid() then refuses it for a generated or
// hero beat, because the exception is the mistake, not the rule.
export const FULL_MEDIA = ['image_to_video', 'text_to_video'];

// layoutOf(beat) -> 'full' | 'cell'. Explicit wins; otherwise hero and generated media are full, everything else
// is composed inside its cell.
export function layoutOf(b) {
  if (!b) return 'cell';
  const explicit = b.grid && b.grid.layout;
  if (explicit === 'full' || explicit === 'cell') return explicit;
  if (b.hero_moment) return 'full';
  if (FULL_MEDIA.includes(b.medium)) return 'full';
  return 'cell';
}

// fullRect(grid) -> the whole frame as a cell-shaped rect, so zone()/gridCine() can draw a full-bleed beat with the
// same code path as a cell beat.
export function fullRect(grid) {
  return {
    id: 'FULL', col: -1, row: -1,
    x: 0, y: 0, w: grid.w, h: grid.h,
    cx: Math.round(grid.w / 2), cy: Math.round(grid.h / 2),
    nx: 0, ny: 0, nw: 1, nh: 1,
    anchor: 'center', valign: 'middle',
  };
}

// ---- geometry ---------------------------------------------------------------------------------------------

const clamp01 = (x) => Math.max(0, Math.min(1, x));

// rectFor(grid, cellId, opts) -> the rect a draw is clipped to. opts.full (or opts.layout === 'full') means the whole
// frame, so a full-bleed beat goes through exactly the same clipped path as a cell beat and can never half-draw.
export function rectFor(grid, cellId, opts = {}) {
  if (opts.full || opts.layout === 'full') return fullRect(grid);
  return cellOf(grid, cellId);
}

// zoneFor(g, grid, beat, draw, opts) -> draw one beat where its own layout says it goes. This is the call a film should
// make when it has the beat object: the beat's `grid.layout` decides full-frame or cell, and the film does not have to
// remember which mediums are full. A film that passes a bare cell id keeps the old behaviour.
export function zoneFor(g, grid, beat, draw, opts = {}) {
  const cell = beat && beat.grid ? beat.grid.cell : beat;
  return zone(g, grid, cell, draw, { ...opts, full: layoutOf(beat) === 'full' });
}

// buildGrid({ preset, w, h, margin }) -> the grid, in pixels, for one frame size.
export function buildGrid(opts = {}) {
  const preset = GRID_PRESETS[opts.preset] ? opts.preset : DEFAULT_PRESET;
  const { cols, rows } = GRID_PRESETS[preset];
  const w = Math.round(opts.w || 1920);
  const h = Math.round(opts.h || 1080);
  const margin = Number.isFinite(opts.margin) ? clamp01(opts.margin) : 0.055;
  const cw = w / cols, ch = h / rows;
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = Math.round(c * cw), y = Math.round(r * ch);
      const x2 = Math.round((c + 1) * cw), y2 = Math.round((r + 1) * ch);
      cells.push({
        id: String.fromCharCode(65 + r) + (c + 1),
        col: c, row: r,
        x, y, w: x2 - x, h: y2 - y,
        cx: Math.round((x + x2) / 2), cy: Math.round((y + y2) / 2),
        nx: +(x / w).toFixed(4), ny: +(y / h).toFixed(4),
        nw: +((x2 - x) / w).toFixed(4), nh: +((y2 - y) / h).toFixed(4),
        // where a subject naturally sits in this cell: left cells are left-aligned, right cells right-aligned
        anchor: c === 0 ? 'left' : c === cols - 1 ? 'right' : 'center',
        valign: r === 0 ? 'top' : r === rows - 1 ? 'bottom' : 'middle',
      });
    }
  }
  const m = Math.round(Math.min(w, h) * margin);
  return {
    version: GRID_VERSION, preset, cols, rows, w, h, margin,
    safe: { x: m, y: m, w: w - 2 * m, h: h - 2 * m },
    center: { x: Math.round(w / 2), y: Math.round(h / 2) },
    verticals: Array.from({ length: cols - 1 }, (_, i) => Math.round(((i + 1) * w) / cols)),
    horizontals: Array.from({ length: rows - 1 }, (_, i) => Math.round(((i + 1) * h) / rows)),
    cells,
  };
}

export function hasCell(grid, id) {
  return !!grid && grid.cells.some((c) => c.id === String(id || '').toUpperCase());
}

// cellOf(grid, id) -> the cell, or a clear error naming the cells that exist.
export function cellOf(grid, id) {
  const want = String(id || '').toUpperCase();
  const c = grid && grid.cells.find((x) => x.id === want);
  if (!c) {
    const ids = grid ? grid.cells.map((x) => x.id).join(' ') : 'none';
    throw new Error(`shot grid: no cell "${id}" (this grid has ${ids})`);
  }
  return c;
}

// rectOf(grid, id) -> a plain { x, y, w, h } in pixels, safe to hand to drawImage / clip / fillRect.
export function rectOf(grid, id) {
  const c = cellOf(grid, id);
  return { x: c.x, y: c.y, w: c.w, h: c.h };
}

// anchorPoint(grid, id) -> the pixel the cell's subject should be placed on.
export function anchorPoint(grid, id) {
  const c = cellOf(grid, id);
  return {
    x: c.anchor === 'left' ? c.x + c.w * 0.14 : c.anchor === 'right' ? c.x + c.w * 0.86 : c.cx,
    y: c.valign === 'top' ? c.y + c.h * 0.2 : c.valign === 'bottom' ? c.y + c.h * 0.8 : c.cy,
    align: c.anchor, baseline: c.valign,
  };
}

// ---- assignment ---------------------------------------------------------------------------------------------

// assignBeats(beats, grid) -> the same beats, each with `grid: { cell, anchor, valign }`.
//
// An explicit cell on a beat is kept (a director may want a specific frame) UNLESS keeping it would put three beats in a
// row in one place — the grid outranks a stale preference, because a plan re-saved from an older build carries cells
// nobody chose. Everything else is walked in CELL_ORDER, skipping the previous two cells.
//
// A hero moment is forced to B2, the centre: that is what makes it the hero. Only the FIRST one — a plan that marks five
// beats "hero" has no hero, and forcing all five into the middle is how a grid ends up doing nothing.
export function assignBeats(beats, grid) {
  const order = (CELL_ORDER[grid.preset] || CELL_ORDER.thirds).filter((id) => hasCell(grid, id));
  const walk = order.length ? order : grid.cells.map((c) => c.id);
  let prev = null, prev2 = null, k = 0, heroUsed = false;
  return (Array.isArray(beats) ? beats : []).map((b) => {
    const given = b && b.grid && b.grid.cell;
    let id = hasCell(grid, given) ? String(given).toUpperCase() : null;
    if (b && b.hero_moment && !heroUsed && hasCell(grid, 'B2')) { id = 'B2'; heroUsed = true; }
    // three in a row is not a composition, it is a parked camera: drop the preference and walk instead
    if (id && id === prev && id === prev2) id = null;
    if (!id) {
      for (let n = 0; n < walk.length; n++) {
        const cand = walk[(k + n) % walk.length];
        if (cand !== prev && cand !== prev2) { id = cand; k = (k + n + 1) % walk.length; break; }
      }
      if (!id) { id = walk[k % walk.length]; k++; }
    }
    const cell = cellOf(grid, id);
    prev2 = prev; prev = id;
    return {
      ...b,
      grid: {
        cell: id,
        layout: layoutOf(b),
        anchor: (b && b.grid && b.grid.anchor) || cell.anchor,
        valign: (b && b.grid && b.grid.valign) || cell.valign,
      },
    };
  });
}

// checkGrid(beats, grid) -> what is wrong with the composition, as issues an agent can act on.
export function checkGrid(beats, grid) {
  const list = Array.isArray(beats) ? beats : [];
  const issues = [];
  let run = 1;
  list.forEach((b, i) => {
    const id = b && b.grid && b.grid.cell;
    if (!id) { issues.push({ kind: 'missing', at: i, detail: `beat ${b && b.id ? b.id : i + 1} has no grid cell` }); run = 1; return; }
    if (!hasCell(grid, id)) { issues.push({ kind: 'unknown', at: i, detail: `beat ${b.id || i + 1} is in cell ${id}, which this grid does not have` }); run = 1; return; }
    // A generated or hero beat that is composed into a cell is a postage stamp: the paid shot becomes a small picture in
    // a corner while the rest of the frame stays empty. Full-frame is the rule; an explicit inset is the mistake.
    const full = layoutOf(b) === 'full';
    if (!full && (b.hero_moment || FULL_MEDIA.includes(b.medium))) {
      issues.push({ kind: 'small_media', at: i, detail: `beat ${b.id || i + 1} is ${b.hero_moment ? 'the hero' : b.medium} but laid out in cell ${id} — generated and hero media are full-frame (grid.layout: 'full')` });
    }
    // full-frame beats do not share a place with anything: the cell is only the walk position, not where it draws
    if (full || (i > 0 && layoutOf(list[i - 1]) === 'full')) { run = 1; return; }
    const prevId = i > 0 && list[i - 1].grid ? list[i - 1].grid.cell : null;
    run = prevId === id ? run + 1 : 1;
    if (run === 3) issues.push({ kind: 'same_cell', at: i, detail: `beats ${i - 1}–${i + 1} all sit in cell ${id}` });
  });
  // one hero moment per film: more than one and the centre stops meaning "this is the shot"
  const heroes = list.filter((b) => b && b.hero_moment).length;
  if (heroes > 1) issues.push({ kind: 'multiple_heroes', at: -1, detail: `${heroes} beats are marked hero_moment — a film has one hero, and the centre is spent on it` });
  const used = new Set(list.map((b) => b && b.grid && b.grid.cell).filter(Boolean));
  if (list.length >= 4 && used.size === 1) {
    issues.push({ kind: 'one_cell', at: 0, detail: `every beat is in cell ${[...used][0]} — the grid is not doing any work` });
  }
  return { ok: issues.length === 0, issues, used: used.size, cells: grid ? grid.cells.length : 0 };
}

// gridSignature(grid, beats) -> a short fingerprint of the composition. The hub stores it with the image and refuses
// generation when it no longer matches the plan, which is how "the grid came first" is checked instead of trusted.
export function gridSignature(grid, beats) {
  const t = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : '');
  const parts = [
    GRID_VERSION, grid ? grid.preset : '', grid ? grid.cols : '', grid ? grid.rows : '',
    grid ? grid.w : '', grid ? grid.h : '',
    ...(Array.isArray(beats) ? beats : []).map((b) => `${(b && b.id) || ''}:${(b && b.grid && b.grid.cell) || '-'}:${layoutOf(b)}:${t(b && b.t0)}-${t(b && b.t1)}`),
  ];
  const s = parts.join('|');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return ('00000000' + h.toString(16)).slice(-8);
}

// ---- drawing: the part that makes the rule real -------------------------------------------------------------
//
// zone(g, grid, cell, draw) clips the canvas to the cell, moves the origin to its top-left, and calls draw(g, cell).
// Whatever the callback paints cannot leave the cell. This is the only sanctioned way to draw a beat.
export function zone(g, grid, cellId, draw, opts = {}) {
  const c = rectFor(grid, cellId, opts);
  const pad = Number.isFinite(opts.pad) ? opts.pad : 0;
  g.save();
  g.beginPath();
  g.rect(c.x + pad, c.y + pad, c.w - pad * 2, c.h - pad * 2);
  g.clip();
  g.translate(c.x + pad, c.y + pad);
  try { if (typeof draw === 'function') draw(g, { ...c, lx: 0, ly: 0, lw: c.w - pad * 2, lh: c.h - pad * 2 }); }
  finally { g.restore(); }
  return c;
}

// gridKinetic(g, grid, cell, words, t, opts) — kinetic type that lives inside its cell.
//
// The word is sized to fit the cell (a 100 px word in a third of the frame overflows it), then drawn by vhcraft's
// kinetic() under the cell's clip. Pass { craft } or let it read window.VHCRAFT. Without either it still draws, centred
// in the cell, so a film never breaks because a library was missing.
export function gridKinetic(g, grid, cellId, words, t, opts = {}) {
  const c = rectFor(grid, cellId, opts);
  const craft = opts.craft || (typeof window !== 'undefined' ? window.VHCRAFT : null);
  const pad = Number.isFinite(opts.pad) ? opts.pad : Math.round(Math.min(c.w, c.h) * 0.07);
  const innerW = Math.max(1, c.w - pad * 2), innerH = Math.max(1, c.h - pad * 2);
  const list = (Array.isArray(words) ? words : []).filter(Boolean);
  const longest = list.reduce((n, w) => Math.max(n, String(w.w ?? w.word ?? w.text ?? '').length), 1);
  // bold sans is roughly 0.62 em per character; that is enough to keep the longest word inside the cell
  const fit = Math.floor(innerW / Math.max(1, longest * 0.62));
  const size = Math.max(16, Math.min(opts.size || 999, fit, Math.floor(innerH * 0.5)));
  g.save();
  g.beginPath();
  g.rect(c.x + pad, c.y + pad, innerW, innerH);
  g.clip();
  g.translate(c.x + pad, c.y + pad);
  if (craft && typeof craft.kinetic === 'function') {
    craft.kinetic(g, list, t, { ...opts, w: innerW, h: innerH, size, maxW: innerW, y: opts.y ?? innerH * 0.76 });
  } else {
    const line = list.map((w) => w.w ?? w.word ?? w.text ?? '').join(' ');
    g.font = `800 ${size}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = opts.color || '#fff';
    g.fillText(line, innerW / 2, innerH / 2);
  }
  g.restore();
  return c;
}

// gridCine(g, grid, cell, spec, t, opts) — a CINEMATIC type shot that lives inside its cell.
//
// gridKinetic() puts words on screen; this puts a camera in front of them. It is the same idea as an image-to-video
// shot, drawn instead of generated: a light pool the camera pushes through, dust at two depths, the type rising word by
// word, then bloom, a channel split, an anamorphic flare, a blade of light, grain and a cut.
// engine-hooks/vhcine.js does the drawing; this function only maps it into the cell, so the composition rule still holds
// (nothing outside the cell, ever) and a film never has to know the cell's size.
//
//   spec = { text: 'SHE KNEW NOTHING.', t0: 0, dur: 2, preset: 'push', color: '#f5efe3', accent: '#e8a34a' }
//
// Pass { cine } to supply the module, or let it read window.VHCINE. Without either it falls back to gridKinetic(), so a
// film never breaks because a library was missing.
export function gridCine(g, grid, cellId, spec = {}, t = 0, opts = {}) {
  const c = rectFor(grid, cellId, opts);
  const cine = opts.cine || (typeof window !== 'undefined' ? window.VHCINE : null);
  // Edge to edge by default: the rig fits the type inside the cell itself (86% x 70%), so an inset here would only
  // add a dark border around the shot. Pass { pad } to inset it deliberately.
  const pad = Number.isFinite(opts.pad) ? opts.pad : 0;
  const innerW = Math.max(1, c.w - pad * 2), innerH = Math.max(1, c.h - pad * 2);
  const t0 = Number.isFinite(spec.t0) ? spec.t0 : 0;
  const local = (+t || 0) - t0;
  const { cine: _cine, pad: _pad, ...rest } = opts;
  if (cine && typeof cine.shot === 'function') {
    g.save();
    g.beginPath();
    g.rect(c.x + pad, c.y + pad, innerW, innerH);
    g.clip();
    g.translate(c.x + pad, c.y + pad);
    cine.shot(g, { ...spec, ...rest, w: innerW, h: innerH }, local);
    g.restore();
  } else {
    // no cinematic rig on the page: the words still land inside the cell, just without the camera
    const list = Array.isArray(spec.words) && spec.words.length
      ? spec.words
      : String(spec.text || (Array.isArray(spec.lines) ? spec.lines.join(' ') : '')).split(/\s+/).filter(Boolean)
        .map((word, i) => ({ w: word, t0: i * 0.08, t1: spec.dur == null ? 1e9 : spec.dur }));
    gridKinetic(g, grid, cellId, list, local, { ...rest, pad, color: spec.color || rest.color });
  }
  return c;
}

// ---- the image ---------------------------------------------------------------------------------------------

const xml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const fmt = (n) => (Math.round(n * 10) / 10).toString();

// gridSVG(grid, { title, beats, signature }) -> the shotgrid as an SVG image (a string).
// The hub rasterizes it to shotgrid.png; the SVG itself is already a valid image, so a machine without a browser still
// has one on disk. This is what a person opens to see the film's composition before a penny is spent.
export function gridSVG(grid, opts = {}) {
  const w = grid.w, h = grid.h;
  // The slate is a strip along the very bottom, below the title-safe line. It carries the film's name and the signature
  // without covering a cell, a cell label or a beat chip — a header at the top hid A1 on the first real film.
  const BAND = 56, bandY = h - BAND;
  const beats = Array.isArray(opts.beats) ? opts.beats : [];
  const byCell = new Map();
  const fullBeats = [];
  for (const b of beats) {
    if (layoutOf(b) === 'full') { fullBeats.push(b); continue; }
    const id = b.cell || (b.grid && b.grid.cell);
    if (!id) continue;
    if (!byCell.has(id)) byCell.set(id, []);
    byCell.get(id).push(b);
  }
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif">`);
  out.push(`<rect width="${w}" height="${h}" fill="#0a0c14"/>`);

  // cells: a faint plate each, so the eye reads the grid before it reads the film
  for (const c of grid.cells) {
    const tint = (c.col + c.row) % 2 ? '#0e1220' : '#0b0e18';
    out.push(`<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="${tint}" stroke="#1d2a3a" stroke-width="1"/>`);
    out.push(`<text x="${c.x + 14}" y="${c.y + 30}" fill="#31465e" font-size="22" font-weight="700" letter-spacing="2">${xml(c.id)}</text>`);
  }

  // the thirds (or the preset's own divisions), stronger than the cell borders
  for (const x of grid.verticals) out.push(`<line x1="${x}" y1="0" x2="${x}" y2="${h}" stroke="#00e5ff" stroke-opacity="0.30" stroke-width="2" stroke-dasharray="10 12"/>`);
  for (const y of grid.horizontals) out.push(`<line x1="0" y1="${y}" x2="${w}" y2="${y}" stroke="#00e5ff" stroke-opacity="0.30" stroke-width="2" stroke-dasharray="10 12"/>`);

  // title safe, the one place text is guaranteed to survive a crop
  out.push(`<rect x="${grid.safe.x}" y="${grid.safe.y}" width="${grid.safe.w}" height="${grid.safe.h}" fill="none" stroke="#ffab00" stroke-opacity="0.34" stroke-width="2" stroke-dasharray="4 10"/>`);

  // the centre, where a hero beat goes
  const cx = grid.center.x, cy = grid.center.y;
  out.push(`<path d="M${cx - 16} ${cy}H${cx + 16}M${cx} ${cy - 16}V${cy + 16}" stroke="#f0ebe0" stroke-opacity="0.5" stroke-width="2"/>`);

  // beat chips, inside their own cell: this is the "every beat obeys the grid" made visible
  for (const c of grid.cells) {
    const list = byCell.get(c.id) || [];
    if (!list.length) continue;
    const chipH = list.length > 3 ? 20 : 26;
    const fs = list.length > 3 ? 15 : 18;
    list.forEach((b, i) => {
      const y = c.y + 44 + i * (chipH + 4);
      if (y + chipH > Math.min(c.y + c.h - 6, bandY - 8)) return;
      const t0 = Number.isFinite(b.t0) ? fmt(b.t0) : '?';
      const t1 = Number.isFinite(b.t1) ? fmt(b.t1) : '?';
      const label = `${b.id || 'b?'}  ${t0}–${t1}s  ${b.medium || ''}`.trim();
      out.push(`<rect x="${c.x + 12}" y="${y}" width="${Math.min(c.w - 24, 14 + label.length * fs * 0.56)}" height="${chipH}" rx="4" fill="#00e5ff" fill-opacity="0.10" stroke="#00e5ff" stroke-opacity="0.32"/>`);
      out.push(`<text x="${c.x + 20}" y="${y + chipH * 0.7}" fill="#bfe9f2" font-size="${fs}" font-family="ui-monospace, Menlo, Consolas, monospace">${xml(label)}</text>`);
    });
  }

  // full-frame beats: they are the frame, so they are drawn as a band over the grid rather than a chip in a cell.
  // Amber, because it is the layer that sits on top of the composition instead of inside it.
  if (fullBeats.length) {
    out.push(`<rect x="6" y="6" width="${w - 12}" height="${h - 12}" fill="none" stroke="#ffab00" stroke-opacity="0.55" stroke-width="3" stroke-dasharray="18 10"/>`);
    const chipH = 30, fs = 17;
    fullBeats.forEach((b, i) => {
      const t0 = Number.isFinite(b.t0) ? fmt(b.t0) : '?';
      const t1 = Number.isFinite(b.t1) ? fmt(b.t1) : '?';
      const label = `${b.id || 'b?'}  ${t0}–${t1}s  ${b.medium || ''}  · FULL FRAME`;
      const chipW = Math.min(w - 48, 20 + label.length * fs * 0.56);
      const x = w - 24 - chipW, y = grid.safe.y + 10 + i * (chipH + 6);
      out.push(`<rect x="${x}" y="${y}" width="${chipW}" height="${chipH}" rx="5" fill="#ffab00" fill-opacity="0.14" stroke="#ffab00" stroke-opacity="0.6"/>`);
      out.push(`<text x="${x + 10}" y="${y + chipH * 0.7}" fill="#ffd27a" font-size="${fs}" font-family="ui-monospace, Menlo, Consolas, monospace">${xml(label)}</text>`);
    });
  }

  // the slate: the film's name on the left, the signature on the right, in the strip under the safe area
  const title = opts.title || 'shot grid';
  const sig = opts.signature || gridSignature(grid, beats);
  out.push(`<rect x="0" y="${bandY}" width="${w}" height="${BAND}" fill="#05070c"/>`);
  out.push(`<line x1="0" y1="${bandY}" x2="${w}" y2="${bandY}" stroke="#00e5ff" stroke-opacity="0.28" stroke-width="2"/>`);
  out.push(`<text x="24" y="${bandY + 24}" fill="#f0ebe0" font-size="22" font-weight="700">${xml(title)}</text>`);
  out.push(`<text x="24" y="${bandY + 45}" fill="#7f93a8" font-size="14" font-family="ui-monospace, Menlo, Consolas, monospace">${xml(`${grid.preset} ${grid.cols}×${grid.rows} · ${beats.length} beats · ${fullBeats.length} full-frame · every beat has a cell`)}</text>`);
  out.push(`<text x="${w - 24}" y="${bandY + 36}" fill="#7f93a8" font-size="16" text-anchor="end" font-family="ui-monospace, Menlo, Consolas, monospace">${xml('sig ' + sig)}</text>`);
  out.push('</svg>');
  return out.join('\n');
}

// describe(grid, beats) -> one line for a tool reply or a log.
export function describe(grid, beats) {
  const list = Array.isArray(beats) ? beats : [];
  const map = list.map((b) => `${b.id || '?'} ${(b.grid && b.grid.cell) || '-'}${layoutOf(b) === 'full' ? '·full' : ''}`).join(' · ');
  return `${grid.preset} ${grid.cols}×${grid.rows} · ${list.length} beats · ${map}`;
}

// Named AND default, because a film may load it either way: `(await import('./vhgrid.js')).VHGRID` (what the template
// does) and `import VHGRID from './vhgrid.js'` must both work. A missing named export is silent — the film falls back to
// full-frame drawing and looks uncomposed, which is exactly the bug this module exists to stop.
export const VHGRID = {
  GRID_VERSION, GRID_PRESETS, DEFAULT_PRESET, FULL_MEDIA,
  buildGrid, hasCell, cellOf, rectOf, anchorPoint, fullRect, rectFor,
  layoutOf, assignBeats, checkGrid, gridSignature,
  zone, zoneFor, gridKinetic, gridCine, gridSVG, describe,
};

// Reachable as a global too, so a classic <script> film can use it after a one-time dynamic import.
if (typeof window !== 'undefined') window.VHGRID = VHGRID;
export default VHGRID;
export {
  GRID_VERSION as VERSION,
};
