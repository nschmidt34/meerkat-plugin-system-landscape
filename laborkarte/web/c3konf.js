/* Laborkarte 3D – Konferenzraum (nur Raumstation; beim Gastgeber immer, bei Gaesten waehrend der Sitzung): eine Plattform mit zehn Plaetzen im
   Bogen und einer grossen Leinwand davor. Wer dabei ist, steht als kleine Figur mit Namensschild in der Szene: sitzend auf seinem Platz, sonst dort, wo seine Kamera ist.
   Auf dem Platz haelt die Kamera frontal vor der Leinwand (wie im Kino, c3kino.js); darueber liegt deckungsgleich die Bedienoberflaeche (confboard.js). */
import * as THREE from './vendor/three.module.min.js';
import { clamp, canvasTex } from './c3kit.js';
import { Parts, hullMat, glowMat, meshOf } from './c3st.js';
import { makeWorker } from './c3actors.js';
import * as conf from './conf.js';
import { createShooter } from './c3shoot.js';

const V3 = THREE.Vector3, M4 = THREE.Matrix4;
const SW = 80, SH = 45, FOV = 40;                    // Leinwand 16:9 in Welteinheiten, Blickwinkel auf dem Platz
const DY = 96, CY = DY + 13 + SH / 2;                // Deck ueber allen Autobahnen, Mitte der Leinwand
const SEATS = 10, ARC = 56, ARC_Z = -13, SPREAD = 1.06;      // Plaetze im Bogen (Radius, Mittelpunkt vor der Leinwand, halber Winkel)
const DECK_R = 60, DECK_Z = 24;
const H1 = [.50, .55, .63], H2 = [.25, .29, .37], H3 = [.075, .09, .13], H4 = [.135, .16, .22], DECKC = [.105, .125, .175];
const VIOLET = [1.25, .85, 2.6], VSOFT = [.5, .34, 1.05], WIN = [2.3, 1.75, .95];
const FREE = 0x5eead4;

