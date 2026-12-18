// MISSION OPS: route comparison, mission dashboard (local + workspace), subscription
// dashboard, lunar terrain planner and the printable report, in the shared #modal.
import { createSnapshot, parseSnapshot } from '../lib/missionSnapshot.js';
import { LocalMissionRepository, ConflictError } from '../workspace/missionRepository.js';
import { PLANS, FEATURES, planOf, hasFeature, missionQuotaLeft } from '../workspace/entitlements.js';
import { can } from '../workspace/permissions.js';
import { backendConfigured, getBackend } from '../lib/backend.js';
import { missionReportHTML } from '../journal/missionReport.js';
import { EVA_DEFAULTS } from '../terrain/eva.js';
import { fmtDur } from '../lib/geo.js';
import { fmtUGy } from '../lib/radiation.js';
import { LunarPlanner } from './lunarPlanner.js';

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PREVIEW_KEY = 'aeroatlas-preview-plan';
const MODES = [
  { id: 'energy', label: 'Least energy (O₂-optimal)' },
  { id: 'distance', label: 'Shortest distance' },
  { id: 'gentle', label: 'Gentlest slopes' },
];
const TABS = [['compare', 'COMPARE'], ['missions', 'MISSIONS'], ['workspace', 'WORKSPACE'], ['plan', 'PLAN & USAGE'], ['moon', 'MOON'], ['report', 'REPORT']];
const MARS_ATTRIBUTION = ['MRO HiRISE 1 m DTM / 25 cm orthomosaic, Mars 2020 TRN products (USGS)', 'MRO CTX DEM and orthomosaic (JPL)', 'Mars Odyssey THEMIS night-IR (USGS)'];

export class MissionOps {
  constructor(app) {
    this.app = app;
    this.local = new LocalMissionRepository();
    this.tab = 'compare';
    this.opened = null; // { repo:'local'|'cloud', id, revision, canEdit }
    this.candidates = [];
    this.cloud = { backend: null, user: null, memberships: [], workspaceId: null, missions: null, error: null };
    this.lunar = new LunarPlanner(app, this);
    try { this.previewPlan = localStorage.getItem(PREVIEW_KEY) || 'pro'; } catch { this.previewPlan = 'pro'; }
  }

  // --------------------------------------------------------------- entitlement
  get membership() { return this.cloud.memberships.find((m) => m.id === this.cloud.workspaceId) || null; }
  /** Server-managed plan when signed in to a workspace; otherwise a local, clearly labelled preview. */
  get plan() {
    const sub = this.membership?.subscription;
    if (this.cloud.user) return sub && ['active', 'trialing'].includes(sub.status) ? sub.plan : 'explorer';
    return this.previewPlan;
  }
  entitled(feature) { return hasFeature(this.plan, feature); }
  locked(feature) {
    return `<div class="ops-locked">🔒 ${esc(FEATURES[feature])} needs the ${hasFeature('pro', feature) ? 'Pro' : 'Institutional'} plan. Current: <b>${esc(planOf(this.plan).name)}</b>. See PLAN &amp; USAGE.</div>`;
  }

