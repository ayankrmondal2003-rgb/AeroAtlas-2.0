// Moonwalk planner: the left-panel menu on a lunar site, laid out like the Marswalk planner.
//
// It drives the same LunarPlanner engine as Mission Ops › Moon (LOLA DEM A* routing, radiation
// scenario, unified readiness), so stops, options and saved plans stay in step between the two.
// Differences from Mars are deliberate and shown, not hidden:
// - O₂: the Marswalk's educational Pandolf model scaled to lunar gravity (lunarRoute.lunarO2),
//   labelled educational wherever it is shown. It needs a walking speed; with 'Unknown', O₂ and
//   EVA time stay unknown. Point of no return and the rover walkback limit work as on Mars.
// - There is no weather on the Moon; the sunlight meter shows the polar Sun instead.
import * as THREE from 'three';
import { fmtNum, fmtDur, fmtDist } from '../lib/geo.js';
import { unifiedHTML } from '../lib/unifiedReadiness.js';
import { fmtUGy } from '../lib/radiation.js';
import { scenariosFor } from '../data/radiationScenarios.js';
import { renderProfile } from '../ui/profile.js';
import { readinessHTML } from '../ui/readiness.js';
import { moonVerdict, MOON_WALK_MS } from '../environments/lunarRoute.js';
import { suggestedStops, ROVER_MS } from '../ui/lunarPlanner.js';
import { MOON_GOALS, goalStops, sameStops } from './goals.js';

