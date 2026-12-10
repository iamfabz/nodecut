// beats.js — detect a film's beat map once, from its own track, and keep it on disk.
//
// The film side never analyses audio: renderOut(t) is a pure function of t, and decoding an MP3 inside it would make the
// picture depend on a clock. So the work happens here, at build time:
//
//   1. pick the track (audio/bed.* first, then audio/vo_main.*, or a file the caller names);
//   2. decode it to mono PCM with ffmpeg;
//   3. run engine-hooks/vhbeats.js over the samples;
//   4. write audio/beats.json — bpm, offset, beat_times, onsets — next to the film.
//
// film.js then loads that JSON and calls VHBEATS.pulseMap(t, BEATS.beat_times). A track that has not changed is not
// analysed twice: the record carries the source's size and mtime, and a matching record is returned as cached.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { run, TOOLS } from './util.js';
import { analyze, summary } from '../engine-hooks/vhbeats.js';

export const BEATS_FILE = 'audio/beats.json';
const AUDIO_RE = /\.(wav|mp3|m4a|ogg|flac|aac)$/i;

const at = (folder, f) => path.join(folder, f);

// tracks(folder) -> the sound files a beat map could be made from, best candidate first.
// audio/bed.* is the music; audio/vo_main.* is a voice-over, which has a rhythm too but is not a beat. A film with both
// gets the bed, because that is what the cuts are for. The hub's mixdown (audio/mix.*) is the last resort: it is what the
// render actually plays, so it is better than no map at all, but a voice over it can pull the tempo off the music.
export function tracks(folder) {
  const out = [];
  const walk = (dir, depth) => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 2 && !['gen', 'render', 'vhaudio', 'node_modules', 'out'].includes(e.name)) walk(full, depth + 1);
        continue;
      }
      if (!AUDIO_RE.test(e.name)) continue;
      out.push({ file: path.relative(folder, full), full, name: e.name.toLowerCase() });
    }
  };
  walk(folder, 0);
  return out.sort((a, b) => rank(a) - rank(b) || a.file.localeCompare(b.file));
}

// rank(track): bed first, then any other sound, then the voice-over, then the mixdown.
const rank = (t) => (t.name.startsWith('bed') ? 0 : t.name.startsWith('vo_main') ? 2 : /^mix\./.test(t.name) ? 3 : 1);
const isMix = (t) => /^mix\./.test(t.name);

// pick(folder, file) -> one track record. An explicit file must exist and be inside the film folder. With no file, the
// best non-mix track wins; a film whose only sound is the mixdown still gets a map from it.
export function pick(folder, file) {
  const all = tracks(folder);
  if (file) {
    const want = String(file).replace(/\\/g, '/');
    const hit = all.find((t) => t.file.replace(/\\/g, '/') === want || path.basename(t.file) === path.basename(want));
    if (!hit) throw Object.assign(new Error(`no audio track "${file}" in this film (found: ${all.map((t) => t.file).join(', ') || 'none'})`), { code: 404 });
    return hit;
  }
  return all.find((t) => !isMix(t)) || all[0] || null;
}

// read(folder) -> the stored map, or null.
export function read(folder) {
  try { return JSON.parse(fs.readFileSync(at(folder, BEATS_FILE), 'utf8')); } catch { return null; }
}

// readOrEmpty(folder) -> a map a film can always load: no beats, no crash.
export function readOrEmpty(folder) {
  return read(folder) || { version: 1, bpm: null, offset: 0, beat_times: [], onsets: [], duration: 0, source: null };
}

// detect(folder, opts) -> the map, written to audio/beats.json.
// opts: { file, force, sampleRate }
export async function detect(folder, opts = {}) {
  const track = pick(folder, opts.file);
  if (!track) {
    throw Object.assign(new Error('This film has no audio track to analyse. Put the music at audio/bed.mp3 (or name one with file) and run this again.'), { code: 409 });
  }
  const st = fs.statSync(track.full);
  const source = { file: track.file.replace(/\\/g, '/'), size: st.size, mtime: Math.round(st.mtimeMs) };
  const prev = read(folder);
  if (!opts.force && prev && prev.source && prev.source.file === source.file
    && prev.source.size === source.size && prev.source.mtime === source.mtime && Array.isArray(prev.beat_times)) {
    return { ...prev, cached: true };
  }

  const sr = opts.sampleRate || 22050;
  const tmp = path.join(os.tmpdir(), `nodecut-beats-${process.pid}-${Date.now()}.pcm`);
  try {
    const r = await run(TOOLS.ffmpeg, ['-v', 'error', '-y', '-i', track.full, '-vn', '-ac', '1', '-ar', String(sr), '-f', 'f32le', tmp]);
    if (r.code !== 0) {
      throw Object.assign(new Error('Could not decode ' + track.file + ': ' + (r.stderr || '').slice(0, 300)), { code: 422 });
    }
    const buf = fs.readFileSync(tmp);
    // A Float32Array view needs a 4-byte-aligned offset and readFileSync hands back a slice of a shared pool, so the bytes
    // are copied into a fresh buffer: an unaligned view throws on some files and works on others.
    const bytes = buf.subarray(0, Math.floor(buf.length / 4) * 4);
    const samples = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
    const map = analyze(samples, sr);
    const out = {
      version: 1,
      analyzedAt: new Date().toISOString(),
      source,
      sampleRate: sr,
      ...map,
    };
    fs.mkdirSync(path.dirname(at(folder, BEATS_FILE)), { recursive: true });
    fs.writeFileSync(at(folder, BEATS_FILE), JSON.stringify(out, null, 2) + '\n');
    return { ...out, cached: false };
  } finally {
    try { fs.unlinkSync(tmp); } catch { }
  }
}

// status(folder) -> what is on disk and whether it still describes the track.
export function status(folder) {
  const map = read(folder);
  const all = tracks(folder);
  if (!map) return { ok: false, exists: false, tracks: all.map((t) => t.file), reason: 'No beat map yet.' };
  const cur = map.source ? all.find((t) => t.file.replace(/\\/g, '/') === map.source.file) : null;
  let stale = false;
  if (cur) {
    const st = fs.statSync(cur.full);
    stale = st.size !== map.source.size || Math.round(st.mtimeMs) !== map.source.mtime;
  } else if (map.source) stale = true;
  return {
    ok: true, exists: true, file: at(folder, BEATS_FILE), stale,
    track: map.source ? map.source.file : null,
    bpm: map.bpm, offset: map.offset, duration: map.duration,
    beats: Array.isArray(map.beat_times) ? map.beat_times.length : 0,
    onsets: Array.isArray(map.onsets) ? map.onsets.length : 0,
    summary: summary(map),
    tracks: all.map((t) => t.file),
  };
}

// routes(route, project, readBody) — the hub endpoints behind hub_beats.
export function routes(route, project, readBody) {
  const need = (id) => {
    const p = project(id);
    if (!p) throw Object.assign(new Error('project not found'), { code: 404 });
    return p;
  };

  route('GET', '/api/project/:id/beats', (req, url, { id }) => ({ project: id, ...status(need(id).path) }));

  route('POST', '/api/project/:id/beats', async (req, url, { id }) => {
    const p = need(id);
    const body = await readBody(req).catch(() => ({}));
    const map = await detect(p.path, { file: body.file, force: body.force === true });
    return {
      project: p.id, ok: true,
      track: map.source.file, bpm: map.bpm, offset: map.offset,
      beats: map.beat_times.length, onsets: map.onsets.length, duration: map.duration,
      file: at(p.path, BEATS_FILE), summary: summary(map), cached: !!map.cached,
    };
  });
}
