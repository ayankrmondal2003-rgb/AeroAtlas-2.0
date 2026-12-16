import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateDose, estimateDoseProfile, rateAt, evaluateRadiation, segmentsFromEvents } from '../src/lib/radiation.js';
import { unifiedReadiness, unifiedHTML } from '../src/lib/unifiedReadiness.js';
import { RADIATION_SCENARIOS, scenarioById } from '../src/data/radiationScenarios.js';
import { assessEmergency } from '../src/training/scenarios.js';
import { EVA_DEFAULTS } from '../src/terrain/eva.js';

const seg = (hours, shieldingFactor = 1) => ({ hours, shieldingFactor });
const flat = (rate) => ({ id: `t-${rate}`, body: 'mars', name: 't', sourceType: 'synthetic', uncertaintyPct: 0, profile: [{ fromH: 0, rate }] });

test('blueprint arithmetic: 2 h unshielded at 100 and 500 µGy/h', () => {
  assert.equal(estimateDose([seg(2)], 100), 200);
  assert.equal(estimateDose([seg(2)], 500), 1000);
  assert.equal(estimateDose([seg(1), seg(1, 0.5)], 100), 150);
});

test('invalid or missing inputs give null, never zero', () => {
  for (const bad of [NaN, -1, Infinity, undefined]) assert.equal(estimateDose([seg(1)], bad), null);
  assert.equal(estimateDose([seg(-1)], 10), null);
  assert.equal(estimateDose([seg(1, 1.5)], 10), null);
  assert.equal(estimateDose([{ hours: 1 }], 10), null);
  assert.equal(estimateDose(null, 10), null);
  assert.equal(estimateDoseProfile([seg(1)], []), null);
  assert.equal(estimateDoseProfile([seg(1)], [{ fromH: 1, rate: 5 }]), null, 'profile must start at 0');
});

test('time-varying profile integrates across boundaries', () => {
  const p = [{ fromH: 0, rate: 10 }, { fromH: 1, rate: 500 }];
  assert.equal(estimateDoseProfile([seg(2)], p), 10 + 500);
  assert.equal(estimateDoseProfile([seg(0.5), seg(1)], p), 5 + 5 + 250);
  assert.equal(estimateDoseProfile([seg(1)], p, 1.5), 500, 'start offset');
  assert.equal(rateAt(p, 0.99), 10);
  assert.equal(rateAt(p, 1), 500);
});

test('same route, different scenario → different training verdicts', () => {
  const segments = [seg(2)];
  const quiet = evaluateRadiation({ segments, scenario: flat(100), budgetUGy: 600 });
  const severe = evaluateRadiation({ segments, scenario: flat(500), budgetUGy: 600 });
  assert.equal(quiet.status, 'ok');
  assert.equal(severe.status, 'exceeded');
  assert.equal(severe.doseUGy, 1000);
  assert.match(severe.reasons[0], /exceeds the 600 µGy training budget/);
});

test('uncertainty and margin produce CAUTION; unknowns stay unknown', () => {
  const s = { ...flat(250), uncertaintyPct: 30 };
  assert.equal(evaluateRadiation({ segments: [seg(2)], scenario: s, budgetUGy: 600 }).status, 'caution');
  assert.equal(evaluateRadiation({ segments: [seg(2)], scenario: null, budgetUGy: 600 }).status, 'unknown');
  assert.equal(evaluateRadiation({ segments: null, scenario: flat(10), budgetUGy: 600 }).doseUGy, null);
  assert.equal(evaluateRadiation({ segments: [seg(1)], scenario: { ...flat(10), body: 'moon' }, budgetUGy: 600, body: 'mars' }).status, 'unknown');
});

test('bundled scenarios are synthetic, offline and well-formed', () => {
  assert(RADIATION_SCENARIOS.length >= 4);
  for (const s of RADIATION_SCENARIOS) {
    assert.equal(s.sourceType, 'synthetic');
    assert(['mars', 'moon'].includes(s.body));
    assert.equal(s.profile[0].fromH, 0);
    assert.notEqual(estimateDoseProfile([seg(1)], s.profile), null);
  }
});

test('planner events convert to hour segments', () => {
  const segs = segmentsFromEvents([{ kind: 'walk', t0: 0, t1: 1800 }, { kind: 'stop', t0: 1800, t1: 3600 }], 0.5);
  assert.deepEqual(segs.map((s) => s.hours), [0.5, 0.5]);
  assert.equal(estimateDose(segs, 100), 50);
});

test('unified readiness: hard failures never averaged away', () => {
  const go = { lvl: 'go', issues: [] };
  const nogo = { lvl: 'nogo', issues: [{ lvl: 'nogo', msg: 'O₂ reserve breached' }] };
  const ok = { status: 'ok', reasons: [] }, exceeded = { status: 'exceeded', reasons: ['over'] }, unknown = { status: 'unknown', reasons: ['?'] };
  assert.equal(unifiedReadiness(go, ok).status, 'READY');
  assert.equal(unifiedReadiness(go, exceeded).status, 'NO-GO');
  assert.equal(unifiedReadiness(nogo, ok).status, 'NO-GO', 'a good radiation result cannot override a resource failure');
  assert.equal(unifiedReadiness(go, unknown).status, 'UNKNOWN');
  assert.equal(unifiedReadiness(nogo, unknown).status, 'NO-GO', 'known hard failure beats unknown');
  assert.equal(unifiedReadiness({ lvl: 'caution', issues: [] }, ok).status, 'CAUTION');
  assert.equal(unifiedReadiness(go, ok, { required: [{ name: 'O₂ model', value: null }] }).status, 'UNKNOWN');
  assert.equal(unifiedReadiness(nogo, ok).original.lvl, 'nogo', 'original verdict preserved');
  assert(unifiedHTML(unifiedReadiness({ lvl: 'nogo', issues: [{ lvl: 'nogo', msg: '<b>x</b>' }] }, ok)).includes('&lt;b&gt;x'));
});

test('emergency training: return feasibility and dose comparison', () => {
  const scenario = scenarioById('mars-synthetic-onset');
  const near = assessEmergency({ distHomeM: 300, o2UsedKg: 0.1, elapsedH: 1, remainingPlanH: 2, params: EVA_DEFAULTS, scenario, budgetUGy: 600 });
  assert.equal(near.o2Feasible, true);
  assert(near.doseIfReturnUGy < near.doseIfContinueUGy);
  assert.equal(near.doseSoFarUGy, 10);
  const far = assessEmergency({ distHomeM: 20000, o2UsedKg: 0.4, elapsedH: 1, remainingPlanH: 2, params: EVA_DEFAULTS, scenario, budgetUGy: 600 });
  assert.equal(far.o2Feasible, false);
  assert.equal(far.feasible, false);
  assert.match(far.reasons[0], /no feasible return/);
  const missing = assessEmergency({ distHomeM: NaN, o2UsedKg: 0, elapsedH: 1, remainingPlanH: 1, params: EVA_DEFAULTS, scenario, budgetUGy: 600 });
  assert.equal(missing.feasible, null);
});
