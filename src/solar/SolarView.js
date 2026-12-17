// Solar-system overview: the top level above Mars and the Moon.
//
// - Planet positions for the displayed date come from JPL's approximate Keplerian elements
//   (ephemeris.js); the Moon from its mean longitude plus the main periodic terms.
// - Sizes and distances are compressed so everything fits on one screen: NOT to scale.
// - Every body spins continuously. Spin rates are sped up and compressed so each one visibly
//   turns; the sense of rotation and the axial tilts are real (Venus and Uranus turn backwards).
// - Only Mars and the Moon can be entered (they have NASA orbital and surface data in the app).
//   The other planets are view-only, with illustrative Solar System Scope textures (CC BY 4.0).
import * as THREE from 'three';
import { heliocentric, moonLongitude } from './ephemeris.js';
import { damp, ease, fmtNum } from '../lib/geo.js';
import { url } from '../core/assets.js';

const DEG = Math.PI / 180;
const SSS = 'Solar System Scope · CC BY 4.0 · illustrative';
export const SOLAR_BODIES = [
  { id: 'sun', name: 'Sun', kind: 'Star', radiusKm: 695700, rotH: 609.12, tilt: 7.25, tex: 'solar/2k_sun.jpg', src: SSS },
  { id: 'mercury', name: 'Mercury', kind: 'Rocky planet', radiusKm: 2439.7, rotH: 1407.6, tilt: 0.03, yearD: 87.97, tex: 'solar/2k_mercury.jpg', src: SSS },
  { id: 'venus', name: 'Venus', kind: 'Rocky planet', radiusKm: 6051.8, rotH: 5832.5, tilt: 177.36, yearD: 224.7, tex: 'solar/2k_venus_atmosphere.jpg', src: `${SSS} · cloud tops` },
  { id: 'earth', name: 'Earth', kind: 'Rocky planet', radiusKm: 6371.0, rotH: 23.934, tilt: 23.44, yearD: 365.256, tex: 'solar/2k_earth_daymap.jpg', src: SSS },
  { id: 'moon', name: 'Moon', kind: "Earth's moon", parent: 'earth', radiusKm: 1737.4, rotH: 655.72, tilt: 6.68, yearD: 27.32, tex: 'moon/globe/color_2k.jpg', src: 'LRO LROC WAC · NASA SVS', explorable: true, enterAlt: 3.0 },
  { id: 'mars', name: 'Mars', kind: 'Rocky planet', radiusKm: 3389.5, rotH: 24.623, tilt: 25.19, yearD: 686.98, tex: null, src: 'Viking MDIM 2.1 · NASA Ames', explorable: true, enterAlt: 3.4 },
  { id: 'jupiter', name: 'Jupiter', kind: 'Gas giant', radiusKm: 69911, rotH: 9.925, tilt: 3.13, yearD: 4332.59, tex: 'solar/2k_jupiter.jpg', src: SSS },
  { id: 'saturn', name: 'Saturn', kind: 'Gas giant', radiusKm: 58232, rotH: 10.656, tilt: 26.73, yearD: 10759.22, tex: 'solar/2k_saturn.jpg', src: SSS, rings: [1.239, 2.27] },
  { id: 'uranus', name: 'Uranus', kind: 'Ice giant', radiusKm: 25362, rotH: 17.24, tilt: 97.77, yearD: 30688.5, tex: 'solar/2k_uranus.jpg', src: SSS },
  { id: 'neptune', name: 'Neptune', kind: 'Ice giant', radiusKm: 24622, rotH: 16.11, tilt: 28.32, yearD: 60182, tex: 'solar/2k_neptune.jpg', src: SSS },
];
export const ORBIT_SPEEDS = [0, 0.25, 1, 5, 20]; // simulated days per second

