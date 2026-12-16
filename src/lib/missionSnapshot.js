// Versioned mission snapshot: the contract shared by local saves, the cloud workspace
// and printable reports. A saved plan is NOT a completed mission (Journal tracks are separate).

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const MODEL_VERSION = '2.0-demo';
export const LIMITS = Object.freeze({ maxBytes: 256 * 1024, maxWaypoints: 60, maxCandidates: 6, maxTitle: 120 });
const BODIES = new Set(['mars', 'moon']);
const VERDICTS = new Set(['READY', 'CAUTION', 'NO-GO', 'UNKNOWN']);

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

export function createSnapshot({ title, body, regionId, terrainVersion = null, waypoints = [], returnToStart = true,
  assumptions = {}, radiationScenario = null, routeCandidates = [], verdict = null, createdAt = new Date().toISOString() }) {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    modelVersion: MODEL_VERSION,
    kind: 'plan',
    title: String(title || 'Untitled mission').slice(0, LIMITS.maxTitle),
    body, regionId, terrainVersion,
    units: { position: 'km (local terrain frame)', distance: 'm', duration: 's', oxygen: 'kg', dose: 'µGy' },
    waypoints: waypoints.map((w) => ({ name: String(w.name).slice(0, 80), x: w.x, z: w.z, ...(w.poiId ? { poiId: w.poiId } : {}) })),
    returnToStart: !!returnToStart,
    assumptions: { ...assumptions },
    radiationScenario,
    routeCandidates,
    verdict: verdict || { status: 'UNKNOWN', reasons: [] },
    createdAt,
  };
}

/** Upgrade older snapshots to the current schema. Throws on unknown future versions. */
export function migrateSnapshot(s) {
  if (!s || typeof s !== 'object') throw Error('Snapshot is not an object');
  const v = s.schemaVersion ?? 0;
  if (v > SNAPSHOT_SCHEMA_VERSION) throw Error(`Snapshot schema ${v} is newer than this app (${SNAPSHOT_SCHEMA_VERSION})`);
  let out = structuredClone(s);
  if (v === 0) {
    // v0 = pre-2.0 local plans: Mars only, no verdict object
    out = { ...out, schemaVersion: 1, body: out.body || 'mars', regionId: out.regionId || 'jezero-marswalk',
      kind: 'plan', verdict: out.verdict || { status: 'UNKNOWN', reasons: [] }, routeCandidates: out.routeCandidates || [] };
  }
  return out;
}

export function validateSnapshot(s) {
  const errors = [];
  let size = 0;
  try { size = new TextEncoder().encode(JSON.stringify(s)).length; } catch { return { ok: false, errors: ['Snapshot is not serialisable'] }; }
  if (size > LIMITS.maxBytes) errors.push(`Snapshot is ${size} bytes (limit ${LIMITS.maxBytes})`);
  if (s.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) errors.push(`schemaVersion must be ${SNAPSHOT_SCHEMA_VERSION}`);
  if (typeof s.modelVersion !== 'string' || !s.modelVersion) errors.push('modelVersion missing');
  if (typeof s.title !== 'string' || !s.title.trim()) errors.push('title missing');
  if (!BODIES.has(s.body)) errors.push(`body must be one of ${[...BODIES].join(', ')}`);
  if (typeof s.regionId !== 'string' || !s.regionId) errors.push('regionId missing');
  if (!Array.isArray(s.waypoints)) errors.push('waypoints must be an array');
  else {
    if (s.waypoints.length > LIMITS.maxWaypoints) errors.push(`too many waypoints (${s.waypoints.length} > ${LIMITS.maxWaypoints})`);
    s.waypoints.forEach((w, i) => { if (!w || !finite(w.x) || !finite(w.z)) errors.push(`waypoint ${i + 1} has invalid coordinates`); });
  }
  if (!Array.isArray(s.routeCandidates)) errors.push('routeCandidates must be an array');
  else if (s.routeCandidates.length > LIMITS.maxCandidates) errors.push('too many route candidates');
  if (!s.verdict || !VERDICTS.has(s.verdict.status)) errors.push('verdict.status must be READY, CAUTION, NO-GO or UNKNOWN');
  if (s.radiationScenario && typeof s.radiationScenario.id !== 'string') errors.push('radiationScenario.id missing');
  return { ok: errors.length === 0, errors };
}

/** Parse untrusted JSON (file upload, cloud row) into a valid current snapshot or throw. */
export function parseSnapshot(json) {
  const raw = typeof json === 'string' ? JSON.parse(json) : json;
  const s = migrateSnapshot(raw);
  const v = validateSnapshot(s);
  if (!v.ok) throw Error(`Invalid mission snapshot: ${v.errors.join('; ')}`);
  return s;
}
