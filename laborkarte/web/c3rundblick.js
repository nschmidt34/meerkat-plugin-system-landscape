/* Laborkarte 3D – Rundblick (nur Raumstation): ein kleiner runder Knopf schwebt ueber der Mitte jedes Standorts: Heimnetz (Router),
   Internet-Knoten, Claude Code und die Aussenposten. Waehrend des Rundblicks wechseln A und D zum vorigen bzw. naechsten Standort,
   im Uhrzeigersinn; die Drehung laeuft dabei ohne Halt weiter. Ein Klick fliegt die Kamera genau ueber diesen Punkt; von schraeg oben kreist sie dann langsam um die Senkrechte
   durch ihn, nah genug, dass die Geraete gut zu erkennen sind; was weiter draussen liegt, zieht beim Drehen durchs Bild. So lange ist der Betrachter dort festgehalten.
   Zurueck: derselbe Knopf, Esc, Rechtsklick oder Gamepad B – dann geht es in die Ansicht, aus der man kam.
   Alles nur in diesem Browser: in der Konferenz hat jeder seinen eigenen Rundblick. */
import { path } from './c3sprung.js';

const PITCH = .8, SPEED = Math.PI * 2 / 70;          // PITCH: nur fuer die Rechnung, wie weit die ganze Station hineinpasst; eine Runde in 70 s
const NAH = .5, FLACH = .62;                          // gewaehlt ist halb so weit weg und halb so hoch, mit flacherem Blick (Nutzerwunsch)
const UMLENKEN = 1.2;                                 // s: neues Ziel, waehrend man noch fliegt
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const FOLLOW_UP = 6, REACH = 20;                      // so hoch schwebt der Knopf ueber seinem Geraet; so nah muss das Fadenkreuz heran
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k, ease = x => x * x * (3 - 2 * x);
const turn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 3.5v4.6h-4.6"/></svg>';

/* ------------------------------------------------------------------ Bildausschnitt: wie weit weg, damit alles bei jedem Drehwinkel hineinpasst */
const ANG = Array.from({ length: 48 }, (_, i) => [Math.sin(i / 48 * Math.PI * 2), Math.cos(i / 48 * Math.PI * 2)]);
/* points: [Abstand von der Achse, Hoehe]; box: erlaubtes Feld in Tangens-Einheiten (links/rechts x, oben, unten); holes: Felder, die frei bleiben */
export function fits(points, d, ty, pitch, box, holes = []) {
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  for (const [rho, y] of points) for (const [s, c] of ANG) {
    const depth = d - sp * (y - ty) - cp * rho * c;
    if (depth < 1) return false;
    const X = rho * s / depth, Y = (cp * (y - ty) - sp * rho * c) / depth;
    if (Math.abs(X) > box.x || Y > box.top || Y < -box.bottom) return false;
    for (const h of holes) if (X > h[0] && X < h[2] && Y > h[1] && Y < h[3]) return false;
  }
  return true;
}
export function frame(points, box, holes = [], pitch = PITCH) {
  const search = (ty, hs, hi) => { let lo = 40; if (!fits(points, hi, ty, pitch, box, hs)) return Infinity; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (fits(points, m, ty, pitch, box, hs)) hi = m; else lo = m; } return hi; };
  let best = { dist: 2600, ty: 0 }, free = Infinity;
  for (let ty = -160; ty <= 80; ty += 10) { const d = search(ty, [], 2600); if (d < free) { free = d; best = { dist: d, ty }; } }
  if (holes.length) {                                  // den Fenstern ausweichen, aber nicht um jeden Preis klein werden
    let d = free * 1.3, ty = best.ty;
    for (let t = best.ty - 30; t <= best.ty + 30; t += 10) { const q = search(t, holes, d); if (q < d) { d = q; ty = t; } }
    best = { dist: d, ty };
  }
  return best;
}

