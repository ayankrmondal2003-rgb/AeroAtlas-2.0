// The Moon, explorable like Mars, but only where NASA has measured it at high resolution:
// the LOLA 5 m/px south-pole site DEMs installed by scripts/build_moon_sites.py.
//
// Each site is one real DEM footprint (16–20 km square) rendered with the same TerrainView
// as the Jezero tiles. Nothing outside a footprint is drawn or invented: there is no lunar
// globe, imagery or illumination layer in this build, and the panels say so.
//
// GPU memory: only the site on screen is kept. Leaving the Moon frees it, so the Mars demo
// runs exactly as before.
import * as THREE from 'three';
import { TerrainView } from '../terrain/TerrainView.js';
import { url, heightFromBlob, loadTexture } from '../core/assets.js';
import { validateLunarManifest, MOON } from '../environments/moon.js';
import { fmtNum, fmtLat, fmtLon } from '../lib/geo.js';
import { polarStereoInverse, polarStereoForward, maxSunElevationDeg, sunVector } from './polar.js';
import { MoonWalk } from './MoonWalk.js';
import { MoonGlobe, MOON_GLOBE_LAYERS, R_MOON_KM, PMAX } from './MoonGlobe.js';
import { MoonPlanner } from './MoonPlanner.js';
import { MoonJournal } from './MoonJournal.js';

const TOP = Math.PI / 2 - 0.0015;
const SURVEY_EL = 25;
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const MOON_LAYERS = [
  { id: 'visible', key: '1', name: 'Shaded relief', src: 'Lit from the LOLA 5 m DEM, with ambient occlusion · not imagery' },
  { id: 'relief', key: '4', name: 'Shaded relief instead of photo', src: 'Lit from the LOLA 5 m DEM, with ambient occlusion · not imagery', photoOnly: true },
  { id: 'elev', key: '2', name: 'Elevation', src: 'LOLA DEM, 5 m/px (1737.4 km sphere)' },
  { id: 'slope', key: '3', name: 'Slope hazard', src: 'Derived from the LOLA DEM' },
  { id: 'contour', key: '5', name: 'Contours', src: 'from DEM' },
  { id: 'holo', key: '6', name: 'Holo mode', src: 'display style' },
  { id: 'illum', name: 'Illumination / permanent shadow', src: 'Not in this build', locked: true },
];

/** Short label for a site, e.g. "Shackleton rim". */
const shortName = (name) => String(name).replace(/\s*\(.*\)\s*$/, '');

/** The layer list for a site: with an LROC photo, layer 1 is the photograph. */
export function moonLayers(manifest) {
  const ph = manifest?.detail?.photo;
  return MOON_LAYERS.filter((l) => !l.photoOnly || ph).map((l) => (l.id === 'visible' && ph
    ? { ...l, name: 'LROC photo', src: `LRO NAC average mosaic · ${ph.cellSizeM.toFixed(1)} m/px · real photograph` }
    : l));
}

export class MoonWorld {
  constructor(app) {
    this.app = app;
    this.index = null;
    this.view = null;
    this.site = null; // { id, name, shortName, manifest, center:{x,y}, lat, lon }
    this.sun = { az: 135, el: SURVEY_EL, real: false };
    this.walk = new MoonWalk(this);
    this.journal = new MoonJournal(this);
    this.planner = new MoonPlanner(this);
    this.walkStart = null;
    this.maxWalkSlope = 30;
    this.returnTo = null;
    this.plans = new Map(); // regionId -> { xz, stops } from the Mission Ops Moon planner
    this.greyTex = solidTex(158, 158, 158, THREE.SRGBColorSpace); // uniform regolith grey: no albedo data
    this.blackTex = solidTex(0, 0, 0, THREE.NoColorSpace);
  }

  get active() { return this.app.mode === 'moon'; }

  async loadIndex() {
    if (this.index) return this.index;
    try {
      const r = await fetch(url('moon/index.json'));
      const j = r.ok ? await r.json() : { regions: [] };
      this.index = (j.regions || []).filter((x) => x.has3d);
    } catch { this.index = []; }
    return this.index;
  }

  // ------------------------------------------------------------------ coordinates
  coordAt(x, z) {
    const c = this.site.center;
    return polarStereoInverse(c.x + x * 1000, c.y - z * 1000);
  }

  /** The south pole in this tile's world frame (km); usually outside the tile. */
  poleXZ() {
    const c = this.site.center;
    return { x: -c.x / 1000, z: c.y / 1000 };
  }

  maxSunEl() { return maxSunElevationDeg(this.site?.lat ?? -89.5); }
  sunIsSurvey() { return this.sun.el > this.maxSunEl() + 0.05; }

  sunDir() {
    const s = sunVector(this.sun.az, this.sun.el);
    return { vec: new THREE.Vector3(s.x, s.y, s.z), elevation: s.elevation, azimuth: s.azimuth };
  }

  /** Mean direction of the Earth: over longitude 0 (grid azimuth 0), as high as the colatitude. */
  earthElevation() {
    const p = this.walk.active ? this.walk.pos : { x: 0, z: 0 };
    return 90 - Math.abs(this.coordAt(p.x, p.z).lat);
  }
  earthDir() { const e = sunVector(0, this.earthElevation()); return new THREE.Vector3(e.x, e.y, e.z); }

  baseFov() { return this.app.site?.camera.fov ?? 40; }

  // ------------------------------------------------------------------ loading
  async buildView(entry) {
    const view = await this.assembleView(entry, await this.loadSite(entry));
    await this.warm(view);
    return view;
  }

  /**
   * Download and decode a site's files. Everything here is off the main thread (fetch,
   * bitmap decode), so it can run while the globe is still flying.
   */
  async loadSite(entry) {
    const manifest = await fetch(url(entry.manifest)).then((r) => { if (!r.ok) throw Error(`${entry.manifest}: HTTP ${r.status}`); return r.json(); });
    const errs = validateLunarManifest(manifest);
    if (errs.length) throw Error(errs.join('; '));
    if (!manifest.detail?.normal) throw Error('site was built without 3D detail maps: rerun scripts/build_moon_sites.py');
    const dir = entry.manifest.replace(/terrain\.json$/, '');
    const maxAniso = this.app.renderer.capabilities.getMaxAnisotropy();
    const prep = (t) => {
      t.colorSpace = THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.anisotropy = Math.min(8, maxAniso);
      return t;
    };
    const ph = manifest.detail.photo;
    const phFile = ph && (this.app.tier.name === 'high' ? ph.files.hi : ph.files['4k']);
    const [heightBlob, normal, slope, albedo, photo] = await Promise.all([
      fetch(url(dir + manifest.heightmap)).then((r) => { if (!r.ok) throw Error(`${manifest.heightmap}: HTTP ${r.status}`); return r.blob(); }),
      loadTexture(url(dir + manifest.detail.normal)).then(prep),
      loadTexture(url(dir + manifest.detail.slope)).then(prep),
      // regolith grey x ambient occlusion from the same DEM (older builds: flat grey)
      manifest.detail.albedo ? loadTexture(url(dir + manifest.detail.albedo)).then((t) => { prep(t); t.colorSpace = THREE.SRGBColorSpace; return t; }) : null,
      // real LROC NAC photograph cut on the same projected bounds (scripts/build_moon_photos.py)
      phFile ? loadTexture(url(dir + phFile)).then((t) => { prep(t); t.colorSpace = THREE.SRGBColorSpace; return t; }).catch((e) => { console.warn('LROC photo failed to load', e); return null; }) : null,
    ]);
    return { manifest, heightBlob, normal, slope, albedo, photo };
  }

