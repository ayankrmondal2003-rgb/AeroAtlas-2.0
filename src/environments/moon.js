// Moon environment: one LOLA-derived south-polar patch, built by scripts/build_lunar_data.py.
//
// No lunar oxygen/metabolic model is calibrated, so oxygen is reported as unavailable rather
// than silently reusing the Mars constants or scaling them by gravity alone.
export const MOON = Object.freeze({
  id: 'moon',
  name: 'Moon',
  gravity: 1.62, // m/s², approx.
  atmosphere: 'Extremely tenuous exosphere',
  defaultRegionId: null, // set from public/data/moon/index.json once a region is built
  regions: [],
  weather: { available: false, source: 'Not applicable: no weather on the Moon; MEDA hidden' },
  radiation: { scenarioBody: 'moon' },
  oxygenModel: { status: 'unavailable', note: 'Lunar metabolic / O₂ model not calibrated: oxygen and resource verdicts unavailable' },
  shelter: { note: 'Shelter / base coordinates are fictional training inputs' },
});

/** Region index written by scripts/build_lunar_data.py. Returns [] if no region is installed. */
export async function loadLunarIndex(fetchImpl = fetch, base = './data/') {
  try {
    const r = await fetchImpl(`${base}moon/index.json`);
    if (!r.ok) return [];
    const j = await r.json();
    return Array.isArray(j.regions) ? j.regions : [];
  } catch { return []; }
}

/** Validate a lunar terrain.json manifest; returns list of problems (empty = ok). */
export function validateLunarManifest(m) {
  const errs = [];
  if (!m || typeof m !== 'object') return ['manifest missing'];
  for (const k of ['regionId', 'source', 'crs', 'heightmap', 'width', 'height', 'cellSizeM', 'elevation'])
    if (m[k] === undefined || m[k] === null) errs.push(`missing ${k}`);
  if (m.source && !m.source.url) errs.push('missing source.url');
  if (m.source && !m.source.productId) errs.push('missing source.productId');
  if (m.elevation && !(Number.isFinite(m.elevation.offset) && Number.isFinite(m.elevation.scale))) errs.push('elevation offset/scale missing');
  if (!(m.cellSizeM > 0)) errs.push('cellSizeM must be > 0');
  if (m.synthetic) errs.push('synthetic terrain is not allowed in the shipped app');
  return errs;
}
