/* Laborkarte – 3D-Stadtansicht. Jeder Rechner/Dienst ist ein Gebaeude, jedes Bauteil ein kleines Haus davor, jede Leitung eine Strasse,
   jeder Helfer eine Figur. Gesteuert wie ein Strategiespiel (Karte) oder im freien Flug wie der Zuschauermodus in Counter-Strike.
   Laeuft offline (three.js liegt in vendor/). Alle Daten und Klick-Optionen kommen aus der 2D-Oberflaeche (app.js/agents.js/simple.js). */
import * as THREE from './vendor/three.module.min.js';
import * as sprung from './c3sprung.js';
import { createRundblick } from './c3rundblick.js';
import * as workspace from './workspace.js';
import { clamp, lerp, V3, Col, WARM, hash, rng, mixHex, std, canvasTex, glowTex, textTex } from './c3kit.js';
import { createFx, QUALITY, isWeakGpu } from './c3fx.js';
import { SKY } from './c3kit.js';
import { createVR } from './c3vr.js';
import { makeShuttle, animateShuttle } from './c3actors.js';
import { createHolo } from './c3holo.js';
import * as consent from './consent.js';
import { createKino } from './c3kino.js';
import { createKonf } from './c3konf.js';
import * as conf from './conf.js';
import { singlePass } from './c3batch.js';
import { createWusel } from './c3wusel.js';
import { createStation, createSpace } from './c3st.js';
import { createPad } from './c3pad.js';
import { nextFrame, atMost, cover, uncover, compile, drawAll, upload } from './c3warm.js';
import { logosReady } from './c3logo.js';
import { createTafel } from './c3tafel.js';
let holo = null, st = null, space = null, kino = null, konf = null, rb = null;    // st: die Raumstation; alles Stationsspezifische steht in c3st*.js, c3kino.js und c3konf.js
const SC = 1 / 6;                                   // 2D-Punkte -> Welteinheiten
const LS = 'lk.3d';
const DEF = { sens: 1, speed: 1, fov: 62, invertY: false, edge: true, shadows: true, labels: true, spin: true, cam: 'rts', quality: 'auto', tod: 'night', tilt: false, wusel: 'auto' };
const cfg = Object.assign({}, DEF, (() => { try { const s = JSON.parse(localStorage.getItem(LS) || '{}'); delete s.setting; delete s.setV; return s; } catch (e) { return {}; } })());
/* Frei oder Strategie: gemerkt wird nur, was man selbst umschaltet. Was die Karte von sich aus umstellt (Rundflug, Mitfliegen, Fuehrung,
   Termin, Auftragsverfolgung), gilt nur bis zum Neuladen. */
let camWahl = cfg.cam;
const saveCfg = () => localStorage.setItem(LS, JSON.stringify({ ...cfg, cam: camWahl }));
const $q = s => document.querySelector(s);
const ST_COL = { on: 0x34d399, warn: 0xfbbf24, down: 0xf43f5e, off: 0x64748b, unknown: 0x94a3b8 };
const ST_LEVEL = { on: 1, warn: .9, down: .45, off: .05, unknown: .3 };
const CP_COL = { up: 0x34d399, down: 0xf43f5e, idle: 0x475569, unknown: 0x94a3b8 };
const GROUP_COLS = [0x38bdf8, 0xa78bfa, 0xf59e0b, 0x34d399, 0xf472b6, 0xfb7185, 0x2dd4bf, 0x93c5fd];

let renderer, scene, camera, root, active = false, ready = false, raf = 0, lastT = 0, clock = 0;
let city = null, built = '', hover = null, locked = false;
const keys = {}; const mouse = { x: 0, y: 0, inside: false, dragging: null, moved: 0 };
const rts = { tx: 200, ty: 0, tz: 100, yaw: 0, pitch: 0.95, dist: 230 }, goal = Object.assign({}, rts);
const free = { x: 200, y: 60, z: 200, yaw: 0, pitch: -0.4, speedMul: 1 };
let flight = null, lastInput = 0;


const nodeXZ = id => { if (st) return st.nodeXZ(id); const n = S.N[id], p = (S.simple && n.spos) || n.pos; return [p[0] * SC, p[1] * SC]; };
const zoneRect = z => { const r = (S.simple && z.srect) || z.rect; return [r[0] * SC, r[1] * SC, r[2] * SC, r[3] * SC]; };


/* ================================================================== Aufbau der Stadt */
function disposeTree(o) { o.traverse(x => { if (x.geometry) x.geometry.dispose(); const m = x.material; if (m) (Array.isArray(m) ? m : [m]).forEach(q => { ['map', 'emissiveMap'].forEach(k => q[k] && q[k].dispose && q[k].dispose()); q.dispose(); }); }); }
const rrect = (x, y, w, h, r) => { const s = new THREE.Shape(); s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; };
function rrectPath(x, y, w, h, r) { const p = new THREE.Path(); p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r); p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h); p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r); p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y); return p; }

const roadPts = (u, v) => st.roadPts(u, v);              // Strassenverlauf in Weltkoordinaten (x,z)
function buildKey() { return (S.simple ? 's' : 't') + JSON.stringify(S.topo.nodes.map(n => n.id)) + S.topo.nodes.reduce((a, n) => a + (n.components || []).length, 0); }
const stadtplan = () => dropNodes(S.topo, n => n.kind === 'claude' || isModelApi(n));          // die Station zeigt Claude auf ihre eigene Art
const neueStadt = g => ({ g, nodes: {}, comps: {}, figs: {}, roads: [], zones: [], pick: [], labels: [], bounds: [1e9, 1e9, -1e9, -1e9], figG: new THREE.Group(), parts: [] });
function buildCity() {
  if (city) { root.remove(city.g); disposeTree(city.g); }
  const g = new THREE.Group(); root.add(g);
  st = createStation();
  const T = stadtplan();
  st.layout(T, S.simple);
  city = neueStadt(g);
  g.add(city.figG);
  built = buildKey();
  aufbauen(city, g, T);
  kino.build(g, city, st); konf.build(g, city, st); stationsSchilder(city);
  {                                            // die Station ist schon beim Bauen zusammengefasst; nur das doppelte Zeichnen des Leuchtens faellt noch weg
    const flatOrGlow = o => o.material.blending === THREE.AdditiveBlending || /^(Ring|Circle|Plane|Shape)Geometry$/.test(o.geometry.type);   // Glaskaesten bleiben: dort zaehlt die Reihenfolge
    let n = 0; city.batch = { ready: () => true, update() { if (n++ % 90 === 1) singlePass(g, flatOrGlow); scene.matrixWorldAutoUpdate = true; }, setLite() { } }; city.cull = { update() { }, setLite() { } };
  }
  city.wusel = createWusel(city, camera, () => city.batch.ready()); city.wusel.set(Math.min(3, GOV.lv));
  fx.shadowDirty();

  /* Auswahl-Zeiger */
  city.hoverRing = new THREE.Mesh(new THREE.RingGeometry(1, 1.12, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .7, side: THREE.DoubleSide, depthWrite: false })); city.hoverRing.rotation.x = -Math.PI / 2; city.hoverRing.visible = false; g.add(city.hoverRing);
  city.selRing = new THREE.Mesh(new THREE.RingGeometry(1, 1.2, 48), new THREE.MeshBasicMaterial({ color: 0x8ab4ff, transparent: true, opacity: .95, side: THREE.DoubleSide, depthWrite: false })); city.selRing.rotation.x = -Math.PI / 2; city.selRing.visible = false; g.add(city.selRing);
  city.selBeam = new THREE.Mesh(new THREE.CylinderGeometry(.25, .25, 60, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0x8ab4ff, transparent: true, opacity: .35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); city.selBeam.visible = false; g.add(city.selBeam);
  applyState(); if (st) syncLanes(); syncFigures(true); syncSelection(); addPortal();
}
function stationsSchilder(c) { st.stations.forEach(s => stationLabel(s, c)); stationLabel(kino.station, c); stationLabel(konf.station, c); }
/* Alles, was Boden, Knoten, Bauteile und Wege ausmacht, in stadt (Verzeichnis) und g (Gruppe) */
function aufbauen(stadt, g, T) {
  /* Boden, Horizont */
  stadt.world = [st.buildGround(g)]; stadt.bounds = st.bounds.slice();

  /* Gebaeude und Bauteile */
  const placed = [];
  T.nodes.forEach(n => {
    let ctx, kind = n.icon;
    ctx = st.buildNode(n);
    const [x, z] = nodeXZ(n.id), og = new THREE.Group(); og.position.set(x, .5, z); og.userData.teil = 'knoten:' + n.id; if (ctx.rot) og.rotation.y = ctx.rot; og.add(ctx.g); g.add(og);
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(ctx.w + 2, ctx.h, ctx.d + 2), new THREE.MeshBasicMaterial({ visible: false })); proxy.position.set(0, ctx.h / 2, 0); og.add(proxy);
    proxy.userData.pick = { type: 'node', id: n.id }; stadt.pick.push(proxy);
    const R = Math.max(ctx.w, ctx.d) * .62 + 2.4;
    const ring = st.statusRing(x, z, R);
    const meter = new THREE.Mesh(new THREE.BoxGeometry(.9, 1, .9), new THREE.MeshStandardMaterial({ color: 0x050810, emissive: 0x34d399, emissiveIntensity: 2 })); meter.position.set(-ctx.w / 2 - 2.2, 0, ctx.d / 2 - .5); meter.visible = false; og.add(meter);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(.9, 14, 10), new THREE.MeshBasicMaterial({ color: ST_COL.down })); beacon.position.set(0, ctx.h + 4, 0); beacon.visible = false; og.add(beacon);
    const bm = new THREE.Mesh(new THREE.CylinderGeometry(.18, .18, 14, 8), new THREE.MeshBasicMaterial({ color: ST_COL.down, transparent: true, opacity: .45, depthWrite: false })); bm.position.set(0, ctx.h + 11, 0); bm.visible = false; og.add(bm);
    const o = { id: n.id, ctx, g: og, x, z, w: ctx.w, d: ctx.d, h: ctx.h, ring, meter, beacon, beam: bm, flash: 0, rt: { level: 1, state: 'unknown' }, kind, lbl: null, comps: [] };
    o.ringR = R; stadt.nodes[n.id] = o; placed.push([x, z, Math.max(ctx.w, ctx.d) / 2 + 3]);
    o.lbl = makeLabel('node', n.id, o, stadt);
    if (st && n.icon !== 'router' && !n.ixp) {                       // fest auf der Grundplatte; Router und Internet-Knoten bleiben ohne Schild
      const bogen = st.schildBogen(n.id, R), gross = bogen && bogen.gross;
      if (bogen && bogen.seit && !bogen.kehr) {                               // so weit daneben, dass das Geraet es von der Mitte aus nicht verdeckt und seine Ringe frei bleiben
        const vom = Math.max(Math.hypot(x - bogen.x, z - bogen.z), bogen.r / 1.6);
        bogen.seit = Math.sign(bogen.seit) * Math.max(Math.abs(bogen.seit), (R + 1.5) * bogen.r / vom);
      }
      const t = o.lbl.tafel = createTafel({ hoch: gross ? 5.5 : 3.4, breit: gross ? 70 : 30, teil: 'knoten:' + n.id, pick: { type: 'node', id: n.id } });
      t.userData.stelle(bogen ? { ...bogen, y: .95 } : { x, y: .95, z, r: R + 4, w: 0, seit: null }); g.add(t); stadt.pick.push(t);
    }
    /* Bauteile in Reihen davor, nach Gruppe sortiert */
    const comps = (n.components || []).slice().sort((a, b) => String(a.group || a.sg || '').localeCompare(String(b.group || b.sg || '')));
    if (comps.length) {
      const cols = clamp(Math.ceil(Math.sqrt(comps.length * 1.9)), 1, 9), rows = Math.ceil(comps.length / cols), pitch = 5.4;
      const z0 = z + ctx.d / 2 + 7, at = st && st.compLayout(o, comps.length);
      comps.forEach((c, i) => {
        const r = Math.floor(i / cols), k = i % cols, inRow = Math.min(cols, comps.length - r * cols), cx = at ? at[i][0] : x + (k - (inRow - 1) / 2) * pitch, cz = at ? at[i][1] : z0 + r * pitch;
        const gc = new Col(GROUP_COLS[hash(c.group || c.sg || 'x') % GROUP_COLS.length]);
        const b = st.compBuild(c, gc, o); b.g.position.set(cx, .5, cz); b.g.userData.teil = 'knoten:' + n.id; if (at && at[i].length > 2) b.g.rotation.y = at[i][2]; g.add(b.g);
        const pr = new THREE.Mesh(new THREE.BoxGeometry(b.flat ? 10 : 4.6, b.top, b.flat ? 6.2 : 4.6), new THREE.MeshBasicMaterial({ visible: false })); pr.position.set(0, b.top / 2, 0); b.g.add(pr);
        pr.userData.pick = { type: 'comp', id: c.id, node: n.id }; stadt.pick.push(pr);
        const co = { id: c.id, c, node: n.id, rund: !!(at && at[i].length > 2), g: b.g, x: cx, z: cz, top: b.top, lamp: b.lamp, edge: b.edge, flash: 0, lbl: null, state: 'unknown', weg: at && at[i].weg, luft: b.luft || 0 };
        co.lbl = makeLabel('comp', c.id, co, stadt); stadt.comps[c.id] = co; o.comps.push(co);
        co.lbl.el.title = 'Inhalt zeigen';                              // auch das Schild selbst oeffnet die Inhaltsseite
        co.lbl.el.addEventListener('pointerdown', e => e.stopPropagation());
        co.lbl.el.addEventListener('pointerenter', () => { if (!locked) setHover({ type: 'comp', id: c.id, node: n.id }); });
        co.lbl.el.addEventListener('pointerleave', e => { if (e.relatedTarget !== renderer.domElement) setHover(null); });   // zurueck auf das Bild: dort entscheidet der Zeiger
        co.lbl.el.addEventListener('wheel', e => { e.preventDefault(); renderer.domElement.dispatchEvent(new WheelEvent('wheel', e)); }, { passive: false });    // das Mausrad zoomt auch ueber dem Schild
        if (comps.length > 10) co.lbl.el.classList.add('c3wrap');       // lange Namen in zwei Zeilen
        if (b.flat) co.lbl.el.classList.add('c3flat');                   // auf den Kacheln der Station dagegen immer in einer
        co.lbl.el.addEventListener('click', e => { e.stopPropagation(); if (!locked) doSelect({ type: 'comp', id: c.id, node: n.id }); });
      });
      if (st) {                                            // Bauteile: vom aeusseren Rand in den Weltraum
        const mx = o.comps.reduce((a, c) => a + c.x, 0) / o.comps.length, mz = o.comps.reduce((a, c) => a + c.z, 0) / o.comps.length;
        const rand = st.compRand(n.id), aussen = Math.atan2(mx - x, mz - z);
        o.comps.forEach(co => {
          const a = co.rund ? co.g.rotation.y : aussen;
          const t = co.lbl.tafel = createTafel({ hoch: 3.2, breit: 44, ragt: true, teil: 'knoten:' + n.id, pick: { type: 'comp', id: co.id, node: n.id } });
          t.userData.stelle({ x: co.x + Math.sin(a) * rand, y: .35, z: co.z + Math.cos(a) * rand, w: a, rundum: co.rund }); g.add(t); stadt.pick.push(t);
        });
      }
      placed.push([x, z0 + (rows - 1) * pitch / 2, Math.max(cols * pitch / 2 + 2, 6)]);
      o.compDepth = rows * pitch;
    }
  });

  /* Strassen (Verbindungen) und Seilbahnen (Dienste) */
  const done = new Set();
  T.edges.forEach(e => {
    if (e.type === 'run' || !stadt.nodes[e.a] || !stadt.nodes[e.b]) return;
    const key = [e.a, e.b].sort().join('|');
    const pts = roadPts(e.a, e.b), segs = st.buildRoad(e.a, e.b, key, e.drop ? 'drop' : e.medium === 'coax' ? 'coax' : (e.type || 'link') === 'link' ? 'link' : 'service');
    stadt.roads.push({ e, key, svc: false, mats: segs, pts, drop: !!e.drop });
    if (e.label && !done.has(key)) { done.add(key); const a = pts[Math.floor(pts.length / 2) - 1] || pts[0], b = pts[Math.floor(pts.length / 2)] || pts[0]; stadt.roads[stadt.roads.length - 1].label = makeLabel('edge', key, { anchor: new V3((a[0] + b[0]) / 2, 2.2, (a[1] + b[1]) / 2), text: S.simple ? (e.plain || '') : e.label }, stadt); }
  });

  stadt.world.push(st.buildExtras(g, stadt));
  st.buildLinks(stadt);
}

/* ================================================================== Vorwaermen: nach dem Aufbau alles einmal laden, uebersetzen und zeichnen (c3warm.js) */
let warming = false, warmGen = 0, warmed = null;
/* Figuren, Shuttles, Schiffe und Funken entstehen erst, wenn etwas passiert: je eins liegt unsichtbar bereit und haelt seinen Shader uebersetzt */
function addSpares() {
  if (city.spares) return;
  const g = city.spares = new THREE.Group(), hex = '#8ab4ff'; g.visible = false; g.name = 'vorrat';
  g.add(makeShuttle(hex), ...[false, true].map(boss => st.makeFig(new Col(hex), boss).g),
    new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: hex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })),
    ...(st ? [...st.spares(laneTex())] : []));
  g.traverse(o => { o.userData.noBatch = true; }); city.g.add(g);
}
const loadText = () => 'Station';
async function warm(intro) {
  const gen = ++warmGen, mine = city, stale = () => gen !== warmGen || city !== mine;
  const step = async (what, share) => { cover(`${loadText()} wird vorbereitet: ${what}`, share); await nextFrame(); await nextFrame(); };
  warming = true;
  try {
    await step('Teile', .3);
    await atMost(logosReady(), 3000);
    if (stale()) return;
    addSpares();
    await step('Grafik', .5);
    if (stale()) return;
    fx.update(0, clock, cfg.cam === 'free');                  // Himmel und Spiegelung stehen, bevor uebersetzt wird: davon haengen die Shader ab
    await atMost(upload(renderer, scene), 5000);
    await compile(renderer, scene, camera, fx.composer && fx.composer.renderTarget1);
    if (fx.composer) await compile(renderer, scene, camera, null);       // sparsam (setLite) geht es ohne Nachbearbeitung direkt ins Bild: andere Shader
    if (stale()) return;
    await step('Ansichten', .7);
    if (stale()) return;
    const all = () => { fx.shadowDirty(); drawAll(scene, () => { const was = fx.lite; fx.render(0); if (fx.composer) { fx.lite = !was; fx.render(0); fx.lite = was; } }); };
    all();
    for (let i = 0; i < 900 && !stale() && !city.batch.ready(); i++) await nextFrame();      // die Stadt fasst erst nach ein paar Sekunden zusammen
    if (stale()) return;
    await step('fertig', 1);
  } catch (e) { console.error(e); }
  finally {
    if (gen === warmGen) {
      warming = false; warmed = city; repaint = 2; uncover();
      const now = performance.now(); GOV.readyAt = now + 1500; GOV.from = 0; autoFrom = now + 15000; lastInput = 0; fx.shadowDirty(); kick();
      if (intro && !wiedergekehrt) { didOverview = false; overviewOnce(); }       // der Anflug beginnt erst, wenn man ihn sieht
      wiedergekehrt = false;
    }
  }
}
function stopWarm() { warmGen++; warming = false; uncover(); }
/* view3d.js, vor enter(): die Anzeige steht, bevor der Aufbau die Seite anhaelt */
export async function prepare() {
  if (city && warmed === city) return;
  cover(`${loadText()} wird gebaut …`, .1); await nextFrame(); await nextFrame();
}

