import test from 'node:test';
import assert from 'node:assert/strict';
import { getEnvironment, listEnvironments, switchEnvironment } from '../src/environments/registry.js';
import { validateLunarManifest, loadLunarIndex } from '../src/environments/moon.js';
import { buildLunarGrid, planLunarRoute, decodeHeights, slopeGrid } from '../src/environments/lunarRoute.js';

test('registry: Mars and Moon parameters', () => {
  assert.deepEqual(listEnvironments().map((e) => e.id), ['mars', 'moon']);
  assert.equal(getEnvironment('mars').gravity, 3.71);
  assert.equal(getEnvironment('moon').gravity, 1.62);
  assert.equal(getEnvironment('moon').weather.available, false, 'MEDA hidden on the Moon');
  const ox = getEnvironment('moon').oxygenModel;
  assert.equal(ox.status, 'educational', 'Moon O₂ is the educational Marswalk model, never presented as calibrated');
  assert.match(ox.note, /educational/i); assert.match(ox.note, /Apollo/);
  assert.ok(Math.abs(ox.gravityRatio - 1.62 / 9.81) < 1e-9, 'scaled to lunar gravity, not Mars');
  assert.throws(() => getEnvironment('venus'));
});

test('switching environment resets incompatible state and disposes resources', () => {
  let disposed = false;
  const old = { body: 'mars', waypoints: [{ x: 1, z: 1 }], route: [1], markers: [1], radiationScenarioId: 'mars-synthetic-normal', playback: {}, dispose: () => { disposed = true; } };
  const s = switchEnvironment(old, 'moon', 'test-region');
  assert.equal(disposed, true);
  assert.deepEqual([s.body, s.regionId, s.waypoints.length, s.route, s.markers.length, s.radiationScenarioId, s.playback], ['moon', 'test-region', 0, null, 0, null, null]);
  assert.equal(s.weatherVisible, false);
  assert.equal(s.oxygenAvailable, true, 'educational O₂ model on the Moon');
  const back = switchEnvironment(s, 'mars');
  assert.equal(back.regionId, 'jezero-marswalk');
  assert.equal(back.oxygenAvailable, true);
});

test('lunar manifest validation requires provenance and rejects synthetic terrain', () => {
  const good = { regionId: 'r', source: { url: 'https://pgda.gsfc.nasa.gov/products/90', productId: 'LDEM' }, crs: 'WKT', heightmap: 'heightmap.png', width: 4, height: 4, cellSizeM: 20, elevation: { offset: -2000, scale: 0.1 } };
  assert.deepEqual(validateLunarManifest(good), []);
  assert(validateLunarManifest({ ...good, source: { url: 'x' } }).some((e) => /productId/.test(e)));
  assert(validateLunarManifest({ ...good, synthetic: true }).some((e) => /synthetic/.test(e)));
  assert(validateLunarManifest({ ...good, cellSizeM: 0 }).length);
});

test('missing lunar index → no regions (prototype message, no fabricated terrain)', async () => {
  assert.deepEqual(await loadLunarIndex(async () => ({ ok: false })), []);
  assert.deepEqual(await loadLunarIndex(async () => { throw Error('offline'); }), []);
});

// ---- routing on a small in-memory TEST FIXTURE (not shipped, not lunar data) ----
function fixture(w = 40, h = 40, cell = 20) {
  const elev = new Float32Array(w * h);
  // a steep ridge across the middle with a gentle pass at x 30..35
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) elev[y * w + x] = (y >= 18 && y <= 21 && !(x >= 30 && x <= 35)) ? 200 : 0;
  return { elev, w, h, cell };
}

test('coordinate scaling: straight flat route length matches cell size', () => {
  const w = 20, h = 20;
  const g = buildLunarGrid(new Float32Array(w * h), w, h, 25);
  const r = planLunarRoute(g, [{ col: 2, row: 5 }, { col: 12, row: 5 }], { costMode: 'distance' });
  assert.equal(r.failed, false);
  assert(Math.abs(r.distanceM - 250) < 1e-6, `expected 250 m, got ${r.distanceM}`);
  assert.equal(r.durationS, null, 'no speed → unknown duration');
  const timed = planLunarRoute(g, [{ col: 2, row: 5 }, { col: 12, row: 5 }], { costMode: 'distance', speedMs: 0.5, stopMin: 10 });
  assert.equal(timed.durationS, 250 / 0.5 + 600);
});

test('terrain-aware route detours around steep ground', () => {
  const f = fixture();
  const g = buildLunarGrid(f.elev, f.w, f.h, f.cell);
  const r = planLunarRoute(g, [{ col: 5, row: 5 }, { col: 5, row: 35 }], { maxSlope: 20, returnToStart: true });
  assert.equal(r.failed, false);
  assert(r.path.some(([x, y]) => y >= 18 && y <= 21 && x >= 30 && x <= 35), 'crosses at the pass');
  assert(r.maxSlopeDeg < 20);
  assert.equal(r.terrainVerdict.lvl, 'go');
  assert.deepEqual(r.path[0], r.path.at(-1), 'returns to start');
});

test('decode heights honours offset, scale and nodata; nodata cells are impassable', () => {
  const m = { elevation: { offset: -100, scale: 0.5, nodataValue: 65535 } };
  const e = decodeHeights(Uint16Array.from([0, 10, 65535]), m);
  assert.equal(e[0], -100); assert.equal(e[1], -95); assert(Number.isNaN(e[2]));
  const s = slopeGrid(Float32Array.from([0, 0, NaN, 0]), 2, 2, 10);
  assert.equal(s[2], 90);
});