export function createRundblick(api) {
  const c3 = document.querySelector('#c3'), cv = api.canvas;
  const knobs = new Map();                             // id -> Knopf
  let state = null, at = null, saved = null, cur = null, fly = null, yaw = 0, key = '', checked = 0, target = null, hint = null;
  const active = () => state === 'in' || state === 'on';

  /* die Mittelpunkte der Standorte, im Uhrzeigersinn um die Mitte der Karte (von oben gesehen): Reihenfolge fuer A und D */
  function spots() {
    const st = api.st(), city = api.city(); if (!st || !city) return [];
    const out = [];
    for (const s of st.stations) {
      const id = s.kind === 'ring' ? s.hub : s.kind === 'cluster' && s.ixp ? s.nodes.find(n => S.N[n] && S.N[n].ixp) : null;
      if (id && city.nodes[id]) out.push({ id, s, o: city.nodes[id] });
      else if (s.kind === 'claude') out.push({ id: '#claude', s, name: s.name, klein: { ty: 24, weit: 1.2 }, o: { x: s.cx, z: s.cz, h: 50, comps: [] } });
      else if (s.kind === 'post') {
        const h = Math.max(10, ...s.nodes.map(n => (city.nodes[n] || {}).h || 0));
        out.push({ id: 'station:' + s.id, s, name: s.name, klein: { ty: 4, weit: .8 }, o: { x: s.cx, z: s.cz, h, comps: [] } });
      }
    }
    const w = q => Math.atan2(q.s.cx, -q.s.cz);
    return out.sort((a, b) => w(a) - w(b));
  }
  const name = id => (spots().find(q => q.id === id) || {}).name || api.label(id);
  /* alles, was zur Station gehoert: Rechner, Bauteile (samt Ausleger) und deren Schilder am Aussenrand */
  function points(spot) {
    const city = api.city(), c = spot.o, out = [[0, 0], [0, c.h + FOLLOW_UP]];
    const far = (x, z) => Math.hypot(x - c.x, z - c.z);
    for (const id of spot.s.nodes) {
      const o = city.nodes[id]; if (!o) continue;
      const r = far(o.x, o.z) + Math.max(o.w, o.d) / 2 + 3; out.push([r, 0], [r - 3, o.h]);
      for (const q of o.comps) { const rc = far(q.x, q.z) + (q.rund ? 10 : 7); out.push([rc, 0], [rc - 5, q.top + 4]); }
    }
    return out;
  }
  /* freies Feld: unter der Leiste oben, ueber dem Hinweis unten; die Fenster Karte und Auftragsfluss bleiben moeglichst frei */
  function room() {
    const cam = api.camera(), W = cv.clientWidth || 1, H = cv.clientHeight || 1, th = Math.tan(cam.fov * Math.PI / 360), tw = th * cam.aspect, o = cv.getBoundingClientRect();
    const bar = c3.querySelector('.c3bar'), top = (bar ? Math.max(0, bar.getBoundingClientRect().bottom - o.top) : 0) + 6, bottom = 62;
    const box = { x: tw * (1 - 24 / W), top: th * Math.max(.3, 1 - 2 * top / H), bottom: th * Math.max(.3, 1 - 2 * bottom / H) };
    const holes = [], px = [];
    for (const sel of ['#c3mapwin', '#ticker']) {
      const e = c3.querySelector(sel); if (!e || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const r = e.getBoundingClientRect(); if (r.width < 5 || r.height < 5) continue;
      const x0 = r.left - o.left, x1 = r.right - o.left, y0 = r.top - o.top, y1 = r.bottom - o.top;
      px.push([x0, y0, x1, y1].map(v => Math.round(v / 12)).join(','));
      holes.push([(2 * x0 / W - 1) * tw, (1 - 2 * y1 / H) * th, (2 * x1 / W - 1) * tw, (1 - 2 * y0 / H) * th]);
    }
    return { box, holes, key: [W, H, cam.fov, api.city().g.id, ...px].join('|') };
  }
  function aim(spot, now) {                             // Zielblick ohne Drehwinkel; neu gerechnet nur, wenn sich Fenster, Groesse oder Szene aendern
    if (target && now - checked < 500) return target;
    checked = now; const r = room(), k = spot.id + '|' + r.key;
    const mass = spots().find(q => q.s.kind === 'ring') || spot;                 // Abstand und Winkel wie im Heimlabor, auch am Internet-Knoten
    if (k !== key || !target) {
      key = k;
      const eigen = spot.klein, f = frame(eigen ? [[0, 0], [0, spot.o.h + FOLLOW_UP], [spot.s.R, 0], [spot.s.R * .6, spot.o.h]] : points(mass), r.box, r.holes);
      target = { tx: spot.o.x, ty: eigen ? eigen.ty : 0, tz: spot.o.z, dist: clamp(f.dist * (eigen ? eigen.weit : NAH), 40, 2600), pitch: FLACH };
    }
    return target;
  }

  function showHint(on, wo) {
    if (!hint) { hint = document.createElement('div'); hint.id = 'c3rbhint'; hint.hidden = true; c3.querySelector('#c3hud').appendChild(hint); }
    hint.hidden = !on;
    if (on) { hint.textContent = ''; const b = document.createElement('b'); b.textContent = 'Rundblick um ' + wo; hint.append(b, ' · A / D: Standort wechseln · zurück: ⟳, Esc, Rechtsklick oder Gamepad B'); }
    document.body.classList.toggle('c3-rundblick', on);
  }
  const fromTo = (from, to) => ({ from, to, t: 0, secs: 0 });
  function start(id) {
    const spot = spots().find(q => q.id === id); if (!spot || api.blocked()) return;
    const wechsel = active() && !!cur;                  // schon im Rundblick: nahtlos hinueber, die Drehung laeuft weiter
    const here = wechsel ? { ...cur } : api.view();
    if (!state) saved = here;                          // von hier kam man; waehrend des Rueckflugs bleibt es der alte Ort
    if (!wechsel) {
      api.prepare();
      const cam = api.camera(), dx = cam.position.x - spot.o.x, dz = cam.position.z - spot.o.z;
      yaw = Math.hypot(dx, dz) > 5 ? Math.atan2(dx, dz) : here.yaw;         // ohne grossen Schwenk: von der Seite, auf der man schon ist
    }
    let alt = null;
    if (wechsel && fly) { const z = fly.to(); alt = fly; alt.to = () => ({ ...z, yaw }); }      // das alte Ziel festhalten
    const vorher = wechsel ? at : null;
    at = id; state = 'in'; target = null; cur = { ...here }; fly = fromTo({ ...here }, () => ({ ...aim(spot, performance.now()), yaw }));
    Object.assign(fly, { wechsel, alt, vorher });
    showHint(true, name(id)); api.kick();
  }
  function weiter(schritt) {
    const list = spots(), i = list.findIndex(q => q.id === at);
    if (i >= 0 && list.length > 1) start(list[(i + schritt + list.length) % list.length].id);
  }
  function stop() {                                     // zurueck, wo man war
    if (!active()) return;
    state = 'out'; const back = saved; fly = fromTo({ ...cur }, () => back); showHint(false); api.kick();
  }
  function abort() {                                    // jemand anderes uebernimmt die Kamera: sie bleibt, wo sie gerade ist
    if (!state) return;
    state = null; fly = null; at = null; saved = null; showHint(false); api.kick();
  }
  const toggle = id => { if (active() && at === id) stop(); else start(id); };
  function eine(f, dt) {
    const a = f.from, to = f.to();
    f.t += dt;
    if (f.wechsel) {                                   // Standortwechsel: ein Bogen, der am Start und am Ziel ohne Stoss ansetzt; die Drehung laeuft weiter
      const weg = Math.hypot(to.tx - a.tx, to.tz - a.tz);
      f.secs ||= still() ? 1e-3 : clamp(2.4 + weg / 320, 2.6, 4.8);
      const u = Math.min(1, f.t / f.secs), x = u * u * u * (u * (u * 6 - 15) + 10), hoch = Math.min(420, weg * .45) * Math.sin(Math.PI * x) ** 2;
      return { u, v: { tx: lerp(a.tx, to.tx, x), ty: lerp(a.ty, to.ty, x), tz: lerp(a.tz, to.tz, x), dist: lerp(a.dist, to.dist, x) + hoch, yaw: to.yaw, pitch: lerp(a.pitch, to.pitch, x) } };
    }
    const cam = api.camera(), k = 2 * Math.tan(cam.fov * Math.PI / 360) * Math.max(1, cam.aspect);
    const p = path(Math.hypot(to.tx - a.tx, to.ty - a.ty, to.tz - a.tz), a.dist * k, to.dist * k);
    f.secs ||= still() ? 1e-3 : clamp(p.S * .62, 1.2, 2.8);
    const u = Math.min(1, f.t / f.secs), x = ease(u), now = p.at(p.S * x);
    const big = Math.max(a.dist, to.dist), dist = clamp(now.w / k, Math.min(a.dist, to.dist), big * 1.6);
    return { u, v: { tx: lerp(a.tx, to.tx, now.e), ty: lerp(a.ty, to.ty, now.e), tz: lerp(a.tz, to.tz, now.e), dist, yaw: a.yaw + turn(a.yaw, to.yaw) * x, pitch: lerp(a.pitch, to.pitch, x) } };
  }
  function bahn(f, dt) {                               // waehrend des Umlenkens laeuft die alte Bahn weiter und geht gleitend in die neue ueber
    const neu = eine(f, dt), u = neu.u >= 1;
    if (!f.alt) return { ende: u, v: u ? { ...f.to() } : neu.v };
    const alt = bahn(f.alt, dt).v, q = Math.min(1, f.t / UMLENKEN), m = ease(q), v = {};
    for (const n of ['tx', 'ty', 'tz', 'dist', 'pitch']) v[n] = lerp(alt[n], neu.v[n], m);
    v.yaw = alt.yaw + turn(alt.yaw, neu.v.yaw) * m;
    if (q >= 1) f.alt = null;
    return { ende: u && q >= 1, v };
  }
  function advance(dt) {
    const r = bahn(fly, dt);
    if (r.ende) fly = null;
    return r.v;
  }
  /* pro Bild aus stepCamera: true, solange der Rundblick die Kamera hat */
  function step(dt) {
    if (!state) return false;
    if (state === 'out') {
      cur = advance(dt); api.apply(cur);
      if (!fly) { state = null; at = null; saved = null; }
      return true;
    }
    const spot = spots().find(q => q.id === at); if (!spot || api.blocked()) { abort(); return false; }
    if (!api.holding()) yaw += dt * SPEED;             // eine offene Leinwand haelt das Bild an, damit sie vor einem stehen bleibt
    if (state === 'in') { cur = advance(dt); if (!fly) { state = 'on'; cur.yaw = yaw; } }
    else {
      const to = aim(spot, performance.now()), q = 1 - Math.exp(-dt * 2.5);
      for (const n of ['tx', 'ty', 'tz', 'dist', 'pitch']) cur[n] += (to[n] - cur[n]) * q;
      cur.yaw = yaw;
    }
    api.apply(cur);
    return true;
  }

  /* ---------------------------------------------------------------- die Knoepfe, pro Bild an ihren Platz */
  function knob(id) {
    let b = knobs.get(id); if (b) return b;
    b = document.createElement('button'); b.type = 'button'; b.className = 'c3rb'; b.dataset.id = id; b.innerHTML = ICON; b.style.display = 'none';
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.addEventListener('click', e => { e.stopPropagation(); b.blur(); toggle(id); });
    b.addEventListener('wheel', e => { e.preventDefault(); cv.dispatchEvent(new WheelEvent('wheel', e)); }, { passive: false });
    c3.querySelector('#c3lbl').appendChild(b); knobs.set(id, b); return b;
  }
  function update(v) {                                  // v: ein Vector3 zum Rechnen
    const list = api.blocked() ? [] : spots(), cam = api.camera(), W = cv.clientWidth, H = cv.clientHeight, seen = new Set();
    for (const { id, o } of list) {
      const b = knob(id); seen.add(id);
      v.set(o.x, o.h + FOLLOW_UP, o.z).project(cam);
      if (!(v.z < 1 && v.z > -1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1)) { b.style.display = 'none'; continue; }
      const on = active() && at === id, title = on ? 'Rundblick beenden' : 'Rundblick um ' + name(id);
      if (b.title !== title) { b.title = title; b.setAttribute('aria-label', title); b.setAttribute('aria-pressed', on); }
      b.classList.toggle('on', on); b.style.display = 'flex';
      b.style.transform = `translate(${((v.x + 1) / 2 * W).toFixed(1)}px,${((1 - v.y) / 2 * H).toFixed(1)}px) translate(-50%,-50%)`;
    }
    for (const [id, b] of knobs) if (!seen.has(id)) b.style.display = 'none';
  }
  const shown = () => [...knobs.values()].filter(b => b.style.display !== 'none' && b.checkVisibility());
  /* Fadenkreuz (Freiflug, Gamepad): liegt ein Knopf an dieser Stelle? */
  function pick(x, y) {
    for (const b of shown()) { const r = b.getBoundingClientRect(); if (Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) <= REACH) return { type: 'rundblick', id: b.dataset.id }; }
    return null;
  }

  /* ---------------------------------------------------------------- Ausstieg: Esc und Rechtsklick (immer eine Stufe: erst offene Seite, dann Rundblick) */
  const busyElsewhere = () => !!document.querySelector('#consent, #konf-menu:not([hidden]), #konf-panel:not([hidden]), #c3kino-pick:not([hidden])') || !!api.covered();
  window.addEventListener('keydown', e => {
    if (active() && (e.code === 'KeyA' || e.code === 'KeyD') && !e.ctrlKey && !e.metaKey && !e.altKey && !busyElsewhere() && !api.holding()
      && !(e.target.closest && e.target.closest('input, textarea, select, [contenteditable]'))) {
      e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) weiter(e.code === 'KeyD' ? 1 : -1); return;
    }
    if (state === 'out' && !['Escape', 'Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return abort();      // wer selbst steuert, bekommt die Kamera sofort
    if (!active() || e.key !== 'Escape' || S.sel || busyElsewhere() || (e.target.closest && e.target.closest('input, textarea, select'))) return;
    e.preventDefault(); e.stopImmediatePropagation(); stop();
  }, true);
  let right = null;
  window.addEventListener('pointerdown', e => {
    if (state === 'out' && !(e.target.closest && e.target.closest('.c3rb'))) abort();
    right = e.button === 2 && active() && !S.sel && !api.holding() && (e.target === cv || (e.target.closest && e.target.closest('#c3lbl'))) ? { x: e.clientX, y: e.clientY } : null;
  }, true);
  window.addEventListener('pointerup', e => {
    const r = right; right = null;
    if (r && e.button === 2 && Math.hypot(e.clientX - r.x, e.clientY - r.y) < 8) stop();
  }, true);
  window.addEventListener('wheel', () => { if (state === 'out') abort(); }, { capture: true, passive: true });
  c3.addEventListener('contextmenu', e => { if (active() || state === 'out') e.preventDefault(); });

  return {
    step, update, pick, toggle, start, stop, abort, active, weiter, orte: () => spots().map(q => q.id),
    busy: () => !!state, flying: () => !!fly, cancelReturn: () => { if (state === 'out') abort(); },
    station: () => { if (!active()) return null; const id = fly && fly.vorher && fly.t < fly.secs / 2 ? fly.vorher : at, s = spots().find(q => q.id === id); return s ? s.s : null; },
    dist: () => cur ? cur.dist : 0,
    rects: o => shown().concat(hint && !hint.hidden ? [hint] : []).map(b => { const r = b.getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top]; }),
    tip: id => `<b>Rundblick</b><p class="act">Klick: von oben um ${api.esc(name(id))} kreisen</p>`,
    dbg: { get state() { return state; }, get at() { return at; }, get cur() { return cur; }, get yaw() { return yaw; } },
  };
}
