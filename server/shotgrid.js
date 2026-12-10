// shotgrid.js — the hub side of the shot grid: one image per film, built from plan.json, required before generation.
//
// The rule this file enforces, in one sentence: nothing is generated until the film's shotgrid exists as an image and
// still matches the plan.
//
// Why a file and not a check in the planner: a plan can be edited after the grid is drawn, and then the image on disk
// describes a film that no longer exists. So the grid carries a signature of (grid + every beat's cell), and every
// generation entry point compares it with the current plan. A stale grid is refused exactly like a missing one.
//
//   import { write, status, requireGrid, ensurePng } from './shotgrid.js';
//   requireGrid(project.path);          // throws a 409 an agent can act on
//
// The image is written twice: shotgrid.svg always (no browser needed), shotgrid.png when a browser is available. Both
// are real images; the PNG is the one a person opens.
import fs from 'node:fs';
import path from 'node:path';
import { buildGrid, assignBeats, checkGrid, gridSignature, gridSVG, describe } from '../engine-hooks/vhgrid.js';

export const GRID_FILE = 'shotgrid.json';
export const GRID_SVG = 'shotgrid.svg';
export const GRID_PNG = 'shotgrid.png';
export const PLAN_FILE = 'plan.json';

const at = (folder, f) => path.join(folder, f);

// planOf(folder) -> the saved plan, or null. A film with no plan cannot have a grid, and that is a refusal, not a crash.
export function planOf(folder) {
  try { return JSON.parse(fs.readFileSync(at(folder, PLAN_FILE), 'utf8')); } catch { return null; }
}

// build(plan, opts) -> the shotgrid record: the grid geometry, the beat -> cell map, and the signature.
export function build(plan, opts = {}) {
  const beats = Array.isArray(plan && plan.beats) ? plan.beats : [];
  const grid = buildGrid({
    preset: opts.preset || (plan && plan.grid && plan.grid.preset) || (plan && plan.preset),
    w: opts.w || (plan && plan.width) || 1920,
    h: opts.h || (plan && plan.height) || 1080,
  });
  const assigned = assignBeats(beats, grid);
  const check = checkGrid(assigned, grid);
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    preset: grid.preset,
    title: (plan && plan.title) || '',
    signature: gridSignature(grid, assigned),
    grid,
    beats: assigned.map((b) => ({
      id: b.id || '', name: b.name || '',
      t0: Number.isFinite(b.t0) ? b.t0 : null,
      t1: Number.isFinite(b.t1) ? b.t1 : null,
      medium: b.medium || '',
      cell: b.grid.cell, layout: b.grid.layout, hero: !!b.hero_moment,
      anchor: b.grid.anchor, valign: b.grid.valign,
    })),
    issues: check.issues,
  };
}

// persist(folder, record) -> writes shotgrid.json and shotgrid.svg. Sync and cheap, so saving a plan can do it inline.
export function persist(folder, record) {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(at(folder, GRID_FILE), JSON.stringify(record, null, 2) + '\n');
  fs.writeFileSync(at(folder, GRID_SVG), gridSVG(record.grid, {
    title: record.title, beats: record.beats, signature: record.signature,
  }), 'utf8');
  return record;
}

// syncPlan(folder, record) -> write the cells back into plan.json.
// This is the case for a film planned before the rule existed: the grid can be drawn, but if the plan keeps no cells then
// film.js has nothing to draw into and the image is decoration. The plan is the thing the film reads, so the plan gets
// the cells. Nothing else in it is touched, and the signature does not cover plan.grid, so this cannot make a grid stale.
export function syncPlan(folder, record) {
  const plan = planOf(folder);
  if (!plan || !Array.isArray(plan.beats) || !record) return null;
  const byId = new Map((record.beats || []).map((b, i) => [b.id || '#' + i, b]));
  let changed = false;
  const beats = plan.beats.map((b, i) => {
    const r = byId.get(b.id || '#' + i);
    if (!r) return b;
    const same = b.grid && b.grid.cell === r.cell && b.grid.layout === r.layout;
    if (same) return b;
    changed = true;
    return { ...b, grid: { cell: r.cell, layout: r.layout, anchor: r.anchor, valign: r.valign } };
  });
  const grid = { preset: record.preset, signature: record.signature, cells: record.grid.cells.length, image: GRID_PNG };
  if (!changed && plan.grid && plan.grid.signature === grid.signature) return plan;
  const out = { ...plan, beats, grid };
  fs.writeFileSync(at(folder, PLAN_FILE), JSON.stringify(out, null, 2) + '\n');
  return out;
}

