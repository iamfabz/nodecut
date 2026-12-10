// Tests for vhbeats.js — the beat map a film cuts to. The rule under test: the map is measured from the track, not
// assumed from a round number, and using it stays a pure function of t.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze, pulseMap, nearestBeat, onBeat, beatIndex, summary } from './vhbeats.js';

// a click track: a short decaying burst on every beat, silence between. The simplest signal a detector must get right.
function clickTrack({ bpm = 120, seconds = 8, sr = 8000, offset = 0.25, gain = 0.9 } = {}) {
  const n = Math.round(seconds * sr);
  const x = new Float32Array(n);
  const period = 60 / bpm;
  const burst = Math.round(0.02 * sr);
  for (let t = offset; t < seconds; t += period) {
    const a = Math.round(t * sr);
    for (let j = 0; j < burst && a + j < n; j++) x[a + j] += gain * Math.exp(-j / (0.004 * sr));
  }
  return x;
}

test('analyze finds the tempo and the first beat of a 120 BPM click track', () => {
  const r = analyze(clickTrack({ bpm: 120, seconds: 8, offset: 0.25 }), 8000);
  assert.equal(r.silent, false);
  assert.ok(Math.abs(r.bpm - 120) <= 2, `detected ${r.bpm} BPM`);
  assert.ok(Math.abs(r.offset - 0.25) <= 0.06, `first beat at ${r.offset}s`);
  assert.ok(r.beat_times.length >= 14 && r.beat_times.length <= 17, `${r.beat_times.length} beats`);
  assert.ok(r.beat_times[0] >= 0.19 && r.beat_times[0] <= 0.31, `first beat time ${r.beat_times[0]}`);
  assert.ok(r.onsets.length >= 12, `${r.onsets.length} onsets`);
});

test('a slow track is not reported as double tempo', () => {
  const r = analyze(clickTrack({ bpm: 90, seconds: 10, offset: 0.1 }), 8000);
  assert.ok(Math.abs(r.bpm - 90) <= 2, `detected ${r.bpm} BPM`);
  // and the beat times are one per beat, not two
  const gaps = r.beat_times.slice(1).map((t, i) => t - r.beat_times[i]);
  const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
  assert.ok(Math.abs(mean - 60 / 90) < 0.02, `mean gap ${mean}s`);
});

// a track whose tempo slides from startBpm to endBpm: a real bed, played by people, does not keep one period.
function driftingTrack({ seconds = 10, sr = 8000, startBpm = 120, endBpm = 108, offset = 0.2, gain = 0.9 } = {}) {
  const n = Math.round(seconds * sr);
  const x = new Float32Array(n);
  const burst = Math.round(0.02 * sr);
  const clicks = [];
  for (let t = offset; t < seconds;) {
    clicks.push(t);
    const bpm = startBpm + (endBpm - startBpm) * (t / seconds);
    t += 60 / bpm;
  }
  for (const t of clicks) {
    const a = Math.round(t * sr);
    for (let j = 0; j < burst && a + j < n; j++) x[a + j] += gain * Math.exp(-j / (0.004 * sr));
  }
  return { x, clicks };
}

test('a drifting track keeps its beats on the real clicks from the first bar to the last', () => {
  const { x, clicks } = driftingTrack({ seconds: 10, startBpm: 120, endBpm: 108 });
  const r = analyze(x, 8000);
  assert.ok(r.beat_times.length >= clicks.length - 2, `${r.beat_times.length} beats for ${clicks.length} clicks`);
  // every detected beat is a real click, within 30 ms — a fixed 120 BPM grid would be ~0.3 s off by the end
  const missed = r.beat_times.filter((t) => !clicks.some((c) => Math.abs(c - t) <= 0.03));
  assert.deepEqual(missed, [], `beats that are not clicks: ${missed.join(', ')}`);
  const last = r.beat_times[r.beat_times.length - 1];
  assert.ok(Math.abs(last - clicks[clicks.length - 1]) <= 0.05, `last beat ${last}s vs click ${clicks[clicks.length - 1]}s`);
});

