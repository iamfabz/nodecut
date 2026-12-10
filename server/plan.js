// plan.js — the planning stage: brief in, checked plan.json out.
//
// NodeCut used to jump straight from "the user asked for a film" to "write film.js". This inserts a planning step
// between them. The reference it routes to is docs/craft/ — NodeCut's own craft notes, written for this project. It is
// deliberately small (ten short files) so an agent reads three or four, not everything.
//
//   1. route(brief)  picks the film kind and the craft files that matter for it.
//   2. validate(plan) checks plan.json against the NodeCut contract before it is saved.
//   3. save(project, plan) writes plan.json, and refuses a plan the checker would refuse.
//
// The film still has to be a pure function of t. plan.json is what the agent reads when writing that function.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scorePlan, gate, checkVariation, checkProductReference, checkFurniture, MEDIA, GENERATED_MEDIA } from '../engine-hooks/vhrisk.js';
import * as shotgrid from './shotgrid.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TEAM_DIR = path.join(HERE, '..', 'docs', 'craft');

// ---- routing: "what am I making" -> "which files to read" ------------------------------------------------
// Two files are never optional: a film chooses a medium per beat, and it commits to a look before anything else.
const ALWAYS = ['mediums.md', 'taste.md', 'composition.md'];

// Each entry: how to recognise the job, and the craft files worth reading for it. Almost every film also wants pacing.
const KINDS = [
  {
    id: 'cinematic',
    when: /trailer|brand film|cinematic|mood|atmosphere|dramatic|luxury|film noir|short film/i,
    craft: ['pacing.md', 'camera.md', 'sound.md'],
  },
  {
    id: 'explainer',
    when: /explainer|how .* works|tutorial|educational|teach|breakdown|walkthrough|intro to/i,
    craft: ['story.md', 'pacing.md', 'type.md'],
  },
  {
    id: 'screen-demo',
    when: /demo|product tour|screen|app\b|software|ui walkthrough|screencast/i,
    craft: ['camera.md', 'type.md', 'formats.md'],
  },
  {
    id: 'animation',
    when: /motion graphics|kinetic|logo sting|title|showreel|ident|typography/i,
    craft: ['type.md', 'pacing.md'],
  },
  {
    id: 'short-form',
    when: /tiktok|reel|vertical|9:16|instagram|social|story|shorts/i,
    craft: ['formats.md', 'pacing.md', 'type.md'],
  },
  {
    id: 'talking-head',
    when: /talking head|interview|presenter|to camera|vlog|testimonial/i,
    craft: ['camera.md', 'sound.md', 'pacing.md'],
  },
  {
    // Food is the case that made the clip rule necessary: the sizzle and the steam are the entire reason the beat exists,
    // and neither can be drawn. Route it to the medium notes explicitly so the planner reads the generated-clip rules.
    id: 'food',
    when: /cook|recipe|food|kitchen|chef|dish|ingredient|bak(e|ing)|roast|grill|fry|sauce|coffee|barista|restaurant|menu/i,
    craft: ['camera.md', 'sound.md', 'pacing.md'],
  },
];

// anything with sound wants the sound notes, whatever kind of film it is
const SOUND = /music|voice|narrat|sound|audio|score|song/i;

// route(brief) -> { pipeline, read: [paths relative to docs/craft/], note }
export function route(brief) {
  const text = String(brief || '');
  const hit = KINDS.find((k) => k.when.test(text)) || KINDS[0];
  const craft = [...new Set([...ALWAYS, ...hit.craft, ...(SOUND.test(text) ? ['sound.md'] : [])])];
  // never hand back a file that is not actually there
  const present = craft.filter((f) => fs.existsSync(path.join(TEAM_DIR, f)));
  return {
    pipeline: hit.id,
    read: present,
    note: `Kind of film: ${hit.id}. Read these ${present.length} files, then write the beats.`,
  };
}

// ---- validation -------------------------------------------------------------------------------------------

const ID_RE = /^b\d+$/;

// The beats that are a photograph: a plate, a still, a frame that does not move on its own.
const STILL_MEDIA = ['footage', 'image_to_video'];

