// Mars environment: the existing Jezero / Marswalk experience, unchanged.
export const MARS = Object.freeze({
  id: 'mars',
  name: 'Mars',
  gravity: 3.71, // m/s², approx.
  atmosphere: 'Thin CO₂-rich atmosphere',
  defaultRegionId: 'jezero-marswalk',
  regions: [{ id: 'jezero-marswalk', name: 'Jezero Crater · Marswalk zone (≈6 × 6 km, HiRISE 1 m DTM)' }],
  weather: { available: true, source: 'Archived Perseverance MEDA, sols 70–71 (not live)' },
  radiation: { scenarioBody: 'mars' },
  // Existing educational Pandolf-based model (src/terrain/eva.js).
  oxygenModel: { status: 'educational', note: 'Pandolf et al. (1977) scaled to Mars gravity with a suit penalty; educational approximation' },
  shelter: { note: 'Airlock / LZ-A is a fictional training shelter' },
});
