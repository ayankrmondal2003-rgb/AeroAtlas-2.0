// Terrain-aware routing on a LOLA-derived lunar patch, reusing the Mars A* (CostGrid).
// Cost modes only shape the path; no oxygen is derived from them on the Moon.
import { CostGrid } from '../terrain/pathfinding.js';
import { EVA_DEFAULTS, budget, metabolicW, o2KgPerSec, walkSpeed } from '../terrain/eva.js';

const DEG = 180 / Math.PI;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** 16-bit heightmap values → metres, using the manifest's offset/scale; nodata → NaN. */
export function decodeHeights(raw, manifest) {
  const { offset, scale, nodataValue = null } = manifest.elevation;
  const out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] === nodataValue ? NaN : offset + raw[i] * scale;
  return out;
}

/** Slope (deg) per cell from true horizontal spacing (central differences). */
export function slopeGrid(elev, w, h, cellM) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = (xx, yy) => elev[Math.min(h - 1, Math.max(0, yy)) * w + Math.min(w - 1, Math.max(0, xx))];
    const dx = (at(x + 1, y) - at(x - 1, y)) / ((Math.min(w - 1, x + 1) - Math.max(0, x - 1)) * cellM || 1);
    const dy = (at(x, y + 1) - at(x, y - 1)) / ((Math.min(h - 1, y + 1) - Math.max(0, y - 1)) * cellM || 1);
    const s = Math.atan(Math.hypot(dx, dy)) * DEG;
    out[y * w + x] = Number.isFinite(s) ? s : 90; // nodata → impassable
  }
  return out;
}

export function buildLunarGrid(elev, w, h, cellM) {
  const clean = Float32Array.from(elev, (v) => (Number.isFinite(v) ? v : 0));
  const slope = slopeGrid(elev, w, h, cellM);
  return { grid: new CostGrid(clean, w, h, cellM, cellM, slope), slope, elev: clean, w, h, cellM };
}

/**
 * @param {ReturnType<typeof buildLunarGrid>} g
 * @param {{col:number,row:number,name?:string}[]} stops
 * @param {{maxSlope?:number, returnToStart?:boolean, costMode?:'distance'|'gentle', speedMs?:number|null, stopMin?:number}} o
 */
export function planLunarRoute(g, stops, o = {}) {
  const maxSlope = o.maxSlope ?? 20;
  const params = { ...EVA_DEFAULTS, gRatio: 1.62 / 9.81, maxSlope, costMode: o.costMode || 'gentle' };
  const seq = [...stops];
  if (o.returnToStart && stops.length > 1) seq.push(stops[0]);
  const path = [];
  for (let i = 0; i < seq.length - 1; i++) {
    const leg = g.grid.find(seq[i].col, seq[i].row, seq[i + 1].col, seq[i + 1].row, params);
    if (!leg) return { failed: true, failedLeg: i };
    if (path.length) leg.shift();
    path.push(...leg);
  }
  let distanceM = 0, gainM = 0, lossM = 0, maxSlopeDeg = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1], [bx, by] = path[i];
    const a = g.elev[ay * g.w + ax], b = g.elev[by * g.w + bx];
    const hz = Math.hypot((bx - ax) * g.cellM, (by - ay) * g.cellM);
    const dh = b - a;
    distanceM += Math.hypot(hz, dh);
    if (dh > 0) gainM += dh; else lossM -= dh;
    maxSlopeDeg = Math.max(maxSlopeDeg, Math.atan2(Math.abs(dh), hz) * DEG, g.slope[by * g.w + bx]);
  }
  const speed = finite(o.speedMs) && o.speedMs > 0 ? o.speedMs : null;
  const stopCount = Math.max(0, stops.length - 1);
  const durationS = speed ? distanceM / speed + stopCount * (o.stopMin ?? 20) * 60 : null;
  const issues = [];
  if (maxSlopeDeg > maxSlope) issues.push({ lvl: 'nogo', msg: `Route crosses ${maxSlopeDeg.toFixed(0)}° ground (limit ${maxSlope}°)` });
  else if (maxSlopeDeg > maxSlope * 0.75) issues.push({ lvl: 'caution', msg: `Steep sections up to ${maxSlopeDeg.toFixed(0)}°` });
  const lvl = issues.some((i) => i.lvl === 'nogo') ? 'nogo' : issues.length ? 'caution' : 'go';
  return { failed: false, path, distanceM, gainM, lossM, maxSlopeDeg, durationS, speedMs: speed, stopCount, terrainVerdict: { lvl, issues } };
}

// ------------------------------------------------------------------ planner helpers (node-safe, tested)

/** Default walking speed (m/s): inside the 0.5–1 m/s Apollo crews averaged on foot. Editable; 'Unknown' stays available. */
export const MOON_WALK_MS = 0.7;

