// Tests for beats.js — the beat map a film cuts on. The rule under test: a track is measured once, the map is written to
// audio/beats.json, and a map that still describes the file is returned as cached instead of being analysed again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tracks, pick, read, readOrEmpty, detect, status, BEATS_FILE } from './beats.js';
import { TOOLS } from './util.js';

const hasFfmpeg = fs.existsSync(TOOLS.ffmpeg);

// writeWav(file, clicks, bpm): a mono 16-bit click track at 22050 Hz, so the tempo is exact and the test does not depend on
// a sample the repository would have to carry.
function writeWav(file, { bpm = 120, seconds = 4, sr = 22050 } = {}) {
  const n = Math.round(sr * seconds);
  const data = Buffer.alloc(n * 2);
  const period = (60 / bpm) * sr;
  for (let i = 0; i < n; i++) {
    const phase = i % Math.round(period);
    const click = phase < sr * 0.012 ? Math.sin((2 * Math.PI * 1000 * i) / sr) * Math.exp(-phase / (sr * 0.004)) : 0;
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(click * 32000))), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8);
  header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sr, 24); header.writeUInt32LE(sr * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write('data', 36); header.writeUInt32LE(data.length, 40);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([header, data]));
}

function film() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-beats-'));
  writeWav(path.join(dir, 'audio', 'bed.wav'), { bpm: 120, seconds: 4 });
  return dir;
}

test('the bed is the track, not the mixdown and not the voice', () => {
  const dir = film();
  writeWav(path.join(dir, 'audio', 'vo_main.wav'), { bpm: 90, seconds: 2 });
  writeWav(path.join(dir, 'audio', 'mix.wav'), { bpm: 60, seconds: 2 });
  const all = tracks(dir);
  assert.equal(all[0].file, path.join('audio', 'bed.wav'));
  assert.equal(pick(dir).file, path.join('audio', 'bed.wav'), 'the mixdown is never picked over the bed');
  // an explicit file is honoured, and a missing one says what is there
  assert.equal(pick(dir, 'vo_main.wav').name, 'vo_main.wav');
  assert.equal(pick(dir, 'mix.wav').name, 'mix.wav');
  assert.throws(() => pick(dir, 'nope.wav'), /no audio track/);
});

test('a film whose only sound is the mixdown still gets a map', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-beats-mix-'));
  writeWav(path.join(dir, 'audio', 'mix.wav'), { bpm: 100, seconds: 2 });
  assert.equal(pick(dir).name, 'mix.wav');
});

test('a film with no audio says so instead of writing an empty map', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-beats-empty-'));
  await assert.rejects(() => detect(dir), (e) => e.code === 409 && /no audio track/.test(e.message));
  assert.equal(read(dir), null);
  assert.deepEqual(readOrEmpty(dir).beat_times, [], 'a film can always load a map, even an empty one');
});

test('detect writes the map next to the film and a second call is cached', { skip: !hasFfmpeg && 'no ffmpeg' }, async () => {
  const dir = film();
  const first = await detect(dir);
  assert.equal(first.cached, false);
  assert.ok(Math.abs(first.bpm - 120) <= 1, `${first.bpm} BPM`);
  assert.ok(first.beat_times.length >= 6, `${first.beat_times.length} beats`);
  assert.equal(first.source.file, path.join('audio', 'bed.wav'));
  const stored = read(dir);
  assert.equal(stored.bpm, first.bpm);
  assert.ok(fs.existsSync(path.join(dir, BEATS_FILE)));
  // same file, same size, same mtime: the map is returned, not re-measured
  const second = await detect(dir);
  assert.equal(second.cached, true);
  assert.deepEqual(second.beat_times, first.beat_times);
  // force re-measures
  assert.equal((await detect(dir, { force: true })).cached, false);
});

test('status says when the map no longer describes the track', { skip: !hasFfmpeg && 'no ffmpeg' }, async () => {
  const dir = film();
  assert.equal(status(dir).exists, false);
  await detect(dir);
  const ok = status(dir);
  assert.equal(ok.ok, true);
  assert.equal(ok.stale, false);
  assert.ok(Math.abs(ok.bpm - 120) <= 1, `${ok.bpm} BPM`);
  assert.match(ok.summary, /BPM/);
  // the bed is replaced: the old map is stale, not silently trusted
  writeWav(path.join(dir, 'audio', 'bed.wav'), { bpm: 90, seconds: 4 });
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(path.join(dir, 'audio', 'bed.wav'), later, later);
  assert.equal(status(dir).stale, true);
});