/* Eingang zum 3D-Arbeitsplatz: ein Ring ueber diesem Rechner, nur wenn er eingeschaltet ist */
function addPortal() {
  if (!city || city.portal || !workspace.available()) return;
  const o = city.nodes[workspace.homeNode()]; if (!o) return;
  const g = new THREE.Group(); g.position.set(o.x, o.h + 9, o.z);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, .45, 12, 48), new THREE.MeshBasicMaterial({ color: 0xffb38a })); g.add(ring);
  const veil = new THREE.Mesh(new THREE.CircleGeometry(4, 40), new THREE.MeshBasicMaterial({ color: 0x5e97ff, transparent: true, opacity: .42, side: THREE.DoubleSide, depthWrite: false })); g.add(veil);
  ring.onBeforeRender = () => { g.lookAt(camera.position); };
  const hit = new THREE.Mesh(new THREE.SphereGeometry(5.4, 10, 8), new THREE.MeshBasicMaterial({ visible: false })); hit.userData.pick = { type: 'ws' }; g.add(hit);
  city.g.add(g); city.pick.unshift(hit); city.portal = g;
}
function distSeg(px, pz, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / l2, 0, 1); return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t)); }

/* ================================================================== Beschriftungen (HTML ueber dem Bild) */
/* Namensschilder der Geraete und Bauteile stehen am Boden, nicht auf Augenhoehe */
const BODEN = .7;
function vorBoden(anker, x, z, weit, zu) { const dx = zu.x - x, dz = zu.z - z, f = weit / (Math.hypot(dx, dz) || 1); anker.set(x + dx * f, BODEN, z + dz * f); }
function makeLabel(kind, id, o, c = city) {
  const el = document.createElement('div'); el.className = 'c3l k-' + kind; el.style.display = 'none'; (c.host || $q('#c3lbl')).appendChild(el);
  const l = { el, kind, id, o, anchor: new V3(), vis: false, html: '' };
  if (kind === 'edge') { l.anchor.copy(o.anchor); el.textContent = o.text; }
  c.labels.push(l); return l;
}
function stationLabel(s, c) {                               // nur Raumstation: ein Name je Station, Klick fliegt hin
  const l = makeLabel('station', s.id, s, c);
  l.el.title = 'Hinfliegen';
  l.el.addEventListener('click', e => { e.stopPropagation(); if (locked) return; flyToStation(s); });
  l.el.addEventListener('pointerdown', e => e.stopPropagation());
}
function flyToStation(s) { if (st) { doSelect(null); glide(s); } }
/* Kamera zu einem Blickpunkt, die Auswahl und ihr Seitenpanel bleiben */
function glide(s) {
  if (rb) rb.abort();
  lastInput = performance.now();
  const to = st.viewOf(s, cfg.cam); to.yaw = nearYaw(cfg.cam === 'rts' ? goal.yaw : free.yaw, to.yaw);
  if (cfg.cam === 'rts') { flight = null; Object.assign(goal, to); } else flight = { t: 0, from: { x: free.x, y: free.y, z: free.z, yaw: free.yaw, pitch: free.pitch }, to };
  kick();
}
function labelHtml(l) {
  if (l.kind === 'station') {
    if (!st) return '';
    return st.labelHtml(l.o, esc);
  }
  if (l.kind === 'node') {
    const n = S.N[l.id], s = S.nodes[l.id] || { state: 'unknown' }, f = figuresAt(l.id), busy = f.all.some(e => !e.via && e.j.state === 'run' && (l.id !== S.home || e.j.kind === 'agent'));
    const word = S.simple && typeof statusWord === 'function' ? statusWord(n, s, busy) : STATE_TXT[s.state];
    return `<i class="dot ${s.state}"></i><b>${esc(nlabel(l.id))}</b><small>${esc(word)}</small>`;
  }
  if (l.kind === 'comp') { const c = S.comp[l.id], st = l.o.state; return `<i class="dot ${st === 'up' ? 'on' : st === 'down' ? 'down' : 'unknown'}"></i>${c.icon ? icon(c.icon, 15) : ''}<b>${esc(compName(c))}</b>`; }
  return '';
}

/* ================================================================== Zustand -> Aussehen */
/* Der Internet-Knoten (ixp) ist kein eigener Rechner: solange er erreichbar ist, zeigt er nichts Gruenes (ein Ausfall bleibt rot) */
const ohneGruen = (id, state) => !!st && state === 'on' && !!(S.N[id] || {}).ixp;
function applyState() {
  if (!city) return;
  Object.values(city.nodes).forEach(o => {
    const s = S.nodes[o.id] || { state: 'unknown', metrics: {}, detail: {} }, m = s.metrics || {}, d = s.detail || {};
    o.rt.state = s.state; o.rt.level = ST_LEVEL[s.state] ?? .3; o.rt.cpu = m.cpu; o.rt.gpu = m.gpu; o.rt.printer = d.printer; o.rt.os = d.os;
    o.rt.busy = figuresAt(o.id).all.some(e => !e.via && e.j.state === 'run'); o.rt.claudeRun = Object.values(S.jobs).filter(j => j.state === 'run').length;
    o.ring.material.color.setHex(ST_COL[s.state] ?? ST_COL.unknown); o.ring.material.opacity = ohneGruen(o.id, s.state) ? 0 : s.state === 'off' ? .35 : .9;
    const bad = s.state === 'down' || s.state === 'warn'; o.beacon.visible = o.beam.visible = bad; if (bad) { o.beacon.material.color.setHex(ST_COL[s.state]); o.beam.material.color.setHex(ST_COL[s.state]); }
    const load = Math.max(m.cpu ?? -1, m.gpu ?? -1); o.meter.visible = load >= 0 && (s.state === 'on' || s.state === 'warn'); if (o.meter.visible) { const h = 1.5 + load / 100 * 12; o.meter.scale.y = h; o.meter.position.y = h / 2; o.meter.material.emissive.setHex(load > 85 ? 0xf43f5e : load > 60 ? 0xfbbf24 : 0x34d399); }
    const html = labelHtml(o.lbl); if (html !== o.lbl.html) { o.lbl.html = html; o.lbl.el.innerHTML = html; }
    o.comps.forEach(co => {
      const st = (s.comp || {})[co.id], idle = s.state === 'off' || (co.c.optional && st === 'down'); co.state = idle ? 'idle' : st === 'up' ? 'up' : st === 'down' ? 'down' : 'unknown';
      const col = CP_COL[co.state]; co.lamp.material.emissive.setHex(col); co.lamp.material.emissiveIntensity = co.state === 'idle' ? .5 : 2.4;
      const h2 = labelHtml(co.lbl); if (h2 !== co.lbl.html) { co.lbl.html = h2; co.lbl.el.innerHTML = h2; }
    });
  });
  if (st) city.labels.forEach(l => { if (l.kind !== 'station') return; const h = labelHtml(l); if (h !== l.html) { l.html = h; l.el.innerHTML = h; l.w = 0; } });
  city.roads.forEach(r => { if (r.svc) return; const ok = q => { const s = S.nodes[q]; return s && (s.state === 'on' || s.state === 'warn'); }; r.on = ok(r.e.a) && ok(r.e.b); });
}

/* ================================================================== Figuren (Sitzungen und Helfer) */
function makeFigure(j) {
  const col = new Col(jcol(j)), boss = j.kind === 'session', fig = st.makeFig(col, boss), g = fig.g, mat = fig.mat, body = fig.body, base = fig.base;
  const pr = new THREE.Mesh(new THREE.SphereGeometry(1.7, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); pr.position.y = 1.7; g.add(pr); pr.userData.pick = { type: 'job', id: j.id };
  city.figG.add(g); city.pick.push(pr);
  const el = document.createElement('div'); el.className = 'c3l k-fig'; el.style.display = 'none'; $q('#c3lbl').appendChild(el);
  const lbl = { el, kind: 'fig', anchor: new V3(), vis: false, html: '', chef: boss };
  el.addEventListener('click', e => {
    e.stopPropagation(); if (locked) return;
    const einer = e.target.closest('[data-job]'); if (einer) return doSelect({ type: 'job', id: einer.dataset.job });      // ein Name im Sammelschild
    if (!lbl.sum || cfg.cam !== 'rts') return doSelect({ type: 'job', id: j.id });
    lastInput = performance.now(); flight = null;                       // ein Sammelschild: erst herangehen, dann steht jeder fuer sich
    Object.assign(goal, { tx: g.position.x, ty: g.position.y + 2, tz: g.position.z, dist: NAH - 2, pitch: Math.max(goal.pitch, .95) }); kick();
  });
  el.addEventListener('pointerdown', e => e.stopPropagation());
  return { g, body, boss, mat, base, rig: fig.rig, proxy: pr, lbl, pos: null, ph: Math.random() * 6 };
}
/* Raumstation: woher kommt ein Auftrag? Von Claude; ein Helfer eines Helfers von dort, wo sein Auftraggeber arbeitet. */
function originOf(j) {
  const p = j.kind === 'agent' && String(j.parent || '').startsWith('a:') && S.jobs[j.parent];
  const t = p && (p.targets || []).filter(x => x !== S.home && city.nodes[x]);
  return t && t.length ? t[t.length - 1] : '#claude';
}
function jobChain(j) {
  const stops = workplaces(j).map(w => w.node).filter(n => city.nodes[n]);
  return [originOf(j), ...stops].filter((n, i, a) => n !== a[i - 1]);
}
/* Die Fahrt endet nicht am Geraet, sondern sichtbar am Bauteil: ueber den Ausleger bis dorthin, wo der Helfer dann steht. Wechselt er am
   selben Geraet das Bauteil, faehrt er von einem zum anderen. */
function bisBauteil(f) {
  const co = f.comp && city.comps[f.comp]; if (!co || !co.weg || co.node !== f.node || !f.target) return null;
  return { weg: co.weg.map(p => [p[0], 1.2, p[1]]), ziel: [f.target[0], .5 + co.luft, f.target[1]], co };
}
function vonBauteil(f, hin) {                                 // wo er am selben Geraet zuvor stand
  const alt = city.comps[((city.jobComp || {})[f.j.id + '@' + f.node])];
  if (!alt || alt.id === f.comp || !alt.weg) return null;
  let k = 0; while (k < alt.weg.length && k < hin.co.weg.length && Math.hypot(alt.weg[k][0] - hin.co.weg[k][0], alt.weg[k][1] - hin.co.weg[k][1]) < .5) k++;
  const zurueck = alt.weg.slice(Math.max(0, k - 1)).reverse().map(p => [p[0], 1.2, p[1]]);
  return [[alt.x, .5 + alt.luft, alt.z], ...zurueck, ...hin.weg.slice(k), hin.ziel];
}
function startTravel(f, dest) {
  const seen = (city.jobAt || {})[f.j.id], chain = jobChain(f.j), i = chain.indexOf(f.node);
  const from = seen && seen !== f.node ? seen : i > 0 ? chain[i - 1] : originOf(f.j);
  const hin = dest === f.node ? bisBauteil(f) : null;
  let pts = hin && vonBauteil(f, hin);
  if (pts) f.from = f.node;
  else {
    if (from === dest) return;
    pts = st.travel([from, dest]); if (pts.length < 2) return;
    if (hin) pts = [...pts, ...hin.weg, hin.ziel];
    f.from = from;
  }
  const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1], pts[k][2] - pts[k - 1][2]));
  const len = cum[cum.length - 1];
  const shuttle = !f.boss && !f.via;                                          // Helfer fahren gemuetlich im Shuttle
  f.road = { pts, cum, d: 0, speed: len / (shuttle ? clamp(len / 32, 8, 18) : clamp(len / 70, 2.5, 9)) };
  if (shuttle) board(f);
  f.pos = [pts[0][0], pts[0][2]]; f.g.position.set(pts[0][0], pts[0][1], pts[0][2]);
}
function stepTravel(f, dt) {
  const r = f.road; r.d += r.speed * dt;
  let k = 1; while (k < r.cum.length - 1 && r.cum[k] < r.d) k++;
  const q = clamp((r.d - r.cum[k - 1]) / (r.cum[k] - r.cum[k - 1] || 1), 0, 1), a = r.pts[k - 1], b = r.pts[k];
  f.pos[0] = lerp(a[0], b[0], q); f.pos[1] = lerp(a[2], b[2], q); const head = Math.atan2(b[0] - a[0], b[2] - a[2]); f.g.rotation.y = f.ride ? f.g.rotation.y + Math.atan2(Math.sin(head - f.g.rotation.y), Math.cos(head - f.g.rotation.y)) * (1 - Math.exp(-dt * 5)) : head;
  f.g.position.set(f.pos[0], lerp(a[1], b[1], q), f.pos[1]); f.moving = true;
  if (r.d >= r.cum[r.cum.length - 1]) { f.road = null; alight(f); }
}
/* Einsteigen und Aussteigen: solange ein Helfer unterwegs ist, ersetzt das Shuttle seine kleine Figur, und sein Schild wird zur Datenkarte */
function board(f) {
  if (f.ride) return;
  f.ride = makeShuttle(jcol(f.j)); f.ride.scale.setScalar(1.25); f.g.add(f.ride); f.body.visible = f.base.visible = false; figLabel(f);
}
function alight(f) {
  if (!f.ride) return;
  f.g.remove(f.ride); disposeTree(f.ride); f.ride = null; f.body.visible = f.base.visible = true; figLabel(f);
}
function figLabel(f) {                                       // nur der Name; alles Weitere oeffnet ein Klick
  const j = f.j, l = f.lbl, html = esc(j.kind === 'session' ? jname(j) : j.name && j.name !== 'Agent' ? `Agent ${j.name}` : 'Agent');
  l.el.style.setProperty('--h', jcol(j));
  l.job = j.id; l.name = esc(j.kind === 'session' ? jname(j) : j.name && j.name !== 'Agent' ? j.name : 'Agent');
  if (html !== l.html) { l.html = html; l.el.innerHTML = html; }
}
function syncFigures(force) {
  if (!city) return;
  const want = {};
  Object.values(S.jobs).filter(onDuty).forEach(j => workplaces(j).forEach(w => { (want[w.node] ||= []).push({ j, w }); }));
  const seen = new Set(); if (st) st.resetDock();
  Object.keys(want).forEach(node => {
    const list = want[node].sort((a, b) => bySender({ j: a.j }, { j: b.j })), byComp = {};
    list.forEach(e => { const k = e.w.comps[0] || ''; (byComp[k] ||= []).push(e); });
    Object.keys(byComp).forEach(ck => byComp[ck].forEach((e, i, arr) => {
      const key = `${e.j.id}@${node}:${ck}`; seen.add(key);
      let f = city.figs[key]; if (!f) { f = city.figs[key] = makeFigure(e.j); f.key = key; f.isNew = true; }
      f.j = e.j; f.node = f.lbl.node = node; f.comp = f.lbl.comp = ck; f.via = e.w.via; f.luft = (ck && city.comps[ck] && city.comps[ck].luft) || 0;
      const p = (city.nodes[node] && st.slotFor(f, city.nodes[node], ck && city.comps[ck], i, arr.length)) || [0, 0]; f.target = p;
      if (!f.pos || force) { const src = st.dockXZ(); f.pos = f.isNew && !force ? src.slice() : p.slice(); f.g.position.set(f.pos[0], .5, f.pos[1]); }
      if (force) { f.road = null; alight(f); }
      else if (st && f.isNew && !isStill()) startTravel(f, f.station === st.stations[0] ? '#claude' : node);
      f.isNew = false;
    }));
  });
  city.jobAt = {}; city.jobComp = {}; Object.values(S.jobs).filter(onDuty).forEach(j => { const w = workplaces(j); city.jobAt[j.id] = w[w.length - 1].node; w.forEach(q => { if (q.comps[0]) city.jobComp[j.id + '@' + q.node] = q.comps[0]; }); });
  Object.keys(city.figs).forEach(k => { if (seen.has(k)) return; const f = city.figs[k]; city.figG.remove(f.g); disposeTree(f.g); city.pick.splice(city.pick.indexOf(f.proxy), 1); f.lbl.el.remove(); delete city.figs[k]; });
  Object.values(city.figs).forEach(f => {
    const j = f.j, wait = j.state === 'wait'; f.mat.emissiveIntensity = wait ? .15 : (f.boss ? 1.1 : .5); f.base.material.opacity = f.via ? .35 : .95;
    figLabel(f);
  });
  benutzt();
}
/* Die Leitung zu einem Bauteil leuchtet, solange ein Agent dort steht (in seiner Farbe) oder das Bauteil gewaehlt ist */
function benutzt() {
  const von = {}, lauf = {};
  Object.values(city.figs).forEach(f => { if (!f.comp || f.via) return; if (f.j.state === 'run') lauf[f.comp] = true; if (!von[f.comp] || f.j.state === 'run') von[f.comp] = jcol(f.j); });
  const sel = S.sel && S.sel.comp;
  Object.values(city.comps).forEach(c => { c.lamp.material.used = von[c.id] || (sel === c.id ? '#7dd3fc' : null); c.lamp.material.arbeit = !!lauf[c.id]; });
}