  /** Build the 3D site from loadSite()'s files: CPU-heavy, so call it while the camera is still. */
  async assembleView(entry, { manifest, heightBlob, normal, slope, albedo, photo }) {
    const heights = await heightFromBlob(heightBlob);
    if (heights.length !== manifest.width * manifest.height) throw Error('heightmap size does not match manifest');
    const b = manifest.bounds, el = manifest.elevation;
    const meta = {
      width: manifest.width, height: manifest.height,
      // heights are quantised as offset + q * scale with q = 0..65534 (65535 = nodata)
      min: el.offset, max: el.offset + 65535 * el.scale,
      sizeM: [b.x1 - b.x0, b.y1 - b.y0], lon: [0, 1], lat: [0, 1],
    };
    this.site = {
      id: manifest.regionId, name: manifest.name, shortName: shortName(manifest.name), manifest,
      center: { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 },
      lat: manifest.geo?.center?.lat ?? entry.center?.lat, lon: manifest.geo?.center?.lon ?? entry.center?.lon,
    };
    // the real polar sun by default would leave most of the tile in shadow; start in a
    // clearly-labelled survey light and let the user switch to the real one
    const sizeKm = meta.sizeM[0] / 1000;
    const tier = this.app.tier;
    const view = new TerrainView(this.app, {
      id: 'moon', meta, heights, tex: { visible: photo || albedo || this.greyTex, normal, slope, thermal: this.blackTex }, pois: [],
      exag: 1.5, contour: [20, 100], gridKm: 1, dist: [0.12, sizeKm * 2.4], strata: 120,
      overview: { dist: sizeKm * 1.45, el: 0.8, az: 0.35 },
      lat0: this.site.lat, lon0: this.site.lon, slopeLim: [10, 20, 30],
      meshStep: tier.meshStep, shadowSteps: tier.shadowSteps,
      radiusKm: R_MOON_KM, skyCol: [0.30, 0.31, 0.34], fogCol: [0, 0, 0], fogK: 0, grey: true,
      sunDir: () => this.sunDir(), coordAt: (x, z) => this.coordAt(x, z),
    });
    view.photoTex = photo;
    view.reliefTex = albedo || this.greyTex;
    if (!photo) this.site.manifest = { ...manifest, detail: { ...manifest.detail, photo: undefined } };
    view.build();
    view.loadSlopeData();
    view.camera.aspect = this.app.w / this.app.h;
    view.camera.fov = this.baseFov();
    view.camera.updateProjectionMatrix();
    return view;
  }

  /**
   * Compile a view's shaders and upload its textures before it is shown, the way Mars warms
   * up behind the loading screen. Without this the first frame of a fade or dive does all of
   * it at once and the picture freezes for a second.
   */
  async warm(view) {
    const r = this.app.renderer;
    const frame = () => new Promise((res) => requestAnimationFrame(() => res()));
    view.update(0.016);
    // upload the big maps one per frame rather than all in a single long one
    const texs = new Set();
    view.scene.traverse((o) => {
      for (const m of [o.material].flat()) {
        if (!m) continue;
        for (const v of Object.values(m)) if (v?.isTexture) texs.add(v);
        for (const u of Object.values(m.uniforms || {})) for (const v of [u.value].flat()) if (v?.isTexture) texs.add(v);
      }
    });
    for (const t of texs) {
      if (!t.image || t.isRenderTargetTexture) continue;
      r.initTexture(t);
      await frame();
    }
    try { await r.compileAsync(view.scene, view.camera); } catch { /* older drivers: the render below compiles */ }
    const rt = this.warmRT ??= new THREE.WebGLRenderTarget(64, 64);
    const prev = r.getRenderTarget();
    r.setRenderTarget(rt);
    r.render(view.scene, view.camera);
    r.setRenderTarget(prev);
    await frame();
  }

  disposeView(v) {
    if (v && v === this.journal?.trackLine?.parent?.userData?.view) this.journal.dropView();
    if (!v) return;
    const kill = (root) => root.traverse((o) => {
      o.geometry?.dispose();
      const m = o.material;
      (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => x.dispose());
    });
    kill(v.scene);
    kill(v.bakeScene);
    v.shadowRT.dispose();
    v.bakeMat.uniforms.tHeight.value.dispose();
    v.cfg.tex.normal.dispose();
    for (const t of new Set([v.photoTex, v.reliefTex, v.cfg.tex.visible])) if (t && t !== this.greyTex) t.dispose();
    v.cfg.tex.slope.dispose();
    for (const m of [v.routeMat, v.routeGlowMat, v.routeFlowMat, v.directMat, v.lostMat]) m?.dispose();
    this.app.labels.clear('moon');
    this.marker = null;
    if (this.planner.sim) document.getElementById('wrist')?.classList.remove('show', 'warn', 'crit', 'dead');
    this.planner.sim = null;
    this.planner.simItem = null;
    this.planner.addMode = false;
  }

  // ------------------------------------------------------------------ transitions
  /** 'globe' (lunar orbit view) or 'site' (a LOLA 5 m terrain tile). */
  get level() { return this.globe && this.app.active === this.globe ? 'globe' : 'site'; }

  entitledOrToast() {
    const app = this.app;
    if (app.missionOps && !app.missionOps.entitled('moon')) {
      app.hud.toast('THE MOON NEEDS THE PRO PLAN · SEE MISSION OPS › PLAN & USAGE', 4200);
      return false;
    }
    return true;
  }

  syncLabels() {
    const on = this.active;
    this.app.labels.setVisible('moon', on && this.level === 'site');
    this.app.labels.setVisible('moonglobe', on && this.level === 'globe');
  }

