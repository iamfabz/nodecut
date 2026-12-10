// vhbeats.js — the film's own beat map: analyse the track ONCE, then every cut, pop and word lands on the music.
//
// The failure this exists to stop: a film that "uses the music" by calling pulse(t, 120) and hoping. The bed is never
// 120 BPM, its first downbeat is never at 0, and a real song changes feel. A cut that is 40 ms off a kick reads as a
// mistake even when nobody can name it.
//
// So the analysis is a build step, not a render step:
//
//   1. server/beats.js decodes the bed to mono PCM and calls analyze() here;
//   2. the result is written to audio/beats.json (bpm, offset, beat_times, onsets);
//   3. film.js loads that JSON and calls pulseMap(t, beatTimes) / nearestBeat(t, beatTimes).
//
// Nothing here reads audio at render time: renderOut(t) stays a pure function of t, a frame can be re-rendered alone and
// matches its neighbours. Pure functions, no browser, no clock, no randomness.
//
//   import { analyze, pulseMap, nearestBeat } from './vhbeats.js';
//   const map = analyze(samples, 22050);       // { bpm, offset, beat_times, onsets, duration }
//   const hit = pulseMap(t, map.beat_times);   // 1 on the beat, decaying to 0 before the next one

const clamp01 = (x) => Math.max(0, Math.min(1, x));

// ---- analysis ---------------------------------------------------------------------------------------------

// localMean(x, i, w) -> the mean of x over [i-w, i+w]. Used to remove the slow loudness drift of a track so a quiet
// verse still produces onsets and a loud chorus does not produce a wall of them.
function localMean(x, i, w) {
  let s = 0, n = 0;
  for (let j = Math.max(0, i - w); j < Math.min(x.length, i + w + 1); j++) { s += x[j]; n++; }
  return n ? s / n : 0;
}

// energyEnvelope(samples, hop) -> per-frame RMS. The frame is the unit of time for everything below.
function energyEnvelope(x, hop) {
  const frames = Math.floor(x.length / hop);
  const e = new Float64Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    const a = i * hop;
    for (let j = 0; j < hop; j++) { const v = x[a + j]; s += v * v; }
    e[i] = Math.sqrt(s / hop);
  }
  return e;
}

// onsetStrength(energy, fps) -> positive energy jumps with the local average removed.
// This is the cheap, honest onset detector: a kick, a snare and a piano note all raise the frame's RMS, and a sustained
// pad does not. It is not a spectral-flux detector, and it does not need to be: the film needs beat times, not a
// transcription.
function onsetStrength(energy, fps) {
  const n = energy.length;
  const flux = new Float64Array(n);
  for (let i = 1; i < n; i++) flux[i] = Math.max(0, energy[i] - energy[i - 1]);
  const w = Math.max(2, Math.round(fps * 0.12));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.max(0, flux[i] - localMean(flux, i, w) * 0.9);
  return out;
}

// tempoFromAutocorrelation(strength, fps, opts) -> { bpm, periodFrames, confidence }.
// The onset train is periodic, so it correlates with itself one beat later. The lag with the highest normalised
// correlation is the period. Folding keeps the answer in a musical range: a detector that reports 240 for a 120 BPM
// track is not wrong, it is counting eighth notes, and a film cannot tell the difference until it cuts twice as fast.
function tempoFromAutocorrelation(strength, fps, opts = {}) {
  const lo = opts.minBpm || 50, hi = opts.maxBpm || 200;
  const minLag = Math.max(1, Math.round((fps * 60) / hi));
  const maxLag = Math.min(strength.length - 1, Math.round((fps * 60) / lo));
  if (maxLag <= minLag) return { bpm: null, periodFrames: 0, confidence: 0 };
  let best = -1, bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0, a = 0, b = 0;
    for (let i = lag; i < strength.length; i++) {
      s += strength[i] * strength[i - lag];
      a += strength[i] * strength[i];
      b += strength[i - lag] * strength[i - lag];
    }
    const den = Math.sqrt(a * b);
    const r = den > 0 ? s / den : 0;
    if (r > best) { best = r; bestLag = lag; }
  }
  if (!bestLag) return { bpm: null, periodFrames: 0, confidence: 0 };
  let bpm = (fps * 60) / bestLag;
  // octave fold into 70..160: the range a person would tap
  while (bpm > 160) bpm /= 2;
  while (bpm > 0 && bpm < 70) bpm *= 2;
  return { bpm: Math.round(bpm * 10) / 10, periodFrames: (fps * 60) / bpm, confidence: Math.round(Math.max(0, best) * 100) / 100 };
}