/* ================================================================== Auswahl */
let internalPick = false;
function syncSelection() {
  if (!city) return; const sel = S.sel; let target = null;
  if (sel && sel.comp && city.comps[sel.comp]) { const c = city.comps[sel.comp]; target = { x: c.x, z: c.z, r: 3.6, h: c.top }; }
  else if (sel && sel.type === 'node' && city.nodes[sel.id]) { const o = city.nodes[sel.id]; target = { x: o.x, z: o.z, r: Math.max(o.w, o.d) * .7 + 3.2, h: o.h }; }
  else if (sel && sel.type === 'job') { const f = Object.values(city.figs).find(q => q.j.id === sel.id && !q.via) || Object.values(city.figs).find(q => q.j.id === sel.id); if (f) target = { x: f.g.position.x, z: f.g.position.z, r: 2.2, h: 4, fig: f }; }
  city.sel = target; city.selRing.visible = city.selBeam.visible = !!target;
  benutzt();
  if (target) { city.selRing.scale.setScalar(target.r); city.selRing.position.set(target.x, .7, target.z); city.selBeam.position.set(target.x, 30 + target.h * .3, target.z); }
}
const nearYaw = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
function focusOn(x, z, size, h = 0) {
  if (cfg.cam === 'rts') { goal.tx = x; goal.tz = z; goal.ty = h * .3; goal.dist = clamp(size * 2.6 + 26, 30, 200); if (st) goal.yaw = nearYaw(goal.yaw, st.approach(x, z, size, h).yaw); }
  else if (st) { const to = st.approach(x, z, size, h); to.yaw = nearYaw(free.yaw, to.yaw); flight = { t: 0, from: { x: free.x, y: free.y, z: free.z, yaw: free.yaw, pitch: free.pitch }, to }; }
  else flight = { t: 0, from: { x: free.x, y: free.y, z: free.z, yaw: free.yaw, pitch: free.pitch }, to: { x: x, y: Math.max(14, h + 12), z: z + size * 1.5 + 26, yaw: 0, pitch: -.36 } };
}
function focusSelection() {
  const s = city && city.sel; if (!s) return;
  const o = S.sel && S.sel.type === 'node' && city.nodes[S.sel.id];
  focusOn(s.x, s.z, o ? Math.max(o.w, o.d) : 8, s.h);
}
function overview() {
  if (!city) return;
  if (rb) rb.abort();
  if (st) { const to = st.overview(cfg.cam, camera.fov, camera.aspect); to.yaw = nearYaw(cfg.cam === 'rts' ? goal.yaw : free.yaw, to.yaw);
    if (cfg.cam === 'rts') Object.assign(goal, to); else flight = { t: 0, from: { x: free.x, y: free.y, z: free.z, yaw: free.yaw, pitch: free.pitch }, to };
    return; }
  const [x0, z0, x1, z1] = city.bounds, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  if (cfg.cam === 'rts') {
    goal.tx = cx; goal.tz = cz; goal.ty = 0; goal.yaw = 0; goal.pitch = 1.05; const th = 2 * Math.tan(camera.fov * Math.PI / 360), Dw = w * 1.06 / (th * camera.aspect), Dh = d * 1.12 * Math.sin(goal.pitch) / th * 1.1 + 14;
    goal.dist = clamp(Math.max(Dw, Dh), 60, 520);
  }
  else flight = { t: 0, from: { x: free.x, y: free.y, z: free.z, yaw: free.yaw, pitch: free.pitch }, to: { x: cx, y: 150, z: cz + 110, yaw: 0, pitch: -.9 } };
}

/* ================================================================== Sprung zu einem Teil (c3sprung.js): was es gibt, wie man es anschaut, was bei der Ankunft geschieht */
const orbit = (tx, ty, tz, dist, pitch, yaw) => ({ tx, ty, tz, dist, pitch, yaw: yaw ?? (cfg.cam === 'rts' ? goal.yaw : free.yaw) });
const facing = (x, z, size) => st ? st.approach(x, z, size, 0).yaw : undefined;          // von aussen auf die Station schauen
function jumpItems() {
  if (!city) return [];
  const out = [], add = (kind, id, name, sub, alias, view, pickIt, more) => out.push({ key: kind + ':' + id, kind, id, name: String(name), sub, alias: alias.filter(a => a && a !== name), view, pick: pickIt, more });
  if (st) [...st.stations, kino.station, konf.station].forEach(s => { if (!s.hidden) add('station', s.id, s.name, s.kind === 'kino' || s.kind === 'konf' ? 'Ort' : 'Station', [{ claude: 'Claude', ring: 'Labor', cluster: 'Internet' }[s.kind]], () => st.viewOf(s, 'rts')); });
  else city.zones.forEach(({ z, x, zz, w, d }) => add('zone', z.id, (S.simple && z.plain) || z.label, 'Viertel', [z.label], () => orbit(x + w / 2, 0, zz + d / 2, clamp(Math.max(w, d) * 1.5, 60, 420), 1.05)));
  Object.values(city.nodes).forEach(o => {
    const n = S.N[o.id]; if (!n) return;
    const size = Math.max(o.w, o.d);
    add('node', o.id, nlabel(o.id), st ? (st.stationOf(o.id) || {}).name || '' : '', [n.label, n.friendly && n.friendly.name, o.id], () => orbit(o.x, o.h * .35, o.z, clamp(size * 2.4 + 30, 40, 200), .72, o.ctx.innen ? facing(o.x, o.z, size) + Math.PI : facing(o.x, o.z, size)), { type: 'node', id: o.id });
  });
  Object.values(city.comps).forEach(co => add('comp', co.id, compName(co.c), 'auf ' + nlabel(co.node), [co.c.label, co.c.pl, co.id.split('.').pop()], () => orbit(co.x, co.top * .4, co.z, 40, .8, facing(co.x, co.z, 8)), { type: 'comp', id: co.id, node: co.node }, [(S.N[co.node] || {}).label, co.node].filter(Boolean)));      // "server git" findet auch ueber den technischen Namen
  const jobs = new Set();
  Object.values(city.figs).forEach(f => {
    const j = f.j; if (jobs.has(j.id)) return; jobs.add(j.id);
    const find = () => city && (Object.values(city.figs).find(q => q.j.id === j.id && !q.via) || Object.values(city.figs).find(q => q.j.id === j.id));
    add('job', j.id, jname(j), (j.kind === 'session' ? 'Sitzung auf ' : 'Helfer bei ') + nlabel(f.node), [j.task, j.mark], () => { const q = find(); return q ? orbit(q.g.position.x, q.g.position.y + 1.5, q.g.position.z, 34, .65, facing(q.g.position.x, q.g.position.z, 2)) : null; }, { type: 'job', id: j.id });
  });
  return out;
}
/* waehrend des Flugs zeigt ein Lichtkegel, wohin es geht */
let beacon = null, beaconTimer = 0;
function mark(item) {
  unmark();
  const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 4.2, 40), mat); ring.rotation.x = -Math.PI / 2; ring.position.y = .9; g.add(ring);
  const ray = new THREE.Mesh(new THREE.CylinderGeometry(.35, .35, 70, 8, 1, true), mat); ray.position.y = 36; g.add(ray);
  const place = () => { const v = item.view(); if (v) g.position.set(v.tx, 0, v.tz); };
  ray.onBeforeRender = place; place(); city.g.add(g); beacon = g;
}
function unmark() { clearTimeout(beaconTimer); if (!beacon) return; beacon.parent && beacon.parent.remove(beacon); disposeTree(beacon); beacon = null; kick(); }
/* der Blick als Umlaufbahn (Zielpunkt, Abstand, Winkel), auch aus dem Freiflug: Sprung und Rundblick fliegen damit */
function jumpView() {
  if (cfg.cam === 'rts') return rts;
  const d = new V3(); camera.getWorldDirection(d);
  const dist = clamp(d.y < -.05 ? (free.y - .5) / -d.y : 80, 20, st ? 2400 : 500);
  return { tx: free.x + d.x * dist, ty: free.y + d.y * dist, tz: free.z + d.z * dist, dist, pitch: -free.pitch, yaw: free.yaw };
}
const jumpHost = {
  canOpen: () => active && !!city && !warming && !(vr && vr.on) && !workspace.isOpen() && !consent.isOpen() && !(holo && holo.typingNow()),
  dropKeys, kick: () => kick(),
  items: jumpItems,
  begin(item) {
    if (rb) rb.abort(); kino.stand(); conf.stand(); holo.untype(); flight = null; doSelect(null); setHover(null); dropKeys();
    if (!item.view()) return false;
    mark(item); return true;
  },
  current: () => jumpView(),
  apply(v) {
    if (cfg.cam === 'rts') { Object.assign(goal, v); Object.assign(rts, v); return; }
    const cp = Math.cos(v.pitch);
    free.x = v.tx + Math.sin(v.yaw) * cp * v.dist; free.y = v.ty + Math.sin(v.pitch) * v.dist; free.z = v.tz + Math.cos(v.yaw) * cp * v.dist; free.yaw = v.yaw; free.pitch = -v.pitch;
  },
  widthPer: () => 2 * Math.tan(camera.fov * Math.PI / 360) * Math.max(1, camera.aspect),     // sichtbare Breite je Einheit Abstand
  farthest: () => st ? 1600 : 420,
  arrive(item) {
    beaconTimer = setTimeout(unmark, 1400);
    if (item.pick) doSelect(item.pick);
  },
  stopped: () => unmark(),
};

/* ================================================================== Kamera */
function ground(ndcX, ndcY, cam = camera) {
  const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(ndcX, ndcY), cam); const o = rc.ray.origin, d = rc.ray.direction; if (Math.abs(d.y) < 1e-4) return null; const t = (.5 - o.y) / d.y; if (t < 0) return null; return new V3(o.x + d.x * t, .5, o.z + d.z * t);
}
function placeCamera(dt) {
  if (cfg.cam === 'rts') {
    const k = 1 - Math.exp(-dt * 11);
    ['tx', 'ty', 'tz', 'yaw', 'pitch', 'dist'].forEach(p => rts[p] = lerp(rts[p], goal[p], p === 'yaw' || p === 'pitch' ? k : k));
    const cp = Math.cos(rts.pitch), sp = Math.sin(rts.pitch);
    camera.position.set(rts.tx + Math.sin(rts.yaw) * cp * rts.dist, rts.ty + sp * rts.dist, rts.tz + Math.cos(rts.yaw) * cp * rts.dist); camera.lookAt(rts.tx, rts.ty, rts.tz);
  } else { camera.position.set(free.x, free.y, free.z); camera.rotation.set(free.pitch, free.yaw, 0, 'YXZ'); }
}
function stepCamera(dt, mdt = dt) {                        // mdt: echte Zeit fuers Bewegen, damit das Tempo nicht von der Bildrate abhaengt
  stepPad(dt ? mdt_(mdt) : 0);                                // zuerst: auch auf den Sesseln und vor grossen Leinwaenden gefragt
  if (holo && holo.focusing()) { placeCamera(dt); return; }              // eine Leinwand ist gross: die Kamera gehoert ihr
  if (rb && rb.busy() && ((kino && kino.seated()) || (konf && konf.seated()))) rb.abort();      // hinsetzen beendet den Rundblick
  if (kino && kino.seated()) { lastInput = performance.now(); placeCamera(dt); kino.camera(dt); return; }      // Kinoplatz: die Kamera steht fest
  if (konf && konf.seated()) { lastInput = performance.now(); placeCamera(dt); konf.camera(dt); return; }      // Konferenzplatz ebenso
  if (followTour(dt)) { sprung.cancel(); if (rb) rb.abort(); return; }
  if (rb && rb.step(dt)) { lastInput = performance.now(); flight = null; placeCamera(0); if (kino) kino.camera(dt); if (konf) konf.camera(dt); return; }      // Rundblick: festgehalten, kein Steuern, keine Selbstdrehung
  if (sprung.step(mdt)) { lastInput = performance.now(); placeCamera(0); if (kino) kino.camera(dt); if (konf) konf.camera(dt); return; }
  const sens = .0022 * cfg.sens;
  if (flight) {
    flight.t += dt / .9; const k = flight.t >= 1 ? 1 : 1 - Math.pow(1 - flight.t, 3), a = flight.from, b = flight.to;
    free.x = lerp(a.x, b.x, k); free.y = lerp(a.y, b.y, k); free.z = lerp(a.z, b.z, k); free.yaw = lerp(a.yaw, b.yaw, k); free.pitch = lerp(a.pitch, b.pitch, k); if (flight.t >= 1) flight = null;
  }
  if (cfg.cam === 'rts') {
    const sp = Math.max(130, goal.dist * 1.6) * (keys.ShiftLeft || keys.ShiftRight ? 2.4 : 1) * cfg.speed;
    let fx = 0, fz = 0;
    if (keys.KeyW || keys.ArrowUp) fz -= 1; if (keys.KeyS || keys.ArrowDown) fz += 1; if (keys.KeyA || keys.ArrowLeft) fx -= 1; if (keys.KeyD || keys.ArrowRight) fx += 1;
    if (cfg.edge && isFs() && mouse.inside && !mouse.dragging && !locked) { const m = 5; if (mouse.x < m) fx -= 1; if (mouse.x > innerWidth - m) fx += 1; if (mouse.y < m + 2) fz -= 1; if (mouse.y > innerHeight - m) fz += 1; }
    if (fx || fz) { const l = Math.hypot(fx, fz), c = Math.cos(goal.yaw), s = Math.sin(goal.yaw); goal.tx += (fx * c + fz * s) / l * sp * mdt; goal.tz += (-fx * s + fz * c) / l * sp * mdt; flight = null; }
    if (keys.KeyQ) goal.yaw -= mdt * 1.8; if (keys.KeyE) goal.yaw += mdt * 1.8;
    if (keys.PageUp) goal.pitch = clamp(goal.pitch + mdt, .25, 1.5); if (keys.PageDown) goal.pitch = clamp(goal.pitch - mdt, .25, 1.5);
    const nowMs = performance.now(); if (Object.keys(keys).length || mouse.dragging) lastInput = nowMs;       // nur Tasten und Ziehen zaehlen (Randscrollen im Vollbild nicht)
    if (cfg.spin && !isStill() && nowMs - lastInput > 2500 && !(holo && holo.any())) goal.yaw += dt * .14;
    const [x0, z0, x1, z1] = city ? city.bounds : [0, 0, 400, 240]; goal.tx = clamp(goal.tx, x0 - 40, x1 + 40); goal.tz = clamp(goal.tz, z0 - 40, z1 + 40);
  } else if (!flight) {
    const sp = freiTempo() * (keys.ShiftLeft || keys.ShiftRight ? 2.4 : 1), pit = !st && free.y < 1.3 && (free.pitch < 0) === !(keys.KeyS || keys.ArrowDown) ? 0 : free.pitch, fwd = new V3(-Math.sin(free.yaw) * Math.cos(pit), Math.sin(pit), -Math.cos(free.yaw) * Math.cos(pit)), rgt = new V3(Math.cos(free.yaw), 0, -Math.sin(free.yaw));
    const mv = new V3(); if (keys.KeyW || keys.ArrowUp) mv.add(fwd); if (keys.KeyS || keys.ArrowDown) mv.sub(fwd); if (keys.KeyD || keys.ArrowRight) mv.add(rgt); if (keys.KeyA || keys.ArrowLeft) mv.sub(rgt);
    if (keys.Space || keys.KeyE) mv.y += 1; if (keys.ControlLeft || keys.KeyC || keys.KeyQ) mv.y -= 1;
    if (mv.lengthSq()) { mv.normalize().multiplyScalar(sp * mdt); free.x += mv.x; free.y += mv.y; free.z += mv.z; }
    free.y = st ? clamp(free.y, -420, 1900) : clamp(free.y, 1.2, 420); const [x0, z0, x1, z1] = city ? city.bounds : [0, 0, 400, 240], mg = st ? 500 : 200; free.x = clamp(free.x, x0 - mg, x1 + mg); free.z = clamp(free.z, z0 - mg, z1 + (st ? 1700 : 200));
  }
  placeCamera(dt);
  if (kino) kino.camera(dt);                                  // Rueckflug vom Kinoplatz
  if (konf) konf.camera(dt);
}
/* Tempo im Freiflug wie in der Strategie-Ansicht: es gilt der Zoom, aus dem man umgeschaltet hat (rts.dist), nah an einem Geraet wird es feiner.
   Schneller als beim Umschalten wird es nie von selbst, sonst schaukelt es sich beim Wegfliegen hoch; dafuer ist das Mausrad da. */
