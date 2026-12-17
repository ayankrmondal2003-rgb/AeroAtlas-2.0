// Moonwalk planner: the left-panel menu on a lunar site, laid out like the Marswalk planner.
//
// It drives the same LunarPlanner engine as Mission Ops › Moon (LOLA DEM A* routing, radiation
// scenario, unified readiness), so stops, options and saved plans stay in step between the two.
// Differences from Mars are deliberate and shown, not hidden:
// - O₂ / metabolic load: no calibrated lunar model, so it is reported as unavailable.
// - EVA time is only computed once a provisional traverse speed is set; unknown stays unknown.
// - There is no weather and no rover-walkback model on the Moon.
import * as THREE from 'three';
import { fmtNum, fmtDur } from '../lib/geo.js';
import { unifiedHTML } from '../lib/unifiedReadiness.js';
import { fmtUGy } from '../lib/radiation.js';
import { scenariosFor } from '../data/radiationScenarios.js';
import { renderProfile } from '../ui/profile.js';
import { suggestedStops } from '../ui/lunarPlanner.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SIM_SECONDS = 24; // a whole traverse plays back in about this long

export class MoonPlanner {
  constructor(world) {
    this.world = world;
    this.app = world.app;
    this.addMode = false;
    this.follow = true;
    this.sim = null;
    this.loading = null;
  }

  get lunar() { return this.app.missionOps?.lunar; }
  get result() { return this.lunar?.result; }
  get ready() { const l = this.lunar; return !!(l?.region && l.region.manifest.regionId === this.world.site?.id); }

  /** Make the shared lunar engine work on the site being shown (keeps its stops if it already is). */
  async attach() {
    const l = this.lunar, site = this.world.site;
    if (!l || !site) return;
    if (this.ready) { l.update(); return; }
    this.stopSim();
    const entry = this.world.index.find((r) => r.id === site.id);
    this.loading = site.id;
    try {
      await l.loadRegion(entry);
      l.wantRegion = site.id;
    } catch (e) {
      console.error(e);
      this.failedFor = site.id;
      this.app.hud.toast(`ROUTE PLANNER UNAVAILABLE · ${String(e.message || e).toUpperCase()}`, 4000);
    } finally {
      this.loading = null;
    }
    if (this.world.site?.id === site.id) { l.update(); this.render(); }
  }

  // ------------------------------------------------------------------ edits
  xzToCell(x, z) {
    const m = this.lunar.region.manifest, k = m.cellSizeM / 1000;
    return {
      col: THREE.MathUtils.clamp(Math.floor(x / k + m.width / 2), 0, m.width - 1),
      row: THREE.MathUtils.clamp(Math.floor(z / k + m.height / 2), 0, m.height - 1),
    };
  }

  cellToXZ(col, row) {
    const m = this.lunar.region.manifest, k = m.cellSizeM / 1000;
    return { x: (col + 0.5 - m.width / 2) * k, z: (row + 0.5 - m.height / 2) * k };
  }

  addAt(x, z) {
    if (!this.ready) return;
    const l = this.lunar;
    this.stopSim();
    l.stops.push({ ...this.xzToCell(x, z), name: l.stops.length ? `Stop ${l.stops.length}` : 'Lander (fictional)' });
    this.addMode = false;
    l.update();
    this.app.sound?.pin?.();
  }

  remove(i) {
    this.stopSim();
    const st = this.lunar.stops;
    st.splice(i, 1);
    if (st[0] && st[0].kind !== 'lander') st[0] = { col: st[0].col, row: st[0].row, name: 'Lander (fictional)' };
    this.lunar.update();
  }

  reset() {
    this.stopSim();
    this.addMode = false;
    this.lunar.stops = [];
    this.lunar.update();
  }

  /** Put the site's suggested EVA back (it is what the site opens with). */
  suggest() {
    this.stopSim();
    this.addMode = false;
    this.lunar.stops = suggestedStops(this.lunar.region.manifest);
    this.lunar.update();
  }

  get isSuggested() {
    const st = this.lunar?.stops || [], sg = suggestedStops(this.lunar?.region?.manifest);
    return sg.length > 0 && st.length === sg.length && st.every((s, i) => s.col === sg[i].col && s.row === sg[i].row);
  }

  set(opt, v) {
    this.stopSim();
    this.lunar.opts[opt] = v;
    this.lunar.update();
  }

  /** LunarPlanner.update() calls this after every solve. */
  changed() {
    if (this.world.active && this.world.level === 'site' && !this.world.walk.active) this.render();
  }

