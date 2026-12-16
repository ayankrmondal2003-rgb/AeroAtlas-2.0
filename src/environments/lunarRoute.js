// Terrain-aware routing on a LOLA-derived lunar patch, reusing the Mars A* (CostGrid).
// Cost modes only shape the path; no oxygen is derived from them on the Moon.
import { CostGrid } from '../terrain/pathfinding.js';
import { EVA_DEFAULTS } from '../terrain/eva.js';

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
