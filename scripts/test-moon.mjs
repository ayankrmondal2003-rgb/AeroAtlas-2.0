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
