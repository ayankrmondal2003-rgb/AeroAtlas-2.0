import * as THREE from 'three';

const v = new THREE.Vector3();

/** DOM labels pinned to 3D points. */
export class Labels {
  constructor(root) {
    this.root = root;
    this.groups = new Map();
  }

  group(name) {
    if (!this.groups.has(name)) this.groups.set(name, []);
    return this.groups.get(name);
  }

  add(groupName, { className = '', html = '', world, onClick, onEnter, onLeave, occlude, priority = 0 }) {
    const el = document.createElement('div');
    el.className = `mk ${className}`;
    el.innerHTML = html;
    if (onClick) el.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); });
    if (onEnter) el.addEventListener('pointerenter', onEnter);
    if (onLeave) el.addEventListener('pointerleave', onLeave);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.appendChild(el);
    const item = { el, lb: el.querySelector('.lb'), world: world.clone(), occlude, visible: true, hiddenByUser: false, priority };
    this.group(groupName).push(item);
    return item;
  }

  clear(groupName) {
    for (const it of this.group(groupName)) it.el.remove();
    this.groups.set(groupName, []);
  }

  setVisible(groupName, on) {
    for (const it of this.group(groupName)) it.el.style.display = on ? '' : 'none';
  }

  update(groupName, camera, w, h) {
    const shown = [];
    for (const it of this.group(groupName)) {
      if (it.el.style.display === 'none') continue;
      v.copy(it.world).project(camera);
      const behind = v.z > 1 || v.z < -1;
      const occl = it.occlude ? it.occlude(it) : false;
      const hide = behind || occl || it.hiddenByUser;
      it.el.classList.toggle('hidden', hide);
      if (!hide) {
        const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
        it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        it.screen = { x, y };
        if (it.card === undefined) it.card = it.el.querySelector('.card');
        if (it.card) {
          // keep the hover card on screen near the right and bottom edges
          it.el.classList.toggle('flipx', x > w - 300);
          it.el.classList.toggle('flipy', y > h - 220);
        }
        shown.push(it);
      }
    }
    // declutter: higher-priority labels keep their text, colliding ones shrink to a marker
    shown.sort((a, b) => b.priority - a.priority);
    const boxes = [];
    const dots = shown.filter((it) => it.el.classList.contains('active'))
      .map((it) => ({ it, box: [it.screen.x - 10, it.screen.y - 10, it.screen.x + 10, it.screen.y + 10] }));
    for (const it of shown) {
      const lb = it.lb;
      if (!lb) continue;
      if (it.lbW == null || it.lbW === 0) it.lbW = lb.offsetWidth;
      const { x, y } = it.screen;
      const over = (b, o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1];
      const hits = (b) => boxes.some((o) => over(b, o));
      // text should not cover another highlighted (explorable) marker's pulsing dot either
      const onDot = (b) => dots.some((d) => d.it !== it && over(b, d.box));
      // label on the right of its marker; if that collides, try the left before shrinking to a marker.
      // Highlighted (explorable) markers also try above and below, and never lose their text.
      const active = it.el.classList.contains('active');
      const H = it.lbH || (it.lbH = lb.offsetHeight || 30);
      const spot = (side, dy) => (side === 'l' ? [x - 14 - it.lbW, y - 12 + dy, x + 6, y - 12 + dy + H] : [x - 6, y - 12 + dy, x + 14 + it.lbW, y - 12 + dy + H]);
      const tries = [['r', 0], ['l', 0]].concat(active ? [['r', 25], ['l', 25], ['r', -28], ['l', -28]] : []);
      // a label that would run past the screen edge (narrow phone screens) counts as blocked on that side
      const off = (b) => b[0] < 4 || b[2] > w - 4;
      const pick = tries.find(([sd, dy]) => { const b = spot(sd, dy); return !off(b) && !hits(b) && !onDot(b); });
      const side = off(spot('r', 0)) && !off(spot('l', 0)) ? 'l' : 'r';
      const hit = !pick && !active && hits(spot(side, 0));
      const [sd, dy] = pick || [side, 0];
      it.el.classList.toggle('lb-left', sd === 'l');
      it.el.classList.toggle('lb-down', dy > 0);
      it.el.classList.toggle('lb-up', dy < 0);
      it.el.classList.toggle('crowd', hit);
      if (!hit) boxes.push(spot(sd, dy));
    }
  }
}