/** Rover speed: the same Apollo-LRV-style figure the Marswalk uses (m/s). */
export const ROVER_MS = EVA_DEFAULTS.roverMs;

/** The site's suggested EVA (scripts/build_moon_evas.py) as planner stops; [] when the site has none. */
export function suggestedStops(manifest) {
  const eva = manifest?.suggestedEva;
  if (!eva?.stops?.length) return [];
  return eva.stops
    .filter((s) => s.col >= 0 && s.col < manifest.width && s.row >= 0 && s.row < manifest.height)
    .map((s) => ({ col: s.col, row: s.row, name: s.name, kind: s.kind, why: s.why, suggested: true }));
}

/**
 * Rover legs (Apollo 15–17 style) and the walkback distance, without any O₂ model.
 * - On the rover, EVA time comes from the rover speed, so it is known even with no walking speed.
 * - walkbackM: the farthest straight-line distance from the lander along the route; a breakdown
 *   there means walking home that far (plus a detour allowance, applied where it is shown).
 */
export function applyRover(r, opts, g) {
  const [c0, w0] = r.path[0];
  let far = 0;
  for (const [c, w] of r.path) far = Math.max(far, Math.hypot((c - c0) * g.cellM, (w - w0) * g.cellM));
  r.walkbackM = far;
  r.rover = !!opts.rover;
  if (opts.rover) {
    r.durationS = r.distanceM / ROVER_MS + r.stopCount * (opts.stopMin ?? 20) * 60;
    r.speedMs = ROVER_MS;
  }
  return r;
}

// ------------------------------------------------------------------ educational O₂ model (Moon)
// The Marswalk model (src/terrain/eva.js: Pandolf et al. 1977, suit penalty, 1 L O₂ ≈ 20.1 kJ)
// with lunar gravity on the load and locomotion terms. Educational: walking in 1/6 g changes
// gait (Apollo crews loped and hopped) and suit joint work is a big part of the cost, so this is
// not calibrated against Apollo data. It is labelled that way wherever it is shown.
export const MOON_G_RATIO = 1.62 / 9.81;

/** EVA parameters for the Moon: the Mars defaults with lunar gravity and the planner's inputs. */
export function moonEvaParams(opts = {}) {
  return {
    ...EVA_DEFAULTS, gRatio: MOON_G_RATIO,
    vFlat: opts.speedMs ?? EVA_DEFAULTS.vFlat, rover: !!opts.rover,
    o2CapKg: opts.o2CapKg ?? EVA_DEFAULTS.o2CapKg, kitKg: opts.kitKg ?? 0,
    stopMin: opts.stopMin ?? 20, maxSlope: opts.maxSlope ?? 15,
  };
}

/** Route as dense samples {d, e, x, z} in metres, plus the distances where stops happen (not the return). */
export function routeSamples(path, g, stops) {
  const samples = [], stopAtD = [];
  let d = 0, next = 1;
  path.forEach(([c, w], i) => {
    if (i) {
      const [pc, pw] = path[i - 1];
      d += Math.hypot((c - pc) * g.cellM, (w - pw) * g.cellM, g.elev[w * g.w + c] - g.elev[pw * g.w + pc]);
    }
    const st = stops[next];
    if (st && st.col === c && st.row === w) { stopAtD.push(d); next++; }
    samples.push({ d, e: g.elev[w * g.w + c], x: c * g.cellM, z: w * g.cellM });
  });
  return { samples, stopAtD };
}

function interp(tl, d, key) {
  if (d <= tl[0].d) return tl[0][key];
  for (let i = 1; i < tl.length; i++) {
    if (tl[i].d >= d) {
      const a = tl[i - 1], b = tl[i], f = b.d > a.d ? (d - a.d) / (b.d - a.d) : 0;
      return a[key] + (b[key] - a[key]) * f;
    }
  }
  return tl.at(-1)[key];
}

/**
 * Educational O₂ budget for a lunar route, the same way the Marswalk does it: total use, where
 * the suit would run dry, and the point of no return (on foot) or the walkback limit (rover).
 * Returns null when there is no walking speed: the model needs one, and unknown stays unknown.
 */