// Three generated clips is the design ceiling; a fourth turns a film into a montage. Enforced as an error, because the
// warning version of this rule was ignored for as long as it existed.
const MAX_GENERATED = 3;

// Below this length a film is a sting and is allowed to be all stills: there is no room for a move to pay for itself.
const MOVING_FILM_SECONDS = 12;

const HUB_PLAN_HINT = 'Re-run hub_plan with that beat as image_to_video and make the plate first with hub_generate_plate.';

// validate(plan) -> { ok, errors, warnings }. A plan is beats with a medium and a reason, spanning the film.
export function validate(plan) {
  const errors = [];
  const warnings = [];
  const beats = (plan && Array.isArray(plan.beats)) ? plan.beats : [];
  if (!beats.length) return { ok: false, errors: ['The plan has no beats.'], warnings };

  let prevEnd = 0;
  beats.forEach((b, i) => {
    const at = `beat ${i + 1}${b.id ? ` (${b.id})` : ''}`;
    if (!b.id) errors.push(`${at}: no id (use b1, b2, …)`);
    else if (!ID_RE.test(b.id)) warnings.push(`${at}: id "${b.id}" is not of the form b1, b2, …`);
    if (!Number.isFinite(b.t0) || !Number.isFinite(b.t1)) errors.push(`${at}: t0 and t1 must be numbers`);
    else {
      if (b.t1 <= b.t0) errors.push(`${at}: t1 (${b.t1}) must be after t0 (${b.t0})`);
      if (Math.abs(b.t0 - prevEnd) > 0.05) warnings.push(`${at}: starts at ${b.t0.toFixed(2)}s but the previous beat ends at ${prevEnd.toFixed(2)}s (a gap or overlap)`);
      prevEnd = b.t1;
    }
    if (!MEDIA.includes(b.medium)) errors.push(`${at}: medium "${b.medium}" is not one of ${MEDIA.join(', ')}`);
    // Text-to-video is retired, not renamed: the model invents the picture, and two clips of the same idea cannot share
    // anything. A generated beat is always a still the film chose, then motion. Old plans still parse (MEDIA keeps the
    // value for scoring), but a new one is refused with the fix in the same sentence.
    if (b.medium === 'text_to_video') errors.push(`${at}: text_to_video is retired. Make the picture first with hub_generate_plate, then plan the beat as image_to_video and animate that plate with hub_generate_clip.`);
    if (!b.name || !String(b.name).trim()) warnings.push(`${at}: no name (the timeline shows it)`);
    if (!b.why || !String(b.why).trim()) errors.push(`${at}: no "why" — one line saying what this beat is for`);
    if (!b.payoff || !String(b.payoff).trim()) warnings.push(`${at}: no payoff — what the viewer gets at the end of it`);
    if (b.medium !== 'none' && !b.description) warnings.push(`${at}: no description`);
  });
  if (Number.isFinite(prevEnd) && prevEnd > 0) {
    for (const k of ['duration', 'dur', 'length']) if (Number.isFinite(plan[k]) && Math.abs(plan[k] - prevEnd) > 0.1) {
      warnings.push(`The plan says ${plan[k]}s but its beats end at ${prevEnd.toFixed(2)}s`);
    }
  }

  // ---- generated video: priced, capped, and measured against the stills ------------------------------------
  // The clips are the only part of a plan that spends money, so a plan is never saved with a spend the person has not
  // been shown. The price is a warning, but the two counts below are hard rules: a film of bought shots and a film of
  // dead photographs are both the failure this stage exists to catch, and a warning is easy to ignore.
  const gen = beats.filter((b) => GENERATED_MEDIA.includes(b.medium));
  const stills = beats.filter((b) => STILL_MEDIA.includes(b.medium));
  if (gen.length) {
    const priced = pricePlan(plan);
    warnings.push(`Spends about $${priced.total.toFixed(2)} on ${priced.clips} generated clip${priced.clips === 1 ? '' : 's'} (${priced.beats.map((b) => b.id).join(', ')}). Generation runs only if Settings > Generation is on.`);
    if (gen.length > MAX_GENERATED) {
      errors.push(`${gen.length} generated clips is a montage, not a film. The cap is ${MAX_GENERATED}: keep the beats where the motion is the point and draw or type the rest.`);
    }
    if (gen.length > beats.length / 2) {
      errors.push(`More than half the beats are generated clips (${gen.length} of ${beats.length}). A film made mostly of bought shots looks bought: the drawn and typed beats are what make it yours.`);
    }
  }
  // A plan that is ALL stills is a slideshow. If there are still beats and nothing moving, say which ones should move.
  // This is a hard rule only when the film is long enough to afford a moving beat; a three-beat sting is allowed to be
  // still, because there is no room in it for a move to pay for itself.
  if (gen.length === 0 && stills.length && (beats.at(-1)?.t1 ?? 0) >= MOVING_FILM_SECONDS) {
    errors.push(`All ${stills.length} picture beats are stills (${stills.map((b) => b.id).join(', ')}). Pick one to ${MAX_GENERATED} and make them move: a still that was already on screen is the cheapest beat in the film to animate. ${HUB_PLAN_HINT}`);
  }
  // An image_to_video beat needs a plate to animate, and a plate is a still the film made first. The plan can be written
  // before that still exists — that is fine — but the warning has to say so, because the agent otherwise plans a moving
  // beat and discovers at build time that there is nothing to animate.
  const i2v = gen.filter((b) => b.medium === 'image_to_video');
  if (i2v.length && !plan.plates?.length) {
    warnings.push(`${i2v.length} image_to_video beat${i2v.length === 1 ? '' : 's'} (${i2v.map((b) => b.id).join(', ')}) animate a still, and no still is recorded yet. Make the plate with hub_generate_plate first (1920x1080 for 16:9), then animate it with hub_generate_clip: a beat written against a clip that does not exist is a hole in the render.`);
  }
  // One hero moment, and it is the centre of the grid. More than one and the centre stops meaning anything — five beats
  // forced into B2 is how a grid ends up doing no work at all.
  const heroes = beats.filter((b) => b.hero_moment);
  if (heroes.length > 1) {
    warnings.push(`${heroes.length} beats are marked hero_moment (${heroes.map((b) => b.id).join(', ')}). A film has ONE hero: keep the beat the film is for and clear the flag on the rest, or the centre cell holds five shots and stops being the centre.`);
  }
  // A named product invented from text alone comes back with the wrong label. The reference is the fix, and it costs one
  // still, so this is a warning: the plan can be written before the still exists, but it must say the still is needed.
  for (const p of checkProductReference(plan).issues) warnings.push(p.detail);
  // Furniture is never a shot: a rule under the words, a frame around the picture, a label in the corner. The plan is the
  // only place this can be stopped before someone writes the code that draws it, so it is an error, not a warning.
  for (const f of checkFurniture(plan).issues) errors.push(f.detail);
  return { ok: errors.length === 0, errors, warnings };
}

