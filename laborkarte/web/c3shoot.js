/* Laborkarte 3D – Schiess-Modus der Konferenz (versteckt, nur Spass). Ein: in der Szene Umschalt halten und P E N G tippen; dieselbe Folge schaltet aus.
   Zwei Waffen, MG und Railgun. Kein Schaden, nichts wird gesperrt: wer getroffen wird, hat gelbe Spritzer und Spruenge im Bild. Getroffen werden kann nur, wer selbst
   mitmacht; alle anderen merken nichts davon (der Dienst sagt ihnen nicht einmal, wer mitmacht). Kein Ton. */
import * as THREE from './vendor/three.module.min.js';
import * as conf from './conf.js';

const V3 = THREE.Vector3;
const KEYS = ['KeyP', 'KeyE', 'KeyN', 'KeyG'];
const WEAPONS = { mg: { name: 'MG', every: 110 }, rail: { name: 'Railgun', every: 1200 } };
const INK = ['#facc15', '#fde047', '#eab308', '#ffd60a'];      // gelb
const SVG = 'http://www.w3.org/2000/svg';
const rnd = (a, b) => a + Math.random() * (b - a), one = a => a[Math.random() * a.length | 0];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const svg = (tag, attrs, to) => { const e = document.createElementNS(SVG, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (to) to.appendChild(e); return e; };

export function createShooter(api) {
  const c3 = document.querySelector('#c3'), cv = document.querySelector('#c3cv');
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let on = false, gun = 'mg', hud = null, layer = null, held = 0, timer = 0, step = 0, stepAt = 0, syncAt = 0, splatAt = 0, shakeAt = 0;
  const last = { mg: 0, rail: 0 }, parts = [], hurt = new Map();      // parts: Geschosse und Spritzer in der Szene; hurt: getroffene Figuren

  const tell = body => conf.room('op', body);
  const menuOpen = () => { const m = document.querySelector('#konf-menu'); return !!(m && !m.hidden) || !!document.querySelector('#consent'); };
  const typing = () => { const a = document.activeElement; return !!(a && (a.isContentEditable || a.matches('input:not([type=checkbox]):not([type=range]), textarea, select'))); };
  const looking = () => api.active() && !api.vr() && conf.st.active && conf.inScene() && !document.hidden;      // sieht man die Szene gerade?
  const armed = () => on && looking() && !api.seated() && !menuOpen();
  const aiming = () => armed() && document.pointerLockElement === cv && !typing();

  /* ---------------------------------------------------------------- ein und aus */
  function set(v, quiet) {                            // quiet: von selbst geschaltet (Warm-up vor einem Termin), mit eigener Ansage
    if (v === on || (v && !conf.st.active)) return;
    on = v; release(); syncAt = performance.now();
    if (conf.st.active) tell({ op: 'shooter', on }).catch(e => conf.toast(e.message, 'err'));      // nach dem Ende der Sitzung gibt es nichts abzumelden
    if (on) {
      build();
      if (!api.seated()) conf.sceneCam('free');
      if (!quiet) conf.toast('Schieß-Modus an: nur Spaß, niemandem passiert etwas. Treffen kannst du nur, wer auch mitmacht.');
      clearInterval(build.watch); build.watch = setInterval(place, 250);
    } else {
      clearInterval(build.watch); c3.classList.remove('lks-on'); clearScene(); if (hud) hud.remove(); if (layer) layer.remove(); hud = layer = null;
      if (!quiet) conf.toast('Schieß-Modus aus.');
    }
    api.kick();
  }
  function build() {
    if (!document.querySelector('#lk-shoot-css')) { const l = el('link'); l.id = 'lk-shoot-css'; l.rel = 'stylesheet'; l.href = 'shooter.css'; document.head.appendChild(l); }
    layer = el('div', 'lks-fx'); hud = el('div', 'lks-hud'); hud.hidden = true;
    const cross = el('div', 'lks-cross'), gunBox = el('div', 'lks-gun'), bar = el('div', 'lks-bar');
    hud.append(cross, el('div', 'lks-mark', '✚'), gunBox, bar);
    c3.append(layer, hud); c3.classList.add('lks-on');
    dress(); place();
  }
  function dress() {                                  // Fadenkreuz, Waffe unten rechts und Zeile passend zur Waffe
    if (!hud) return;
    hud.dataset.gun = gun;
    const box = hud.querySelector('.lks-gun'); box.textContent = '';
    const s = svg('svg', { viewBox: '0 0 220 130' }, box), r = (x, y, w, h, fill, rx = 4) => svg('rect', { x, y, width: w, height: h, rx, fill }, s);
    if (gun === 'mg') { r(10, 44, 96, 10, '#64748b'); r(10, 58, 96, 10, '#475569'); r(92, 34, 100, 46, '#1f2937', 10); r(120, 76, 34, 44, '#3f3a36', 8); r(164, 70, 24, 56, '#111827', 8); r(104, 24, 44, 12, '#475569'); }
    else { r(6, 38, 130, 8, '#64748b', 3); r(6, 70, 130, 8, '#64748b', 3); for (let i = 0; i < 5; i++) r(26 + i * 22, 44, 9, 28, '#3b6b82', 3); r(128, 32, 66, 52, '#1f2937', 16); r(166, 74, 26, 52, '#111827', 9); svg('circle', { cx: 160, cy: 58, r: 9, fill: '#7dd3fc' }, s); }
    hud.querySelector('.lks-bar').textContent = `${WEAPONS[gun].name}  ·  1 MG  ·  2 Railgun  ·  Mausrad wechselt  ·  Umschalt+PENG beendet`;
  }
  function place() {
    if (!hud) return;
    if (!conf.st.active) return set(false);
    hud.hidden = !armed();
    layer.hidden = !looking();
    hud.classList.toggle('frei', document.pointerLockElement !== cv);
    if (!may()) release();
  }

  /* ---------------------------------------------------------------- Schiessen */
  const may = () => aiming() || (held === 2 && armed() && !typing());      // 2: Gamepad, braucht keine gefangene Maus
  function release() { held = 0; clearInterval(timer); timer = 0; }
  function trigger(src = 1) {
    release(); held = src; fire();
    timer = setInterval(() => { if (held && may()) fire(); else release(); }, WEAPONS[gun].every / 2);
  }
  function fire() {
    const now = performance.now();
    if (now - last[gun] < WEAPONS[gun].every || !armed()) return;
    last[gun] = now;
    const cam = api.camera(); cam.updateMatrixWorld();
    const from = new V3().setFromMatrixPosition(cam.matrixWorld), dir = cam.getWorldDirection(new V3());
    if (gun === 'mg') dir.add(new V3(rnd(-.012, .012), rnd(-.012, .012), rnd(-.012, .012))).normalize();
    /* wen trifft es? die naechste Figur eines Mitmachenden im Strahl */
    let hit = null, far = 1400;
    for (const p of conf.others()) {
      const f = api.folk.get(p.id);
      if (!p.shooter || !f || !f.vis || (p.at === 'workspace' && p.seat == null)) continue;
      const s = f.g.scale.x, c = f.at.clone(); c.y += 1.7 * s;
      const along = c.sub(from).dot(dir);
      if (along > 0 && along < far && c.addScaledVector(dir, -along).length() < 1.9 * s) { far = along; hit = p.id; }
    }
    const to = from.clone().addScaledVector(dir, hit ? far : 600);
    tracer(gun, cam.localToWorld(new V3(1.5, -1.3, -4)), to);
    if (hit) strike(hit, gun, to);
    recoil();
    tell({ op: 'shot', w: gun, to: to.toArray().map(v => Math.round(v * 10) / 10), hit }).catch(() => { });      // ein verlorener Schuss ist egal
  }
  function recoil() {
    if (!hud || still()) return;
    hud.querySelector('.lks-gun').animate([{ transform: gun === 'rail' ? 'translate(36px,22px) rotate(7deg)' : 'translate(10px,6px)' }, { transform: 'none' }], { duration: gun === 'rail' ? 420 : 100, easing: 'ease-out' });
  }
  function strike(pid, w, at) {                       // was Schuetze und Zuschauer an der getroffenen Figur sehen
    hurt.set(pid, { t: 0, w });
    const f = api.folk.get(pid);
    burst(at, w === 'rail' ? 46 : 11, f ? f.at.y : at.y - 3);
    if (hud && pid !== (conf.st.me && conf.st.me.id)) { const m = hud.querySelector('.lks-mark'); m.classList.remove('zeig'); void m.offsetWidth; m.classList.add('zeig'); }
  }

  /* ---------------------------------------------------------------- Geschosse und Konfetti in der Szene */
  function add(obj, life, tick) {
    const g = api.group(); if (!g) return;
    g.add(obj); parts.push({ obj, life, age: 0, tick });
    while (parts.length > 160) drop(parts.shift());
    api.kick();
  }
  function drop(p) { p.obj.parent && p.obj.parent.remove(p.obj); p.obj.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); }
  const paint = (color, k = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), transparent: true, depthWrite: false, toneMapped: false, fog: false });
  function rod(a, b, r, color, k) {
    const d = b.clone().sub(a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length() || 1, 6, 1, true), paint(color, k));
    m.position.copy(a).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize());
    return m;
  }
  function tracer(w, from, to) {
    const d = to.clone().sub(from), len = d.length();
    if (len < 1) return;
    d.normalize();
    if (w === 'mg') {
      if (still()) return add(rod(from, to, .06, '#e7e0c4', 1.1), .15, (m, q) => { m.material.opacity = .7 * (1 - q); });
      const L = Math.min(14, len), m = rod(new V3(), d.clone().multiplyScalar(L), .11, '#fef3c7', 1.6);
      return add(m, .14, (o, q) => { o.position.copy(from).addScaledVector(d, L / 2 + q * (len - L)); });
    }
    const g = new THREE.Group(), side = new V3(0, 1, 0).cross(d); if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize();
    const up = d.clone().cross(side), turns = Math.min(60, len / 6), pts = [];
    for (let i = 0; i <= 420; i++) { const q = i / 420, a = q * turns * Math.PI * 2, r = .9 * Math.min(1, q * 8); pts.push(from.clone().addScaledVector(d, q * len).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r)); }
    g.add(rod(from, to, .2, '#e0f2fe', 2), new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 420, .1, 4), paint('#38bdf8', 1.3)));
    add(g, .9, (o, q) => o.children.forEach(m => { m.material.opacity = 1 - q * q; }));
  }
  function burst(at, n, floor) {                       // gelbe Spritzer an der getroffenen Stelle, ein Teil bleibt als Lache liegen
    if (still()) n = Math.min(n, 6);
    const up = new V3(0, 1, 0);
    for (let i = 0; i < n; i++) {
      const size = rnd(.12, .42), m = new THREE.Mesh(new THREE.IcosahedronGeometry(size, 0), paint(one(INK))), v = new V3(rnd(-1, 1), rnd(-.1, 1.3), rnd(-1, 1)).multiplyScalar(still() ? 1.5 : rnd(4, 13));
      m.position.copy(at);
      add(m, rnd(.5, .9), (o, q, dt) => {
        if (!still()) { v.y -= 30 * dt; o.position.addScaledVector(v, dt); if (o.position.y < floor) { o.position.y = floor; v.set(0, 0, 0); } const sp = v.length(); o.scale.set(1, 1 + sp * .16, 1); if (sp) o.quaternion.setFromUnitVectors(up, v.clone().divideScalar(sp)); }
        o.material.opacity = 1 - q * q * q;
      });
    }
    for (let i = 0; i < Math.ceil(n / 12); i++) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(rnd(.5, 1.3), 9), paint(one(INK)));
      m.rotation.x = -Math.PI / 2; m.position.set(at.x + rnd(-2.2, 2.2), floor + .05 + i * .01, at.z + rnd(-2.2, 2.2));
      add(m, rnd(3, 4.5), (o, q) => { o.scale.setScalar(Math.min(1, .3 + q * 6)); o.material.opacity = .9 * (1 - q * q * q); });
    }
  }
  function clearScene() {
    parts.splice(0).forEach(drop);
    for (const id of hurt.keys()) { const f = api.folk.get(id); if (f) f.g.rotation.z = 0; }
    hurt.clear();
  }

  /* ---------------------------------------------------------------- eingehende Schuesse */
  conf.onShots(shots => {
    const me = conf.st.me;
    /* der Dienst weiss noch von frueher (Seite neu geladen) oder nicht mehr, dass wir mitmachen: angleichen */
    if (me && !!me.shooter !== on && performance.now() - syncAt > 3000) { syncAt = performance.now(); tell({ op: 'shooter', on }).catch(() => { }); }
    if (!on || !looking()) return;
    for (const s of shots) {
      if (!WEAPONS[s.w] || !Array.isArray(s.from) || !Array.isArray(s.to)) continue;
      const f = api.folk.get(s.by), mine = !!s.hit && !!me && s.hit === me.id, cam = api.camera();
      const from = f && f.vis ? f.at.clone().add(new V3(0, 2.6 * f.g.scale.x, 0)) : new V3(...s.from);
      cam.updateMatrixWorld();
      const to = mine ? cam.localToWorld(new V3(rnd(-1, 1), -1.4, -5)) : new V3(...s.to);
      tracer(s.w, from, to);
      if (mine) ouch(s.w);
      else if (s.hit) strike(s.hit, s.w, to);
    }
  });

  /* ---------------------------------------------------------------- getroffen: Unfug im Bild (keine Vollbildblitze) */
  function toy(node, ms, frames, opt) {
    if (!layer) return;
    layer.appendChild(node);
    while (layer.children.length > 60) layer.firstChild.remove();
    node.animate(still() || !frames ? [{ opacity: 1 }, { opacity: 1, offset: .7 }, { opacity: 0 }] : frames, { duration: ms, fill: 'forwards', ...opt });
    setTimeout(() => node.remove(), ms);
  }
  const at = (node, x, y) => { node.style.left = x + '%'; node.style.top = y + '%'; return node; };
  function blob(r, teeth, spike) {                      // unregelmaessiger Klecks mit einzelnen Zacken
    const pts = Array.from({ length: teeth }, (_, i) => { const a = i / teeth * Math.PI * 2 + rnd(-.1, .1), q = r * (Math.random() < spike ? rnd(1.35, 2.1) : rnd(.78, 1.08)); return [Math.cos(a) * q, Math.sin(a) * q]; });
    const mid = (a, b) => ((a[0] + b[0]) / 2).toFixed(1) + ' ' + ((a[1] + b[1]) / 2).toFixed(1);
    return 'M' + mid(pts[teeth - 1], pts[0]) + pts.map((p, i) => ` Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${mid(p, pts[(i + 1) % teeth])}`).join('') + 'Z';
  }
  function splat(x, y, size, ms) {                      // ein Treffer auf der "Scheibe": Klecks, Spritzer nach aussen, Tropfnasen
    const s = svg('svg', { viewBox: '-100 -100 200 240', class: 'lks-splat' }), c = one(INK), dir = rnd(0, Math.PI * 2);
    svg('path', { d: blob(30, 22, .28), fill: c }, s);
    svg('path', { d: blob(17, 12, .1), fill: '#a16207', opacity: .45 }, s);
    for (let i = 0; i < 22; i++) {                      // die meisten fliegen in eine Richtung weiter
      const a = dir + (i < 15 ? rnd(-.55, .55) : rnd(0, Math.PI * 2)), d = rnd(40, 96), r = rnd(1.4, 6.5) * (1 - d / 160);
      svg('ellipse', { cx: (Math.cos(a) * d).toFixed(1), cy: (Math.sin(a) * d).toFixed(1), rx: (r * rnd(1.3, 2.6)).toFixed(1), ry: r.toFixed(1), transform: `rotate(${(a * 180 / Math.PI).toFixed(0)} ${(Math.cos(a) * d).toFixed(1)} ${(Math.sin(a) * d).toFixed(1)})`, fill: c }, s);
    }
    for (const dx of [rnd(-20, -6), rnd(-2, 8), rnd(12, 22)]) {
      const len = rnd(30, 105), w = rnd(3.5, 7), drip = svg('g', { class: 'lks-drip' }, s);
      svg('rect', { x: dx - w / 2, y: 8, width: w, height: len, rx: w / 2, fill: c }, drip); svg('circle', { cx: dx, cy: 8 + len, r: w * .72, fill: c }, drip);
      if (!still()) drip.animate([{ transform: 'scaleY(.15)' }, { transform: 'scaleY(1)' }], { duration: ms * rnd(.5, .85), easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' });
    }
    at(s, x, y); s.style.width = `min(${size}vw, ${size * 14}px)`;
    toy(s, ms, [{ transform: 'translate(-50%,-42%) scale(.25)', opacity: 0 }, { transform: 'translate(-50%,-42%) scale(1)', opacity: .95, offset: .05 }, { transform: 'translate(-50%,-40%) scale(1)', opacity: .9, offset: .65 }, { transform: 'translate(-50%,-36%) scale(1)', opacity: 0 }]);
  }
  function crack() {                                  // Spruenge in der "Scheibe"
    const x = rnd(250, 750), y = rnd(150, 410), s = svg('svg', { viewBox: '0 0 1000 560', preserveAspectRatio: 'none', class: 'lks-crack' });
    let d = '';
    const ends = [];
    for (let i = 0; i < 13; i++) {
      let a = i / 13 * Math.PI * 2 + rnd(-.2, .2), px = x, py = y;
      d += `M${x} ${y}`;
      for (let k = 0; k < 4; k++) { a += rnd(-.35, .35); const L = rnd(30, 75); px += Math.cos(a) * L; py += Math.sin(a) * L; d += ` L${px.toFixed(0)} ${py.toFixed(0)}`; if (k === 1) ends.push([px, py]); }
    }
    ends.forEach((p, i) => { const q = ends[(i + 1) % ends.length]; d += ` M${p[0].toFixed(0)} ${p[1].toFixed(0)} L${q[0].toFixed(0)} ${q[1].toFixed(0)}`; });
    svg('path', { d, class: 'dunkel' }, s); svg('path', { d, class: 'hell' }, s);
    toy(s, 2800);
  }
  function shake(rail) {
    if (still() || performance.now() - shakeAt < (rail ? 0 : 450)) return;
    shakeAt = performance.now();
    const k = rail ? 1 : .25;
    cv.animate([0, 1, -1, .7, -.6, .35, -.2, 0].map(v => ({ transform: `translate(${v * 22 * k}px,${v * -9 * k}px) rotate(${v * 2.4 * k}deg) scale(${1 + .05 * k})` })), { duration: rail ? 800 : 180 });
  }
  function ouch(w) {                                   // am Rand, die Bildmitte bleibt halbwegs frei
    const edge = () => [Math.random() < .5 ? rnd(4, 30) : rnd(70, 96), rnd(12, 78)];
    if (w === 'rail') { crack(); for (let i = 0; i < 4; i++) splat(...edge(), rnd(18, 30), rnd(2800, 3600)); splat(rnd(38, 62), rnd(30, 55), 24, 2600); shake(true); return; }
    const now = performance.now();
    if (now - splatAt > 180) { splatAt = now; splat(...edge(), rnd(9, 17), rnd(1700, 2400)); }
    shake(false);
  }

  /* ---------------------------------------------------------------- pro Bild (c3konf.update, nach den Figuren) */
  function update(dt) {
    if (on) place();
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]; p.age += dt;
      if (p.age >= p.life || !on) { drop(p); parts.splice(i, 1); } else p.tick(p.obj, p.age / p.life, dt);
    }
    for (const [id, h] of hurt) {                     // die getroffene Figur torkelt, bei der Railgun dreht sie eine Pirouette
      const f = api.folk.get(id); h.t += dt;
      const L = h.w === 'rail' ? 1.3 : .45, left = f && on ? Math.max(0, 1 - h.t / L) : 0;
      if (f && !still()) { f.g.rotation.z = Math.sin(h.t * 20) * .45 * left; if (h.w === 'rail' && left) f.g.rotation.y = f.yaw + left * left * Math.PI * 6; }
      if (!left) { if (f) { f.g.rotation.z = 0; f.g.rotation.y = f.yaw; } hurt.delete(id); }
    }
  }

  /* ---------------------------------------------------------------- Tasten und Maus */
  conf.onKey(e => {
    if (['ShiftLeft', 'ShiftRight'].includes(e.code)) return;
    const usable = conf.st.active && api.active() && conf.inScene() && !menuOpen() && !typing() && !e.ctrlKey && !e.altKey && !e.metaKey;
    const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (usable && e.shiftKey && KEYS.includes(e.code)) {
      if (e.repeat) { if (step) take(); return; }
      const now = performance.now();
      if (now - stepAt > 2000) step = 0;
      step = e.code === KEYS[step] ? step + 1 : e.code === KEYS[0] ? 1 : 0;
      stepAt = now;
      if (step > 1) take();                           // ab dem zweiten Buchstaben loest die Folge nichts anderes aus
      if (step === KEYS.length) { step = 0; set(!on); }
      return;
    }
    step = 0;
    if (aiming() && !e.shiftKey && (e.code === 'Digit1' || e.code === 'Digit2')) { take(); swap(e.code === 'Digit1' ? 'mg' : 'rail'); }      // 2 schaltet sonst auf die flache Karte
  });
  function swap(w) { if (w !== gun) { gun = w; release(); dress(); } }
  window.addEventListener('pointerdown', e => { if (e.button !== 0 || e.target !== cv || !aiming()) return; e.preventDefault(); e.stopImmediatePropagation(); trigger(); }, true);
  window.addEventListener('pointerup', e => { if (e.button === 0 && held) { e.stopImmediatePropagation(); release(); } }, true);
  window.addEventListener('wheel', e => { if (e.target !== cv || !aiming()) return; e.preventDefault(); e.stopImmediatePropagation(); if (e.deltaY) swap(gun === 'mg' ? 'rail' : 'mg'); }, { capture: true, passive: false });
  window.addEventListener('blur', release);
  document.addEventListener('pointerlockchange', () => { release(); if (on) place(); });

  const pad = { armed: () => armed() && !typing(), trigger: () => trigger(2), release, swap: () => swap(gun === 'mg' ? 'rail' : 'mg') };
  return { update, pad, busy: () => parts.length > 0 || hurt.size > 0, arm: v => set(v, true), armed: () => on };
}