function freiTempo() {
  let d = 2600; if (city) for (const o of Object.values(city.nodes)) d = Math.min(d, Math.hypot(free.x - o.x, free.y, free.z - o.z));
  return Math.max(130, Math.min(rts.dist, d) * 1.6) * cfg.speed * free.speedMul;
}
/* Fuehrung in der Konferenz (c3konf.js, conftour.js): die Kamera folgt einer anderen Person, eigene Tasten und die Maus bewegen so lange nichts */
let tourBack = null;                                        // Kamera-Art vor der Fuehrung
function followTour(dt) {
  const to = konf && konf.follow(dt);
  if (!to) { if (tourBack) { const back = tourBack; tourBack = null; if (back === 'rts') setCam('rts'); } return false; }
  tourBack ||= cfg.cam; toFree();
  Object.assign(free, to); flight = null; lastInput = performance.now(); placeCamera(dt); konf.camera(dt);
  return true;
}
/* Freiflug von hier aus, ohne die Maus zu fangen (das geht nur auf einen Klick) */
function toFree() {
  if (locked) document.exitPointerLock();
  if (cfg.cam === 'free') return;
  free.x = camera.position.x; free.y = camera.position.y; free.z = camera.position.z; free.yaw = rts.yaw; free.pitch = -rts.pitch; flight = null;
  cfg.cam = 'free'; syncHud(); showHint();
}
/* Gamepad (c3pad.js): linker Stick bewegt, rechter lenkt den Blick wie die Maus, Schultertasten hoch/runter, Trigger vor/zurueck */
let pad = null;
const mdt_ = dt => Math.min(dt, .1);
function stepPad(dt) {
  pad ||= createPad({
    ws: workspace,
    active: () => active,
    buttons: () => {                                        // sonst: die Inhaltsseite
      const o = padOverlay(); return o ? o.el ? [...o.el.querySelectorAll('button, input')].filter(b => !b.disabled && b.getClientRects().length) : [] : null;
    },
    shooter: { armed: () => !!konf && konf.pad.armed(), trigger: () => konf.pad.trigger(), release: () => konf && konf.pad.release(), swap: () => konf.pad.swap() },
    overlay: padOverlay,
    select: () => { const p = pickAt(0, 0, true); if (p) { doSelect(p); if (p.type === 'node') setTimeout(focusSelection, 0); } },
    back: () => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); if (rb && rb.active() && !S.sel) rb.stop(); else select(null); },
    toggleCam: () => setCam(cfg.cam === 'rts' ? 'free' : 'rts', true), overview: () => overview(),
    map: () => $q('#c3map').classList.toggle('hidden'), labels: () => { cfg.labels = !cfg.labels; saveCfg(); syncHud(); },
  });
  if (!active) return pad.off();
  const s = pad.poll(); if (!s) return;
  if (s.moving) { lastInput = performance.now(); kick(); sprung.cancel(); }
  if (s.overlay || workspace.isOpen() || (holo && holo.focusing())) return;
  if (rb && rb.busy()) { if (s.mx || s.my || s.lx || s.ly || s.lt > .05 || s.rt > .05 || s.lb || s.rb) rb.cancelReturn(); if (rb.active()) return; }      // festgehalten: die Sticks bewegen nichts (das gehaltene B bricht den Rueckflug nicht ab)
  if (!dt || !(s.mx || s.my || s.lx || s.ly || s.lt > .05 || s.rt > .05 || s.lb || s.rb)) return;
  const inv = cfg.invertY ? -1 : 1, up = (s.rb ? 1 : 0) - (s.lb ? 1 : 0);
  if (cfg.cam === 'rts' && (s.lx || s.ly)) setCam('free', true);          // rechter Stick ist die Maus: er lenkt den Blick, auch aus der Stadtansicht
  if (cfg.cam === 'rts') {
    const sp = Math.max(130, goal.dist * 1.6) * cfg.speed, c = Math.cos(goal.yaw), n = Math.sin(goal.yaw);
    goal.tx += (s.mx * c + s.my * n) * sp * dt; goal.tz += (-s.mx * n + s.my * c) * sp * dt;
    goal.dist = clamp(goal.dist * Math.exp((s.lt - s.rt - up) * dt * 1.5), 14, st ? 2600 : 520);
    const [x0, z0, x1, z1] = city ? city.bounds : [0, 0, 400, 240]; goal.tx = clamp(goal.tx, x0 - 40, x1 + 40); goal.tz = clamp(goal.tz, z0 - 40, z1 + 40); flight = null;
  } else {
    free.yaw -= s.lx * dt * 2.4 * cfg.sens; free.pitch = clamp(free.pitch - s.ly * inv * dt * 1.8 * cfg.sens, -1.55, 1.55);
    const sp = freiTempo() * dt, cp = Math.cos(free.pitch), r = s.mx, f = -s.my + 3 * (s.rt * s.rt - s.lt * s.lt);     // RT vor, LT zurueck: leicht gezogen sanft, voll schnell
    free.x += (-Math.sin(free.yaw) * cp * f + Math.cos(free.yaw) * r) * sp; free.z += (-Math.cos(free.yaw) * cp * f - Math.sin(free.yaw) * r) * sp;
    free.y += (Math.sin(free.pitch) * f + up) * sp;
    free.y = st ? clamp(free.y, -420, 1900) : clamp(free.y, 1.2, 420);
    const [x0, z0, x1, z1] = city ? city.bounds : [0, 0, 400, 240], mg = st ? 500 : 200; free.x = clamp(free.x, x0 - mg, x1 + mg); free.z = clamp(free.z, z0 - mg, z1 + (st ? 1700 : 200)); flight = null;
  }
}
/* Konferenzfenster, Bedienfeld, Kinoauswahl und die Sessel (Konferenz, Kino): dort gilt der Zeiger statt der Kamera */
function padOverlay() {
  const el = document.querySelector('#consent, #konf-menu:not([hidden]), #konf-panel:not([hidden]), #c3kino-pick:not([hidden])');
  const sitting = !!(konf && konf.seated()), cinema = !!(kino && kino.seated());
  if (!el && !sitting && !cinema) return null;
  const escape = () => (el && el.contains(document.activeElement) ? document.activeElement : el || window).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  return { el, back: () => { if (!el && sitting) conf.stand(); else escape(); } };
}
function setCam(mode, selbst) {
  if (selbst) { camWahl = mode; saveCfg(); }              // auch wenn die Karte gerade schon so steht
  if (mode === cfg.cam) return;
  if (rb) rb.abort();
  if (mode === 'free') {
    free.x = camera.position.x; free.y = camera.position.y; free.z = camera.position.z; free.yaw = rts.yaw; free.pitch = -rts.pitch; flight = null;
  } else {
    if (document.pointerLockElement) document.exitPointerLock();
    const d = new V3(); camera.getWorldDirection(d); let tg = null;
    if (d.y < -.05) { const t = (.5 - free.y) / d.y; tg = new V3(free.x + d.x * t, 0, free.z + d.z * t); } else tg = new V3(free.x + d.x * 80, 0, free.z + d.z * 80);
    const dist = clamp(Math.hypot(free.x - tg.x, free.y - tg.y, free.z - tg.z), 40, st ? 2200 : 360), pitch = clamp(Math.asin(clamp((free.y - tg.y) / dist, 0, 1)), .35, 1.4);
    Object.assign(goal, { tx: tg.x, ty: 0, tz: tg.z, yaw: free.yaw, pitch, dist }); Object.assign(rts, goal);
  }
  cfg.cam = mode; saveCfg(); if (mode === 'free') lockMouse(); syncHud(); showHint();
}

/* ================================================================== Pointer-Lock, Maus, Tastatur */
function canvasEl() { return $q('#c3cv'); }
function lockMouse() {
  const cv = canvasEl(); if (!cv.requestPointerLock) return;
  try { const p = cv.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch(() => { try { const q = cv.requestPointerLock(); q && q.catch && q.catch(() => { }); } catch (e) { } }); } catch (e) { try { cv.requestPointerLock(); } catch (e2) { } }
}
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvasEl(); if (!locked) mouse.dragging = null; syncHud(); });
document.addEventListener('pointerlockerror', () => { locked = false; syncHud(); });
function pickAt(cx, cy, fromCenter) {
  if (!city) return null; const r = canvasEl().getBoundingClientRect(), nx = fromCenter ? 0 : ((cx - r.left) / r.width) * 2 - 1, ny = fromCenter ? 0 : -((cy - r.top) / r.height) * 2 + 1;
  const knopf = rb && rb.pick(fromCenter ? r.left + r.width / 2 : cx, fromCenter ? r.top + r.height / 2 : cy); if (knopf) return knopf;
  const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(nx, ny), camera); rc.far = st ? 6000 : 600;
  const hit = rc.intersectObjects(city.pick, false)[0]; return hit ? hit.object.userData.pick : null;
}
const SCENE = ['kino', 'seat', 'konf', 'konfmenu', 'gast', 'rundblick'];      // Dinge, die man in der Szene bedient statt auswaehlt
function doSelect(p) {
  if (p && p.type === 'rundblick') { rb.toggle(p.id); return; }
  if (p && p.type === 'kino') { kino.click(); return; }
  if (p && SCENE.includes(p.type)) { konf.click(p); return; }
  if (p && p.type === 'ws') { setHover(null); workspace.enter(); return; }
  internalPick = true;
  if (p && p.type === 'claude') { const js = Object.values(S.jobs).filter(j => j.kind === 'session'), j = js.find(q => q.state === 'run') || js[0]; p = j ? { type: 'job', id: j.id } : { type: 'node', id: S.home }; }
  try { if (!p) select(null); else if (p.type === 'node') select({ type: 'node', id: p.id }); else if (p.type === 'comp') select({ type: 'node', id: p.node, comp: p.id }); else if (p.type === 'job') select({ type: 'job', id: p.id }); } finally { internalPick = false; }
}
function bindInput() {
  const cv = canvasEl();
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = 0; mouse.btn = e.button;
    if (locked) { if (e.button === 0) { const p = pickAt(0, 0, true); if (p) doSelect(p); } return; }
    if (cfg.cam === 'free' && e.button === 0 && !rb.active()) { const p = pickAt(e.clientX, e.clientY); if (p && SCENE.includes(p.type)) doSelect(p); else lockMouse(); return; }                  // wie im Spiel: der erste Klick faengt die Maus, ab dann steuert sie den Blick
    mouse.dragging = { sx: e.clientX, sy: e.clientY, btn: e.button, sel: pickAt(e.clientX, e.clientY) }; cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    if (pad && (e.movementX || e.movementY)) pad.mouseTookOver();
    mouse.inside = true; if (mouse.dragging && e.buttons === 0) mouse.dragging = null;      // verpasstes Loslassen darf die Drehung nicht blockieren
    if (locked) { sprung.cancel(); if (document.activeElement && document.activeElement.closest('#c3go-box')) return; const dx = clamp(e.movementX, -250, 250), dy = clamp(e.movementY, -250, 250), s = .0022 * cfg.sens * (cfg.invertY ? -1 : 1); free.yaw -= dx * .0022 * cfg.sens; free.pitch = clamp(free.pitch - dy * s, -1.55, 1.55); flight = null; return; }
    const dr = mouse.dragging, dx = e.clientX - mouse.x, dy = e.clientY - mouse.y; mouse.x = e.clientX; mouse.y = e.clientY;
    if (!dr) return; mouse.moved += Math.abs(dx) + Math.abs(dy);
    if (rb.active()) return;                                 // Rundblick: Ziehen verschiebt und dreht nichts
    if (cfg.cam === 'free') { if (mouse.moved > 3) { const s = .0022 * cfg.sens; free.yaw -= dx * s; free.pitch = clamp(free.pitch - dy * s * (cfg.invertY ? -1 : 1), -1.55, 1.55); } return; }
    if (dr.btn === 2 || (dr.btn === 0 && (e.altKey || e.ctrlKey))) { const s = .005 * cfg.sens; goal.yaw -= dx * s; goal.pitch = clamp(goal.pitch + dy * s * (cfg.invertY ? -1 : 1), .22, 1.5); rts.yaw = goal.yaw; rts.pitch = goal.pitch; }
    else if (mouse.moved > 4) { const upp = 2 * rts.dist * Math.tan(camera.fov * Math.PI / 360) / canvasEl().clientHeight, c = Math.cos(rts.yaw), s = Math.sin(rts.yaw), sp = Math.sin(rts.pitch); const px = -dx * upp, pz = -dy * upp / Math.max(.3, sp); goal.tx += px * c + pz * s; goal.tz += -px * s + pz * c; rts.tx = goal.tx; rts.tz = goal.tz; flight = null; }
  });
  const up = e => {
    const dr = mouse.dragging; mouse.dragging = null; try { cv.releasePointerCapture(e.pointerId); } catch (x) { }
    if (!dr || locked) return;
    if (mouse.moved < 5 && dr.btn === 0) { const p = pickAt(e.clientX, e.clientY); if (p) doSelect(p); else if (cfg.cam === 'free' && !rb.active()) lockMouse(); }      // Leinwaende schliesst nur der Rechtsklick
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', e => { mouse.inside = false; const t = e.relatedTarget; if (!locked && !(t && t.closest && t.closest('.c3l.k-comp'))) setHover(null); });   // auf ein Bauteil-Schild wechseln ist kein Verlassen (sonst blinkt es)
  cv.addEventListener('pointerenter', e => { mouse.inside = true; mouse.x = e.clientX; mouse.y = e.clientY; });
  cv.addEventListener('dblclick', e => { if (locked || rb.active()) return; const p = pickAt(e.clientX, e.clientY); if (p && SCENE.includes(p.type)) return; if (p) { doSelect(p); setTimeout(focusSelection, 0); } else overview(); });
  cv.addEventListener('wheel', e => {
    e.preventDefault(); const dy = clamp(e.deltaY, -240, 240);
    if (rb.active()) return;
    if (cfg.cam === 'free') { free.speedMul = clamp(free.speedMul * Math.exp(-dy * .0035), .4, 12); flashSpeed(); return; }
    const r = cv.getBoundingClientRect(), nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = -((e.clientY - r.top) / r.height) * 2 + 1, before = ground(nx, ny), d0 = goal.dist;
    goal.dist = clamp(goal.dist * Math.exp(dy * .0014), 14, st ? 2600 : 520);
    if (before && dy < 0) { const f = 1 - goal.dist / d0; goal.tx += (before.x - goal.tx) * f * .8; goal.tz += (before.z - goal.tz) * f * .8; }
  }, { passive: false });
  const typing = e => e.target && e.target.closest && e.target.closest('input[type=text],textarea,select');
  const syncMods = e => { if (!e.shiftKey) { delete keys.ShiftLeft; delete keys.ShiftRight; } if (!e.ctrlKey) { delete keys.ControlLeft; delete keys.ControlRight; } };      // verpasstes Loslassen darf nichts festhalten
  window.addEventListener('pointermove', syncMods, true);
  window.addEventListener('keydown', e => {
    if (!active || typing(e)) return;
    if (e.code === 'Tab' && !e.ctrlKey && !e.altKey) { e.preventDefault(); if (locked) document.exitPointerLock(); return; }
    if (e.target.closest && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(e.code) && !(e.target.closest && e.target.closest('#panel, #c3set'))) e.preventDefault();
    if (e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight') return;      // Strg+W, Strg+R usw. bleiben Browser-Befehle
    syncMods(e); keys[e.code] = true;
    if (e.repeat) return;
    if (e.code === 'KeyF') setCam(cfg.cam === 'rts' ? 'free' : 'rts', true);
    else if (e.key === 'ü' || e.key === 'Ü' || e.code === 'Home') overview();
    else if (e.code === 'Space' && cfg.cam === 'rts' && !rb.active()) focusSelection();
    else if (e.code === 'KeyV' || e.code === 'Enter' || e.code === 'NumpadEnter') toggleFs();
    else if (e.code === 'KeyH' || e.code === 'F1') { e.preventDefault(); showHint(true); }
    else if (e.code === 'KeyB' && workspace.available()) workspace.enter();
    else if (e.code === 'KeyM') $q('#c3map').classList.toggle('hidden');
    else if (e.code === 'KeyL') { cfg.labels = !cfg.labels; saveCfg(); syncHud(); }
  });
  window.addEventListener('keyup', e => { delete keys[e.code]; syncMods(e); });
  window.addEventListener('blur', dropKeys); document.addEventListener('visibilitychange', dropKeys); document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) dropKeys(); });
  document.addEventListener('fullscreenchange', () => { document.body.classList.toggle('v3d-fs', isFs() && active); syncHud(); resize(); });
}
function dropKeys() { for (const k in keys) delete keys[k]; }
/* Vollbild. Steckt das Fenster des Browsers in einem fremden (unter Windows im Reiter von Meerkat), kann der Browser den Bildschirm nicht fuellen:
   je nach Stand lehnt er ab, oder er nimmt an und fuellt nur den Reiter. Im Meerkat unter Windows bittet die Seite deshalb gleich mit einer Marke
   am Fenstertitel: an ihr erkennt das Plugin die Bitte und legt das Fenster ueber den Bildschirm (Web/Win32WebWindows.cs, FillMark). */
const FILL_MARK = ' [Vollbild]';
const filled = () => document.title.endsWith(FILL_MARK);
const isFs = () => !!document.fullscreenElement || filled();
function fill(on) {
  if (on === filled()) return;
  document.title = on ? document.title + FILL_MARK : document.title.slice(0, -FILL_MARK.length);
  document.dispatchEvent(new Event('fullscreenchange', { bubbles: true }));
}
const pluginFills = () => navigator.userAgent.includes('Windows') && (location.hash === '#meerkat' || sessionStorage.getItem('lk.host') === 'meerkat');
function toggleFs() {
  if (document.fullscreenElement) document.exitFullscreen();
  else if (filled()) fill(false);
  else if (pluginFills()) fill(true);
  else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => { if (navigator.userAgent.includes('Windows')) fill(true); });
}
window.addEventListener('keydown', e => { if (e.key === 'Escape' && filled()) { e.preventDefault(); e.stopImmediatePropagation(); fill(false); } }, true);

