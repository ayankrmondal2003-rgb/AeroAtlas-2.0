// Story mode: a narrated, captioned tour of the Solar System, the Moon and Mars for school
// students. Part of the Institutional plan; chapter 1 plays as a free preview on other plans.
//
// - Narration uses the browser's built-in text-to-speech (Web Speech API): free, and nothing is
//   sent anywhere by the app (the browser may use an online voice of its own, as Chrome's Google
//   voices and Edge's natural voices do). English and Hindi: the voice is picked for the chosen
//   language; with none on the device (or muted) the captions advance at reading speed instead.
// - Pre-recorded narration (scripts/story-audio.mjs → public/data/story/) is used first when a
//   recording exists for the exact line: same natural voice on every device, offline too. Lines
//   without one (or a page that can't play audio yet) fall back to the browser voice.
// - The scene is the live app, not a video: students can drag and zoom at any time, and the
//   "your turn" steps wait for them to do something.
// - Stopping puts the app back under the student's control where the tour left it.
import { STORY, LANGUAGES, LOCKED, UI, speechText } from './script.js';
import { recordingFor } from './lines.js';
import { url } from '../core/assets.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WPS = 2.6; // caption-only reading speed, words per second
const CANCEL = 'cancelled';
const LANG_KEY = 'aeroatlas-story-lang';
const synth = () => (typeof speechSynthesis !== 'undefined' ? speechSynthesis : null);

export class StoryTour {
  constructor(app) {
    this.app = app;
    this.recordings = null;
    this.loadRecordings();
    this.running = false;
    this.paused = false;
    this.muted = false;
    this.lang = 'en';
    try { const l = localStorage.getItem(LANG_KEY); if (LANGUAGES.some((x) => x.id === l && x.ready)) this.lang = l; } catch { /* ignore */ }
    this.token = 0;
    this.ci = 0;
    this.score = 0;
    this.asked = 0;
    this.voice = null;
    if (synth()) {
      const pick = () => { this.voice = this.pickVoice(); if (this.running) this.voiceNote(); };
      pick();
      synth().addEventListener?.('voiceschanged', pick);
    }
  }

  get chapters() { return STORY[this.lang] || STORY.en; }
  get ui() { return UI[this.lang] || UI.en; }
  /** Chapter numbers in the language's own digits (১ ২ ৩ in Bengali). */
  num(n) { return this.lang === 'bn' ? String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : String(n); }
  get langInfo() { return LANGUAGES.find((l) => l.id === this.lang) || LANGUAGES[0]; }
  get entitled() { return !!this.app.missionOps?.entitled('storyTour'); }

  /** A clear adult voice for the language: Indian voices first, then natural/neural ones. */
  pickVoice() {
    const want = this.langInfo.voiceLang.toLowerCase();
    const vs = synth().getVoices().filter((v) => v.lang?.toLowerCase().replace('_', '-').startsWith(this.lang));
    const score = (v) => (v.lang.toLowerCase().replace('_', '-') === want ? 4 : 0) + (/natural|neural|online/i.test(v.name) ? 3 : 0) + (/google/i.test(v.name) ? 1 : 0) + (v.localService ? 0 : 0.5);
    return vs.sort((a, b) => score(b) - score(a))[0] || null;
  }

  /** Switch the story language; the current chapter restarts in it. */
  setLang(id) {
    if (!LANGUAGES.some((l) => l.id === id && l.ready) || id === this.lang) return;
    this.lang = id;
    try { localStorage.setItem(LANG_KEY, id); } catch { /* ignore */ }
    this.voice = this.pickVoice();
    this.lastLine = '';
    this.extra('');
    this.render();
    if (this.running) this.play(this.ci);
  }

  /** Say so when the device has no voice for the language (captions still run). */
  voiceNote() {
    const n = $('st-voice');
    const recorded = Object.values(this.recordings?.lines || {}).some((e) => e.lang === this.lang);
    if (n) n.textContent = !this.muted && !recorded && synth() && !this.voice && synth().getVoices().length ? this.ui.noVoice : '';
  }