// ---- saving ------------------------------------------------------------------------------------------------

export const PLAN_FILE = 'plan.json';

function projectDir(projectId) {
  // the hub passes an absolute folder; callers without one get an error rather than a file in the wrong place
  if (!projectId) throw new Error('no project folder');
  return projectId;
}

// save(folder, plan, opts) -> { ok, score, file, reasons }
// The plan is NOT written when the checker refuses it, unless opts.force is set. A refused plan is the point: it is
// cheaper to fix a beat table than a rendered film.
export function save(folder, plan, opts = {}) {
  const v = validate(plan);
  if (!v.ok) return { ok: false, errors: v.errors, warnings: v.warnings, written: false };
  const g = gate(plan, { maxAverage: opts.maxAverage ?? 4.0, renderer: opts.renderer || plan.renderer });
  if (!g.pass && !opts.force) {
    return { ok: false, errors: g.reasons, warnings: v.warnings, written: false, score: g.score, variation: g.variation };
  }
  const out = {
    version: 1,
    title: plan.title || '',
    renderer: opts.renderer || plan.renderer || null,
    taste_profile: plan.taste_profile || null,
    duration: plan.duration ?? (plan.beats.at(-1)?.t1 ?? 0),
    beats: plan.beats.map((b) => ({
      id: b.id, name: b.name || '', t0: b.t0, t1: b.t1, medium: b.medium,
      description: b.description || '', why: b.why, payoff: b.payoff || '',
      support: b.support || '', camera: b.camera || b.shot_language?.camera_movement || '',
      shot_language: b.shot_language || null, hero_moment: !!b.hero_moment,
      // an explicit cell/layout is the director's, and is kept only so the grid can refuse a bad one
      grid: b.grid || undefined,
    })),
    score: { average: g.score.average, verdict: g.score.verdict, dimensions: g.score.dimensions },
  };
  const dir = projectDir(folder);
  // The shot grid is assigned HERE, once, and saved with the plan. It is not a suggestion the film may ignore: the
  // image is drawn from these cells, and every generation entry point refuses to run without it. Assigning it in the
  // planner (rather than asking the agent for cells) is what makes the rule apply to every film, including old ones.
  const rec = shotgrid.build(out, { preset: plan.grid?.preset || plan.preset });
  // A generated or hero beat composed into a cell is refused here, before plan.json is written: the film would draw the
  // paid shot as a postage stamp and the rest of the frame would stay empty. The fix is in the beat, not in the render.
  const small = rec.issues.filter((i) => i.kind === 'small_media');
  if (small.length && !opts.force) {
    return { ok: false, errors: small.map((i) => i.detail + '. Set grid.layout to "full" (the default) or let the grid assign it.'), warnings: v.warnings, written: false };
  }
  out.beats = out.beats.map((b, i) => ({
    ...b,
    grid: { cell: rec.beats[i].cell, layout: rec.beats[i].layout, anchor: rec.beats[i].anchor, valign: rec.beats[i].valign },
  }));
  out.grid = { preset: rec.preset, signature: rec.signature, cells: rec.grid.cells.length, image: shotgrid.GRID_PNG };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, PLAN_FILE), JSON.stringify(out, null, 2) + '\n');
  shotgrid.persist(dir, rec);
  return {
    ok: true, written: true, file: path.join(dir, PLAN_FILE), score: g.score, warnings: v.warnings,
    grid: { preset: rec.preset, signature: rec.signature, image: path.join(dir, shotgrid.GRID_SVG), beats: rec.beats },
  };
}