/* ================================================================== Oberflaeche (HUD) */
function ensureDom() {
  if ($q('#c3')) return;
  const d = document.createElement('div'); d.id = 'c3'; d.hidden = true;
  d.innerHTML = `<canvas id="c3cv"></canvas><div id="c3lbl"></div>
  <div id="c3hud">
    <div class="c3bar">
      <div class="seg" id="c3cam"><button data-c="rts" title="Strategie-Ansicht (F)">Strategie</button><button data-c="free" title="Freiflug wie Zuschauer in Counter-Strike (F)">Freiflug <kbd>F</kbd></button></div>
      <button class="c3b" id="wsbtn" title="3D-Arbeitsplatz (B)" hidden><span>✳ Arbeitsplatz</span></button>
      <button class="c3b" id="c3fs" title="Vollbild (V oder Enter)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg><span>Vollbild</span></button>
      <button class="c3b" id="c3ov" title="Alles zeigen (Ü)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/></svg><span>Überblick</span></button>
      <button class="c3b" id="c3go" title="Zu einem Teil springen (X)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.6-4.6"/></svg><span>Springen</span></button>
      <button class="c3b" id="c3sb" title="Einstellungen"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg><span>Einstellungen</span></button>
      <button class="c3b" id="c3vr" title="Mit einer VR-Brille ansehen (WebXR)" hidden><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h18v8h-5l-2-2h-4l-2 2H3z"/></svg><span>VR</span></button>
      <button class="c3b" id="c3hb" title="Steuerung (H)">?</button>
    </div>
    <div id="c3set" hidden>
      <h4>Steuerung</h4>
      <label>Mausempfindlichkeit <b id="v-sens"></b><input type="range" id="s-sens" min="0.1" max="4" step="0.05"></label>
      <label>Flug- und Kartengeschwindigkeit <b id="v-speed"></b><input type="range" id="s-speed" min="0.2" max="4" step="0.05"></label>
      <label>Sichtfeld <b id="v-fov"></b><input type="range" id="s-fov" min="40" max="110" step="1"></label>
      <label class="chk"><input type="checkbox" id="s-inv"> Maus-Y umkehren</label>
      <label class="chk"><input type="checkbox" id="s-edge"> Randscrollen im Vollbild (Strategie)</label>
      <h4>Darstellung</h4>
      <label class="chk"><input type="checkbox" id="s-lbl"> Namensschilder (L)</label>
      <label class="chk"><input type="checkbox" id="s-shd"> Schatten</label>
      <label>Grafik <b id="v-q"></b><select id="s-q"><option value="auto">Automatisch</option><option value="low">Niedrig</option><option value="high">Hoch</option><option value="max">Maximal (Hi-Res)</option></select></label>
      <label>Wuselfaktor <b id="v-w"></b><select id="s-w"><option value="auto">Automatisch</option><option value="viel">Viel</option><option value="mittel">Mittel</option><option value="wenig">Wenig</option><option value="aus">Aus (keine Animationen)</option></select></label>
      <label>Tageszeit<select id="s-tod"><option value="night">Nacht</option><option value="dusk">Dämmerung</option><option value="day">Tag</option><option value="auto">Wie draußen (Uhrzeit)</option></select></label>
      <label class="chk"><input type="checkbox" id="s-tilt"> Miniatur-Effekt (nur Maximal, Strategie)</label>
      <label class="chk"><input type="checkbox" id="s-orb"> <span id="t-orb">Stadt dreht sich von selbst (Strategie)</span></label>
      <button class="c3b" id="s-reset">Zurücksetzen</button>
    </div>
    <div id="c3cross" hidden></div>
    <div id="c3tip" hidden></div>
    <div id="c3spd" hidden></div>
    <div id="c3hint"></div>
    <div id="c3freetag"><b>Freiflug</b><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> fliegen</span><span>Maus umsehen</span><span><kbd>Leertaste</kbd> <kbd>C</kbd> hoch, runter</span><span><kbd>Umschalt</kbd> schnell</span><span><kbd>F</kbd> zurück</span><span id="c3ft-konf" hidden><kbd>K</kbd> Gäste einladen</span></div>
    <div id="c3click" hidden>Klick ins Bild: Maus einfangen und losfliegen</div>
    <canvas id="c3map" width="480" height="270"></canvas>
  </div>`;
  document.body.appendChild(d);
}
let hintTimer = 0;
function hintText() {
  return (cfg.cam === 'rts'
    ? ['<b>WASD / Pfeile</b> Karte bewegen', '<b>Q / E</b> drehen', '<b>Mausrad</b> zoomen', '<b>Rechte Taste ziehen</b> drehen &amp; neigen', '<b>Linke Taste ziehen</b> verschieben', '<b>Klick</b> auswählen', '<b>Rechtsklick</b> Leinwand schließen', '<b>Doppelklick / Leertaste</b> hinfliegen', '<b>Ü</b> Überblick', '<b>X</b> zu einem Teil springen', '<b>F</b> Freiflug', '<b>V</b> Vollbild']
    : ['<b>Klick ins Bild</b> Maus einfangen', '<b>Maus</b> umsehen', '<b>WASD</b> fliegen', '<b>Leertaste / Strg</b> hoch / runter', '<b>Shift</b> schneller', '<b>Mausrad</b> Geschwindigkeit', '<b>Klick</b> Ziel im Fadenkreuz auswählen', '<b>Rechtsklick</b> zurück / Leinwand schließen', '<b>Tab / Esc</b> Maus freigeben', '<b>X</b> zu einem Teil springen', '<b>F</b> Strategie', '<b>V</b> Vollbild']).concat(workspace.available() ? ['<b>B</b> Arbeitsplatz'] : [], conf.hosting() ? ['<b>K</b> Gäste einladen', '<b>J / N</b> Anklopfende reinlassen / abweisen'] : []);
}
function showHint(force) {
  const h = $q('#c3hint'); if (!h) return; h.innerHTML = hintText().map(t => `<span>${t}</span>`).join(''); h.classList.add('on'); clearTimeout(hintTimer);
  hintTimer = setTimeout(() => h.classList.remove('on'), force ? 14000 : 9000);
}
let spdTimer = 0;
function flashSpeed() { const e = $q('#c3spd'); e.hidden = false; e.textContent = `Fluggeschwindigkeit ×${free.speedMul.toFixed(2)}`; clearTimeout(spdTimer); spdTimer = setTimeout(() => e.hidden = true, 1400); }
function syncHud() {
  document.querySelectorAll('#c3cam button').forEach(b => b.classList.toggle('on', b.dataset.c === cfg.cam));
  $q('#t-orb').textContent = 'Ansicht dreht sich von selbst (Strategie)';
  $q('#c3cross').hidden = !(cfg.cam === 'free' && locked); $q('#c3click').hidden = !(cfg.cam === 'free' && !locked && !$q('#c3set').matches(':hover'));
  $q('#c3fs').classList.toggle('on', isFs()); document.body.classList.toggle('c3-free', cfg.cam === 'free'); document.body.classList.toggle('c3-nolbl', !cfg.labels);
  $q('#s-sens').value = cfg.sens; $q('#v-sens').textContent = '×' + (+cfg.sens).toFixed(2); $q('#s-speed').value = cfg.speed; $q('#v-speed').textContent = '×' + (+cfg.speed).toFixed(2);
  $q('#s-fov').value = cfg.fov; $q('#v-fov').textContent = cfg.fov + '°'; $q('#s-inv').checked = cfg.invertY; $q('#s-edge').checked = cfg.edge; $q('#s-lbl').checked = cfg.labels; $q('#s-shd').checked = cfg.shadows; $q('#s-orb').checked = cfg.spin;
  if (camera) { camera.fov = cfg.fov; camera.updateProjectionMatrix(); }
  if (fx) { fx.applyShadowsKey !== cfg.shadows && (fx.applyShadowsKey = cfg.shadows, fx.applyShadows()); }
  const ws = $q('#s-w'); if (ws) { ws.value = cfg.wusel; $q('#v-w').textContent = cfg.wusel === 'auto' ? '(jetzt ' + WUSEL_NAME[GOV.lv] + ')' : ''; }
  const qs = $q('#s-q'); if (qs) { qs.value = cfg.quality; $q('#s-tod').value = cfg.tod; $q('#s-tilt').checked = !!cfg.tilt; const qi = $q('#v-q'); if (qi && fx) qi.textContent = cfg.quality === 'auto' ? '(jetzt ' + QUALITY[fx.level].name + ')' : ''; }
}
function bindHud() {
  const on = (s, ev, f) => $q(s).addEventListener(ev, f);
  const bar = $q('.c3bar'); new ResizeObserver(() => $q('#c3').style.setProperty('--c3bar-bottom', bar.offsetTop + bar.offsetHeight + 'px')).observe(bar);
  document.querySelectorAll('#c3cam button').forEach(b => b.addEventListener('click', () => setCam(b.dataset.c, true)));
  on('#wsbtn', 'click', e => { e.currentTarget.blur(); workspace.enter(); });
  if (conf.GUEST) workspace.guestMode(conf.guestWorkspace);
  workspace.watch(conf.poke);                                  // Gaeste sehen ohne Verzug, wohin sich der Gastgeber dreht
  conf.subscribe(() => { $q('#c3ft-konf').hidden = !conf.hosting(); });
  conf.attach({ trace: traceHost, ws: workspace, cam: setCam, inStation: () => true, rundblick: () => !!rb && rb.active(),
    clear: () => { if (rb) rb.abort(); kino.stand(); holo.untype(); flight = null; doSelect(null); dropKeys(); },      // vor Fuehrung und Termin: alles aus der Hand
    warp: to => { if (rb) rb.abort(); toFree(); to = { ...to, yaw: nearYaw(free.yaw, to.yaw) }; flight = { t: 0, from: { x: free.x, y: free.y, z: free.z, yaw: free.yaw, pitch: free.pitch }, to }; kick(); }, label: id => nlabel(id), holoTyping: () => !!holo && holo.typingNow(), flyRoom: () => { doSelect(null); glide(konf.station); }, overview: () => { doSelect(null); overview(); },
    untype: () => { if (holo) holo.untype(); dropKeys(); },
    flyClaude: () => { if (rb) rb.abort(); conf.stand(); if (workspace.isOpen()) workspace.leave(); kino.stand(); holo.untype(); doSelect(null); if (st) glide(st.stations[0]); },
    pose: () => { const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ'), p = camera.position; return [p.x, p.y, p.z, e.y, e.x].map(v => Math.round(v * 100) / 100); } });
  workspace.probe({ label: nlabel, dropKeys: () => { dropKeys(); holo.untype(); kino.stand(); conf.stand(); }, trace: traceHost })   // beim Einsteigen: keine Leinwand tippt weiter, kein Kinoplatz faengt Tasten
    .then(ok => { $q('#wsbtn').hidden = !ok; if (ok) { addPortal(); kick(); } });
  on('#c3vr', 'click', () => vr && vr.toggle()); on('#c3fs', 'click', toggleFs); on('#c3ov', 'click', overview); on('#c3go', 'click', e => { e.currentTarget.blur(); sprung.open(); }); on('#c3hb', 'click', () => showHint(true)); on('#c3sb', 'click', () => { const s = $q('#c3set'); s.hidden = !s.hidden; $q('#c3sb').classList.toggle('on', !s.hidden); syncHud(); });
  const rng = (id, key, f) => { on(id, 'input', e => { cfg[key] = +e.target.value; saveCfg(); syncHud(); if (f) f(); }); on(id, 'change', e => e.target.blur()); };
  rng('#s-sens', 'sens'); rng('#s-speed', 'speed'); rng('#s-fov', 'fov');
  const chk = (id, key) => on(id, 'change', e => { cfg[key] = e.target.checked; saveCfg(); syncHud(); e.target.blur(); });
  on('#s-w', 'change', e => { cfg.wusel = e.target.value; saveCfg(); govReset(); syncHud(); e.target.blur(); });
  on('#s-q', 'change', e => { cfg.quality = e.target.value; saveCfg(); applyQuality(); syncHud(); e.target.blur(); }); on('#s-tod', 'change', e => { cfg.tod = e.target.value; saveCfg(); fx && fx.setTime(cfg.tod); syncHud(); e.target.blur(); }); chk('#s-tilt', 'tilt');
  chk('#s-inv', 'invertY'); chk('#s-edge', 'edge'); chk('#s-lbl', 'labels'); chk('#s-shd', 'shadows'); chk('#s-orb', 'spin');
  on('#s-reset', 'click', () => { Object.assign(cfg, DEF, { cam: cfg.cam }); saveCfg(); syncHud(); });
  const tip = $q('#c3tip');
  on('#c3map', 'pointerdown', e => { e.target.setPointerCapture(e.pointerId); mapMove(e); e.target._d = true; });
  on('#c3map', 'pointermove', e => { if (e.target._d) mapMove(e); });
  on('#c3map', 'pointerup', e => { e.target._d = false; });
  $q('#c3').addEventListener('pointerdown', e => { if (!e.target.closest('#c3set,#c3sb')) { $q('#c3set').hidden = true; $q('#c3sb').classList.remove('on'); } }, true);
}
function mapGeom() { const b = city.bounds, pad = 14, W = 480, H = 270, k = Math.min((W - pad * 2) / (b[2] - b[0]), (H - pad * 2) / (b[3] - b[1])); return { k, ox: (W - (b[2] - b[0]) * k) / 2 - b[0] * k, oz: (H - (b[3] - b[1]) * k) / 2 - b[1] * k }; }
function mapMove(e) {
  if (!city || (rb && rb.active())) return; const r = e.target.getBoundingClientRect(), m = mapGeom(), x = ((e.clientX - r.left) / r.width * 480 - m.ox) / m.k, z = ((e.clientY - r.top) / r.height * 270 - m.oz) / m.k;
  if (cfg.cam === 'rts') { goal.tx = x; goal.tz = z; flight = null; } else { free.x = x; free.z = z + 40; flight = null; }
}
function drawMap() {
  if (!city || $q('#c3map').classList.contains('hidden')) return; const cv = $q('#c3map'), g = cv.getContext('2d'), m = mapGeom();
  g.clearRect(0, 0, 480, 270); g.fillStyle = 'rgba(8,13,24,.82)'; g.fillRect(0, 0, 480, 270);
  if (st) st.drawMapBg(g, m);
  city.zones.forEach(zn => { g.fillStyle = '#' + zn.col.getHexString() + '33'; g.strokeStyle = '#' + zn.col.getHexString() + 'aa'; g.lineWidth = 1.5; g.fillRect(zn.x * m.k + m.ox, zn.zz * m.k + m.oz, zn.w * m.k, zn.d * m.k); g.strokeRect(zn.x * m.k + m.ox, zn.zz * m.k + m.oz, zn.w * m.k, zn.d * m.k); });
  g.strokeStyle = '#3a5380'; g.lineWidth = 1.4; city.roads.forEach(r => { if (!r.pts) return; g.beginPath(); r.pts.forEach((p, i) => i ? g.lineTo(p[0] * m.k + m.ox, p[1] * m.k + m.oz) : g.moveTo(p[0] * m.k + m.ox, p[1] * m.k + m.oz)); g.stroke(); });
  Object.values(city.nodes).forEach(o => { g.fillStyle = '#' + (ST_COL[o.rt.state] ?? ST_COL.unknown).toString(16).padStart(6, '0'); const s = Math.max(st ? 4 : 5, Math.max(o.w, o.d) * m.k * .8); g.fillRect(o.x * m.k + m.ox - s / 2, o.z * m.k + m.oz - s / 2, s, s); if (S.sel && S.sel.id === o.id) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(o.x * m.k + m.ox - s / 2 - 2, o.z * m.k + m.oz - s / 2 - 2, s + 4, s + 4); } });
  if (st) { st.drawMapNames(g, m); kino.drawMap(g, m); konf.drawMap(g, m); }
  Object.values(city.figs).forEach(f => { g.fillStyle = jcol(f.j); g.beginPath(); g.arc(f.g.position.x * m.k + m.ox, f.g.position.z * m.k + m.oz, 3.2, 0, 7); g.fill(); });
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const p = ground(a, b); return p && [p.x * m.k + m.ox, p.z * m.k + m.oz]; });
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath();
  if (pts.every(Boolean) && cfg.cam === 'rts') pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); else { const cx = camera.position.x * m.k + m.ox, cz = camera.position.z * m.k + m.oz, d = new V3(); camera.getWorldDirection(d); g.moveTo(cx, cz); g.lineTo(cx + d.x * 40, cz + d.z * 40); g.arc(cx, cz, 4, 0, 7); }
  g.closePath(); g.stroke();
}

/* ================================================================== Hover-Hinweis und Namensschilder */
const RUHE = 900;                                            // so lange muss die Maus ruhen, bis Schild und Kasten kommen
let ruheUhr = 0;
const ruht = () => hover && performance.now() - hover.seit >= RUHE;
function setHover(p) {
  if (konf) konf.hover(p && p.type === 'seat' ? p.n : -1);
  const key = p ? p.type + ':' + p.id : ''; if (hover && hover.key === key) return; hover = p ? Object.assign({ key, seit: performance.now() }, p) : null;
  clearTimeout(ruheUhr); $q('#c3tip').classList.add('c3warte');
  if (p) ruheUhr = setTimeout(() => { $q('#c3tip').classList.remove('c3warte'); kick(); }, RUHE);
  const tip = $q('#c3tip'), hr = city && city.hoverRing; if (!p) { tip.hidden = true; if (hr) hr.visible = false; document.body.classList.remove('c3-hot'); return; }
  document.body.classList.add('c3-hot');
  let h = '', x = 0, z = 0, r = 4;
  if (p.type === 'node') {
    const o = city.nodes[p.id], n = S.N[p.id], s = S.nodes[p.id] || { state: 'unknown', metrics: {}, detail: {} }, m = s.metrics || {}; x = o.x; z = o.z; r = Math.max(o.w, o.d) * .7 + 3.6;
    h = `<b>${esc(nlabel(p.id))}</b><span class="st ${s.state}">${esc(STATE_TXT[s.state])}</span>` + ((S.simple && n.friendly && n.friendly.what) ? `<p>${esc(n.friendly.what)}</p>` : n.role ? `<p>${esc(n.role)}</p>` : '');
    if (m.cpu != null) h += `<p class="mt">CPU ${Math.round(m.cpu)} %${m.ram_total ? ' · RAM ' + Math.round(100 * m.ram_used / m.ram_total) + ' %' : ''}${m.gpu != null ? ' · GPU ' + Math.round(m.gpu) + ' %' : ''}</p>`;
    h += `<p class="act">Klick: Details öffnen${o.comps.length ? ` · ${o.comps.length} Bauteile` : ''}</p>`;
  } else if (p.type === 'comp') {
    const co = city.comps[p.id], c = co.c; x = co.x; z = co.z; r = 3.6;
    h = `<b>${esc(compName(c))}</b><span class="st ${co.state === 'up' ? 'on' : co.state === 'down' ? 'down' : 'unknown'}">${co.state === 'up' ? 'läuft' : co.state === 'down' ? 'gestört' : co.state === 'idle' ? 'ruht' : 'unbekannt'}</span>${c.note ? `<p>${esc(c.note)}</p>` : ''}<p class="act">Klick: Details · gehört zu ${esc(nlabel(co.node))}</p>`;
  } else if (p.type === 'job') {
    const f = Object.values(city.figs).find(q => q.j.id === p.id), j = f && f.j; if (j) { x = f.g.position.x; z = f.g.position.z; r = 2.2; h = `<b>${markTag(j)} ${esc(jname(j))}</b><span class="st ${j.state === 'wait' ? 'warn' : 'on'}">${j.state === 'wait' ? 'wartet' : 'arbeitet'}</span><p>${esc(S.simple ? j.doing || '' : j.current || '')}</p><p class="mt">${esc(senderText(j))}</p><p class="act">Klick: Auftrag öffnen</p>`; }
  }
  if (p.type === 'claude' && st) {
    const s = st.stations[0], js = Object.values(S.jobs), ns = js.filter(j => j.kind === 'session').length; x = s.cx; z = s.cz; r = 33;
    h = `<b>Claude Code</b><span class="st on">${ns} ${ns === 1 ? 'Auftrag' : 'Aufträge'}</span><p>Von hier gehen die Aufträge an die anderen Stationen.</p><p class="act">Klick: ${ns ? 'Auftrag öffnen' : 'Notebook öffnen'}</p>`;
  }
  if (p.type === 'kino') h = kino.tip();
  if (p.type === 'rundblick') h = rb.tip(p.id);
  else if (p.type !== 'kino' && SCENE.includes(p.type)) h = konf.tip(p);
  if (p.type === 'ws') h = `<b>3D-Arbeitsplatz</b><p>${workspace.hasClaude() ? 'Claude Code, Kommandozeilen und Browser' : 'Kommandozeilen und Browser'} rundherum.</p><p class="act">Klick: einsteigen</p>`;
  tip.innerHTML = h; tip.hidden = !h;
  if (hr) { hr.visible = p.type !== 'ws' && !SCENE.includes(p.type); hr.scale.setScalar(r); hr.position.set(x, .72, z); }
}

