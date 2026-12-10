// Tests for frameaudit.js — the "is there a picture on screen?" check. The rule under test: a film whose frames are
// almost all black or a single flat colour is reported, with the times and the fix, instead of being called a success.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyGray, judge, audit } from './frameaudit.js';
import { TOOLS } from './util.js';

const frame = (n, value) => Uint8Array.from({ length: n }, () => value);
const hasFfmpeg = fs.existsSync(TOOLS.ffmpeg) && fs.existsSync(TOOLS.ffprobe);

// a detailed frame: a horizontal ramp, so mean and spread are both real
function ramp(n, from = 20, to = 220) {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = Math.round(from + ((to - from) * i) / (n - 1));
  return b;
}

test('a black frame is empty, and it says why', () => {
  const r = classifyGray(frame(1440, 0));
  assert.equal(r.empty, true);
  assert.equal(r.reason, 'near-black');
  assert.equal(r.mean, 0);
  assert.equal(r.dark, 1);
});

test('a dark frame with real detail in it is NOT empty', () => {
  // a line of type on a black field: most pixels are dark, but there is a picture
  const b = new Uint8Array(160 * 90);
  for (let i = 0; i < b.length; i++) b[i] = 8;
  for (let y = 40; y < 50; y++) for (let x = 20; x < 140; x++) b[y * 160 + x] = 220;
  const r = classifyGray(b);
  assert.equal(r.empty, false, `dark ratio ${r.dark}, sd ${r.sd}`);
});

test('a flat colour is empty however bright it is', () => {
  const r = classifyGray(frame(1440, 155));
  assert.equal(r.empty, true);
  assert.equal(r.reason, 'flat colour');
});

test('a detailed frame is not empty', () => {
  assert.equal(classifyGray(ramp(1440)).empty, false);
});

test('judge stays quiet when the film has a picture, and names the times when it does not', () => {
  const good = Array.from({ length: 9 }, (_, i) => ({ t: i, ...classifyGray(ramp(1440, 10, 240)) }));
  assert.equal(judge(good).ok, true);
  const bad = Array.from({ length: 9 }, (_, i) => ({ t: i, ...classifyGray(frame(1440, 4)) }));
  const r = judge(bad);
  assert.equal(r.ok, false);
  assert.equal(r.empty, 9);
  assert.equal(r.total, 9);
  assert.match(r.summary, /9 of 9 sampled frames are empty/);
  assert.match(r.summary, /0s/);
  assert.match(r.summary, /zoneFor/, 'the fix must name the full-frame draw');
  // three empty frames of nine is an opening and a closing fade, not an empty film
  assert.equal(judge([...bad.slice(0, 3), ...good.slice(3)]).ok, true);
});

test('a film too short to sample is not judged', () => {
  const r = judge([{ t: 0, ...classifyGray(frame(1440, 0)) }]);
  assert.equal(r.ok, true);
  assert.equal(r.checked, false);
});

test('audit measures a real black clip and a real picture differently', { skip: !hasFfmpeg && 'no ffmpeg' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-frameaudit-'));
  const make = (name, source) => {
    const out = path.join(dir, name);
    const r = spawnSync(TOOLS.ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', out]);
    assert.equal(r.status, 0, String(r.stderr));
    return out;
  };
  const black = await audit(make('black.mp4', 'color=c=black:s=320x180:d=4'));
  assert.equal(black.checked, true);
  assert.equal(black.ok, false);
  assert.ok(black.empty >= 4, `${black.empty}/${black.total}`);
  const picture = await audit(make('picture.mp4', 'testsrc2=s=320x180:d=4'));
  assert.equal(picture.checked, true);
  assert.equal(picture.ok, true);
  // a file that is not a film is "unchecked", not "empty": the note must never guess
  const junk = path.join(dir, 'junk.mp4');
  fs.writeFileSync(junk, 'not a video');
  assert.equal((await audit(junk)).checked, false);
});