  /** The pre-recorded narration manifest (absent until the audio has been generated: that's fine). */
  async loadRecordings() {
    try {
      const r = await fetch(url('story/manifest.json'));
      this.recordings = r.ok ? await r.json() : null;
    } catch { this.recordings = null; }
    if (this.running) this.voiceNote();
  }

  toggle() { this.running ? this.stop() : this.start(0); }

  start(ci = 0) {
    const a = this.app;
    if (a.mode === 'boot') return;
    a.director?.interrupt();
    a.hud.closeSheet();
    a.pin?.close();
    if (!this.running) {
      this.running = true;
      this.score = 0;
      this.asked = 0;
      document.body.classList.add('story');
      // the app's own captions would sit under the story bar: hold them while the story runs
      this._caption = a.hud.caption;
      this._caption.call(a.hud, null);
      a.hud.caption = () => {};
      this.mount();
    }
    this.play(ci);
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.token++;
    this.hush();
    const a = this.app;
    a.hud.caption = this._caption;
    a.hud.caption(null);
    if (a.mode === 'moon') a.moon.planner?.stopSim();
    if (a.crater) a.crater.autoOrbit = 0;
    document.body.classList.remove('story');
    document.body.style.setProperty('--cap-top', '0px');
    this.ro?.disconnect();
    $('story')?.remove();
    const b = $('btn-story');
    if (b) b.innerHTML = '★ STORY<span class="full"> MODE</span>';
    a.hud.toast('STORY MODE OFF · EXPLORE FREELY');
  }

  // ------------------------------------------------------------------ flow
  async play(ci) {
    const tok = ++this.token;
    this.hush();
    this.paused = false;
    try {
      for (let c = ci; c < this.chapters.length; c++) {
        const ch = this.chapters[c];
        this.ci = c;
        this.render();
        if (!ch.free && !this.entitled) { await this.locked(tok); return; }
        await this.prepare(ch, tok);
        for (let b = 0; b < ch.beats.length; b++) {
          this.bi = b;
          this.renderDots();
          await this.beat(ch.beats[b], tok);
        }
      }
      this.finish();
    } catch (e) {
      if (e.message !== CANCEL) { console.error(e); this.line(this.ui.oops); }
    }
  }

  check(tok) { if (tok !== this.token || !this.running) throw new Error(CANCEL); }

  async until(fn, tok, maxS = 60) {
    const t0 = performance.now();
    while (!fn() && performance.now() - t0 < maxS * 1000) {
      await new Promise((r) => setTimeout(r, 100));
      this.check(tok);
    }
    this.check(tok);
  }

  idle() { const a = this.app; return !a.busy && !a.fade && a.solar?.mode !== 'transit'; }

  /** Bring the app to the chapter's starting scene, from wherever the student left it. */
  async prepare(ch, tok) {
    const a = this.app;
    await this.until(() => this.idle(), tok);
    if (a.moon?.walk?.active) a.moon.exitWalk();
    if (a.fpv?.active) a.fpv.exit();
    if (ch.start === 'solar' && a.mode !== 'solar') {
      await a.goTo('solar');
      await this.until(() => this.idle() && a.mode === 'solar', tok);
    }
  }

  async beat(b, tok) {
    this.check(tok);
    await this.gate(tok);
    const acting = b.act ? this.act(b, tok) : Promise.resolve();
    acting.catch(() => {});
    await Promise.all([acting, this.speak(b.say, tok)]);
    if (b.task) await this.task(b.task, tok);
    if (b.quiz) await this.quiz(b.quiz, tok);
    await this.sleep(0.5, tok);
  }

  async gate(tok) { while (this.paused) { await new Promise((r) => setTimeout(r, 120)); this.check(tok); } }

  sleep(s, tok) { return new Promise((r) => setTimeout(r, s * 1000)).then(() => this.check(tok)); }

