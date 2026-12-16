import test from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshot, validateSnapshot, migrateSnapshot, parseSnapshot, LIMITS } from '../src/lib/missionSnapshot.js';
import { LocalMissionRepository, ConflictError } from '../src/workspace/missionRepository.js';
import { missionReportHTML } from '../src/journal/missionReport.js';

const base = () => createSnapshot({
  title: 'Jezero training mission', body: 'mars', regionId: 'jezero-marswalk', terrainVersion: 'abc',
  waypoints: [{ name: 'LZ', x: 0.1, z: 0.2, poiId: 'lz' }, { name: 'Stop 1', x: 1, z: -0.5 }],
  assumptions: { o2CapKg: 0.6 }, radiationScenario: { id: 'mars-synthetic-elevated', sourceType: 'synthetic' },
  verdict: { status: 'CAUTION', reasons: ['Thin O₂ margin'] },
});

test('snapshot round-trips through JSON', () => {
  const s = base();
  assert.deepEqual(validateSnapshot(s), { ok: true, errors: [] });
  const back = parseSnapshot(JSON.stringify(s));
  assert.deepEqual(back, s);
  assert.equal(back.waypoints[0].poiId, 'lz');
  assert.equal(back.waypoints[1].poiId, undefined);
});

test('validation catches bad bodies, coordinates, verdicts and size', () => {
  const bad = { ...base(), body: 'venus', verdict: { status: 'SAFE' }, waypoints: [{ x: NaN, z: 0 }] };
  const v = validateSnapshot(bad);
  assert.equal(v.ok, false);
  assert(v.errors.some((e) => /body/.test(e)) && v.errors.some((e) => /waypoint 1/.test(e)) && v.errors.some((e) => /verdict/.test(e)));
  const many = { ...base(), waypoints: Array.from({ length: LIMITS.maxWaypoints + 1 }, () => ({ name: 'w', x: 0, z: 0 })) };
  assert(validateSnapshot(many).errors.some((e) => /too many waypoints/.test(e)));
  const huge = { ...base(), assumptions: { blob: 'x'.repeat(LIMITS.maxBytes) } };
  assert(validateSnapshot(huge).errors.some((e) => /bytes/.test(e)));
});

test('migration from v0 and rejection of future schemas', () => {
  const v0 = { title: 'old', waypoints: [{ name: 'a', x: 0, z: 0 }], modelVersion: '1.0' };
  const m = migrateSnapshot(v0);
  assert.equal(m.schemaVersion, 1); assert.equal(m.body, 'mars'); assert.equal(m.verdict.status, 'UNKNOWN');
  assert.throws(() => migrateSnapshot({ ...base(), schemaVersion: 99 }), /newer/);
});

function memoryStorage() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; }

test('local repository: create, reopen, duplicate, archive', async () => {
  const repo = new LocalMissionRepository(memoryStorage());
  const { id, revision } = await repo.save(base());
  assert.equal(revision, 1);
  const got = await repo.get(id);
  assert.equal(got.snapshot.title, 'Jezero training mission');
  const dup = await repo.duplicate(id);
  assert.notEqual(dup.id, id);
  assert.equal((await repo.get(dup.id)).snapshot.title, 'Jezero training mission (copy)');
  await repo.archive(id);
  assert.equal((await repo.list()).length, 1);
  assert.equal((await repo.list({ includeArchived: true })).length, 2);
});

test('local repository: optimistic concurrency rejects stale revisions', async () => {
  const repo = new LocalMissionRepository(memoryStorage());
  const { id } = await repo.save(base());
  const a = await repo.save({ ...base(), title: 'edit A' }, { id, revision: 1 });
  assert.equal(a.revision, 2);
  await assert.rejects(repo.save({ ...base(), title: 'edit B' }, { id, revision: 1 }), ConflictError);
  await assert.rejects(repo.save({ ...base(), body: 'pluto' }), /Cannot save/);
});

test('report: plan-not-mission, escaping, unknowns and disclaimer', () => {
  const s = { ...base(), title: '<script>x</script>', routeCandidates: [{ label: 'Least energy', distanceM: 2500, durationS: null, o2UsedKg: 0.3, o2RemainingKg: 0.3, maxSlopeDeg: 12, doseUGy: null, originalVerdict: 'go', unified: 'UNKNOWN' }] };
  const html = missionReportHTML(s, { attribution: ['MRO HiRISE'] });
  assert(!html.includes('<script>x</script>'));
  assert(html.includes('&lt;script&gt;'));
  assert(html.includes('PLANNED MISSION'));
  assert(html.includes('Not operational guidance'));
  assert(html.includes('<td>unknown</td>'), 'missing duration/dose shown as unknown, not zero');
  assert(html.includes('MRO HiRISE'));
});