const _v = new V3();
function updateLabels() {
  if (!city) return; const W = innerWidth, H = innerHeight, cp = camera.position, far = st ? 2.3 : 1, near = cfg.cam === 'free' ? 70 : Math.max(24, 150 - rts.dist * .3);
  const selId = S.sel && S.sel.type === 'node' ? S.sel.id : null;
  const rund = st && rb ? rb.station() : null, naechste = st ? st.near(cfg.cam, rts, camera) : null, near0 = rund || naechste, inView = id => !st || (near0 && st.stationOf(id) === near0);
  const compShow = new Set();                                                  // Bauteil-Schilder: nur die naechsten wenigen, dazu das Angezeigte/Ausgewaehlte
  if (rund) st.focus = rund;
  if (cfg.labels) {
    if (rund) Object.values(city.comps).forEach(c => { if (inView(c.node)) compShow.add(c.id); });      // Rundblick: alle Bauteile der Station
    const cand = Object.values(city.comps).filter(c => inView(c.node)).map(c => ({ c, d: cp.distanceTo(_v.set(c.x, 2, c.z)) })).filter(q => q.d < (cfg.cam === 'free' ? 60 : 105)).sort((a, b) => a.d - b.d).slice(0, 7);
    cand.forEach(q => compShow.add(q.c.id));
    Object.values(city.nodes).forEach(o => {                                   // ein voll besetzter Server: alle Dienste beim Namen
      if (o.comps.length <= 6 || !inView(o.comps[0].node)) return;
      _v.set(0, 0, 0); o.comps.forEach(c => { _v.x += c.x / o.comps.length; _v.z += c.z / o.comps.length; }); _v.y = 2;
      if (cp.distanceTo(_v) < 260) o.comps.forEach(c => compShow.add(c.id));
    });
    if (hover && hover.type === 'comp' && ruht()) compShow.add(hover.id); if (S.sel && S.sel.comp) compShow.add(S.sel.comp);
  }
  city.labels.forEach(l => {
    let show = cfg.labels;
    if (l.kind === 'node') { const o = l.o; if (!(st && st.schildOrt(l.id, cp, o.ringR + 1.5, BODEN, l.anchor))) vorBoden(l.anchor, o.x, o.z, o.ringR + 1.5, cp); show = show && (inView(l.id) || l.id === selId) && (S.N[l.id] || {}).icon !== 'router' && !(st && (S.N[l.id] || {}).ixp);   // Router und Internet-Knoten bleiben ohne Schild
      if (st) l.el.classList.toggle('c3hov', l.id === selId || !!(ruht() && hover.type === 'node' && hover.id === l.id)); }
    else if (l.kind === 'comp') { const c = l.o;                          // am Boden, am Aussenrand der Plattform des Bauteils
      const o = city.nodes[c.node];
      if (!st || !o) vorBoden(l.anchor, c.x, c.z, 3, cp);
      else if (c.rund) l.anchor.set(c.x + Math.sin(c.g.rotation.y) * 7, BODEN, c.z + Math.cos(c.g.rotation.y) * 7);
      else vorBoden(l.anchor, c.x, c.z, 4.8, { x: 2 * c.x - o.x, z: 2 * c.z - o.z });
      show = show && compShow.has(l.id); }
    else if (l.kind === 'station') { const s = l.o; st.labelAnchor(s, cp, l.anchor); show = show && s !== near0 && !s.hidden && !((s.kind === 'kino' || s.kind === 'konf') && cp.distanceTo(l.anchor) < 240); }
    else if (l.kind === 'edge') show = show && !st && cp.distanceTo(l.anchor) < 150 * far;
    if (l.tafel) {                                       // Raumstation: das feste Schild statt des Schilds ueber dem Bild
      const t = l.tafel, node = l.kind === 'node';
      t.visible = !!cfg.labels && cp.distanceTo(t.userData.punkt) < (node ? 900 : 480);
      if (t.visible) tafelNeu(l, selId);
      show = false;
    }
    place(l, show, W, H);
  });
  Object.values(city.figs).forEach(f => {
    const l = f.lbl; l.anchor.set(f.g.position.x, f.g.position.y + (f.ride ? 4.6 : f.boss ? 4.7 : 4.3), f.g.position.z); const d = cp.distanceTo(l.anchor);
    if (f.ride) { place(l, cfg.labels && d < 420, W, H); return; }                 // ein Shuttle unterwegs: sein Name bleibt weithin lesbar
    place(l, cfg.labels && d < (rund ? Math.max(230 * far, rb.dist() * 1.5) : 230 * far) && (!st || d < 300 || (near0 && f.station === near0) || (S.sel && S.sel.id === f.j.id)), W, H);
  });
  if (rb) rb.update(_v);
  if (st) declutter(selId);
}
/* was auf einem festen Schild steht: Name, Zustand und ob es gerade gemeint ist (Zeiger oder Auswahl) */
function tafelNeu(l, selId) {
  if (l.kind === 'node') {
    const s = S.nodes[l.id] || { state: 'unknown' };
    l.tafel.userData.set(nlabel(l.id), ohneGruen(l.id, s.state) ? 'ohne' : s.state, l.id === selId || !!(ruht() && hover.type === 'node' && hover.id === l.id));
    return;
  }
  const c = S.comp[l.id], z = l.o.state;
  l.tafel.userData.set(compName(c), z === 'up' ? 'on' : z === 'down' ? 'down' : 'unknown',
    !!((S.sel && S.sel.comp === l.id) || (ruht() && hover.type === 'comp' && hover.id === l.id)));
}
/* Agenten, deren Schilder sich in die Quere kaemen, bekommen zusammen eines, das jeden Namen nennt; nah herangezoomt steht jeder fuer sich */
const NAH = 42;
function sammelText(m) {                                     // die Namen zu dritt je Zeile, die Sitzungen zuerst; ab dem zehnten nur noch gezaehlt
  const alle = m.slice().sort((a, b) => !!b.chef - !!a.chef || a.name.localeCompare(b.name)), da = alle.slice(0, 9), zeilen = [];
  for (let i = 0; i < da.length; i += 3) zeilen.push(da.slice(i, i + 3).map(l => `<i data-job="${esc(l.job)}">${l.name}</i>`).join(' · '));
  return zeilen.join('<br>') + (alle.length > da.length ? ` · +${alle.length - da.length}` : '');
}
function buendeln(list, cp) {
  const figs = list.filter(l => l.kind === 'fig');
  for (const l of figs) if (l.nameFor !== l.html) { l.el.innerHTML = l.html; l.el.classList.remove('c3sum'); l.sum = ''; l.nameW = l.el.offsetWidth; l.nameH = l.el.offsetHeight; l.nameFor = l.html; }
  const gruppen = [], weg = new Set();
  for (const l of figs.slice().sort((a, b) => a.sx - b.sx)) {
    const fern = cp.distanceTo(l.anchor) > NAH, w = l.nameW * l.k, h = l.nameH * l.k, luft = l.imBuendel ? 8 : 2;        // etwas Spiel, damit nichts flackert
    const nahbei = m => Math.abs(m.sx - l.sx) < (m.nameW * m.k + w) / 2 + luft && Math.abs(m.sy - l.sy) < h + luft;
    const g = fern && gruppen.find(g => g.fern && nahbei(g.m[0]));      // nur am ersten gemessen: sonst haengt sich eine Kette quer ueber den Server zusammen
    if (g) g.m.push(l); else gruppen.push({ fern, m: [l] });
  }
  for (const { m } of gruppen) {
    const kopf = m.reduce((a, b) => b.sy > a.sy ? b : a);
    const sum = m.length > 1 ? sammelText(m) : '';
    if (sum) kopf.sx = m.reduce((a, l) => a + l.sx, 0) / m.length;
    for (const l of m) {
      l.imBuendel = !!sum;
      const text = l === kopf ? sum : '';
      if ((l.sum || '') !== text) { l.sum = text; l.el.innerHTML = text || l.html; l.el.classList.toggle('c3sum', !!text); }
      if (sum && l !== kopf) { weg.add(l); l.el.style.visibility = 'hidden'; }
    }
  }
  return list.filter(l => !weg.has(l));
}
/* Schilder duerfen sich nicht ueberdecken: nach Wichtigkeit setzen, bei Platzmangel etwas versetzen, sonst weglassen */
function declutter(selId) {
  const taken = [], o = renderer.domElement.getBoundingClientRect();
  for (const s of ['.c3bar', '#ticker', '#c3mapwin', '#c3set', '#c3hint.on']) {
    const e = $q(s); if (!e || e.hidden || !e.getClientRects().length || !e.checkVisibility({ visibilityProperty: true })) continue;      // im Rundflug sind die Leisten unsichtbar
    const r = e.getBoundingClientRect(); if (r.width > 4) taken.push([r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top]);
  }
  if (rb) taken.push(...rb.rects(o));                   // Rundblick-Knoepfe und -Hinweis bleiben frei
  const kb = st && kino.box(); if (kb) taken.push(kb);
  const vb = st && konf.box(); if (vb) taken.push(vb);
  const fenster = taken.length;                          // bis hierher Fenster und Leisten, danach die Schilder
  const held = l => l.kind === 'comp' && ((hover && hover.type === 'comp' && hover.id === l.id) || (S.sel && S.sel.comp === l.id));
  const rank = l => held(l) ? 2.5 : l.kind === 'station' ? 0 : l.kind === 'node' ? (l.id === selId ? 1 : hover && hover.type === 'node' && hover.id === l.id ? 2 : 3) : l.kind === 'comp' ? 5 : 4;
  const cp = camera.position, list = buendeln(city.labels.concat(Object.values(city.figs).map(f => f.lbl)).filter(l => l.vis), cp), free = r => !taken.some(t => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);
  list.forEach(l => { l.pri = rank(l) * 1e5 + (l.kind === 'station' ? 0 : cp.distanceTo(l.anchor)); });
  list.sort((a, b) => a.pri - b.pri);
  for (const l of list) {
    const key = (l.sum || l.html) + l.el.className + (o.width < 700 ? '|s' : '');
    if (!l.w || l.wKey !== key) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; l.wKey = key; }
    const w = l.w * l.k, h = l.h * l.k, sx = l.kind === 'station' && w < o.width - 12 ? clamp(l.sx, w / 2 + 6, o.width - w / 2 - 6) : l.sx, x = sx - w / 2;
    const tries = l.kind === 'station' ? [0, -h - 6, h + 6, -2 * h - 12, 2 * h + 12, -3 * h - 18, 3 * h + 18] : l.kind === 'node' ? [0, -h - 3, h + 3, -2 * h - 6] : l.kind === 'comp' ? (l.el.classList.contains('c3flat') ? [0, -h - 2, h + 2, -2 * h - 4, 2 * h + 4] : [0, -h - 2, h + 2]) : [0, -h - 2, h + 2, -2 * h - 4, -3 * h - 6];
    if (l.dy && tries.includes(l.dy) && !l.el.classList.contains('c3flat')) tries.unshift(l.dy);                  // Modulschilder auf Kacheln: zurueck in die Reihe, sobald Platz ist
    if (held(l) && hover && hover.id === l.id && l.dy != null) tries.unshift(l.dy);
    let ok = null, ox = 0;
    for (const dy of tries) {
      const r = [x - 2, l.sy - h + dy - 2, x + w + 2, l.sy + dy + 2];
      if (r[1] >= 0 && r[3] <= o.height + 2 && free(r)) { ok = dy; taken.push(r); break; }
    }
    if (ok === null && l.kind === 'station' && o.width < 700) for (let y = h + 4; y < o.height; y += 6) {      // schmales Fenster: die Namen notfalls untereinander
      const r = [x - 2, y - h - 2, x + w + 2, y + 2];
      if (free(r)) { ok = y - l.sy; taken.push(r); break; }
    }
    if (ok === null && l.el.classList.contains('c3flat')) for (const dx of [w * .6, -w * .6]) {    // volle Rundplattform: notfalls seitlich neben das Modul
      const r = [x + dx - 2, l.sy - h - 2, x + dx + w + 2, l.sy + 2];
      if (r[1] >= 0 && r[3] <= o.height + 2 && free(r)) { ok = 0; ox = dx; taken.push(r); break; }
    }
    if (ok === null && l.kind === 'fig') {                 // ein Agent verliert seinen Namen nie an ein anderes Schild, nur an ein Fenster darueber
      const r = [x - 2, l.sy - h - 2, x + w + 2, l.sy + 2];
      if (!taken.slice(0, fenster).some(t => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1])) ok = 0;
    }
    l.el.style.visibility = ok === null ? 'hidden' : '';
    if (ok !== null) { l.dy = ok; l.el.style.transform = `translate(${l.sx.toFixed(1)}px,${(l.sy + ok).toFixed(1)}px) translate(-50%,-100%) scale(${l.k.toFixed(2)})`.replace(l.sx.toFixed(1) + 'px', (sx + ox).toFixed(1) + 'px'); }
  }
}
const _rc = new THREE.Raycaster(), _dir = new V3();
function occluded(l, ts) {                                  // Schild hinter einem naeheren Gebaeude/Bauteil verstecken (alle 150 ms neu geprueft)
  if (l.occAt && ts - l.occAt < 150) return l.occ; l.occAt = ts;
  const own = l.kind === 'node' || l.kind === 'comp' ? l.id : null, fig = l.kind === 'fig';
  const zu = unten => {                                     // Sichtlinie zum Schild, bei Agenten auch zur Figur darunter
  _dir.copy(l.anchor); _dir.y -= unten; _dir.sub(camera.position); const dist = _dir.length(); _dir.normalize(); _rc.set(camera.position, _dir); _rc.far = dist - 2.5;
  return _rc.intersectObjects(city.pick, false).some(h => { const p = h.object.userData.pick;
    return p.type !== 'claude' && !(fig && (p.type === 'job' || p.id === l.node || p.id === l.comp || (p.type === 'comp' && city.comps[p.id] && city.comps[p.id].node === l.node))) && !((p.type === 'node' || p.type === 'comp') && p.id === own) && !(l.kind === 'comp' && p.type === 'comp' && l.el.classList.contains('c3wrap')); });   // Schilder am vollen Server: die Nachbarmodule verdecken sie nicht
  };
  return l.occ = zu(0) && (!fig || zu(2.5));
}
function place(l, show, W, H) {
  if (show && l.kind !== 'edge' && l.kind !== 'station' && occluded(l, performance.now())) show = false;
  if (show) { _v.copy(l.anchor).project(camera); show = _v.z < 1 && _v.z > -1 && Math.abs(_v.x) < 1.15 && Math.abs(_v.y) < 1.2; }
  if (!show) { if (l.vis) { l.el.style.display = 'none'; l.vis = false; } return; }
  if (!l.vis) { l.el.style.display = ''; l.vis = true; }
  const d = camera.position.distanceTo(l.anchor), k = l.kind === 'node' ? clamp((st ? 340 : 95) / d, st ? .88 : .5, 1) : l.kind === 'fig' ? clamp(70 / d, .9, 1) : 1;
  l.sx = (_v.x + 1) / 2 * W; l.sy = (1 - _v.y) / 2 * H; l.k = k;
  l.el.style.transform = `translate(${l.sx.toFixed(1)}px,${l.sy.toFixed(1)}px) translate(-50%,-100%) scale(${k.toFixed(2)})`;
  l.el.style.transformOrigin = '50% 100%'; if (l.kind === 'node') l.el.classList.toggle('c3far', d > (st ? 430 : 210));
  l.el.style.zIndex = String(Math.round((1 - _v.z) * 1000));
}

/* ================================================================== Datenfluss (Teilchen und Aufleuchten) */
let glowSprite;
/* der Weg von a nach b, so wie ihn die Teilchen nehmen: auf der Dienst-Leitung oder auf den Wegen */
function route3d(a, b) {
  const known = id => city.nodes[id] || (st && id === '#claude'); if (!known(a) || !known(b)) return null;
  const e = S.topo.edges.find(q => (q.a === a && q.b === b) || (q.a === b && q.b === a)); let seg = null;
  if (e && (e.type || 'link') !== 'link') { const rd = city.roads.find(r => r.svc && r.key === [e.a, e.b].sort().join('|')); seg = rd ? Array.from({ length: 21 }, (_, k) => rd.curve.getPoint(k / 20)).map(p => [p.x, p.y, p.z]) : null; if (seg && e.a !== a) seg.reverse(); }
  return seg || (st ? st.roadPts3(a, b).map(p => [p[0], p[1] + 2.2, p[2]]) : roadPts(a, b).map(p => [p[0], .5 + 2.2, p[1]]));
}
function emit3d(ids, hex, opt = {}) {
  if (!city || ids.length < 2 || city.parts.length > 60) return;
  const pts = []; let prev = ids[0];
  for (let i = 1; i < ids.length; i++) { const b = ids[i], seg = route3d(ids[i - 1], b); if (!seg) continue; if (!pts.length) pts.push(...seg); else pts.push(...seg.slice(1)); prev = b; }
  if (pts.length < 2) return;
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  const col = new Col(hex), sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); sp.scale.setScalar((opt.r || 7) * .55); city.g.add(sp);
  const trail = Array.from({ length: 7 }, (_, i) => { const t = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .5 - i * .06 })); t.scale.setScalar((opt.r || 7) * .42 * (1 - i * .1)); city.g.add(t); return t; });
  const p = { pts, cum, d: 0, sp, trail, speed: opt.dur ? cum[cum.length - 1] / opt.dur : (opt.speed || 520) * SC * 1.7, dest: ids[ids.length - 1], hex, hist: [] };
  city.parts.push(p);
  for (let i = 1; i < ids.length; i++) (city.traffic ||= {})[[ids[i - 1], ids[i]].sort().join('|')] = performance.now();
}
/* ---------------------------------------------------------------- fuer den 3D-Arbeitsplatz: die Auftragsverfolgung */
const hooks = new Set();                                   // laufen in jedem Bild mit
let traceBack = null;                                       // Kamera-Art vor einer Verfolgung
const traceHost = {
  THREE,
  /* Mitfliegen geht nur in der Stadtansicht und nicht vom Sessel oder aus einer Einzelansicht: vorher aufstehen, danach wie es war */
  begin() {
    if (!city) return;
    if (rb) rb.abort();
    if (kino) kino.stand(); conf.stand(); flight = null; doSelect(null); dropKeys();
    if (cfg.cam !== 'rts') { traceBack = cfg.cam; setCam('rts'); }
  },
  end() {
    if (!traceBack) return;
    const d = camera.position; free.x = d.x; free.y = d.y; free.z = d.z; free.yaw = rts.yaw; free.pitch = -rts.pitch; flight = null;
    cfg.cam = traceBack; traceBack = null; saveCfg(); syncHud(); showHint();               // ohne Maus zu fangen: das tut der erste Klick
  },
  hook(f) { hooks.add(f); kick(); return () => hooks.delete(f); },
  add(o) { city && city.g.add(o); }, remove(o) { o.parent && o.parent.remove(o); },
  /* Ort eines Rechners (oder Bauteils): y0 Boden, y Oberkante, r Halbmesser; '#claude' ist die Claude-Station */
  pos(id, comp) {
    if (!city) return null;
    if (id === '#claude') { if (!st) return null; const p = st.roadPts3('#claude', S.home)[0]; return { x: p[0], y0: p[1], y: p[1] + 14, z: p[2], r: 9 }; }
    const c = comp && city.comps[comp], o = city.nodes[id];
    if (!o) return null;
    const y0 = st ? st.roadPts3(id, id === S.home ? Object.keys(city.nodes).find(k => k !== S.home) : S.home)[0][1] : .5;
    return c ? { x: c.x, z: c.z, y0, y: y0 + c.top, r: 4 } : { x: o.x, z: o.z, y0, y: y0 + o.h, r: Math.max(o.w, o.d) * .6 + 2 };
  },
  route(a, b) { const pts = city && route3d(a, b); return pts && pts.length > 1 ? pts.map(p => [p[0], p[1] + 1.4, p[2]]) : null; },
  look(to, k) {
    if (cfg.cam !== 'rts' || !city || (rb && rb.busy())) return;
    for (const key of ['tx', 'ty', 'tz', 'dist', 'pitch']) if (to[key] != null) goal[key] = rts[key] = rts[key] + (to[key] - rts[key]) * k;
    lastInput = performance.now(); flight = null;
  },
  project(p) { const v = new V3(p[0], p[1], p[2]).project(camera), r = renderer.domElement.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; },
  still: () => matchMedia('(prefers-reduced-motion: reduce)').matches, kick: () => kick()     // auch bei gedrosselter Grafik wird geflogen
};
/* Raumstation: was Claude und seine Helfer wirklich tun, fliegt zwischen der Claude-Station und dem betreffenden Modul */
function claudeTraffic(e) {
  if (!city || !e.job) return;
  const k = e.kind, api = k === 'api', back = k === 'result';
  if (!api && !back && k !== 'tool' && k !== 'spawn' && k !== 'msg') return;
  const now = performance.now(), at = city.claudeAt ||= {}, key = e.job + (api ? 'a' : back ? 'r' : 't');
  if (now - (at[key] || 0) < (api ? 1400 : 500)) return; at[key] = now;
  const t = api ? 'anthropic' : (e.targets || []).find(x => x !== S.home && S.N[x]) || S.home;
  if (!city.nodes[t]) return;
  const h = jcol(S.jobs[e.job] || {}) || '#8ab4ff';
  if (!back) emit3d(['#claude', t], h, { r: 15, dur: 1.5 });
  if (back || api) emit3d([t, '#claude'], api ? '#ffc9ae' : h, { r: 12, dur: api ? 2.3 : 1.5 });
}
function flash3d(id) {
  if (city && city.nodes[id] && !isStill()) city.nodes[id].flash = 1;
}
function stepFx(dt) {
  if (!city) return; const now = performance.now();
  for (let i = city.parts.length - 1; i >= 0; i--) {
    const p = city.parts[i]; p.d += p.speed * dt; const L = p.cum[p.cum.length - 1];
    if (p.d >= L) { city.g.remove(p.sp); p.trail.forEach(t => city.g.remove(t)); p.sp.material.dispose(); p.trail.forEach(t => t.material.dispose()); city.parts.splice(i, 1); flash3d(p.dest); continue; }
    const at = d => { let k = 1; while (k < p.cum.length - 1 && p.cum[k] < d) k++; const f = clamp((d - p.cum[k - 1]) / (p.cum[k] - p.cum[k - 1] || 1), 0, 1), a = p.pts[k - 1], b = p.pts[k]; return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)]; };
    const q = at(p.d); p.sp.position.set(q[0], q[1], q[2]); p.trail.forEach((t, i2) => { const r = at(Math.max(0, p.d - (i2 + 1) * 2.2)); t.position.set(r[0], r[1], r[2]); });
  }
  city.roads.forEach(r => {
    if (r.svc) { const a = (city.traffic || {})[r.key]; const k = a ? clamp(1 - (now - a) / 1800, 0, 1) : 0; r.line.material.color.setRGB(lerp(.16, .5, k), lerp(.29, .85, k), lerp(.52, 1, k)); return; }
    const a = (city.traffic || {})[r.key], k = a ? clamp(1 - (now - a) / 1800, 0, 1) : 0, base = r.on ? [.16, .26, .46] : st ? [.025, .032, .048] : [.07, .1, .17];
    r.mats.forEach(m => m.color.setRGB(lerp(base[0], .45, k), lerp(base[1], .75, k), lerp(base[2], 1, k)));
  });
}