export { MOON_GOALS, goalStops };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SIM_SECONDS = 24; // a whole traverse plays back in about this long
const DETOUR = 1.25; // walking home after a rover breakdown: same detour allowance as the Marswalk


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
    // the HUD and showSite() both ask for it on landing: load the grid once, not twice
    if (this.loading === site.id && this.attaching) return this.attaching;
    this.stopSim();
    const entry = this.world.index.find((r) => r.id === site.id);
    this.loading = site.id;
    this.attaching = (async () => {
      try {
        // building the grid and planning the route are a few 100 ms of solid CPU: wait for
        // the landing camera move to finish so they don't stutter it
        await this.world.settled;
        await l.loadRegion(entry);
        l.wantRegion = site.id;
      } catch (e) {
        console.error(e);
        this.failedFor = site.id;
        this.app.hud.toast(`ROUTE PLANNER UNAVAILABLE · ${String(e.message || e).toUpperCase()}`, 4000);
      } finally {
        this.loading = null;
        this.attaching = null;
      }
      if (this.world.site?.id === site.id) { l.update(); this.render(); }
    })();
    return this.attaching;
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

  /** Goals this site supports. */
  goals() {
    const m = this.lunar?.region?.manifest;
    return MOON_GOALS.filter((g) => goalStops(m, g).length > 1);
  }

  /** The goal the current stops match, or null for the user's own plan. */
  get goal() {
    const m = this.lunar?.region?.manifest, st = this.lunar?.stops || [];
    return this.goals().find((g) => sameStops(st, goalStops(m, g))) || null;
  }

  setGoal(id) {
    const g = MOON_GOALS.find((x) => x.id === id);
    if (!g) return;
    this.stopSim();
    this.addMode = false;
    this.lunar.stops = goalStops(this.lunar.region.manifest, g);
    this.lunar.update();
  }

  /** Sunlight meter: the real polar Sun (or the survey light) of this site. MoonWorld.sunInfo() refreshes it. */
  sunHTML() {
    const w = this.world;
    if (!w.sun || !w.site) return '<div id="mp-sun"></div>';
    const maxEl = w.maxSunEl(), el = w.sun.el, survey = w.sunIsSurvey();
    return `<div class="meter" id="mp-sun">
      <div class="lbl"><span>SUNLIGHT</span><b>sun ${el.toFixed(1)}° high · max ≈ ${maxEl.toFixed(1)}° here</b></div>
      <div class="track"><div class="fill" style="width:${Math.max(1, Math.min(100, (el / Math.max(0.1, maxEl)) * 100))}%;background:${survey ? 'var(--warning)' : 'var(--data)'}"></div></div>
      <div class="lbl" style="margin-top:4px"><span class="muted">${survey ? 'Survey light: higher than the real Sun ever gets here. Switch to the real polar sun under Sun &amp; terrain.' : 'The polar Sun skims the horizon and circles the sky once a lunar day (29.5 Earth days): light changes over days, not hours, but ridges can still put you in shadow.'}</span></div>
    </div>`;
  }

  /** O₂ meter, as on the Marswalk (educational model on the Moon). */
  o2MeterHTML(r) {
    const o = this.lunar.opts, ox = r.o2;
    if (!ox) return `<div class="meter"><div class="lbl"><span>O₂ USED</span><b class="sw-off">unknown</b></div><div class="track"></div>
      <div class="lbl" style="margin-top:4px"><span class="muted">Set a walking speed: the educational O₂ model needs one</span></div></div>`;
    const b = ox.budget, cap = o.o2CapKg;
    const pct = Math.max(0, Math.min(100, (b.o2 / cap) * 100));
    const col = b.remaining < b.reserveKg ? 'var(--critical)' : b.marginPct < ox.params.reservePct + 15 ? 'var(--warning)' : 'var(--data)';
    return `<div class="meter">
      <div class="lbl"><span>O₂ USED <small>educational</small></span><b>${b.o2.toFixed(2)} / ${cap.toFixed(2)} kg</b></div>
      <div class="track"><div class="fill" style="width:${pct}%;background:${col}"></div><div class="mark" style="left:${100 - ox.params.reservePct}%" title="Reserve line"></div></div>
      <div class="lbl" style="margin-top:4px"><span class="muted">avg ${fmtNum(b.avgW)} W metabolic</span><span class="muted">reserve ${ox.params.reservePct}%</span></div>
    </div>`;
  }

  /** Point of no return (on foot) or walkback limit (rover), with the O₂ numbers, as on the Marswalk. */
  pnrHTML(r, walkSpd) {
    const ox = r.o2, rover = this.lunar.opts.rover;
    const far = `${(r.walkbackM / 1000).toFixed(2)} km`;
    if (!ox) return rover
      ? `<b>Walkback rule</b> (as on Apollo 15–17): the farthest the rover takes EV1 from the lander is <b>${far}</b>. Set a walking speed to check whether the suit's O₂ would last the walk home.`
      : `Farthest point from the lander: <b>${far}</b>. Set a walking speed to find the point of no return.`;
    if (rover) return ox.pnr
      ? `<b style="color:#ff7b7b">Walkback limit</b> at ${(ox.pnr.d / 1000).toFixed(2)} km. If the rover breaks down past it, walking home needs ${ox.pnr.need.toFixed(2)} kg of O₂ but only ${ox.pnr.limit.toFixed(2)} kg is available above the reserve. Apollo 15–17 drove under the same rule.`
      : `<b>Walkback rule met</b> (as on Apollo 15–17): if the rover breaks down anywhere on this drive, EV1 can walk home (${(r.walkbackM * DETOUR / 1000).toFixed(2)} km at worst${walkSpd ? `, ≈ ${fmtDur((r.walkbackM * DETOUR) / walkSpd)}` : ''}) and keep the O₂ reserve.${ox.abortWorst ? ` Closest call: ${ox.abortWorst.need.toFixed(2)} of ${ox.abortWorst.limit.toFixed(2)} kg at ${(ox.abortWorst.d / 1000).toFixed(2)} km.` : ''}`;
    return ox.pnr
      ? `<b style="color:#ff7b7b">Point of no return</b> at ${(ox.pnr.d / 1000).toFixed(2)} km. Past it, walking straight back needs ${ox.pnr.need.toFixed(2)} kg of O₂ but only ${ox.pnr.limit.toFixed(2)} kg is available above the reserve.`
      : `No point of no return: from any point on the way out (farthest ${far}), EV1 can walk straight back to the lander and keep the O₂ reserve.`;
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
    $('wrist')?.classList.remove('show', 'warn', 'crit', 'dead');
    this.profileApi?.cursor(null);
    if ($('mp-sim')) this.render();
  }

  /** Per frame (moon site). */
  frame(dt) {
    const sim = this.sim, v = this.world.view;
    if (!sim || !v || sim.dead) return;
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
    const o = this.lunar.opts, st = this.lunar.stops;
    const spd = o.rover ? ROVER_MS : o.speedMs;
    const passed = c.stopAtD.filter((d) => d <= sim.d + 1).length;
    const ox = this.result?.o2;
    const elapsed = ox ? ox.tAt(sim.d) : spd ? sim.d / spd + passed * o.stopMin * 60 : null;
    const dead = !!(ox?.o2Out && sim.d >= ox.o2Out.d);
    const o2Left = ox ? Math.max(0, o.o2CapKg - ox.o2At(sim.d)) : null;
    const inReserve = ox && o2Left < ox.budget.reserveKg, pastPnr = ox?.pnr && sim.d >= ox.pnr.d;
    const ni = c.stopAtD.findIndex((d) => d > sim.d + 1);
    const nextName = ni >= 0 ? st[ni + 1]?.name : o.returnToStart ? st[0]?.name : st.at(-1)?.name;
    const nextD = (ni >= 0 ? c.stopAtD[ni] : sim.total) - sim.d;
    const wrist = $('wrist');
    if (wrist) {
      const tag = dead ? '✖ O₂ OUT' : inReserve ? '▲ O₂ RESERVE' : pastPnr ? (o.rover ? '▲ PAST WALKBACK' : '▲ PAST PNR') : o.rover ? 'DRIVING' : 'WALKING';
      wrist.innerHTML = `<div class="wh">EV1 · WRIST <b>${elapsed == null ? 'time —' : `+${fmtDur(elapsed)}`}</b></div>
        <div class="wn"><span>NEXT ▸ ${esc(nextName || 'lander')}</span><b>${fmtDist(Math.max(0, nextD))}</b></div>
        <div class="wg"><span>O₂ <b>${o2Left == null ? '—' : `${o2Left.toFixed(2)} kg`}</b><small>educational</small></span><span>SLOPE <b>${(v.slopeAt(p.x, p.z) ?? 0).toFixed(0)}°</b><small>${fmtNum(p.e)} m</small></span><span class="st">${tag}</span></div>`;
      wrist.classList.toggle('warn', !!pastPnr && !inReserve && !dead);
      wrist.classList.toggle('crit', !!inReserve && !dead);
      wrist.classList.toggle('dead', dead);
      wrist.classList.add('show');
    }
    if (box) box.innerHTML = `<div class="assump"><b>EV1 at ${(sim.d / 1000).toFixed(2)} km</b> of ${(sim.total / 1000).toFixed(2)} km · ${fmtNum(p.e)} m${elapsed != null ? ` · ${fmtDur(elapsed)} into the EVA` : ''}${o2Left != null ? ` · O₂ ${o2Left.toFixed(2)} kg left` : ''} · slope ${(v.slopeAt(p.x, p.z) ?? 0).toFixed(0)}°</div>`;
    if (dead) {
      sim.dead = true; // freeze where the suit runs dry, like the Marswalk; STOP EVA clears it
      sim.d = ox.o2Out.d;
      this.app.hud.toast(`EV1 LOST · O₂ RUNS OUT ${fmtDist(ox.o2Out.d)} INTO THE EVA (EDUCATIONAL MODEL)`, 5000);
      return;
    }
    if (sim.d >= sim.total) {
      this.stopSim();
      this.app.hud.toast('EVA PLAYBACK COMPLETE');
    }
  }

  walkIt() {
    this.stopSim();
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

    const goal = this.goal, goals = this.goals();
    const walkSpd = o.speedMs;
    let body;
    if (!r) body = `<div class="sub">Add the lander and at least one stop to plan a traverse on the LOLA 5 m terrain.</div>${this.sunHTML()}`;
    else if (r.failed) body = readinessHTML({ lvl: 'nogo', issues: [{ msg: `No safe route: every path crosses slopes over ${o.maxSlope}°. Move the stop or raise the slope limit.` }] }, null, { world: 'MOONWALK' }) + unifiedHTML(r.unified);
    else {
      const dur = r.durationS;
      body = `
        <div class="stats">
          <div class="stat"><div class="k">DISTANCE</div><div class="v">${(r.distanceM / 1000).toFixed(2)}<small>km</small></div></div>
          <div class="stat"><div class="k">EVA TIME</div><div class="v">${dur == null ? '—' : fmtDur(dur)}</div></div>
          <div class="stat"><div class="k">MAX GRADE</div><div class="v">${r.maxSlopeDeg.toFixed(0)}<small>°</small></div></div>
          <div class="stat"><div class="k">CLIMB</div><div class="v">+${fmtNum(r.gainM)}<small>m</small></div></div>
        </div>
        ${this.o2MeterHTML(r)}
        <div class="kv">
          <span class="k">EVA time</span><span class="v">${dur == null ? '<span class="sw-off">unknown: set a walking speed below</span>' : `${fmtDur(dur)} <small>${o.rover ? `rover ${(ROVER_MS * 3.6).toFixed(0)} km/h` : 'provisional'}</small>`}</span>
          <span class="k">Descent</span><span class="v">−${fmtNum(r.lossM)} m</span>
          <span class="k">Radiation this EVA</span><span class="v">${fmtUGy(r.radiation.doseUGy)}</span>
        </div>
        ${this.sunHTML()}
        ${readinessHTML(moonVerdict(r), r.o2 ? r.o2.budget.marginPct : null, { world: 'MOONWALK', allMet: `Terrain, suit time, O₂ and radiation limits met.${r.o2 ? ` ${r.o2.budget.marginPct.toFixed(0)}% O₂ left at the lander.` : ''}`, note: 'O₂ comes from an educational model (the Marswalk one, scaled to Moon gravity), not from Apollo data.' })}
        ${r.o2?.o2Out ? `<div class="assump dead-note"><b>✖ O₂ runs out at ${(r.o2.o2Out.d / 1000).toFixed(2)} km</b>, ${fmtDur(r.o2.o2Out.t)} into the EVA. Press SIMULATE to see it.</div>` : ''}
        ${unifiedHTML(r.unified)}
        <div class="assump planner-pnr">${this.pnrHTML(r, walkSpd)}</div>
        <div class="sec-h planner-profile-heading">Elevation profile <span class="tag">LOLA 5 m DEM</span></div>
        <div class="profile" id="mp-profile"></div>
        <div id="mp-simstat"></div>`;
    }
    const scn = scenariosFor('moon');
    hud.left.innerHTML = `
      <div class="sec">
        <div class="sec-h">Moonwalk planner <span class="tag">EV1 · ${o.rover ? 'ROVER' : 'ON FOOT'}</span></div>
        <button class="btn planner-ops" id="mp-ops" aria-haspopup="dialog" aria-controls="modal">MISSION OPS<small>Compare · save &amp; share · plans · report</small></button>
        <button class="btn planner-weather" id="mp-site">${esc(w.site.shortName.toUpperCase())} · LOLA 5 M<small>Site facts, other sites and the polar map below</small></button>
        ${goals.length ? `<div class="ctl goal"><label for="mp-goal">Mission goal</label><select id="mp-goal">${goal ? '' : '<option value="" selected>Your own plan</option>'}${goals.map((g) => `<option value="${g.id}" ${g === goal ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
        <div class="assump">${goal ? esc(goal.why) : 'Your own stops. Pick a mission goal to put back a route suggested for this site.'}</div>` : ''}
        <div class="ctl"><label for="mp-mode">Route</label><select id="mp-mode"><option value="gentle" ${o.costMode === 'gentle' ? 'selected' : ''}>Gentlest slopes</option><option value="distance" ${o.costMode === 'distance' ? 'selected' : ''}>Shortest distance</option></select></div>
        <div class="assump">${o.costMode === 'gentle' ? 'Least-effort path: detours around steep ground where it can.' : 'Shortest path that still stays under the slope limit.'} A* on the LOLA DEM, same solver as the Marswalk.</div>
        ${eva ? `<div class="assump eva-note">${goal ? `<b>Suggested EVA.</b> ${esc(eva.note)} Change it freely: add or remove stops, or CLEAR to start your own.` : `Your own plan. <b>SUGGESTED EVA</b> puts back the route picked for this site from NASA data.`}</div>` : ''}
        <div id="wps">${stops}</div>
        <div class="btn-row planner-primary-actions">
          <button class="btn small ${this.addMode ? 'primary' : ''}" id="mp-add">${this.addMode ? (tap ? 'TAP MAP…' : 'CLICK MAP…') : '+ ADD STOP'}</button>
          <button class="btn small ${this.sim ? 'primary' : ''}" id="mp-sim" ${r && !r.failed ? '' : 'disabled'}>${this.sim ? '■ STOP EVA' : '▶ SIMULATE EVA'}</button>
          <button class="btn small" id="mp-reset" title="Clear every stop">CLEAR</button>
        </div>
        ${eva && !this.isSuggested ? '<button class="btn small" id="mp-suggest" style="width:100%;margin-top:6px">↺ SUGGESTED EVA</button>' : ''}
        <div class="seg"><button id="mp-foot" class="${o.rover ? '' : 'on'}" title="Walk every leg">ON FOOT</button><button id="mp-rover" class="${o.rover ? 'on' : ''}" title="Drive between stops on an unpressurised rover, like the Apollo 15–17 Lunar Roving Vehicle">ROVER + WALKBACK</button></div>
        <div class="seg"><button id="mp-ret" class="${o.returnToStart ? 'on' : ''}">RETURN TO LANDER</button><button id="mp-follow" class="${this.follow ? 'on' : ''}">FOLLOW CAM</button></div>
        <button class="btn fpv-btn" id="mp-walk" title="Stand on the terrain at eye height (F)">◉ HELMET VIEW · WALK IT</button>
      </div>
      <div class="sec">
        <div class="sec-h">EVA check · budget</div>
        ${body}
      </div>
      <div class="sec">
        <div class="sec-h">Assumptions <span class="tag">EDITABLE</span></div>
        <div class="ctl"><label>Usable suit O₂</label><output>${o.o2CapKg.toFixed(2)} kg</output><input type="range" id="mp-o2" min="0.2" max="1.2" step="0.05" value="${o.o2CapKg}"></div>
        <div class="ctl"><label>Max walking slope</label><output>${o.maxSlope}°</output><input type="range" id="mp-slope" min="5" max="30" step="1" value="${o.maxSlope}"></div>
        <div class="ctl"><label>Science kit carried</label><output>${o.kitKg} kg</output><input type="range" id="mp-kit" min="0" max="30" step="1" value="${o.kitKg}"></div>
        <div class="ctl"><label for="mp-speed">Walking speed</label><select id="mp-speed">
          <option value="" ${o.speedMs == null ? 'selected' : ''}>Unknown (no EVA time, no O₂)</option>
          ${[0.3, 0.5, 0.7, 1.0, 1.4].map((v) => `<option value="${v}" ${o.speedMs === v ? 'selected' : ''}>${v} m/s · ${(v * 3.6).toFixed(1)} km/h${v === MOON_WALK_MS ? ' · Apollo-like (default)' : ''}</option>`).join('')}
        </select></div>
        <div class="ctl"><label>Time per stop</label><output>${o.stopMin} min</output><input type="range" id="mp-stop" min="5" max="60" step="5" value="${o.stopMin}"></div>
        <div class="ctl"><label for="mp-scn">Radiation scenario</label><select id="mp-scn">${scn.map((s) => `<option value="${s.id}" ${s.id === l.scenarioId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
        <div class="assump"><b>Educational O₂ model:</b> Pandolf et al. 1977, the same as the Marswalk, scaled to lunar gravity (0.165 g) with a ${r?.o2?.params.suitPenalty ?? 1.35}× suit penalty; ${r?.o2 ? `${r.o2.params.crewKg} kg crew + ${r.o2.params.suitKg} kg suit${o.kitKg ? ` + ${o.kitKg} kg kit` : ''}; ` : ''}1 L O₂ ≈ 20.1 kJ. Not calibrated against Apollo data: astronauts loped and hopped in 1/6 g, and suit joint work is a big part of the real cost.</div>
        <div class="assump">Lunar gravity ${(1.62).toFixed(2)} m/s². Walking speed starts at ${MOON_WALK_MS} m/s, inside the roughly 0.5–1 m/s Apollo crews averaged on foot: an input, not a model, so change it or pick Unknown.${o.rover ? ` Rover: ${(ROVER_MS * 3.6).toFixed(0)} km/h, the same figure as the Marswalk; walking home after a breakdown adds a ${Math.round((DETOUR - 1) * 100)} % detour allowance.` : ''} The lander is a training point${eva ? ': the suggested one is picked from NASA terrain, nobody has landed there yet' : ' (fictional)'}. Route = A* on the LRO LOLA 5 m DEM${r && !r.failed ? `, ${r.path.length} cells` : ''}; the same plan shows in Mission Ops › Moon.</div>
      </div>
      ${w.siteSections()}`;

    // bindings
    hud.left.querySelectorAll('[data-mprm]').forEach((b) => { b.onclick = () => this.remove(+b.dataset.mprm); });
    $('mp-ops').onclick = () => { l.wantRegion = w.site.id; this.app.missionOps.open('moon'); };
    $('mp-site').onclick = () => $('mn-site-sec')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('mp-mode').onchange = (e) => this.set('costMode', e.target.value);
    if ($('mp-goal')) $('mp-goal').onchange = (e) => { if (e.target.value) this.setGoal(e.target.value); };
    $('mp-foot').onclick = () => this.set('rover', false);
    $('mp-rover').onclick = () => this.set('rover', true);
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
    slider('mp-kit', 'kitKg', ' kg');
    $('mp-o2').oninput = (e) => { e.target.previousElementSibling.textContent = `${(+e.target.value).toFixed(2)} kg`; };
    $('mp-o2').onchange = (e) => this.set('o2CapKg', +e.target.value);
    $('mp-speed').onchange = (e) => this.set('speedMs', e.target.value ? +e.target.value : null);
    $('mp-scn').onchange = (e) => { this.stopSim(); l.scenarioId = e.target.value; l.update(); };
    w.bindSiteSections();

    this.profileApi = null;
    if (r && !r.failed) {
      requestAnimationFrame(() => {
        if (this.result !== r || !$('mp-profile')) return;
        const c = this.samples();
        this.profileApi = renderProfile($('mp-profile'), c, { slopeAt: (x, z) => w.view?.slopeAt(x, z), limits: [10, 20, 30], pnr: r.o2?.pnr || null, pnrLabel: o.rover ? 'WALKBACK' : 'PNR', o2Out: r.o2?.o2Out || null });
        if (this.sim) this.profileApi.cursor(this.sim.d);
      });
    }
  }
}