export function lunarO2(r, g, stops, opts) {
  if (!(opts.speedMs > 0) || !r?.path?.length) return null;
  const p = moonEvaParams(opts);
  const { samples, stopAtD } = routeSamples(r.path, g, stops);
  const b = budget(samples, stopAtD, p);
  const stopKg = o2KgPerSec(p.stopW) * p.stopMin * 60;
  const passed = (d) => stopAtD.filter((x) => x <= d + 0.5).length;
  const o2At = (d) => interp(b.timeline, d, 'o2') + passed(d) * stopKg;
  const tAt = (d) => interp(b.timeline, d, 't') + passed(d) * p.stopMin * 60;
  let o2Out = null;
  for (const s of samples) if (o2At(s.d) > p.o2CapKg) { o2Out = { d: s.d, t: tAt(s.d) }; break; }
  // abort walk home: flat walking pace plus the Marswalk's 25 % detour and terrain allowance
  const vFlat = walkSpeed(0, p);
  const o2PerM = (o2KgPerSec(metabolicW(vFlat, 0, p)) / vFlat) * 1.25;
  const home = samples[0];
  const lastOut = opts.returnToStart && !p.rover ? (stopAtD.at(-1) ?? 0) : b.distance;
  const limit = p.o2CapKg - b.reserveKg;
  let pnr = null, abortWorst = null;
  for (const s of samples) {
    if (s.d > lastOut + 0.5) break;
    const need = o2At(s.d) + Math.hypot(s.x - home.x, s.z - home.z) * o2PerM;
    if (need > limit) { pnr = { d: s.d, need, limit }; break; }
    if (!abortWorst || need > abortWorst.need) abortWorst = { d: s.d, need, limit };
  }
  return { budget: b, params: p, o2Out, pnr, abortWorst: pnr ? null : abortWorst, o2At, tAt, stopAtD };
}

/** O₂ findings for the readiness verdicts (empty when the model has nothing to say). */
export function o2Issues(r) {
  const o = r.o2, issues = [];
  if (!o) {
    if (r.durationS != null) issues.push({ lvl: 'caution', msg: 'O₂ not estimated: the educational O₂ model needs a walking speed' });
    return issues;
  }
  const b = o.budget, rover = o.params.rover;
  if (o.o2Out) issues.push({ lvl: 'nogo', msg: `O₂ runs out at ${(o.o2Out.d / 1000).toFixed(2)} km, ${Math.round(o.o2Out.t / 60)} min into the EVA (educational model)` });
  if (o.pnr) issues.push({ lvl: 'nogo', msg: rover
    ? `Walkback limit at ${(o.pnr.d / 1000).toFixed(2)} km: if the rover breaks down past here, EV1 can't walk home with the O₂ reserve`
    : `Point of no return at ${(o.pnr.d / 1000).toFixed(2)} km: past it, an abort can't reach the lander with the O₂ reserve` });
  if (!o.o2Out && b.remaining < b.reserveKg) issues.push({ lvl: 'nogo', msg: `O₂ reserve breached: ${Math.max(0, b.remaining).toFixed(2)} kg left at the lander, ${b.reserveKg.toFixed(2)} kg required` });
  else if (!o.o2Out && b.marginPct < o.params.reservePct + 15) issues.push({ lvl: 'caution', msg: `Thin O₂ margin: ${b.marginPct.toFixed(0)} % left at return` });
  return issues;
}

/** Terrain + O₂: the planner side of the unified verdict (radiation is added there separately). */
export function moonPlannerVerdict(r) {
  const issues = [...(r.terrainVerdict?.issues || []), ...o2Issues(r)];
  return { lvl: issues.some((i) => i.lvl === 'nogo') ? 'nogo' : issues.length ? 'caution' : 'go', issues };
}

/**
 * Moonwalk mission readiness: terrain (slope), EVA time against the suit rating, the educational
 * O₂ budget and radiation. Anything unknown (no EVA time, no O₂ estimate, no radiation estimate)
 * is CAUTION, never READY; hard failures are NO-GO.
 */
export function moonVerdict(r, evaMaxH = EVA_DEFAULTS.evaMaxH) {
  const issues = [...(r.terrainVerdict?.issues || [])];
  if (r.durationS == null) issues.push({ lvl: 'caution', msg: 'EVA time unknown: set a walking speed (or take the rover) to check the suit time limit, O₂ and the radiation dose' });
  else if (r.durationS / 3600 > evaMaxH) issues.push({ lvl: 'nogo', msg: `EVA ${(r.durationS / 3600).toFixed(1)} h exceeds the ${evaMaxH} h suit rating` });
  issues.push(...o2Issues(r));
  const rad = r.radiation;
  if (rad && r.durationS != null) {
    const lvl = { exceeded: 'nogo', caution: 'caution', unknown: 'caution' }[rad.status];
    if (lvl) for (const msg of rad.reasons?.length ? rad.reasons : ['Radiation exposure unknown']) issues.push({ lvl, msg });
  } else if (!rad) issues.push({ lvl: 'caution', msg: 'Radiation exposure not evaluated' });
  const lvl = issues.some((i) => i.lvl === 'nogo') ? 'nogo' : issues.length ? 'caution' : 'go';
  return { lvl, issues };
}