// display scale (scene units): compressed, not to scale
// Planet sizes are compressed (power 0.45) so the giants don't swamp the view. The Moon is shown at
// its true size next to Earth instead (1737.4 / 6371 km = 0.27): the pair reads at real proportion.
export const dispRadius = (b) => (b.id === 'sun' ? 3.0 : b.parent ? 0.36 * (b.radiusKm / 6371) : 0.36 * (b.radiusKm / 6371) ** 0.45);
export const dispDist = (au) => 7 + 8.5 * Math.sqrt(au);
const MOON_DIST = 0.66; // Earth-Moon, scene units
/** Display spin rate [rad/s]: real ratios compressed so the slowest still visibly turns. */
export const spinRate = (b) => 0.5 * (24 / b.rotH) ** 0.35;

const _v = new THREE.Vector3();
const _ray = new THREE.Raycaster();

export class SolarView {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, app.w / app.h, 0.01, 5000);
    this.pointer = new THREE.Vector2(-9, -9);
    this.simMs = Date.now();
    this.speedIdx = 2;
    this.showOrbits = true;
    this.focus = 'sun';
    this.fpos = new THREE.Vector3();
    this.cam = { dist: 78, az: 0.6, el: 0.5 };
    this.camT = { ...this.cam };
    this.anim = null;
    this.lastUser = -10;
    this.time = 0;
    this.pushIn = 0;
    this.pushOut = 0;
    this.mode = 'free';
    this.built = false;
  }

  get body() { return this.bodies.get(this.focus); }

  async build() {
    if (this.built) return;
    const app = this.app, s = this.scene;
    const loader = new THREE.TextureLoader();
    const load = (f) => new Promise((res, rej) => loader.load(url(f), (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      res(t);
    }, undefined, () => rej(new Error(`texture ${f}`))));
    const own = new Set();
    const texs = await Promise.all(SOLAR_BODIES.map((b) => (b.tex ? load(b.tex).then((t) => { own.add(t); return t; }) : Promise.resolve(app.assets.tex.g_color))));
    const ringTex = await load('solar/2k_saturn_ring_alpha.png');
    own.add(ringTex);
    this.ownTex = [...own];

    s.add(new THREE.AmbientLight(0xffffff, 0.05));
    const sunLight = new THREE.PointLight(0xfff4e6, 3.2, 0, 0);
    s.add(sunLight);
    s.add(this.stars());

    this.bodies = new Map();
    this.meshes = [];
    const sphere = new THREE.SphereGeometry(1, 64, 32);
    SOLAR_BODIES.forEach((b, i) => {
      const r = dispRadius(b);
      const pivot = new THREE.Object3D();
      const tilt = new THREE.Object3D();
      tilt.rotation.z = b.tilt * DEG;
      const mat = b.id === 'sun'
        ? new THREE.MeshBasicMaterial({ map: texs[i], color: 0xffffff })
        : new THREE.MeshLambertMaterial({ map: texs[i] });
      const mesh = new THREE.Mesh(sphere, mat);
      mesh.scale.setScalar(r);
      mesh.userData.id = b.id;
      tilt.add(mesh);
      pivot.add(tilt);
      if (b.rings) tilt.add(this.ring(r * b.rings[0], r * b.rings[1], ringTex));
      if (!b.parent) s.add(pivot);
      this.meshes.push(mesh);
      this.bodies.set(b.id, { ...b, r, pivot, tiltGroup: tilt, mesh, pos: pivot.position, spin: Math.random() * 6 }); // b.tilt stays the angle in degrees
    });
    // the Moon rides on Earth's pivot (without Earth's tilt)
    const earth = this.bodies.get('earth'), moon = this.bodies.get('moon');
    earth.pivot.add(moon.pivot);
    // explorable, so its orbit is drawn like Mars's: orange. Zoomed far out the real orbit shrinks
    // below a pixel, so a ring of fixed on-screen size takes over and keeps the Moon highlighted.
    this.moonOrbit = this.circle(MOON_DIST, 0xff8a3d, 0.75);
    this.moonHalo = this.circle(1, 0xff8a3d, 0.75);
    this.moonHalo.visible = false;
    earth.pivot.add(this.moonOrbit, this.moonHalo);
    s.add(this.glow());

    this.orbitLines = new THREE.Group();
    for (const b of this.bodies.values()) {
      if (b.id === 'sun' || b.parent) continue;
      this.orbitLines.add(this.orbitLine(b.id, b.explorable ? 0xff8a3d : 0x8a8f99, b.explorable ? 0.75 : 0.28));
    }
    s.add(this.orbitLines);

    this.addLabels();
    this.place();
    this.fpos.copy(this.body.pos);
    this.built = true;
  }

  stars() {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const n = 3500, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      pos.set([s * Math.cos(t) * 2000, u * 2000, s * Math.sin(t) * 2000], i * 3);
      const k = 0.35 + 0.65 * rnd() ** 3, w = rnd();
      col.set([k * (0.85 + 0.15 * w), k * 0.9, k * (1.05 - 0.2 * w)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
  }

  glow() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,236,200,0.9)');
    gr.addColorStop(0.25, 'rgba(255,190,110,0.35)');
    gr.addColorStop(1, 'rgba(255,150,60,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.ownTex.push(t);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sp.scale.setScalar(16);
    return sp;
  }

  ring(inner, outer, tex) {
    const g = new THREE.RingGeometry(inner, outer, 160, 1);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (Math.hypot(p.getX(i), p.getY(i)) - inner) / (outer - inner), 0.5);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  circle(r, color, opacity) {
    const pts = [];
    for (let i = 0; i < 128; i++) { const a = (i / 128) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, 0, -Math.sin(a) * r)); }
    return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  }

  /** The planet's orbit (ellipse in the ecliptic), traced from the same elements as its position. */
  orbitLine(id, color, opacity) {
    const pts = [];
    const yearMs = this.bodies.get(id).yearD * 86400000;
    for (let i = 0; i < 256; i++) {
      const h = heliocentric(id, this.simMs + (i / 256) * yearMs);
      const d = dispDist(h.r);
      pts.push(new THREE.Vector3(Math.cos(h.lon * DEG) * d, 0, -Math.sin(h.lon * DEG) * d));
    }
    return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  }

  addLabels() {
    const labels = this.app.labels;
    labels.clear('solar');
    this.labelItems = [];
    for (const b of this.bodies.values()) {
      const sub = b.explorable ? `EXPLORABLE · ${this.app.touch ? 'tap' : 'click'} to ${b.id === 'mars' ? 'visit' : 'land'}` : b.id === 'sun' ? 'our star' : 'view only';
      const card = b.explorable
        ? `<b>${b.name}</b>${b.id === 'mars' ? 'Real NASA orbital maps, Jezero crater and the Perseverance landing zone in 3D.' : "Real LRO maps of the whole Moon, and four 5 m terrain models at the south pole you can walk."}<em>Zoom in to explore</em>`
        : `<b>${b.name}</b>${b.kind}. View only: Aero Atlas has no surface data to explore here.`;
      const it = labels.add('solar', {
        className: b.explorable ? 'active' : b.id === 'sun' ? 'fiction' : 'locked',
        html: `<div class="dot"></div><div class="lb">${b.name}<small>${sub}</small></div><div class="card">${card}</div>`,
        world: new THREE.Vector3(), onClick: () => this.onBody(b.id),
        occlude: (item) => this.behindSun(item.world), priority: b.id === 'mars' ? 9 : b.explorable ? 8 : b.id === 'sun' ? 6 : 4, // Mars keeps its name if it overlaps the Moon's
      });
      it.body = b;
      this.labelItems.push(it);
    }
  }

  behindSun(p) {
    const cam = this.camera.position;
    _v.copy(p).sub(cam);
    const len = _v.length();
    _v.divideScalar(len);
    const b = cam.dot(_v), c = cam.lengthSq() - 9, disc = b * b - c;
    if (disc < 0) return false;
    const t = -b - Math.sqrt(disc);
    return t > 0 && t < len;
  }

  dispose() {
    this.scene.traverse((o) => { o.geometry?.dispose(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => x.dispose()); });
    for (const t of this.ownTex || []) t.dispose();
    this.app.labels.clear('solar');
    this.built = false;
  }

  // ------------------------------------------------------------------ simulation
  /** Put every body where it is at simMs. */
  place() {
    for (const b of this.bodies.values()) {
      if (b.id === 'sun') continue;
      if (b.parent) {
        const lon = moonLongitude(this.simMs) * DEG;
        b.pivot.position.set(Math.cos(lon) * MOON_DIST, 0, -Math.sin(lon) * MOON_DIST);
        b.lon = lon;
        continue;
      }
      const h = heliocentric(b.id, this.simMs);
      const d = dispDist(h.r);
      b.pivot.position.set(Math.cos(h.lon * DEG) * d, 0, -Math.sin(h.lon * DEG) * d);
      b.au = h.r;
      b.lonDeg = h.lon;
    }
  }

  worldPos(id, out = new THREE.Vector3()) {
    return this.bodies.get(id).pivot.getWorldPosition(out);
  }

  /** Closest camera distance for a body; for Mars and the Moon it matches their own globe views. */
  minDist(id = this.focus) {
    const b = this.bodies.get(id);
    return b.explorable ? b.r * (1 + b.enterAlt) : b.id === 'sun' ? 9 : b.r * (b.rings ? 5.5 : 2.6);
  }

  update(dt) {
    this.time += dt;
    if (!this.built) return;
    this.simMs += ORBIT_SPEEDS[this.speedIdx] * 86400000 * dt;
    this.place();
    for (const b of this.bodies.values()) {
      if (b.parent) { b.mesh.rotation.y = b.lon + Math.PI; continue; } // tidally locked: one face to Earth
      b.spin += spinRate(b) * dt;
      b.mesh.rotation.y = b.spin;
    }
    this.orbitLines.visible = this.showOrbits;

    // camera
    if (this.anim) {
      const a = this.anim;
      a.t = Math.min(1, a.t + dt / a.dur);
      const k = ease.inOut(a.t);
      this.worldPos(this.focus, _v);
      this.fpos.copy(a.from).lerp(_v, k);
      this.cam.dist = Math.exp(THREE.MathUtils.lerp(Math.log(a.d0), Math.log(a.d1), k));
      this.cam.az = THREE.MathUtils.lerp(a.az0, a.az1, k);
      this.cam.el = THREE.MathUtils.lerp(a.el0, a.el1, k);
      Object.assign(this.camT, this.cam);
      if (a.t >= 1) { this.anim = null; this.mode = 'free'; a.resolve(); }
    } else {
      this.worldPos(this.focus, this.fpos);
      if (this.time - this.lastUser > 5) this.camT.az += dt * 0.025; // slow drift when idle
      const k = damp(dt, 6);
      this.cam.dist = Math.exp(THREE.MathUtils.lerp(Math.log(this.cam.dist), Math.log(this.camT.dist), k));
      this.cam.az = THREE.MathUtils.lerp(this.cam.az, this.camT.az, k);
      this.cam.el = THREE.MathUtils.lerp(this.cam.el, this.camT.el, k);
    }
    const { dist, az, el } = this.cam;
    this.camera.position.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).multiplyScalar(dist).add(this.fpos);
    this.camera.lookAt(this.fpos);
    this.updateMoonHalo();

    for (const it of this.labelItems) {
      const b = it.body;
      this.worldPos(b.id, it.world);
      it.world.y += b.r * 1.15;
    }
  }

  /** Keep the Moon's orange orbit at least ~14 px across on screen, like Mars's orbit. */
  updateMoonHalo() {
    if (!this.moonHalo) return;
    const d = this.camera.position.distanceTo(this.worldPos('earth', _v));
    const perPx = (2 * d * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) / Math.max(1, this.app.h);
    const r = 14 * perPx;
    const halo = r > MOON_DIST * 1.05;
    this.moonHalo.visible = halo;
    this.moonOrbit.visible = !halo;
    if (halo) this.moonHalo.scale.setScalar(r);
  }

  // ------------------------------------------------------------------ camera
  flyTo({ focus = this.focus, dist, az = this.cam.az, el = this.cam.el }, dur = 2.4) {
    this.focus = focus;
    this.mode = 'transit';
    // shortest way round
    let az1 = az;
    while (az1 - this.cam.az > Math.PI) az1 -= Math.PI * 2;
    while (az1 - this.cam.az < -Math.PI) az1 += Math.PI * 2;
    return new Promise((resolve) => {
      this.anim = { t: 0, dur, from: this.fpos.clone(), d0: this.cam.dist, d1: dist, az0: this.cam.az, az1, el0: this.cam.el, el1: el, resolve };
    });
  }

  /** Camera azimuth that looks at a body's sunlit side (slightly off the Sun line). */
  sunSideAz(id) {
    this.worldPos(id, _v);
    return Math.atan2(-_v.x, -_v.z) + 0.55;
  }

  focusOn(id) {
    if (this.mode === 'transit') return;
    this.lastUser = this.time;
    const b = this.bodies.get(id);
    const dist = id === 'sun' ? 78 : b.explorable ? this.minDist(id) * 2.2 : this.minDist(id) * 1.8;
    this.flyTo({ focus: id, dist, az: id === 'sun' ? this.cam.az : this.sunSideAz(id), el: id === 'sun' ? 0.5 : 0.22 }, 2.2)
      .then(() => this.app.mode === 'solar' && this.renderHud());
    this.renderHud(id);
  }

  overview(dur = 3.2) {
    return this.flyTo({ focus: 'sun', dist: 78, el: 0.5 }, dur);
  }

  /** Snap the camera close to a body (used when arriving from its own globe). */
  arrive(id) {
    this.anim = null;
    this.focus = id;
    this.place();
    this.worldPos(id, this.fpos);
    const az = this.sunSideAz(id);
    Object.assign(this.cam, { dist: this.minDist(id), az, el: 0.18 });
    Object.assign(this.camT, this.cam);
    this.update(0);
  }

  // ------------------------------------------------------------------ input
  onWheel(e) {
    if (this.mode === 'transit') return;
    const dy = e.deltaY * (e.deltaMode === 1 ? 30 : 1);
    this.lastUser = this.time;
    const b = this.body, min = this.minDist();
    if (dy < 0 && b.explorable && this.camT.dist <= min * 1.02) {
      this.pushIn += -dy;
      if (this.pushIn > 240) { this.pushIn = 0; this.enterBody(b.id); }
      return;
    }
    this.pushIn = Math.max(0, this.pushIn - Math.abs(dy) * 0.5);
    // zooming far out from a planet hands the focus back to the Sun
    if (dy > 0 && this.focus !== 'sun' && this.camT.dist > 30) {
      const p = this.camera.position, len = p.length();
      this.focus = 'sun';
      this.fpos.set(0, 0, 0);
      Object.assign(this.cam, { dist: len, az: Math.atan2(p.x, p.z), el: Math.asin(p.y / len) });
      Object.assign(this.camT, this.cam);
      this.renderHud();
    }
    this.camT.dist = THREE.MathUtils.clamp(this.camT.dist * Math.exp(dy * 0.0014), min, 190);
  }

  onDrag(dx, dy) {
    if (this.mode === 'transit') return;
    this.lastUser = this.time;
    this.camT.az -= dx * 0.005;
    this.camT.el = THREE.MathUtils.clamp(this.camT.el + dy * 0.004, -1.45, 1.45);
  }

  onPointerMove(x, y) {
    this.pointer.set((x / this.app.w) * 2 - 1, -(y / this.app.h) * 2 + 1);
  }

  pick() {
    _ray.setFromCamera(this.pointer, this.camera);
    const hit = _ray.intersectObjects(this.meshes, false)[0];
    return hit ? hit.object.userData.id : null;
  }

  onClick() {
    const id = this.pick();
    if (id) this.onBody(id);
  }

  /** Click on a body or its label: focus it; a second click on Mars or the Moon goes in. */
  onBody(id) {
    if (this.app.busy || this.mode === 'transit') return;
    const b = this.bodies.get(id);
    if (b.explorable && this.focus === id) { this.enterBody(id); return; }
    this.focusOn(id);
  }

  onKey(k) {
    if (k === ' ') { this.speedIdx = this.speedIdx ? 0 : 2; this.renderHud(); return true; }
    if (k === ',' || k === '.') { this.speedIdx = THREE.MathUtils.clamp(this.speedIdx + (k === '.' ? 1 : -1), 0, ORBIT_SPEEDS.length - 1); this.renderHud(); return true; }
    if (k === 'o') { this.showOrbits = !this.showOrbits; this.renderHud(); return true; }
    if (k === 'enter') { if (this.body.explorable) this.enterBody(this.focus); else this.focusOn('mars'); return true; }
    if (k === 'escape' || k === 'backspace') { if (this.focus !== 'sun') this.focusOn('sun'); return true; }
    const n = +k;
    if (k >= '0' && k <= '9') { const order = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'moon']; this.focusOn(order[n]); return true; }
    return false;
  }

  readout() {
    const b = this.body;
    const out = [['DATE', new Date(this.simMs).toISOString().slice(0, 10)], ['ORBITS', speedLabel(this.speedIdx)], ['FOCUS', b.name]];
    if (b.au) out.push(['FROM SUN', `${b.au.toFixed(2)} AU`]);
    const hov = this.pick();
    if (hov && hov !== this.focus) out.push(['UNDER CURSOR', this.bodies.get(hov).name]);
    return out;
  }

  // ------------------------------------------------------------------ transitions
  /** ☉ Solar system: from anywhere in the app. */
  async enter() {
    const app = this.app;
    if (app.busy || app.fade || app.mode === 'solar') return;
    if (app.mode === 'moon') { await app.moon.exit(); if (app.mode === 'solar' || app.mode === 'moon') return; }
    if (app.mode === 'crater' || app.mode === 'site') await app.goTo('orbit');
    if (app.mode !== 'orbit' || app.busy) return;
    app.busy = true;
    try {
      app.planner?.stopSim();
      app.hud.closeSheet();
      app.hud.reticle(false);
      app.hud.prompt(null);
      if (!this.built) {
        app.hud.prompt('<span class="big">SOLAR SYSTEM</span>LOADING PLANET MAPS');
        await this.build();
        app.resize();
        app.hud.prompt(null);
      }
      app.hud.clearPanels();
      this.arrive('mars');
      app.sound?.whoosh?.(2.6);
      await app.crossfadeTo(app.orbit, this, 1.3);
      app.setActive(this, 'solar');
      this.renderHud();
      app.hud.caption('THE SOLAR SYSTEM', `Planets are where they are on ${new Date(this.simMs).toISOString().slice(0, 10)}, not to scale. Only Mars and the Moon can be explored: ${app.touch ? 'tap' : 'click'} one, then zoom in.`, 6500);
      await this.overview(3.4);
      if (app.mode === 'solar') this.renderHud();
    } catch (e) {
      console.error(e);
      app.hud.prompt(null);
      app.hud.toast(`COULD NOT LOAD THE SOLAR SYSTEM · ${String(e.message || e).toUpperCase()}`, 5000);
      if (app.mode === 'orbit') app.hud.renderOrbit(app.orbit);
    } finally {
      app.busy = false;
    }
  }

  async enterBody(id) {
    if (id === 'mars') return this.enterMars();
    if (id === 'moon') return this.enterMoon();
  }

  async enterMars() {
    const app = this.app;
    if (app.busy || app.fade || app.mode !== 'solar') return;
    app.busy = true;
    try {
      app.hud.clearPanels();
      app.hud.prompt('<span class="big">MARS</span>APPROACHING ORBIT');
      const d = this.minDist('mars');
      await this.flyTo({ focus: 'mars', dist: d, az: this.sunSideAz('mars'), el: 0.18 }, this.focus === 'mars' ? 1.0 : 2.6);
      app.sound?.whoosh?.(2.4);
      const o = app.orbit;
      o.alt = o.altTarget = 3.4;
      o.mode = 'free';
      o.update(0);
      await app.crossfadeTo(this, o, 1.2);
      app.hud.prompt(null);
      app.setActive(o, 'orbit');
      app.hud.renderOrbit(o);
      app.hud.toast('MARS · NASA ORBITAL DATA');
    } finally {
      app.busy = false;
    }
  }

  async enterMoon() {
    const app = this.app;
    if (app.busy || app.fade || app.mode !== 'solar') return;
    app.busy = true;
    app.hud.clearPanels();
    await this.flyTo({ focus: 'moon', dist: this.minDist('moon'), az: this.sunSideAz('moon'), el: 0.18 }, this.focus === 'moon' ? 1.0 : 2.8);
    app.busy = false;
    await app.moon.enter();
    if (app.mode === 'solar') this.renderHud(); // not entitled, or failed to load
  }

  /** Back from the Moon: called by MoonWorld.exit once the crossfade has landed here. */
  afterReturn(id) {
    this.renderHud();
    this.flyTo({ focus: id, dist: this.minDist(id) * 3.5, el: 0.3 }, 2.4).then(() => this.app.mode === 'solar' && this.renderHud());
  }

  // ------------------------------------------------------------------ HUD
  updatePrompt() {
    const hud = this.app.hud, b = this.body;
    hud.reticle(false);
    if (this.mode === 'transit') return;
    const tap = this.app.touch;
    if (b.explorable) {
      const near = this.camT.dist <= this.minDist() * 1.6;
      hud.prompt(near
        ? `<span class="big">${b.name.toUpperCase()}</span>${tap ? 'PINCH OR TAP' : 'SCROLL OR CLICK'} TO ${b.id === 'mars' ? 'GO INTO ORBIT' : 'GO TO THE LUNAR GLOBE'}<span class="chev">▼</span>`
        : `ZOOM IN TO EXPLORE ${b.id === 'moon' ? 'THE MOON' : b.name.toUpperCase()}`);
    } else if (b.id !== 'sun') hud.prompt(`${b.name.toUpperCase()} · VIEW ONLY`);
    else hud.prompt(null);
  }

  renderCrumbs(c) {
    c.innerHTML = '';
    const mk = (text, cls, fn) => { const b = document.createElement('button'); b.textContent = text; b.className = cls; b.onclick = fn; c.appendChild(b); };
    mk('☉ Solar system', 'on', () => this.focusOn('sun'));
    if (this.focus !== 'sun') {
      const s = document.createElement('span'); s.className = 'sep'; s.textContent = '›'; c.appendChild(s);
      mk(this.body.name, '', () => {});
    }
  }

  renderHud(id = this.focus) {
    const app = this.app, hud = app.hud, b = this.bodies.get(id);
    hud.setCrumbs('solar');
    hud.sheetLabel('SOLAR');
    hud.infoTab(true);
    const day = b.rotH < 48 ? `${b.rotH.toFixed(1)} h` : `${fmtNum(b.rotH / 24)} days`;
    const retro = b.tilt > 90 ? ' · backwards' : '';
    const year = b.id === 'sun' ? null : b.parent ? `${b.yearD} days around Earth` : b.yearD < 1000 ? `${fmtNum(b.yearD)} days` : `${(b.yearD / 365.256).toFixed(1)} years`;
    const action = b.explorable
      ? `<div class="btn-row"><button class="btn primary" id="sol-enter">▼ ${b.id === 'mars' ? 'EXPLORE MARS' : 'GO TO THE MOON'}</button></div>`
      : b.id === 'sun' ? '' : '<div class="assump">View only: there is no surface data to explore here in Aero Atlas.</div>';
    const rows = SOLAR_BODIES.map((s) => `
      <button class="row ${s.explorable ? 'active' : ''} ${s.id === id ? 'on' : ''}" data-body="${s.id}">
        <span class="ic">${s.id === 'sun' ? '☉' : s.id === 'moon' ? '☾' : '●'}</span>
        <span><div class="nm">${s.name}</div><div class="ds">${s.kind}${s.explorable ? ' · NASA data' : ''}</div></span>
        <span class="rt">${s.explorable ? 'EXPLORE' : 'VIEW'}</span>
      </button>`).join('');
    hud.left.innerHTML = `
      <div class="sec">
        <div class="sec-h">Overview <span class="tag">NOT TO SCALE</span></div>
        <div class="title-xl">${id === 'sun' ? 'THE SOLAR SYSTEM' : b.name.toUpperCase()}</div>
        <div class="sub">${id === 'sun'
    ? 'The Sun and its eight planets, placed where they are on the date shown. Sizes and distances are squeezed so everything fits on one screen. Only Mars and the Moon can be entered.'
    : `${b.kind}${b.explorable ? '. Explorable with real NASA data.' : '.'}`}</div>
        ${id === 'sun' ? '' : `<div class="kv">
          <span class="k">Radius</span><span class="v">${fmtNum(b.radiusKm)} km</span>
          <span class="k">Day (one turn)</span><span class="v">${day}${retro}</span>
          ${year ? `<span class="k">${b.parent ? 'Orbit' : 'Year'}</span><span class="v">${year}</span>` : ''}
          <span class="k">Axial tilt</span><span class="v">${b.tilt}°</span>
          ${b.au ? `<span class="k">From the Sun now</span><span class="v">${b.au.toFixed(2)} AU</span>` : ''}
          <span class="k">Map</span><span class="v">${b.src}</span>
        </div>`}
        ${action}
      </div>
      <div class="sec">
        <div class="sec-h">Bodies</div>
        <div class="rows">${rows}</div>
      </div>`;
    const en = document.getElementById('sol-enter');
    if (en) en.onclick = () => { hud.closeSheet(); this.enterBody(id); };
    hud.left.querySelectorAll('[data-body]').forEach((el) => { el.onclick = () => { hud.closeSheet(); this.onBody(el.dataset.body); }; });

    const speeds = ORBIT_SPEEDS.map((v, i) => `<button class="btn ${i === this.speedIdx ? 'primary' : 'ghost'}" data-speed="${i}">${speedLabel(i)}</button>`).join('');
    hud.right.innerHTML = `
      <div class="sec">
        <div class="sec-h">Time</div>
        <div class="kv"><span class="k">Date shown</span><span class="v" id="sol-date">${new Date(this.simMs).toISOString().slice(0, 10)}</span></div>
        <div class="btn-row">${speeds}</div>
        <div class="btn-row"><button class="btn ghost" id="sol-now">RESET TO TODAY</button></div>
      </div>
      <div class="sec">
        <div class="sec-h">Display</div>
        <div class="layer ${this.showOrbits ? 'on' : ''}" id="sol-orbits"><span class="box"></span><span class="nm">Orbits</span><span class="key">O</span></div>
        <div class="assump">Not to scale: sizes and distances are compressed. Spin is sped up so every body visibly turns; the direction of spin and the axial tilts are real, so Venus and Uranus turn backwards. Tilts lean one fixed way rather than toward each planet's true pole direction.</div>
      </div>
      <div class="sec">
        <div class="sec-h">Sources</div>
        <div class="assump">Positions: JPL approximate Keplerian elements (Standish, valid 1800–2050), projected onto the ecliptic; the Moon from its mean longitude plus the main periodic terms.<br>Mars: Viking MDIM 2.1 (NASA Ames). Moon: LRO LROC WAC via NASA's Scientific Visualization Studio.<br>Sun and the other planets: Solar System Scope textures, CC BY 4.0, based on NASA imagery; unmapped areas are filled in artistically and colours are enhanced.</div>
      </div>`;
    hud.right.querySelectorAll('[data-speed]').forEach((el) => { el.onclick = () => { this.speedIdx = +el.dataset.speed; this.renderHud(); }; });
    document.getElementById('sol-orbits').onclick = () => { this.showOrbits = !this.showOrbits; this.renderHud(); };
    document.getElementById('sol-now').onclick = () => { this.simMs = Date.now(); this.renderHud(); };
    hud.hints(`<kbd>CLICK</kbd> a planet <kbd>DRAG</kbd> orbit <kbd>SCROLL</kbd> zoom <kbd>0-9</kbd> jump <kbd>SPACE</kbd> pause orbits <kbd>, .</kbd> speed <kbd>O</kbd> orbits <kbd>ENTER</kbd> explore`);
  }

  /** Per frame: keep the date in the panel moving. */
  frame() {
    if (this.time - (this.dateAt || 0) < 0.25) return;
    this.dateAt = this.time;
    const el = document.getElementById('sol-date');
    if (el) el.textContent = new Date(this.simMs).toISOString().slice(0, 10);
  }
}

function speedLabel(i) {
  const v = ORBIT_SPEEDS[i];
  return v === 0 ? 'PAUSED' : v < 1 ? `${v * 24} h/s` : `${v} d/s`;
}