  // --------------------------------------------------------------- shell
  open(tab = this.tab) {
    this.app.keys.clear();
    this.app.director?.interrupt();
    this.tab = tab;
    const modal = $('modal');
    modal.classList.remove('weather-modal');
    modal.classList.add('ops-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.hidden = false;
    this.render();
  }

  render() {
    if (this.tab !== 'moon') this.lunar.detach();
    const body = $('modal-body');
    body.innerHTML = `<h2>MISSION OPS</h2>
      <p class="ops-mode">${this.cloud.user ? `Signed in · workspace <b>${esc(this.membership?.name || '—')}</b> · role ${esc(this.membership?.role || '—')}` : 'Guest · local demonstration (this browser only)'} · plan <b>${esc(planOf(this.plan).name)}</b>${this.cloud.user ? '' : ' (local preview)'}</p>
      <div class="ops-tabs" role="tablist">${TABS.map(([id, label]) => `<button role="tab" aria-selected="${id === this.tab}" class="${id === this.tab ? 'on' : ''}" data-tab="${id}">${label}</button>`).join('')}</div>
      <div id="ops-panel" role="tabpanel"></div>`;
    body.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { this.tab = b.dataset.tab; this.render(); }; });
    const panel = $('ops-panel');
    ({ compare: () => this.renderCompare(panel), missions: () => this.renderMissions(panel), workspace: () => this.renderWorkspace(panel),
      plan: () => this.renderPlan(panel), moon: () => this.renderMoon(panel), report: () => this.renderReport(panel) })[this.tab]();
    this.app.hud?.updateAccount?.(this);
  }

  status(msg, bad = false) {
    const el = $('ops-status');
    if (el) { el.textContent = msg; el.classList.toggle('bad', bad); }
  }

  // --------------------------------------------------------------- comparison
  computeCandidates() {
    const pl = this.app.planner;
    if (!pl.waypoints || pl.waypoints.length < 2) return [];
    return MODES.map((m) => {
      const r = pl.solve({ ...pl.params, costMode: m.id });
      if (r.failed) return { mode: m.id, label: m.label, failed: true, originalVerdict: 'nogo', unified: 'NO-GO' };
      const b = r.budget;
      return {
        mode: m.id, label: m.label, distanceM: b.distance, durationS: b.totalT, o2UsedKg: b.o2, o2RemainingKg: b.remaining,
        reserveKg: b.reserveKg, energyKJ: (b.o2 / 1.429e-3) * 20.1, maxSlopeDeg: Math.max(b.maxSlope, b.fineMax || 0),
        doseUGy: r.radiation?.doseUGy ?? null, radiationStatus: r.radiation?.status ?? 'unknown',
        originalVerdict: r.verdict.lvl, unified: r.unified?.status ?? 'UNKNOWN', reasons: r.unified?.reasons.map((x) => x.msg) ?? [],
      };
    });
  }

  renderCompare(panel) {
    if (!this.entitled('comparison')) { panel.innerHTML = this.locked('comparison'); return; }
    const pl = this.app.planner;
    this.candidates = this.computeCandidates();
    if (!this.candidates.length) { panel.innerHTML = '<p>Add at least two stops in the Marswalk planner to compare routes.</p>'; return; }
    const cur = pl.params.costMode || 'energy';
    const v = (x, f) => (x === null || x === undefined ? '<span class="muted">unknown</span>' : f(x));
    const rows = [
      ['Distance', (c) => v(c.distanceM, (x) => `${(x / 1000).toFixed(2)} km`)],
      ['Duration (travel + stops + return)', (c) => v(c.durationS, fmtDur)],
      ['O₂ used', (c) => v(c.o2UsedKg, (x) => `${x.toFixed(2)} kg`)],
      ['O₂ left at airlock (reserve)', (c) => v(c.o2RemainingKg, (x) => `${x.toFixed(2)} kg (${c.reserveKg.toFixed(2)})`)],
      ['Metabolic energy', (c) => v(c.energyKJ, (x) => `${Math.round(x).toLocaleString('en-US')} kJ`)],
      ['Max slope', (c) => v(c.maxSlopeDeg, (x) => `${x.toFixed(0)}°`)],
      ['Radiation (Solar Shield)', (c) => v(c.doseUGy, fmtUGy)],
      ['Terrain / resource verdict', (c) => `<span class="vd ${c.originalVerdict}">${esc(c.originalVerdict.toUpperCase())}</span>`],
      ['Unified readiness', (c) => `<b class="vd u-${esc(c.unified)}">${esc(c.unified)}</b>`],
    ];
    panel.innerHTML = `<p>Same stops, vehicle mode, assumptions, scenario (${esc(this.app.solarShield?.scenario?.name || 'none')}) and model version for every candidate. Change the scenario or assumptions in the planner and reopen to recalculate.</p>
      <table class="ops-table"><tr><th></th>${this.candidates.map((c) => `<th>${esc(c.label)}${c.mode === cur ? ' <span class="tag">SHOWN</span>' : ''}</th>`).join('')}</tr>
      ${rows.map(([k, f]) => `<tr><td>${k}</td>${this.candidates.map((c) => `<td>${c.failed ? '<span class="vd nogo">NO ROUTE</span>' : f(c)}</td>`).join('')}</tr>`).join('')}
      <tr><td></td>${this.candidates.map((c) => `<td>${c.failed ? '' : `<button class="btn small ${c.mode === cur ? 'primary' : ''}" data-use="${c.mode}">SHOW ON MAP</button>`}</td>`).join('')}</tr></table>
      <p class="muted">No candidate is labelled safe by default: hard failures (O₂ reserve, suit rating, slope limit, radiation budget) are never averaged away. Training rules, not operational advice.</p>`;
    panel.querySelectorAll('[data-use]').forEach((b) => { b.onclick = () => { pl.params.costMode = b.dataset.use; pl.userEdit = true; pl.compute(); this.render(); }; });
  }

  // --------------------------------------------------------------- snapshots
  snapshotFromPlanner(title) {
    const pl = this.app.planner, r = pl.result;
    const u = r && !r.failed ? r.unified : null;
    const candidates = (this.candidates.length ? this.candidates : []).map(({ reasons, ...c }) => c);
    return createSnapshot({
      title, body: 'mars', regionId: 'jezero-marswalk', terrainVersion: typeof __DATA_V__ !== 'undefined' ? __DATA_V__ : null,
      waypoints: pl.waypoints.map((w) => ({ name: w.name, x: w.x, z: w.z, poiId: w.poi?.id })),
      returnToStart: pl.returnToStart, assumptions: { ...pl.params }, radiationScenario: this.app.solarShield?.describe() ?? null,
      routeCandidates: candidates.slice(0, 6),
      verdict: u ? { status: u.status, reasons: u.reasons.map((x) => x.msg) } : { status: r?.failed ? 'NO-GO' : 'UNKNOWN', reasons: r?.failed ? ['No route within the slope limit'] : [] },
    });
  }

  loadSnapshot(s) {
    if (s.body === 'moon') { this.lunar.pending = s; this.tab = 'moon'; this.render(); return; }
    const pl = this.app.planner;
    pl.stopSim();
    pl.params = { ...EVA_DEFAULTS, ...s.assumptions };
    pl.returnToStart = s.returnToStart !== false;
    pl.waypoints = s.waypoints.map((w) => {
      const poi = w.poiId ? pl.pois.find((p) => p.id === w.poiId) : null;
      return poi ? { name: poi.name, x: w.x, z: w.z, poi } : { name: w.name, x: w.x, z: w.z };
    });
    this.app.solarShield?.restore(s.radiationScenario);
    pl.userEdit = true;
    pl.compute();
  }

  // --------------------------------------------------------------- missions (local + cloud)
  async renderMissions(panel) {
    const savedOk = this.entitled('savedMissions');
    const list = await this.local.list({ includeArchived: true }).catch(() => []);
    const active = list.filter((m) => !m.archived);
    const left = missionQuotaLeft(this.plan, active.length);
    const pl = this.app.planner;
    panel.innerHTML = `<p>Planned missions are saved in <b>this browser</b> until you explicitly upload one to a workspace. A saved plan is not a completed mission: recorded EVA Journal tracks stay separate.</p>
      <div class="ops-row"><input id="ops-title" maxlength="120" placeholder="Mission title" value="${esc(this.openedTitle || 'Jezero training mission')}" aria-label="Mission title">
        <button class="btn small primary" id="ops-save-new" ${pl.waypoints.length < 2 || left <= 0 ? 'disabled' : ''}>SAVE AS NEW</button>
        ${this.opened?.repo === 'local' ? '<button class="btn small" id="ops-save-upd">SAVE CHANGES</button>' : ''}
        <button class="btn small" id="ops-export" ${pl.waypoints.length < 2 ? 'disabled' : ''}>EXPORT JSON</button>
        <label class="btn small ops-file">IMPORT JSON<input type="file" id="ops-import" accept="application/json,.json" hidden></label></div>
      <div id="ops-status" class="ops-status" role="status" aria-live="polite">${savedOk ? `${left} local save${left === 1 ? '' : 's'} left on the ${esc(planOf(this.plan).name)} plan` : `Explorer: up to ${planOf('explorer').limits.savedMissions} saved missions`}</div>
      <table class="ops-table"><tr><th>Title</th><th>Body</th><th>Verdict</th><th>Updated</th><th></th></tr>
        ${list.map((m) => `<tr class="${m.archived ? 'archived' : ''}"><td>${esc(m.title)}${m.archived ? ' <span class="tag">ARCHIVED</span>' : ''}</td><td>${esc(m.body)}</td><td>${esc(m.status)}</td><td>${esc(m.updatedAt.slice(0, 16).replace('T', ' '))}</td>
        <td class="ops-actions"><button class="btn small" data-open="${m.id}">OPEN</button><button class="btn small" data-dup="${m.id}">DUPLICATE</button><button class="btn small" data-arch="${m.id}" data-v="${m.archived ? 0 : 1}">${m.archived ? 'RESTORE' : 'ARCHIVE'}</button>
        ${this.cloud.user && can(this.membership?.role, 'create') ? `<button class="btn small" data-up="${m.id}">UPLOAD TO WORKSPACE</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No saved missions yet.</td></tr>'}</table>`;
    const title = () => $('ops-title').value.trim() || 'Untitled mission';
    const guard = async (fn) => { try { await fn(); } catch (e) { this.status(e.message, true); } };
    $('ops-save-new').onclick = () => guard(async () => {
      const res = await this.local.save(this.snapshotFromPlanner(title()));
      this.opened = { repo: 'local', id: res.id, revision: res.revision }; this.openedTitle = title();
      this.render(); this.status('Saved locally.');
    });
    if ($('ops-save-upd')) $('ops-save-upd').onclick = () => guard(async () => {
      const res = await this.local.save(this.snapshotFromPlanner(title()), { id: this.opened.id, revision: this.opened.revision });
      this.opened.revision = res.revision; this.openedTitle = title(); this.render(); this.status('Changes saved.');
    });
    $('ops-export').onclick = () => {
      const blob = new Blob([JSON.stringify(this.snapshotFromPlanner(title()), null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${title().replace(/[^\w-]+/g, '_')}.aeroatlas.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    $('ops-import').onchange = (e) => guard(async () => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 256 * 1024) throw Error('File is larger than the 256 KB snapshot limit');
      const s = parseSnapshot(await f.text());
      this.opened = null; this.openedTitle = s.title; this.loadSnapshot(s); this.status(`Imported "${s.title}".`);
    });
    panel.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => guard(async () => {
      const row = await this.local.get(b.dataset.open);
      this.opened = { repo: 'local', id: row.id, revision: row.revision }; this.openedTitle = row.snapshot.title;
      this.loadSnapshot(row.snapshot); this.status(`Opened "${row.snapshot.title}".`);
    }); });
    panel.querySelectorAll('[data-dup]').forEach((b) => { b.onclick = () => guard(async () => { await this.local.duplicate(b.dataset.dup); this.render(); }); });
    panel.querySelectorAll('[data-arch]').forEach((b) => { b.onclick = () => guard(async () => { await this.local.archive(b.dataset.arch, b.dataset.v === '1'); this.render(); }); });
    panel.querySelectorAll('[data-up]').forEach((b) => { b.onclick = () => guard(async () => {
      const row = await this.local.get(b.dataset.up);
      await this.cloud.backend.missions(this.cloud.workspaceId).save(row.snapshot);
      this.status(`Uploaded "${row.snapshot.title}" to ${this.membership.name}.`);
    }); });
  }

  // --------------------------------------------------------------- workspace
  async renderWorkspace(panel) {
    if (!backendConfigured()) {
      panel.innerHTML = `<p><b>Cloud workspace not configured in this build.</b> This is a local demonstration only: nothing is shared between browsers.</p>
        <p>To enable it, create a free Firebase project, deploy <code>firebase/firestore.rules</code>, seed the demo with <code>firebase/seed-demo.mjs</code>, and build with the <code>VITE_FIREBASE_*</code> values set (see <code>firebase/README.md</code>). Supabase is supported as an alternative (<code>supabase/README.md</code>).</p>`;
      return;
    }
    const c = this.cloud;
    if (!c.backend) {
      try { c.backend = await getBackend(); } catch (e) { panel.innerHTML = `<p class="bad">Cloud backend failed to load: ${esc(e.message)}. Local saves still work.</p>`; return; }
    }
    if (!c.user) {
      c.user = c.backend.currentUser();
      if (c.user) await this.loadCloud();
    }
    if (!c.user && c.backend.redirects) {
      panel.innerHTML = `<form id="ops-login" class="ops-login"><p>Sign in to your school's workspace with <b>SSOJet</b>.</p>
        <input type="email" id="ops-email" autocomplete="username" placeholder="School email (optional)" aria-label="School email">
        <button class="btn small primary" type="submit">SIGN IN / SIGN UP</button>
        <p class="muted">A school email takes you straight to your school's own sign-in (single sign-on). New here? Create your account on the next page. Exploring stays free without an account.</p></form><div id="ops-status" class="ops-status" role="status" aria-live="polite"></div>`;
      $('ops-login').onsubmit = (e) => { e.preventDefault(); this.status('Opening SSOJet sign-in…'); c.backend.signIn($('ops-email').value); };
      return;
    }
    if (!c.user) {
      panel.innerHTML = `<form id="ops-login" class="ops-login"><p>Sign in to your institution's workspace.</p>
        <input type="email" id="ops-email" autocomplete="username" placeholder="Email" required aria-label="Email">
        <input type="password" id="ops-pass" autocomplete="current-password" placeholder="Password" required aria-label="Password">
        <button class="btn small primary" type="submit">SIGN IN</button></form><div id="ops-status" class="ops-status" role="status" aria-live="polite"></div>`;
      $('ops-login').onsubmit = async (e) => {
        e.preventDefault();
        try { c.user = await c.backend.signIn($('ops-email').value, $('ops-pass').value); } catch (err) { this.status(err.message, true); return; }
        await this.loadCloud(); this.render();
      };
      return;
    }
    if (!c.workspaceId) { panel.innerHTML = `<p>Signed in as ${esc(c.user.email)}, but you are not a member of any workspace yet.</p>${this.signOutBtn()}`; this.bindSignOut(); return; }
    const role = this.membership.role;
    const repo = c.backend.missions(c.workspaceId);
    try { c.missions = await repo.list(); c.error = null; } catch (e) { c.error = e.message; c.missions = []; }
    panel.innerHTML = `<div class="ops-row"><label>Workspace <select id="ops-ws">${c.memberships.map((m) => `<option value="${m.id}" ${m.id === c.workspaceId ? 'selected' : ''}>${esc(m.name)} (${esc(m.role)})</option>`).join('')}</select></label>
        ${can(role, 'create') ? '<button class="btn small primary" id="ops-ws-save">SAVE CURRENT PLAN HERE</button>' : '<span class="muted">Viewer: read only</span>'}
        ${this.opened?.repo === 'cloud' && this.opened.canEdit ? '<button class="btn small" id="ops-ws-upd">SAVE CHANGES</button>' : ''}${this.signOutBtn()}</div>
      <div id="ops-status" class="ops-status ${c.error ? 'bad' : ''}" role="status" aria-live="polite">${esc(c.error || `Signed in as ${c.user.name && c.user.name !== c.user.email ? `${c.user.name} (${c.user.email})` : c.user.email} · ${role}`)}</div>
      <table class="ops-table"><tr><th>Title</th><th>Body</th><th>Verdict</th><th>Updated</th><th></th></tr>
      ${c.missions.map((m) => `<tr><td>${esc(m.title)}${m.createdBy === c.user.id ? ' <span class="tag">YOURS</span>' : ''}</td><td>${esc(m.body)}</td><td>${esc(m.status)}</td><td>${esc(String(m.updatedAt).slice(0, 16).replace('T', ' '))}</td>
        <td class="ops-actions"><button class="btn small" data-copen="${m.id}">OPEN</button>${can(role, 'create') ? `<button class="btn small" data-cdup="${m.id}">DUPLICATE</button>` : ''}${can(role, 'archive', { ownsMission: m.createdBy === c.user.id }) ? `<button class="btn small" data-carch="${m.id}">ARCHIVE</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No shared missions yet.</td></tr>'}</table>
      <p class="muted">${c.backend.name === 'ssojet' ? 'Signed in with SSOJet. The server checks your role on every request; hidden buttons are only a convenience.' : 'Access is enforced by row-level security in the database; hidden buttons are only a convenience.'}</p>
      ${c.backend.members && can(role, 'manageTraining') ? '<div id="ops-members"></div>' : ''}`;
    this.bindSignOut();
    if ($('ops-members')) this.renderMembers($('ops-members'), role);
    const guard = async (fn) => { try { await fn(); } catch (e) { this.status(e instanceof ConflictError ? e.message : e.message, true); } };
    $('ops-ws').onchange = (e) => { c.workspaceId = e.target.value; this.opened = null; this.render(); };
    if ($('ops-ws-save')) $('ops-ws-save').onclick = () => guard(async () => {
      const title = prompt('Mission title', this.openedTitle || 'Jezero training mission'); if (!title) return;
      const res = await repo.save(this.snapshotFromPlanner(title));
      this.opened = { repo: 'cloud', id: res.id, revision: res.revision, canEdit: true }; this.openedTitle = title; this.render();
    });
    if ($('ops-ws-upd')) $('ops-ws-upd').onclick = () => guard(async () => {
      const res = await repo.save(this.snapshotFromPlanner(this.openedTitle), { id: this.opened.id, revision: this.opened.revision });
      this.opened.revision = res.revision; this.render();
    });
    panel.querySelectorAll('[data-copen]').forEach((b) => { b.onclick = () => guard(async () => {
      const row = await repo.get(b.dataset.copen);
      if (!row) throw Error('Not found or not permitted');
      this.opened = { repo: 'cloud', id: row.id, revision: row.revision, canEdit: can(role, 'edit', { ownsMission: row.createdBy === c.user.id }) };
      this.openedTitle = row.snapshot.title; this.loadSnapshot(row.snapshot); this.render(); this.status(`Opened "${row.snapshot.title}" (revision ${row.revision}).`);
    }); });
    panel.querySelectorAll('[data-cdup]').forEach((b) => { b.onclick = () => guard(async () => { await repo.duplicate(b.dataset.cdup); this.render(); }); });
    panel.querySelectorAll('[data-carch]').forEach((b) => { b.onclick = () => guard(async () => { await repo.archive(b.dataset.carch); this.render(); }); });
  }

  /** Owners and instructors see who is in the school; owners can invite. Both are checked again by the server. */
  async renderMembers(box, role) {
    const c = this.cloud;
    box.innerHTML = '<h3>MEMBERS</h3><p class="muted">Loading members from SSOJet…</p>';
    let rows;
    try { rows = await c.backend.members(c.workspaceId); } catch (e) { box.innerHTML = `<h3>MEMBERS</h3><p class="muted">${esc(e.message)}</p>`; return; }
    box.innerHTML = `<h3>MEMBERS</h3><table class="ops-table"><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr>
      ${rows.map((m) => `<tr><td>${esc(m.name || '—')}</td><td>${esc(m.email || '—')}</td><td>${esc(m.role)}</td><td>${esc(m.status)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No members yet.</td></tr>'}</table>
      ${can(role, 'manageMembers') ? `<form id="ops-invite" class="ops-row"><input type="email" id="ops-inv-email" placeholder="Invite by email" required aria-label="Email to invite">
        <select id="ops-inv-role" aria-label="Role"><option value="member">Student (member)</option><option value="instructor">Teacher (instructor)</option><option value="viewer">Viewer</option></select>
        <button class="btn small primary" type="submit">INVITE</button></form>` : '<p class="muted">Only the workspace owner can invite people.</p>'}`;
    if ($('ops-invite')) $('ops-invite').onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await c.backend.invite(c.workspaceId, $('ops-inv-email').value, $('ops-inv-role').value);
        this.status(r.emailSent ? `Invitation emailed to ${r.email} as ${r.role}.` : `Invitation created for ${r.email}; SSOJet did not send the email.`);
        $('ops-inv-email').value = '';
      } catch (err) { this.status(err.message, true); }
    };
  }

  /** At start-up with SSOJet: pick up the session the sign-in redirect left, so plans and roles apply app-wide. */
  async initCloud() {
    const c = this.cloud;
    this.ssojet = true; // show the account chip even if the server is unreachable: clicking it explains why
    try {
      c.backend ||= await getBackend();
      c.user = c.backend?.currentUser() || null;
      if (c.user) await this.loadCloud();
    } catch (e) { c.error = e.message; }
    this.app.hud?.updateAccount?.(this);
  }

  async loadCloud() {
    const c = this.cloud;
    c.memberships = await c.backend.memberships().catch((e) => { c.error = e.message; return []; });
    c.workspaceId = c.memberships[0]?.id || null;
  }
  signOutBtn() { return '<button class="btn small" id="ops-signout">SIGN OUT</button>'; }
  bindSignOut() {
    $('ops-signout').onclick = async () => {
      await this.cloud.backend.signOut();
      // drop every cached private row
      Object.assign(this.cloud, { user: null, memberships: [], workspaceId: null, missions: null, error: null });
      if (this.opened?.repo === 'cloud') this.opened = null;
      this.render();
    };
  }

  // --------------------------------------------------------------- subscription dashboard
  async renderPlan(panel) {
    const cur = planOf(this.plan);
    const sub = this.membership?.subscription;
    const used = this.cloud.user ? (this.cloud.missions?.length ?? null) : (await this.local.list().catch(() => [])).length;
    panel.innerHTML = `<div class="ops-plan-badge"><b>${esc(cur.name)}</b> <span class="tag demo">DEMO — NO PAYMENT COLLECTED</span></div>
      ${this.cloud.user
        ? `<div class="kv"><span class="k">Source</span><span class="v">server-managed workspace record (${esc(this.cloud.backend?.label || '')})</span>
           <span class="k">Status</span><span class="v">${esc(sub?.status || 'none (Explorer)')}</span>
           ${sub?.periodEnd ? `<span class="k">Renews / ends</span><span class="v">${esc(String(sub.periodEnd).slice(0, 10))}</span>` : ''}
           <span class="k">Seats (pilot hypothesis)</span><span class="v">${esc(sub?.seats ?? '—')}</span></div>`
        : `<div class="ctl"><label for="ops-preview">Local preview plan</label><select id="ops-preview">${Object.values(PLANS).map((p) => `<option value="${p.id}" ${p.id === this.previewPlan ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
           <p class="muted">Guest mode: this preview only changes what this browser shows. It is not an entitlement; signed-in plans come from the server and cannot be changed from the browser.</p>`}
      <div class="kv"><span class="k">Saved missions</span><span class="v">${used === null ? 'unknown' : used} / ${cur.limits.savedMissions}</span></div>
      <h3>ENTITLEMENTS</h3>
      <table class="ops-table"><tr><th>Feature</th>${Object.values(PLANS).map((p) => `<th>${esc(p.name)}<br><small>${esc(p.price)}${p.period ? ` / ${p.period}` : ''}</small></th>`).join('')}</tr>
        ${Object.entries(FEATURES).map(([k, label]) => `<tr><td>${esc(label)}</td>${Object.values(PLANS).map((p) => `<td class="${p.id === cur.id ? 'cur' : ''}">${p.features.includes(k) ? '✔' : '—'}</td>`).join('')}</tr>`).join('')}</table>
      <p class="muted">Prices are unvalidated hypotheses for the pilot programme, not actual revenue or customer commitments. Seat and usage limits are pilot hypotheses.</p>
      <button class="btn small" id="ops-upgrade">UPGRADE ENQUIRY</button><div id="ops-status" class="ops-status" role="status" aria-live="polite"></div>`;
    if ($('ops-preview')) $('ops-preview').onchange = (e) => {
      this.previewPlan = e.target.value;
      try { localStorage.setItem(PREVIEW_KEY, this.previewPlan); } catch { /* ignore */ }
      this.render();
      this.app.hud.renderPlanner(this.app.planner);
    };
    $('ops-upgrade').onclick = () => this.status('Pilot enquiry: ask the AeroAtlas team for an institutional pilot. No checkout exists and no card details are collected.');
  }

  // --------------------------------------------------------------- moon
  renderMoon(panel) {
    if (!this.entitled('moon')) { panel.innerHTML = this.locked('moon'); return; }
    this.lunar.render(panel);
  }

  // --------------------------------------------------------------- report
  renderReport(panel) {
    if (!this.entitled('reports')) { panel.innerHTML = this.locked('reports'); return; }
    panel.innerHTML = `<p>Print-friendly plan report: title, body/region, plan-vs-actual note, route comparison, assumptions, resource budget, radiation source type and uncertainty, decision reasons, emergency-training decisions, date, model version, attribution and a non-operational disclaimer. Use the browser's <b>Save as PDF</b>.</p>
      <div class="ops-row"><input id="ops-rtitle" maxlength="120" value="${esc(this.openedTitle || 'Jezero training mission')}" aria-label="Report title">
      <button class="btn small primary" id="ops-print">OPEN PRINTABLE REPORT</button></div><div id="ops-status" class="ops-status" role="status" aria-live="polite"></div>`;
    $('ops-print').onclick = () => {
      if (!this.candidates.length) this.candidates = this.computeCandidates();
      const snap = this.snapshotFromPlanner($('ops-rtitle').value.trim() || 'Untitled mission');
      const html = missionReportHTML(snap, { trainingLog: this.app.solarShield?.trainingLog || [], attribution: MARS_ATTRIBUTION });
      const w = window.open('', '_blank');
      if (!w) { this.status('Pop-up blocked: allow pop-ups for this site to open the report.', true); return; }
      w.document.open(); w.document.write(html); w.document.close();
    };
  }
}
