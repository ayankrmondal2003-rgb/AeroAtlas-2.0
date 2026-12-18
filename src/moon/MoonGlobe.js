// Lunar globe (orbit view of the Moon), the counterpart of the Mars OrbitView.
//
// - Colour: LROC WAC mosaic via NASA SVS CGI Moon Kit (appearance, not science).
// - Relief: LOLA ldem_64 (64 px/deg); elevation layer and readout from the same data, resampled.
// - The explored regions (LOLA 5 m site DEMs) are outlined on the surface at their true
//   polar-stereographic footprints; only those can be entered. Everything else is view-only.
// - Lighting is display lighting that follows the camera (so the poles are readable), not
//   the real Sun: at the south pole the real Sun only grazes the horizon.
import * as THREE from 'three';
import { starVert, starFrag } from '../orbit/shaders.js';
import { llToVec, vecToLL, lerpAngle, damp, ease, Tweens, DEG, fmtLat, fmtLon, fmtNum } from '../lib/geo.js';
import { url, loadTexture } from '../core/assets.js';
import { polarStereoForward, polarStereoInverse } from './polar.js';

export const R_MOON_KM = 1737.4;
const MIN_ALT = 0.06;  // moon radii (~104 km)
const MAX_ALT = 6.0;
const MAX_SITES = 8;
export const PMAX = Math.PI / 2 - 0.002; // camera pitch limit: the explored regions sit within 5° of the pole
const _inv = new THREE.Matrix4();
const _ray = new THREE.Raycaster();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();

export const MOON_GLOBE_LAYERS = [
  { id: 'visible', key: '1', name: 'Visible colour', src: 'LRO LROC WAC mosaic · NASA SVS (appearance, not science)' },
  { id: 'topo', key: '2', name: 'Topography', src: 'LRO LOLA · 64 px/deg (≈0.5 km)' },
];

const vert = /* glsl */ `
varying vec2 vUv;
varying vec3 vObjN;
varying vec3 vWorldPos;
varying vec3 vWorldN;
void main() {
  vUv = uv;
  vObjN = normalize(position);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const frag = /* glsl */ `
precision highp float;
uniform sampler2D uColor, uNormal, uTopo, uCapColor, uCapNormal, uCapTopo;
uniform float uCapEdge, uCapRho; // south polar cap: edge latitude, stereographic radius (km)
uniform float wVis, wTopo, uGrid, uTime, uNormalStrength, uSites, uFocus;
uniform vec3 uSunObj;
uniform vec4 uBox[${MAX_SITES}];   // site footprints, polar-stereo km: x0 y0 x1 y1
uniform int uNBox;
uniform int uSel;
uniform float uR;                  // sphere radius, km
varying vec2 vUv;
varying vec3 vObjN;
varying vec3 vWorldPos;
varying vec3 vWorldN;

