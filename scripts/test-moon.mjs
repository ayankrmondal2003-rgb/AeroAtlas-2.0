// Moon world: polar-stereographic maths against the coordinates rasterio wrote into each
// built site manifest, and sanity checks on the installed LOLA sites (no fabricated terrain).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { polarStereoInverse, polarStereoForward, maxSunElevationDeg, sunVector } from '../src/moon/polar.js';
import { validateLunarManifest } from '../src/environments/moon.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOON_DIR = path.join(ROOT, 'public', 'data', 'moon');
const indexPath = path.join(MOON_DIR, 'index.json');
const installed = fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')).regions : [];

test('inverse and forward projection round-trip', () => {
  for (const [x, y] of [[0, 1], [-1000, -7000], [84000, 110000], [-37000, 15000], [5, -5]]) {
    const ll = polarStereoInverse(x, y);
    const p = polarStereoForward(ll.lat, ll.lon);
    assert.ok(Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6, `${x},${y}`);
  }
  assert.deepEqual(polarStereoInverse(0, 0), { lat: -90, lon: 0 });
  // grid +y is longitude 0, +x is 90°E
  assert.ok(Math.abs(polarStereoInverse(0, 10000).lon) < 1e-9);
  assert.ok(Math.abs(polarStereoInverse(10000, 0).lon - 90) < 1e-9);
});

test('sun limits and direction', () => {
  assert.ok(Math.abs(maxSunElevationDeg(-89.5) - 2.04) < 1e-9);
  const s = sunVector(90, 0);
  assert.ok(Math.abs(s.x - 1) < 1e-12 && Math.abs(s.y) < 1e-12 && Math.abs(s.z) < 1e-12);
  const n = sunVector(0, 30);
  assert.ok(n.z < 0 && n.y > 0); // grid north is world −z
});

test('installed LOLA sites: real source, valid manifest, coordinates match rasterio', { skip: !installed.length && 'no lunar sites built' }, () => {
  for (const r of installed) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', r.manifest), 'utf8')); // throws on NaN
    assert.deepEqual(validateLunarManifest(m), [], r.id);
    assert.match(m.source.url, /^https:\/\/pgda\.gsfc\.nasa\.gov\//, 'NASA PGDA source');
    assert.ok(!m.synthetic);
    assert.ok(m.detail?.normal && m.detail?.slope, '3D detail maps');
    const b = m.bounds, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const ll = polarStereoInverse(cx, cy, m.projection?.R);
    assert.ok(Math.abs(ll.lat - m.geo.center.lat) < 1e-9 && Math.abs(ll.lon - m.geo.center.lon) < 1e-9, `${r.id} centre`);
    const nw = polarStereoInverse(b.x0, b.y1, m.projection?.R);
    assert.ok(Math.abs(nw.lat - m.geo.corners[0].lat) < 1e-9 && Math.abs(nw.lon - m.geo.corners[0].lon) < 1e-9, `${r.id} NW corner`);
    for (const f of [m.heightmap, m.detail.normal, m.detail.slope, m.shade]) assert.ok(fs.existsSync(path.join(MOON_DIR, m.regionId, f)), `${r.id}/${f}`);
    assert.ok(m.elevation.max > m.elevation.min);
  }
});

test('LROC site photos: real NASA source, credited, cut on the site grid', { skip: !installed.length && 'no lunar sites built' }, () => {
  for (const r of installed) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', r.manifest), 'utf8'));
    const ph = m.detail?.photo;
    if (!ph) continue; // photos are optional (scripts/build_moon_photos.py)
    assert.match(ph.source, /^https:\/\/pds\.mcp\.nasa\.gov\/.*NAC_POLE_SOUTH_CM_AVG\//, `${r.id} PDS source`);
    assert.match(ph.credit, /Arizona State University/);
    assert.match(ph.note, /photograph/);
    assert.ok(ph.tiles.length >= 1 && ph.coverage > 0.9, `${r.id} coverage ${ph.coverage}`);
    const span = m.bounds.x1 - m.bounds.x0;
    assert.ok(Math.abs(ph.cellSizeM * ph.px - span) < ph.cellSizeM * 2, `${r.id} photo spans the site bounds`);
    for (const f of Object.values(ph.files)) assert.ok(fs.existsSync(path.join(MOON_DIR, m.regionId, f)), `${r.id}/${f}`);
  }
});

