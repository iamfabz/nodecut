// vhcine.js — a shot rig for type.
//
// The problem this solves: a word that fades in on a flat background looks like a slide, not a shot. A generated clip
// of the same word looks filmed, because it has a camera, a world the camera moves through, and a lens in front of it.
// This module draws that instead of buying it: the same move, the same depth, the same glass — as a pure function of t.
//
// Three layers, in the order a camera sees them:
//
//   WORLD   light pool, dust at different depths, the type itself
//   CAMERA  one object: where it is, how wide, how much it shakes. Applied to the world, never to the type alone.
//   LENS    bloom, channel split, anamorphic flare, a blade of light, vignette, grain, the cut
//
// The type is laid out once and then painted by every pass through the SAME painter, so the bloom and the channel split
// can never drift away from the letters they belong to (that drift is what makes a fake look fake during a reveal).
//
// Everything here obeys the film contract: no clock, no unseeded random, nothing carried between frames. The only module
// state is a cached noise tile, which is a fixed image and cannot change what a frame looks like.
//
// Typical use, inside a grid cell:
//   VHGRID.gridCine(g, GRID, 'B2', { text: 'SHE KNEW NOTHING.', t0: 0, dur: 2 }, t)
// Or straight onto the frame:
//   VHCINE.shot(g, { w: 1920, h: 1080, dur: 2, text: 'SHE KNEW NOTHING.' }, t)

// The house face. Montserrat is the bundled ad face (ui/fonts/montserrat-var.woff2, copied into every new film), with
// the classic advertising sans faces behind it, so a film still looks like an ad on a machine without the webfont.
const DEFAULT_FONT = '"Montserrat", "Futura", "Avenir Next", "Helvetica Neue", Helvetica, Arial, sans-serif';

