// Tests for shotgrid.js — the gate between "a plan" and "money spent". A missing, stale or beat-less grid must refuse,
// and the refusal must say what to do next.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, write, persist, read, status, requireGrid, auditSource, GRID_FILE, GRID_SVG, GRID_PNG } from './shotgrid.js';

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'nc-shotgrid-')); }

const plan = (over = {}) => ({
  title: 'A test film',
  duration: 9,
  beats: [
    { id: 'b1', t0: 0, t1: 3, medium: 'kinetic_type', why: 'open', name: 'open' },
    { id: 'b2', t0: 3, t1: 6, medium: 'image_to_video', why: 'move', name: 'move' },
    { id: 'b3', t0: 6, t1: 9, medium: 'diagram', why: 'explain', name: 'explain' },
  ],
  ...over,
});

test('build() pins every beat and carries a signature', () => {
  const rec = build(plan());
  assert.equal(rec.beats.length, 3);
  for (const b of rec.beats) assert.match(b.cell, /^[A-C][1-3]$/);
  assert.match(rec.signature, /^[0-9a-f]{8}$/);
  assert.equal(rec.issues.length, 0);
  assert.equal(rec.preset, 'thirds');
});

test('build() is deterministic: the same plan always gives the same signature', () => {
  assert.equal(build(plan()).signature, build(plan()).signature);
});

test('write() puts a JSON record and a real image on disk', () => {
  const dir = tmp();
  const rec = write(dir, plan());
  assert.ok(fs.existsSync(path.join(dir, GRID_FILE)));
  const svg = fs.readFileSync(path.join(dir, GRID_SVG), 'utf8');
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('b1'));
  const stored = read(dir);
  assert.equal(stored.signature, rec.signature);
  assert.equal(stored.beats.length, 3);
});

test('building a grid for an older plan writes the cells back into plan.json', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));   // planned before the rule: no cells
  const rec = write(dir, plan());
  const back = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  assert.equal(back.grid.signature, rec.signature);
  assert.equal(back.grid.preset, 'thirds');
  for (let i = 0; i < back.beats.length; i++) assert.equal(back.beats[i].grid.cell, rec.beats[i].cell);
  // and it stays in step: the signature covers cells, not plan.grid
  assert.equal(status(dir).stale, false);
});

test('status() reports a fresh grid as in step', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const st = status(dir);
  assert.equal(st.exists, true);
  assert.equal(st.stale, false);
  assert.ok(st.image.endsWith(GRID_SVG));
  assert.equal(st.issues.length, 0);
});

test('a beat changed after the grid was drawn makes it stale', () => {
  const dir = tmp();
  const first = plan();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(first));
  write(dir, first);
  const moved = plan();
  moved.beats[1].t0 = 2.5;
  moved.beats[1].t1 = 6.5;
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(moved));
  const st = status(dir);
  assert.equal(st.stale, true);
  assert.notEqual(st.signature, st.current);
});

test('requireGrid refuses with instructions when there is no plan', () => {
  const dir = tmp();
  assert.throws(() => requireGrid(dir), (e) => e.code === 409 && /hub_plan/.test(e.message));
});

test('requireGrid refuses when the plan exists but no grid does', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  assert.throws(() => requireGrid(dir), (e) => e.code === 409 && /hub_shotgrid/.test(e.message));
});

test('requireGrid refuses a stale grid and names the rebuild', () => {
  const dir = tmp();
  const first = plan();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(first));
  write(dir, first);
  const moved = plan();
  moved.beats.push({ id: 'b4', t0: 9, t1: 12, medium: 'chart', why: 'more' });
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(moved));
  assert.throws(() => requireGrid(dir), (e) => e.code === 409 && /out of date/.test(e.message) && /rebuild/.test(e.message));
});

test('requireGrid passes once the grid matches the plan, and names the image', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const st = requireGrid(dir);
  assert.equal(st.exists, true);
  assert.ok(st.image);
});

test('a grid missing a beat is refused, not silently filled', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  const rec = build(plan());
  rec.beats = rec.beats.filter(b => b.id !== 'b2');       // hand-damaged grid
  persist(dir, rec);
  assert.throws(() => requireGrid(dir), (e) => e.code === 409 && /does not cover every beat/.test(e.message));
});

test('auditSource: a film that never loads the grid fails the lint', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const rec = read(dir);
  const bad = auditSource('function beatOne() { g.fillRect(0, 0, 10, 10); }', plan(), rec.grid);
  assert.equal(bad.ok, false);
  assert.ok(bad.issues.some(i => i.kind === 'no_grid'));
});

test('auditSource: naming the beats and a cell is enough to pass', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const rec = read(dir);
  const src = `import { zone } from './vhgrid.js';\nfunction b1(){ zone(g, GRID, 'A1', () => {}); }\nfunction b2(){ zone(g, GRID, 'B2', () => {}); }\nfunction b3(){ zone(g, GRID, 'C3', () => {}); }`;
  const good = auditSource(src, plan(), rec.grid);
  assert.equal(good.ok, true, JSON.stringify(good.issues));
  assert.equal(good.usesGrid, true);
  assert.ok(good.cellHits >= 1);
});

