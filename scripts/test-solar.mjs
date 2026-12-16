// Solar-system overview: ephemeris against known events, display rules, installed textures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { heliocentric, moonLongitude, eccentricAnomaly, PLANET_IDS } from '../src/solar/ephemeris.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('Kepler solver satisfies E - e sin E = M', () => {
  for (const e of [0, 0.0167, 0.2056, 0.6]) for (const M of [0.1, 1, 2.5, 3.1]) {
    const E = eccentricAnomaly(M, e);
    assert.ok(Math.abs(E - e * Math.sin(E) - M) < 1e-10);
  }
});

test('Earth: March equinox puts the Sun at 0°, so Earth at 180°', () => {
  assert.ok(angDiff(heliocentric('earth', new Date('2024-03-20T03:06Z')).lon, 180) < 0.5);
  assert.ok(angDiff(heliocentric('earth', new Date('2025-09-22T18:19Z')).lon, 0) < 0.5);
});

test('Moon: full moon lies in the same direction as Earth from the Sun; new moon opposite', () => {
  const full = new Date('2024-01-25T17:54Z'), nw = new Date('2024-04-08T18:21Z');
  assert.ok(angDiff(moonLongitude(full), heliocentric('earth', full).lon) < 1.5);
  assert.ok(angDiff(moonLongitude(nw), heliocentric('earth', nw).lon + 180) < 1.5);
});

test('planets: distances within their orbits, Mars opposition and conjunction', () => {
  for (const id of PLANET_IDS) {
    const h = heliocentric(id, new Date('2026-12-16T00:00Z'));
    assert.ok(h.r > h.a * (1 - h.e) - 1e-9 && h.r < h.a * (1 + h.e) + 1e-9, id);
  }
  // Mars opposition 2025-01-16: Mars and Earth in the same heliocentric direction
  const opp = new Date('2025-01-16T02:00Z');
  assert.ok(angDiff(heliocentric('mars', opp).lon, heliocentric('earth', opp).lon) < 1.5);
  // Jupiter opposition 2024-12-07
  const jo = new Date('2024-12-07T21:00Z');
  assert.ok(angDiff(heliocentric('jupiter', jo).lon, heliocentric('earth', jo).lon) < 1.5);
});

test('solar view: retrograde spinners, display scale, textures installed', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/solar/SolarView.js'), 'utf8');
  // the view imports three.js and app modules; check its body table by text instead of importing it
  const tilt = (id) => +new RegExp(`id: '${id}'[^\\n]*tilt: ([\\d.]+)`).exec(src)[1];
  assert.ok(tilt('venus') > 90 && tilt('uranus') > 90, 'Venus and Uranus must spin backwards');
  for (const id of ['mercury', 'earth', 'mars', 'jupiter', 'saturn', 'neptune']) assert.ok(tilt(id) < 90, id);
  assert.match(src, /explorable: true[^\n]*enterAlt/);
  assert.equal((src.match(/explorable: true/g) || []).length, 2, 'only Mars and the Moon are explorable');
  for (const f of ['2k_sun.jpg', '2k_mercury.jpg', '2k_venus_atmosphere.jpg', '2k_earth_daymap.jpg', '2k_jupiter.jpg', '2k_saturn.jpg', '2k_saturn_ring_alpha.png', '2k_uranus.jpg', '2k_neptune.jpg']) {
    assert.ok(fs.existsSync(path.join(ROOT, 'public/data/solar', f)), f);
  }
});
