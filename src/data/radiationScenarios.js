// Bundled radiation scenarios for Solar Shield. Bundled with the app so replay works offline.
//
// EVERY rate below is a SYNTHETIC TEACHING INPUT, chosen to make the trade-offs visible.
// They are not measured Mars or lunar surface dose rates, not forecasts, and the budgets
// are not astronaut safety limits. A historical scenario may be added only after its product
// metadata, observation location, dose quantity, units and redistribution terms are verified
// (e.g. MSL/RAD surface data from NASA PDS, Chang'e-4 LND, LRO/CRaTER), and orbital
// measurements must never be presented as surface dosimetry.

export const DEFAULT_TRAINING_BUDGET_UGY = 600;
export const DEFAULT_EVA_SHIELDING = 1.0;   // unshielded suit: educational assumption
export const DEFAULT_SHELTER_SHIELDING = 0.1; // fictional training shelter: educational assumption

const synthetic = { sourceType: 'synthetic', provenance: 'AeroAtlas synthetic teaching input; not measured, not a forecast' };

export const RADIATION_SCENARIOS = Object.freeze([
  { id: 'mars-synthetic-normal', body: 'mars', name: 'Quiet conditions (synthetic)', ...synthetic, uncertaintyPct: 30,
    profile: [{ fromH: 0, rate: 10 }] },
  { id: 'mars-synthetic-elevated', body: 'mars', name: 'Elevated (synthetic)', ...synthetic, uncertaintyPct: 40,
    profile: [{ fromH: 0, rate: 100 }] },
  { id: 'mars-synthetic-severe', body: 'mars', name: 'Severe particle event (synthetic)', ...synthetic, uncertaintyPct: 50,
    profile: [{ fromH: 0, rate: 500 }] },
  { id: 'mars-synthetic-onset', body: 'mars', name: 'Event onset at 1 h (synthetic, training)', ...synthetic, uncertaintyPct: 50,
    profile: [{ fromH: 0, rate: 10 }, { fromH: 1, rate: 500 }], trainingTriggerH: 1 },
  { id: 'moon-synthetic-normal', body: 'moon', name: 'Quiet conditions (synthetic)', ...synthetic, uncertaintyPct: 30,
    profile: [{ fromH: 0, rate: 15 }] },
  { id: 'moon-synthetic-severe', body: 'moon', name: 'Severe particle event (synthetic)', ...synthetic, uncertaintyPct: 50,
    profile: [{ fromH: 0, rate: 600 }] },
]);

export const scenariosFor = (body) => RADIATION_SCENARIOS.filter((s) => s.body === body);
export const scenarioById = (id) => RADIATION_SCENARIOS.find((s) => s.id === id) || null;