test('auditSource: a film that names no cell is caught even when it imports the grid', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const rec = read(dir);
  const src = `import './vhgrid.js';\n// b1 b2 b3\n`;
  const r = auditSource(src, plan(), rec.grid);
  assert.equal(r.ok, false);
  assert.ok(r.issues.some(i => i.kind === 'no_cells'));
});

test('build() marks generated media full-frame and keeps drawn beats in their cell', () => {
  const rec = build(plan());
  const by = Object.fromEntries(rec.beats.map(b => [b.id, b]));
  assert.equal(by.b1.layout, 'cell');
  assert.equal(by.b2.layout, 'full', 'image_to_video is full-frame');
  assert.equal(by.b3.layout, 'cell');
  assert.equal(by.b2.hero, false);
});

test('requireGrid refuses a grid that puts a generated beat in a cell', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const rec = read(dir);
  rec.beats.find(b => b.id === 'b2').layout = 'cell';   // hand-edited: the postage-stamp mistake
  persist(dir, rec);
  assert.equal(status(dir).issues.some(i => i.kind === 'small_media'), true);
  assert.throws(() => requireGrid(dir), (e) => e.code === 409 && /generated or hero media/.test(e.message));
});

test('auditSource flags sound on disk that the film never loads', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'audio'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'audio', 'bed.mp3'), '');
  fs.writeFileSync(path.join(dir, 'audio', 'vo_main.mp3'), '');
  fs.writeFileSync(path.join(dir, 'audio', 'mix.wav'), '');   // the hub's own mix is not the film's business
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const rec = read(dir);
  const src = `import './vhgrid.js';\n// b1 b2 b3 A1 B2 C3\n`;
  const r = auditSource(src, plan(), rec.grid, dir);
  const issue = r.issues.find(i => i.kind === 'audio_unused');
  assert.ok(issue, 'unused bed/vo must be reported');
  assert.match(issue.detail, /bed\.mp3/);
  assert.ok(!issue.detail.includes('mix.wav'), 'the hub mix is added at render, not by the film');
  // a film that loads the bed passes this check
  const ok = auditSource(src + `\nconst bed = new Audio('audio/bed.mp3');`, plan(), rec.grid, dir);
  assert.ok(!ok.issues.some(i => i.kind === 'audio_unused'));
});

test('auditSource flags a paid clip letterboxed with contain', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const rec = read(dir);
  const src = `import './vhgrid.js';\n// b1 b2 b3 A1 B2 C3\ng.drawImage(clip, x, y, w, h, 'contain');\n`;
  const r = auditSource(src, plan(), rec.grid, dir);
  assert.ok(r.issues.some(i => i.kind === 'contained_media'));
  const fixed = auditSource(src.replace("'contain'", "'cover'"), plan(), rec.grid, dir);
  assert.ok(!fixed.issues.some(i => i.kind === 'contained_media'));
});

// ---- furniture in the code: the plan refuses it, and this names the film that draws it anyway ---------------

test('auditSource names a hairline rule, a stroked frame and a corner label in the code', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const rec = read(dir);
  const base = `import './vhgrid.js';\n// b1 b2 b3 A1 B2 C3\n`;
  const rule = auditSource(base + `g.fillRect(120, 480, 640, 2);\n`, plan(), rec.grid, dir);
  assert.ok(rule.issues.some(i => i.kind === 'stray_rule'), 'a 2 px fillRect is the underline');
  const frame = auditSource(base + `g.strokeRect(40, 40, 1840, 1000);\n`, plan(), rec.grid, dir);
  assert.ok(frame.issues.some(i => i.kind === 'decor_frame'), 'a stroked rectangle is a frame around the shot');
  const label = auditSource(base + `g.font = '500 22px Montserrat';\n`, plan(), rec.grid, dir);
  assert.ok(label.issues.some(i => i.kind === 'tiny_label'), '22 px is a corner label, not a shot');
  // each detail tells the film what to do instead of only what is wrong
  for (const kind of ['stray_rule', 'decor_frame', 'tiny_label']) {
    const issue = [rule, frame, label].flatMap(r => r.issues).find(i => i.kind === kind);
    assert.ok(issue.detail.length > 60, kind + ' must carry the fix');
  }
});

test('auditSource leaves a real shot alone: type at display size, bars in a chart, no border', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan()));
  write(dir, plan());
  const rec = read(dir);
  const src = `import './vhgrid.js';\n// b1 b2 b3 A1 B2 C3\n` +
    `g.font = '800 96px Montserrat';\n` +
    `g.fillRect(200, 300, 48, 240);\n` +          // a chart bar: 48 px wide, not a hairline
    `g.fillRect(0, 0, 1920, 1080);\n`;            // a full-frame background
  const r = auditSource(src, plan(), rec.grid, dir);
  for (const kind of ['stray_rule', 'decor_frame', 'tiny_label']) {
    assert.ok(!r.issues.some(i => i.kind === kind), kind + ': ' + JSON.stringify(r.issues));
  }
});