  /** ☾ Moon: from anywhere on Mars to the lunar globe (or up to it from a site). */
  async enter() {
    const app = this.app;
    if (app.busy || app.fade) return;
    if (this.active) { if (this.level === 'site') await this.backToGlobe(); return; }
    if (!this.entitledOrToast()) return;
    const idx = await this.loadIndex();
    app.busy = true;
    try {
      app.planner?.stopSim();
      if (app.fpv?.active) app.fpv.exit();
      app.pin?.close();
      this.returnTo = { view: app.active, mode: app.mode };
      app.hud.closeSheet();
      app.hud.reticle(false);
      app.hud.prompt('<span class="big">TO THE MOON</span>LOADING LRO GLOBAL MAPS');
      const g = new MoonGlobe(this);
      await g.build(idx);
      this.globe = g;
      g.camera.aspect = app.w / app.h;
      g.camera.fov = app.orbit.camera.fov;
      g.camera.updateProjectionMatrix();
      g.spin = g.spinFor({ lat: 0, lon: 20 });
      await this.warm(g); // shaders + 8k maps on the GPU before the fade starts
      app.hud.prompt(null);
      app.hud.clearPanels();
      app.sound?.whoosh?.(2.4);
      const from = app.active;
      if (from instanceof TerrainView) from.mode = 'transit';
      await app.crossfadeTo(from, g, 1.4);
      if (from instanceof TerrainView) from.mode = 'idle';
      app.setActive(g, 'moon');
      this.renderGlobeHud();
      app.hud.caption('THE MOON', `${app.touch ? 'Drag' : 'Drag'} to spin it. The outlined squares at the south pole are the regions mapped at 5 m: ${app.touch ? 'tap' : 'click'} one to land.`, 6000);
    } catch (e) {
      console.error(e);
      app.hud.prompt(null);
      app.hud.toast(`COULD NOT LOAD THE MOON · ${String(e.message || e).toUpperCase()}`, 5000);
      this.globe?.dispose();
      this.globe = null;
      this.renderMars(app.mode);
    } finally {
      app.busy = false;
    }
  }

  /** From the globe: fly over an explored region, descend and hand over to its 3D terrain. */
  async landOn(regionId) {
    const app = this.app, g = this.globe;
    if (app.busy || app.fade || !g || this.level !== 'globe') return;
    const entry = this.index.find((r) => r.id === regionId);
    if (!entry) return;
    app.busy = true;
    const name = shortName(entry.name).toUpperCase();
    try {
      g.autoSpin = false;
      app.hud.clearPanels();
      app.hud.closeSheet();
      app.hud.reticle(true);
      // download and decode while flying (off the main thread); build and warm the 3D site
      // only once the globe has stopped, so none of that heavy work lands mid-flight
      const files = this.loadSite(entry);
      files.catch(() => {}); // awaited below; don't report it as unhandled meanwhile
      app.hud.prompt(`<span class="big">${esc(name)}</span>TARGET LOCKED · LOADING LOLA 5 M TERRAIN`);
      await g.flyTo(entry.center, 0.07);
      const view = await this.assembleView(entry, await files);
      await this.warm(view);
      const handover = app.fillDist(view);
      app.sound?.lock?.();
      app.sound?.whoosh?.(3);
      await g.dive(handover, (km) => app.hud.prompt(`<span class="big">ALT ${fmtNum(km)} KM</span>DESCENDING TO ${esc(name)}`));
      app.hud.prompt(null);
      app.hud.reticle(false);
      view.topDown(0, 0, handover);
      view.mode = 'transit';
      await app.crossfadeTo(g, view, 1.2);
      g.mode = 'free';
      await this.showSite(view, null);
    } catch (e) {
      console.error(e);
      g.mode = 'free';
      app.hud.prompt(null);
      app.hud.reticle(false);
      app.hud.toast(`COULD NOT LOAD LUNAR SITE · ${String(e.message || e).toUpperCase()}`, 5000);
      this.renderGlobeHud();
    } finally {
      app.busy = false;
    }
  }

  /** Switch straight from one site to another (site panel). */
  async openSite(regionId) {
    const app = this.app;
    if (app.busy || app.fade) return;
    if (this.level === 'globe') { await this.landOn(regionId); return; }
    const entry = this.index.find((r) => r.id === regionId);
    if (!entry || this.site?.id === entry.id) return;
    app.busy = true;
    const prev = this.view;
    try {
      if (this.walk.active) this.exitWalk();
      app.hud.closeSheet();
      app.hud.prompt(`<span class="big">NEXT SITE</span>LOADING LOLA TERRAIN · ${esc(entry.name.toUpperCase())}`);
      const view = await this.buildView(entry);
      app.hud.prompt(null);
      app.hud.clearPanels();
      view.topDown(0, 0, app.fillDist(view));
      view.mode = 'transit';
      prev.mode = 'transit';
      app.sound?.whoosh?.(2.4);
      await app.crossfadeTo(prev, view, 1.3);
      await this.showSite(view, prev);
    } catch (e) {
      console.error(e);
      app.hud.prompt(null);
      app.hud.toast(`COULD NOT LOAD LUNAR SITE · ${String(e.message || e).toUpperCase()}`, 5000);
      this.renderHud();
    } finally {
      app.busy = false;
    }
  }

  async showSite(view, prev) {
    const app = this.app;
    this.view = view;
    this.disposeView(prev);
    if (this.sun.real) this.sun.el = Math.round(this.maxSunEl() * 10) / 10; // keep the real sun real at the new latitude
    this.walkStart = null;
    this.marker = null;
    app.setActive(view, 'moon');
    view.mode = 'idle';
    view.pulse(0, 0);
    const plan = this.plans.get(this.site.id);
    if (plan) this.drawPlan(plan);
    const fly = view.flyTo(view.overview(), 2.6);
    this.settled = fly; // the route grid waits for this camera move (MoonPlanner.attach)
    this.renderHud();
    const attached = this.planner.attach(); // route grid loads in the background; the panel fills in when it is ready
    app.hud.toast(`${this.site.shortName.toUpperCase()} · LOLA 5 M PER PIXEL`);
    await fly;
    // like Jezero's marked traverse: open on the site's suggested EVA, so its route is in view
    await attached;
    if (this.view === view && this.level === 'site' && !this.walk.active && this.planner.isSuggested) await this.frameRoute(2);
  }