  // ------------------------------------------------------------------ scene actions
  async act(b, tok) {
    const a = this.app, s = a.solar;
    switch (b.act) {
      case 'overview':
        if (a.mode !== 'solar') return;
        await this.until(() => this.idle(), tok);
        if (s.focus !== 'sun' || s.cam.dist < 70) { s.lastUser = s.time; await s.overview(2.6); s.renderHud(); }
        return;
      case 'focus':
        if (a.mode !== 'solar') return;
        await this.until(() => this.idle(), tok);
        s.focusOn(b.arg);
        await this.until(() => s.mode !== 'transit', tok);
        return;
      case 'moon':
        await this.until(() => this.idle(), tok);
        if (a.mode !== 'moon') await a.goTo('moon');
        await this.until(() => this.idle() && a.mode === 'moon' && a.moon.globe, tok);
        return;
      case 'southPole':
        await this.until(() => this.idle() && a.moon.globe, tok);
        if (a.moon.level === 'globe') await a.moon.globe.focusSouthPole();
        return;
      case 'land':
        await this.until(() => this.idle() && a.mode === 'moon', tok);
        if (a.moon.level === 'globe') await a.moon.landOn(b.arg);
        else if (a.moon.site?.id !== b.arg) await a.moon.openSite(b.arg);
        await this.until(() => this.idle() && a.moon.level === 'site', tok);
        return;
      case 'moonWalk': {
        const pl = a.moon.planner;
        await this.until(() => this.idle() && pl?.ready && pl.result && !pl.result.failed, tok, 30);
        if (!pl.sim) pl.startSim();
        return;
      }
      case 'mars':
        await this.until(() => this.idle(), tok);
        if (a.mode === 'moon') a.moon.planner?.stopSim();
        if (a.mode !== 'crater') await a.goTo('crater');
        await this.until(() => this.idle() && a.mode === 'crater', tok, 90);
        return;
      case 'marsLook':
        await this.until(() => this.idle() && a.mode === 'crater', tok);
        a.crater.autoOrbit = 0.035;
        return;
      default:
        throw Error(`Unknown story action ${b.act}`);
    }
  }

  // ------------------------------------------------------------------ activities
  async task(t, tok) {
    const s = this.app.solar;
    if (t.kind !== 'focus' || this.app.mode !== 'solar') return;
    this.extra(`<div class="st-task">👉 ${esc(t.hint)}</div>`);
    const t0 = performance.now();
    let helped = false;
    while (s.focus !== t.id || s.mode === 'transit') {
      await new Promise((r) => setTimeout(r, 150));
      this.check(tok);
      if (this.skipTask) break;
      if (!helped && performance.now() - t0 > 25000) { helped = true; this.app.hud.toast(`${this.ui.hint} · ${t.hint.toUpperCase()}`); }
    }
    this.skipTask = false;
    if (s.focus !== t.id) { s.focusOn(t.id); await this.until(() => s.mode !== 'transit', tok); }
    this.extra('');
    await this.speak(t.done, tok);
  }

  async quiz(q, tok) {
    this.asked++;
    const box = this.extra(`<div class="st-quiz">${q.options.map((o, i) => `<button class="btn" data-opt="${i}">${String.fromCharCode(65 + i)}. ${esc(o.text)}</button>`).join('')}</div>`);
    const pick = await new Promise((resolve) => {
      box.querySelectorAll('[data-opt]').forEach((btn) => { btn.onclick = () => resolve(+btn.dataset.opt); });
      this.speak(q.q, tok).catch(() => {});
      const iv = setInterval(() => { if (tok !== this.token || !this.running) { clearInterval(iv); resolve(-1); } }, 200);
    });
    this.check(tok);
    this.hush();
    const ok = !!q.options[pick]?.correct;
    if (ok) this.score++;
    box.querySelectorAll('[data-opt]').forEach((btn) => {
      btn.disabled = true;
      const o = q.options[+btn.dataset.opt];
      btn.classList.toggle('right', !!o.correct);
      btn.classList.toggle('wrong', +btn.dataset.opt === pick && !o.correct);
    });
    this.app.sound?.click?.();
    await this.speak(ok ? q.right : q.wrong, tok);
    await this.sleep(1.2, tok);
    this.extra('');
  }