test('silence and too-short tracks return no map instead of inventing one', () => {
  const silent = analyze(new Float32Array(8000 * 4), 8000);
  assert.equal(silent.bpm, null);
  assert.deepEqual(silent.beat_times, []);
  assert.equal(silent.silent, true);
  const tiny = analyze(new Float32Array(100), 8000);
  assert.equal(tiny.bpm, null);
  assert.equal(summary(silent), 'No beat map: the track is silent or too short — use pulse(t, bpm) with a stated tempo.');
});

test('the analysis is deterministic: the same track twice gives the same map', () => {
  const x = clickTrack({ bpm: 128, seconds: 6 });
  const a = analyze(x, 8000), b = analyze(x, 8000);
  assert.equal(a.bpm, b.bpm);
  assert.equal(a.offset, b.offset);
  assert.deepEqual(a.beat_times, b.beat_times);
  assert.deepEqual(a.onsets, b.onsets);
});

test('pulseMap peaks on the beat, decays before the next one, and falls back without a map', () => {
  const times = [0, 0.5, 1, 1.5];
  assert.equal(pulseMap(0, times), 1);
  assert.ok(pulseMap(0.5, times) > 0.99, 'the next beat peaks again');
  assert.ok(pulseMap(0.25, times) < 0.2, 'halfway between beats it has decayed');
  assert.ok(pulseMap(0.6, times) > pulseMap(0.9, times), 'it decays away from the beat');
  assert.equal(pulseMap(0.25, [], { fallback: 0.4 }), 0.4);
  assert.equal(pulseMap(-1, times), 0, 'before the first beat there is nothing to pulse');
  assert.equal(pulseMap(0.25, times, { decay: 10 }), pulseMap(0.25, times, { decay: 10 }), 'deterministic');
});

test('nearestBeat gives a signed distance and the beats on both sides', () => {
  const times = [0, 0.5, 1, 1.5];
  const near = nearestBeat(0.52, times);
  assert.equal(near.time, 0.5);
  assert.ok(Math.abs(near.delta + 0.02) < 1e-9, 'the beat is behind t, so delta is negative');
  assert.equal(near.before, 0.5);
  assert.equal(near.after, 1);
  const before = nearestBeat(0.1, times);
  assert.equal(before.time, 0);
  assert.ok(before.delta < 0, 'a beat in the past is negative');
  assert.deepEqual(nearestBeat(0, []), { index: -1, time: null, delta: Infinity, before: null, after: null });
});

test('onBeat and beatIndex answer the two questions a cut asks', () => {
  const times = [0, 0.5, 1, 1.5];
  assert.equal(onBeat(1.01, times, 0.04), true);
  assert.equal(onBeat(1.2, times, 0.04), false);
  assert.equal(beatIndex(0.9, times), 1);
  assert.equal(beatIndex(-0.1, times), -1);
});

test('a map is small enough to ship in a film folder and readable by a person', () => {
  const r = analyze(clickTrack({ bpm: 120, seconds: 4 }), 8000);
  const json = JSON.stringify({ bpm: r.bpm, offset: r.offset, beat_times: r.beat_times, onsets: r.onsets });
  assert.ok(json.length < 4000, `${json.length} bytes`);
  assert.match(summary(r), /BPM · first beat/);
});

test('the new-film template ships this exact module and loads the map it writes', () => {
  const here = fs.readFileSync(new URL('./vhbeats.js', import.meta.url), 'utf8');
  const copy = fs.readFileSync(new URL('../templates/new-film/vhbeats.js', import.meta.url), 'utf8');
  assert.equal(copy, here, 'templates/new-film/vhbeats.js drifted from engine-hooks/vhbeats.js');
  const film = fs.readFileSync(new URL('../templates/new-film/film.js', import.meta.url), 'utf8');
  assert.match(film, /audio\/beats\.json/, 'the template must load the beat map it tells agents to make');
  assert.match(film, /pulseMap/, 'the template must cut on the measured beats, not only a guessed tempo');
  assert.match(film, /pulse\(t, 120\)/, 'the guessed tempo stays as the fallback');
});
