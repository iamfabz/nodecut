// A real-browser proof that the shot grid clips. Text tests cannot show this: the rule is about pixels.
//
//   1. an offscreen canvas, filled black, draws a word through gridKinetic() into A1 and C3 — then counts bright pixels
//      OUTSIDE each cell. Both must be zero.
//   2. the same canvas paints a full-frame white rect through zone() — bright pixels outside the cell must be zero.
//   3. the cinematic type rig (gridCine + vhcine.js) draws a whole shot into B2 — camera, dust, bloom, flare and grain —
//      and bright pixels outside the cell must still be zero.
//   4. templates/new-film is opened for real: READY, no page errors, and its opening beat draws inside A1.
//
// Run: node scripts/grid-smoke.mjs   (writes .test-tmp/grid-smoke.png)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { findBrowser } from '../server/platform.js';

const dir = path.resolve('templates/new-film');
const exe = findBrowser().path;
if (!exe) throw new Error('no browser found');
const browser = await puppeteer.launch({ executablePath: exe, headless: 'new', args: ['--allow-file-access-from-files', '--hide-scrollbars'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FILE_NOT_FOUND/.test(m.text())) errors.push(m.text()); });
  await page.goto(pathToFileURL(path.join(dir, 'index.html')).href, { waitUntil: 'load' });
  await page.waitForFunction('window.READY === true', { timeout: 30000 });

  const proof = await page.evaluate(async (cellA1, cellC3) => {
    const VHGRID = (await import('./vhgrid.js')).VHGRID;
    if (!VHGRID) throw new Error('vhgrid.js did not expose VHGRID');
    const GRID = VHGRID.buildGrid({ w: 1920, h: 1080 });
    const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
    const g = c.getContext('2d');
    const bright = (x0, y0, x1, y1) => {
      const d = g.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 200) n++;
      return n;
    };
    const outside = (cell) => bright(0, 0, 1920, cell.y) + bright(0, cell.y + cell.h, 1920, 1080)
      + bright(0, cell.y, cell.x, cell.y + cell.h) + bright(cell.x + cell.w, cell.y, 1920, cell.y + cell.h);
    const run = (fn) => { g.fillStyle = '#000'; g.fillRect(0, 0, 1920, 1080); fn(); return { inside: bright(...[cellA1, cellC3].map(() => 0)) }; };

    const a1 = VHGRID.cellOf(GRID, 'A1'), c3 = VHGRID.cellOf(GRID, 'C3');
    g.fillStyle = '#000'; g.fillRect(0, 0, 1920, 1080);
    VHGRID.gridKinetic(g, GRID, 'A1', [{ w: 'A COMPOSED FRAME', t0: 0, t1: 9 }], 1, { size: 400, color: '#fff' });
    const kineticA1 = { inside: bright(a1.x, a1.y, a1.x + a1.w, a1.y + a1.h), outside: outside(a1) };

    g.fillStyle = '#000'; g.fillRect(0, 0, 1920, 1080);
    VHGRID.gridKinetic(g, GRID, 'C3', [{ w: 'END', t0: 0, t1: 9 }], 1, { size: 400, color: '#fff' });
    const kineticC3 = { inside: bright(c3.x, c3.y, c3.x + c3.w, c3.y + c3.h), outside: outside(c3) };

    g.fillStyle = '#000'; g.fillRect(0, 0, 1920, 1080);
    VHGRID.zone(g, GRID, 'B2', (gg) => { gg.fillStyle = '#fff'; gg.fillRect(0, 0, 4000, 4000); });
    const b2 = VHGRID.cellOf(GRID, 'B2');
    const zoneB2 = { inside: bright(b2.x, b2.y, b2.x + b2.w, b2.y + b2.h), outside: outside(b2) };

    // the cinematic type rig: a whole shot (camera, dust, bloom, flare, grain) must still stay in its cell
    const VHCINE = (await import('./vhcine.js')).VHCINE;
    const cineSpec = { text: 'SHE KNEW NOTHING.', dur: 2, preset: 'push' };
    const hash = () => {
      const d = g.getImageData(0, 0, 1920, 1080).data;
      let h = 2166136261;
      for (let i = 0; i < d.length; i += 97) { h ^= d[i]; h = Math.imul(h, 16777619); }
      return h >>> 0;
    };
    const cineFrame = (tt) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 1920, 1080);
      VHGRID.gridCine(g, GRID, 'B2', cineSpec, tt, { cine: VHCINE });
      return hash();
    };
    const cineAt12 = cineFrame(1.2);
    const cineB2 = { inside: bright(b2.x, b2.y, b2.x + b2.w, b2.y + b2.h), outside: outside(b2), same: cineAt12 === cineFrame(1.2), moves: cineAt12 !== cineFrame(0.5) };

    // the template's own opening beat: it must draw inside A1, not across the frame
    window.renderOut(1);
    const film = document.getElementById('c');
    const fg = film.getContext('2d');
    const filmPx = (x0, y0, x1, y1) => {
      const d = fg.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 500) n++;
      return n;
    };
    const opening = { insideA1: filmPx(0, 0, 640, 360), outsideA1: filmPx(640, 0, 1920, 1080) + filmPx(0, 360, 640, 1080) };
    // the other two template beats must show something: an ending that is past its own cut is a black hole in the film
    const filmOn = () => {
      const d = fg.getImageData(0, 0, 1920, 1080).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++;
      return n;
    };
    window.renderOut(7);
    const moving = filmOn();
    window.renderOut(12);
    const ending = filmOn();
    window.renderOut(1);   // leave the page on the opening beat, so the saved screenshot shows the house look
    return { kineticA1, kineticC3, zoneB2, cineB2, opening, moving, ending };
  }, null, null);

  fs.writeFileSync(path.resolve('.test-tmp', 'grid-smoke.json'), JSON.stringify({ errors, proof }, null, 2));
  await page.screenshot({ path: path.resolve('.test-tmp', 'grid-smoke.png') });

  const fail = [];
  if (errors.length) fail.push('page errors: ' + errors.join(' | '));
  for (const k of ['kineticA1', 'kineticC3', 'zoneB2', 'cineB2']) {
    if (!(proof[k].inside > 0)) fail.push(`${k}: nothing drawn inside the cell`);
    if (proof[k].outside !== 0) fail.push(`${k}: ${proof[k].outside} pixels drawn OUTSIDE the cell`);
  }
  if (!proof.cineB2.same) fail.push('cineB2: the same second drew two different frames — the rig is not a pure function of t');
  if (!proof.cineB2.moves) fail.push('cineB2: t=0.5 and t=1.2 are identical — the shot is frozen');
  if (!(proof.opening.insideA1 > 0)) fail.push('template opening: nothing drawn in A1');
  if (proof.opening.outsideA1 !== 0) fail.push(`template opening: ${proof.opening.outsideA1} pixels outside A1 — the film is not using the grid`);
  if (!(proof.moving > 0)) fail.push('template moving beat: the frame is black');
  if (!(proof.ending > 0)) fail.push('template ending: the frame is black — the card is probably past its own cut (t0 missing)');
  console.log(JSON.stringify({ errors, proof }, null, 2));
  if (fail.length) { console.error('FAIL\n- ' + fail.join('\n- ')); process.exit(1); }
  console.log('PASS — every beat stayed inside its cell');
} finally { await browser.close(); }
