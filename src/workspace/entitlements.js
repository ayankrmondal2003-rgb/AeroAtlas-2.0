// Central plan → feature map. In the browser this only drives the UI (a static frontend
// cannot protect paid content); protected cloud operations are enforced by the database
// (see supabase/schema.sql). Prices are unvalidated hypotheses, not revenue.

export const FEATURES = Object.freeze({
  marsExplore: 'Mars exploration (Jezero, Marswalk)',
  basicPlanning: 'Basic route planning',
  moon: 'Lunar terrain (LOLA south-polar patch)',
  solarShield: 'Solar Shield radiation scenarios',
  comparison: 'Advanced route comparison',
  savedMissions: 'Saved missions',
  reports: 'Printable mission reports',
  workspace: 'Shared institutional workspace',
  training: 'Emergency training scenarios',
  instructorTools: 'Instructor tools',
  storyTour: 'Story mode for schools (narrated tour, quizzes)',
});

export const PLANS = Object.freeze({
  explorer: { id: 'explorer', name: 'Explorer', price: '₹0', period: null,
    features: ['marsExplore', 'basicPlanning'], limits: { savedMissions: 3 } },
  pro: { id: 'pro', name: 'Pro', price: '₹299', period: 'month',
    features: ['marsExplore', 'basicPlanning', 'moon', 'solarShield', 'comparison', 'savedMissions', 'reports', 'training'], limits: { savedMissions: 100 } },
  institutional: { id: 'institutional', name: 'Institutional', price: '₹49,999', period: 'year',
    features: Object.keys(FEATURES), limits: { savedMissions: 2000, seatsPilotHypothesis: 60 } },
});

export function planOf(id) { return PLANS[id] || PLANS.explorer; }
export function hasFeature(planId, feature) {
  if (!(feature in FEATURES)) throw Error(`Unknown feature: ${feature}`);
  return planOf(planId).features.includes(feature);
}
export function missionQuotaLeft(planId, used) {
  const lim = planOf(planId).limits.savedMissions;
  return Math.max(0, lim - (Number.isFinite(used) ? used : 0));
}
