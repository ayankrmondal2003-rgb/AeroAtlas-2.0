// Print-friendly mission plan report (browser "Save as PDF"). Plan, not a completed mission.
// Missing values print as "unknown", never as zero.

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 0, unit = '') => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(d)}${unit}` : 'unknown');
const dur = (s) => (typeof s === 'number' && Number.isFinite(s) ? `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')} min` : 'unknown');

export function missionReportHTML(snapshot, { trainingLog = [], generatedAt = new Date().toISOString(), attribution = [] } = {}) {
  const s = snapshot;
  const rs = s.radiationScenario;
  const cands = (s.routeCandidates || []).map((c) => `<tr><td>${esc(c.label)}</td><td>${num(c.distanceM / 1000, 2, ' km')}</td><td>${dur(c.durationS)}</td>
    <td>${num(c.o2UsedKg, 2, ' kg')}</td><td>${num(c.o2RemainingKg, 2, ' kg')}</td><td>${num(c.maxSlopeDeg, 0, '°')}</td><td>${num(c.doseUGy, 0, ' µGy')}</td><td>${esc(c.originalVerdict ?? 'unknown')}</td><td><b>${esc(c.unified ?? 'UNKNOWN')}</b></td></tr>`).join('');
  const assumptions = Object.entries(s.assumptions || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</td></tr>`).join('');
  const training = trainingLog.map((t) => `<tr><td>${esc(t.scenarioId)}</td><td>${dur(t.atSimS)}</td><td>${esc(t.decision)}</td><td>${num(t.assessment?.doseIfReturnUGy, 0, ' µGy')}</td><td>${esc(t.assessment?.o2Feasible === null || t.assessment?.o2Feasible === undefined ? 'unknown' : t.assessment.o2Feasible ? 'yes' : 'no')}</td><td>${esc(t.outcome)}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(s.title)} · AeroAtlas mission plan</title>
<style>
 body{font:13px/1.45 system-ui,sans-serif;color:#111;margin:24px;max-width:900px}
 h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 6px;border-bottom:1px solid #999}
 table{border-collapse:collapse;width:100%;margin:6px 0}td,th{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}
 th{background:#eee}.badge{display:inline-block;padding:2px 8px;border:2px solid #111;font-weight:700}
 .note{font-size:11.5px;color:#444}.disclaimer{border:1px solid #c00;padding:8px;margin-top:18px;font-size:12px}
 @media print{body{margin:0}button{display:none}}
</style></head><body>
<button onclick="print()">Print / Save as PDF</button>
<h1>${esc(s.title)}</h1>
<div>${esc(s.body === 'moon' ? 'Moon' : 'Mars')} · region <b>${esc(s.regionId)}</b> · terrain version ${esc(s.terrainVersion ?? 'unknown')} · model ${esc(s.modelVersion)} · generated ${esc(generatedAt)}</div>
<p><b>PLANNED MISSION</b>, not a completed one. Recorded EVA Journal tracks are reported separately.</p>
<h2>Unified readiness</h2>
<p><span class="badge">${esc(s.verdict?.status ?? 'UNKNOWN')}</span></p>
<ul>${(s.verdict?.reasons || []).map((r) => `<li>${esc(typeof r === 'string' ? r : r.msg)}</li>`).join('') || '<li>No limits breached under the configured training rules.</li>'}</ul>
<h2>Waypoints</h2>
<ol>${(s.waypoints || []).map((w) => `<li>${esc(w.name)} <span class="note">(${num(w.x, 3)}, ${num(w.z, 3)} km local)</span></li>`).join('')}</ol>
<p class="note">${s.returnToStart ? 'Returns to the start / shelter.' : 'One-way plan: does not return to the start.'}</p>
<h2>Route comparison</h2>
${cands ? `<table><tr><th>Route</th><th>Distance</th><th>Duration</th><th>O₂ used</th><th>O₂ left</th><th>Max slope</th><th>Dose</th><th>Terrain/resource</th><th>Unified</th></tr>${cands}</table>` : '<p class="note">No comparison recorded.</p>'}
<h2>Radiation scenario</h2>
${rs ? `<table><tr><td>Scenario</td><td>${esc(rs.name || rs.id)}</td></tr><tr><td>Source type</td><td>${esc(rs.sourceType)}</td></tr><tr><td>Provenance</td><td>${esc(rs.provenance)}</td></tr>
<tr><td>Training budget</td><td>${num(rs.budgetUGy, 0, ' µGy')}</td></tr><tr><td>Shielding factor</td><td>${num(rs.shieldingFactor, 2)}</td></tr><tr><td>Uncertainty</td><td>±${num(rs.uncertaintyPct, 0, ' %')}</td></tr><tr><td>Model</td><td>${esc(rs.modelVersion)}</td></tr></table>` : '<p>No scenario selected: exposure unknown.</p>'}
<p class="note">Absorbed dose (µGy) from a scenario rate × time × shielding factor. Not converted to dose equivalent; not a dosimeter reading; budget is a training budget, not an astronaut limit.</p>
<h2>Assumptions</h2>
${assumptions ? `<table>${assumptions}</table>` : '<p class="note">None recorded.</p>'}
${training ? `<h2>Emergency training decisions</h2><table><tr><th>Scenario</th><th>At</th><th>Decision</th><th>Dose if return</th><th>O₂-feasible return</th><th>Outcome</th></tr>${training}</table>` : ''}
<h2>Data attribution</h2>
<ul>${attribution.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
<div class="disclaimer"><b>Not operational guidance.</b> AeroAtlas is an educational simulator. EVA oxygen, energy and radiation figures are model approximations with stated assumptions; terrain is resampled from orbital data; any lunar oxygen metric marked unavailable has no calibrated model. Do not use for real mission safety decisions.</div>
</body></html>`;
}