// ---- maths ---------------------------------------------------------------------------------------------------------
const clamp = (x, a = 0, b = 1) => (Number.isFinite(+x) ? Math.max(a, Math.min(b, +x)) : a);
const lerp = (a, b, k) => a + (b - a) * k;
const easeOutExpo = (k) => (k >= 1 ? 1 : 1 - Math.pow(2, -9 * k));
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
const easeOutBack = (k) => { const c = 1.42; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
const easeInCubic = (k) => k * k * k;

// mulberry32 — the same generator vhcraft uses. A seeded sequence, so "random" dust is still a pure function of t.
function prng(seed) {
  let a = (seed | 0) || 1;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- timing --------------------------------------------------------------------------------------------------------
// A beat is not a fixed 2 s: the same code has to work for a 1.2 s sting and a 6 s title. Every cue is a fraction of
// the beat, so the shot keeps its shape at any length. The fractions are the ones the hand-built THE READER beat used,
// so a 2 s beat lands on the same frames as that test.
function plan(opts = {}) {
  const dur = Math.max(0.4, +opts.dur || 2);
  const words = Math.max(1, opts.words || 3);
  const spread = Math.min(0.08 * dur, 0.6);
  return {
    dur,
    ignite: 0.01 * dur,
    start: 0.05 * dur,
    step: words > 1 ? spread / (words - 1) : 0,
    reveal: Math.min(0.34, 0.17 * dur),
    rule: 0.28 * dur,
    pushIn: 0.13 * dur,
    pushOut: 0.90 * dur,
    snap: 0.93 * dur,
    cut: 0.985 * dur,
  };
}

// ---- camera --------------------------------------------------------------------------------------------------------
// One object, so a move can be reasoned about like a real one. z is the push, pan is the drift, roll is the horizon,
// wx/wy is gate weave: the sub-pixel tremor of a film gate that no still frame has and every filmed frame does.
function camera(t, p, opts = {}) {
  const mode = opts.camera || 'push';
  const still = mode === 'hold';
  const weave = still ? 0 : (opts.weave == null ? 1 : clamp(opts.weave));
  const k = mode === 'hold' ? 0 : easeInOut(clamp((t - p.pushIn) / Math.max(0.001, p.pushOut - p.pushIn)));
  const s = mode === 'hold' ? 0 : clamp((t - p.snap) / Math.max(0.001, p.cut - p.snap));
  const push = mode === 'drift' ? 0.10 : mode === 'snap' ? 0.20 : 0.17;
  const punch = mode === 'snap' ? 0.62 : mode === 'drift' ? 0.12 : 0.42;
  let z = 1 + push * k + easeInCubic(s) * punch;
  const panX = lerp(-7, 9, k) * (still ? 0 : 1);
  const panY = lerp(4, -6, k) * (still ? 0 : 1);
  const wx = still ? 0 : (0.55 * Math.sin(t * 6.9 + 0.7) + 0.30 * Math.sin(t * 17.3 + 2.1)) * weave;
  const wy = still ? 0 : (0.45 * Math.sin(t * 8.3 + 1.9) + 0.25 * Math.sin(t * 21.1 + 0.4)) * weave;
  const roll = still ? 0 : (0.22 + 0.16 * Math.sin(t * 3.1)) * (Math.PI / 180) * weave;
  return { z, wx, wy, roll, panX, panY, k, s, mode };
}

function applyCamera(g, cam, w, h) {
  g.translate(w / 2 + cam.wx + cam.panX, h / 2 + cam.wy + cam.panY);
  g.rotate(cam.roll);
  g.scale(cam.z, cam.z);
  g.translate(-w / 2, -h / 2);
}

// ---- layout --------------------------------------------------------------------------------------------------------
// The line breaks are chosen, not guessed: every way of splitting the words into up to maxLines lines is measured, and
// the split that allows the LARGEST type wins. That is why the result stacks ("SHE KNEW" / "NOTHING.") instead of
// shrinking a sentence onto one thin line.
function measureUnit(g, words, font, weight, tracking) {
  g.font = `${weight} 100px ${font}`;
  g.letterSpacing = `${100 * tracking}px`;
  const out = words.map((t) => ({ text: t, unit: g.measureText(t).width / 100 }));
  g.letterSpacing = '0px';
  return out;
}

function splitScore(parts, gapEm) {
  let widest = 0;
  for (const line of parts) {
    const w = line.reduce((n, p, i) => n + p.unit + (i ? gapEm : 0), 0);
    if (w > widest) widest = w;
  }
  return widest;
}

function bestSplit(g, words, font, weight, tracking, gapEm, maxW, maxH, lhEm, maxLines) {
  const parts = measureUnit(g, words, font, weight, tracking);
  let best = null;
  for (let n = 1; n <= Math.min(maxLines, parts.length); n++) {
    // every composition of the words into n non-empty runs (small inputs: at most a few dozen)
    const cuts = [];
    const walk = (start, left, acc) => {
      if (left === 1) { cuts.push([...acc, parts.slice(start)]); return; }
      for (let i = start + 1; i <= parts.length - left + 1; i++) walk(i, left - 1, [...acc, parts.slice(start, i)]);
    };
    walk(0, n, []);
    for (const c of cuts) {
      const unit = splitScore(c, gapEm);
      const sizeW = maxW / Math.max(1e-6, unit);
      const sizeH = maxH / (n * lhEm);
      // a mild preference for fewer lines: a 3-line stack must earn its extra height
      const size = Math.min(sizeW, sizeH) * (1 - 0.05 * (n - 1));
      if (!best || size > best.size) best = { size, lines: c, count: n };
    }
  }
  return best;
}

// layout(g, opts) -> everything needed to paint the type, measured once per frame from the same spec.
function layout(g, opts = {}) {
  const w = opts.w || 1920, h = opts.h || 1080;
  const font = opts.font || DEFAULT_FONT;
  const weight = opts.weight || 800;
  const tracking = opts.tracking == null ? -0.014 : opts.tracking;
  const gapEm = opts.gap == null ? 0.26 : opts.gap;
  const lhEm = opts.lineHeight == null ? 0.93 : opts.lineHeight;
  const maxW = opts.maxW || w * (opts.fitX == null ? 0.86 : opts.fitX);
  const maxH = opts.maxH || h * (opts.fitY == null ? 0.70 : opts.fitY);
  const maxLines = Math.max(1, opts.maxLines || 3);

  let lines, count = 0;
  if (Array.isArray(opts.lines) && opts.lines.length) {
    const texts = opts.lines.map((l) => String(l)).filter((l) => l.trim());
    const parts = texts.map((t) => measureUnit(g, t.split(/\s+/).filter(Boolean), font, weight, tracking));
    const unit = splitScore(parts, gapEm);
    const size = Math.min(opts.size || Infinity, maxW / Math.max(1e-6, unit), maxH / (texts.length * lhEm));
    lines = parts;
    count = parts.reduce((n, p) => n + p.length, 0);
    return finish(lines, size, gapEm, lhEm, w, h, opts);
  }

  const words = (Array.isArray(opts.words) ? opts.words.map(String) : String(opts.text || '').split(/\s+/)).filter(Boolean);
  if (!words.length) words.push(' ');
  const best = bestSplit(g, words, font, weight, tracking, gapEm, maxW, maxH, lhEm, maxLines);
  const size = Math.min(opts.size || Infinity, best.size);
  lines = best.lines;
  count = words.length;
  return finish(lines, size, gapEm, lhEm, w, h, opts, count);
}

function finish(lines, size, gapEm, lhEm, w, h, opts, count) {
  const lh = size * lhEm;
  const gap = size * gapEm;
  const widths = lines.map((line) => line.reduce((n, p, i) => n + p.unit * size + (i ? gap : 0), 0));
  const blockH = lh * lines.length;
  const cy = opts.y != null ? opts.y : h * (opts.anchorY == null ? 0.5 : opts.anchorY);
  const top = cy - blockH / 2;
  let i = 0;
  const rows = lines.map((line, li) => {
    const width = widths[li];
    let x = w / 2 - width / 2;
    const words = line.map((p) => {
      const width = p.unit * size;
      const at = i++;
      const wd = { text: p.text, x: x + width / 2, y: top + lh * li + lh / 2, width, at };
      x += width + gap;
      return wd;
    });
    return { words, width, y: top + lh * li + lh / 2 };
  });
  return {
    size, lh, gap, rows, count: count == null ? i : count,
    width: Math.max(...widths), height: blockH,
    cx: w / 2, cy, top, bottom: top + blockH,
  };
}

// One painter for every pass. The letters, the bloom, the channel split and the shadow all call this, so a word that is
// still rising cannot leave a ghost of its final position behind it.
function paintType(g, lay, t, p, o = {}) {
  const size = lay.size;
  g.save();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `${o.weight || 800} ${size}px ${o.font || DEFAULT_FONT}`;
  g.letterSpacing = `${size * (o.tracking == null ? -0.014 : o.tracking)}px`;
  g.fillStyle = o.color || '#f5efe3';
  if (o.blend) g.globalCompositeOperation = o.blend;
  if (o.blur) g.filter = `blur(${o.blur}px)`;
  const base = o.alpha == null ? 1 : o.alpha;
  const dx = o.dx || 0;
  const entrance = o.entrance || 'rise';

  lay.rows.forEach((row) => {
    row.words.forEach((wd) => {
      const k = easeOutExpo(clamp((t - (p.start + wd.at * p.step)) / p.reveal));
      if (k <= 0) return;
      g.save();
      // brightness snaps up ahead of the travel: a word arrives lit, it never fades in grey
      g.globalAlpha = base * clamp(k * 2.6);
      const dy = (1 - k) * size * 0.45;
      g.translate(wd.x + dx, wd.y + dy);
      if (entrance === 'slam') {
        const s = 1 + (1 - k) * 0.16;
        g.scale(s, s);
      }
      g.fillText(wd.text, 0, 0);
      g.restore();
    });
  });
  g.restore();
}

// ---- the world -----------------------------------------------------------------------------------------------------
function backdrop(g, w, h, t, p, o, cam) {
  const rise = easeOutExpo(clamp(t / Math.max(0.15, 0.31 * p.dur)));
  // bg: false leaves the film's own picture underneath (see shot()). The pool and the rim still draw, because they are
  // light in the air, not a wall.
  if (o.bg !== false) {
    g.fillStyle = o.bg || '#04050a';
    g.fillRect(-w * 0.25, -h * 0.25, w * 1.5, h * 1.5);
  }

  const breathe = 0.9 + 0.1 * Math.sin(t * 2.4);
  const cx = w * 0.5, cy = h * 0.46;
  const pool = g.createRadialGradient(cx, cy, h * 0.02, cx, cy, h * (0.72 + 0.05 * cam.k));
  pool.addColorStop(0, `rgba(232,163,74,${0.16 * breathe * rise})`);
  pool.addColorStop(0.4, `rgba(232,163,74,${0.05 * breathe * rise})`);
  pool.addColorStop(1, 'rgba(232,163,74,0)');
  g.fillStyle = pool;
  g.fillRect(-w * 0.25, -h * 0.25, w * 1.5, h * 1.5);

  // a cool rim from the top-left corner: shape, not a band across the frame
  const rim = g.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) * 0.62);
  rim.addColorStop(0, `rgba(110,150,200,${0.05 * rise})`);
  rim.addColorStop(1, 'rgba(110,150,200,0)');
  g.fillStyle = rim;
  g.fillRect(-w * 0.25, -h * 0.25, w * 1.5, h * 1.5);
}

