// Tests for vhgrid.js — the shot grid. The rule under test: every beat gets a cell, no three beats in a row share one,
// and drawing through zone()/gridKinetic() physically cannot leave the cell.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildGrid, cellOf, assignBeats, checkGrid, gridSignature, zone, zoneFor, layoutOf, gridKinetic, gridSVG, describe, GRID_PRESETS, FULL_MEDIA } from './vhgrid.js';

const beat = (id, o = {}) => ({ id, t0: 0, t1: 3, medium: 'kinetic_type', why: 'because', ...o });

// a canvas that records what it was told to do, so clipping can be asserted without a browser
function recorder() {
  const calls = [];
  const g = {
    calls,
    save: () => calls.push(['save']),
    restore: () => calls.push(['restore']),
    beginPath: () => calls.push(['beginPath']),
    rect: (...a) => calls.push(['rect', ...a]),
    clip: () => calls.push(['clip']),
    translate: (...a) => calls.push(['translate', ...a]),
    fillRect: (...a) => calls.push(['fillRect', ...a]),
    fillText: (...a) => calls.push(['fillText', ...a]),
    measureText: (s) => ({ width: String(s).length * 10 }),
    set font(v) { calls.push(['font', v]); }, get font() { return ''; },
    set textAlign(v) { calls.push(['textAlign', v]); }, get textAlign() { return 'left'; },
    set textBaseline(v) { calls.push(['textBaseline', v]); }, get textBaseline() { return 'alphabetic'; },
    set fillStyle(v) { calls.push(['fillStyle', v]); }, get fillStyle() { return '#000'; },
  };
  return g;
}