  /** Fly the camera to frame the route drawn on this site. */
  async frameRoute(seconds = 1.6) {
    const v = this.view, xz = v?.routeXZ;
    if (!xz || xz.length < 2) return;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of xz) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, o = v.overview();
    const dist = Math.min(o.dist, Math.max(1.6, Math.hypot(x1 - x0, z1 - z0) * 1.7));
    await v.flyTo({ ...o, target: new THREE.Vector3(cx, v.yAt(cx, cz), cz), dist }, seconds);
  }

  /** From a site back up to the lunar globe. */
  async backToGlobe() {
    const app = this.app, g = this.globe, v = this.view;
    if (app.busy || app.fade || !g || !v) return;
    if (this.walk.active) this.exitWalk();
    app.busy = true;
    try {
      app.hud.clearPanels();
      const D = app.fillDist(v);
      await v.flyTo({ target: new THREE.Vector3(0, v.yAt(0, 0), 0), dist: D, el: TOP, az: 0 }, 1.4);
      const site = this.index.find((r) => r.id === this.site.id);
      g.spin = g.spinFor(site.center);
      g.pitch = THREE.MathUtils.clamp(site.center.lat * Math.PI / 180, -PMAX, PMAX);
      g.alt = D / R_MOON_KM;
      g.mode = 'transit';
      g.update(0);
      await app.crossfadeTo(v, g, 1.0);
      app.setActive(g, 'moon');
      this.view = null;
      this.disposeView(v);
      this.renderGlobeHud();
      await g.climb(site, D, (km) => app.hud.prompt(km < 400 ? `<span class="big">ALT ${fmtNum(km)} KM</span>CLIMBING TO LUNAR ORBIT` : null));
      app.hud.prompt(null);
    } finally {
      app.busy = false;
    }
  }

  /** ESC / scroll out: walk → site → globe → Mars. */
  async exitUp() {
    if (this.walk.active) { this.exitWalk(); return; }
    if (this.level === 'site' && this.globe) await this.backToGlobe();
    else await this.exit();
  }

  /** Back to wherever on Mars the user came from. */
  async exit() {
    const app = this.app;
    if (!this.active || app.busy || app.fade) return;
    if (this.walk.active) this.exitWalk();
    app.busy = true;
    const back = this.returnTo || { view: app.orbit, mode: 'orbit' };
    app.hud.clearPanels();
    app.hud.prompt(null);
    const from = app.active;
    if (from instanceof TerrainView) await from.flyTo({ target: new THREE.Vector3(0, from.yAt(0, 0), 0), dist: app.fillDist(from), el: TOP, az: 0 }, 1.4);
    if (back.view instanceof TerrainView) back.view.mode = 'transit';
    if (back.mode === 'solar') app.solar.arrive('moon');
    await app.crossfadeTo(from, back.view, 1.1);
    if (back.view instanceof TerrainView) back.view.mode = 'idle';
    app.setActive(back.view, back.mode);
    this.renderMars(back.mode);
    const v = this.view;
    this.view = null;
    this.disposeView(v);
    this.globe?.dispose();
    this.globe = null;
    this.syncLabels();
    app.busy = false;
    if (back.mode === 'solar') app.solar.afterReturn('moon');
    else app.hud.toast('BACK ON MARS');
  }

  /** Where ◂ goes from the Moon: back to the solar system or to Mars, wherever the user came from. */
  get backName() { return this.returnTo?.mode === 'solar' ? 'Solar system' : 'Mars'; }

  renderMars(mode) {
    const app = this.app;
    if (mode === 'solar') app.solar.renderHud();
    else if (mode === 'orbit') app.hud.renderOrbit(app.orbit);
    else if (mode === 'crater') app.hud.renderTerrain(app.crater);
    else if (mode === 'site') app.hud.renderTerrain(app.site, () => app.hud.renderPlanner(app.planner));
  }

  enterWalk() {
    if (!this.view || this.app.busy) return;
    const s = this.walkStart || { x: 0, z: 0 };
    const sl = this.view.slopeAt(s.x, s.z) ?? 0;
    if (sl > this.maxWalkSlope) { this.app.hud.toast(`TOO STEEP TO STAND HERE · ${sl.toFixed(0)}° · PICK ANOTHER POINT`, 3600); return; }
    if (this.marker) this.marker.hiddenByUser = true;
    this.walk.enter(s.x, s.z);
  }

  exitWalk() {
    this.walk.exit();
    this.walkStart = { ...this.walk.pos };
    this.placeMarker(this.walkStart.x, this.walkStart.z);
    this.pickInfo();
  }

  // ------------------------------------------------------------------ input
  onClick() {
    if (this.walk.active) { this.walk.onClick(); return; }
    if (this.level === 'globe') {
      const g = this.globe;
      const site = g.siteAt(g.pick()) || g.target;
      if (site) this.landOn(site.id);
      return;
    }
    const p = this.view?.pick();
    if (!p) return;
    if (this.planner.addMode) { this.view.pulse(p.x, p.z); this.planner.addAt(p.x, p.z); return; }
    this.walkStart = { x: p.x, z: p.z };
    this.view.pulse(p.x, p.z);
    this.placeMarker(p.x, p.z);
    this.pickInfo();
    this.app.sound?.pin?.();
  }

  placeMarker(x, z) {
    if (!this.marker) {
      this.marker = this.app.labels.add('moon', {
        className: 'poi k-lz', html: '<div class="dot"></div><div class="lb">◎ SELECTED<small>F to walk from here</small></div>',
        world: new THREE.Vector3(), onClick: () => this.enterWalk(), priority: 8,
      });
    }
    this.marker.hiddenByUser = false;
    this.marker.xz = { x, z };
  }

  /** Per frame (moon mode): keep labels on the ground. */
  frame(dt = 0) {
    // journal on Moon sites (plan view and helmet walk), placed above the suit panel while walking
    const jOn = this.active && this.level === 'site' && !!this.view && !this.app.busy, jWalk = jOn && this.walk.active;
    if (jOn !== this.journalOn || jWalk !== this.journalWalk) { this.journalOn = jOn; this.journalWalk = jWalk; this.journal.setVisible(jOn); }
    const now = performance.now();
    if (jOn && now - (this.journalAt || 0) > 250) { this.journalAt = now; this.journal.position(); }
    const v = this.view;
    if (!v) return;
    if (this.level === 'site') this.planner.frame(dt);
    if (this.marker?.xz) this.marker.world.set(this.marker.xz.x, v.yAt(this.marker.xz.x, this.marker.xz.z) + v.markerLift(1.2), this.marker.xz.z);
    for (const it of this.planItems || []) it.world.set(it.xz.x, v.yAt(it.xz.x, it.xz.z) + v.markerLift(1), it.xz.z);
  }

  onKey(k) {
    if (this.level === 'globe') {
      const g = this.globe;
      if (k === '1' || k === '2') { g.setLayer(k === '1' ? 'visible' : 'topo'); this.renderGlobeHud(); return true; }
      if (k === 'g') { g.grid = g.grid > 0 ? 0 : 0.3; this.renderGlobeHud(); return true; }
      if (k === ' ') { g.autoSpin = !g.autoSpin; this.renderGlobeHud(); return true; }
      if (k === 'enter') { if (g.target) this.landOn(g.target.id); else g.focusSouthPole(); return true; }
      return /^[0-9]$/.test(k);
    }
    if (this.walk.active) {
      if (k === 'escape' || k === 'f') { this.exitWalk(); return true; }
      return this.walk.onKey(k);
    }
    if (k === 'f') { this.enterWalk(); return true; }
    if (k === ' ') { const p = this.planner; p.sim ? p.stopSim() : p.startSim(); return true; }
    if (k === 'escape' && this.planner.addMode) { this.planner.addMode = false; this.planner.render(); return true; }
    if (k === '4') { if (this.view?.photoTex) this.togglePhoto(); return true; } // photo <-> shaded relief
    if (k === '7') return true; // no rover-traverse layer on the Moon
    return false;
  }

  // ------------------------------------------------------------------ lunar route from Mission Ops
  /** Called by the Mission Ops Moon planner whenever it solves a route. */
  showPlan(regionId, manifest, path, stops) {
    const k = manifest.cellSizeM / 1000, W = manifest.width, H = manifest.height;
    const toXZ = ([c, r]) => ({ x: (c + 0.5 - W / 2) * k, z: (r + 0.5 - H / 2) * k });
    const plan = path && path.length > 1 ? { xz: path.filter((_, i) => i % 2 === 0 || i === path.length - 1).map(toXZ), stops: stops.map((s) => ({ ...toXZ([s.col, s.row]), name: s.name, suggested: !!s.suggested })) } : null;
    if (plan) this.plans.set(regionId, plan); else this.plans.delete(regionId);
    if (this.view && this.site?.id === regionId) this.drawPlan(plan);
  }

  drawPlan(plan) {
    const v = this.view;
    for (const it of this.planItems || []) it.hiddenByUser = true;
    this.planItems = [];
    if (!plan) { v.setRoute(null); return; }
    v.setRoute(plan.xz);
    const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    this.planItems = plan.stops.map((s, i) => {
      const name = s.suggested ? s.name : i === 0 ? 'START' : `STOP ${i}`;
      const it = this.app.labels.add('moon', {
        className: 'poi k-geology', html: `<div class="dot"></div><div class="lb">${esc(String(name).toUpperCase())}<small>${s.suggested ? `Suggested EVA · ${i === 0 ? 'start' : `stop ${i}`}` : 'Your plan'}</small></div>`,
        world: new THREE.Vector3(), priority: 4,
      });
      it.xz = s;
      return it;
    });
  }

  // ------------------------------------------------------------------ HUD
  /** Bottom-centre prompt while in Moon mode. */
  updatePrompt() {
    const hud = this.app.hud;
    if (this.level !== 'globe') {
      hud.reticle(false);
      hud.prompt(this.planner.addMode && !this.walk.active ? `${this.app.touch ? 'TAP' : 'CLICK'} THE TERRAIN TO ${this.planner.lunar?.stops.length ? 'ADD A STOP' : 'PLACE THE LANDER'}` : null);
      return;
    }
    const g = this.globe, tap = this.app.touch;
    hud.reticle(!!g.target);
    if (g.target) hud.prompt(`<span class="big">${esc(shortName(g.target.name).toUpperCase())}</span>EXPLORED REGION · ${tap ? 'PINCH OR TAP' : 'SCROLL OR CLICK'} TO LAND<span class="chev">▼</span>`);
    else if (g.alt < 0.5) hud.prompt(`ZOOM IN ON AN OUTLINED SQUARE TO LAND`);
    else hud.prompt(null);
  }

  renderGlobeHud() {
    const hud = this.app.hud, g = this.globe, meta = g.meta;
    hud.setCrumbs('moon');
    hud.sheetLabel('MOON');
    hud.infoTab(true);
    this.syncLabels();
    const rows = this.index.map((r) => `
      <button class="row active" data-land="${esc(r.id)}">
        <span class="ic">☾</span>
        <span><div class="nm">${esc(shortName(r.name))}</div><div class="ds">${fmtLat(r.center.lat)} ${fmtLon(r.center.lon)} · ${fmtNum(r.sizeKm)} km · LOLA 5 m</div></span>
        <span class="rt">LAND</span>
      </button>`).join('');
    hud.left.innerHTML = `
      <div class="sec">
        <div class="sec-h">Survey body <span class="tag">LRO · NASA</span></div>
        <div class="title-xl">THE MOON</div>
        <div class="sub">Global colour and elevation from NASA's Lunar Reconnaissance Orbiter. The whole Moon can be viewed; only the regions mapped at 5 m near the south pole can be landed on and walked.</div>
        <div class="kv">
          <span class="k">Radius</span><span class="v">1,737.4 km</span>
          <span class="k">Gravity</span><span class="v">${MOON.gravity} m/s²</span>
          <span class="k">Elevation range</span><span class="v">${fmtNum(meta.elevation.min)} … ${fmtNum(meta.elevation.max)} m</span>
          <span class="k">Lowest point</span><span class="v">${fmtLat(meta.deepestPoint.lat)} ${fmtLon(meta.deepestPoint.lon)}</span>
          <span class="k">Explorable</span><span class="v">${this.index.length} regions · south pole</span>
        </div>
        <div class="btn-row"><button class="btn primary" id="mg-pole">▼ Fly to the south pole</button><button class="btn ghost" id="mg-mars">◂ ${this.backName.toUpperCase()}</button></div>
      </div>
      <div class="sec">
        <div class="sec-h">Explored regions <span class="tag">${this.index.length}</span></div>
        <div class="rows">${rows}</div>
      </div>`;
    $('mg-pole').onclick = () => { hud.closeSheet(); g.focusSouthPole(); };
    $('mg-mars').onclick = () => { hud.closeSheet(); this.exit(); };
    hud.left.querySelectorAll('[data-land]').forEach((b) => { b.onclick = () => { hud.closeSheet(); this.landOn(b.dataset.land); }; });

    const layerRows = MOON_GLOBE_LAYERS.map((l) => `
      <div class="layer ${g.layer === l.id ? 'on' : ''}" data-glayer="${l.id}">
        <span class="box"></span><span><div class="nm">${l.name}</div><div class="src">${l.src}</div></span><span class="key">${l.key}</span>
      </div>`).join('');
    const legend = g.layer === 'topo' ? `<div class="legend"><div class="cap">Elevation (m, relative to a 1737.4 km sphere)</div><div class="ramp" style="background:linear-gradient(90deg,#0d366b,#184f95,#2a78d6,#5598e7,#9ec5f4,#eef6ff)"></div><div class="ticks"><span>${fmtNum(meta.elevation.min)}</span><span>${fmtNum((meta.elevation.min + meta.elevation.max) / 2)}</span><span>${fmtNum(meta.elevation.max)}</span></div></div>` : '';
    hud.right.innerHTML = `
      <div class="sec">
        <div class="sec-h">Orbital data layers</div>
        ${layerRows}
        ${legend}
      </div>
      <div class="sec">
        <div class="sec-h">Display</div>
        <div class="layer ${g.grid > 0 ? 'on' : ''}" id="mg-grid"><span class="box"></span><span class="nm">Lat / lon grid</span><span class="key">G</span></div>
        <div class="layer ${g.autoSpin ? 'on' : ''}" id="mg-spin"><span class="box"></span><span class="nm">Rotation</span><span class="key">SPACE</span></div>
      </div>
      <div class="sec">
        <div class="sec-h">Sources</div>
        <div class="assump">${esc(meta.color.credit)}. ${esc(meta.color.note)}.<br>${esc(meta.elevation.credit)}, ${meta.elevation.nativePxPerDeg} px/deg (≈${(Math.PI * 1737.4 / 180 / meta.elevation.nativePxPerDeg).toFixed(1)} km): good for the globe, far too coarse to walk. Explorable regions: LRO LOLA 5 m/px site DEMs, NASA GSFC PGDA product 78.<br>Lighting on the globe is display lighting that follows your view, not the real Sun.</div>
      </div>`;
    hud.right.querySelectorAll('[data-glayer]').forEach((d) => { d.onclick = () => { g.setLayer(d.dataset.glayer); this.renderGlobeHud(); }; });
    $('mg-grid').onclick = () => { g.grid = g.grid > 0 ? 0 : 0.3; this.renderGlobeHud(); };
    $('mg-spin').onclick = () => { g.autoSpin = !g.autoSpin; this.renderGlobeHud(); };
    hud.hints(`<kbd>DRAG</kbd> rotate <kbd>SCROLL</kbd> zoom <kbd>1-2</kbd> layers <kbd>G</kbd> grid <kbd>ENTER</kbd> south pole / land <kbd>ESC</kbd> back to ${this.backName.toLowerCase() === "mars" ? "Mars" : "the solar system"}`);
  }

  renderCrumbs(c) {
    c.innerHTML = '';
    const mk = (text, cls, fn) => { const b = document.createElement('button'); b.textContent = text; b.className = cls; b.onclick = fn; c.appendChild(b); };
    mk(this.returnTo?.mode === 'solar' ? '☉ Solar system' : '◂ Mars', 'world', () => this.exit());
    const s = document.createElement('span'); s.className = 'sep'; s.textContent = '│'; c.appendChild(s);
    if (this.level === 'globe') { mk('Moon', 'on', () => {}); return; }
    mk('Moon', '', () => this.backToGlobe());
    const s2 = document.createElement('span'); s2.className = 'sep'; s2.textContent = '›'; c.appendChild(s2);
    mk(this.site?.shortName || 'Site', 'on', () => this.view?.flyTo(this.view.overview(), 1.6));
  }

  renderHud() {
    const hud = this.app.hud;
    this.syncLabels();
    hud.setCrumbs('moon');
    hud.sheetLabel('MOON');
    hud.infoTab(true);
    this.renderLeft();
    this.renderRight();
    hud.hints('<kbd>CLICK</kbd> select point <kbd>F</kbd> walk <kbd>DRAG</kbd> orbit <kbd>SCROLL</kbd> zoom <kbd>1-3 5 6</kbd> layers <kbd>RMB</kbd> pan <kbd>ESC</kbd> up to the globe');
  }

  /** Site facts, the selected point and the other sites: shown under the Moonwalk planner. */
  siteSections() {
    const s = this.site, m = s.manifest, el = m.elevation;
    const sizeKm = (m.bounds.x1 - m.bounds.x0) / 1000;
    const poleKm = Math.hypot(s.center.x, s.center.y) / 1000;
    const rows = this.index.map((r) => `
      <button class="row ${r.id === s.id ? 'active' : ''}" data-moon-site="${esc(r.id)}">
        <span class="ic">☾</span>
        <span><div class="nm">${esc(shortName(r.name))}</div><div class="ds">${fmtLat(r.center.lat)} ${fmtLon(r.center.lon)} · ${fmtNum(r.sizeKm)} km square</div></span>
        <span class="rt">${r.id === s.id ? 'HERE' : 'OPEN'}</span>
      </button>`).join('');
    return `
      <div class="sec" id="mn-site-sec">
        <div class="sec-h">The Moon <span class="tag">SOUTH POLE · LRO LOLA</span></div>
        <div class="title-xl">${esc(s.shortName.toUpperCase())}</div>
        <div class="sub">Real laser-altimeter terrain from NASA's Lunar Reconnaissance Orbiter. Only the mapped site footprints can be explored; nothing outside them is drawn.</div>
        <div class="kv">
          <span class="k">Centre</span><span class="v">${fmtLat(s.lat)} ${fmtLon(s.lon)}</span>
          <span class="k">From the pole</span><span class="v">${poleKm.toFixed(1)} km</span>
          <span class="k">Footprint</span><span class="v">${fmtNum(sizeKm)} × ${fmtNum(sizeKm)} km</span>
          <span class="k">Elevation</span><span class="v">${fmtNum(el.min)} … ${fmtNum(el.max)} m</span>
          <span class="k">Relief</span><span class="v">${fmtNum(el.max - el.min)} m</span>
          <span class="k">Gravity</span><span class="v">${MOON.gravity} m/s² (Mars 3.71)</span>
        </div>
                <div class="btn-row"><button class="btn ghost" id="mn-globe">▲ MOON GLOBE</button><button class="btn ghost" id="mn-mars">◂ ${this.backName.toUpperCase()}</button></div>
      </div>
      <div class="sec">
        <div class="sec-h">Selected point</div>
        <div id="mn-pick"></div>
      </div>
      <div class="sec">
        <div class="sec-h">Explored sites <span class="tag">${this.index.length}</span></div>
        ${this.polarMap()}
        <div class="rows">${rows}</div>
      </div>`;
  }

  bindSiteSections() {
    const left = this.app.hud.left, s = this.site;
    $('mn-mars').onclick = () => { this.app.hud.closeSheet(); this.exit(); };
    $('mn-globe').onclick = () => { this.app.hud.closeSheet(); this.backToGlobe(); };
    left.querySelectorAll('[data-moon-site]').forEach((b) => {
      b.onclick = () => { this.app.hud.closeSheet(); this.openSite(b.dataset.moonSite); };
    });
    this.pickInfo();
  }

  renderLeft() { this.planner.render(); }

  pickInfo() {
    const box = $('mn-pick');
    if (!box) return;
    const p = this.walkStart, v = this.view;
    if (!p || !v) { box.innerHTML = `<div class="sub" style="margin:0">${this.app.touch ? 'Tap' : 'Click'} the terrain to read a point and choose where to start walking. Without a point the walk starts at the tile centre.</div>`; return; }
    const ll = this.coordAt(p.x, p.z);
    const sl = v.slopeAt(p.x, p.z);
    const cls = sl >= 30 ? 'bad' : sl >= 20 ? 'warn' : '';
    box.innerHTML = `<div class="kv" style="margin-top:0">
      <span class="k">Position</span><span class="v">${fmtLat(ll.lat)} ${fmtLon(ll.lon)}</span>
      <span class="k">Elevation</span><span class="v">${fmtNum(v.elevAt(p.x, p.z))} m</span>
      <span class="k">Slope</span><span class="v ${cls}">${sl == null ? '—' : `${sl.toFixed(1)}°`}</span>
      <span class="k">From the pole</span><span class="v">${(Math.hypot(this.poleXZ().x - p.x, this.poleXZ().z - p.z)).toFixed(2)} km</span></div>`;
  }

  /** Where the explored sites are, around the south pole (polar stereographic, to scale). */
  polarMap() {
    const S = 230, C = S / 2;
    const far = Math.max(...this.index.map((r) => Math.hypot(Math.abs((r.bounds.x0 + r.bounds.x1) / 2), Math.abs((r.bounds.y0 + r.bounds.y1) / 2)) + r.sizeKm * 707));
    const kmR = Math.ceil(far / 1000 / 10) * 10 + 10;
    const k = (C - 14) / kmR; // px per km
    const P = (x, y) => [C + (x / 1000) * k, C - (y / 1000) * k];
    const rings = [];
    for (let lat = -89; lat >= -90 + kmR / 30.3; lat -= 1) {
      const { y } = polarStereoForward(lat, 0);
      const r = (y / 1000) * k;
      if (r > C - 10) break;
      rings.push(`<circle cx="${C}" cy="${C}" r="${r.toFixed(1)}" class="pm-ring"/><text x="${C + 3}" y="${(C - r + 9).toFixed(1)}" class="pm-t">${Math.abs(lat)}°S</text>`);
    }
    const sites = this.index.map((r) => {
      const [x0, y0] = P(r.bounds.x0, r.bounds.y1);
      const [x1, y1] = P(r.bounds.x1, r.bounds.y0);
      const w = Math.max(5, x1 - x0), h = Math.max(5, y1 - y0);
      const num = (r.id.match(/site(\d+)/) || [])[1] || '';
      const on = r.id === this.site.id;
      return `<g class="pm-site ${on ? 'on' : ''}" data-moon-site="${esc(r.id)}" role="button" tabindex="0" aria-label="${esc(r.name)}"><title>${esc(r.name)}</title>
        <rect x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>
        <text x="${(x1 + 3).toFixed(1)}" y="${(y0 + 7).toFixed(1)}" class="pm-n">${num}</text></g>`;
    }).join('');
    return `<svg class="polar-map" viewBox="0 0 ${S} ${S}" role="img" aria-label="Explored sites around the lunar south pole">
      <circle cx="${C}" cy="${C}" r="${C - 10}" class="pm-bg"/>
      ${rings.join('')}
      <line x1="${C}" y1="10" x2="${C}" y2="${S - 10}" class="pm-ax"/><line x1="10" y1="${C}" x2="${S - 10}" y2="${C}" class="pm-ax"/>
      <text x="${C + 3}" y="20" class="pm-t">0°</text><text x="${S - 30}" y="${C - 3}" class="pm-t">90°E</text>
      <text x="${C + 3}" y="${S - 13}" class="pm-t">180°</text><text x="14" y="${C - 3}" class="pm-t">90°W</text>
      <circle cx="${C}" cy="${C}" r="2.2" class="pm-pole"/>
      ${sites}
      <text x="12" y="${S - 4}" class="pm-t">${kmR * 2} km across · polar stereographic</text>
    </svg>`;
  }

  renderRight() {
    const v = this.view, m = this.site.manifest;
    const maxEl = this.maxSunEl();
    const on = (id) => (id === 'relief' ? !!v.photoTex && v.uniforms.tVis.value !== v.photoTex : v.layers[id]);
    const rows = moonLayers(m).map((l) => `
      <div class="layer ${l.locked ? 'locked' : ''} ${on(l.id) ? 'on' : ''}" data-mlayer="${l.id}">
        <span class="box"></span>
        <span><div class="nm">${l.name}</div><div class="src">${l.src}</div></span>
        <span class="key">${l.locked ? '—' : l.key}</span>
      </div>`).join('');
    this.app.hud.right.innerHTML = `
      <div class="sec">
        <div class="sec-h">Data layers <span class="tag">${m.detail.photo ? 'LROC NAC + LOLA 5 M' : 'LOLA 5 M'}</span></div>
        ${rows}
        <div id="mn-legend"></div>
      </div>
      <div class="sec">
        <div class="sec-h">Sun & terrain</div>
        <div class="ctl"><label>Sun direction (grid azimuth)</label><output id="mn-o-az"></output>
          <input type="range" id="mn-az" min="0" max="359" step="1" value="${this.sun.az}"></div>
        <div class="ctl"><label>Sun elevation</label><output id="mn-o-el"></output>
          <input type="range" id="mn-el" min="-2" max="45" step="0.1" value="${this.sun.el}"></div>
        <div class="seg"><button id="mn-real">REAL POLAR SUN</button><button id="mn-survey">SURVEY LIGHT</button><button id="mn-shadow" class="${v.shadows ? 'on' : ''}">SHADOWS</button></div>
        <div id="mn-sun-note" class="assump"></div>
        <div class="ctl"><label>Vertical exaggeration</label><output id="mn-o-exag"></output>
          <input type="range" id="mn-exag" min="1" max="6" step="0.1" value="${v.exagTarget}"></div>
        <div class="seg"><button id="mn-reset">RESET VIEW</button></div>
      </div>
      <div class="sec">
        <div class="sec-h">Source</div>
        <div class="kv" style="margin-top:0">
          <span class="k">Product</span><span class="v">${esc(m.source.productId)}</span>
          <span class="k">Credit</span><span class="v">${esc(m.source.attribution)}</span>
          <span class="k">Cells</span><span class="v">${(+m.nativeCellSizeM).toFixed(0)} m native · ${m.cellSizeM.toFixed(1)} m mesh · ${m.detail.cellSizeM.toFixed(1)} m shading</span>
          ${m.detail.photo ? `<span class="k">Photo</span><span class="v">${esc(m.detail.photo.product)} · ${m.detail.photo.cellSizeM.toFixed(1)} m/px shown</span>
          <span class="k">Photo credit</span><span class="v">${esc(m.detail.photo.credit)}</span>` : ''}
        </div>
        <div class="assump">${m.detail.photo
          ? 'The ground colour is a real LROC photograph: an average of many NAC frames taken under different sun angles, so most shadows are filled in; ground that never sees the Sun stays black. Contrast is stretched for display. The app still lights the 3D shape with the sun you set below.'
          : 'Grey shading is computed from the elevation model; it is not a photograph.'} Sun height is limited by latitude: here it can never rise more than about ${maxEl.toFixed(1)}° above a flat horizon. Grid azimuth 0° points toward longitude 0° (the Earth-facing side).</div>
      </div>`;
    this.app.hud.right.querySelectorAll('[data-mlayer]').forEach((d) => {
      d.onclick = () => {
        const L = moonLayers(m).find((x) => x.id === d.dataset.mlayer);
        if (L.locked) { this.app.hud.toast(`${L.name.toUpperCase()} · ${L.src.toUpperCase()}`); return; }
        if (L.id === 'relief') { this.togglePhoto(); return; }
        this.app.toggleTerrainLayer(L.id);
      };
    });
    const az = $('mn-az'), elv = $('mn-el'), ex = $('mn-exag');
    az.oninput = () => { this.sun.az = +az.value; this.sunInfo(); };
    elv.oninput = () => { this.sun.el = +elv.value; this.sun.real = !this.sunIsSurvey(); this.sunInfo(); };
    $('mn-real').onclick = () => { this.sun.real = true; this.sun.el = Math.round(maxEl * 10) / 10; elv.value = this.sun.el; this.sunInfo(); this.app.hud.toast('REAL POLAR SUN · LONG SHADOWS ARE NORMAL HERE'); };
    $('mn-survey').onclick = () => { this.sun.real = false; this.sun.el = SURVEY_EL; elv.value = SURVEY_EL; this.sunInfo(); };
    $('mn-shadow').onclick = () => { v.shadows = !v.shadows; $('mn-shadow').classList.toggle('on', v.shadows); };
    ex.oninput = () => { v.exagTarget = +ex.value; $('mn-o-exag').textContent = `${(+ex.value).toFixed(1)}×`; };
    $('mn-o-exag').textContent = `${v.exagTarget.toFixed(1)}×`;
    $('mn-reset').onclick = () => { this.app.hud.closeSheet(); v.flyTo(v.overview(), 1.6); };
    this.sunInfo();
    this.legend();
  }

  /** Swap the ground between the LROC photograph and the DEM-shaded relief. */
  togglePhoto() {
    const v = this.view;
    if (!v?.photoTex) return;
    const u = v.uniforms.tVis;
    u.value = u.value === v.photoTex ? v.reliefTex : v.photoTex;
    this.app.hud.toast(u.value === v.photoTex ? 'LROC PHOTO' : 'SHADED RELIEF FROM LOLA DEM · NOT IMAGERY');
    this.app.sound.click();
    this.renderRight();
  }

  sunInfo() {
    const maxEl = this.maxSunEl(), survey = this.sunIsSurvey();
    $('mn-o-az').textContent = `${Math.round(this.sun.az)}°`;
    $('mn-o-el').textContent = `${this.sun.el.toFixed(1)}°`;
    $('mn-real')?.classList.toggle('on', !survey);
    $('mn-survey')?.classList.toggle('on', survey);
    const n = $('mn-sun-note');
    if (n) n.innerHTML = survey
      ? `<b class="warn">SURVEY LIGHT · NOT REAL.</b> The Sun never gets this high at ${fmtLat(this.site.lat)} (max ≈ ${maxEl.toFixed(1)}°). Use it to read the relief, then switch to the real polar sun.`
      : `<b>Real polar sun range</b> (≤ ${maxEl.toFixed(1)}° here). Low sun and long shadows are what explorers will actually see.`;
    const ms = $('mp-sun');
    if (ms) ms.outerHTML = this.planner.sunHTML();
  }

  legend() {
    const L = $('mn-legend');
    if (!L || !this.view) return;
    const v = this.view, m = this.site.manifest.elevation, lim = v.cfg.slopeLim;
    const parts = [];
    if (v.layers.elev) parts.push(`<div class="legend"><div class="cap">Elevation (m, relative to a 1737.4 km sphere)</div><div class="ramp" style="background:linear-gradient(90deg,#0d366b,#184f95,#2a78d6,#5598e7,#9ec5f4,#eef6ff)"></div><div class="ticks"><span>${fmtNum(m.min)}</span><span>${fmtNum((m.min + m.max) / 2)}</span><span>${fmtNum(m.max)}</span></div></div>`);
    if (v.layers.slope) parts.push(`<div class="legend"><div class="cap">Slope · walking hazard</div><div class="hz">
      <div><i style="background:var(--good)"></i>&lt;${lim[0]}° safe</div>
      <div><i style="background:var(--warning)"></i>${lim[0]}–${lim[1]}° caution</div>
      <div><i style="background:var(--serious)"></i>${lim[1]}–${lim[2]}° hazard</div>
      <div><i style="background:var(--critical)"></i>&gt;${lim[2]}° no-go</div></div></div>`);
    if (v.layers.contour) parts.push(`<div class="legend"><div class="cap">Contours every ${v.cfg.contour[0]} m · bold every ${v.cfg.contour[1]} m</div></div>`);
    L.innerHTML = parts.join('');
    this.app.hud.right.querySelectorAll('[data-mlayer]').forEach((d) => d.classList.toggle('on', !!v.layers[d.dataset.mlayer]));
  }
}


function solidTex(r, g, b, cs) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  t.colorSpace = cs;
  t.needsUpdate = true;
  return t;
}