test('suggested EVAs: labelled as suggestions, on the grid, walkable', { skip: !installed.length && 'no lunar sites built' }, async () => {
  const { suggestedStops } = await import('../src/ui/lunarPlanner.js').catch(() => ({}));
  for (const r of installed) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', r.manifest), 'utf8'));
    const eva = m.suggestedEva;
    if (!eva) continue; // optional (scripts/build_moon_evas.py)
    assert.match(eva.note, /Nobody has walked here yet/, `${r.id} never presented as a real traverse`);
    assert.match(eva.method, /LOLA/);
    assert.equal(eva.stops[0].kind, 'lander', `${r.id} starts at the lander`);
    assert.ok(eva.stops.length >= 2, `${r.id} has stops`);
    for (const st of eva.stops) {
      assert.ok(st.col >= 0 && st.col < m.width && st.row >= 0 && st.row < m.height, `${r.id} ${st.name} on the grid`);
      assert.ok(st.slopeDeg <= eva.walkSlopeDeg && st.walkFromLanderM <= eva.radiusM, `${r.id} ${st.name} walkable and in range`);
      assert.ok(st.why && st.why.length > 20, `${r.id} ${st.name} says why`);
    }
    if (suggestedStops) assert.equal(suggestedStops(m).length, eva.stops.length);
  }
});

test('moonwalk planner: rover timing and walkback, no O₂ invented', async () => {
  const { applyRover, ROVER_MS } = await import('../src/environments/lunarRoute.js');
  const g = { cellM: 10 };
  const base = () => ({ path: [[0, 0], [30, 40], [60, 80], [0, 0]], distanceM: 2000, stopCount: 2, durationS: null, speedMs: null });
  const foot = applyRover(base(), { rover: false, stopMin: 20 }, g);
  assert.equal(foot.durationS, null, 'on foot with no walking speed, EVA time stays unknown');
  assert.equal(foot.walkbackM, 1000, 'farthest straight-line point from the lander');
  const rov = applyRover(base(), { rover: true, stopMin: 20 }, g);
  assert.equal(rov.durationS, 2000 / ROVER_MS + 2 * 20 * 60, 'rover time = drive + stops');
  assert.ok(!('o2' in rov) && !('pnr' in rov), 'no oxygen or point of no return on the Moon');
});

test('moonwalk readiness: terrain, suit time and radiation; unknown is never READY', async () => {
  const { moonVerdict } = await import('../src/environments/lunarRoute.js');
  const { readinessHTML } = await import('../src/ui/readiness.js');
  const o2 = { budget: { o2: 0.2, remaining: 0.4, reserveKg: 0.15, marginPct: 66 }, params: { reservePct: 25, rover: false }, o2Out: null, pnr: null };
  const go = { terrainVerdict: { lvl: 'go', issues: [] }, durationS: 2 * 3600, radiation: { status: 'ok', reasons: [] }, o2 };
  assert.equal(moonVerdict(go).lvl, 'go');
  assert.equal(moonVerdict({ ...go, o2: null }).lvl, 'caution', 'no O₂ estimate is not READY');
  assert.equal(moonVerdict({ ...go, o2: { ...o2, pnr: { d: 800, need: 0.5, limit: 0.45 } } }).lvl, 'nogo', 'point of no return');
  assert.equal(moonVerdict({ ...go, o2: { ...o2, budget: { ...o2.budget, remaining: 0.1 } } }).lvl, 'nogo', 'reserve breached');
  assert.equal(moonVerdict({ ...go, durationS: null, radiation: { status: 'unknown', reasons: ['x'] } }).lvl, 'caution', 'unknown EVA time is not READY');
  assert.equal(moonVerdict({ ...go, durationS: 9 * 3600 }).lvl, 'nogo', 'over the suit rating');
  assert.equal(moonVerdict({ ...go, radiation: { status: 'exceeded', reasons: ['over budget'] } }).lvl, 'nogo', 'dose budget is a hard failure');
  assert.equal(moonVerdict({ ...go, terrainVerdict: { lvl: 'nogo', issues: [{ lvl: 'nogo', msg: 'too steep' }] } }).lvl, 'nogo');
  const html = readinessHTML({ lvl: 'go', issues: [] }, null, { world: 'MOONWALK', note: 'educational model' });
  assert.ok(html.includes('MOONWALK READY') && html.includes('educational model') && !html.includes('MARSWALK'));
});