// write(folder, plan, opts) -> build + persist + put the cells back into plan.json, in one call.
export function write(folder, plan, opts = {}) {
  const rec = persist(folder, build(plan, opts));
  syncPlan(folder, rec);
  return rec;
}

// read(folder) -> the stored record, or null.
export function read(folder) {
  try { return JSON.parse(fs.readFileSync(at(folder, GRID_FILE), 'utf8')); } catch { return null; }
}

// imageOf(folder) -> the best image on disk (PNG preferred), or null.
export function imageOf(folder) {
  const png = at(folder, GRID_PNG), svg = at(folder, GRID_SVG);
  if (fs.existsSync(png)) return png;
  if (fs.existsSync(svg)) return svg;
  return null;
}

// status(folder) -> what exists, what the image is, and whether it still matches plan.json.
export function status(folder) {
  const rec = read(folder);
  if (!rec) return { ok: false, exists: false, reason: 'No shotgrid yet.' };
  const plan = planOf(folder);
  const assigned = plan ? assignBeats(plan.beats || [], rec.grid) : null;
  const signature = assigned ? gridSignature(rec.grid, assigned) : null;
  const stale = !!signature && signature !== rec.signature;
  // Check the cells that are ON DISK, not the ones the plan would produce: a record that quietly lost a beat is exactly
  // the failure this gate exists to catch, and re-deriving from the plan would hide it.
  const stored = (rec.beats || []).map((b) => ({
    id: b.id, medium: b.medium, hero_moment: !!b.hero,
    grid: { cell: b.cell, layout: b.layout },
  }));
  const issues = checkGrid(stored, rec.grid).issues;
  const planIds = ((plan && plan.beats) || []).map((b) => b.id).filter(Boolean);
  const storedIds = new Set(stored.map((b) => b.id));
  for (const id of planIds) {
    if (!storedIds.has(id)) issues.push({ kind: 'missing', at: -1, detail: `the grid has no cell for beat ${id}` });
  }
  // the stored record keeps cells, not flags, so the hero count comes from the plan
  const heroes = ((plan && plan.beats) || []).filter((b) => b && b.hero_moment).length;
  if (heroes > 1) issues.push({ kind: 'multiple_heroes', at: -1, detail: `${heroes} beats are marked hero_moment — a film has one hero, and the centre is spent on it` });
  return {
    ok: true,
    exists: true,
    file: at(folder, GRID_FILE),
    image: imageOf(folder),
    hasPng: fs.existsSync(at(folder, GRID_PNG)),
    hasSvg: fs.existsSync(at(folder, GRID_SVG)),
    preset: rec.preset,
    signature: rec.signature,
    current: signature,
    stale,
    beats: rec.beats,
    issues,
    describe: describe(rec.grid, rec.beats),
  };
}

const FIX = 'Build it with hub_shotgrid({project}) — it draws the image from plan.json.';

// requireGrid(folder) -> the status, or a 409 that says exactly what to do next.
// Every generation entry point calls this. It is deliberately a refusal with instructions, never a silent skip.
export function requireGrid(folder) {
  const plan = planOf(folder);
  if (!plan) {
    throw Object.assign(new Error(
      'No plan.json, so this film has no shotgrid, and nothing is generated before the grid exists. '
      + 'Plan the film first: hub_plan({project, plan}) — saving the plan creates the shotgrid image.'
    ), { code: 409 });
  }
  const st = status(folder);
  if (!st.exists) {
    throw Object.assign(new Error('No shotgrid for this film. Nothing is generated before its shotgrid exists as an image. ' + FIX), { code: 409 });
  }
  if (!st.image) {
    throw Object.assign(new Error('The shotgrid image is missing (shotgrid.png / shotgrid.svg). ' + FIX), { code: 409 });
  }
  if (st.stale) {
    throw Object.assign(new Error(
      'The shotgrid is out of date: the beats changed after the grid was drawn, so the image on disk is not this film. '
      + 'Rebuild it with hub_shotgrid({project, rebuild:true}) before generating.'
    ), { code: 409 });
  }
  const bad = st.issues.filter((i) => i.kind === 'missing' || i.kind === 'unknown');
  if (bad.length) {
    throw Object.assign(new Error('The shotgrid does not cover every beat: ' + bad.map((i) => i.detail).join('; ') + '. ' + FIX), { code: 409 });
  }
  // A generated clip or the hero composed into a cell is the "postage stamp in a corner" failure: the paid shot is a
  // small picture while the rest of the frame stays empty. It is refused here, before money is spent, not linted after.
  const small = st.issues.filter((i) => i.kind === 'small_media');
  if (small.length) {
    throw Object.assign(new Error(
      'The shotgrid composes generated or hero media into a cell: ' + small.map((i) => i.detail).join('; ')
      + '. Set grid.layout to "full" on those beats (the default) and rebuild with hub_shotgrid({project, rebuild:true}).'
    ), { code: 409 });
  }
  return st;
}