export function createKonf(api) {
  const c3 = document.querySelector('#c3'), cv = document.querySelector('#c3cv');
  c3.insertBefore(conf.board.root, document.querySelector('#c3hud').nextSibling);
  let cx = 0, cz = 0, scene = null, shown = false, seat = false, k = 0, fovOwn = false, texVersion = -1, hoverSeat = -1, labelKey = '', lastTs = 0;
  const folk = new Map();                            // pid -> Figur
  const shooter = createShooter({ ...api, folk, group: () => scene && shown ? scene.folk : null, seated: () => seat });      // versteckt, c3shoot.js
  const taken = () => { const m = new Map(); for (const p of conf.st.people) if (p.seat != null) m.set(p.seat, p); return m; };
  const seatAt = i => { const a = -SPREAD + i * (2 * SPREAD / (SEATS - 1)); return [cx + Math.sin(a) * ARC, cz + ARC_Z + Math.cos(a) * ARC, Math.atan2(-Math.sin(a), -Math.cos(a))]; };

  const station = {
    id: '#konf', kind: 'konf', name: 'Konferenz', R: 70, nodes: [], get cx() { return cx; }, get cz() { return cz + DECK_Z; }, get hidden() { return !shown; },
    html: () => { if (!conf.st.active) return '<i class="dot off"></i><span><b>Konferenz</b><small>Taste G: Gäste einladen</small></span>'; const n = conf.st.people.length, sit = conf.st.people.filter(p => p.seat != null).length; return `<i class="dot on"></i><span><b>Konferenz</b><small>${n} ${n === 1 ? 'Person' : 'Personen'} · ${sit} am Platz</small></span>`; },
    anchor: out => out.set(cx, CY + SH / 2 + (conf.GUEST ? 15 : 21), cz),
    view: cam => cam === 'rts' ? { tx: cx, ty: DY + 20, tz: cz + 18, yaw: 0, pitch: .4, dist: 185 } : { x: cx, y: DY + 62, z: cz + 165, yaw: 0, pitch: -.24 },
  };

  /* ---------------------------------------------------------------- Aufbau */
  /* ein freier Ort im Orbit, in den keine Station hineinragt */
  function spot(st) {
    const free = [[0, 20], [0, 190], [0, -150], [0, 560], [0, -720]].find(([x, z]) => st.stations.every(s => Math.hypot(s.cx - x, s.cz - z - DECK_Z) > s.R + 72));
    return free || [0, st.bounds[3] + 140];
  }
  function deck(H, G, x, z) {
    const p = [[0, .4], [DECK_R, .4], [DECK_R + 2.5, -2], [DECK_R + 2.5, -5], [DECK_R * .72, -10], [0, -10]].map(q => new THREE.Vector2(q[0], q[1])).reverse();
    const geo = new THREE.LatheGeometry(p, 72); geo.computeVertexNormals();
    H.add(geo, DECKC, x, DY, z);
    G.tor(DECK_R - 1.6, .45, x, DY + .55, z, VIOLET, Math.PI / 2, 0, 0, 96);
    G.tor(DECK_R + 2.6, .3, x, DY - 3.4, z, VSOFT, Math.PI / 2, 0, 0, 96);
    G.band(DECK_R + 2.7, DY - 6.4, 72, WIN, 1.3, .8, x, z, .35, 5);
    H.cyl(14, 4, 26, x, DY - 23, z, H1, 16); G.tor(9.4, .5, x, DY - 24, z, VIOLET); G.sph(2.6, x, DY - 37.5, z, VIOLET, 12);
    for (const s of [-1, 1]) { H.box(30, .6, .6, x + s * (DECK_R + 16), DY - 6, z, H2); for (let i = 0; i < 4; i++) H.box(5.6, .3, 17, x + s * (DECK_R + 7 + i * 6.4), DY - 6, z, i % 2 ? [.10, .19, .42] : [.025, .055, .17]); }
  }
  function chair(H, G, x, z, yaw) {
    H.at(new M4().makeRotationY(yaw).setPosition(x, DY, z)); G.at(H.m);
    H.cyl(1.5, 2.1, .8, 0, .8, 0, H4, 14); H.cyl(.55, .55, 1.6, 0, 1.8, 0, H1, 10);
    H.box(4.8, .8, 4.4, 0, 2.8, 0, H2); H.box(4.8, 3.2, .9, 0, 4.4, -2.4, H1, 0, -.12); H.box(3.6, 2, .4, 0, 4.5, -1.95, H3, 0, -.12);
    for (const s of [-1, 1]) H.box(.7, .5, 3.6, s * 2.75, 4.2, -.2, H1);
    G.box(3.6, .22, .2, 0, 6.15, -2.65, VIOLET);
    H.at(); G.at();
  }

  const wanted = () => conf.st.active;           // die Buehne gibt es erst, wenn eingeladen ist; gestartet wird mit G oder dem Knopf "Konferenz"

  function build(g, city, st) {
    dropFolk();
    [cx, cz] = spot(st);
    const group = new THREE.Group(); group.name = 'konferenz'; g.add(group);
    const H = new Parts(), G = new Parts();
    deck(H, G, cx, cz + DECK_Z);

    /* Rahmen der Leinwand auf zwei Pfeilern */
    H.box(SW + 4, SH + 4, 1.6, cx, CY, cz - 1.1, H3);
    for (const s of [-1, 1]) {
      H.box(SW + 4, 1.2, 1.4, cx, CY + s * (SH / 2 + 1.4), cz - .1, H1); H.box(1.2, SH + 4, 1.4, cx + s * (SW / 2 + 1.4), CY, cz - .1, H1);
      H.box(3, CY - DY + SH / 2 + 8, 3, cx + s * (SW / 2 + 5), (DY + CY + SH / 2 + 8) / 2, cz - .6, H2);
      H.cyl(3.4, 4.2, 1.6, cx + s * (SW / 2 + 5), DY + 1.2, cz - .6, H4, 12);
      G.box(.5, SH, .4, cx + s * (SW / 2 + 5), CY, cz + 1, VIOLET);
      G.sph(1.1, cx + s * (SW / 2 + 5), CY + SH / 2 + 9, cz - .6, VIOLET, 10);
      H.box(4, .7, .7, cx + s * (SW / 2 + 3), CY + s * 0 + 12, cz - .6, H1); H.box(4, .7, .7, cx + s * (SW / 2 + 3), CY - 12, cz - .6, H1);
    }
    G.box(SW - 6, .4, .3, cx, CY - SH / 2 - 2.8, cz + .2, VIOLET);

    for (let i = 0; i < SEATS; i++) { const [x, z, yaw] = seatAt(i); chair(H, G, x, z, yaw); }

    const hull = meshOf(H, hullMat()), glow = meshOf(G, glowMat());
    group.add(hull, glow);

    const host = !conf.GUEST, sw = host ? 52 : 36, sh = host ? 13.9 : 6;      // beim Gastgeber ist das Schild zugleich der Knopf zum Einladen
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, map: canvasTex(960, host ? 256 : 160, (c, w) => {
      const word = () => c.fillText('KONFERENZ', w / 2, 86, w - 40);
      c.font = '800 108px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = '#8b5cf6'; c.shadowBlur = 24; c.fillStyle = '#c4b5fd'; word(); c.shadowBlur = 6; c.fillStyle = '#f5f3ff'; word();
      if (!host) return;
      c.shadowBlur = 16; c.fillStyle = '#5b3fc4'; c.strokeStyle = '#ddd6fe'; c.lineWidth = 6; c.beginPath(); c.roundRect(w / 2 - 440, 154, 880, 98, 49); c.fill(); c.stroke();
      c.shadowBlur = 0; c.fillStyle = '#fff'; c.font = '700 66px system-ui,sans-serif'; c.fillText('+ Gäste einladen (G)', w / 2, 206, 840);
    }) }));
    sign.position.set(cx, CY + SH / 2 + (host ? 10 : 6.6), cz + .1); group.add(sign);

    const tex = new THREE.CanvasTexture(conf.board.canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false, color: 0xd0d0d0 }));      // etwas gedaempft: das weisse Blatt soll nicht ueberstrahlen
    screen.position.set(cx, CY, cz); group.add(screen);

    /* Ringe unter den Plaetzen: frei, besetzt (Farbe der Person), unter dem Zeiger */
    const marks = [], proxies = [];
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    for (let i = 0; i < SEATS; i++) {
      const [x, z] = seatAt(i);
      const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 4.3, 36), new THREE.MeshBasicMaterial({ color: FREE, transparent: true, opacity: .75, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, DY + .7, z); group.add(ring); marks.push(ring);
      const hit = new THREE.Mesh(new THREE.BoxGeometry(8.4, 12, 8.4), hidden); hit.position.set(x, DY + 5.5, z); hit.userData.pick = { type: 'seat', id: 'seat' + i, n: i }; group.add(hit); proxies.push(hit);
    }
    const front = new THREE.Mesh(new THREE.BoxGeometry(SW + 6, SH + 7, 4), hidden); front.position.set(cx, CY, cz - 1); front.userData.pick = { type: 'konf', id: '#konf' }; group.add(front); proxies.push(front);
    if (host) { const b = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, 4), hidden); b.position.copy(sign.position); b.userData.pick = { type: 'konfmenu', id: '#konfmenu' }; group.add(b); proxies.push(b); }
    scene = { group, tex, marks, proxies, pick: city.pick, folk: new THREE.Group() };
    g.add(scene.folk);
    texVersion = -1; labelKey = ''; shown = false; group.visible = scene.folk.visible = false;
    show(wanted());
  }
  function unbuild() { if (!scene) return; leaveView(); dropFolk(); scene = null; }
  function show(on) {
    shown = on; if (!scene) return;
    scene.group.visible = scene.folk.visible = on;
    for (const p of scene.proxies) {                  // was nicht da ist, laesst sich auch nicht anklicken
      const i = scene.pick.indexOf(p);
      if (on && i < 0) scene.pick.unshift(p); else if (!on && i >= 0) scene.pick.splice(i, 1);
    }
    if (!on) dropFolk();
    api.relabel(); api.kick();
  }

  /* ---------------------------------------------------------------- Figuren der Teilnehmer */
  function figure(p) {
    const f = makeWorker(p.color), label = document.createElement('div');
    label.className = 'c3l k-gast'; label.style.display = 'none'; label.style.setProperty('--h', p.color); document.querySelector('#c3lbl').appendChild(label);
    scene.folk.add(f.g);
    /* der Gastgeber kann auf Figur oder Schild klicken (oder ins Fadenkreuz nehmen), um jemanden rauszuwerfen */
    let hit = null;
    if (!conf.GUEST && !p.host) {
      hit = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false })); hit.userData.pick = { type: 'gast', id: p.id }; hit.position.y = -1e5;
      scene.folk.add(hit); hit.updateMatrixWorld(); scene.pick.unshift(hit);
      label.classList.add('k-kick'); label.title = 'Klick: rauswerfen'; label.addEventListener('click', e => { e.stopPropagation(); conf.askKick(p.id); });
    }
    return { ...f, hit, label, at: new V3(), yaw: 0, placed: false, name: '' };
  }
  function drop(f) {
    f.label.remove(); f.g.parent && f.g.parent.remove(f.g); f.g.traverse(o => { if (o.isMesh && o.material === f.mat) o.material.dispose(); });
    if (f.hit) { const i = scene ? scene.pick.indexOf(f.hit) : -1; if (i >= 0) scene.pick.splice(i, 1); f.hit.parent && f.hit.parent.remove(f.hit); f.hit.geometry.dispose(); f.hit.material.dispose(); }
  }
  function dropFolk() { for (const f of folk.values()) drop(f); folk.clear(); }
  /* der Klickkasten umschliesst die Figur samt Luft darueber; sitzend auch den ganzen Platz darunter */
  function aim(f, sitting, s) {
    if (!f.hit) return;
    if (!f.vis) { f.hit.position.y = -1e5; }
    else if (sitting) { f.hit.position.set(f.at.x, DY + 7, f.at.z); f.hit.scale.set(9, 16, 9); }
    else { f.hit.position.set(f.at.x, f.at.y + 2.6 * s, f.at.z); f.hit.scale.set(3.4 * s, 6 * s, 3.4 * s); }
    f.hit.updateMatrixWorld();
  }
  const _v = new V3();
  function people(dt) {
    const cam = api.camera(), list = conf.others(), here = new Set(list.map(p => p.id));
    for (const [id, f] of folk) if (!here.has(id)) { drop(f); folk.delete(id); api.kick(); }
    let watching = 0, moved = false;
    for (const p of list) {
      let f = folk.get(p.id); if (!f) { f = figure(p); folk.set(p.id, f); moved = true; }
      const name = p.name + (p.host ? (p.name === 'Gastgeber' ? '' : ' · Gastgeber') : p.at === 'workspace' && p.seat == null ? ' · im Arbeitsplatz' : '');
      if (name !== f.name) { f.name = name; f.label.textContent = name; }
      let to = null, yaw = 0, s = 2.2, sitting = p.seat != null && p.seat < SEATS;
      if (sitting) { const [x, z, a] = seatAt(p.seat); to = [x, DY + 1.15, z]; yaw = a; s = 3; }
      else if (p.at === 'workspace' && api.portal()) { const at = api.portal(), a = 2.4 + watching++ * 1.1; to = [at.x + Math.cos(a) * 9, at.y - 6, at.z + Math.sin(a) * 9]; yaw = Math.atan2(-Math.cos(a), -Math.sin(a)); }
      else if (p.pos) { s = clamp(cam.position.distanceTo(_v.set(p.pos[0], p.pos[1], p.pos[2])) / 75, 2.2, 7); to = [p.pos[0], p.pos[1] - 2.3 * s, p.pos[2]]; yaw = (p.pos[3] || 0) + Math.PI; }
      /* wer mir mit seiner Kamera im Gesicht steht, wird nicht gezeichnet */
      const vis = !!to && (sitting || cam.position.distanceTo(_v.set(to[0], to[1] + 2 * s, to[2])) > 9);
      f.g.visible = vis; f.vis = vis;
      if (!vis) { aim(f); continue; }
      const q = f.placed ? 1 - Math.exp(-dt * 6) : 1;
      if (Math.abs(f.at.x - to[0]) + Math.abs(f.at.y - to[1]) + Math.abs(f.at.z - to[2]) > .05) moved = true;
      f.at.lerp(_v.set(...to), q); f.yaw += Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw)) * q; f.placed = true;
      f.g.position.copy(f.at); f.g.rotation.y = f.yaw; f.g.scale.setScalar(s);
      const r = f.rig;
      r.legL.rotation.x = r.legR.rotation.x = sitting ? -1.45 : 0; r.armL.rotation.x = r.armR.rotation.x = sitting ? -.6 : 0;
      f.base.visible = !sitting; f.top = f.at.y + (sitting ? 3.4 : 3.3) * s + 1;
      aim(f, sitting, s);
    }
    if (moved) api.kick();
  }
  function labels() {
    const cam = api.camera(), W = cv.clientWidth, H = cv.clientHeight;
    for (const f of folk.values()) {
      let on = shown && f.vis && !seat && api.cfg.labels;
      if (on) { _v.set(f.at.x, f.top, f.at.z); const d = cam.position.distanceTo(_v); _v.project(cam); on = _v.z < 1 && _v.z > -1 && Math.abs(_v.x) < 1.05 && Math.abs(_v.y) < 1.05 && d < 1500; }
      const show_ = on ? '' : 'none'; if (f.label.style.display !== show_) f.label.style.display = show_;
      if (on) { f.label.style.transform = `translate(${((_v.x + 1) / 2 * W).toFixed(1)}px,${((1 - _v.y) / 2 * H).toFixed(1)}px) translate(-50%,-100%)`; f.label.style.zIndex = String(Math.round((1 - _v.z) * 1000) + 500); }
    }
  }

  /* ---------------------------------------------------------------- Platz nehmen und aufstehen */
  function classes(on) { c3.classList.toggle('konf-on', on); document.body.classList.toggle('konf-on', on); }
  function setSeat(on) {
    if (on === seat) return;
    if (on) api.prepare();
    seat = on; classes(on); conf.board.seat(on); api.kick();
    if (!on) conf.board.settled(false);
  }
  function leaveView() {
    if (conf.st.seat != null) conf.stand();
    setSeat(false);
    if (k || fovOwn) { k = 0; fov(api.cfg.fov); fovOwn = false; }
  }
  function click(p) {
    if (p.type === 'gast') return conf.askKick(p.id);
    if (p.type === 'konfmenu' || !conf.st.active) return conf.openMenu();
    if (p.type === 'konf') return conf.takeSeat();
    const who = taken().get(p.n);
    if (who && (!conf.st.me || who.id !== conf.st.me.id)) return conf.toast('Hier sitzt schon ' + who.name + '.');
    conf.sit(p.n);
  }
  function tip(p) {
    const box = document.createElement('div');
    const add = (tag, text, cls) => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; box.appendChild(e); };
    if (p.type === 'gast') { const who = conf.person(p.id); add('b', who ? who.name : 'Gast'); if (who) add('p', conf.whereText(who)); add('p', 'Klick: rauswerfen', 'act'); }
    else if (p.type === 'konfmenu' || !conf.st.active) { add('b', 'Konferenz'); add('p', conf.st.active ? 'Einladungslink, Warteraum, rauswerfen.' : 'Gäste per Link in deine Szene einladen. Vorher kommt ein Hinweis, was sie sehen.'); add('p', conf.st.active ? 'Klick oder Taste G: Gäste einladen' : 'Klick oder Taste G: Sitzung starten', 'act'); }
    else if (p.type === 'konf') { add('b', 'Leinwand'); add('p', 'Whiteboard, Browser und die Fenster des Gastgebers.'); add('p', 'Klick: Platz nehmen', 'act'); }
    else {
      const who = taken().get(p.n);
      add('b', 'Platz ' + (p.n + 1)); add('span', who ? 'besetzt' : 'frei', 'st ' + (who ? 'warn' : 'on'));
      if (who) add('p', who.name); else add('p', 'Klick: hinsetzen und mitmachen', 'act');
    }
    return box.innerHTML;                              // aus textContent entstanden: Namen bleiben Text
  }
  const onSeat = e => (seat || !!conf.tourGuide()) && api.active() && e.target === cv;      // auch beim Folgen lenkt die eigene Maus nichts
  window.addEventListener('pointerdown', e => { if (!onSeat(e)) return; e.preventDefault(); e.stopImmediatePropagation(); if (e.button === 2) conf.stand(); }, true);
  window.addEventListener('pointerup', e => { if (onSeat(e)) e.stopImmediatePropagation(); }, true);
  window.addEventListener('contextmenu', e => { if (onSeat(e)) e.preventDefault(); }, true);
  window.addEventListener('dblclick', e => { if (onSeat(e)) e.stopImmediatePropagation(); }, true);
  window.addEventListener('wheel', e => { if (!onSeat(e)) return; e.preventDefault(); e.stopImmediatePropagation(); }, { capture: true, passive: false });

  /* ---------------------------------------------------------------- Kamera: frontal vor der Leinwand, so dass sie in die freie Flaeche passt */
  function fov(f) { const cam = api.camera(); if (Math.abs(cam.fov - f) > 1e-4) { cam.fov = f; cam.updateProjectionMatrix(); } }
  function frameRect() {
    const W = c3.clientWidth || 1, H = c3.clientHeight || 1, m = conf.board.margins(W);
    const aw = Math.max(120, W - m.left - m.right), ah = Math.max(90, H - m.top - m.bottom), s = Math.min(aw / SW, ah / SH), w = SW * s, h = SH * s;
    return { W, H, s, x: m.left + (aw - w) / 2, y: m.top + (ah - h) / 2, w, h };
  }
  const _f = new V3(), _from = new V3(), _to = new V3(), _ctrl = new V3(), _look = new V3(), _mid = new V3();
  function camera(dt) {
    k = clamp(k + (seat ? dt / 1.5 : -dt / .8), 0, 1);
    if (!k) { if (fovOwn) { fov(api.cfg.fov); fovOwn = false; } return; }
    const cam = api.camera(), e = k * k * (3 - 2 * k), r = frameRect();
    let th = Math.tan(FOV * Math.PI / 360), d = r.H / r.s / (2 * th);
    if (d > 150) { th *= d / 150; d = 150; }                            // schmales Fenster: weiterer Winkel statt weiter weg
    _mid.set(cx, CY, cz);
    _to.set(cx - (r.x + r.w / 2 - r.W / 2) / r.s, CY + (r.y + r.h / 2 - r.H / 2) / r.s, cz + d);
    if (k < 1) {
      cam.getWorldDirection(_f); _from.copy(cam.position); _look.copy(_from).addScaledVector(_f, _from.distanceTo(_mid)).lerp(_v.set(_to.x, _to.y, cz), e); _ctrl.set(cx, CY + 24, cz + d + 70);
      cam.position.set(0, 0, 0).addScaledVector(_from, (1 - e) * (1 - e)).addScaledVector(_ctrl, 2 * (1 - e) * e).addScaledVector(_to, e * e);
      cam.lookAt(_look);
    } else { cam.position.copy(_to); cam.quaternion.identity(); }
    fov(api.cfg.fov + (Math.atan(th) * 360 / Math.PI - api.cfg.fov) * e); fovOwn = true;
    cam.updateMatrixWorld();
    if (seat) { conf.board.place(r); conf.board.settled(k > .96); }
  }

  /* ---------------------------------------------------------------- Fuehrung: schraeg hinter der Person her, mit ihrem Blick (conftour.js) */
  let lead = null, leadFor = null;
  function follow(dt) {
    const who = conf.tourGuide();
    if (!who) { lead = leadFor = null; return null; }
    if (who.id !== leadFor) { leadFor = who.id; lead = null; }
    if (who.pos && who.seat == null && who.at !== 'workspace') {
      const [x, y, z, yaw = 0, pitch = 0] = who.pos, back = 14, c = Math.cos(pitch);      // zurueck entlang des Blicks: die Bildmitte bleibt dieselbe
      const to = { x: x + Math.sin(yaw) * c * back, y: y - Math.sin(pitch) * back + 3, z: z + Math.cos(yaw) * c * back, yaw, pitch };
      if (!lead) { const cam = api.camera(), e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ'); lead = { x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw: e.y, pitch: e.x }; }
      const q = 1 - Math.exp(-dt * 4.5);
      for (const k of ['x', 'y', 'z', 'pitch']) lead[k] += (to[k] - lead[k]) * q;
      lead.yaw += Math.atan2(Math.sin(to.yaw - lead.yaw), Math.cos(to.yaw - lead.yaw)) * q;
    }
    return lead;                                        // gerade keine Lage (2D-Karte, Arbeitsplatz): stehen bleiben
  }

  /* ---------------------------------------------------------------- Termin: Aufstellung zum Warm-up und zum Stehen, wenn alle Plaetze voll sind */
  function spotFor(i) {                                 // zwei Reihen, die sich ueber das Deck hinweg ansehen
    const left = i % 2 === 0, row = [0, -13, 13, -26, 26][Math.floor(i / 2) % 5];
    return { x: cx + (left ? -42 : 42), y: DY + 12 + Math.floor(i / 10) * 8, z: cz + DECK_Z + 4 + row, yaw: left ? -Math.PI / 2 : Math.PI / 2, pitch: -.02 };
  }
  conf.setStage({ ready: () => !!scene && shown && api.active(), spot: spotFor, arm: v => shooter.arm(v), armed: () => shooter.armed() });

  /* ---------------------------------------------------------------- pro Bild */
  function update(ts) {
    const dt = clamp((ts - lastTs) / 1000, 0, .1); lastTs = ts;
    if (!scene) return;
    if (wanted() !== shown) show(wanted());
    setSeat(shown && conf.st.seat != null && api.active() && !api.vr());
    conf.board.near(shown && !seat && api.camera().position.distanceTo(_mid.set(cx, CY, cz)) < 520);
    if (!shown) return;
    if (conf.board.version !== texVersion) { texVersion = conf.board.version; scene.tex.needsUpdate = true; api.kick(); }
    const who = taken();
    scene.marks.forEach((m, i) => { const p = who.get(i); m.material.color.set(p ? p.color : i === hoverSeat ? 0xffffff : FREE); m.material.opacity = p ? .95 : i === hoverSeat ? .95 : .6; });
    people(dt); labels(); shooter.update(dt);
    const h = station.html(); if (h !== labelKey) { labelKey = h; api.relabel(); }
  }
  /* Flaeche der Leinwand am Schirm: dort setzt die Karte keine Stationsnamen hin */
  function box() {
    if (!scene || !shown || seat) return null;
    const cam = api.camera(), W = cv.clientWidth, H = cv.clientHeight;
    if (cam.position.distanceTo(_mid.set(cx, CY, cz)) > 420 || cam.position.z < cz) return null;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      _v.set(cx + dx * (SW / 2 + 3), CY + (dy > 0 ? SH / 2 + (conf.GUEST ? 11 : 17) : -SH / 2 - 3), cz).project(cam); if (_v.z > 1) return null;
      const x = (_v.x + 1) / 2 * W, y = (1 - _v.y) / 2 * H; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return [x0, y0, x1, y1];
  }
  function drawMap(g2, m) {
    if (!scene || !shown) return;
    const x = cx * m.k + m.ox, y = (cz + DECK_Z) * m.k + m.oz, r = DECK_R * m.k;
    g2.save(); g2.fillStyle = '#8b5cf633'; g2.strokeStyle = '#a78bfadd'; g2.lineWidth = 1.8; g2.beginPath(); g2.arc(x, y, r, 0, 7); g2.fill(); g2.stroke();
    g2.font = '600 17px system-ui,sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; const w = g2.measureText('Konferenz').width, ty = clamp(y + r + 11, 11, 259);
    g2.fillStyle = 'rgba(8,13,24,.75)'; g2.fillRect(x - w / 2 - 4, ty - 10, w + 8, 20); g2.fillStyle = '#c4b5fd'; g2.fillText('Konferenz', x, ty);
    for (const f of folk.values()) if (f.vis) { g2.fillStyle = f.label.style.getPropertyValue('--h'); g2.beginPath(); g2.arc(f.at.x * m.k + m.ox, f.at.z * m.k + m.oz, 3.6, 0, 7); g2.fill(); }
    g2.restore();
  }

  return {
    build, unbuild, update, camera, click, tip, leaveView, drawMap, box, station, follow, pad: shooter.pad,
    hover: n => { hoverSeat = n; },
    active: () => shown, seated: () => seat, returning: () => !seat && k > 0,
    busy: () => !!scene && (seat ? k < 1 : k > 0) || !!conf.tourGuide() || shooter.busy(),
  };
}
