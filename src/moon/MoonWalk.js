// Lunar surface walk: stand on a LOLA 5 m/px site DEM at eye height and walk it.
//
// - Relief at true scale (exaggeration 1), eye 1.8 m above the DEM surface.
// - Airless sky: black, with the Sun at the azimuth/elevation set in the Moon panel and
//   the Earth at its mean position (toward longitude 0, its height set by the latitude;
//   libration moves it by up to ~7°, so it is marked as the mean position).
// - Nothing is drawn past the edge of the DEM: the walk stops there.
// - Suit O₂: the Marswalk's educational Pandolf model at lunar gravity, using the Moonwalk
//   planner's suit O₂ and kit (lunarRoute.moonEvaParams). Labelled educational on screen.
import * as THREE from 'three';
import { walkSpeed, metabolicW, o2KgPerSec } from '../terrain/eva.js';
import { moonEvaParams } from '../environments/lunarRoute.js';
import { fmtLat, fmtLon, fmtNum, fmtDist, lerpAngle } from '../lib/geo.js';
import { Joystick } from '../ui/Joystick.js';

const EYE = 0.0018; // km
const WARPS = [1, 4, 8, 16, 32]; // same pace steps as the Mars helmet walk
const _fwd = new THREE.Vector3();

export class MoonWalk {
  constructor(world) {
    this.world = world;
    this.app = world.app;
    this.active = false;
    this.yaw = 0;
    this.pitch = -0.04;
    this.fov = 62;
    this.pos = { x: 0, z: 0 };
    this.warpIdx = 2;
    this.walkTo = null;
    this.walked = 0;
    this.hudAt = 0;
  }

  get view() { return this.world.view; }
  get warp() { return WARPS[this.warpIdx]; }