  async locked(tok) {
    const L = LOCKED[this.lang] || LOCKED.en;
    this.extra(`<div class="st-lock"><b>🔒 ${esc(L.title)}</b><p>${esc(L.text)}</p>
      <div class="btn-row"><button class="btn small primary" id="st-plans">${esc(this.ui.seePlans)}</button><button class="btn small" id="st-replay">${esc(this.ui.replay)}</button></div></div>`);
    $('st-plans').onclick = () => { this.stop(); this.app.missionOps.open('plan'); };
    $('st-replay').onclick = () => this.play(0);
    await this.speak(L.say, tok);
  }

  finish() {
    this.renderDots(true);
    const u = this.ui;
    this.line(u.done(this.num(this.score), this.num(this.asked)));
    this.wordSpans?.forEach((w) => w.classList.add('said')); // shown, not spoken: fully lit
    this.extra(`<div class="st-badge"><div class="medal" aria-hidden="true">★</div><div><b>${esc(u.badge)}</b><span>${esc(u.badgeSub)} ${this.num(this.score)}/${this.num(this.asked)}</span></div>
      <div class="btn-row"><button class="btn small primary" id="st-again">${esc(u.again)}</button><button class="btn small" id="st-free">${esc(u.free)}</button></div></div>`);
    $('st-again').onclick = () => this.start(0);
    $('st-free').onclick = () => this.stop();
    this.app.sound?.pin?.();
  }

  // ------------------------------------------------------------------ voice
  hush() {
    if (this.cur) { const c = this.cur; this.cur = null; c.done('stop'); }
    synth()?.cancel();
    this.player?.pause();
  }

  /** Speak one line with captions; resolves when it has been said (or skipped). Pause replays it. */
  async speak(text, tok) {
    this.line(text);
    for (;;) {
      await this.gate(tok);
      const how = await this.utter(text);
      this.check(tok);
      if (how !== 'pause') return;
    }
  }

  utter(text) {
    const rec = !this.muted && recordingFor(this.recordings, this.lang, text);
    if (rec) return this.playRecording(text, rec);
    return this.utterVoice(text);
  }

  /** Play a recorded line; the caption lights up in step with the audio. Pause resumes in place. */
  playRecording(text, rec) {
    return new Promise((resolve) => {
      const words = this.wordSpans, len = text.length;
      const a = this.player ||= new Audio();
      let finished = false, iv = 0;
      const done = (how) => {
        if (finished) return;
        finished = true;
        clearInterval(iv);
        a.onended = a.onerror = null;
        this.resumeAt = how === 'pause' ? { text, t: a.currentTime } : null;
        a.pause();
        if (how !== 'pause') words?.forEach((w) => w.classList.add('said'));
        if (this.cur?.done === done) this.cur = null;
        resolve(how);
      };
      this.cur = { done };
      const src = url(`story/${rec.file}`);
      if (!a.src.endsWith(src)) a.src = src;
      a.currentTime = this.resumeAt?.text === text ? this.resumeAt.t : 0;
      this.resumeAt = null;
      a.onended = () => done('end');
      a.onerror = () => { // a missing or broken file: say it with the browser voice instead
        if (finished) return;
        finished = true;
        clearInterval(iv);
        if (this.cur?.done === done) this.cur = null;
        this.utterVoice(text).then(resolve);
      };
      iv = setInterval(() => {
        if (!a.duration) return;
        const at = (a.currentTime / a.duration) * len;
        words?.forEach((w) => w.classList.toggle('said', +w.dataset.c < at));
      }, 90);
      a.play().catch(() => a.onerror?.()); // e.g. autoplay blocked before any click
    });
  }

