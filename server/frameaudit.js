// frameaudit.js — is there a picture on screen?
//
// A film can render without a single error and still be empty: the beats draw tiny things in a corner, a generated clip is
// never drawn, a layout leaves the frame black. That film passes every check NodeCut had — chunks exist, the frame count is
// right, the audio is on — and the first person to watch it sees nothing.
//
// So after a render is registered, a handful of frames are sampled across the film and measured. A frame is EMPTY when it is
// near-black (almost every pixel dark) or flat (one colour, no detail at all). If most sampled frames are empty, the job
// carries a note saying so, with the times and the fix. It is a note, never a refusal: a night scene or a fade is a real
// choice, and a person looking at a frame decides better than a threshold.
//
// The measurement is one ffmpeg pass: N frames at 160 px wide, 8-bit grey, read as raw bytes. No browser, no clock.
//
//   import { audit } from './frameaudit.js';
//   const r = await audit('/path/film.mp4');    // { checked, ok, empty, total, ratio, summary, frames }
import { spawn } from 'node:child_process';
import { probe, TOOLS } from './util.js';

// A frame is near-black when the average pixel is this dark and this much of it is dark. The CocaCola audit is the case
// this was tuned on: mean luma 11–17 with ~90 % of pixels under 24, because the only drawing was a small cell of type.
const DARK_MEAN = 18;
const DARK_PIXEL = 24;
const DARK_RATIO = 0.8;
// ...and flat when the standard deviation is this small: a single colour field, however bright. A flat amber end card
// with a tagline is not flat; a flat amber frame with nothing on it is.
const FLAT_SD = 3;
// Most of the film, not one frame of it: an opening fade and a closing fade are two frames of nine. Half the frames empty
// is not a mood, it is a film with nothing in it.
const MAX_EMPTY_RATIO = 0.5;
const MIN_FRAMES = 4;

const round = (x, n = 1) => Math.round(x * 10 ** n) / 10 ** n;

// classifyGray(buf) -> what one frame is, from its 8-bit grey pixels.
// Pure: same bytes in, same numbers out. Exported so the thresholds can be tested without ffmpeg.
export function classifyGray(buf) {
  const n = buf.length;
  if (!n) return { mean: 0, sd: 0, dark: 1, empty: true, reason: 'no pixels' };
  let sum = 0, sum2 = 0, dark = 0;
  for (let i = 0; i < n; i++) {
    const y = buf[i];
    sum += y; sum2 += y * y;
    if (y < DARK_PIXEL) dark++;
  }
  const mean = sum / n;
  const sd = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
  const darkRatio = dark / n;
  const nearBlack = mean < DARK_MEAN && darkRatio >= DARK_RATIO;
  const flat = sd < FLAT_SD;
  return {
    mean: round(mean), sd: round(sd), dark: round(darkRatio, 2),
    empty: nearBlack || flat,
    reason: nearBlack ? 'near-black' : flat ? 'flat colour' : '',
  };
}

// judge(frames, opts) -> the verdict for the whole film.
// Pure. `frames` are { t, ...classifyGray() } in film order.
export function judge(frames, opts = {}) {
  const list = Array.isArray(frames) ? frames : [];
  const maxRatio = opts.maxEmptyRatio ?? MAX_EMPTY_RATIO;
  const min = opts.minFrames ?? MIN_FRAMES;
  if (list.length < min) {
    return { ok: true, checked: false, empty: 0, total: list.length, ratio: 0, summary: '', frames: list };
  }
  const empty = list.filter((f) => f.empty);
  const ratio = empty.length / list.length;
  const total = list.length;
  if (ratio < maxRatio) {
    return { ok: true, checked: true, empty: empty.length, total, ratio: round(ratio, 2), summary: '', frames: list };
  }
  const times = empty.slice(0, 6).map((f) => `${round(f.t, 1)}s`).join(', ') + (empty.length > 6 ? ', …' : '');
  const kinds = [...new Set(empty.map((f) => f.reason).filter(Boolean))].join(' / ');
  const summary = `${empty.length} of ${total} sampled frames are empty (${kinds || 'no picture'}): ${times}. The film renders, but there is almost nothing on screen. Draw the paid media full-frame (VHGRID.zoneFor(g, GRID, beat, …)) and make every beat fill its shot — a small drawing in a cell over a black frame is the usual cause.`;
  return { ok: false, checked: true, empty: empty.length, total, ratio: round(ratio, 2), summary, frames: list };
}

// grab(file, opts) -> the grey pixels of N frames spread across the film, and where each one sits in time.
// One ffmpeg pass, no temporary files. Returns null when the file has no measurable video stream.
export async function grab(file, opts = {}) {
  let info;
  try { info = await probe(file); } catch { return null; }
  if (!info || !info.ok || !(info.dur > 0) || !info.w || !info.h) return null;
  const width = Math.max(32, Math.round(opts.width || 160));
  const height = Math.max(2, 2 * Math.round((info.h * width) / info.w / 2));
  const wanted = Math.max(2, Math.round(opts.frames || 9));
  const rate = wanted / info.dur;
  const args = [
    '-v', 'error', '-i', file,
    '-vf', `fps=${rate.toFixed(6)},scale=${width}:${height}:flags=area,format=gray`,
    '-frames:v', String(wanted),
    '-f', 'rawvideo', 'pipe:1',
  ];
  const raw = await runRaw(TOOLS.ffmpeg, args);
  if (raw.code !== 0 || !raw.out.length) return null;
  const frameSize = width * height;
  const count = Math.floor(raw.out.length / frameSize);
  if (!count) return null;
  return { width, height, frameSize, count, rate, buffer: raw.out };
}

// audit(file, opts) -> the whole check: sample, classify, judge. Never throws for an unreadable film; it says it could not
// check, and the caller stays quiet rather than claiming a picture it never saw.
export async function audit(file, opts = {}) {
  let got = null;
  try { got = await grab(file, opts); } catch { got = null; }
  if (!got) return { ok: true, checked: false, empty: 0, total: 0, ratio: 0, summary: '', frames: [], reason: 'the film could not be measured' };
  const frames = [];
  for (let i = 0; i < got.count; i++) {
    const slice = got.buffer.subarray(i * got.frameSize, (i + 1) * got.frameSize);
    if (slice.length < got.frameSize) break;
    frames.push({ t: round(i / got.rate, 2), ...classifyGray(slice) });
  }
  return judge(frames, opts);
}

// runRaw(file, args) -> { code, out: Buffer, err }. execFile would decode the bytes as a string, and raw grey pixels are
// not text.
function runRaw(cmd, args) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (e) { return resolve({ code: -1, out: Buffer.alloc(0), err: e.message }); }
    const chunks = [];
    let err = '';
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => resolve({ code: -1, out: Buffer.alloc(0), err: e.message }));
    child.on('close', (code) => resolve({ code, out: Buffer.concat(chunks), err }));
  });
}