/* ================================================================== Auftragsverkehr: Claude faehrt auf den Strassen */
let dashTex;
function laneTex() {
  if (dashTex) return dashTex;
  dashTex = canvasTex(64, 8, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w * .55, h); }); dashTex.wrapS = dashTex.wrapT = THREE.RepeatWrapping; return dashTex;
}
function carMesh(hex) { return st.makeShip(hex); }
function offsetLine(pts, off) {
  return pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; return [p[0] - dz * off, p[1] + dx * off]; });
}
function ribbon(pts, w, mat) {
  const pos = [], uv = [], idx = []; let u = 0;
  pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; if (i) u += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    pos.push(p[0] + dz * w, .72, p[1] - dx * w, p[0] - dz * w, .72, p[1] + dx * w); uv.push(u / 5, 0, u / 5, 1); if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
  return new THREE.Mesh(geo, mat);
}
/* ausgeschaltet oder gestoert: seine Zufahrt bleibt dunkel */
const knotenAus = id => ['off', 'down'].includes((S.nodes[id] || {}).state);
/* Rundplattform am Ausleger (dort liegen die Dienste des grossen Servers): die Spur eines Auftrags fuehrt ueber den Steg bis auf sie,
   und von ihrer Mitte zu jedem Bauteil, mit dem er gerade zu tun hat */
function platten(chain, comps) {
  return chain.flatMap((node, i) => {
    const dort = comps.map(c => city.comps[c]).filter(c => c && c.node === node && c.rund && c.weg);
    const ende = i === chain.length - 1, erster = dort[0] || (ende && Object.values(city.comps).find(c => c.node === node && c.rund && c.weg));
    return erster ? [{ node, ende, weg: erster.weg, ziele: dort.map(c => [c.x, c.z]) }] : [];
  });
}
/* die Namensboegen auf den grossen Scheiben liegen neben den festen Leitungen, nicht quer darueber */
function schilderWeichen() {
  for (const o of Object.values(city.nodes)) {
    const t = o.lbl && o.lbl.tafel, b = t && st.schildBogen(o.id, o.ringR);
    if (b && b.gross && b.seit !== null && !b.kehr) t.userData.weiche(st.querungen(b.x, b.z, b.r));
  }
}
function syncLanes() {
  if (!city || !S.jobs) return;
  if (st) {
    const flows = Object.values(S.jobs).filter(onDuty).slice(0, 20).map(j => ({ id: j.id, hex: jcol(j), chain: jobChain(j) })).filter(f => f.chain.length > 1);
    for (const x of uebertragungen()) { const chain = x.chain.filter(n => city.nodes[n]); if (chain.length > 1) flows.push({ id: 'x:' + x.id, hex: '#ffb020', chain }); }
    flows.forEach(f => f.platten = platten(f.chain, (S.jobs[f.id] || {}).comps || []));
    const sig = flows.map(f => f.id + ':' + f.chain.join('>') + f.platten.map(p => '+' + p.node + '.' + p.ziele.length + p.ziele.join()).join('')).sort().join('|');
    if (city.laneSig === sig) return; city.laneSig = sig;
    if (city.laneG) { city.g.remove(city.laneG); disposeTree(city.laneG); }
    city.lanes = []; const lg = city.laneG = new THREE.Group(); city.g.add(lg);
    city.laneRun = st.buildLanes(lg, flows, laneTex(), knotenAus); schilderWeichen(); kick(); return;
  }
  const away = j => (j.targets || []).some(t => t !== S.home && S.N[t]);
  const run = Object.values(S.jobs).filter(j => j.state === 'run' && away(j)).slice(0, 14), sig = run.map(j => j.id + ':' + (j.targets || []).join(',')).join('|');
  city.laneLocal = run.some(j => !away(j));
  if (city.laneSig === sig) return; city.laneSig = sig;
  if (city.laneG) { city.g.remove(city.laneG); disposeTree(city.laneG); }
  city.lanes = []; const lg = city.laneG = new THREE.Group(); city.g.add(lg);
  run.forEach((j, i) => {
    const ids = pathFor((j.targets || []).filter(t => t !== S.home && S.N[t])); if (ids.length < 2) return;
    let pts = []; for (let k = 1; k < ids.length; k++) { const seg = roadPts(ids[k - 1], ids[k]); pts = pts.concat(pts.length ? seg.slice(1) : seg); }
    const off = .9 * (1 + (i % 3)), hex = jcol(j), out = offsetLine(pts, off), back = offsetLine(pts, -off).reverse();
    [[out, .5, .95, false], [back, .3, .6, true]].forEach(([line, w, op, isBack]) => {
      const tex = laneTex().clone(); tex.needsUpdate = true; tex.wrapS = THREE.RepeatWrapping; const mat = new THREE.MeshBasicMaterial({ color: hex, map: tex, transparent: true, opacity: op, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      lg.add(ribbon(line, w, mat));
      const cum = [0]; for (let q = 1; q < line.length; q++) cum.push(cum[q - 1] + Math.hypot(line[q][0] - line[q - 1][0], line[q][1] - line[q - 1][1]));
      const cars = []; const n = Math.max(1, Math.floor(cum[cum.length - 1] / 34)); for (let q = 0; q < n; q++) { const car = carMesh(isBack ? new Col(hex).lerp(new Col(0xffffff), .5).getHex() : hex); lg.add(car); cars.push(car); }
      city.lanes.push({ line, cum, cars, tex, phase: hash(j.id) % 17 + (isBack ? 11 : 0), len: cum[cum.length - 1] });
    });
  });
  city.laneRun = null;
}
function stepLanes(dt) {
  if (!city || !city.lanes) return;
  if (city.links) city.links();
  if (city.laneRun) { city.laneRun(clock, dt); return; }
  city.lanes.forEach(L => {
    L.tex.offset.x -= dt * 1.6; const n = L.cars.length, sp = 15, spacing = Math.max(34, L.len / n);
    const at = d => { let k = 1; while (k < L.cum.length - 1 && L.cum[k] < d) k++; const f = clamp((d - L.cum[k - 1]) / (L.cum[k] - L.cum[k - 1] || 1), 0, 1), a = L.line[k - 1], b = L.line[k]; return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), b[0] - a[0], b[1] - a[1]]; };
    L.cars.forEach((car, q) => { const d = (clock * sp + L.phase + q * spacing) % L.len, p = at(d); car.position.set(p[0], .58, p[1]); car.rotation.y = Math.atan2(p[2], p[3]); });
  });
}
function stepWork(dt) {
  if (!city) return;
  Object.values(city.nodes).forEach(o => {
    const work = figuresAt(o.id).all.filter(e => !e.via && e.j.state === 'run');
    if (!work.length) { if (o.sparks) o.sparks.forEach(s => s.visible = false); return; }
    const hex = jcol(work[0].j);
    if (!o.sparks) o.sparks = Array.from({ length: st ? 3 : 7 }, (_, i) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: hex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.scale.setScalar(1.8); s.userData.i = i; city.g.add(s); return s; });
    o.sparks.forEach(s => { const i = s.userData.i, p = (clock * .42 + i / 7 + (hash(o.id) % 5) / 5) % 1; s.visible = true; s.material.color.set(hex); s.material.opacity = 1 - p; s.position.set(o.x + Math.sin(i * 2.3 + o.x) * o.w * .3, .5 + o.h + 1 + p * 11, o.z + Math.cos(i * 1.7 + o.x) * o.d * .3); });
  });
}

/* ================================================================== Hauptschleife */
// Laeuft die Ansicht auf einem langsamen Rechner (Software-Rendering, viel Last), wird sie von selbst leichter: erst ohne Schatten, dann mit weniger Pixeln.
let autoLevel = 0, emaMs = 16, emaN = 0, pixelBase = 0, noUp = false, autoFrom = 0;
/* Damit es fluessig bleibt, wird zuerst die Stadt ruhiger (Wuselfaktor: viel, mittel, wenig, aus = gar keine Animation); die Aufloesung bleibt scharf und geht nur
   waehrend der Fahrt ohne Animation auf eingebauter Grafik auf 90 %. Runter geht es in Sekunden, rauf nur probeweise und mit wachsender Geduld, damit nichts pumpt. */
let moveAt = -1e9, lite = false, warmLite = 0;
/* ohne Animation: waehrend die Kamera faehrt, sparsam zeichnen (ohne Nachbearbeitung, 90 %, Kleines weggelassen), sobald sie steht wieder voll */
function setLite(on) {
  if (on === lite) return; lite = on; fx.lite = on;
  if (city) { city.batch.setLite(on); city.cull.setLite(on); }
  const sc = on && fx.weak && fx.level === 'high' ? .9 : 1; if (fx.scale !== sc) fx.setScale(sc);
}
const GOV = { lv: 0, ts: [], from: 0, good: 0, hold: 15000, upAt: 0, readyAt: 0 };
const WUSEL_FEST = { viel: 0, mittel: 1, wenig: 2, aus: 3 }, WUSEL_NAME = ['viel', 'mittel', 'wenig', 'aus'];
const isStill = () => GOV.lv >= 3 && !renderer.xr.isPresenting;
function govTo(lv) {
  const was = GOV.lv; GOV.lv = lv; GOV.ts.length = 0; GOV.from = 0; kick();
  if (was < 3 && lv >= 3) { clock = Math.ceil(clock / (20 * Math.PI)) * 20 * Math.PI + .2; warmLite = 2; }       // anhalten an einer Stelle, an der die Statuslampen leuchten
  document.body.classList.toggle('c3-still', lv >= 3);
  if (city && city.wusel) city.wusel.set(Math.min(3, lv));
  const set = $q('#c3set'); if (set && !set.hidden) syncHud();
}
function govReset() { Object.assign(GOV, { good: 0, hold: 15000, upAt: 0 }); govTo(0); }
function gov(raw, now) {
  const fest = renderer.xr.isPresenting || (cfg.wusel === 'auto' && cfg.quality === 'max') ? 0 : WUSEL_FEST[cfg.wusel];
  if (fest !== undefined) { if (GOV.lv !== fest) govTo(fest); return; }
  if (window.__lkNoGov) return;
  if (!city) return;
  if (!city.batch.ready()) { GOV.wait ||= now + 9000; if (now < GOV.wait) { GOV.readyAt = now + 1000; return; } }          // erst messen, wenn die Stadt fertig gebaut ist, spaetestens nach 9 s
  if (now < GOV.readyAt || document.hidden || (holo && holo.any()) || !drawn) { GOV.from = 0; return; }      // gemessen wird nur, waehrend wirklich gezeichnet wird
  if (!GOV.from) { GOV.from = now + 400; GOV.ts.length = 0; return; }
  if (now < GOV.from) return;
  if (raw < .2) GOV.ts.push(raw * 1000);                                        // einzelne Haenger sagen nichts ueber die Last
  const span = now - GOV.from;
  if (span < 1100 || (GOV.ts.length < 8 && span < 2500)) return;
  const n = GOV.ts.length, mean = n ? GOV.ts.reduce((a, b) => a + b, 0) / n : 200; GOV.ts.length = 0; GOV.from = now;
  const last = 3;
  if (mean > 19.5) {
    GOV.good = 0;
    if (GOV.upAt && now - GOV.upAt < 15000) { GOV.hold = Math.min(600000, GOV.hold * 3); GOV.upAt = 0; }
    if (GOV.lv < last) govTo(Math.min(last, GOV.lv + (mean > 28 && GOV.lv < 2 ? 2 : 1)));
  } else if (GOV.lv > 0 && mean < 17.6) {
    GOV.good += span; if (GOV.good >= GOV.hold * (GOV.lv >= 3 ? 3 : 1)) { GOV.good = 0; GOV.upAt = now; govTo(GOV.lv - 1); }
  }
}
/* Ohne Animation wird nur gezeichnet, wenn sich etwas tut: Kamera, Eingabe, Daten. Sonst einmal pro Sekunde. */
let drawn = true, kicks = 30, drawAt = 0;
const lastView = new Float64Array(32);
function kick() { kicks = 12; }
['pointerdown', 'pointerup', 'keydown', 'keyup', 'wheel', 'resize', 'click', 'contextmenu', 'visibilitychange', 'fullscreenchange'].forEach(t => window.addEventListener(t, kick, true));
window.addEventListener('pointermove', e => { if (e.buttons || document.pointerLockElement) kick(); }, true);
function needDraw(now) {
  camera.updateMatrixWorld();
  const a = camera.matrixWorld.elements, b = camera.projectionMatrix.elements; let moved = false;
  for (let i = 0; i < 16; i++) { if (Math.abs(a[i] - lastView[i]) > 2e-4 || Math.abs(b[i] - lastView[16 + i]) > 1e-6) { moved = true; break; } }
  if (moved) { lastView.set(a); lastView.set(b, 16); kicks = Math.max(kicks, 4); moveAt = now; }
  if (isStill() && city.batch.ready() && !(holo && holo.any())) {
    const want = warmLite > 0 || now - moveAt < 350;
    if (want !== lite) { setLite(want); kicks = Math.max(kicks, 3); }
    if (warmLite > 0) { warmLite--; kicks = Math.max(kicks, 3); return true; }
  } else if (lite) { setLite(false); kicks = Math.max(kicks, 3); }
  if (!isStill() || city.wusel.busy || !city.batch.ready() || (holo && holo.any()) || (kino && (kino.busy() || kino.seated())) || (konf && (konf.busy() || konf.seated())) || (rb && rb.busy())) return true;
  if (kicks > 0) { kicks--; return true; }
  return now - drawAt > 1000;
}
function autoQuality(raw) {
  if (raw > .5 || !fx || warming) return;                                              // Pause (anderer Tab) zaehlt nicht
  gov(raw, performance.now());
  if (fx.weak && fx.level === 'high') return;                               // dort regelt allein der Wuselfaktor
  if (cfg.quality !== 'auto' || performance.now() < autoFrom) return;                    // feste Stufe wird nie veraendert
  emaMs = emaMs * .93 + raw * 1000 * .07; emaN++;
  if (emaN >= 90 && emaMs > (fx.weak ? 85 : 45)) {
    emaN = 0; emaMs = 16; noUp = true;
    fx.scale = 1;
    if (fx.degrade()) return;
    if (autoLevel >= 2) return; autoLevel++;                                 // niedrigste Stufe: erst ohne Schatten, dann mit weniger Pixeln
    if (autoLevel === 1) { fx.shadowsOff = true; fx.applyShadows(); } else fx.setScale(.9);
  } else if (emaN >= 300 && emaMs < 10 && !noUp && fx.level !== 'max') { emaN = 0; emaMs = 16; fx.upgrade(); }    // sehr flott: von selbst eine Stufe hoeher
}
/* Licht, Himmel und Kamerareichweite der Raumstation einrichten */
function applySetting() {
  if (!space) { space = createSpace({ renderer, scene, camera, sun, hemi, ambient: amb, cfg }); fx.space = space; }
  space.set(true);
  fx.spaceChanged();
  camera.near = .7; camera.far = 9500; camera.updateProjectionMatrix();
  document.body.classList.add('c3-station');
  const h = $q('#c3fhint'); if (h) h.textContent = 'Rechtsklick oder Esc: zurück zur Station';
}
function applyQuality() {
  if (!fx) return; emaN = 0; emaMs = 16; autoLevel = 0; fx.shadowsOff = false; fx.scale = 1; govReset();
  fx.setLevel(cfg.quality === 'auto' ? (fx.autoStart || 'high') : cfg.quality, 'user'); resize();
}
let sun, hemi, amb, fx, vr;
let repaint = 0;                                          // so viele Bilder auch dann noch zeichnen, wenn die Seite ruht (neu gebaut, neue Groesse)
function frame(ts, xr) {
  if (!xr && vr && vr.on) { kino.leaveView(); konf.leaveView(); holo.sync(); return; } if (!xr) raf = requestAnimationFrame(frame); if (!active || !city || window.__lkEgg) { kino.leaveView(); konf.leaveView(); holo.sync(); return; }
  if (!xr && kino.hold()) {                                   // Film laeuft: die Szene steht, gezeichnet wird nur nach Aenderungen (und alle 5 s)
    lastT = ts / 1000; drawn = false; GOV.from = 0; stepCamera(0); kino.update(ts); if (kino.takeRender()) fx.render(0); return;
  }
  if (!xr && holo.frozen()) { lastT = ts / 1000; stepCamera(0); holo.update(ts); return; }      // Leinwand gross: die Stadt wird nicht gerechnet
  if (!xr && !warming && window.lkResting && window.lkResting() && !(conf.st && conf.st.active) && !(kino && (kino.busy() || kino.seated())) && !(konf && (konf.busy() || konf.seated())) && !(rb && rb.busy())) {      // ruht (app.js): das letzte Bild bleibt stehen
    if (!repaint) { lastT = ts / 1000; GOV.from = 0; drawn = false; return; }
    repaint--; kick();
  }
  const t = ts / 1000, raw = t - lastT || .016, dt = Math.min(.25, raw); lastT = t; autoQuality(raw);
  const still = !xr && isStill(), adt = still ? 0 : dt; clock += adt;
  const PF = window.__prof ? (window.__pf ||= {}) : null, T = PF ? (k, t0) => { PF[k] = (PF[k] || 0) + performance.now() - t0; } : null, t00 = PF ? performance.now() : 0;
  if (xr) vr.step(dt); else stepCamera(dt, Math.min(1, raw)); stepFx(still ? 1e4 : dt); stepLanes(adt); stepWork(adt); PF && T('a_steps', t00);
  const tw = PF ? performance.now() : 0; city.world.forEach(w => w && w.update && w.update(clock, adt)); PF && T('b_world', tw); const tn = PF ? performance.now() : 0;
  Object.values(city.nodes).forEach(o => {
    o.ctx.anims.forEach(a => a(clock, adt, o.rt)); o.flash = still ? 0 : Math.max(0, o.flash - dt * 1.6);
    const lv = o.rt.level, base = lv * (1 + o.flash * 1.4) * (o.rt.busy ? 1 + .12 * Math.sin(clock * 5) : 1);
    const lk = .3 + .7 * SKY.lamp; o.ctx.lights.forEach(l => l.m.emissiveIntensity = l.base * base * lk);
    if (o.beacon.visible) { o.beacon.position.y = o.h + 4 + Math.sin(clock * 3) * .5; o.beacon.scale.setScalar(1 + .25 * Math.sin(clock * 6)); }
  });
  PF && T('c_nodes', tn);
  Object.values(city.comps).forEach(c => { const pulse = c.state === 'down' ? .6 + .4 * Math.sin(clock * 6) : 1; c.lamp.material.emissiveIntensity = (c.state === 'idle' ? .5 : 2.4) * pulse; });
  Object.values(city.figs).forEach(f => {
    const p = f.pos, tg = f.target; if (!p || !tg) return; if (f.road && !still) { stepTravel(f, dt); if (f.ride) { animateShuttle(f.ride, clock + f.ph); } return; } f.road = null; alight(f); if (still) { p[0] = tg[0]; p[1] = tg[1]; } const dx = tg[0] - p[0], dz = tg[1] - p[1], dd = Math.hypot(dx, dz);
    if (dd > .05) { const st = Math.min(dd, dt * (10 + dd * .7)); p[0] += dx / dd * st; p[1] += dz / dd * st; f.moving = true; f.g.rotation.y = Math.atan2(dx, dz); } else f.moving = false;
    const wait = f.j.state === 'wait', b = wait ? 0 : Math.abs(Math.sin(clock * (f.moving ? 9 : 3) + f.ph)) * (f.moving ? .5 : .22);
    f.g.position.set(p[0], .5 + (st && f.luft || 0) + (f.boss ? b : b * .35), p[1]); if (f.boss || st) f.body.rotation.y += adt * (f.boss ? 1.4 : wait ? 0 : .8);
  });
  if (hooks.size) { hooks.forEach(h => h(Math.min(.1, raw))); if (cfg.cam === 'rts') placeCamera(0); }
  const sc = city.sel; if (sc) { const fg = sc.fig; if (fg) { sc.x = fg.g.position.x; sc.z = fg.g.position.z; city.selRing.position.set(sc.x, .7, sc.z); city.selBeam.position.x = sc.x; city.selBeam.position.z = sc.z; } city.selRing.material.opacity = .65 + .3 * Math.sin(clock * 4); city.selRing.rotation.z += adt; city.selBeam.material.opacity = .26 + .1 * Math.sin(clock * 3); }
  city.wusel.update(dt, ts);
  if (!xr) { kino.update(ts); konf.update(ts); }
  drawn = xr || needDraw(ts); if (drawn) drawAt = ts;
  const tb = PF ? performance.now() : 0; if (drawn) { city.batch.update(); city.cull.update(); } PF && T('h_batch', tb);
  if (xr) { fx.update(dt, clock, true); renderer.render(scene, camera); return; }
  if (!xr) kino.update(ts);
  holo.update(ts);
  if (warming) return;                                        // warm() zeichnet selbst, hinter der Ladeanzeige
  if (holo.over() || kino.seated() || konf.seated()) setHover(null);
  else if ((cfg.cam === 'free' && locked) || (pad && pad.active())) { if (!mouse.hoverAt || ts - mouse.hoverAt > 90) { mouse.hoverAt = ts; setHover(pickAt(0, 0, true)); } }
  else if (mouse.inside && !mouse.dragging && (!mouse.hoverAt || ts - mouse.hoverAt > 70)) { mouse.hoverAt = ts; setHover(pickAt(mouse.x, mouse.y)); }
  if (hover) { const tip = $q('#c3tip'); if (locked || (pad && pad.active())) { tip.style.left = innerWidth / 2 + 28 + 'px'; tip.style.top = innerHeight / 2 + 18 + 'px'; } else { tip.style.left = Math.min(innerWidth - 400, mouse.x + 22) + 'px'; tip.style.top = Math.min(innerHeight - 200, mouse.y + 18) + 'px'; } }
  if (!drawn) return;
  const t1 = PF ? performance.now() : 0; fx.update(adt, clock, cfg.cam === 'free'); PF && T('d_fxupd', t1); const t2 = PF ? performance.now() : 0; if (!holo.calm()) fx.render(dt); PF && T('e_render', t2); if (kino.seated() || konf.seated()) return; const t3 = PF ? performance.now() : 0; updateLabels(); PF && T('f_labels', t3);
  const t4 = PF ? performance.now() : 0; if (still || !frame.m || ts - frame.m > 120) { frame.m = ts; drawMap(); } PF && T('g_map', t4); if (PF) PF.n = (PF.n || 0) + 1;
}
function resize() { if (!renderer) return; const c = $q('#c3'), w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight; fx.resize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); repaint = 2; if (kino) kino.invalidate(); }

