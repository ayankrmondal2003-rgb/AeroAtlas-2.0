// Moon tab: plan a terrain-aware route on one LOLA-derived south-polar patch.
// 2D (elevation-shaded) view so the Mars Three.js scene is never touched. Oxygen is
// on the Moon uses the educational Marswalk model scaled to lunar gravity; it needs a walking speed.
import { url } from '../core/assets.js';
import { heightPNG } from '../core/assets.js';
import { decodeHeights, buildLunarGrid, planLunarRoute } from '../environments/lunarRoute.js';
import { validateLunarManifest, MOON } from '../environments/moon.js';
import { switchEnvironment } from '../environments/registry.js';
import { evaluateRadiation, fmtUGy } from '../lib/radiation.js';
import { unifiedReadiness, unifiedHTML } from '../lib/unifiedReadiness.js';
import { scenariosFor, scenarioById } from '../data/radiationScenarios.js';
import { createSnapshot } from '../lib/missionSnapshot.js';
import { fmtDur } from '../lib/geo.js';
import { suggestedStops, applyRover, ROVER_MS, MOON_WALK_MS, lunarO2, moonPlannerVerdict } from '../environments/lunarRoute.js';
import { EVA_DEFAULTS } from '../terrain/eva.js';

export { suggestedStops, applyRover, ROVER_MS };

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class LunarPlanner {
  constructor(app, ops) {
    this.app = app;
    this.ops = ops;
    this.index = null;
    this.region = null; // { manifest, g, shade }
    this.state = switchEnvironment(null, 'moon');
    this.stops = [];
    this.opts = { costMode: 'gentle', maxSlope: 15, returnToStart: true, speedMs: MOON_WALK_MS, stopMin: 20, rover: false, o2CapKg: EVA_DEFAULTS.o2CapKg, kitKg: 0 };
    this.scenarioId = scenariosFor('moon')[0]?.id ?? null;
    this.pending = null;
  }

  async render(panel) {
    panel.innerHTML = '<p class="muted">Loading lunar region index…</p>';
    if (!this.index) {
      try { const r = await fetch(url('moon/index.json')); this.index = r.ok ? (await r.json()).regions || [] : []; } catch { this.index = []; }
    }
    if (!this.index.length) {
      panel.innerHTML = `<p><b>No lunar terrain installed in this build.</b> AeroAtlas does not fabricate NASA terrain: the Moon planner needs one real LOLA DEM crop.</p>
        <ol><li>Download a south-polar LOLA DEM GeoTIFF (e.g. 20 m/px from NASA GSFC PGDA product 90, or the PDS LOLA archive) and check its attribution.</li>
        <li>Run <code>python scripts/build_lunar_data.py --dem &lt;file.tif&gt; --region-id &lt;id&gt; --name "&lt;name&gt;" --center-x … --center-y … --size-km 12 --source-url … --product-id … --attribution …</code></li>
        <li>Rebuild the app. The region appears here.</li></ol>
        <p class="muted">Environment differences: gravity ${MOON.gravity} m/s² (Mars 3.71); ${esc(MOON.atmosphere.toLowerCase())}; ${esc(MOON.weather.source)}; ${esc(MOON.oxygenModel.note)}.</p>`;
      return;
    }
    const want = this.wantRegion && this.index.find((r) => r.id === this.wantRegion);
    if (!this.region || (want && this.region.manifest.regionId !== want.id)) {
      try { await this.loadRegion(want || this.index[0]); } catch (e) { panel.innerHTML = `<p class="bad">Could not load lunar region: ${esc(e.message)}</p>`; return; }
    }
    if (this.pending) { this.applySnapshot(this.pending); this.pending = null; }
    const m = this.region.manifest;
    panel.innerHTML = `<div class="moon-wrap">
      <div><canvas id="moon-cv" width="${m.width}" height="${m.height}" aria-label="Elevation-shaded relief of ${esc(m.name)}. Click to add a stop."></canvas>
        <div class="muted">Elevation-shaded relief from ${esc(m.source.productId)} · ${esc(m.source.attribution)} · ${m.cellSizeM.toFixed(1)} m cells (native ${(+m.nativeCellSizeM).toFixed(1)} m) · ${(m.width * m.cellSizeM / 1000).toFixed(1)} km across. Not imagery.</div></div>
      <div class="moon-side">
        <div class="sec-h">${esc(m.name)} <span class="tag">MOON · ${MOON.gravity} m/s²</span></div>
        ${this.index.length > 1 ? `<div class="ctl"><label for="mn-region">Site</label><select id="mn-region">${this.index.map((r) => `<option value="${esc(r.id)}" ${r.id === m.regionId ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>` : ''}
        <div class="ctl"><label for="mn-mode">Route</label><select id="mn-mode"><option value="gentle" ${this.opts.costMode === 'gentle' ? 'selected' : ''}>Gentlest slopes</option><option value="distance" ${this.opts.costMode === 'distance' ? 'selected' : ''}>Shortest distance</option></select></div>
        <div class="ctl"><label>Max slope</label><output>${this.opts.maxSlope}°</output><input type="range" id="mn-slope" min="5" max="30" step="1" value="${this.opts.maxSlope}"></div>
        <div class="ctl"><label for="mn-speed">Provisional traverse speed (m/s)</label><input type="number" id="mn-speed" min="0.1" max="3" step="0.1" placeholder="unknown" value="${this.opts.speedMs ?? ''}"></div>
        <div class="ctl"><label for="mn-scn">Radiation scenario</label><select id="mn-scn">${scenariosFor('moon').map((s) => `<option value="${s.id}" ${s.id === this.scenarioId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
        <label class="ss-train"><input type="checkbox" id="mn-ret" ${this.opts.returnToStart ? 'checked' : ''}> Return to start (fictional shelter)</label>
        <div class="btn-row"><button class="btn small" id="mn-clear">CLEAR STOPS</button><button class="btn small primary" id="mn-save" ${this.stops.length < 2 ? 'disabled' : ''}>SAVE PLAN</button></div>
        <div id="mn-out"></div>
      </div></div>`;
    this.panel = panel;
    this.canvas = $('moon-cv');
    this.canvas.onclick = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const col = Math.floor(((e.clientX - r.left) / r.width) * m.width), row = Math.floor(((e.clientY - r.top) / r.height) * m.height);
      this.stops.push({ col, row, name: this.stops.length ? `Stop ${this.stops.length}` : 'Shelter (fictional)' });
      this.update();
    };
    if ($('mn-region')) $('mn-region').onchange = (e) => { this.wantRegion = e.target.value; this.render(panel); };
    $('mn-mode').onchange = (e) => { this.opts.costMode = e.target.value; this.update(); };
    $('mn-slope').oninput = (e) => { e.target.previousElementSibling.textContent = `${e.target.value}°`; };
    $('mn-slope').onchange = (e) => { this.opts.maxSlope = +e.target.value; this.update(); };
    $('mn-speed').onchange = (e) => { const v = parseFloat(e.target.value); this.opts.speedMs = Number.isFinite(v) && v > 0 ? v : null; this.update(); };
    $('mn-scn').onchange = (e) => { this.scenarioId = e.target.value; this.update(); };
    $('mn-ret').onchange = (e) => { this.opts.returnToStart = e.target.checked; this.update(); };
    $('mn-clear').onclick = () => { this.stops = []; this.update(); };
    $('mn-save').onclick = async () => {
      const title = prompt('Mission title', `${m.name} training traverse`); if (!title) return;
      try { await this.ops.local.save(this.snapshot(title)); this.app.hud.toast('LUNAR PLAN SAVED LOCALLY'); } catch (e) { this.app.hud.toast(e.message.toUpperCase(), 4000); }
    };
    this.update();
  }

  async loadRegion(entry) {
    const manifest = await fetch(url(entry.manifest)).then((r) => r.json());
    const errs = validateLunarManifest(manifest);
    if (errs.length) throw Error(errs.join('; '));
    const dir = entry.manifest.replace(/terrain\.json$/, '');
    const raw = await heightPNG(url(dir + manifest.heightmap));
    if (raw.length !== manifest.width * manifest.height) throw Error('heightmap size does not match manifest');
    const g = buildLunarGrid(decodeHeights(raw, manifest), manifest.width, manifest.height, manifest.cellSizeM);
    const shade = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(Error('shade image missing')); im.src = url(dir + manifest.shade); });
    this.state = switchEnvironment(this.state, 'moon', manifest.regionId);
    this.region = { manifest, g, shade };
    this.stops = suggestedStops(manifest); // like Mars's marked route: the site opens with its suggested EVA
  }

  compute() {
    if (!this.region || this.stops.length < 2) return null;
    const r = planLunarRoute(this.region.g, this.stops, this.opts);
    if (r.failed) return { ...r, unified: unifiedReadiness({ lvl: 'nogo', issues: [{ lvl: 'nogo', msg: `No route found for leg ${r.failedLeg + 1}` }] }, null) };
    applyRover(r, this.opts, this.region.g);
    r.o2 = lunarO2(r, this.region.g, this.stops, this.opts); // educational; null without a walking speed
    if (r.o2) r.durationS = r.o2.budget.totalT; // same source of EVA time as the Marswalk
    const segments = r.durationS === null ? null : [{ hours: r.durationS / 3600, shieldingFactor: this.app.solarShield?.shielding ?? 1 }];
    r.radiation = evaluateRadiation({ segments, scenario: scenarioById(this.scenarioId), budgetUGy: this.app.solarShield?.budgetUGy ?? 600, body: 'moon' });
    r.unified = unifiedReadiness(moonPlannerVerdict(r), r.radiation, { required: [{ name: 'Lunar O₂ (educational model, needs a walking speed)', value: r.o2 ? r.o2.budget.o2 : null }] });
    return r;
  }

  update() {
    this.result = this.compute();
    this.draw();
    // mirror the route onto the 3D Moon view of the same site
    const r0 = this.result;
    if (this.region) this.app.moon?.showPlan(this.region.manifest.regionId, this.region.manifest, r0 && !r0.failed ? r0.path : null, this.stops);
    this.app.moon?.planner?.changed();
    const out = $('mn-out');
    if ($('mn-save')) $('mn-save').disabled = this.stops.length < 2;
    if (!out) return;
    const r = this.result;
    if (!r) { out.innerHTML = '<p class="muted">Click the map to place the shelter, then at least one stop.</p>'; return; }
    if (r.failed) { out.innerHTML = unifiedHTML(r.unified); return; }
    out.innerHTML = `<div class="kv">
      <span class="k">Distance</span><span class="v">${(r.distanceM / 1000).toFixed(2)} km</span>
      <span class="k">Climb / descent</span><span class="v">+${r.gainM.toFixed(0)} / −${r.lossM.toFixed(0)} m</span>
      <span class="k">Max slope</span><span class="v">${r.maxSlopeDeg.toFixed(0)}°</span>
      <span class="k">Duration</span><span class="v">${r.durationS === null ? '<span class="sw-off">unknown (set a provisional speed)</span>' : `${fmtDur(r.durationS)} <small>provisional</small>`}</span>
      <span class="k">O₂</span><span class="v">${r.o2 ? `${r.o2.budget.o2.toFixed(2)} of ${this.opts.o2CapKg.toFixed(2)} kg <small>educational</small>` : '<span class="sw-off">unknown: set a walking speed</span>'}</span>
      <span class="k">Radiation</span><span class="v">${fmtUGy(r.radiation.doseUGy)}</span></div>
      ${unifiedHTML(r.unified)}`;
  }

  draw() {
    const cv = this.canvas;
    if (!cv || !this.region) return;
    const ctx = cv.getContext('2d');
    ctx.drawImage(this.region.shade, 0, 0, cv.width, cv.height);
    const r = this.result;
    if (r && !r.failed) {
      ctx.strokeStyle = r.unified.status === 'NO-GO' ? '#ff5a5a' : '#9ddce5';
      ctx.lineWidth = Math.max(2, cv.width / 300);
      ctx.beginPath();
      r.path.forEach(([x, y], i) => (i ? ctx.lineTo(x + 0.5, y + 0.5) : ctx.moveTo(x + 0.5, y + 0.5)));
      ctx.stroke();
    }
    const rad = Math.max(4, cv.width / 110);
    ctx.font = `${Math.round(rad * 2.4)}px JetBrains Mono, monospace`;
    this.stops.forEach((s, i) => {
      ctx.fillStyle = i === 0 ? '#f2c6ae' : '#9ddce5';
      ctx.beginPath(); ctx.arc(s.col + 0.5, s.row + 0.5, rad, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(String(i + 1), s.col + rad * 1.4, s.row - rad);
    });
  }

  /** Stops as km in a local frame centred on the patch (x east, z south), like Mars. */
  snapshot(title) {
    const m = this.region.manifest, kmPerCell = m.cellSizeM / 1000;
    const r = this.result;
    return createSnapshot({
      title, body: 'moon', regionId: m.regionId, terrainVersion: m.files?.['heightmap.png']?.slice(0, 12) ?? null,
      waypoints: this.stops.map((s) => ({ name: s.name, x: (s.col + 0.5 - m.width / 2) * kmPerCell, z: (s.row + 0.5 - m.height / 2) * kmPerCell })),
      returnToStart: this.opts.returnToStart, assumptions: { ...this.opts, oxygenModel: r?.o2 ? 'educational (Pandolf, lunar gravity)' : 'unavailable' },
      radiationScenario: scenarioById(this.scenarioId) ? { ...scenarioById(this.scenarioId), budgetUGy: this.app.solarShield?.budgetUGy ?? 600, shieldingFactor: this.app.solarShield?.shielding ?? 1 } : null,
      routeCandidates: r && !r.failed ? [{ label: this.opts.costMode, distanceM: r.distanceM, durationS: r.durationS, maxSlopeDeg: r.maxSlopeDeg, doseUGy: r.radiation.doseUGy, o2UsedKg: r.o2 ? r.o2.budget.o2 : null, o2RemainingKg: r.o2 ? r.o2.budget.remaining : null, reserveKg: r.o2 ? r.o2.budget.reserveKg : null, originalVerdict: r.terrainVerdict.lvl, unified: r.unified.status }] : [],
      verdict: r ? { status: r.unified.status, reasons: r.unified.reasons.map((x) => x.msg) } : undefined,
    });
  }

  applySnapshot(s) {
    const m = this.region?.manifest;
    if (!m || s.regionId !== m.regionId) { this.app.hud.toast('SAVED LUNAR PLAN IS FOR ANOTHER REGION', 3600); return; }
    const kmPerCell = m.cellSizeM / 1000;
    this.stops = s.waypoints.map((w) => ({ name: w.name, col: Math.round(w.x / kmPerCell + m.width / 2 - 0.5), row: Math.round(w.z / kmPerCell + m.height / 2 - 0.5) }));
    Object.assign(this.opts, { costMode: s.assumptions.costMode || 'gentle', maxSlope: s.assumptions.maxSlope ?? 15, speedMs: s.assumptions.speedMs ?? null, returnToStart: s.returnToStart, rover: !!s.assumptions.rover, o2CapKg: s.assumptions.o2CapKg ?? EVA_DEFAULTS.o2CapKg, kitKg: s.assumptions.kitKg ?? 0 });
    if (s.radiationScenario?.id && scenarioById(s.radiationScenario.id)) this.scenarioId = s.radiationScenario.id;
  }

  /** Leaving the Moon tab: drop canvas references (terrain grid stays cached for re-entry). */
  detach() { if (this.canvas) this.canvas.onclick = null; this.canvas = null; }
}
