// Tests for vhcine.js — the cinematic type rig.
//
// The contract under test is the film contract applied to a word: the picture is a pure function of t (no clock, no
// unseeded random, nothing carried between frames), the cue sheet scales with the beat instead of assuming 2 s, the
// layout stays inside the box it was given, and the camera only ever pushes in. The rig is also what gridCine() draws,
// so the cell clip is asserted here too: the cinematic beat may not spill into the next shot.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { VHCINE } from './vhcine.js';
import { buildGrid, cellOf, gridCine } from './vhgrid.js';

// A canvas that records what it was told to do. Gradients are reported as plain tokens, so two runs at the same t can be
// compared with deepEqual even though the canvas API returns fresh objects every call.
function recorder() {
  const calls = [];
  const gradient = (kind) => ({ addColorStop: (at, color) => calls.push(['stop', kind, at, color]) });
  const g = {
    calls,
    save: () => calls.push(['save']),
    restore: () => calls.push(['restore']),
    setTransform: (...a) => calls.push(['setTransform', ...a]),
    translate: (...a) => calls.push(['translate', ...a]),
    rotate: (...a) => calls.push(['rotate', ...a]),
    scale: (...a) => calls.push(['scale', ...a]),
    beginPath: () => calls.push(['beginPath']),
    rect: (...a) => calls.push(['rect', ...a]),
    clip: () => calls.push(['clip']),
    fillRect: (...a) => calls.push(['fillRect', ...a]),
    fillText: (...a) => calls.push(['fillText', ...a]),
    arc: (...a) => calls.push(['arc', ...a]),
    fill: () => calls.push(['fill']),
    measureText: (s) => ({ width: String(s).length * 10 }),
    createRadialGradient: (...a) => { calls.push(['radial', ...a]); return gradient('radial'); },
    createLinearGradient: (...a) => { calls.push(['linear', ...a]); return gradient('linear'); },
    createPattern: () => { calls.push(['pattern']); return {}; },
  };
  for (const k of ['font', 'letterSpacing', 'textAlign', 'textBaseline', 'fillStyle', 'globalAlpha',
    'globalCompositeOperation', 'filter', 'shadowColor', 'shadowBlur', 'lineWidth', 'lineJoin']) {
    let v;
    Object.defineProperty(g, k, {
      get: () => v,
      set: (x) => { v = x; calls.push([k, x && typeof x === 'object' ? 'gradient' : x]); },
    });
  }
  return g;
}

test('vhcine: the cue sheet is ordered and keeps its shape at 1 s, 2 s and 6 s', () => {
  for (const dur of [1, 2, 6]) {
    const p = VHCINE.plan({ dur, words: 3 });
    assert.equal(p.dur, dur);
    const order = [p.ignite, p.start, p.pushIn, p.rule, p.pushOut, p.snap, p.cut];
    for (let i = 1; i < order.length; i++) {
      assert.ok(order[i] > order[i - 1], `cue ${i} must come after cue ${i - 1} at ${dur}s (${order[i - 1]} -> ${order[i]})`);
    }
    assert.ok(p.cut < dur, 'the cut happens inside the beat');
    assert.ok(p.start + p.step * 2 + p.reveal < p.cut, `the last word lands before the cut at ${dur}s`);
  }
});

test('vhcine: one word has no stagger, and a longer beat spreads the stagger but caps it', () => {
  assert.equal(VHCINE.plan({ dur: 2, words: 1 }).step, 0);
  assert.equal(VHCINE.plan({ dur: 2, words: 2 }).step, 0.16);
  assert.equal(VHCINE.plan({ dur: 60, words: 5 }).step, 0.15, 'a very long beat still assembles in half a second');
});