/* ================================================================== Start / Verknuepfung mit der 2D-Oberflaeche */
function init() {
  ensureDom();
  const cv = canvasEl();
  renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: !isWeakGpu(), powerPreference: 'high-performance' });
  renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(cfg.fov, 1.6, .3, 2400); root = new THREE.Group(); scene.add(root);
  hemi = new THREE.HemisphereLight(0x8aa4ff, 0x0a0f1c, .85); scene.add(hemi); amb = new THREE.AmbientLight(0x6f86c8, .35); scene.add(amb);
  sun = new THREE.DirectionalLight(0xb8ccff, 1.25); sun.position.set(-120, 220, -60); sun.target.position.set(220, 0, 100); scene.add(sun, sun.target);
  sun.castShadow = true; const sc = sun.shadow.camera; sc.left = -300; sc.right = 300; sc.top = 200; sc.bottom = -200; sc.near = 10; sc.far = 900; sun.shadow.bias = -.0004; sun.shadow.normalBias = .35; sun.shadow.radius = 2;
  fx = createFx({ renderer, scene, camera, sun, hemi, ambient: amb, cfg, onChange: () => syncHud() });
  const c0 = $q('#c3'); fx.resize(c0.clientWidth || innerWidth, c0.clientHeight || innerHeight);
  applyQuality();
  vr = createVR({ renderer, scene, camera, getCity: () => city, doSelect, setHover, labelOf: id => nlabel(id),
    pickRay: (o, d) => { if (!city) return null; const rc = new THREE.Raycaster(o, d, 0, 900), hit = rc.intersectObjects(city.pick, false)[0]; return hit ? hit.object.userData.pick : null; },
    tipText: () => { if (!hover || !city) return null; const tip = $q('#c3tip'); let x = 0, z = 0, y = 8; if (hover.type === 'node') { const o = city.nodes[hover.id]; x = o.x; z = o.z; y = o.h; } else if (hover.type === 'comp') { const o = city.comps[hover.id]; x = o.x; z = o.z; y = o.top; } else if (hover.type === 'job') { const f = Object.values(city.figs).find(q => q.j.id === hover.id); if (f) { x = f.g.position.x; z = f.g.position.z; } }
      return { text: [...tip.children].map(e => e.textContent.trim()).join('\n'), x, y, z }; },
    loop: (ts, fr) => frame(ts, true),
    state: { start: () => { const [x0, z0, x1, z1] = city ? city.bounds : [0, 0, 440, 240]; return { x: (x0 + x1) / 2, y: 0, z: z1 + 30, scale: 16, yaw: 0 }; }, end: () => { lastT = performance.now() / 1000; if (!raf && active) raf = requestAnimationFrame(frame); } } });
  vr.check().then(ok => { const b = $q('#c3vr'); if (b) b.hidden = !ok; });
  ['pointerdown', 'wheel', 'keydown'].forEach(ev => addEventListener(ev, () => { lastInput = performance.now(); }, true));
  holo = createHolo({ camera: () => camera, cam: () => cfg.cam, active: () => active && !(kino && kino.seated()) && !(konf && konf.seated()), locked: () => locked, vr: () => !!(vr && vr.on),
    depth: () => cfg.cam === 'free' ? 18 : clamp(rts.dist * .4, 20, 120),
    settled: () => !sprung.flying() && !(kino && kino.returning()) && !(konf && konf.returning()) && !(rb && rb.flying()) && (cfg.cam === 'free' ? !flight : Math.abs(rts.dist - goal.dist) < 3 && Math.abs(rts.tx - goal.tx) < 2 && Math.abs(rts.tz - goal.tz) < 2 && Math.abs(rts.ty - goal.ty) < 1 && Math.abs(rts.yaw - goal.yaw) < .03 && Math.abs(rts.pitch - goal.pitch) < .03),
    flying: () => cfg.cam === 'free' && !!flight,
    deselect: () => doSelect(null), clearHover: () => setHover(null), dropKeys, kick: () => kick(), covered: () => workspace.isOpen() || consent.isOpen(),
    relock: () => { if (rb && rb.active()) return; if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); lockMouse(); clearTimeout(holo.rt); holo.rt = setTimeout(() => { if (active && cfg.cam === 'free' && !locked && !holo.focusing()) lockMouse(); }, 1300); } });      // direkt nach Esc sperrt der Browser das Einfangen kurz
  kino = createKino({ camera: () => camera, cfg, active: () => active && !!st, vr: () => !!(vr && vr.on), still: () => isStill(), kick, dropKeys, clearHover: () => setHover(null),
    flyTo: s => flyToStation(s), glide: s => { glide(s); holo.again(); }, relabel: () => applyState(),
    prepare: () => { if (document.pointerLockElement) document.exitPointerLock(); conf.stand(); dropKeys(); mouse.dragging = null; flight = null; doSelect(null); setHover(null); holo.sync(); } });
  konf = createKonf({ camera: () => camera, cfg, active: () => active && !!st, vr: () => !!(vr && vr.on), kick, relabel: () => applyState(), portal: () => city && city.portal && city.portal.position,
    prepare: () => { if (document.pointerLockElement) document.exitPointerLock(); kino.stand(); holo.untype(); dropKeys(); mouse.dragging = null; flight = null; doSelect(null); setHover(null); holo.sync(); } });
  applySetting();
  sprung.attach(jumpHost);
  rb = createRundblick({ canvas: cv, camera: () => camera, city: () => city, st: () => st, label: id => nlabel(id), esc, kick: () => kick(), view: () => ({ ...jumpView() }), apply: v => jumpHost.apply(v),
    holding: () => !!holo && holo.any(), covered: () => workspace.isOpen() || consent.isOpen(),
    blocked: () => !st || !!(vr && vr.on) || !!conf.tourGuide() || (kino && kino.seated()) || (konf && konf.seated()),
    prepare: () => { if (document.pointerLockElement) document.exitPointerLock(); sprung.cancel(); flight = null; doSelect(null); setHover(null); dropKeys(); mouse.dragging = null; } });      // eine offene Seite geht zu, sonst stuende die Drehung
  bindInput(); bindHud(); new ResizeObserver(resize).observe($q('#c3')); window.addEventListener('resize', resize);
  ready = true; syncHud();
}

function wrapGlobals() {
  if (wrapGlobals.done) return; wrapGlobals.done = true;
  const _select = select; select = sel => { _select(sel); if (active) { holo.onSelect(sel, internalPick); syncSelection(); if (!internalPick && !holo.clicking() && !(kino && kino.holdCam()) && sel && city && city.sel) setTimeout(focusSelection, 0); } };
  const _onTick = onTick; onTick = t => { _onTick(t); if (active) { rebuildIfNeeded(); applyState(); syncLanes(); syncFigures(); syncSelection(); } };
  const _emit = emit; emit = (ids, h, o) => { _emit(ids, h, o); if (active) emit3d(ids, h, o); };
  const _onEvent = onEvent; onEvent = e => { _onEvent(e); if (e && e.type !== 'ping') kicks = Math.max(kicks, 3); if (active && st && e && e.type === 'evt') claudeTraffic(e); if (active && e && e.type === 'evt' && (e.kind === 'tool' || e.kind === 'spawn' || e.kind === 'msg') && !(e.targets || []).filter(t => S.N[t]).length) flash3d(S.home); };
  const _applyMode = applyMode; applyMode = function () { _applyMode.apply(this, arguments); if (active) { rebuildIfNeeded(); } };
}
function rebuildIfNeeded() {
  if (!S.topo || !ready) return;
  const key = buildKey();
  if (!city || key !== built) { const intro = !didOverview; document.querySelectorAll('#c3lbl .c3l').forEach(e => e.remove()); buildCity(); overviewOnce(); warm(intro); }
}
let didOverview = false;
function overviewOnce() { if (didOverview || !city) return; didOverview = true; overview(); Object.assign(rts, goal); rts.dist = goal.dist * 1.8; rts.yaw = goal.yaw - .9; rts.pitch = .45; placeCamera(0); standortZurueck(); }
/* Nach einem Neuladen (neue Seitenversion) steht man wieder, wo man war */
const STANDORT = 'lk.3d.standort';
let standort = null, wiedergekehrt = false;                  // gemerkter Standort dieser Seite; wer zurueckkehrt, braucht keinen Anflug
try { standort = JSON.parse(sessionStorage.getItem(STANDORT)); sessionStorage.removeItem(STANDORT); } catch (e) { }
addEventListener('pagehide', () => { if (!active || !city) return; try { sessionStorage.setItem(STANDORT, JSON.stringify({ t: Date.now(), cam: cfg.cam, goal, free })); } catch (e) { } });
function standortZurueck() {
  const o = standort; standort = null;
  if (!o || Date.now() - o.t > 60000 || o.cam !== cfg.cam) return;
  Object.assign(goal, o.goal); Object.assign(rts, o.goal); Object.assign(free, o.free); flight = null; wiedergekehrt = true; placeCamera(0);
}

export function enter() {
  if (active) return;
  if (!ready) { try { init(); } catch (e) { console.error(e); uncover(); document.body.classList.remove('v3d'); alert('3D-Ansicht nicht möglich: ' + e.message); return false; } }
  wrapGlobals(); active = true; autoFrom = performance.now() + 15000; lastT = performance.now() / 1000; const c = $q('#c3'); c.hidden = false;
  const tk = $q('#ticker'); if (tk && tk.parentElement !== c) { c.appendChild(tk); }
  document.body.classList.add('v3d'); document.body.classList.toggle('v3d-fs', isFs());
  resize(); rebuildIfNeeded(); if (warmed !== city && !warming) warm(false); overviewOnce(); syncHud(); showHint(); if (cfg.cam === 'free') lockMouse(); if (!raf) raf = requestAnimationFrame(frame); return true;
}
export function leave() {
  if (!active) return; if (rb) rb.abort(); stopWarm(); kino.leaveView(); active = false; if (document.pointerLockElement) document.exitPointerLock(); cancelAnimationFrame(raf); raf = 0;
  $q('#c3').hidden = true; const tk = $q('#ticker'); if (tk && tk.parentElement !== world) world.appendChild(tk);
  document.body.classList.remove('v3d', 'v3d-fs'); holo.sync(); setHover(null); layout(); fit();
}
export const isActive = () => active;

window.lk3d = null;
/* Die Verlaufsliste (unten rechts) weicht allem, was sich darueberschiebt: Inhaltsseite, Webseiten, Meldungen, Einstellungen */
const FEED_OVER = '#panel:not(.closed),#c3holo .c3h,#alerts:not(.closed),#banner:not([hidden]),.banner3d,#c3set:not([hidden]),#c3kino-pick:not([hidden]),#c3kino-bar:not([hidden])';
setInterval(() => {
  const t = document.querySelector('body.v3d #c3 #ticker'); if (!t) return;
  const a = t.getBoundingClientRect();
  t.classList.toggle('c3-covered', a.width > 0 && [...document.querySelectorAll(FEED_OVER)].some(e => {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const b = e.getBoundingClientRect(); return b.width > 0 && b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top;
  }));
}, 200);

export const dbg = { get warming() { return warming; }, get loaded() { return !!city && warmed === city && !warming; }, skipWarm() { stopWarm(); warmed = city; }, kick: () => kick(), trace: traceHost, rearm() { didOverview = false; }, get rundblick() { return rb; }, applyQuality, flyToStation, get st() { return st; }, doSelect, focusSelection, GOV, get fx() { return fx; }, SKY, rts, goal, free, cfg, setCam, overview, focusOn, setHover, get city() { return city; }, get camera() { return camera; }, get renderer() { return renderer; }, get holo() { return holo; }, get kino() { return kino; }, pickAt, sync() { syncLanes(); syncFigures(); },
  replay() { Object.values(city.figs).forEach(f => startTravel(f, st && f.station === st.stations[0] ? '#claude' : f.node)); } };   // Weg der Auftraege noch einmal zeigen

window.lk3d = dbg;