// phaseOffset(strength, periodFrames, fps) -> the time of the first beat, in seconds.
// With the period known, the only question left is where the grid sits. Try every frame inside one period and keep the
// one whose beats collect the most onset strength.
function phaseOffset(strength, periodFrames, fps) {
  const p = Math.max(1, periodFrames);
  const steps = Math.max(1, Math.round(p));
  let best = -1, bestPhase = 0;
  for (let phase = 0; phase < steps; phase++) {
    let s = 0, n = 0;
    for (let i = phase; i < strength.length; i += p) { s += strength[Math.round(i)] || 0; n++; }
    const score = n ? s / Math.sqrt(n) : 0;   // normalise: a longer film must not win just by having more beats
    if (score > best) { best = score; bestPhase = phase; }
  }
  return bestPhase / fps;
}

// analyze(samples, sampleRate, opts) -> the beat map.
//
//   samples    Float32Array (or array) of mono samples, -1..1
//   sampleRate Hz of those samples
//   opts       { hop, minBpm, maxBpm, maxBeats }
//
// Returns { bpm, offset, beat_times, onsets, duration, frames, fps, confidence, silent }.
// A silent or too-short track returns bpm: null and no beats — the caller must fall back to a fixed tempo, never invent
// a grid that is not there.
export function analyze(samples, sampleRate, opts = {}) {
  const sr = +sampleRate || 22050;
  const x = samples instanceof Float32Array ? samples : Float32Array.from(samples || []);
  const duration = x.length / sr;
  const empty = { bpm: null, offset: 0, beat_times: [], onsets: [], duration: Math.round(duration * 1000) / 1000, frames: 0, fps: 0, confidence: 0, silent: true };
  if (!x.length || !(duration > 0.2)) return empty;

  const hop = Math.max(32, Math.round(opts.hop || sr * 0.0116));   // ~11.6 ms, the usual 512 at 44.1 kHz
  const fps = sr / hop;
  const energy = energyEnvelope(x, hop);
  if (!energy.length) return empty;
  let peak = 0;
  for (let i = 0; i < energy.length; i++) peak = Math.max(peak, energy[i]);
  if (peak < 1e-4) return { ...empty, frames: energy.length, fps };

  const strength = onsetStrength(energy, fps);
  const tempo = tempoFromAutocorrelation(strength, fps, opts);
  if (!tempo.bpm) return { ...empty, frames: energy.length, fps, silent: false };

  const offset = phaseOffset(strength, tempo.periodFrames, fps);

  // onsets: local maxima of the strength, above mean + half a standard deviation, at least 80 ms apart. These are the
  // "moments" a film can cut on that are not necessarily on the grid (a vocal stab, a door slam).
  const onsets = [];
  let sum = 0;
  for (let i = 0; i < strength.length; i++) sum += strength[i];
  const mean = sum / strength.length;
  let varSum = 0;
  for (let i = 0; i < strength.length; i++) { const d = strength[i] - mean; varSum += d * d; }
  const sd = Math.sqrt(varSum / strength.length);
  const gate = mean + sd * 0.5;
  let last = -1e9;
  for (let i = 1; i < strength.length - 1; i++) {
    if (strength[i] < gate) continue;
    if (strength[i] < strength[i - 1] || strength[i] < strength[i + 1]) continue;
    const t = i / fps;
    if (t - last < 0.08) continue;
    last = t;
    onsets.push(Math.round(t * 1000) / 1000);
    if (onsets.length >= 600) break;
  }

  // The grid gives the tempo; the onsets give the truth. A track played by people drifts a few milliseconds per bar, so
  // the walk starts on the first real onset and every later beat is pulled onto an onset within a tolerance it could
  // plausibly be (never more than a fraction of a beat); the next beat is predicted from the corrected one — a
  // phase-locked walk, not a fixed grid that slides off the music by the end. Where nothing is hit — a sustained pad —
  // the predicted time stands, so the map never invents a beat.
  const period = 60 / tempo.bpm;
  const tol = Math.min(0.06, period * 0.12);
  const beatTimes = [];
  const maxBeats = opts.maxBeats || 4000;
  let o = 0, t = onsets.length ? onsets[0] : offset;
  while (beatTimes.length < maxBeats && t < duration) {
    while (o < onsets.length && onsets[o] < t - tol) o++;
    if (o < onsets.length && Math.abs(onsets[o] - t) <= tol) t = onsets[o];
    const prev = beatTimes[beatTimes.length - 1];
    if (prev == null || t - prev >= 0.03) beatTimes.push(Math.round(t * 1000) / 1000);
    t += period;
  }

  return {
    bpm: tempo.bpm,
    offset: beatTimes.length ? beatTimes[0] : Math.round(offset * 1000) / 1000,
    beat_times: beatTimes,
    onsets,
    duration: Math.round(duration * 1000) / 1000,
    frames: energy.length,
    fps: Math.round(fps * 100) / 100,
    confidence: tempo.confidence,
    silent: false,
  };
}