// assertGeneration(project) -> requireGrid, with the project record's own path. The one line every make*() calls.
export function assertGeneration(project) {
  if (!project || !project.path) {
    throw Object.assign(new Error('shot grid: no project folder to check'), { code: 500 });
  }
  return requireGrid(project.path);
}

// ensurePng(folder, opts) -> rasterize shotgrid.svg to shotgrid.png with the browser the renderer already uses.
// Best effort on purpose: an SVG is already an image, so a machine with no Chrome still has a valid shotgrid. The
// refusal in requireGrid is about the grid existing, not about which of the two formats it is in.
export async function ensurePng(folder, opts = {}) {
  const rec = read(folder);
  if (!rec) return { ok: false, error: 'no shotgrid.json yet' };
  const svgPath = at(folder, GRID_SVG), pngPath = at(folder, GRID_PNG);
  if (!fs.existsSync(svgPath)) {
    fs.writeFileSync(svgPath, gridSVG(rec.grid, { title: rec.title, beats: rec.beats, signature: rec.signature }), 'utf8');
  }
  try {
    if (fs.existsSync(pngPath) && fs.statSync(pngPath).mtimeMs >= fs.statSync(svgPath).mtimeMs) {
      return { ok: true, file: pngPath, cached: true };
    }
  } catch { /* fall through and redraw */ }

  let exe = opts.browser || process.env.NODECUT_BROWSER || '';
  if (!exe) {
    try { exe = (await import('./platform.js')).findBrowser().path; } catch { exe = ''; }
  }
  if (!exe) return { ok: false, file: svgPath, error: 'No Chrome, Edge or Chromium found: the SVG is the shotgrid image.' };

  let puppeteer;
  try { puppeteer = (await import('puppeteer-core')).default; }
  catch (e) { return { ok: false, file: svgPath, error: 'puppeteer-core is not installed: ' + e.message }; }

  const browser = await puppeteer.launch({
    executablePath: exe, headless: 'new', protocolTimeout: 0,
    args: ['--allow-file-access-from-files', '--force-device-scale-factor=1', '--hide-scrollbars', '--disable-accelerated-2d-canvas'],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: rec.grid.w, height: rec.grid.h, deviceScaleFactor: 1 });
    const svg = fs.readFileSync(svgPath, 'utf8');
    await page.goto('data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'), { waitUntil: 'load', timeout: 30000 });
    await page.screenshot({ path: pngPath, type: 'png' });
    return { ok: true, file: pngPath };
  } catch (e) {
    return { ok: false, file: svgPath, error: 'Could not rasterize the shotgrid: ' + (e && e.message || e) };
  } finally { try { await browser.close(); } catch { } }
}

// auditSource(source, plan, grid, folder) -> does the film's code actually use the grid, its sound, and its media?
// A text check cannot prove a picture obeys a composition, so this is a lint with honest answers: the film never touches
// the grid (an error), or it misses a beat id / never loads the audio that exists / letterboxes the paid clip (warnings).
// It runs when a render is queued and its output is a note on the job.
const AUDIO_RE = /\.(wav|mp3|m4a|ogg|flac|aac)$/i;

// audioOnDisk(folder) -> the sound files a film could load, ignoring the hub's own mix (audio/mix.*) and hidden folders.
function audioOnDisk(folder) {
  if (!folder) return [];
  const out = [];
  const seen = new Set();
  const walk = (dir, depth) => {
    if (depth > 2) return;
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!['gen', 'render', 'vhaudio', 'node_modules', 'out'].includes(e.name)) walk(full, depth + 1);
        continue;
      }
      if (!AUDIO_RE.test(e.name) || /^mix\./i.test(e.name) || seen.has(e.name)) continue;
      seen.add(e.name);
      out.push(path.relative(folder, full));
    }
  };
  walk(folder, 0);
  return out;
}