// read(folder) -> the saved plan, or null
export function read(folder) {
  const f = path.join(folder, PLAN_FILE);
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
}

// ---- what a plan will cost before it is built ---------------------------------------------------------------
//
// A generated clip is the only part of a film that spends money, and until now the agent found that out one clip at a
// time. So a plan that uses generated video is priced as a whole, once, before the first job is submitted: the person
// sees the total and decides, instead of discovering it from a bill.
//
// The prices are the published per-clip figures from genapi.js — not a guess, and not a live quote either. The real
// spend is confirmed again when the job is submitted; this is the number a person needs to say yes or no to a plan.

// clipQuote(medium, t1 - t0) -> { clips, seconds, cost } for one beat.
//
// p-video makes clips of 1–10 s at a published per-second rate, so a beat is no longer rounded up to five-second chunks:
// a 7 s beat is one 7 s clip, and an 11 s beat is a 10 s clip plus a 1 s clip (two clips, eleven seconds billed). A beat
// under a second still buys the one-second minimum. The plan is priced at 1080p because that is the default the studio
// ships; a 720p run costs half and the submit-time price is the authority either way.
export const PVIDEO_PLAN_RATE = 0.04;   // 1080p, dollars per second
export const PVIDEO_PLAN_MAX = 10;      // seconds per clip

export function clipQuote(medium, duration, { perSec = PVIDEO_PLAN_RATE, maxClip = PVIDEO_PLAN_MAX } = {}) {
  if (!GENERATED_MEDIA.includes(medium)) return { clips: 0, seconds: 0, cost: 0 };
  const d = Number.isFinite(duration) && duration > 0 ? duration : 5;
  const seconds = Math.max(1, d);
  const clips = Math.max(1, Math.ceil(seconds / maxClip - 1e-9));
  return { clips, seconds: Math.round(seconds * 1000) / 1000, cost: Math.round(seconds * perSec * 10000) / 10000 };
}