  // ------------------------------------------------------------------ route samples (km frame of the 3D view)
  samples() {
    const r = this.result, l = this.lunar;
    if (!r || r.failed) return null;
    if (this.cache?.r === r) return this.cache;
    const g = l.region.g;
    const s = [];
    let d = 0;
    const stopAtD = [];
    let next = 1;
    r.path.forEach(([c, w], i) => {
      if (i) {
        const [pc, pw] = r.path[i - 1];
        d += Math.hypot((c - pc) * g.cellM, (w - pw) * g.cellM, g.elev[w * g.w + c] - g.elev[pw * g.w + pc]);
      }
      const st = l.stops[next];
      if (st && st.col === c && st.row === w) { stopAtD.push(d); next++; }
      s.push({ ...this.cellToXZ(c, w), e: g.elev[w * g.w + c], d });
    });
    this.cache = { r, samples: s, stopAtD };
    return this.cache;
  }

  // ------------------------------------------------------------------ EVA playback
  startSim() {
    const c = this.samples();
    if (!c) return;
    this.sim = { t: 0, d: 0, total: c.samples.at(-1).d };
    this.addMode = false;
    if (!this.simItem) {
      this.simItem = this.app.labels.add('moon', {
        className: 'poi k-lz', html: '<div class="dot"></div><div class="lb">EV1<small>playback</small></div>',
        world: new THREE.Vector3(), priority: 9,
      });
    }
    this.simItem.hiddenByUser = false;
    this.render();
  }

  stopSim() {
    if (!this.sim) return;
    this.sim = null;
    if (this.simItem) this.simItem.hiddenByUser = true;
    this.profileApi?.cursor(null);
    if ($('mp-sim')) this.render();
  }

  /** Per frame (moon site). */
  frame(dt) {
    const sim = this.sim, v = this.world.view;
    if (!sim || !v) return;
    const c = this.samples();
    if (!c) { this.stopSim(); return; }
    sim.d = Math.min(sim.total, sim.d + (sim.total / SIM_SECONDS) * dt);
    const s = c.samples;
    let i = Math.min(s.length - 1, Math.max(0, s.findIndex((p) => p.d >= sim.d)));
    if (i < 0) i = s.length - 1;
    const p = s[i];
    this.simItem.world.set(p.x, v.yAt(p.x, p.z) + v.markerLift(1), p.z);
    if (this.follow) {
      const t = v.cam.target, k = Math.min(1, dt * 3);
      t.x += (p.x - t.x) * k; t.z += (p.z - t.z) * k; t.y += (v.yAt(p.x, p.z) - t.y) * k;
    }
    this.profileApi?.cursor(sim.d);
    const box = $('mp-simstat');
    const spd = this.lunar.opts.speedMs;
    if (box) box.innerHTML = `<div class="assump"><b>EV1 at ${(sim.d / 1000).toFixed(2)} km</b> of ${(sim.total / 1000).toFixed(2)} km · ${fmtNum(p.e)} m${spd ? ` · ${fmtDur(sim.d / spd)} walking at ${spd} m/s` : ''} · slope ${(v.slopeAt(p.x, p.z) ?? 0).toFixed(0)}°</div>`;
    if (sim.d >= sim.total) {
      this.stopSim();
      this.app.hud.toast('EVA PLAYBACK COMPLETE');
    }
  }

  walkIt() {
    const st = this.lunar?.stops?.[0];
    if (st && this.ready) this.world.walkStart = this.cellToXZ(st.col, st.row);
    this.app.hud.closeSheet();
    this.world.enterWalk();
  }

