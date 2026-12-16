// Emergency training: a radiation event during EVA playback. Fictional training mission,
// not operational safety advice. All numbers come from the same educational EVA model and
// the synthetic scenarios, so feasibility is "under model assumptions" only.
import { walkSpeed, metabolicW, o2KgPerSec } from '../terrain/eva.js';
import { estimateDoseProfile } from '../lib/radiation.js';

export const TRAINING_OBJECTIVES = Object.freeze([
  'Recognise the radiation alert and pause the traverse',
  'Compare the dose of continuing against returning to shelter',
  'Check the return still keeps the O₂ reserve before committing',
  'Record the decision and its reasons',
]);

/**
 * @param {object} o
 * @param {number} o.distHomeM   straight-line distance to the shelter (m)
 * @param {number} o.o2UsedKg    O₂ used so far
 * @param {number} o.elapsedH    simulated EVA time so far (h)
 * @param {number} o.remainingPlanH  planned EVA time still to go (h)
 * @param {object} o.params      EVA assumptions (eva.js)
 * @param {object} o.scenario    radiation scenario with profile
 * @param {number} o.budgetUGy   training budget
 * @param {number} o.shieldingFactor  EVA shielding (1 = unshielded)
 */
export function assessEmergency({ distHomeM, o2UsedKg, elapsedH, remainingPlanH, params, scenario, budgetUGy, shieldingFactor = 1 }) {
  const out = { returnS: null, returnO2Kg: null, o2Feasible: null, doseSoFarUGy: null, doseIfReturnUGy: null, doseIfContinueUGy: null, returnWithinBudget: null, feasible: null, reasons: [] };
  if (![distHomeM, o2UsedKg, elapsedH, remainingPlanH].every(Number.isFinite) || !scenario || !params) {
    out.reasons.push('Missing position, timing or scenario data: return feasibility unknown');
    return out;
  }
  const v = params.rover ? params.roverMs : walkSpeed(0, params);
  const watts = params.rover ? params.rideW : metabolicW(v, 0, params);
  out.returnS = (distHomeM * 1.25) / v; // same 25 % detour allowance as the point of no return
  out.returnO2Kg = o2KgPerSec(watts) * out.returnS;
  const usable = params.o2CapKg - params.o2CapKg * params.reservePct / 100;
  out.o2Feasible = o2UsedKg + out.returnO2Kg <= usable;
  const so = estimateDoseProfile([{ hours: elapsedH, shieldingFactor }], scenario.profile);
  const ret = estimateDoseProfile([{ hours: out.returnS / 3600, shieldingFactor }], scenario.profile, elapsedH);
  const cont = estimateDoseProfile([{ hours: remainingPlanH, shieldingFactor }], scenario.profile, elapsedH);
  if (so === null || ret === null || cont === null) { out.reasons.push('Scenario dose profile invalid: exposure unknown'); return out; }
  out.doseSoFarUGy = so;
  out.doseIfReturnUGy = so + ret;
  out.doseIfContinueUGy = so + cont;
  out.returnWithinBudget = Number.isFinite(budgetUGy) ? out.doseIfReturnUGy <= budgetUGy : null;
  out.feasible = out.o2Feasible && out.returnWithinBudget !== false;
  if (!out.o2Feasible) out.reasons.push('Returning now would breach the O₂ reserve: no feasible return under model assumptions');
  if (out.returnWithinBudget === false) out.reasons.push('Even an immediate return exceeds the training dose budget');
  if (out.feasible) out.reasons.push('A direct return to the shelter keeps the O₂ reserve and stays within the training budget');
  return out;
}
