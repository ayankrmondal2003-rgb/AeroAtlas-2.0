// Solar Shield panel: radiation scenario, training budget, shielding assumption, the
// exposure estimate for the planned route and the unified readiness. Also runs the
// emergency-training event during EVA playback.
import { evaluateRadiation, segmentsFromEvents, estimateDoseProfile, fmtUGy, RADIATION_MODEL_VERSION } from '../lib/radiation.js';
import { unifiedReadiness, unifiedHTML } from '../lib/unifiedReadiness.js';
import { RADIATION_SCENARIOS, scenariosFor, scenarioById, DEFAULT_TRAINING_BUDGET_UGY, DEFAULT_EVA_SHIELDING } from '../data/radiationScenarios.js';
import { assessEmergency, TRAINING_OBJECTIVES } from '../training/scenarios.js';
import { fmtDur } from '../lib/geo.js';

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class SolarShield {
  constructor(app, body = 'mars') {
    this.app = app;
    this.body = body;
    this.scenarioId = scenariosFor(body)[0]?.id ?? null;
    this.budgetUGy = DEFAULT_TRAINING_BUDGET_UGY;
    this.shielding = DEFAULT_EVA_SHIELDING;
    this.training = false;
    this.trainingLog = [];
    this.card = null;
  }

  get scenario() { return scenarioById(this.scenarioId); }

  /** Evaluate a planner result in place: r.radiation and r.unified. Original r.verdict untouched. */
  attach(r) {
    if (!r || r.failed) return r;
    r.radiation = evaluateRadiation({
      segments: segmentsFromEvents(r.events, this.shielding), scenario: this.scenario, budgetUGy: this.budgetUGy, body: this.body,
    });
    r.unified = unifiedReadiness(r.verdict, r.radiation);
    return r;
  }

  /** Record of what was assumed, for snapshots and reports. */
  describe() {
    const s = this.scenario;
    return s ? { id: s.id, name: s.name, body: s.body, sourceType: s.sourceType, provenance: s.provenance, profile: s.profile,
      uncertaintyPct: s.uncertaintyPct, budgetUGy: this.budgetUGy, shieldingFactor: this.shielding, modelVersion: RADIATION_MODEL_VERSION } : null;
  }

  restore(desc) {
    if (!desc) return;
    if (scenarioById(desc.id)) this.scenarioId = desc.id;
    if (Number.isFinite(desc.budgetUGy)) this.budgetUGy = desc.budgetUGy;
    if (Number.isFinite(desc.shieldingFactor)) this.shielding = desc.shieldingFactor;
  }

  html(pl) {
    const r = pl.result;
    const rad = r && !r.failed ? r.radiation : null;
    const s = this.scenario;
    const opts = scenariosFor(this.body).map((x) => `<option value="${x.id}" ${x.id === this.scenarioId ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
    const est = rad && rad.doseUGy !== null
      ? `<div class="kv"><span class="k">Route exposure</span><span class="v">${fmtUGy(rad.doseUGy)}${rad.lowUGy !== null ? ` <small>(${fmtUGy(rad.lowUGy)} – ${fmtUGy(rad.highUGy)})</small>` : ''}</span>
          <span class="k">Training budget used</span><span class="v ${rad.status === 'exceeded' ? 'sw-warn' : ''}">${(rad.fraction * 100).toFixed(0)} %</span></div>`
      : `<div class="kv"><span class="k">Route exposure</span><span class="v sw-off">unknown</span></div>`;
    return `<div class="solar-shield">
      <div class="sec-h">Solar Shield <span class="tag">${s ? esc(s.sourceType.toUpperCase()) : 'NO SCENARIO'}</span></div>
      <div class="ctl"><label for="ss-scn">Radiation scenario</label><select id="ss-scn">${opts}</select></div>
      <div class="ctl"><label>Training dose budget</label><output>${this.budgetUGy} µGy</output><input type="range" id="ss-budget" min="100" max="3000" step="50" value="${this.budgetUGy}"></div>
      <div class="ctl"><label>EVA shielding factor</label><output>${this.shielding.toFixed(2)}</output><input type="range" id="ss-shield" min="0.1" max="1" step="0.05" value="${this.shielding}"></div>
      ${est}
      ${r && !r.failed && r.unified ? unifiedHTML(r.unified) : ''}
      <label class="ss-train"><input type="checkbox" id="ss-train" ${this.training ? 'checked' : ''} ${s?.trainingTriggerH ? '' : 'disabled'}> Emergency training: alert during SIMULATE${s?.trainingTriggerH ? ` at ${s.trainingTriggerH} h` : ' (pick an "event onset" scenario)'}</label>
      <div class="assump">Absorbed dose in µGy = rate × hours × shielding, integrated over the scenario profile. ${s ? esc(s.provenance) : ''}. Budget and shielding are configurable training assumptions, not astronaut limits or verified habitat performance. µGy is not converted to µSv. The DONKI CME advisory above stays separate: Earth-directed CME data is not a surface dose forecast.</div>
    </div>`;
  }

  bind(pl, $) {
    const recompute = () => { pl.userEdit = true; pl.compute(); };
    $('ss-scn').onchange = (e) => { this.scenarioId = e.target.value; if (!this.scenario?.trainingTriggerH) this.training = false; recompute(); };
    $('ss-budget').oninput = (e) => { e.target.previousElementSibling.textContent = `${e.target.value} µGy`; };
    $('ss-budget').onchange = (e) => { this.budgetUGy = +e.target.value; recompute(); };
    $('ss-shield').oninput = (e) => { e.target.previousElementSibling.textContent = (+e.target.value).toFixed(2); };
    $('ss-shield').onchange = (e) => { this.shielding = +e.target.value; recompute(); };
    $('ss-train').onchange = (e) => { this.training = e.target.checked; };
  }

  // ------------------------------------------------------------ emergency training
  onSimStart(sim) { sim.alerted = false; this.closeCard(); }

  /** Called every playback tick. Returns true when the sim should pause for a decision. */
  onSimTick(pl, sim, st, pos) {
    const s = this.scenario;
    if (!this.training || !s?.trainingTriggerH || sim.alerted) return false;
    if (sim.t / 3600 < s.trainingTriggerH) return false;
    sim.alerted = true;
    sim.paused = true;
    const r = pl.result, home = pl.waypoints[0];
    const a = assessEmergency({
      distHomeM: Math.hypot(pos.x - home.x, pos.z - home.z) * 1000, o2UsedKg: st.o2, elapsedH: sim.t / 3600,
      remainingPlanH: Math.max(0, r.events.at(-1).t1 - sim.t) / 3600, params: pl.params, scenario: s,
      budgetUGy: this.budgetUGy, shieldingFactor: this.shielding,
    });
    this.app.hud.banner('RADIATION ALERT · DECIDE', 'nogo', 3200);
    this.app.sound?.alarm(2);
    this.showCard(pl, sim, a);
    return true;
  }

  showCard(pl, sim, a) {
    this.closeCard();
    const el = document.createElement('div');
    el.className = 'training-card';
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-label', 'Radiation alert training decision');
    el.innerHTML = `<h3>RADIATION ALERT · TRAINING</h3>
      <p>Scenario: <b>${esc(this.scenario.name)}</b> at ${fmtDur(sim.t)} into the EVA.</p>
      <div class="kv">
        <span class="k">Dose so far</span><span class="v">${fmtUGy(a.doseSoFarUGy)}</span>
        <span class="k">If you return now</span><span class="v">${fmtUGy(a.doseIfReturnUGy)} · ${a.returnS !== null ? fmtDur(a.returnS) : '—'} · ${a.returnO2Kg !== null ? `${a.returnO2Kg.toFixed(2)} kg O₂` : '—'}</span>
        <span class="k">If you continue the plan</span><span class="v">${fmtUGy(a.doseIfContinueUGy)}</span>
        <span class="k">Training budget</span><span class="v">${fmtUGy(this.budgetUGy)}</span>
      </div>
      <ul>${a.reasons.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <div class="btn-row"><button class="btn small primary" id="tr-return">RETURN TO SHELTER</button><button class="btn small" id="tr-continue">CONTINUE PLAN</button></div>
      <div class="assump">Fictional training mission under model assumptions, not operational safety advice. Objectives: ${TRAINING_OBJECTIVES.join(' · ')}.</div>`;
    document.body.appendChild(el);
    this.card = el;
    const record = (decision, outcome) => {
      this.trainingLog.push({ scenarioId: this.scenarioId, atSimS: Math.round(sim.t), decision, assessment: a, outcome, recordedAt: new Date().toISOString() });
    };
    el.querySelector('#tr-return').onclick = () => {
      record('return', a.feasible ? 'Direct return feasible under model assumptions' : 'No feasible return under model assumptions');
      this.closeCard();
      this.app.hud.toast(a.feasible ? 'EV1 RETURNING TO SHELTER · TRAINING LOGGED' : 'NO FEASIBLE RETURN UNDER MODEL ASSUMPTIONS · LOGGED', 3800);
      pl.stopSim();
    };
    el.querySelector('#tr-continue').onclick = () => {
      const over = a.doseIfContinueUGy !== null && a.doseIfContinueUGy > this.budgetUGy;
      record('continue', over ? 'Continuing exceeds the training budget' : 'Continuing stays within the training budget');
      this.closeCard();
      sim.paused = false;
      this.app.hud.toast(over ? '▲ CONTINUING · BUDGET WILL BE EXCEEDED · LOGGED' : 'CONTINUING · LOGGED', 3400);
    };
    el.querySelector('#tr-return').focus();
  }

  closeCard() { this.card?.remove(); this.card = null; }

  /** Dose accumulated by simulated time t (s), for the wrist readout. */
  doseAt(tS) {
    const s = this.scenario;
    return s ? estimateDoseProfile([{ hours: tS / 3600, shieldingFactor: this.shielding }], s.profile) : null;
  }
}

export { RADIATION_SCENARIOS };