test('vhcine: the same second always draws exactly the same frame', () => {
  const opts = { w: 640, h: 360, dur: 2, text: 'SHE KNEW NOTHING.' };
  const a = recorder(), b = recorder();
  VHCINE.shot(a, opts, 1.2);
  VHCINE.shot(b, opts, 1.2);
  assert.deepEqual(a.calls, b.calls, 'two draws at t=1.2 differ, so a chunked render would not match its neighbours');
  const c = recorder();
  VHCINE.shot(c, opts, 0.6);
  assert.notDeepEqual(a.calls, c.calls, 't=0.6 and t=1.2 draw the same thing');
});

test('vhcine: nothing is painted before its cue — the first frame is light, not letters', () => {
  const opts = { w: 640, h: 360, dur: 2, text: 'SHE KNEW NOTHING.' };
  const first = recorder();
  VHCINE.shot(first, opts, 0);
  assert.equal(first.calls.filter((c) => c[0] === 'fillText').length, 0, 'a word appeared before its reveal began');
  const later = recorder();
  VHCINE.shot(later, opts, 1.5);
  assert.ok(later.calls.some((c) => c[0] === 'fillText'), 'the words never arrived at all');
});

test('vhcine: layout fits the box it was given and keeps every word in order', () => {
  const g = recorder();
  const lay = VHCINE.layout(g, { w: 800, h: 450, text: 'SHE KNEW NOTHING.' });
  assert.ok(lay.size > 0);
  assert.ok(lay.width <= 800 * 0.86 + 1e-6, `type is ${lay.width}px wide in a 688px box`);
  assert.ok(lay.height <= 450 * 0.70 + 1e-6, `type is ${lay.height}px tall in a 315px box`);
  const words = lay.rows.flatMap((r) => r.words);
  assert.deepEqual(words.map((w) => w.text), ['SHE', 'KNEW', 'NOTHING.']);
  assert.deepEqual(words.map((w) => w.at), [0, 1, 2], 'the stagger index is sequential');
});

test('vhcine: layout honours explicit lines and an explicit size', () => {
  const g = recorder();
  const lay = VHCINE.layout(g, { w: 800, h: 450, lines: ['THE', 'READER'], size: 120 });
  assert.equal(lay.rows.length, 2);
  assert.equal(lay.size, 120);
  assert.deepEqual(lay.rows.flatMap((r) => r.words).map((w) => w.text), ['THE', 'READER']);
});

test('vhcine: the camera pushes in and never pulls out of the frame', () => {
  const p = VHCINE.plan({ dur: 2, words: 3 });
  let last = 0;
  for (let i = 0; i <= 40; i++) {
    const cam = VHCINE.camera((i / 40) * 2, p, { camera: 'push' });
    assert.ok(cam.z >= 1 - 1e-9, 'a push never shrinks the world below the frame');
    assert.ok(cam.z >= last - 1e-9, 'the push went backwards');
    last = cam.z;
  }
  assert.ok(last > 1.05, 'the camera has moved by the cut');
  const hold = VHCINE.camera(2, p, { camera: 'hold' });
  assert.equal(hold.z, 1, 'a hold card does not move');
  assert.equal(hold.wx, 0, 'a hold card does not weave horizontally');
  assert.equal(hold.wy, 0, 'a hold card does not weave vertically');
  assert.equal(hold.roll, 0, 'a hold card has no roll');
});

test('vhcine: a preset is a mood, and an explicit option still wins', () => {
  assert.equal(VHCINE.withPreset({ preset: 'slam' }).entrance, 'slam');
  assert.equal(VHCINE.withPreset({ preset: 'slam' }).camera, 'snap');
  assert.equal(VHCINE.withPreset({ preset: 'slam', entrance: 'rise' }).entrance, 'rise');
  assert.deepEqual(VHCINE.withPreset({}), {});
  for (const name of ['push', 'slam', 'quiet', 'hold']) assert.ok(VHCINE.presets[name], `preset ${name} is missing`);
});

