// Solar Shield: illustrative radiation exposure for a planned surface route.
//
// Units: absorbed dose in microgray (µGy), dose rate in µGy per hour. We never convert
// to µSv / mSv here: that needs a radiation-quality model this educational tool does not
// have. Every rate comes from a scenario (synthetic unless the scenario says otherwise)
// and every budget is a configurable TRAINING budget, not a certified astronaut limit.
// Unknown inputs give an unknown dose (null), never zero.

export const RADIATION_MODEL_VERSION = 'solar-shield-0.1';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const validShield = (s) => finite(s) && s >= 0 && s <= 1;

/**
 * Constant-rate dose over route segments.
 * dose_uGy = Σ rate_uGy_per_hour × segment_hours × shieldingFactor
 * @returns {number|null} µGy, or null when any input is missing/invalid
 */
export function estimateDose(segments, doseRate) {
  if (!finite(doseRate) || doseRate < 0 || !Array.isArray(segments)) return null;
  let total = 0;
  for (const s of segments) {
    if (!s || !finite(s.hours) || s.hours < 0 || !validShield(s.shieldingFactor)) return null;
    total += doseRate * s.hours * s.shieldingFactor;
  }
  return total;
}

/**
 * Rate at a given elapsed hour for a scenario profile.
 * profile: [{ fromH, rate }] piecewise-constant, sorted by fromH, first fromH = 0.
 * Returns null if the profile is missing or the rate there is unknown.
 */
export function rateAt(profile, hour) {
  if (!Array.isArray(profile) || !profile.length || !finite(hour) || hour < 0) return null;
  let rate = null;
  for (const p of profile) {
    if (!finite(p.fromH)) return null;
    if (p.fromH <= hour) rate = p.rate;
    else break;
  }
  return finite(rate) && rate >= 0 ? rate : null;
}

/**
 * Time-varying dose: integrates a piecewise-constant profile across interval boundaries.
 * Segments are consecutive in time starting at `startH` (default 0).
 */
export function estimateDoseProfile(segments, profile, startH = 0) {
  if (!Array.isArray(segments) || !Array.isArray(profile) || !profile.length || !finite(startH) || startH < 0) return null;
  const sorted = [...profile].sort((a, b) => a.fromH - b.fromH);
  if (sorted[0].fromH !== 0) return null;
  for (const p of sorted) if (!finite(p.fromH) || !finite(p.rate) || p.rate < 0) return null;
  let t = startH, total = 0;
  for (const s of segments) {
    if (!s || !finite(s.hours) || s.hours < 0 || !validShield(s.shieldingFactor)) return null;
    const end = t + s.hours;
    let cur = t;
    while (cur < end - 1e-12) {
      const idx = sorted.findLastIndex((p) => p.fromH <= cur + 1e-12);
      const next = idx + 1 < sorted.length ? Math.min(sorted[idx + 1].fromH, end) : end;
      total += sorted[idx].rate * (next - cur) * s.shieldingFactor;
      cur = next;
    }
    t = end;
  }
  return total;
}

/** Planner walk/stop events (seconds) → dose segments (hours) with one shielding factor. */
export function segmentsFromEvents(events, shieldingFactor = 1) {
  if (!Array.isArray(events)) return null;
  return events.map((e) => ({ kind: e.kind, hours: (e.t1 - e.t0) / 3600, shieldingFactor }));
}

/**
 * Evaluate a route against a scenario and a training budget.
 * @param {object} o
 * @param {Array} o.segments  [{hours, shieldingFactor}]
 * @param {object} o.scenario  { id, body, sourceType, profile:[{fromH, rate}], uncertaintyPct }
 * @param {number} o.budgetUGy  training budget for the whole EVA
 * @param {number} [o.cautionFraction=0.8]  share of the budget that triggers CAUTION
 * @param {string} [o.body]  body of the mission; a scenario for another body is rejected
 */
export function evaluateRadiation({ segments, scenario, budgetUGy, cautionFraction = 0.8, body } = {}) {
  const base = {
    modelVersion: RADIATION_MODEL_VERSION,
    scenarioId: scenario?.id ?? null,
    sourceType: scenario?.sourceType ?? null,
    budgetUGy: finite(budgetUGy) ? budgetUGy : null,
    doseUGy: null, lowUGy: null, highUGy: null, fraction: null,
  };
  if (!scenario) return { ...base, status: 'unknown', reasons: ['No radiation scenario selected: exposure unknown'] };
  if (body && scenario.body && scenario.body !== body) {
    return { ...base, status: 'unknown', reasons: [`Scenario "${scenario.name || scenario.id}" is for ${scenario.body}, not ${body}: exposure unknown`] };
  }
  if (!finite(budgetUGy) || budgetUGy <= 0) return { ...base, status: 'unknown', reasons: ['No valid training dose budget set'] };
  const dose = estimateDoseProfile(segments, scenario.profile);
  if (dose === null) return { ...base, status: 'unknown', reasons: ['Route timing or scenario data missing: exposure unknown, not zero'] };
  const u = finite(scenario.uncertaintyPct) && scenario.uncertaintyPct >= 0 ? scenario.uncertaintyPct / 100 : null;
  const low = u === null ? null : dose * (1 - u);
  const high = u === null ? null : dose * (1 + u);
  const fraction = dose / budgetUGy;
  const reasons = [];
  let status = 'ok';
  if (dose > budgetUGy) {
    status = 'exceeded';
    reasons.push(`Radiation ${fmtUGy(dose)} exceeds the ${fmtUGy(budgetUGy)} training budget (${scenario.name || scenario.id})`);
  } else if (high !== null && high > budgetUGy) {
    status = 'caution';
    reasons.push(`Radiation ${fmtUGy(dose)} is within budget, but the upper estimate ${fmtUGy(high)} exceeds ${fmtUGy(budgetUGy)}`);
  } else if (fraction >= cautionFraction) {
    status = 'caution';
    reasons.push(`Radiation uses ${(fraction * 100).toFixed(0)} % of the ${fmtUGy(budgetUGy)} training budget`);
  }
  return { ...base, status, doseUGy: dose, lowUGy: low, highUGy: high, fraction, reasons };
}

export function fmtUGy(v) {
  if (!finite(v)) return 'unknown';
  return v >= 1000 ? `${(v / 1000).toFixed(2)} mGy` : `${v.toFixed(0)} µGy`;
}