test('a thirds grid has 9 named cells that tile the frame exactly', () => {
  const grid = buildGrid({ preset: 'thirds', w: 1920, h: 1080 });
  assert.equal(grid.cells.length, 9);
  assert.deepEqual(grid.cells.map(c => c.id), ['A1', 'A2', 'A3', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3']);
  const area = grid.cells.reduce((s, c) => s + c.w * c.h, 0);
  assert.equal(area, 1920 * 1080);
  // the last cell must reach the right and bottom edges: rounding may not leave a seam
  const last = cellOf(grid, 'C3');
  assert.equal(last.x + last.w, 1920);
  assert.equal(last.y + last.h, 1080);
  assert.equal(cellOf(grid, 'B2').cx, 960);
});

test('the cinematic preset is 12 cells and its walk only names cells that exist', () => {
  const grid = buildGrid({ preset: 'cinematic' });
  assert.equal(grid.cols, 4);
  assert.equal(grid.rows, 3);
  assert.equal(grid.cells.length, 12);
  assert.equal(grid.cells.at(-1).id, 'C4');
  const beats = assignBeats(Array.from({ length: 12 }, (_, i) => beat('b' + (i + 1))), grid);
  for (const b of beats) assert.ok(grid.cells.some(c => c.id === b.grid.cell), b.grid.cell);
});

test('every beat is pinned to a cell, and no three beats in a row share one', () => {
  const grid = buildGrid({});
  const beats = assignBeats(Array.from({ length: 14 }, (_, i) => beat('b' + (i + 1))), grid);
  assert.equal(beats.length, 14);
  for (const b of beats) assert.match(b.grid.cell, /^[A-C][1-3]$/);
  const check = checkGrid(beats, grid);
  assert.equal(check.ok, true, JSON.stringify(check.issues));
  // the whole grid is used: a film pinned to one corner is not composed, it is parked
  assert.ok(check.used >= 6, `only ${check.used} cells used`);
});

test('a hero beat is forced to the centre cell', () => {
  const grid = buildGrid({});
  const beats = assignBeats([beat('b1'), beat('b2', { hero_moment: true }), beat('b3')], grid);
  assert.equal(beats[1].grid.cell, 'B2');
});

test('only the first hero goes to the centre: five heroes would make the grid do nothing', () => {
  const grid = buildGrid({});
  const beats = assignBeats(Array.from({ length: 6 }, (_, i) => beat('b' + (i + 1), { hero_moment: true })), grid);
  assert.equal(beats[0].grid.cell, 'B2');
  const centre = beats.filter((b) => b.grid.cell === 'B2').length;
  assert.equal(centre, 1, `${centre} beats landed in B2`);
  assert.equal(checkGrid(beats, grid).issues.filter((i) => i.kind === 'same_cell').length, 0);
});

test('an explicit cell that would make three in a row is moved: the grid outranks a stale preference', () => {
  const grid = buildGrid({});
  const beats = assignBeats(['A1', 'A1', 'A1', 'A1'].map((c, i) => beat('b' + (i + 1), { grid: { cell: c } })), grid);
  assert.equal(beats[0].grid.cell, 'A1');
  assert.equal(beats[1].grid.cell, 'A1');           // two in a row is a deliberate hold
  assert.notEqual(beats[2].grid.cell, 'A1');        // three is a parked camera
  assert.equal(checkGrid(beats, grid).issues.filter((i) => i.kind === 'same_cell').length, 0);
});

test('checkGrid calls out a plan that marks more than one hero', () => {
  const grid = buildGrid({});
  const beats = assignBeats([beat('b1', { hero_moment: true }), beat('b2', { hero_moment: true })], grid);
  const r = checkGrid(beats, grid);
  assert.ok(r.issues.some((i) => i.kind === 'multiple_heroes'));
});

test('an explicit cell is kept, an impossible one is replaced rather than trusted', () => {
  const grid = buildGrid({});
  const beats = assignBeats([
    beat('b1', { grid: { cell: 'C1' } }),
    beat('b2', { grid: { cell: 'Z9' } }),
  ], grid);
  assert.equal(beats[0].grid.cell, 'C1');
  assert.match(beats[1].grid.cell, /^[A-C][1-3]$/);
});

test('checkGrid names the beat that has no cell and the run of three', () => {
  const grid = buildGrid({});
  const bad = [
    { id: 'b1', grid: { cell: 'A1' } },
    { id: 'b2', grid: { cell: 'A1' } },
    { id: 'b3', grid: { cell: 'A1' } },
    { id: 'b4' },
  ];
  const r = checkGrid(bad, grid);
  assert.equal(r.ok, false);
  assert.ok(r.issues.some(i => i.kind === 'same_cell'));
  assert.ok(r.issues.some(i => i.kind === 'missing' && /b4/.test(i.detail)));
});

test('the signature changes when a beat moves cell and is stable otherwise', () => {
  const grid = buildGrid({});
  const a = assignBeats([beat('b1'), beat('b2')], grid);
  const b = a.map((x, i) => i === 1 ? { ...x, grid: { ...x.grid, cell: 'C3' } } : x);
  assert.equal(gridSignature(grid, a), gridSignature(grid, a));
  assert.notEqual(gridSignature(grid, a), gridSignature(grid, b));
  assert.match(gridSignature(grid, a), /^[0-9a-f]{8}$/);
});

test('zone() clips to the cell before it draws, and moves the origin to the cell', () => {
  const grid = buildGrid({});
  const g = recorder();
  const c = cellOf(grid, 'B2');
  let seen = null;
  zone(g, grid, 'B2', (gg, cell) => { seen = cell; gg.fillRect(0, 0, 10, 10); });
  const rect = g.calls.find(x => x[0] === 'rect');
  assert.deepEqual(rect.slice(1), [c.x, c.y, c.w, c.h]);
  assert.ok(g.calls.some(x => x[0] === 'clip'));
  assert.deepEqual(g.calls.find(x => x[0] === 'translate').slice(1), [c.x, c.y]);
  assert.equal(g.calls.filter(x => x[0] === 'save').length, g.calls.filter(x => x[0] === 'restore').length);
  assert.equal(seen.lw, c.w);
});

test('gridKinetic sizes type to fit the cell and clips it there', () => {
  const grid = buildGrid({});
  const g = recorder();
  const c = cellOf(grid, 'A1');
  gridKinetic(g, grid, 'A1', [{ w: 'CONNECT', t0: 0, t1: 1 }], 0.5, { size: 400, pad: 10 });
  const rect = g.calls.find(x => x[0] === 'rect');
  assert.deepEqual(rect.slice(1), [c.x + 10, c.y + 10, c.w - 20, c.h - 20]);
  const font = g.calls.find(x => x[0] === 'font');
  const px = +String(font[1]).match(/(\d+)px/)[1];
  // 7 characters at ~0.62em must fit the cell's inner width: 620 / (7 * 0.62) ≈ 142
  assert.ok(px <= 143, `type was ${px}px, too big for the cell`);
  assert.ok(px >= 16);
  assert.ok(g.calls.some(x => x[0] === 'clip'));
});

test('gridKinetic without a craft library still draws, centred in the cell', () => {
  const grid = buildGrid({});
  const g = recorder();
  gridKinetic(g, grid, 'C3', [{ w: 'END' }], 1, {});
  assert.ok(g.calls.some(x => x[0] === 'fillText' && x[1] === 'END'));
  assert.ok(g.calls.some(x => x[0] === 'textAlign' && x[1] === 'center'));
});

test('the image is real SVG, carries every beat id, and escapes text', () => {
  const grid = buildGrid({});
  const beats = assignBeats([beat('b1', { medium: 'kinetic_type' }), beat('b2', { medium: 'diagram' })], grid);
  const svg = gridSVG(grid, { title: 'A <film> & "friends"', beats: beats.map(b => ({ ...b, cell: b.grid.cell })), signature: 'deadbeef' });
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.trimEnd().endsWith('</svg>'));
  assert.ok(svg.includes('b1'));
  assert.ok(svg.includes('b2'));
  assert.ok(svg.includes('deadbeef'));
  assert.ok(svg.includes('A &lt;film&gt; &amp; &quot;friends&quot;'));
  assert.equal((svg.match(/<rect/g) || []).length >= grid.cells.length, true);
});

test('the slate sits at the bottom, below the safe area, so it never hides a cell or a beat', () => {
  const grid = buildGrid({});
  const beats = assignBeats([beat('b1'), beat('b2'), beat('b3')], grid);
  const svg = gridSVG(grid, { title: 'T', beats: beats.map((b) => ({ ...b, cell: b.grid.cell })), signature: 'deadbeef' });
  const m = svg.match(/<rect x="0" y="(\d+)" width="1920" height="56"/);
  assert.ok(m, 'the slate is missing');
  assert.ok(+m[1] >= grid.safe.y + grid.safe.h, `slate starts at ${m[1]}, inside the safe area`);
  for (const b of beats) assert.ok(svg.includes(b.id), b.id);
  assert.ok(svg.includes('deadbeef'));
});

test('the module is reachable as a named export AND as the default, so a film cannot silently fall back', async () => {
  const m = await import('./vhgrid.js');
  assert.equal(typeof m.VHGRID, 'object');
  assert.equal(m.default, m.VHGRID);
  assert.equal(typeof m.VHGRID.zone, 'function');
  assert.equal(typeof m.VHGRID.gridKinetic, 'function');
});

test('generated media and the hero are FULL-FRAME: a paid shot is never a postage stamp in a cell', () => {
  const grid = buildGrid({});
  const beats = assignBeats([
    beat('b1', { medium: 'kinetic_type' }),
    beat('b2', { medium: 'image_to_video' }),
    beat('b3', { medium: 'kinetic_type', hero_moment: true }),
    beat('b4', { medium: 'text_to_video' }),
  ], grid);
  assert.deepEqual(beats.map(b => b.grid.layout), ['cell', 'full', 'full', 'full']);
  assert.deepEqual(FULL_MEDIA, ['image_to_video', 'text_to_video']);
  // a full beat draws over the whole frame, not over its cell
  const g = recorder();
  const c = zoneFor(g, grid, beats[1], () => {});
  assert.equal(c.id, 'FULL');
  assert.deepEqual(g.calls.find(x => x[0] === 'rect').slice(1), [0, 0, grid.w, grid.h]);
  // and a type beat still sits in its cell
  const c2 = zoneFor(g, grid, beats[0], () => {});
  assert.equal(c2.id, beats[0].grid.cell);
});

test('a generated beat pinned to a cell is refused as small_media', () => {
  const grid = buildGrid({});
  const beats = assignBeats([beat('b1', { medium: 'image_to_video' })], grid);
  beats[0].grid.layout = 'cell';   // the director's "just a little inset, it will be fine"
  const check = checkGrid(beats, grid);
  assert.equal(check.ok, false);
  const issue = check.issues.find(i => i.kind === 'small_media');
  assert.ok(issue, 'a generated beat in a cell must be refused');
  assert.match(issue.detail, /full-frame/);
  // the same plan with the default layout is clean
  assert.equal(checkGrid(assignBeats([beat('b1', { medium: 'image_to_video' })], grid), grid).ok, true);
});

test('the signature changes when a beat changes layout', () => {
  const grid = buildGrid({});
  const beats = assignBeats([beat('b1', { medium: 'image_to_video' })], grid);
  const a = gridSignature(grid, beats);
  const b = gridSignature(grid, [{ ...beats[0], grid: { ...beats[0].grid, layout: 'cell' } }]);
  assert.notEqual(a, b);
});

test('the shotgrid image shows full-frame beats as a layer over the grid, not a chip in a cell', () => {
  const grid = buildGrid({});
  const beats = assignBeats([beat('b1'), beat('b2', { medium: 'image_to_video' })], grid);
  const svg = gridSVG(grid, { title: 'T', beats: beats.map(b => ({ ...b, cell: b.grid.cell })), signature: 'deadbeef' });
  assert.match(svg, /FULL FRAME/);
  assert.match(svg, /2 beats · 1 full-frame/);
  const lines = svg.split('\n');
  assert.ok(lines.some(l => l.includes('#ffd27a') && l.includes('b2')), 'the full beat has no overlay chip');
  assert.ok(!lines.some(l => l.includes('#bfe9f2') && l.includes('b2')), 'a full beat must not be chipped into a cell');
  assert.ok(lines.some(l => l.includes('#bfe9f2') && l.includes('b1')), 'the cell beat keeps its cell chip');
});

test('describe() is one readable line', () => {
  const grid = buildGrid({});
  const beats = assignBeats([beat('b1'), beat('b2')], grid);
  const line = describe(grid, beats);
  assert.match(line, /thirds 3×3/);
  assert.match(line, /b1 [A-C][1-3]/);
});

test('a preset that does not exist falls back to thirds instead of throwing', () => {
  const grid = buildGrid({ preset: 'nonsense' });
  assert.equal(grid.preset, 'thirds');
  assert.equal(grid.cells.length, GRID_PRESETS.thirds.cols * GRID_PRESETS.thirds.rows);
});

test('the new-film template ships this exact module and uses it in every beat', () => {
  const here = fs.readFileSync(new URL('./vhgrid.js', import.meta.url), 'utf8');
  const copy = fs.readFileSync(new URL('../templates/new-film/vhgrid.js', import.meta.url), 'utf8');
  assert.equal(copy, here, 'templates/new-film/vhgrid.js drifted from engine-hooks/vhgrid.js');
  const film = fs.readFileSync(new URL('../templates/new-film/film.js', import.meta.url), 'utf8');
  assert.match(film, /VHGRID|loadGrid/);
  assert.match(film, /\.zoneFor\(/, 'the template should draw a generated clip through its beat, full-frame');
  assert.match(film, /\.gridCine\(/, 'the template should use the cinematic type rig for its word beats');
  assert.match(film, /\.gridKinetic\(/, 'the template keeps a gridKinetic fallback');
  for (const cell of ['A1', 'B2', 'C3']) assert.ok(film.includes(`'${cell}'`), `template never names cell ${cell}`);
  // the cinematic rig is a separate module and the template must ship the same copy a render opens over file://
  const cineMaster = fs.readFileSync(new URL('./vhcine.js', import.meta.url), 'utf8');
  const cineCopy = fs.readFileSync(new URL('../templates/new-film/vhcine.js', import.meta.url), 'utf8');
  assert.equal(cineCopy, cineMaster, 'templates/new-film/vhcine.js drifted from engine-hooks/vhcine.js');
});