test('vhcine: shot() resolves the preset, so a hold card is actually still', () => {
  const base = { w: 640, h: 360, dur: 2, text: 'THE END' };
  const hold = recorder();
  VHCINE.shot(hold, { ...base, preset: 'hold' }, 1.5);
  assert.equal(hold.calls.filter((c) => c[0] === 'arc').length, 0, 'a hold card drew dust');
  assert.ok(hold.calls.filter((c) => c[0] === 'rotate').every((c) => c[1] === 0), 'a hold card weaves');
  const push = recorder();
  VHCINE.shot(push, { ...base, preset: 'push' }, 1.5);
  assert.ok(push.calls.some((c) => c[0] === 'arc'), 'the house move has no dust');
  const slam = recorder();
  VHCINE.shot(slam, { ...base, preset: 'slam' }, 1.5);
  assert.ok(slam.calls.filter((c) => c[0] === 'scale').length > push.calls.filter((c) => c[0] === 'scale').length,
    'slam should scale each word, push should only scale the camera');
});

test('vhcine: no clock and no unseeded random, so a frame is a pure function of t', () => {
  const src = fs.readFileSync(new URL('./vhcine.js', import.meta.url), 'utf8');
  assert.ok(!/Date\.now|new Date|performance\.now/.test(src), 'vhcine.js reads a clock');
  assert.ok(!/Math\.random/.test(src), 'vhcine.js uses unseeded randomness');
});

test('vhcine: the template copy is the same file, so a new film and a render never disagree', () => {
  // engine-hooks/vhcine.js is the master; templates/new-film/vhcine.js is the copy a new film gets (render.js opens the
  // page over file://, where nothing outside the film's own folder exists). Copy again with:
  //   cp engine-hooks/vhcine.js templates/new-film/vhcine.js
  const master = fs.readFileSync(new URL('./vhcine.js', import.meta.url), 'utf8');
  const copy = fs.readFileSync(new URL('../templates/new-film/vhcine.js', import.meta.url), 'utf8');
  assert.equal(copy, master, 'templates/new-film/vhcine.js drifted from engine-hooks/vhcine.js');
});

test('vhcine: gridCine clips to the cell and hands the rig the inner box and the beat-local time', () => {
  const grid = buildGrid({ preset: 'thirds', w: 900, h: 600 });
  const cell = cellOf(grid, 'B2');
  const g = recorder();
  let seen = null;
  const cine = { shot: (gg, opts, t) => { seen = { opts, t }; gg.fillText('X', 0, 0); } };
  gridCine(g, grid, 'B2', { text: 'A', t0: 2, dur: 3 }, 2.5, { cine });
  const pad = 0;
  assert.deepEqual(g.calls.slice(0, 5), [
    ['save'],
    ['beginPath'],
    ['rect', cell.x + pad, cell.y + pad, cell.w - pad * 2, cell.h - pad * 2],
    ['clip'],
    ['translate', cell.x + pad, cell.y + pad],
  ]);
  assert.equal(seen.opts.w, cell.w - pad * 2);
  assert.equal(seen.opts.h, cell.h - pad * 2);
  assert.equal(seen.t, 0.5, 'the rig sees beat-local time, not film time');
  assert.equal(g.calls.at(-1)[0], 'restore', 'the clip must be undone or every later beat inherits it');
});

test('vhcine: bg false leaves the film\'s own picture instead of painting a dark box', () => {
  const base = { w: 640, h: 360, dur: 2, text: 'ICE COLD' };
  const dark = recorder();
  VHCINE.shot(dark, base, 1);
  assert.ok(dark.calls.some((c) => c[0] === 'fillStyle' && c[1] === '#04050a'), 'the default is the rig\'s near-black');
  const over = recorder();
  VHCINE.shot(over, { ...base, bg: false }, 1);
  assert.ok(!over.calls.some((c) => c[0] === 'fillStyle' && c[1] === '#04050a'), 'bg:false must not paint the room');
  // the world still draws: the light pool and the rim are in the air, not a wall
  assert.ok(over.calls.some((c) => c[0] === 'radial'), 'the pool still draws over the film');
  assert.ok(over.calls.some((c) => c[0] === 'fillText'), 'the words still draw');
});