  build() {
    if (this.sky) return;
    // sky: black dome with the Sun and the Earth as discs
    this.sky = new THREE.Group();
    // depth-tested, so a ridge in front of the Sun or the Earth hides it
    const sunMat = new THREE.SpriteMaterial({ color: 0xfff6e8, depthWrite: false, depthTest: true, transparent: true });
    this.sunSprite = new THREE.Sprite(sunMat);
    const glow = document.createElement('canvas');
    glow.width = glow.height = 128;
    const g = glow.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,250,240,1)');
    grd.addColorStop(0.12, 'rgba(255,248,235,0.9)');
    grd.addColorStop(0.3, 'rgba(255,240,220,0.12)');
    grd.addColorStop(1, 'rgba(255,240,220,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    sunMat.map = new THREE.CanvasTexture(glow);
    this.sunSprite.scale.setScalar(1.6); // bright core ~0.5° wide at 29 km, plus glare
    this.earthSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: earthTexture(), depthWrite: false, depthTest: true, transparent: true }));
    this.earthSprite.scale.setScalar(0.96); // ~1.9° at 29 km
    this.sky.add(this.sunSprite, this.earthSprite);
    this.sky.renderOrder = -10;
    this.buildHud();
  }

  buildHud() {
    const el = document.createElement('div');
    el.id = 'moonwalk';
    el.className = 'helmet moonwalk';
    el.innerHTML = `
      <div class="visor"></div>
      <div class="h-compass"><div class="h-tape" id="mw-tape"></div><i class="h-caret"></i></div>
      <button class="btn ghost h-exit" id="mw-exit">✕ EXIT SURFACE WALK</button>
      <div class="h-cross"></div>
      <div class="h-suit" id="mw-left"></div>
      <div class="h-nav" id="mw-right"></div>
      <div class="h-warp" id="mw-warp" title="Walking pace. Hold Shift or Space to boost ×3"><button data-w="-1" aria-label="Slower" title="Slower ( [ )">−</button><span id="mw-warp-v">PACE ×8</span><button data-w="1" aria-label="Faster" title="Faster ( ] )">+</button></div>
      <div class="h-note" id="mw-note"></div>`;
    document.getElementById('hud').appendChild(el);
    this.el = el;
    el.querySelector('#mw-exit').onclick = () => this.world.exitWalk();
    el.querySelector('#mw-warp').onclick = (e) => {
      const b = e.target.closest('[data-w]');
      if (b) this.setWarp(this.warpIdx + +b.dataset.w);
    };
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.stopPropagation(); });
    if (this.app.touch) {
      this.moveStick = new Joystick(el, 'left', 'MOVE');
      this.lookStick = new Joystick(el, 'right', 'LOOK');
    }
  }

  enter(x = 0, z = 0) {
    const v = this.view;
    if (!v) return;
    this.build();
    this.pos = { x, z };
    // face the pole if it's far away, else the middle of the tile
    const pole = this.world.poleXZ();
    this.yaw = Math.atan2(pole.x - x, -(pole.z - z));
    this.pitch = -0.04;
    this.walkTo = null;
    this.walked = 0;
    this.o2Used = 0;
    this.o2Warned = false;
    this.o2Empty = false;
    this.prevExag = v.exagTarget;
    this.active = true;
    v.walker = this;
    v.fpvOn = true;
    v.exagTarget = 1;
    v.exag = 1;
    v.uniforms.uExag.value = 1;
    v.baseY = ((v.meta.min - v.h0) / 1000) - v.sizeX * 0.04;
    v.wallUniforms.uBaseY.value = v.baseY;
    v.uniforms.uFpv.value = 1;
    v.walls.visible = false;
    v.floor.visible = false;
    v.stalks.visible = false;
    v.scene.background = new THREE.Color(0x000000);
    v.scene.add(this.sky);
    v.refreshRouteHeights();
    this.camY = v.yAt(x, z) + EYE;
    document.body.classList.add('fpv');
    this.el.classList.add('show');
    this.app.hud.closeSheet();
    this.app.hud.toast('SURFACE WALK · TRUE-SCALE LOLA TERRAIN');
    this.renderWarp();
  }

  exit() {
    if (!this.active) return;
    this.world.journal?.suspend();
    const v = this.view;
    this.active = false;
    v.fpvOn = false;
    v.exagTarget = this.prevExag ?? v.cfg.exag;
    v.uniforms.uFpv.value = 0;
    v.walls.visible = true;
    v.floor.visible = true;
    v.stalks.visible = true;
    v.scene.background = new THREE.Color(0x050507);
    v.scene.remove(this.sky);
    v.refreshRouteHeights();
    v.camera.fov = this.world.baseFov();
    v.camera.updateProjectionMatrix();
    v.cam.target.set(this.pos.x, v.yAt(this.pos.x, this.pos.z), this.pos.z);
    v.cam.az = this.yaw + Math.PI;
    v.cam.el = 0.6;
    v.cam.dist = 1.2;
    v.flyTo({ dist: 2.6, el: 0.8 }, 1.4);
    document.body.classList.remove('fpv');
    this.el.classList.remove('show');
    this.moveStick?.reset();
    this.lookStick?.reset();
  }

  onDrag(dx, dy) {
    const k = (this.fov / 62) * 0.0042;
    this.yaw -= dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, -1.2, 1.1);
  }

  onWheel(e) {
    const dy = e.deltaY * (e.deltaMode === 1 ? 30 : 1);
    this.fov = THREE.MathUtils.clamp(this.fov * Math.exp(dy * 0.0012), 12, 80);
  }

  onClick() {
    const v = this.view;
    const p = v.pick();
    if (!p) return;
    if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 0.004) return;
    this.walkTo = { x: p.x, z: p.z };
    v.pulse(p.x, p.z);
    this.app.sound?.blip?.();
  }

  setWarp(i) {
    this.warpIdx = THREE.MathUtils.clamp(i, 0, WARPS.length - 1);
    this.renderWarp();
  }

  renderWarp() {
    const w = this.el?.querySelector('#mw-warp');
    if (!w) return;
    w.querySelector('#mw-warp-v').textContent = `PACE ×${this.warp}`;
    const [dn, up] = w.querySelectorAll('button');
    dn.disabled = this.warpIdx === 0;
    up.disabled = this.warpIdx === WARPS.length - 1;
  }

  onKey(k) {
    if (k === '[' || k === '-') { this.setWarp(this.warpIdx - 1); return true; }
    if (k === ']' || k === '=' || k === '+') { this.setWarp(this.warpIdx + 1); return true; }
    if (k === ' ') return true; // Space is held to boost (read in update), not a toggle
    return false;
  }

  update(dt) {
    if (!this.active) return;
    const v = this.view, keys = this.app.keys;
    let speed = 0, grade = 0;
    const L = this.lookStick?.value;
    if (L && Math.hypot(L.x, L.y) > 0.06) {
      const k = (this.fov / 62) * dt;
      this.yaw += L.x * Math.abs(L.x) * 2.2 * k;
      this.pitch = THREE.MathUtils.clamp(this.pitch - L.y * Math.abs(L.y) * 1.5 * k, -1.2, 1.1);
    }
    let f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    let s = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    let run = keys.has('shift') || keys.has(' ') ? 3 : 1; // Shift or Space: boost
    const M = this.moveStick?.value;
    const mm = M ? Math.min(1, Math.hypot(M.x, M.y)) : 0;
    if (mm > 0.08) {
      f = -M.y; s = M.x;
      run = mm <= 0.75 ? mm / 0.75 : 1 + ((mm - 0.75) / 0.25) * 2;
    }
    this.yaw += ((keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0)) * dt * 1.2;
    let mx = 0, mz = 0;
    if (f || s) {
      this.walkTo = null;
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      mx = sy * f + cy * s;
      mz = -cy * f + sy * s;
    } else if (this.walkTo) {
      const dx = this.walkTo.x - this.pos.x, dz = this.walkTo.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.002) this.walkTo = null;
      else {
        mx = dx / d; mz = dz / d;
        this.yaw = lerpAngle(this.yaw, Math.atan2(dx, -dz), Math.min(1, dt * 3));
      }
    }
    const len = Math.hypot(mx, mz);
    if (len > 0) {
      mx /= len; mz /= len;
      const e0 = v.elevAt(this.pos.x, this.pos.z);
      const e1 = v.elevAt(this.pos.x + mx * 0.002, this.pos.z + mz * 0.002);
      grade = Math.atan2(e1 - e0, 2);
      // walking pace: the same Earth-derived Tobler-style curve as the Mars helmet view,
      // shown as a display pace only (no lunar locomotion model is calibrated)
      const vw = walkSpeed(grade);
      const step = (vw * this.warp * run * dt) / 1000; // km
      const nx = this.pos.x + mx * step, nz = this.pos.z + mz * step;
      const slope = v.slopeAt(nx, nz) ?? 0;
      const hx = v.sizeX / 2 - 0.01, hz = v.sizeZ / 2 - 0.01;
      if (slope > this.world.maxWalkSlope) {
        this.note(`TOO STEEP TO WALK · ${slope.toFixed(0)}°`);
        this.walkTo = null;
      } else if (Math.abs(nx) > hx || Math.abs(nz) > hz) {
        this.note('EDGE OF THE LOLA ELEVATION MODEL · NO DATA BEYOND');
        this.walkTo = null;
      } else {
        this.pos = { x: nx, z: nz };
        speed = vw * run;
        this.walked += step * 1000;
      }
    }
    this.speed = speed;
    this.grade = grade;
    // educational suit O₂, in simulated seconds (standing still still costs O₂), as on the Marswalk
    const p = this.evaParams();
    this.o2Used = Math.min(p.o2CapKg, (this.o2Used || 0) + o2KgPerSec(metabolicW(speed, Math.tan(grade) * 100, p)) * dt * this.warp);
    if (!this.o2Warned && this.o2Used >= p.o2CapKg * (1 - p.reservePct / 100)) { this.o2Warned = true; this.note('SUIT O₂ AT RESERVE · HEAD BACK TO THE LANDER'); }
    if (this.o2Used >= p.o2CapKg && !this.o2Empty) { this.o2Empty = true; this.note('SUIT O₂ EMPTY (EDUCATIONAL MODEL)'); }
    this.world.journal?.feed(this.pos, dt * this.warp);
    this.renderHud();
  }

  applyCamera(dt) {
    const v = this.view, cam = v.camera;
    const gy = v.yAt(this.pos.x, this.pos.z) + EYE;
    this.camY = this.camY == null ? gy : THREE.MathUtils.lerp(this.camY, gy, Math.min(1, dt * 10));
    cam.position.set(this.pos.x, this.camY, this.pos.z);
    _fwd.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    cam.up.set(0, 1, 0);
    cam.lookAt(cam.position.x + _fwd.x, cam.position.y + _fwd.y, cam.position.z + _fwd.z);
    cam.near = 0.0004;
    cam.far = 60;
    const aspect = this.app.w / this.app.h;
    cam.fov = aspect >= 1 ? this.fov : Math.min(100, (2 * Math.atan((Math.tan((this.fov * Math.PI) / 360) * 0.8) / aspect) * 180) / Math.PI);
    cam.updateProjectionMatrix();
    // sky objects ride with the camera so they sit at infinity
    const R = 29;
    const sun = v.uniforms.uSun.value;
    this.sky.position.copy(cam.position);
    this.sunSprite.position.set(sun.x * R, sun.y * R, sun.z * R);
    const e = this.world.earthDir();
    this.earthSprite.position.set(e.x * R, e.y * R, e.z * R);
    this.heading = ((this.yaw * 180) / Math.PI % 360 + 360) % 360;
  }

  readout() {
    const v = this.view;
    const ll = this.world.coordAt(this.pos.x, this.pos.z);
    const out = [['LAT', fmtLat(ll.lat)], ['LON', fmtLon(ll.lon)], ['ELEV', `${fmtNum(v.elevAt(this.pos.x, this.pos.z))} m`]];
    const sl = v.slopeAt(this.pos.x, this.pos.z);
    if (sl != null) out.push(['SLOPE', `${sl.toFixed(1)}°`]);
    return out;
  }

  evaParams() {
    const o = this.app.missionOps?.lunar?.opts || {};
    return moonEvaParams({ ...o, speedMs: o.speedMs ?? undefined });
  }

  o2Row() {
    const p = this.evaParams(), left = Math.max(0, p.o2CapKg - (this.o2Used || 0));
    const cls = left <= 0 ? 'crit' : left < p.o2CapKg * p.reservePct / 100 ? 'warn' : '';
    return `<div class="row"><span>Suit O₂ <small>educational</small></span><b class="${cls}">${left.toFixed(2)} kg</b></div>
      <div class="row"><span>Metabolic</span><b>${fmtNum(metabolicW(this.speed || 0, Math.tan(this.grade || 0) * 100, p))} W</b></div>`;
  }

  note(msg) {
    const n = document.getElementById('mw-note');
    if (!n) return;
    n.textContent = msg;
    n.classList.add('show');
    clearTimeout(this._nt);
    this._nt = setTimeout(() => n.classList.remove('show'), 1600);
  }

  renderHud() {
    const now = performance.now();
    if (now - this.hudAt < 66) return;
    this.hudAt = now;
    const a = this.app, v = this.view, w = this.world;
    const hdg = this.heading ?? 0;
    const fov = this.fov * (a.w / a.h);
    const pxDeg = (Math.min(a.w, 720) * 0.9) / Math.max(40, fov);
    const marks = [];
    for (let d = 0; d < 360; d += 15) {
      const rel = ((d - hdg + 540) % 360) - 180;
      if (Math.abs(rel) > 60) continue;
      const lab = { 0: '0°', 90: '90°', 180: '180°', 270: '270°' }[d];
      marks.push(`<i class="${lab ? 'm' : ''}" style="left:calc(50% + ${(rel * pxDeg).toFixed(0)}px)">${lab || ''}</i>`);
    }
    const tags = [];
    const add = (x, z, label, cls, showD) => {
      const b = (Math.atan2(x - this.pos.x, -(z - this.pos.z)) * 180) / Math.PI;
      const rel = ((b - hdg + 540) % 360) - 180;
      const d = Math.hypot(x - this.pos.x, z - this.pos.z) * 1000;
      if (d < 3) return;
      const px = Math.max(-58, Math.min(58, rel)) * pxDeg;
      tags.push(`<em class="${cls}${Math.abs(rel) > 58 ? ' off' : ''}" style="left:calc(50% + ${px.toFixed(0)}px);top:18px">${label}${showD ? `<small>${fmtDist(d)}</small>` : ''}</em>`);
    };
    const pole = w.poleXZ();
    add(pole.x, pole.z, 'POLE', 'tl', true);
    if (this.walkTo) add(this.walkTo.x, this.walkTo.z, '▼', 'tw', true);
    document.getElementById('mw-tape').innerHTML = marks.join('') + tags.join('');

    const ll = w.coordAt(this.pos.x, this.pos.z);
    const sl = v.slopeAt(this.pos.x, this.pos.z) ?? 0;
    const slCls = sl >= 30 ? 'crit' : sl >= 20 ? 'warn' : '';
    const sun = v.sun || { elevation: 0, azimuth: 0 };
    document.getElementById('mw-left').innerHTML = `
      <div class="hk">SURFACE · ${w.site?.shortName?.toUpperCase() || 'MOON'}</div>
      <div class="row"><span>Position</span><b>${fmtLat(ll.lat)} ${fmtLon(ll.lon)}</b></div>
      <div class="row"><span>Elevation</span><b>${fmtNum(v.elevAt(this.pos.x, this.pos.z))} m</b></div>
      <div class="row"><span>Slope here</span><b class="${slCls}">${sl.toFixed(1)}°</b></div>
      <div class="row"><span>Walked</span><b>${fmtDist(this.walked)}</b></div>
      ${this.o2Row()}`;
    document.getElementById('mw-right').innerHTML = `
      <div class="hk">SKY</div>
      <div class="row"><span>Grid heading</span><b>${String(Math.round(hdg) % 360).padStart(3, '0')}°</b></div>
      <div class="row"><span>Sun elevation</span><b class="${w.sunIsSurvey() ? 'warn' : ''}">${sun.elevation.toFixed(1)}°${w.sunIsSurvey() ? ' · survey' : ''}</b></div>
      <div class="row"><span>Sun azimuth</span><b>${sun.azimuth.toFixed(0)}°</b></div>
      <div class="row"><span>Earth</span><b>${w.earthElevation().toFixed(1)}° (mean)</b></div>
      <div class="row"><span>Gravity</span><b>1.62 m/s²</b></div>`;
  }
}

/** A small Earth disc for the sky: a plain blue-white circle, not a map of Earth. */
function earthTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(26, 26, 2, 32, 32, 30);
  grd.addColorStop(0, '#dfefff');
  grd.addColorStop(0.55, '#5b8fd6');
  grd.addColorStop(1, '#1d3c78');
  g.fillStyle = grd;
  g.beginPath();
  g.arc(32, 32, 29, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