export function auditSource(source, plan, grid, folder) {
  const src = String(source || '');
  const beats = Array.isArray(plan && plan.beats) ? plan.beats : [];
  const usesGrid = /\bVHGRID\b|\bvhgrid\b/.test(src);
  const missing = beats.map((b) => b && b.id).filter((id) => id && !new RegExp(`\\b${String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(src));
  const cells = (grid && grid.cells) || [];
  const cellHits = cells.filter((c) => new RegExp(`['"\`]${c.id}['"\`]`).test(src)).length;
  const issues = [];
  if (!usesGrid) issues.push({ kind: 'no_grid', detail: 'film.js never loads vhgrid.js — every beat must draw through VHGRID.zone(), VHGRID.gridKinetic() or VHGRID.gridCine()' });
  if (missing.length) issues.push({ kind: 'beat_missing', detail: `film.js never names ${missing.join(', ')} — those beats have no home in the code` });
  if (usesGrid && cells.length && cellHits === 0) issues.push({ kind: 'no_cells', detail: 'film.js loads the grid but never names a cell id' });

  // sound that exists but is never loaded: the film is timed to nothing and renders silent over its own music
  const audio = audioOnDisk(folder);
  const loadsAudio = /\bnew\s+Audio\s*\(|<audio|decodeAudioData|createBufferSource|OfflineAudioContext|\.wav\b|\.mp3\b/i.test(src);
  if (audio.length && !loadsAudio) {
    issues.push({ kind: 'audio_unused', detail: `the film has ${audio.length} sound file${audio.length === 1 ? '' : 's'} (${audio.slice(0, 4).join(', ')}) and film.js never loads one — the cuts are not on the music` });
  }

  // a paid clip letterboxed inside a cell: contain is the tell, cover is the fix
  const hasMedia = /gen\/|\.mp4\b|\.webm\b|drawImage\s*\(/i.test(src);
  if (hasMedia && /\bcontain\b/.test(src) && !/\bcover\b/.test(src)) {
    issues.push({ kind: 'contained_media', detail: 'film.js draws media with "contain" and never with "cover" — a generated clip is being letterboxed instead of filling its shot' });
  }

  // furniture drawn in code: the plan checker refuses a plan that asks for it, and this catches the code that draws it
  // anyway. A hairline rule, a stroked rectangle, a label set at furniture size — the three marks that make a film look
  // generated even when every shot is good. None of them is a shot, so none of them has a cell.
  const thinRule = /fillRect\([^;]*?,\s*(?:1|2|3)\s*[,)]/.test(src) || /fillRect\([^;]*?,\s*Math\.max\(\s*(?:1|2|3)\s*,/.test(src);
  if (thinRule) {
    issues.push({ kind: 'stray_rule', detail: 'film.js draws a hairline rule (a fillRect one to three pixels thick) — a rule under the type is the clearest AI-slideshow tell; cut it, or draw it through VHCINE with rule: true when the rule is the idea' });
  }
  if (/\bstrokeRect\s*\(/.test(src)) {
    issues.push({ kind: 'decor_frame', detail: 'film.js strokes a rectangle around the picture — the frame is already the frame; cut it and separate the subject with light, depth or a crop' });
  }
  if (/\bfont\s*=\s*[`'"][^`'"]*\b(?:1[0-9]|2[0-4])px\b/.test(src)) {
    issues.push({ kind: 'tiny_label', detail: 'film.js sets a label at 24 px or less — a corner index, caption or signature is furniture, not a shot; nothing a viewer must read goes below 19 px' });
  }
  return { ok: issues.length === 0, usesGrid, missing, cellHits, audio, issues };
}

// routes(route, project, readBody) — the hub endpoints behind hub_shotgrid.
export function routes(route, project, readBody) {
  const need = (id) => {
    const p = project(id);
    if (!p) throw Object.assign(new Error('project not found'), { code: 404 });
    return p;
  };

  route('GET', '/api/project/:id/shotgrid', (req, url, { id }) => {
    const p = need(id);
    return { project: p.id, ...status(p.path) };
  });

  route('POST', '/api/project/:id/shotgrid', async (req, url, { id }) => {
    const p = need(id);
    const body = await readBody(req).catch(() => ({}));
    const plan = planOf(p.path);
    if (!plan) {
      throw Object.assign(new Error(
        'No plan.json yet: the shotgrid is drawn from the plan. Run hub_plan first, then this.'
      ), { code: 409 });
    }
    const rec = write(p.path, plan, { preset: body.preset, w: body.w, h: body.h });
    const img = await ensurePng(p.path);
    return {
      project: p.id, ok: true, ...status(p.path),
      png: img.ok ? img.file : null,
      imageError: img.ok ? null : img.error,
      beats: rec.beats,
    };
  });
}