// ---- using the map at render time -------------------------------------------------------------------------

// beatBefore(t, times) -> index of the last beat at or before t, or -1.
function beatBefore(t, times) {
  let lo = 0, hi = times.length - 1, hit = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) { hit = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return hit;
}

// nearestBeat(t, times) -> the closest beat: { index, time, delta, before, after }.
// delta is signed (negative = the beat has passed), which is what a "cut 2 frames early" check needs.
export function nearestBeat(t, times) {
  const list = Array.isArray(times) ? times : [];
  if (!list.length) return { index: -1, time: null, delta: Infinity, before: null, after: null };
  const i = beatBefore(t, list);
  const before = i >= 0 ? list[i] : null;
  const after = i + 1 < list.length ? list[i + 1] : null;
  const dB = before == null ? Infinity : t - before;
  const dA = after == null ? Infinity : after - t;
  if (dB <= dA) return { index: i, time: before, delta: -dB, before, after };
  return { index: i + 1, time: after, delta: dA, before, after };
}

// pulseMap(t, times, opts) -> 1 on a beat, decaying to 0 before the next one.
// Same feel as vhcraft's pulse(t, bpm), but the beats are the track's real ones, so a tempo change or an off-grid intro
// does not smear the cut. opts.decay is in seconds (default 0.12); opts.fallback is returned when there is no map, so a
// film can write `pulseMap(t, BEATS) || pulse(t, 120)`.
export function pulseMap(t, times, opts = {}) {
  const list = Array.isArray(times) ? times : [];
  if (!list.length) return opts.fallback ?? 0;
  const i = beatBefore(t, list);
  if (i < 0) return opts.before ?? 0;
  const decay = Math.max(1e-4, opts.decay ?? 0.12);
  return clamp01(Math.exp(-Math.max(0, t - list[i]) / decay));
}

// onBeat(t, times, window) -> true when t is within `window` seconds of a beat. For a cut or a hard flash.
export function onBeat(t, times, window = 0.04) {
  const n = nearestBeat(t, times);
  return n.time != null && Math.abs(n.delta) <= window;
}

// beatIndex(t, times) -> which beat of the track this moment belongs to (0-based, -1 before the first).
export function beatIndex(t, times) {
  return beatBefore(t, Array.isArray(times) ? times : []);
}

// summary(map) -> one line for a tool reply or a log.
export function summary(map) {
  if (!map || map.bpm == null) return 'No beat map: the track is silent or too short — use pulse(t, bpm) with a stated tempo.';
  return `${map.bpm} BPM · first beat ${map.offset.toFixed(2)}s · ${map.beat_times.length} beats · ${map.onsets.length} onsets · ${map.duration.toFixed(1)}s`;
}

const VHBEATS = { analyze, pulseMap, nearestBeat, onBeat, beatIndex, summary };
if (typeof window !== 'undefined') window.VHBEATS = VHBEATS;
export default VHBEATS;