  // ------------------------------------------------------------------ panel
  render() {
    const w = this.world, hud = this.app.hud, l = this.lunar;
    if (!w.view || w.level !== 'site') return;
    hud.left.classList.add('marswalk-planner');
    if (l && !this.ready && !this.loading && this.failedFor !== w.site.id) this.attach();
    if (!l || !this.ready) {
      hud.left.innerHTML = `<div class="sec"><div class="sec-h">Moonwalk planner</div><div class="sub">${this.loading ? 'Loading the LOLA route grid…' : 'Route planner unavailable.'}</div></div>${w.siteSections()}`;
      w.bindSiteSections();
      return;
    }
    const r = this.result, o = l.opts, tap = this.app.touch;
    const eva = l.region.manifest.suggestedEva;
    const stops = l.stops.map((s, i) => {
      const xz = this.cellToXZ(s.col, s.row), view = w.view;
      const sl = view.slopeAt(xz.x, xz.z);
      return `<div class="wp"><div class="n"><span>${i + 1}</span></div>
        <div class="wp-copy"${s.why ? ` title="${esc(s.why)}"` : ''}><div class="nm"><span class="wp-name">${esc(s.name)}</span></div><div class="ds">${i === 0 ? (s.kind === 'lander' ? 'EVA start · suggested landing spot' : 'EVA start · fictional lander / shelter') : s.why ? 'suggested stop' : 'science stop'} · ${fmtNum(view.elevAt(xz.x, xz.z))} m · slope ${sl == null ? '—' : sl.toFixed(0)}°</div>${s.why ? `<div class="ds wp-why">${esc(s.why)}</div>` : ''}</div>
        <button class="x" data-mprm="${i}" title="Remove stop">✕</button>
      </div>`;
    }).join('') || `<div class="sub">${tap ? 'Tap' : 'Click'} <b>+ ADD STOP</b>, then the terrain: the first point is the lander, the next ones are stops.</div>`;

    let body;
    if (!r) body = `<div class="sub">Add the lander and at least one stop to plan a traverse on the LOLA 5 m terrain.</div>`;
    else if (r.failed) body = unifiedHTML(r.unified);
    else {
      const dur = r.durationS;
      body = `
        <div class="stats">
          <div class="stat"><div class="k">DISTANCE</div><div class="v">${(r.distanceM / 1000).toFixed(2)}<small>km</small></div></div>
          <div class="stat"><div class="k">EVA TIME</div><div class="v">${dur == null ? '—' : fmtDur(dur)}</div></div>
          <div class="stat"><div class="k">MAX GRADE</div><div class="v">${r.maxSlopeDeg.toFixed(0)}<small>°</small></div></div>
          <div class="stat"><div class="k">CLIMB</div><div class="v">+${fmtNum(r.gainM)}<small>m</small></div></div>
        </div>
        <div class="meter">
          <div class="lbl"><span>O₂ USED</span><b class="sw-off">not modelled</b></div>
          <div class="track"></div>
          <div class="lbl" style="margin-top:4px"><span class="muted">No calibrated lunar metabolic / O₂ model: Mars numbers are not reused</span></div>
        </div>
        <div class="kv">
          <span class="k">EVA time</span><span class="v">${dur == null ? '<span class="sw-off">unknown: set a provisional speed below</span>' : `${fmtDur(dur)} <small>provisional</small>`}</span>
          <span class="k">Descent</span><span class="v">−${fmtNum(r.lossM)} m</span>
          <span class="k">Radiation this EVA</span><span class="v">${fmtUGy(r.radiation.doseUGy)}</span>
        </div>
        ${unifiedHTML(r.unified)}
        <div class="sec-h planner-profile-heading">Elevation profile <span class="tag">LOLA 5 m DEM</span></div>
        <div class="profile" id="mp-profile"></div>
        <div id="mp-simstat"></div>`;
    }
    const scn = scenariosFor('moon');
    hud.left.innerHTML = `
      <div class="sec">
        <div class="sec-h">Moonwalk planner <span class="tag">EV1 · ON FOOT</span></div>
        <button class="btn planner-ops" id="mp-ops" aria-haspopup="dialog" aria-controls="modal">MISSION OPS<small>Compare · save &amp; share · plans · report</small></button>
        <button class="btn planner-weather" id="mp-site">${esc(w.site.shortName.toUpperCase())} · LOLA 5 M<small>Site facts, other sites and the polar map below</small></button>
        <div class="ctl goal"><label for="mp-mode">Route</label><select id="mp-mode"><option value="gentle" ${o.costMode === 'gentle' ? 'selected' : ''}>Gentlest slopes</option><option value="distance" ${o.costMode === 'distance' ? 'selected' : ''}>Shortest distance</option></select></div>
        <div class="assump">${o.costMode === 'gentle' ? 'Least-effort path: detours around steep ground where it can.' : 'Shortest path that still stays under the slope limit.'} A* on the LOLA DEM, same solver as the Marswalk.</div>
        ${eva ? `<div class="assump eva-note">${this.isSuggested ? `<b>Suggested EVA.</b> ${esc(eva.note)} Change it freely: add or remove stops, or CLEAR to start your own.` : `Your own plan. <b>SUGGESTED EVA</b> puts back the route picked for this site from NASA data.`}</div>` : ''}
        <div id="wps">${stops}</div>
        <div class="btn-row planner-primary-actions">
          <button class="btn small ${this.addMode ? 'primary' : ''}" id="mp-add">${this.addMode ? (tap ? 'TAP MAP…' : 'CLICK MAP…') : '+ ADD STOP'}</button>
          <button class="btn small ${this.sim ? 'primary' : ''}" id="mp-sim" ${r && !r.failed ? '' : 'disabled'}>${this.sim ? '■ STOP EVA' : '▶ SIMULATE EVA'}</button>
          <button class="btn small" id="mp-reset" title="Clear every stop">CLEAR</button>
        </div>
        ${eva && !this.isSuggested ? '<button class="btn small" id="mp-suggest" style="width:100%;margin-top:6px">↺ SUGGESTED EVA</button>' : ''}
        <div class="seg"><button id="mp-ret" class="${o.returnToStart ? 'on' : ''}">RETURN TO LANDER</button><button id="mp-follow" class="${this.follow ? 'on' : ''}">FOLLOW CAM</button></div>
        <button class="btn fpv-btn" id="mp-walk" title="Stand on the terrain at eye height (F)">◉ HELMET VIEW · WALK IT</button>
      </div>
      <div class="sec">
        <div class="sec-h">EVA check · budget</div>
        ${body}
      </div>
      <div class="sec">
        <div class="sec-h">Assumptions <span class="tag">EDITABLE</span></div>
        <div class="ctl"><label>Max walking slope</label><output>${o.maxSlope}°</output><input type="range" id="mp-slope" min="5" max="30" step="1" value="${o.maxSlope}"></div>
        <div class="ctl"><label for="mp-speed">Provisional walking speed</label><select id="mp-speed">
          <option value="" ${o.speedMs == null ? 'selected' : ''}>Unknown (no EVA time)</option>
          ${[0.3, 0.5, 0.7, 1.0, 1.4].map((v) => `<option value="${v}" ${o.speedMs === v ? 'selected' : ''}>${v} m/s · ${(v * 3.6).toFixed(1)} km/h</option>`).join('')}
        </select></div>
        <div class="ctl"><label>Time per stop</label><output>${o.stopMin} min</output><input type="range" id="mp-stop" min="5" max="60" step="5" value="${o.stopMin}"></div>
        <div class="ctl"><label for="mp-scn">Radiation scenario</label><select id="mp-scn">${scn.map((s) => `<option value="${s.id}" ${s.id === l.scenarioId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
        <div class="assump">Lunar gravity ${(1.62).toFixed(2)} m/s². Speed is your input, not a model: Apollo crews averaged roughly 0.5–1 m/s on foot. The lander is a training point${eva ? ': the suggested one is picked from NASA terrain, nobody has landed there yet' : ' (fictional)'}. Route = A* on the LRO LOLA 5 m DEM${r && !r.failed ? `, ${r.path.length} cells` : ''}; the same plan shows in Mission Ops › Moon.</div>
      </div>
      ${w.siteSections()}`;

    // bindings
    hud.left.querySelectorAll('[data-mprm]').forEach((b) => { b.onclick = () => this.remove(+b.dataset.mprm); });
    $('mp-ops').onclick = () => { l.wantRegion = w.site.id; this.app.missionOps.open('moon'); };
    $('mp-site').onclick = () => $('mn-site-sec')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('mp-mode').onchange = (e) => this.set('costMode', e.target.value);
    $('mp-add').onclick = () => { this.addMode = !this.addMode; this.stopSim(); this.render(); if (this.addMode) hud.closeSheet(); };
    $('mp-sim').onclick = () => { hud.closeSheet(); this.sim ? this.stopSim() : this.startSim(); };
    $('mp-reset').onclick = () => this.reset();
    if ($('mp-suggest')) $('mp-suggest').onclick = () => this.suggest();
    $('mp-ret').onclick = () => this.set('returnToStart', !o.returnToStart);
    $('mp-follow').onclick = () => { this.follow = !this.follow; $('mp-follow').classList.toggle('on', this.follow); };
    $('mp-walk').onclick = () => this.walkIt();
    const slider = (id, key, unit) => {
      $(id).oninput = (e) => { e.target.previousElementSibling.textContent = `${e.target.value}${unit}`; };
      $(id).onchange = (e) => this.set(key, +e.target.value);
    };
    slider('mp-slope', 'maxSlope', '°');
    slider('mp-stop', 'stopMin', ' min');
    $('mp-speed').onchange = (e) => this.set('speedMs', e.target.value ? +e.target.value : null);
    $('mp-scn').onchange = (e) => { this.stopSim(); l.scenarioId = e.target.value; l.update(); };
    w.bindSiteSections();

    this.profileApi = null;
    if (r && !r.failed) {
      requestAnimationFrame(() => {
        if (this.result !== r || !$('mp-profile')) return;
        const c = this.samples();
        this.profileApi = renderProfile($('mp-profile'), c, { slopeAt: (x, z) => w.view?.slopeAt(x, z), limits: [10, 20, 30] });
        if (this.sim) this.profileApi.cursor(this.sim.d);
      });
    }
  }
}
