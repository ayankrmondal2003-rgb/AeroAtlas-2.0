// Moonwalk journal: the Moon's counterpart of the Mars EVA Journal, kept apart from it on purpose.
//
// The Mars journal stamps everything in sols and Jezero local time and records O₂ from the suit
// model; none of that exists on the Moon. Here a record is your helmet walk on a LOLA site:
// track, distance and simulated time (walk time × pace), plus field notes, stamped with the real
// UTC clock and the site's lunar lat/lon. It records track, distance and pace; the educational
// suit O₂ is shown live in the helmet view but not stored in the journal.
// Records stay in this browser (localStorage); WORKSPACE opens Mission Ops › Workspace.
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { fmtLat, fmtLon } from '../lib/geo.js';

const KEY = 'aeroatlas-moon-journal-v1';
const CATEGORIES = ['Discovery', 'Observation', 'Mistake', 'Safety Incident', 'General'];
const SAMPLE_M = 5; // add a track point every 5 m walked
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const utc = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
const dur = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.round(s / 60)} min`);
const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export class MoonJournal {
  constructor(world) {
    this.world = world;
    this.app = world.app;
    this.rec = null; // the record being made
    this.tab = 'record';
    this.editId = null;
    this.storageError = null;
    this.history = this.read();
    this.build();
  }

  // ------------------------------------------------------------------ storage
  read() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { this.storageError = 'Saved Moon journal could not be read.'; return []; }
  }

  save() {
    const all = this.history.filter((r) => r.id !== this.rec?.id);
    if (this.rec) all.unshift(this.rec);
    this.history = all;
    try { localStorage.setItem(KEY, JSON.stringify(all)); this.storageError = null; } catch (e) { this.storageError = `NOT SAVED: ${e.message}`; }
  }

  // ------------------------------------------------------------------ UI
  build() {
    const el = document.createElement('aside');
    el.className = 'eva-journal moon-journal';
    el.setAttribute('aria-label', 'Moonwalk journal');
    el.hidden = true;
    el.innerHTML = `<button class="btn journal-toggle" aria-expanded="false">JOURNAL <span class="journal-rec"></span></button>
      <div class="mj-content" hidden>
        <nav class="journal-tabs mj-tabs" aria-label="Journal sections"><button class="btn" data-tab="record">RECORD</button><button class="btn" data-tab="notes">NOTES</button><button class="btn" data-tab="history">HISTORY</button><button class="btn" data-act="workspace" title="Mission Ops › Workspace">WORKSPACE</button></nav>
        <div class="journal-message" role="status"></div>
        <section data-pane="record"></section>
        <section data-pane="notes" hidden><form class="journal-form"><label>Category<select name="category">${CATEGORIES.map((c) => `<option>${c}</option>`).join('')}</select></label><label>Field note<textarea name="note" rows="4" required placeholder="Record an observation…"></textarea></label><button class="btn primary" type="submit">SAVE ENTRY</button></form><div class="journal-notes"></div></section>
        <section data-pane="history" hidden></section>
        <div class="journal-storage" role="status"></div>
        <p class="journal-local">Stored in this browser. Simulated moonwalk: the journal records track, distance and pace. Suit O₂ shows live in the helmet view (educational model) but is not recorded here.</p>
      </div>`;
    document.getElementById('hud').appendChild(el);
    this.el = el;
    this.content = el.querySelector('.mj-content');
    this.msg = el.querySelector('.journal-message');
    const toggle = el.querySelector('.journal-toggle');
    toggle.onclick = () => { this.content.hidden = !this.content.hidden; toggle.setAttribute('aria-expanded', String(!this.content.hidden)); this.render(); this.position(); };
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { this.content.hidden = true; toggle.focus(); } });
    el.querySelector('.mj-tabs').onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.act === 'workspace') { this.openWorkspace(); return; }
      this.tab = b.dataset.tab;
      this.render();
    };
    el.querySelector('.journal-form').onsubmit = (e) => { e.preventDefault(); this.addNote(); };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-do]');
      if (!b) return;
      const id = b.dataset.id;
      ({
        start: () => this.start(), pause: () => this.pause(), resume: () => this.resume(), end: () => this.end(),
        show: () => this.showTrack(this.history.find((r) => r.id === id)), hide: () => this.showTrack(null),
        del: () => this.remove(id), edit: () => this.editNote(id),
      })[b.dataset.do]?.();
    });
  }

  openWorkspace() {
    this.content.hidden = true;
    this.el.querySelector('.journal-toggle').setAttribute('aria-expanded', 'false');
    document.exitPointerLock?.(); // the workspace is a dialog over the walk: free the mouse
    this.app.missionOps?.open('workspace');
  }

  /** Show on Moon sites only (plan view and helmet walk). */
  setVisible(on) {
    this.el.hidden = !on;
    if (!on) { this.content.hidden = true; this.el.querySelector('.journal-toggle').setAttribute('aria-expanded', 'false'); }
    this.el.classList.toggle('journal-helmet', on && this.world.walk.active);
    this.refresh();
    this.position();
  }

  position() {
    const suit = this.world.walk.active ? document.getElementById('mw-left') : null;
    if (suit) {
      const r = suit.getBoundingClientRect();
      Object.assign(this.el.style, { left: `${r.left}px`, width: `${r.width}px`, bottom: `${innerHeight - r.top + 8}px` });
      const toggle = this.el.querySelector('.journal-toggle').getBoundingClientRect().height;
      this.content.style.maxHeight = `${Math.max(16, r.top - toggle - (this.app.touch ? 56 : 84))}px`;
    } else {
      Object.assign(this.el.style, { left: '', width: '', bottom: '' });
      this.content.style.maxHeight = '';
    }
  }

  refresh() {
    const r = this.rec;
    this.el.querySelector('.journal-rec').textContent = r?.status === 'Recording' ? '● REC' : r?.status === 'Paused' ? 'PAUSED' : '';
    this.el.querySelector('.journal-storage').textContent = this.storageError || (this.history.length ? `${this.history.length} Moon record(s) in this browser` : 'Browser-local Moon journal');
    if (!this.content.hidden && this.tab === 'record') this.renderRecord();
  }

  render() {
    this.el.querySelectorAll('.mj-tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    this.el.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== this.tab; });
    if (this.tab === 'record') this.renderRecord();
    if (this.tab === 'notes') this.renderNotes();
    if (this.tab === 'history') this.renderHistory();
    this.refresh();
  }

  renderRecord() {
    const r = this.rec, w = this.world;
    const live = r && (r.status === 'Recording' || r.status === 'Paused');
    const text = r
      ? `${r.status} · ${esc(r.siteName)}\nStarted ${utc(r.startedAt)}\n${(r.distanceM / 1000).toFixed(2)} km · ${dur(r.simSeconds)} simulated · ${r.entries.length} notes`
      : w.walk.active ? 'Ready · press START to record this moonwalk.' : 'Idle · enter the helmet walk (F or WALK IT) to record.';
    this.el.querySelector('[data-pane="record"]').innerHTML = `<h3>SIMULATED MOONWALK</h3><div class="journal-summary">${text}</div>
      <div class="journal-actions">
        ${live ? '' : `<button class="btn primary" data-do="start" ${w.walk.active ? '' : 'disabled'}>START RECORDING</button>`}
        ${r?.status === 'Recording' ? '<button class="btn" data-do="pause">PAUSE</button>' : ''}
        ${r?.status === 'Paused' ? `<button class="btn" data-do="resume" ${w.walk.active ? '' : 'disabled'}>RESUME</button>` : ''}
        ${live ? '<button class="btn" data-do="end">END RECORDING</button>' : ''}
      </div>`;
  }

  renderNotes() {
    const r = this.rec;
    this.el.querySelector('.journal-notes').innerHTML = r
      ? r.entries.map((n) => `<article class="journal-entry"><strong>${esc(n.category)} · ${utc(n.at)}</strong><p>${esc(n.text)}</p><small>${esc(n.where)}</small><button class="btn" data-do="edit" data-id="${n.id}">EDIT</button></article>`).join('') || '<p class="journal-local">No notes in this record yet.</p>'
      : '<p class="journal-local">Notes are kept with a recording: start one from RECORD, or save a note to start one now.</p>';
  }

  renderHistory() {
    const site = this.world.site?.id;
    const list = this.history.map((r) => `<article class="journal-entry"><strong>${esc(r.siteName)} · ${esc(r.status)}</strong>
      <p>${utc(r.startedAt)} · ${(r.distanceM / 1000).toFixed(2)} km · ${dur(r.simSeconds)} simulated · ${r.entries.length} notes</p>
      ${r.entries.map((n) => `<small>${esc(n.category)}: ${esc(n.text)}</small>`).join('')}
      ${r.siteId === site ? `<button class="btn" data-do="show" data-id="${r.id}">SHOW TRACK</button>` : '<small>Open this site to see its track.</small>'}
      ${r.id === this.rec?.id ? '' : `<button class="btn" data-do="del" data-id="${r.id}">DELETE</button>`}</article>`).join('');
    this.el.querySelector('[data-pane="history"]').innerHTML = `<h3>MOON RECORDS</h3>${list || '<p class="journal-local">No moonwalks recorded yet.</p>'}${this.trackLine ? '<button class="btn" data-do="hide">HIDE TRACK</button>' : ''}`;
  }

  // ------------------------------------------------------------------ recording
  where(p) {
    const ll = p && this.world.coordAt?.(p.x, p.z);
    return ll ? `${fmtLat(ll.lat)} ${fmtLon(ll.lon)} · ${this.world.site?.shortName || ''}` : this.world.site?.shortName || '';
  }

  start() {
    const w = this.world;
    if (!w.walk.active) { this.msg.textContent = 'Enter the helmet walk first.'; return; }
    if (this.rec && (this.rec.status === 'Recording' || this.rec.status === 'Paused')) this.end();
    const p = w.walk.pos;
    this.rec = {
      schema: 1, id: uid(), body: 'moon', siteId: w.site.id, siteName: w.site.shortName || w.site.name,
      status: 'Recording', startedAt: Date.now(), endedAt: null, distanceM: 0, simSeconds: 0,
      track: [[+p.x.toFixed(5), +p.z.toFixed(5)]], entries: [],
    };
    this.lastPos = { ...p };
    this.save();
    this.msg.textContent = 'Recording started.';
    this.render();
  }

  pause() { if (this.rec?.status === 'Recording') { this.rec.status = 'Paused'; this.save(); this.render(); } }

  resume() {
    if (this.rec?.status !== 'Paused' || !this.world.walk.active) return;
    if (this.rec.siteId !== this.world.site?.id) { this.msg.textContent = 'This record belongs to another site: end it and start a new one.'; return; }
    this.rec.status = 'Recording';
    this.lastPos = { ...this.world.walk.pos };
    this.save();
    this.render();
  }

  end() {
    const r = this.rec;
    if (!r) return;
    r.status = 'Complete';
    r.endedAt = Date.now();
    this.save();
    this.msg.textContent = `Saved: ${(r.distanceM / 1000).toFixed(2)} km at ${r.siteName}.`;
    this.rec = null;
    this.render();
  }

  addNote() {
    const f = this.el.querySelector('.journal-form');
    const text = f.elements.note.value.trim(), category = f.elements.category.value;
    if (!text) return;
    if (this.editId) {
      const n = this.history.flatMap((r) => r.entries).find((e) => e.id === this.editId);
      if (n) { n.text = text; n.category = category; n.edited = Date.now(); }
      this.editId = null;
    } else {
      if (!this.rec) {
        const w = this.world;
        this.rec = { schema: 1, id: uid(), body: 'moon', siteId: w.site?.id, siteName: w.site?.shortName || 'Moon', status: 'Paused', startedAt: Date.now(), endedAt: null, distanceM: 0, simSeconds: 0, track: [], entries: [] };
      }
      const p = this.world.walk.active ? this.world.walk.pos : this.world.walkStart;
      this.rec.entries.push({ id: uid(), category, text, at: Date.now(), where: this.where(p), pos: p ? { x: p.x, z: p.z } : null });
    }
    f.elements.note.value = '';
    this.save();
    this.renderNotes();
    this.refresh();
    this.msg.textContent = 'Note saved.';
  }

  editNote(id) {
    const n = this.rec?.entries.find((e) => e.id === id);
    if (!n) return;
    const f = this.el.querySelector('.journal-form');
    f.elements.note.value = n.text;
    f.elements.category.value = n.category;
    this.editId = id;
    f.elements.note.focus();
  }

  remove(id) {
    if (!confirm('Delete this Moon record from this browser? This cannot be undone.')) return;
    this.history = this.history.filter((r) => r.id !== id);
    try { localStorage.setItem(KEY, JSON.stringify(this.history)); } catch (e) { this.storageError = `NOT SAVED: ${e.message}`; }
    if (this.trackId === id) this.showTrack(null);
    this.renderHistory();
    this.refresh();
  }

  /** Per frame from MoonWalk.update: dt in real seconds, simDt = dt × pace. */
  feed(pos, simDt) {
    const r = this.rec;
    if (!r || r.status !== 'Recording') return;
    r.simSeconds += simDt;
    const d = Math.hypot(pos.x - this.lastPos.x, pos.z - this.lastPos.z) * 1000;
    if (d >= SAMPLE_M) {
      r.distanceM += d;
      r.track.push([+pos.x.toFixed(5), +pos.z.toFixed(5)]);
      this.lastPos = { ...pos };
      if (r.track.length % 20 === 0) this.save();
    }
  }

  /** The walk ended or the site closed: keep what was recorded, paused. */
  suspend() {
    if (this.rec?.status === 'Recording') { this.rec.status = 'Paused'; this.save(); this.msg.textContent = 'Recording paused: resume from the helmet walk.'; }
    this.refresh();
  }

  // ------------------------------------------------------------------ track on the terrain
  showTrack(r) {
    const v = this.world.view;
    if (this.trackLine) { this.trackLine.parent?.remove(this.trackLine); this.trackLine.geometry.dispose(); this.trackLine.material.dispose(); this.trackLine = null; this.trackId = null; }
    if (r && v && r.track.length > 1) {
      const pos = r.track.flatMap(([x, z]) => [x, v.yAt(x, z) + v.markerLift(0.4), z]);
      const g = new LineGeometry();
      g.setPositions(pos);
      const m = new LineMaterial({ color: 0xff454d, linewidth: 3, depthTest: false });
      m.resolution.set(innerWidth, innerHeight);
      this.trackLine = new Line2(g, m);
      this.trackLine.renderOrder = 12;
      this.trackLine.frustumCulled = false;
      v.scene.add(this.trackLine);
      this.trackId = r.id;
      this.msg.textContent = `Red line: recorded track at ${r.siteName}.`;
    }
    if (this.tab === 'history') this.renderHistory();
  }

  /** The site view is being thrown away. */
  dropView() { this.trackLine = null; this.trackId = null; }
}