  utterVoice(text) {
    return new Promise((resolve) => {
      const words = this.wordSpans;
      let finished = false;
      const done = (how) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (how !== 'pause') words?.forEach((w) => w.classList.add('said'));
        if (this.cur?.done === done) this.cur = null;
        resolve(how);
      };
      this.cur = { done };
      const n = text.split(/\s+/).length;
      const est = n / WPS + 1;
      // no voice for this language (e.g. no Hindi voice installed): captions only, never English
      const useVoice = !this.muted && synth() && (this.voice || (this.lang === 'en' && synth().getVoices().length === 0));
      let timer;
      if (!useVoice) {
        // captions only: light the words at reading speed
        const t0 = performance.now();
        const tick = () => {
          if (finished) return;
          const k = Math.floor(((performance.now() - t0) / 1000) * WPS);
          words?.forEach((w, i) => w.classList.toggle('said', i < k));
          if (k >= n) done('end'); else timer = setTimeout(tick, 120);
        };
        timer = setTimeout(tick, 120);
        return;
      }
      const u = new SpeechSynthesisUtterance(speechText(this.lang, text));
      try { if (this.voice) { u.voice = this.voice; u.lang = this.voice.lang; } else u.lang = this.langInfo.voiceLang; } catch { u.lang = this.langInfo.voiceLang; }
      u.rate = 0.95;
      u.pitch = 1.05;
      u.onboundary = (e) => {
        if (e.name && e.name !== 'word') return;
        words?.forEach((w) => w.classList.toggle('said', +w.dataset.c < e.charIndex));
      };
      u.onend = () => done('end');
      u.onerror = () => done('end');
      // some engines never fire onend: never hang the tour on it
      timer = setTimeout(() => done('end'), (est * 2 + 6) * 1000);
      synth().cancel();
      synth().speak(u);
    });
  }

  // ------------------------------------------------------------------ UI
  mount() {
    $('story')?.remove();
    const el = document.createElement('section');
    el.id = 'story';
    el.className = 'story-bar';
    el.setAttribute('aria-label', 'Story mode');
    document.body.appendChild(el);
    this.ro = new ResizeObserver(() => document.body.style.setProperty('--cap-top', `${Math.ceil(innerHeight - el.getBoundingClientRect().top)}px`));
    this.ro.observe(el);
    const b = $('btn-story');
    if (b) b.innerHTML = '■ END<span class="full"> STORY</span>';
  }

  render() {
    const el = $('story');
    if (!el) return;
    const ch = this.chapters[this.ci], u = this.ui;
    el.lang = this.lang;
    el.classList.toggle('min', !!this.min);
    el.innerHTML = `
      <div class="st-head">
        <svg class="st-avatar" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="#1d2b33" stroke="#9ddce5" stroke-width="2"/><path d="M9 21a11 11 0 0 1 22 0v3H9z" fill="#f2c6ae"/><rect x="12" y="17" width="16" height="7" rx="3.5" fill="#0b1820" stroke="#9ddce5"/><circle cx="16.5" cy="20.5" r="1.4" fill="#9ddce5"/><circle cx="23.5" cy="20.5" r="1.4" fill="#9ddce5"/><path d="M14 30h12" stroke="#df927b" stroke-width="3" stroke-linecap="round"/></svg>
        <div class="st-who"><b>${esc(u.guide)}</b><span>${esc(u.role)}</span></div>
        <div class="st-ch">${esc(u.chapter)} ${this.num(this.ci + 1)} · ${esc(ch.title.toUpperCase())}${!ch.free && !this.entitled ? ' · 🔒' : ''}</div>
        <select id="st-lang" aria-label="${esc(u.language)}">${LANGUAGES.map((l) => `<option value="${l.id}" ${l.id === this.lang ? 'selected' : ''} ${l.ready ? '' : 'disabled'}>${esc(l.name)}${l.ready ? '' : ` · ${esc(u.soon)}`}</option>`).join('')}</select>
        <button class="st-icon" id="st-mute" title="${esc(this.muted ? u.voiceOff : u.voiceOn)}" aria-pressed="${this.muted}">${this.muted ? '🔇' : '🔊'}</button>
        <button class="st-icon" id="st-min" title="${esc(this.min ? u.expand : u.minimise)}" aria-expanded="${!this.min}">${this.min ? '▴' : '▾'}</button>
        <button class="st-icon" id="st-close" title="${esc(u.close)}">✕</button>
      </div>
      <p class="st-line" id="st-line" aria-live="polite"></p>
      <p class="st-voice" id="st-voice"></p>
      <div id="st-extra"></div>
      <div class="st-ctl">
        <div class="st-dots" id="st-dots"></div>
        <button class="btn small" id="st-pause">${esc(this.paused ? u.play : u.pause)}</button>
        <button class="btn small primary" id="st-next" title="${esc(u.nextTitle)}">${esc(u.next)}</button>
      </div>`;
    $('st-close').onclick = () => this.stop();
    $('st-min').onclick = () => this.setMin(!this.min);
    $('st-lang').onchange = (e) => this.setLang(e.target.value);
    this.voiceNote();
    $('st-mute').onclick = () => {
      this.muted = !this.muted;
      this.render();
      // say the current line again in the new mode
      if (this.cur) { const c = this.cur; this.cur = null; synth()?.cancel(); c.done('pause'); }
    };
    $('st-pause').onclick = () => this.setPaused(!this.paused);
    $('st-next').onclick = () => this.next();
    this.renderDots();
    if (this.lastLine) this.line(this.lastLine);
  }

  renderDots(all = false) {
    const d = $('st-dots');
    if (!d) return;
    d.innerHTML = this.chapters.map((c, i) => `<button class="st-dot ${i === this.ci ? 'on' : ''} ${all || i < this.ci ? 'seen' : ''}" data-ch="${i}" title="${esc(this.ui.chapter)} ${this.num(i + 1)}: ${esc(c.title)}">${this.num(i + 1)}<span>${esc(c.title)}</span></button>`).join('');
    d.querySelectorAll('[data-ch]').forEach((b) => { b.onclick = () => { this.extra(''); this.play(+b.dataset.ch); }; });
  }

  setPaused(p) {
    this.paused = p;
    if (p && this.cur) { const c = this.cur; this.cur = null; synth()?.cancel(); c.done('pause'); }
    const b = $('st-pause');
    if (b) b.textContent = p ? this.ui.play : this.ui.pause;
  }

  /** NEXT: finish the current line now (or skip a "your turn" step). */
  next() {
    if (this.paused) this.setPaused(false);
    this.skipTask = true;
    if (this.cur) { const c = this.cur; this.cur = null; synth()?.cancel(); c.done('skip'); }
    setTimeout(() => { this.skipTask = false; }, 400);
  }

  line(text) {
    this.lastLine = text;
    const p = $('st-line');
    if (!p) return;
    let c = 0;
    p.innerHTML = text.split(/(\s+)/).map((w) => {
      const at = c;
      c += w.length;
      return /\s/.test(w) || !w ? w : `<span data-c="${at}">${esc(w)}</span>`;
    }).join('');
    this.wordSpans = [...p.querySelectorAll('span')];
  }

  /** Minimise to a small bar (narration keeps playing); it opens again by itself for a task or a quiz. */
  setMin(m) {
    this.min = m;
    const el = $('story'), b = $('st-min');
    el?.classList.toggle('min', m);
    if (b) { b.textContent = m ? '▴' : '▾'; b.title = m ? this.ui.expand : this.ui.minimise; b.setAttribute('aria-expanded', String(!m)); }
  }

  extra(html) {
    if (html && this.min) this.setMin(false);
    const x = $('st-extra');
    if (x) x.innerHTML = html;
    return x;
  }
}