// Dust at two depths. Near motes are bigger, brighter and travel further with the push; that difference is what the eye
// reads as a volume instead of a texture.
function dust(g, w, h, t, p, o, cam) {
  const n = o.dust === false ? 0 : Math.max(0, Math.round(o.dust === true ? 90 : (o.dust || 90)));
  if (!n) return;
  const r = prng(o.seed == null ? 97 : o.seed);
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i++) {
    const depth = 0.25 + r() * 0.75;
    const sx = r(), sy = r(), rad = 0.5 + depth * 2.1, a = 0.03 + depth * 0.14;
    const x = ((sx * w + t * (5 + depth * 14)) % w + w) % w;
    const y = ((sy * h - t * (7 + depth * 22)) % h + h) % h;
    g.globalAlpha = a;
    g.fillStyle = '#f8e9cc';
    g.beginPath();
    g.arc(x - cam.k * (1 - depth) * 30, y, rad, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

// The rule: a hairline under the block that draws itself, with a hot spark riding its head.
// Opt-in only: an underline under every line of type is the single clearest AI-slideshow tell, so no preset draws one.
function rule(g, lay, t, p, o, cam) {
  if (o.rule !== true) return;
  const k = clamp((t - p.rule) / Math.max(0.05, 0.15 * p.dur));
  if (k <= 0) return;
  const wRule = Math.min(lay.width * 0.42, lay.width);
  const over = easeOutBack(k);
  const w = wRule * over;
  const y = lay.bottom + lay.size * 0.30;
  const x0 = lay.cx - w / 2;
  const accent = o.accent || '#e8a34a';

  g.save();
  g.globalAlpha = clamp(k * 3);
  g.fillStyle = accent;
  g.shadowColor = accent;
  g.shadowBlur = lay.size * 0.09;
  g.fillRect(x0, y, w, Math.max(1, lay.size * 0.011));
  g.restore();

  const head = Math.sin(clamp(k) * Math.PI) * (1 - clamp((t - p.rule - 0.10 * p.dur) / (0.21 * p.dur)));
  if (head > 0.01) {
    const hx = x0 + w;
    const halo = g.createRadialGradient(hx, y + 0.8, 0, hx, y + 0.8, lay.size * 0.18);
    halo.addColorStop(0, `rgba(232,163,74,${0.16 * head})`);
    halo.addColorStop(1, 'rgba(232,163,74,0)');
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = halo;
    g.fillRect(hx - lay.size * 0.2, y - lay.size * 0.2, lay.size * 0.4, lay.size * 0.4);
    const spark = g.createRadialGradient(hx, y + 0.8, 0, hx, y + 0.8, lay.size * 0.05);
    spark.addColorStop(0, `rgba(255,250,238,${0.85 * head})`);
    spark.addColorStop(0.5, `rgba(255,226,178,${0.35 * head})`);
    spark.addColorStop(1, 'rgba(255,226,178,0)');
    g.fillStyle = spark;
    g.fillRect(hx - lay.size * 0.06, y - lay.size * 0.06, lay.size * 0.12, lay.size * 0.12);
    g.restore();
  }
}

// The filament that opens the shot: a point of light snaps on, draws itself into a line, and is gone by the time the
// first word has landed. Tight and hot — a small source, never a smudge.
function ignite(g, t, p, o) {
  if (o.ignite === false) return;
  const on = clamp((t - p.ignite) / 0.07);
  const off = clamp((t - p.ignite - 0.09) / 0.09);
  const a = on * (1 - off);
  if (a <= 0.01) return;
  const cx = (o.w || 1920) / 2, cy = (o.h || 1080) * 0.5 - 10;
  const wLine = 90 + 460 * easeOutExpo(on);
  g.save();
  g.globalCompositeOperation = 'lighter';
  const grd = g.createLinearGradient(cx - wLine / 2, 0, cx + wLine / 2, 0);
  grd.addColorStop(0, 'rgba(232,163,74,0)');
  grd.addColorStop(0.5, `rgba(255,240,210,${0.85 * a})`);
  grd.addColorStop(1, 'rgba(232,163,74,0)');
  g.fillStyle = grd;
  g.fillRect(cx - wLine / 2, cy, wLine, 1.2);
  const core = g.createRadialGradient(cx, cy + 0.6, 0, cx, cy + 0.6, 34);
  core.addColorStop(0, `rgba(255,248,232,${0.9 * a})`);
  core.addColorStop(0.35, `rgba(255,226,178,${0.30 * a})`);
  core.addColorStop(1, 'rgba(255,226,178,0)');
  g.fillStyle = core;
  g.fillRect(cx - 34, cy - 34, 68, 68);
  g.restore();
}

// ---- the lens ------------------------------------------------------------------------------------------------------
function bloom(g, lay, t, p, o, cam) {
  if (o.bloom === false) return;
  paintType(g, lay, t, p, {
    ...o, color: o.bloomColor || '#ffd9a0', blend: 'lighter',
    alpha: 0.09 + 0.09 * cam.k, blur: Math.round(lay.size * 0.10 + lay.size * 0.06 * cam.k),
  });
}

function chromatic(g, lay, t, p, o, cam) {
  if (o.chromatic === false) return;
  const a = (0.2 + 0.6 * clamp(cam.k) + 1.0 * clamp(cam.s)) * (lay.size / 170);
  if (a < 0.15) return;
  paintType(g, lay, t, p, { ...o, color: '#ff2f22', dx: -a, alpha: 0.42, blend: 'lighter' });
  paintType(g, lay, t, p, { ...o, color: '#1fa8ff', dx: a, alpha: 0.42, blend: 'lighter' });
}

// A horizontal flare under the block, riding the camera, so it reads as the type throwing light into the glass instead
// of a scratch across the letters.
function anamorphic(g, lay, t, p, o, cam) {
  if (o.anamorphic === false) return;
  const w = o.w || 1920, h = o.h || 1080;
  const k = clamp((t - 0.1 * p.dur) / (0.8 * p.dur));
  const a = (0.05 + 0.14 * k) * easeOutExpo(clamp((t - 0.09 * p.dur) / (0.35 * p.dur)));
  if (a <= 0.002) return;
  const y = h / 2 + cam.wy + cam.panY + (lay.bottom + lay.size * 0.62 - h / 2) * cam.z;
  const x0 = w * 0.07, x1 = w * 0.93;
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.filter = `blur(${Math.max(2, lay.size * 0.03)}px)`;
  const grd = g.createLinearGradient(x0, y, x1, y);
  grd.addColorStop(0, 'rgba(120,160,220,0)');
  grd.addColorStop(0.3, `rgba(150,190,240,${a * 0.35})`);
  grd.addColorStop(0.5, `rgba(214,232,255,${a})`);
  grd.addColorStop(0.7, `rgba(150,190,240,${a * 0.35})`);
  grd.addColorStop(1, 'rgba(120,160,220,0)');
  g.fillStyle = grd;
  g.fillRect(x0, y - 0.8, x1 - x0, 1.6);
  g.restore();
}

// A fast blade of light that crosses the frame just before the cut.
function blade(g, t, p, o) {
  if (o.blade === false) return;
  const w = o.w || 1920, h = o.h || 1080;
  const from = p.snap - 0.20 * p.dur, span = Math.max(0.08, 0.09 * p.dur);
  const k = clamp((t - from) / span);
  if (k <= 0 || k >= 1) return;
  const x = lerp(-w * 0.14, w * 1.14, easeInOut(k));
  const a = Math.sin(k * Math.PI);
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.translate(x, h / 2);
  g.rotate(-0.30);
  const bw = Math.max(60, w * 0.042);
  const grd = g.createLinearGradient(-bw / 2, 0, bw / 2, 0);
  grd.addColorStop(0, 'rgba(255,236,205,0)');
  grd.addColorStop(0.42, `rgba(255,244,225,${0.26 * a})`);
  grd.addColorStop(0.5, `rgba(255,250,240,${0.42 * a})`);
  grd.addColorStop(0.58, `rgba(255,244,225,${0.26 * a})`);
  grd.addColorStop(1, 'rgba(255,236,205,0)');
  g.fillStyle = grd;
  g.fillRect(-bw / 2, -h, bw, h * 2);
  g.restore();
}

function vignette(g, cam, o, w, h) {
  if (o.vignette === false) return;
  const amount = o.vignette == null || o.vignette === true ? 0.66 : clamp(o.vignette);
  const v = g.createRadialGradient(w / 2, h / 2, h * (0.24 - 0.03 * cam.k), w / 2, h / 2, Math.hypot(w, h) * 0.62);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, `rgba(0,0,0,${amount + 0.08 * cam.k})`);
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
}

// A fixed noise tile, built once. It is an image, not a frame-dependent value: the same tile is used for every frame,
// only its offset changes with the frame number.
let NOISE = null;
function noiseTile() {
  if (NOISE) return NOISE;
  if (typeof document === 'undefined') return null;
  const n = 240;
  const c = document.createElement('canvas');
  c.width = n; c.height = n;
  const x = c.getContext('2d');
  const img = x.createImageData(n, n);
  const r = prng(11);
  for (let i = 0; i < n * n; i++) {
    const v = 128 + (r() - 0.5) * 210;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  NOISE = c;
  return c;
}

function grain(g, t, p, o, w, h) {
  if (o.grain === false) return;
  const tile = noiseTile();
  if (!tile || typeof g.createPattern !== 'function') return;
  const frame = Math.floor(t * (o.fps || 30)) + 1;
  const r = prng(frame * 7919 + 3);
  const pat = g.createPattern(tile, 'repeat');
  if (!pat) return;
  g.save();
  g.globalAlpha = o.grain === true || o.grain == null ? 0.06 : clamp(o.grain);
  g.globalCompositeOperation = 'overlay';
  g.translate(-(r() * 240) | 0, -(r() * 240) | 0);
  g.fillStyle = pat;
  g.fillRect(0, 0, w + 240, h + 240);
  g.restore();
}

function cut(g, t, p, o, w, h) {
  const mode = o.out || 'cut';
  if (mode === 'none') return;
  if (mode === 'fade') {
    const k = clamp((t - (p.dur - 0.18 * p.dur)) / (0.18 * p.dur));
    if (k <= 0) return;
    g.fillStyle = `rgba(0,0,0,${easeInOut(k)})`;
    g.fillRect(0, 0, w, h);
    return;
  }
  if (t < p.cut) return;
  const k = clamp((t - p.cut) / Math.max(0.001, p.dur - p.cut));
  g.fillStyle = `rgba(0,0,0,${clamp(k * 2.2)})`;
  g.fillRect(0, 0, w, h);
}

// ---- the shot ------------------------------------------------------------------------------------------------------
// shot(g, opts, t) draws a whole beat in local space (0,0)-(w,h). The caller clips; this does not know what a cell is.
// A `preset` is resolved here, so 'slam'/'quiet'/'hold' change the move and the effects, not just the label.
function shot(g, opts = {}, t = 0) {
  opts = withPreset(opts);
  const w = opts.w || 1920, h = opts.h || 1080;
  const dur = Math.max(0.4, +opts.dur || 2);
  t = clamp(+t || 0, 0, dur);
  const lay = layout(g, { ...opts, w, h });
  const p = plan({ dur, words: lay.count });
  const cam = camera(t, p, opts);

  g.save();
  // Reset the paint state, never the transform: gridCine() has already translated the canvas into the cell, and
  // setTransform(1,0,0,1,0,0) here would move the background fill back to the canvas origin (and clip it away).
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.filter = 'none';
  g.letterSpacing = '0px';
  // bg: a colour, or false for NO fill at all. A full-bleed word beat drawn over the film's own background (an ad's red
  // glow, a clip that is already on screen) must not paint a dark box behind itself — the rig draws the light, not the
  // room. The default is the rig's own near-black.
  if (opts.bg !== false) {
    g.fillStyle = opts.bg || '#04050a';
    g.fillRect(0, 0, w, h);
  }
  g.restore();

  // the world, through the camera
  g.save();
  applyCamera(g, cam, w, h);
  backdrop(g, w, h, t, p, opts, cam);
  dust(g, w, h, t, p, opts, cam);
  bloom(g, lay, t, p, opts, cam);
  chromatic(g, lay, t, p, opts, cam);
  paintType(g, lay, t, p, opts);
  rule(g, lay, t, p, opts, cam);
  g.restore();

  // the lens, in screen space (saved as a block so no fillStyle or alpha leaks into the next beat)
  g.save();
  anamorphic(g, lay, t, p, opts, cam);
  blade(g, t, p, opts);
  ignite(g, t, p, opts);
  vignette(g, cam, opts, w, h);
  grain(g, t, p, opts, w, h);
  cut(g, t, p, opts, w, h);
  g.restore();
  return lay;
}

// ---- presets -------------------------------------------------------------------------------------------------------
// Named bundles, so a film can ask for a mood instead of twelve booleans.
const PRESETS = {
  // the house move: a slow push, dust, a blade into the cut
  push: { camera: 'push', entrance: 'rise', rule: false, dust: true, blade: true, out: 'cut' },
  // a hard, fast hit for a one-word beat
  slam: { camera: 'snap', entrance: 'slam', rule: false, dust: true, blade: true, out: 'cut' },
  // almost still: the type breathes, nothing else moves
  quiet: { camera: 'drift', entrance: 'rise', rule: false, dust: false, blade: false, out: 'fade' },
  // a card that just sits there and then goes
  hold: { camera: 'hold', entrance: 'rise', rule: false, dust: false, blade: false, out: 'cut' },
};

function withPreset(opts = {}) {
  const base = opts.preset ? PRESETS[opts.preset] : null;
  if (!base) return opts;
  const out = { ...base };
  for (const k of Object.keys(opts)) if (opts[k] !== undefined) out[k] = opts[k];
  return out;
}

export const VHCINE = {
  version: 1,
  plan, camera, applyCamera, layout, paintType, shot, presets: PRESETS, withPreset,
};

export default VHCINE;
if (typeof window !== 'undefined') window.VHCINE = VHCINE;