// pricePlan(plan, opts) -> the total, plus the beats that make it up, so a refusal can name them.
export function pricePlan(plan, opts = {}) {
  const beats = (plan && Array.isArray(plan.beats)) ? plan.beats : [];
  const rows = beats.map((b, i) => ({
    id: b.id || `b${i + 1}`,
    medium: b.medium,
    ...clipQuote(b.medium, (b.t1 ?? 0) - (b.t0 ?? 0), opts),
  })).filter((r) => r.clips > 0);
  const total = Math.round(rows.reduce((s, r) => s + r.cost, 0) * 10000) / 10000;
  const clips = rows.reduce((s, r) => s + r.clips, 0);
  return { total, clips, beats: rows };
}

// priceLine(priced) -> one line a person can act on, or '' when the plan spends nothing.
export function priceLine(priced) {
  if (!priced || !priced.clips) return '';
  const names = priced.beats.map((b) => `${b.id} ${b.medium === 'text_to_video' ? 't2v (retired)' : 'i2v'}`).join(', ');
  return `Spends money: ${priced.clips} generated clip${priced.clips === 1 ? '' : 's'} ≈ $${priced.total.toFixed(2)} (${names}). `
    + 'Generation only happens if Settings > Generation is on and the plan is under the daily cap.';
}

// summary(folder) -> the line an agent can act on: score, verdict, and the three worst problems with their fixes
export function summary(planOrFolder) {
  const plan = typeof planOrFolder === 'string' ? read(planOrFolder) : planOrFolder;
  if (!plan) return 'No plan.json yet.';
  const s = scorePlan(plan, { renderer: plan.renderer });
  const g = gate(plan, { renderer: plan.renderer });
  // The average is one number and the hard gates outrank it, so the verdict shown is the gate's, not the average's.
  // A plan that averages "strong" but repeats one medium must never be described as strong.
  const verdict = g.pass ? s.verdict : (s.verdict === 'strong' || s.verdict === 'acceptable' ? 'refused on a hard rule' : s.verdict);
  const lines = [
    `Plan: ${plan.beats.length} beats over ${plan.duration ?? plan.beats.at(-1)?.t1}s · risk ${s.average} (${verdict}) · ${g.pass ? 'ready to build' : 'REFUSED'}`,
  ];
  const media = plan.beats.map((b) => b.medium);
  lines.push(`Mediums: ${media.join(' → ')}`);
  // a dimension can score high for a GOOD reason ("no camera movement" is a valid choice); listing that under "worst"
  // sends the agent off to fix something that is fine, so only actionable dimensions appear here
  const actionable = s.problems.filter((p) => p.dimension !== 'weak_motion' || /no stated reason/.test(p.problem));
  if (actionable.length) {
    lines.push('Worst three:');
    for (const p of actionable) lines.push(`- ${p.problem} → ${p.fix}`);
  } else {
    lines.push('No blocking problems.');
  }
  const v = checkVariation(plan);
  if (!v.ok) lines.push(`Variation: ${v.issues.slice(0, 4).map((i) => i.detail).join('; ')}`);
  // Counts, because "how many stills" is the question a planner gets wrong without noticing.
  const gen = plan.beats.filter((b) => GENERATED_MEDIA.includes(b.medium)).length;
  const still = plan.beats.filter((b) => STILL_MEDIA.includes(b.medium)).length;
  if (still) lines.push(`Picture beats: ${still} still, ${gen} moving.${gen === 0 ? ' A still that never moves is a slideshow.' : ''}`);
  // The composition map sits with the verdict, because it is part of the plan and not a detail of the build.
  if (plan.grid) {
    const map = plan.beats.map((b) => `${b.id} ${(b.grid && b.grid.cell) || '-'}`).join(' · ');
    lines.push(`Grid: ${plan.grid.preset} ${plan.grid.cells || ''} cells · ${map}`);
  } else if (plan.beats.length) {
    lines.push('Grid: none yet — saving the plan creates the shotgrid image every beat must follow.');
  }
  // The price sits with the verdict, because it is part of deciding whether to build the plan, not a footnote to it.
  const price = priceLine(pricePlan(plan));
  if (price) lines.push(price);
  return lines.join('\n');
}