test('educational lunar O₂: Marswalk model at Moon gravity, needs a walking speed', async () => {
  const { buildLunarGrid, planLunarRoute, lunarO2, moonEvaParams, routeSamples } = await import('../src/environments/lunarRoute.js');
  const { budget, EVA_DEFAULTS } = await import('../src/terrain/eva.js');
  const w = 80, h = 10;
  const g = buildLunarGrid(new Float32Array(w * h), w, h, 25);
  const stops = [{ col: 2, row: 5 }, { col: 62, row: 5 }];
  const opts = { costMode: 'distance', returnToStart: true, speedMs: 0.7, stopMin: 20, o2CapKg: 0.6, kitKg: 0 };
  const r = planLunarRoute(g, stops, opts);
  assert.equal(lunarO2(r, g, stops, { ...opts, speedMs: null }), null, 'no walking speed → O₂ unknown, never zero');
  const o = lunarO2(r, g, stops, opts);
  assert.ok(o.budget.o2 > 0 && o.budget.distance > 2990);
  assert.ok(Math.abs(o.params.gRatio - 1.62 / 9.81) < 1e-9);
  const { samples, stopAtD } = routeSamples(r.path, g, stops);
  const mars = budget(samples, stopAtD, { ...moonEvaParams(opts), gRatio: EVA_DEFAULTS.gRatio });
  assert.ok(o.budget.o2 < mars.o2, 'same walk costs less O₂ in lunar gravity than on Mars');
  assert.equal(o.o2Out, null);
  const tiny = lunarO2(r, g, stops, { ...opts, o2CapKg: 0.05 });
  assert.ok(tiny.o2Out && tiny.pnr, 'a small tank runs dry and has a point of no return');
});

test('moonwalk mission goals: lander first, only the stops the site has', { skip: !installed.length && 'no lunar sites built' }, async () => {
  const { MOON_GOALS, goalStops } = await import('../src/moon/goals.js');
  for (const r of installed) {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', r.manifest), 'utf8'));
    if (!m.suggestedEva) continue;
    const kinds = new Set(m.suggestedEva.stops.map((x) => x.kind));
    for (const goal of MOON_GOALS) {
      const st = goalStops(m, goal);
      if (goal.kinds && !goal.kinds.some((k) => kinds.has(k))) { assert.equal(st.length, 0, `${r.id} ${goal.id} offered only where it fits`); continue; }
      assert.equal(st[0].kind, 'lander', `${r.id} ${goal.id} starts at the lander`);
      if (goal.kinds) assert.ok(st.slice(1).every((x) => goal.kinds.includes(x.kind)), `${r.id} ${goal.id} picks its own kinds`);
    }
  }
});

const globePath = path.join(MOON_DIR, 'globe', 'globe.json');
test('lunar globe: NASA sources, orientation and polar cap', { skip: !fs.existsSync(globePath) && 'globe not built' }, () => {
  const g = JSON.parse(fs.readFileSync(globePath, 'utf8'));
  const nasa = /^https:\/\/(svs\.gsfc\.nasa\.gov|assets\.science\.nasa\.gov)\/.*a004720\//; // NASA SVS CGI Moon Kit (moved to science.nasa.gov)
  assert.match(g.color.source, nasa);
  assert.match(g.elevation.source, nasa);
  for (const f of [...Object.values(g.color.files), ...Object.values(g.elevation.normals || {})]) assert.ok(fs.existsSync(path.join(MOON_DIR, 'globe', f)), f);
  assert.match(g.color.note, /not science/);
  // the deepest point on the Moon is in the South Pole-Aitken basin (far side, ~70S, ~170W):
  // a wrong half-width shift or flip of the maps would put it elsewhere
  assert.ok(g.deepestPoint.lat < -60 && g.deepestPoint.lat > -80, `lat ${g.deepestPoint.lat}`);
  assert.ok(Math.abs(Math.abs(g.deepestPoint.lon) - 172) < 15, `lon ${g.deepestPoint.lon}`);
  assert.ok(g.elevation.min < -8000 && g.elevation.max > 10000);
  for (const f of [g.color.files['4k'], g.color.files['2k'], g.elevation.normal, g.elevation.topo, g.elevation.grid,
    g.southCap.color, g.southCap.normal, g.southCap.topo]) assert.ok(fs.existsSync(path.join(MOON_DIR, 'globe', f)), f);
  // the cap radius matches its edge latitude, and every explorable region lies inside the cap
  const edge = polarStereoForward(g.southCap.edgeLat, 0);
  assert.ok(Math.abs(Math.hypot(edge.x, edge.y) / 1000 - g.southCap.rhoMaxKm) < 1e-6);
  for (const r of installed) assert.ok(r.center.lat < g.southCap.edgeLat - 2, r.id);
});