void main() {
  float lon = vUv.x * 360.0 - 180.0;
  float lat = vUv.y * 180.0 - 90.0;
  vec3 cVis = texture2D(uColor, vUv).rgb;
  vec3 cTopo = texture2D(uTopo, vUv).rgb;
  vec3 nt = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
  float lr = radians(lon);

  // south polar cap: the equirectangular maps pinch at the pole, so blend in a polar
  // stereographic reprojection of the same data (sampled unconditionally: smooth derivatives)
  float cc = radians(90.0 + lat);
  float crho = 2.0 * uR * tan(cc * 0.5);
  vec2 cuv = vec2(0.5 + crho * sin(lr) / (2.0 * uCapRho), 0.5 + crho * cos(lr) / (2.0 * uCapRho));
  vec3 kVis = texture2D(uCapColor, cuv).rgb;
  vec3 kTopo = texture2D(uCapTopo, cuv).rgb;
  vec3 knt = texture2D(uCapNormal, cuv).xyz * 2.0 - 1.0;
  float cw = 1.0 - smoothstep(uCapEdge - 2.0, uCapEdge, lat);
  cVis = mix(cVis, kVis, cw);
  cTopo = mix(cTopo, kTopo, cw);
  nt = mix(nt, knt, cw);
  vec3 albedo = cVis * wVis + cTopo * wTopo;

  vec3 N = normalize(vObjN);
  vec3 E = normalize(vec3(-sin(lr), 0.0, -cos(lr)));
  vec3 Nn = cross(N, E);
  vec3 n = normalize(E * nt.x * uNormalStrength + Nn * nt.y * uNormalStrength + N * max(nt.z, 0.2));
  float ndl = max(dot(n, uSunObj), 0.0);
  float mu = dot(N, uSunObj);
  float lit = ndl * smoothstep(-0.1, 0.2, mu) * 1.25 + 0.035;
  float instrument = 0.42 + 0.7 * max(dot(n, normalize(N + uSunObj * 0.6)), 0.0);
  vec3 col = albedo * mix(lit, instrument, wTopo * 0.85);

  // graticule (10 deg) + polar rings every 1 deg south of 80S when close
  vec2 g = vec2(lon, lat) / 10.0;
  vec2 gd = abs(fract(g - 0.5) - 0.5) / max(fwidth(g), 1e-4);
  float line = 1.0 - min(min(gd.x, gd.y), 1.0);
  col = mix(col, vec3(0.62, 0.78, 1.0), line * uGrid * 0.35);

  // explored regions: true footprints of the LOLA 5 m site DEMs (south polar stereographic)
  if (uSites > 0.001 && lat < -80.0) {
    float c = radians(90.0 + lat);
    float rho = 2.0 * uR * tan(c * 0.5);
    vec2 p = vec2(rho * sin(lr), rho * cos(lr));
    vec2 px = max(fwidth(p), vec2(1e-4));
    for (int i = 0; i < ${MAX_SITES}; i++) {
      if (i >= uNBox) break;
      vec4 b = uBox[i];
      vec2 lo = (p - b.xy) / px, hi = (b.zw - p) / px;
      float inside = step(0.0, lo.x) * step(0.0, lo.y) * step(0.0, hi.x) * step(0.0, hi.y);
      float edge = inside * (1.0 - smoothstep(0.0, 2.0, min(min(lo.x, lo.y), min(hi.x, hi.y))));
      vec3 sc = i == uSel ? vec3(1.0, 0.85, 0.55) : vec3(0.37, 0.83, 1.0);
      float pulse = i == uSel ? 0.6 + 0.4 * sin(uTime * 3.0) : 1.0;
      col = mix(col, sc * 0.9, inside * 0.22 * uSites);
      col = mix(col, sc * 1.5, edge * pulse * uSites);
    }
  }
  // focus ring around the south pole explored area
  if (uFocus > 0.001) {
    float ang = 90.0 + lat;
    float fw = max(fwidth(ang), 1e-4);
    float ring = 1.0 - smoothstep(0.0, 1.5 * fw, abs(ang - 5.4));
    col = mix(col, vec3(0.37, 0.83, 1.0) * 1.3, ring * uFocus * 0.7);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export class MoonGlobe {
  constructor(world) {
    this.world = world;
    this.app = world.app;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.002, 3000);
    this.tweens = new Tweens();
    this.spin = 0.6;
    this.spinVel = 0;
    this.pitch = -0.55;
    this.pitchVel = 0;
    this.alt = 3.0;
    this.altTarget = 3.0;
    this.lastUser = -10;
    this.time = 0;
    this.layer = 'visible';
    this.weights = { visible: 1, topo: 0 };
    this.grid = 0.3;
    this.autoSpin = true;
    this.mode = 'free';
    this.pointer = new THREE.Vector2(-9, -9);
    this.target = null; // site the camera is locked on
    this.pushIn = 0;
    this.pushOut = 0;
  }

  /** planet yaw that brings (lat, lon) to face the camera (camera sits on +Z) */
  spinFor(ll) {
    const p = llToVec(ll.lat, ll.lon);
    return -Math.atan2(p.x, p.z);
  }

  async build(sites) {
    const meta = await fetch(url('moon/globe/globe.json')).then((r) => { if (!r.ok) throw Error('globe.json missing: run scripts/build_moon_globe.py'); return r.json(); });
    this.meta = meta;
    const maxAniso = this.app.renderer.capabilities.getMaxAnisotropy();
    const lite = this.app.tier.lite;
    // decoded off the main thread: an 8k map decoded on first draw froze the fly-in
    const load = (f, srgb) => loadTexture(url(`moon/globe/${f}`)).then((t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      t.anisotropy = Math.min(8, maxAniso);
      return t;
    });
    const cap = meta.southCap;
    const loadCap = (f, srgb) => load(f, srgb).then((t) => { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; });
    const [color, normal, topo, elev, capColor, capNormal, capTopo] = await Promise.all([
      // same tiers as the Mars globe: 8k on high-end GPUs, 4k by default, 2k on phones
      load(lite ? meta.color.files['2k'] : (this.app.tier.name === 'high' && meta.color.files['8k']) || meta.color.files['4k'], true),
      load((this.app.tier.name === 'high' && meta.elevation.normals?.['8k']) || meta.elevation.normal, false),
      load(meta.elevation.topo, true),
      loadElev(url(`moon/globe/${meta.elevation.grid}`)),
      loadCap(cap.color, true), loadCap(cap.normal, false), loadCap(cap.topo, true),
    ]);
    this.tex = { color, normal, topo, capColor, capNormal, capTopo };
    this.elev = elev;

    this.scene.add(this.makeStars());
    this.sites = sites.slice(0, MAX_SITES).map((r) => ({ ...r, obj: llToVec(r.center.lat, r.center.lon, 1.002) }));
    const boxes = this.sites.map((r) => new THREE.Vector4(r.bounds.x0 / 1000, r.bounds.y0 / 1000, r.bounds.x1 / 1000, r.bounds.y1 / 1000));
    while (boxes.length < MAX_SITES) boxes.push(new THREE.Vector4(0, 0, -1, -1));
    this.uniforms = {
      uColor: { value: color }, uNormal: { value: normal }, uTopo: { value: topo },
      uCapColor: { value: capColor }, uCapNormal: { value: capNormal }, uCapTopo: { value: capTopo },
      uCapEdge: { value: cap.edgeLat }, uCapRho: { value: cap.rhoMaxKm },
      wVis: { value: 1 }, wTopo: { value: 0 }, uGrid: { value: this.grid }, uTime: { value: 0 },
      uNormalStrength: { value: 1 }, uSunObj: { value: new THREE.Vector3(0, 0, 1) },
      uBox: { value: boxes }, uNBox: { value: this.sites.length }, uSel: { value: -1 }, uR: { value: R_MOON_KM },
      uSites: { value: 1 }, uFocus: { value: 0 },
    };
    this.planet = new THREE.Mesh(new THREE.SphereGeometry(1, ...this.app.tier.sphere),
      new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: this.uniforms }));
    this.scene.add(this.planet);

    // site markers
    const labels = this.app.labels;
    this.markers = this.sites.map((s) => {
      const item = labels.add('moonglobe', {
        className: 'active', world: new THREE.Vector3(),
        html: `<div class="dot"></div><div class="lb">${esc(shortName(s.name))}<small>EXPLORABLE · LOLA 5 m</small></div>
          <div class="card"><b>${esc(s.name)}</b>A ${fmtNum(s.sizeKm)} × ${fmtNum(s.sizeKm)} km LOLA 5 m/px elevation model near the lunar south pole. Click to land and explore it in 3D.<em>${fmtLat(s.center.lat)} ${fmtLon(s.center.lon)} · elevation ${fmtNum(s.elevationM[0])} … ${fmtNum(s.elevationM[1])} m</em></div>`,
        onClick: () => this.world.landOn(s.id),
        occlude: (it) => this.occluded(it.world),
        priority: 8,
      });
      item.obj = s.obj;
      return item;
    });
    const pole = labels.add('moonglobe', {
      className: 'fiction', world: new THREE.Vector3(),
      html: '<div class="dot"></div><div class="lb">SOUTH POLE<small>explored regions</small></div><div class="card"><b>Lunar south pole</b>Permanently shadowed craters here may hold water ice: the target region of NASA’s Artemis programme. The outlined squares are the areas mapped at 5 m that you can explore.</div>',
      onClick: () => this.focusSouthPole(), occlude: (it) => this.occluded(it.world), priority: 3,
    });
    pole.obj = llToVec(-90, 0, 1.002);
    this.markers.push(pole);
  }

  makeStars() {
    const n = this.app.tier.stars, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    let a = 11;
    const rnd = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = 800, s = Math.sqrt(1 - u * u);
      pos.set([Math.cos(th) * s * r, u * r, Math.sin(th) * s * r], i * 3);
      const b = Math.pow(rnd(), 6) * 0.9 + 0.12;
      col.set([b, b * 0.98, b * 0.95], i * 3);
      size[i] = 1.2 + Math.pow(rnd(), 10) * 5.5;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.starUniforms = { uTime: { value: 0 }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } };
    return new THREE.Points(g, new THREE.ShaderMaterial({
      vertexShader: starVert, fragmentShader: starFrag, uniforms: this.starUniforms,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
  }

  dispose() {
    this.scene.traverse((o) => { o.geometry?.dispose(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => x.dispose()); });
    for (const t of Object.values(this.tex || {})) t.dispose();
    this.app.labels.clear('moonglobe');
  }

  occluded(world, pad = 0.0) {
    const cam = this.camera.position;
    const toP = world.clone().sub(cam);
    const len = toP.length();
    toP.normalize();
    const b = cam.dot(toP);
    const c = cam.lengthSq() - (1 - pad) ** 2;
    const disc = b * b - c;
    if (disc < 0) return false;
    const tHit = -b - Math.sqrt(disc);
    return tHit > 0 && tHit < len - 0.004;
  }

  setLayer(id) { if (id in this.weights) this.layer = id; }

  /** elevation (m, LOLA, 1737.4 km sphere) at lat/lon from the 1024×512 grid */
  elevAt(lat, lon) {
    const W = 1024, H = 512;
    const x = Math.floor(((((lon + 180) % 360) + 360) % 360) / 360 * W) % W;
    const y = Math.min(H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * H)));
    return this.elev[y * W + x] - 32768;
  }

  // ------------------------------------------------------------------ input
  onWheel(e) {
    if (this.mode === 'transit') return;
    const dy = e.deltaY * (e.deltaMode === 1 ? 30 : 1);
    this.lastUser = this.time;
    if (dy < 0 && this.alt <= MIN_ALT * 1.05 && this.target) {
      this.pushIn += -dy;
      if (this.pushIn > 240) { this.pushIn = 0; this.world.landOn(this.target.id); }
      return;
    }
    if (dy > 0 && this.alt >= MAX_ALT * 0.98) {
      this.pushOut += dy;
      if (this.pushOut > 320) { this.pushOut = 0; this.world.exit(); }
      return;
    }
    this.pushIn = Math.max(0, this.pushIn - Math.abs(dy) * 0.5);
    this.pushOut = 0;
    this.altTarget = THREE.MathUtils.clamp(this.altTarget * Math.exp(dy * 0.0014), MIN_ALT, MAX_ALT);
  }

  onDrag(dx, dy) {
    if (this.mode === 'transit') return;
    const k = 0.0042 * Math.min(1, this.alt * 0.6 + 0.08);
    this.spinVel = dx * k * 60;
    this.pitchVel = dy * k * 60;
    this.spin += dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, -PMAX, PMAX);
    this.lastUser = this.time;
    this.mode = 'free';
  }

  onKeyPan() {}

  onPointerMove(x, y) {
    this.pointer.set((x / this.app.w) * 2 - 1, -(y / this.app.h) * 2 + 1);
  }

  // ------------------------------------------------------------------ flights
  async flyTo(ll, alt, dur) {
    this.mode = 'transit';
    const s0 = this.spin, p0 = this.pitch, a0 = this.alt;
    const s1 = this.spinFor(ll), p1 = THREE.MathUtils.clamp(ll.lat * DEG, -PMAX, PMAX);
    dur = dur ?? 1.2 + Math.min(2.2, Math.abs(Math.log(a0 / alt)) * 0.55);
    await this.tweens.add(dur, (t) => {
      this.spin = lerpAngle(s0, s1, t);
      this.pitch = THREE.MathUtils.lerp(p0, p1, t);
      this.alt = Math.exp(THREE.MathUtils.lerp(Math.log(a0), Math.log(alt), t));
    });
    this.altTarget = this.alt;
    this.mode = 'free';
    this.lastUser = this.time;
  }

  /** Frame all explored regions (their centroid in polar-stereographic space). */
  focusSouthPole() {
    this.autoSpin = false;
    if (!this.sites.length) return this.flyTo({ lat: -88, lon: 0 }, 0.3);
    const cx = this.sites.reduce((t, s) => t + (s.bounds.x0 + s.bounds.x1) / 2, 0) / this.sites.length;
    const cy = this.sites.reduce((t, s) => t + (s.bounds.y0 + s.bounds.y1) / 2, 0) / this.sites.length;
    const spread = Math.max(...this.sites.map((s) => Math.hypot((s.bounds.x0 + s.bounds.x1) / 2 - cx, (s.bounds.y0 + s.bounds.y1) / 2 - cy))) / 1000;
    return this.flyTo(polarStereoInverse(cx, cy), THREE.MathUtils.clamp((spread * 3.2 + 60) / R_MOON_KM, MIN_ALT * 1.5, 0.5));
  }

  /** From low orbit straight down to the hand-over altitude (km). */
  async dive(handoverKm, onAlt) {
    this.mode = 'transit';
    const a0 = this.alt, a1 = handoverKm / R_MOON_KM;
    await this.tweens.add(2.4, (t) => {
      this.alt = Math.exp(THREE.MathUtils.lerp(Math.log(a0), Math.log(a1), t));
      onAlt?.(this.alt * R_MOON_KM);
    }, ease.inOut);
  }

  /** Start at hand-over altitude above a site and climb back to a regional view. */
  async climb(site, handoverKm, onAlt) {
    this.mode = 'transit';
    this.spin = this.spinFor(site.center);
    this.pitch = THREE.MathUtils.clamp(site.center.lat * DEG, -PMAX, PMAX);
    const a0 = handoverKm / R_MOON_KM, a1 = 0.3;
    this.alt = a0;
    await this.tweens.add(2.6, (t) => {
      this.alt = Math.exp(THREE.MathUtils.lerp(Math.log(a0), Math.log(a1), t));
      onAlt?.(this.alt * R_MOON_KM);
    }, ease.out);
    this.altTarget = this.alt;
    this.mode = 'free';
    this.lastUser = this.time;
  }

  // ------------------------------------------------------------------ frame
  update(dt) {
    this.time += dt;
    this.tweens.update(dt);
    const idle = this.time - this.lastUser;
    if (this.mode !== 'transit') {
      this.alt = THREE.MathUtils.lerp(this.alt, this.altTarget, damp(dt, 6));
      if (idle > 0.05) {
        this.spin += this.spinVel * dt;
        this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchVel * dt, -PMAX, PMAX);
        this.spinVel *= Math.exp(-dt * 3);
        this.pitchVel *= Math.exp(-dt * 3);
      }
      if (this.autoSpin && idle > 2.5 && this.alt > 0.8) this.spin += dt * 0.03 * Math.min(1, (idle - 2.5) / 2);
    }
    const dist = 1 + this.alt;
    // the camera's "up" leans off the pole axis near the poles so lookAt never degenerates
    this.camera.position.set(0, Math.sin(this.pitch) * dist, Math.cos(this.pitch) * dist);
    this.camera.up.set(0, Math.cos(this.pitch), -Math.sin(this.pitch));
    this.camera.lookAt(0, 0, 0);
    this.camera.near = Math.max(0.0005, this.alt * 0.25);
    this.camera.updateProjectionMatrix();

    this.planet.rotation.y = this.spin;
    this.planet.updateMatrixWorld();
    _inv.copy(this.planet.matrixWorld).invert();
    // display lighting from the upper left of the view
    _q.set(-0.55, 0.45, 0.7).normalize().applyQuaternion(this.camera.quaternion);
    this.uniforms.uSunObj.value.copy(_q).transformDirection(_inv);

    for (const k of Object.keys(this.weights)) this.weights[k] = THREE.MathUtils.lerp(this.weights[k], k === this.layer ? 1 : 0, damp(dt, 5));
    const u = this.uniforms;
    u.wVis.value = this.weights.visible;
    u.wTopo.value = this.weights.topo;
    u.uTime.value = this.time;
    u.uGrid.value = THREE.MathUtils.lerp(u.uGrid.value, this.grid * THREE.MathUtils.smoothstep(0.04, 0.4, this.alt), damp(dt, 4));
    u.uNormalStrength.value = THREE.MathUtils.lerp(0.9, 1.5, THREE.MathUtils.smoothstep(1.0, 0.15, this.alt));
    u.uFocus.value = THREE.MathUtils.lerp(u.uFocus.value, this.alt > 0.5 ? 1 : 0, damp(dt, 3));

    // lock onto the explored site nearest the view centre when close
    const camDir = this.camera.position.clone().normalize();
    let best = null, bestAng = 1e9;
    for (const s of this.sites) {
      const w = s.obj.clone().applyMatrix4(this.planet.matrixWorld);
      const ang = Math.acos(THREE.MathUtils.clamp(w.dot(camDir), -1, 1)) / DEG;
      if (ang < bestAng) { bestAng = ang; best = s; }
    }
    this.target = this.alt < 0.12 && bestAng < 1.4 ? best : null;
    u.uSel.value = this.target ? this.sites.indexOf(this.target) : -1;
    this.starUniforms.uTime.value = this.time;
    for (const mk of this.markers) mk.world.copy(mk.obj).applyMatrix4(this.planet.matrixWorld);
    // site labels crowd each other until close to the pole
    const near = this.alt < 0.5;
    this.markers.forEach((mk, i) => { mk.hiddenByUser = i < this.sites.length ? !near : near; });
  }

  pick() {
    _ray.setFromCamera(this.pointer, this.camera);
    const o = _ray.ray.origin, d = _ray.ray.direction;
    const b = o.dot(d), c = o.lengthSq() - 1, disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0) return null;
    _p.copy(o).addScaledVector(d, t);
    _inv.copy(this.planet.matrixWorld).invert();
    return vecToLL(_p.applyMatrix4(_inv));
  }

  /** The explored site under the cursor, if any (by its true footprint). */
  siteAt(ll) {
    if (!ll || ll.lat > -80) return null;
    const p = polarStereoForward(ll.lat, ll.lon);
    return this.sites.find((s) => p.x >= s.bounds.x0 && p.x <= s.bounds.x1 && p.y >= s.bounds.y0 && p.y <= s.bounds.y1) || null;
  }

  readout() {
    const ll = this.pick();
    const out = [['ALT', `${fmtNum(this.alt * R_MOON_KM)} km`]];
    if (ll) {
      out.push(['LAT', fmtLat(ll.lat)], ['LON', fmtLon(ll.lon)], ['ELEV', `${fmtNum(this.elevAt(ll.lat, ll.lon))} m`]);
      const s = this.siteAt(ll);
      if (s) out.push(['SITE', shortName(s.name)]);
    }
    return out;
  }
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shortName = (name) => String(name).replace(/\s*\(.*\)\s*$/, '');

/** (m + 32768) packed as R*256+G → Int32Array of the raw values */
async function loadElev(src) {
  const blob = await fetch(src).then((r) => r.blob());
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const out = new Int32Array(c.width * c.height);
  for (let i = 0; i < out.length; i++) out[i] = (px[i * 4] << 8) | px[i * 4 + 1];
  bmp.close?.();
  return out;
}
