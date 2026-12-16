// Unified readiness: terrain + resources (existing planner verdict) + radiation (Solar Shield).
//
// Rules (training rules, not operational safety):
//  - Hard failures are never averaged away: any planner NO-GO or an exceeded radiation
//    budget makes the mission NO-GO.
//  - Missing required data gives UNKNOWN, unless a known hard failure already gives NO-GO.
//  - Warning margins give CAUTION. Otherwise READY.
// The original planner verdict is kept untouched and returned alongside.

export const STATUS = Object.freeze({ READY: 'READY', CAUTION: 'CAUTION', NOGO: 'NO-GO', UNKNOWN: 'UNKNOWN' });

/**
 * @param {{lvl:'go'|'caution'|'nogo', issues:{lvl,msg}[]}|null} planner  existing verdict (null = no route)
 * @param {{status:'ok'|'caution'|'exceeded'|'unknown', reasons:string[]}|null} radiation
 * @param {{required?: {name:string, value:any}[]}} [extra]  other required inputs (null value = missing)
 */
export function unifiedReadiness(planner, radiation, extra = {}) {
  const reasons = [];
  let nogo = false, unknown = false, caution = false;
  if (!planner) { unknown = true; reasons.push({ source: 'route', lvl: 'unknown', msg: 'No route evaluated' }); }
  else {
    for (const i of planner.issues || []) reasons.push({ source: 'terrain-resources', lvl: i.lvl, msg: i.msg });
    if (planner.lvl === 'nogo') nogo = true;
    else if (planner.lvl === 'caution') caution = true;
    else if (planner.lvl !== 'go') { unknown = true; reasons.push({ source: 'route', lvl: 'unknown', msg: `Unrecognised planner verdict "${planner.lvl}"` }); }
  }
  if (!radiation) { unknown = true; reasons.push({ source: 'radiation', lvl: 'unknown', msg: 'Radiation exposure not evaluated' }); }
  else {
    const lvl = { ok: 'go', caution: 'caution', exceeded: 'nogo', unknown: 'unknown' }[radiation.status] || 'unknown';
    for (const msg of radiation.reasons || []) reasons.push({ source: 'radiation', lvl, msg });
    if (lvl === 'nogo') nogo = true;
    else if (lvl === 'caution') caution = true;
    else if (lvl === 'unknown') unknown = true;
  }
  for (const r of extra.required || []) {
    if (r.value === null || r.value === undefined || (typeof r.value === 'number' && !Number.isFinite(r.value))) {
      unknown = true;
      reasons.push({ source: 'model', lvl: 'unknown', msg: `${r.name}: unavailable` });
    }
  }
  const status = nogo ? STATUS.NOGO : unknown ? STATUS.UNKNOWN : caution ? STATUS.CAUTION : STATUS.READY;
  return { status, reasons, original: planner ? { lvl: planner.lvl } : null };
}

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CLASS = { READY: 'go', CAUTION: 'caution', 'NO-GO': 'nogo', UNKNOWN: 'unknown' };

export function unifiedHTML(u) {
  const list = u.reasons.length ? `<ul>${u.reasons.map((r) => `<li class="r-${esc(r.lvl)}"><span class="src">${esc(r.source)}</span> ${esc(r.msg)}</li>`).join('')}</ul>` : '<p>All configured training limits met.</p>';
  return `<div class="unified ${CLASS[u.status]}" data-unified="${esc(u.status)}" role="status" aria-live="polite">
    <div class="unified-h">UNIFIED READINESS <b>${esc(u.status)}</b></div>${list}
    <div class="assump">Training rules, not operational safety advice. The terrain/resource verdict above is unchanged; radiation is shown as a separate constraint.</div></div>`;
}
