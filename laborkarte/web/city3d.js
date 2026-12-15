/* Laborkarte – 3D-Stadtansicht. Jeder Rechner/Dienst ist ein Gebaeude, jedes Bauteil ein kleines Haus davor, jede Leitung eine Strasse,
   jeder Helfer eine Figur. Gesteuert wie ein Strategiespiel (Karte) oder im freien Flug wie der Zuschauermodus in Counter-Strike.
   Laeuft offline (three.js liegt in vendor/). Alle Daten und Klick-Optionen kommen aus der 2D-Oberflaeche (app.js/agents.js/simple.js). */
import * as THREE from './vendor/three.module.min.js';

const SC = 1 / 6;                                   // 2D-Punkte -> Welteinheiten
const LS = 'lk.3d';
const DEF = { sens: 1, speed: 1, fov: 62, invertY: false, edge: true, shadows: true, labels: true, spin: true, cam: 'rts' };
const cfg = Object.assign({}, DEF, (() => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } })());
const saveCfg = () => localStorage.setItem(LS, JSON.stringify(cfg));
const $q = s => document.querySelector(s);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const V3 = THREE.Vector3, Col = THREE.Color;
const ST_COL = { on: 0x34d399, warn: 0xfbbf24, down: 0xf43f5e, off: 0x64748b, unknown: 0x94a3b8 };
const ST_LEVEL = { on: 1, warn: .9, down: .45, off: .05, unknown: .3 };
const CP_COL = { up: 0x34d399, down: 0xf43f5e, idle: 0x475569, unknown: 0x94a3b8 };
const GROUP_COLS = [0x38bdf8, 0xa78bfa, 0xf59e0b, 0x34d399, 0xf472b6, 0xfb7185, 0x2dd4bf, 0x93c5fd];
const WARM = new Col(0xffe2a8);

let renderer, scene, camera, root, active = false, ready = false, raf = 0, lastT = 0, clock = 0;
let city = null, built = '', hover = null, locked = false;
const keys = {}; const mouse = { x: 0, y: 0, inside: false, dragging: null, moved: 0 };
const rts = { tx: 200, ty: 0, tz: 100, yaw: 0, pitch: 0.95, dist: 230 }, goal = Object.assign({}, rts);
const free = { x: 200, y: 60, z: 200, yaw: 0, pitch: -0.4, speedMul: 1 };
let flight = null, lastInput = 0;

/* ================================================================== Hilfen */
const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = seed => { let r = seed >>> 0; return () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296; };
const mixHex = (a, b, k) => new Col(a).lerp(new Col(b), k);
const nodeXZ = id => { const n = S.N[id], p = (S.simple && n.spos) || n.pos; return [p[0] * SC, p[1] * SC]; };
const zoneRect = z => { const r = (S.simple && z.srect) || z.rect; return [r[0] * SC, r[1] * SC, r[2] * SC, r[3] * SC]; };
const std = (color, o) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: .62, metalness: .22 }, o));

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const TEX = {};
function winBase(lit) {
  const k = lit ? 'lit' : 'wall';
  return TEX[k] ||= (() => {
    const t = canvasTex(128, 128, (g, w, h) => {
      const r = rng(lit ? 7 : 3); g.fillStyle = lit ? '#000' : '#1b2640'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const x = i * 32 + 6, y = j * 32 + 8;
        if (lit) { if (r() < .62) { g.fillStyle = r() < .2 ? '#ffd9a0' : '#fff'; g.fillRect(x, y, 20, 15); } } else { g.fillStyle = '#0a1120'; g.fillRect(x, y, 20, 15); }
      }
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  })();
}
function winTex(lit, rx, ry) { const t = winBase(lit).clone(); t.needsUpdate = true; t.repeat.set(rx, ry); return t; }
function glowTex() {
  return TEX.glow ||= canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
}
function textTex(text, color, px = 110, wpx = 1400) {
  return canvasTex(wpx, px * 1.5, (g, w, h) => { g.font = `700 ${px}px system-ui,sans-serif`; g.textBaseline = 'middle'; g.fillStyle = color; g.globalAlpha = .9; g.fillText(text, 10, h / 2); });
}

/* ================================================================== Gebaeude */
function newCtx(n) { return { n, col: new Col(n.color || '#6b7a99'), g: new THREE.Group(), lights: [], anims: [], w: 12, d: 12, h: 10 }; }
function addMesh(ctx, geo, mat, x, y, z, cast = true) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; ctx.g.add(m); return m; }
const box = (ctx, w, h, d, x, y, z, mat, cast) => addMesh(ctx, new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z, cast);
const cyl = (ctx, rt, rb, h, x, y, z, mat, seg = 28) => addMesh(ctx, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y + h / 2, z);
const sph = (ctx, r, x, y, z, mat, seg = 20) => addMesh(ctx, new THREE.SphereGeometry(r, seg, seg * .7), mat, x, y, z);
function glow(ctx, color, k = 1.4) { const m = new THREE.MeshStandardMaterial({ color: 0x050810, emissive: color, emissiveIntensity: k, roughness: .9 }); ctx.lights.push({ m, base: k }); return m; }
function facade(ctx, w, h, d, tint = .45) {
  const wall = new Col(0xffffff).lerp(ctx.col, tint).multiplyScalar(.92), em = ctx.col.clone().lerp(WARM, .55);
  const side = (rx, ry) => { const m = new THREE.MeshStandardMaterial({ color: wall, map: winTex(false, rx, ry), emissive: em, emissiveMap: winTex(true, rx, ry), emissiveIntensity: 1, roughness: .7, metalness: .15 }); ctx.lights.push({ m, base: 1 }); return m; };
  const rx = Math.max(1, Math.round(d / 4)), rz = Math.max(1, Math.round(w / 4)), ry = Math.max(1, Math.round(h / 4));
  const roof = std(ctx.col.clone().multiplyScalar(.45), { roughness: .85 });
  return [side(rx, ry), side(rx, ry), roof, roof, side(rz, ry), side(rz, ry)];
}
function block(ctx, w, h, d, x = 0, y = 0, z = 0, tint) { return addMesh(ctx, new THREE.BoxGeometry(w, h, d), facade(ctx, w, h, d, tint), x, y + h / 2, z); }
function pyramidRoof(ctx, w, d, h, x, y, z, mat) { const m = addMesh(ctx, new THREE.CylinderGeometry(0, 1, h, 4, 1), mat, x, y + h / 2, z); m.rotation.y = Math.PI / 4; m.scale.set(w / 1.414, 1, d / 1.414); return m; }
function gableRoof(ctx, w, d, h, x, y, z, mat) {      // Satteldach: Giebel zeigt nach vorn (+z), First laeuft in z-Richtung
  const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, h); sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }); geo.translate(0, 0, -d / 2);
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; ctx.g.add(m); return m;
}
function ringOf(ctx, r, tube, x, y, z, mat) { const m = addMesh(ctx, new THREE.TorusGeometry(r, tube, 8, 48), mat, x, y, z); m.rotation.x = Math.PI / 2; return m; }
function fan(ctx, r, x, y, z, mat, faceZ = true) {
  const g = new THREE.Group(); g.position.set(x, y, z); ctx.g.add(g);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, .4, 24), std(0x0b1020)); disc.rotation.x = Math.PI / 2; g.add(disc);
  const rotor = new THREE.Group(); rotor.position.z = .3; g.add(rotor);
  for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(r * .85, r * .28, .15), mat); b.position.set(Math.cos(i * 1.2566) * r * .45, Math.sin(i * 1.2566) * r * .45, 0); b.rotation.z = i * 1.2566 + .3; rotor.add(b); }
  if (!faceZ) g.rotation.x = -Math.PI / 2;
  return rotor;
}

const BUILD = {
  laptop(ctx) {                                         // Notebook = Hauptquartier (Claude Code wohnt auf dem Dach)
    const c = ctx.col, trim = glow(ctx, c, 1.6);
    block(ctx, 24, 8, 14); block(ctx, 14, 7, 9, -3.5, 8, 0); box(ctx, 24.6, .5, 14.6, 0, 8, 0, trim, false);
    box(ctx, 14.6, .5, 9.6, -3.5, 15, 0, trim, false);
    ringOf(ctx, 4.5, .22, -15, .65, 10, glow(ctx, 0xa78bfa, 1.8)); ringOf(ctx, 2.2, .15, -15, .65, 10, glow(ctx, 0xa78bfa, 1.2));
    const Y0 = 26, core = addMesh(ctx, new THREE.OctahedronGeometry(3.4), glow(ctx, 0xa78bfa, 2.6), -3.5, Y0, 0), inner = addMesh(ctx, new THREE.OctahedronGeometry(1.6), glow(ctx, 0xf1ecff, 3), -3.5, Y0, 0, false);
    const halo = ringOf(ctx, 6.5, .13, -3.5, Y0, 0, glow(ctx, 0xc4b5fd, 1.6)), halo2 = ringOf(ctx, 9, .1, -3.5, Y0, 0, glow(ctx, 0xa78bfa, 1.2));
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xa78bfa, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .55 })); aura.scale.setScalar(26); aura.position.set(-3.5, Y0, 0); ctx.g.add(aura);
    const beam = addMesh(ctx, new THREE.CylinderGeometry(.15, .15, 9, 8), glow(ctx, 0xa78bfa, 1.6), -3.5, 19.6, 0, false);
    const cv = document.createElement('canvas'); cv.width = 640; cv.height = 90; const tx = new THREE.CanvasTexture(cv), tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false })); tag.scale.set(26, 3.65, 1); tag.position.set(-3.5, Y0 + 7, 0); ctx.g.add(tag); let shown = '';
    ctx.anims.push((t, dt, rt) => {
      const run = !!rt.claudeRun, sp = run ? 1.9 : .7; core.rotation.y += dt * sp; inner.rotation.y -= dt * sp * 1.6; core.position.y = Y0 + Math.sin(t * 1.6) * .5;
      halo.rotation.z += dt * (run ? .9 : .4); halo.rotation.x = Math.PI / 2 + Math.sin(t * .8) * .35; halo2.rotation.z -= dt * (run ? .7 : .3); halo2.rotation.x = Math.PI / 2 + Math.cos(t * .6) * .5;
      aura.material.opacity = run ? .6 + Math.sin(t * 5) * .15 : .35;
      const txt = run ? `Claude arbeitet · ${rt.claudeRun} ${rt.claudeRun === 1 ? 'Auftrag' : 'Aufträge'}` : 'Claude ruht'; if (txt !== shown) { shown = txt; const g = cv.getContext('2d'); g.clearRect(0, 0, 640, 90); g.fillStyle = 'rgba(10,14,28,.82)'; g.strokeStyle = 'rgba(167,139,250,.8)'; g.lineWidth = 3; g.beginPath(); g.roundRect(4, 6, 632, 78, 36); g.fill(); g.stroke(); g.font = '700 42px system-ui,sans-serif'; g.fillStyle = '#f1ecff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 320, 47); tx.needsUpdate = true; }
    });
    ctx.w = 24; ctx.d = 14; ctx.h = 24; ctx.plaza = [-15, 10]; ctx.claude = true;
  },
  gpu(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.8);
    block(ctx, 13, 26, 13, 0, 0, 0, .35); box(ctx, 13.6, .5, 13.6, 0, 26, 0, trim, false);
    const rotors = []; const bm = glow(ctx, c, 1.2);
    for (let i = 0; i < 3; i++) { rotors.push(fan(ctx, 3.3, 0, 6 + i * 7.6, 6.7, bm)); box(ctx, 6.6, .3, .3, 0, 6 + i * 7.6 - 3.7, 6.8, trim, false); }
    box(ctx, .5, 22, .5, -6.8, 2, 6.8, trim, false); box(ctx, .5, 22, .5, 6.8, 2, 6.8, trim, false);
    ctx.anims.push((t, dt, rt) => { const sp = .3 + (rt.gpu || 0) / 100 * 14 + (rt.busy ? 4 : 0); rotors.forEach(r => r.rotation.z += dt * sp * (rt.level > .5 ? 1 : 0)); });
    ctx.w = 13; ctx.d = 13; ctx.h = 27;
  },
  server(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7);
    block(ctx, 28, 9, 13, 0, 0, 0, .4); box(ctx, 28.6, .5, 13.6, 0, 9, 0, trim, false);
    const leds = []; const r = rng(11);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) { const m = glow(ctx, r() < .3 ? 0xfbbf24 : c, 1.6); leds.push(m); box(ctx, 1.9, .5, .15, -10.5 + i * 2.6, 2.6 + j * 2.5, 6.6, m, false); }
    cyl(ctx, 1.1, 1.3, 5, -9, 9.5, -2, std(0x3a4a66)); cyl(ctx, 1.1, 1.3, 5, -4, 9.5, -2, std(0x3a4a66)); box(ctx, 5, 1.6, 5, 8, 9.5, -1, std(0x2a3550));
    const f = fan(ctx, 1.8, 8, 11.3, -1, glow(ctx, c, 1), false);
    ctx.anims.push((t, dt, rt) => { f.rotation.z += dt * (rt.level > .5 ? 6 : 0); });
    ctx.w = 28; ctx.d = 13; ctx.h = 15;
  },
  mini(ctx) {
    const trim = glow(ctx, ctx.col, 1.7);
    block(ctx, 10, 7, 10, 0, 0, 0, .45); box(ctx, 10.5, .45, 10.5, 0, 7, 0, trim, false);
    box(ctx, 4, 2, 4, 2, 7.4, 2, std(0x3a4a66)); const f = fan(ctx, 1.4, 2, 9.5, 2, glow(ctx, ctx.col, 1), false);
    box(ctx, 3, 4, .3, 0, 0, 5.1, glow(ctx, 0xffd9a0, 1.2), false);
    ctx.anims.push((t, dt, rt) => { f.rotation.z += dt * (rt.level > .5 ? 7 : 0); });
    ctx.w = 10; ctx.d = 10; ctx.h = 11;
  },
  printer(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7), glass = new THREE.MeshStandardMaterial({ color: 0x9ec5ff, transparent: true, opacity: .18, roughness: .1, metalness: .3, depthWrite: false });
    box(ctx, 15, 2.2, 12, 0, 0, 0, std(0x2a3550)); block(ctx, 15, 1, 12, 0, 2.2, 0, .3);
    box(ctx, 14.6, 8, 11.6, 0, 3.2, 0, glass, false);
    for (const [x, z] of [[-7.3, -5.8], [7.3, -5.8], [-7.3, 5.8], [7.3, 5.8]]) box(ctx, .5, 8.4, .5, x, 3.2, z, trim, false);
    box(ctx, 15.4, .6, 12.4, 0, 11.4, 0, trim, false);
    box(ctx, 9, .35, 9, 0, 3.3, 0, std(0x111827));
    const obj = box(ctx, 3.4, 1, 3.4, 0, 3.65, 0, glow(ctx, c, 1.4), false);
    const bar = box(ctx, 12, .35, .35, 0, 8, 0, std(0x9aa8c4)); const head = box(ctx, 1.6, 1.4, 1.6, 0, 6.8, 0, glow(ctx, 0xffffff, 1.2), false);
    ctx.anims.push((t, dt, rt) => {
      const p = rt.printer, run = p && p.gcode_state === 'RUNNING' && rt.level > .5, pc = run ? clamp((p.percent || 0) / 100, .05, 1) : .25;
      obj.scale.y = Math.max(.3, pc * 4); obj.position.y = 3.3 + obj.scale.y * .5;
      const y = 3.65 + obj.scale.y + .6; bar.position.y = y; head.position.y = y - .7;
      if (run) { head.position.x = Math.sin(t * 2.3) * 4; head.position.z = Math.cos(t * 1.7) * 3; bar.position.z = head.position.z; } else { head.position.x = lerp(head.position.x, 0, dt * 3); head.position.z = lerp(head.position.z, 0, dt * 3); bar.position.z = head.position.z; }
    });
    ctx.w = 15; ctx.d = 12; ctx.h = 12;
  },
  board(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7);
    box(ctx, 16, 1, 10, 0, 0, 0, std(0x1b4d3a, { roughness: .5 })); box(ctx, 16.4, .35, 10.4, 0, 0, 0, trim, false);
    const r = rng(5); for (let i = 0; i < 7; i++) box(ctx, 1.4 + r() * 2.4, .7 + r() * .8, 1.4 + r() * 2, -6 + i * 2 + r(), 1, -2.5 + r() * 5, std(0x161d2e));
    box(ctx, 5, .9, 3.4, 4, 1, 0, std(0x9aa8c4)); for (let i = 0; i < 12; i++) box(ctx, .25, .3, .8, -7 + i * 1.28, 1, 4.6, std(0xd4af37), false);
    const led = box(ctx, .8, .5, .8, 7, 1, -4, glow(ctx, 0x34d399, 2), false);
    ctx.anims.push((t, dt, rt) => { led.visible = rt.level > .3 && Math.sin(t * 5) > -.2; });
    ctx.w = 16; ctx.d = 10; ctx.h = 4;
  },
  router(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7);
    block(ctx, 7, 4.5, 7, 0, 0, 0, .35); box(ctx, 7.4, .4, 7.4, 0, 4.5, 0, trim, false);
    cyl(ctx, .22, .5, 20, 0, 4.9, 0, std(0x8a9bb8)); sph(ctx, .7, 0, 25.2, 0, glow(ctx, 0xff6b6b, 2));
    const rings = [0, 1, 2].map(i => { const m = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .5, depthWrite: false, side: THREE.DoubleSide }); const r = addMesh(ctx, new THREE.TorusGeometry(1, .06, 6, 40), m, 0, 22, 0, false); r.rotation.x = Math.PI / 2; return r; });
    ctx.anims.push((t, dt, rt) => rings.forEach((r, i) => { const k = ((t * .6 + i / 3) % 1); r.scale.setScalar(1 + k * 8); r.material.opacity = rt.level > .3 ? (1 - k) * .55 : 0; }));
    ctx.w = 7; ctx.d = 7; ctx.h = 26;
  },
  globe(ctx) {
    const c = ctx.col, em = glow(ctx, c, 1.1);
    cyl(ctx, 2.6, 3.4, 2, 0, 0, 0, std(0x2a3550)); const g = new THREE.Group(); g.position.y = 9; ctx.g.add(g);
    const core = new THREE.Mesh(new THREE.SphereGeometry(5.2, 28, 20), std(0x14325e, { roughness: .4, metalness: .1, emissive: 0x0b2a55, emissiveIntensity: .8 })); core.castShadow = true; g.add(core);
    const wire = new THREE.Mesh(new THREE.SphereGeometry(5.35, 18, 12), new THREE.MeshBasicMaterial({ color: c, wireframe: true, transparent: true, opacity: .55 })); g.add(wire);
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(7.4, .1, 6, 60), em); orbit.rotation.x = 1.15; g.add(orbit);
    ctx.anims.push((t, dt) => { g.rotation.y += dt * .35; orbit.rotation.z += dt * .5; });
    ctx.w = 11; ctx.d = 11; ctx.h = 16;
  },
  cloud(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7), wm = std(0xfff3dc, { roughness: .8, metalness: 0, emissive: 0x6b4a10, emissiveIntensity: .5 });
    cyl(ctx, 1.3, 1.8, 8, 0, 0, 0, std(0x2a3550));
    const g = new THREE.Group(); g.position.y = 12.5; ctx.g.add(g);
    for (const [x, y, z, r] of [[0, 0, 0, 3.6], [-3.6, -.8, .4, 2.7], [3.8, -.7, -.3, 2.9], [-1.4, 1.6, 1, 2.4], [1.7, 1.4, -1, 2.6]]) { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), wm); s.position.set(x, y, z); s.castShadow = true; g.add(s); }
    const arch = addMesh(ctx, new THREE.TorusGeometry(4.6, .4, 8, 32, Math.PI), trim, 0, .5, 7, false); arch.rotation.y = 0;
    ctx.anims.push((t) => { g.position.y = 12.5 + Math.sin(t * .9) * .6; });
    ctx.w = 12; ctx.d = 12; ctx.h = 18;
  },
  cloudserver(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.8);
    block(ctx, 34, 8, 16, 0, 0, 0, .4); block(ctx, 26, 7, 12, -2, 8, 0, .4); box(ctx, 34.6, .5, 16.6, 0, 8, 0, trim, false); box(ctx, 26.6, .5, 12.6, -2, 15, 0, trim, false);
    const rot = [-9, -2, 5].map(x => { box(ctx, 5, 1.2, 5, x, 15.5, 0, std(0x2a3550)); return fan(ctx, 2, x, 16.9, 0, glow(ctx, c, 1.1), false); });
    const r = rng(23); for (let i = 0; i < 14; i++) box(ctx, 1.6, .5, .15, -14 + i * 2.1, 2 + (i % 2) * 2.4, 8.1, glow(ctx, r() < .25 ? 0xfbbf24 : c, 1.6), false);
    ctx.anims.push((t, dt, rt) => rot.forEach(f => f.rotation.z += dt * (rt.level > .5 ? 5 : 0)));
    ctx.w = 34; ctx.d = 16; ctx.h = 18;
  },
  disk(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7), bm = std(0x2a3550);
    box(ctx, 18, 3, 9, 0, 0, 2, bm); block(ctx, 16, 2, 7, 0, 3, 2, .3);
    for (const x of [-5.5, 0, 5.5]) { cyl(ctx, 2.6, 2.6, 11, x, 0, -3, std(c.clone().multiplyScalar(.6))); ringOf(ctx, 2.65, .22, x, 8, -3, trim); ringOf(ctx, 2.65, .22, x, 3, -3, trim); sph(ctx, 2.6, x, 11, -3, std(c.clone().multiplyScalar(.5))); }
    ctx.w = 18; ctx.d = 14; ctx.h = 14;
  },
  mail(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7), roof = std(c.clone().multiplyScalar(.55), { roughness: .8 });
    block(ctx, 14, 6, 9, 0, 0, 0, .4); gableRoof(ctx, 14.6, 9.6, 3.6, 0, 6, 0, roof); box(ctx, 14.6, .35, 9.6, 0, 6, 0, trim, false);
    const bx = box(ctx, 2, 3, 1.6, 8.6, 0, 3, std(0xdc2626)); const top = cyl(ctx, .8, .8, 1.6, 8.6, 3, 3, std(0xdc2626), 16); top.rotation.x = Math.PI / 2; top.position.y = 3;
    const env = addMesh(ctx, new THREE.BoxGeometry(2.6, .25, 1.8), glow(ctx, 0xffffff, 1.3), 0, 12, 0, false);
    ctx.anims.push((t) => { env.position.y = 11 + Math.sin(t * 1.5) * .6; env.rotation.y = t * .7; });
    ctx.w = 14; ctx.d = 9; ctx.h = 13;
  },
  git(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.1), stone = std(0xd9e2f2, { roughness: .8, metalness: 0, emissive: 0x1a2133, emissiveIntensity: .6 });
    box(ctx, 18, 1.1, 11, 0, 0, 0, stone); box(ctx, 16, 1.1, 9.4, 0, 1.1, 0, stone); block(ctx, 13, 7, 8, 0, 2.2, -.5, .12);
    for (let i = 0; i < 6; i++) cyl(ctx, .6, .6, 7.2, -6 + i * 2.4, 2.2, 4.1, stone, 12);
    box(ctx, 15, .8, 9, 0, 9.2, 0, stone); gableRoof(ctx, 15, 9, 3, 0, 10, 0, stone); box(ctx, 15, .3, .3, 0, 9.2, 4.7, trim, false);
    ctx.w = 18; ctx.d = 11; ctx.h = 14;
  },
  spark(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.8);
    cyl(ctx, 7, 7.6, 7, 0, 0, 0, std(0x2a3550)); ringOf(ctx, 7.1, .25, 0, 6.6, 0, trim);
    const dome = addMesh(ctx, new THREE.SphereGeometry(6.4, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), std(c.clone().multiplyScalar(.5), { emissive: c, emissiveIntensity: .55, roughness: .3 }), 0, 7, 0);
    ctx.lights.push({ m: dome.material, base: .55 });
    const gem = addMesh(ctx, new THREE.OctahedronGeometry(2.2), glow(ctx, c, 2.4), 0, 19, 0); const ring = ringOf(ctx, 3.8, .1, 0, 19, 0, glow(ctx, 0xffd7bf, 1.5));
    const beam = addMesh(ctx, new THREE.CylinderGeometry(.12, .12, 9, 8), glow(ctx, c, 1.6), 0, 13.2, 0, false);
    ctx.anims.push((t, dt) => { gem.rotation.y += dt * 1.3; gem.position.y = 19 + Math.sin(t * 1.4) * .6; ring.rotation.z += dt * .8; ring.rotation.x = Math.PI / 2 + Math.sin(t) * .4; });
    ctx.w = 15; ctx.d = 15; ctx.h = 23;
  },
  pulse(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.8), stripe = [std(0xf3f4f6), std(c.clone().multiplyScalar(.7))];
    for (let i = 0; i < 4; i++) cyl(ctx, 3 - i * .35 - .35, 3 - i * .35, 4.6, 0, i * 4.6, 0, stripe[i % 2]);
    ringOf(ctx, 2.2, .25, 0, 18.6, 0, trim);
    const lamp = cyl(ctx, 1.5, 1.5, 2.2, 0, 18.8, 0, glow(ctx, c, 2.4), 16); cyl(ctx, 0, 2.2, 1.8, 0, 21, 0, std(0x2a3550));
    const beamM = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const beam = new THREE.Group(); beam.position.y = 19.9; ctx.g.add(beam);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(4, 22, 24, 1, true), beamM); cone.rotation.z = -Math.PI / 2; cone.position.x = 11; beam.add(cone);
    ctx.anims.push((t, dt, rt) => { beam.rotation.y += dt * 1.1; beam.visible = rt.level > .3; });
    ctx.w = 7; ctx.d = 7; ctx.h = 24;
  },
  house(ctx) {                                           // Rollos Testrechner: kleines Haus
    const c = ctx.col, trim = glow(ctx, c, 1.7), roof = std(c.clone().multiplyScalar(.5), { roughness: .8 });
    block(ctx, 11, 5.5, 8, 0, 0, 0, .4); gableRoof(ctx, 11.6, 8.6, 3.4, 0, 5.5, 0, roof); box(ctx, 11.6, .3, 8.6, 0, 5.5, 0, trim, false);
    box(ctx, 2.2, 3.4, .25, 0, 0, 4.1, glow(ctx, 0xffd9a0, 1), false);
    cyl(ctx, .15, .25, 5, 4, 8, -1.5, std(0x8a9bb8)); sph(ctx, .5, 4, 13.2, -1.5, glow(ctx, 0x34d399, 2));
    ctx.w = 11; ctx.d = 8; ctx.h = 13;
  },
  generic(ctx) {
    const trim = glow(ctx, ctx.col, 1.7); block(ctx, 12, 9, 10, 0, 0, 0, .4); box(ctx, 12.5, .5, 10.5, 0, 9, 0, trim, false); ctx.w = 12; ctx.d = 10; ctx.h = 10;
  },
};
const ICON_BUILD = { laptop: 'laptop', gpu: 'gpu', server: 'server', mini: 'mini', printer: 'printer', board: 'board', router: 'router', globe: 'globe', cloud: 'cloud', cloudserver: 'cloudserver', disk: 'disk', mail: 'mail', git: 'git', spark: 'spark', pulse: 'pulse' };

/* ---- Bauteile: kleine Haeuser vor dem Gebaeude, Form nach Art der Pruefung */
function compBuild(c, col) {
  const g = new THREE.Group(), type = (c.check && c.check.type) || 'none';
  const pad = new THREE.Mesh(new THREE.BoxGeometry(4.4, .22, 4.4), std(col.clone().multiplyScalar(.35), { roughness: .8 })); pad.position.y = .11; pad.receiveShadow = true; g.add(pad);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(4.6, .1, 4.6), new THREE.MeshStandardMaterial({ color: 0x050810, emissive: col, emissiveIntensity: .9 })); edge.position.y = .03; g.add(edge);
  const wall = std(col.clone().lerp(new Col(0xecf0fa), .45), { roughness: .6 }), roof = std(col.clone().multiplyScalar(.62), { roughness: .7 }), stone = std(0x46526e, { roughness: .8 }), dark = new THREE.MeshBasicMaterial({ color: 0x141a2c });
  const warm = () => new THREE.MeshBasicMaterial({ color: 0xffdd96 });
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
  const bx = (w, h, d, m, x, y, z) => add(new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z);
  const gable = (w, d, h, m, x, y, z) => { const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, h); sh.closePath(); const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }); geo.translate(0, 0, -d / 2); return add(geo, m, x, y, z); };
  let top;
  if (type === 'docker') {                                // zwei Container mit Rippen und beleuchteter Tuer
    bx(3.8, 1.5, 2, wall, 0, .22, 0); bx(3.4, 1.4, 1.8, std(col.clone().lerp(new Col(0xffffff), .15)), .2, 1.72, 0);
    for (let i = -3; i <= 3; i++) { bx(.12, 1.5, .1, std(0x6b7690), i * .52, .22, 1.02); bx(.1, 1.4, .1, std(0x6b7690), .2 + i * .48, 1.72, .92); }
    bx(.1, 1.1, .1, warm(), 1.7, .36, 1.06); top = 3.2;
  } else if (type === 'timer') {                          // Uhrturm
    bx(2, .5, 2, stone, 0, .22, 0); bx(1.5, 3.2, 1.5, wall, 0, .72, 0); bx(1.9, .25, 1.9, stone, 0, 3.92, 0);
    add(new THREE.ConeGeometry(1.3, 1.9, 4), roof, 0, 5.1, 0).rotation.y = Math.PI / 4;
    add(new THREE.CircleGeometry(.55, 20), new THREE.MeshBasicMaterial({ color: 0xf6f6f0 }), 0, 3, .77); bx(.07, .5, .03, dark, 0, 3, .79); bx(.32, .06, .03, dark, .12, 3, .79);
    bx(.4, .7, .05, warm(), 0, 1.2, .78); top = 6.1;
  } else if (type === 'systemd' || type === 'systemd-user') {  // Cottage mit Dachueberstand, Schornstein, Tuer und Fenstern
    bx(3.2, 2.2, 2.8, wall, 0, .22, 0); gable(3.9, 3.4, 1.7, roof, 0, 2.42, 0); bx(.5, 1.4, .5, std(0x6b7690), .95, 3.1, -.6);
    bx(.7, 1.35, .1, warm(), 0, .22, 1.42); bx(.55, .6, .08, warm(), -1, 1.1, 1.43); bx(.55, .6, .08, warm(), 1, 1.1, 1.43); bx(.7, .07, .06, stone, -1, 1, 1.46); bx(.7, .07, .06, stone, 1, 1, 1.46);
    top = 4.5;
  } else if (type === 'process') {                         // runde Scheune mit Kuppel
    add(new THREE.CylinderGeometry(1.55, 1.55, 2.2, 18), wall, 0, 1.32, 0); add(new THREE.CylinderGeometry(1.6, 1.6, .18, 18), std(col.clone().multiplyScalar(.75)), 0, 2.4, 0);
    add(new THREE.SphereGeometry(1.55, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), roof, 0, 2.5, 0); bx(.8, 1.3, .1, warm(), 0, .22, 1.5); top = 4.3;
  } else {                                                 // sonstiges: Huette mit Funkmast
    bx(3, 1.8, 2.4, wall, 0, .22, 0); gable(3.5, 2.9, 1.2, roof, 0, 2.02, 0); bx(.6, 1.1, .1, warm(), 0, .22, 1.22);
    add(new THREE.CylinderGeometry(.08, .14, 3.2, 8), std(0x8a9bb8), 1.1, 3.4, -.4); top = 5;
  }
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(.42, 14, 10), new THREE.MeshStandardMaterial({ color: 0x050810, emissive: 0x94a3b8, emissiveIntensity: 2 })); lamp.position.set(0, top + .55, 0); g.add(lamp);
  return { g, lamp, top: top + 1.4, edge };
}

/* ================================================================== Aufbau der Stadt */
function disposeTree(o) { o.traverse(x => { if (x.geometry) x.geometry.dispose(); const m = x.material; if (m) (Array.isArray(m) ? m : [m]).forEach(q => { ['map', 'emissiveMap'].forEach(k => q[k] && q[k].dispose && q[k].dispose()); q.dispose(); }); }); }
const rrect = (x, y, w, h, r) => { const s = new THREE.Shape(); s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; };
function rrectPath(x, y, w, h, r) { const p = new THREE.Path(); p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r); p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h); p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r); p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y); return p; }

function roadPts(u, v) {                                   // Strassenverlauf in Weltkoordinaten (x,z), wie die Leitungen in 2D ueber die Sammelschiene
  const A = nodeXZ(u), B = nodeXZ(v), e = S.topo.edges.find(q => (q.a === u && q.b === v) || (q.a === v && q.b === u));
  if (e && e.bus) {
    const bx = ((S.simple && e.sbus) || e.bus) * SC, out = [A];
    if (Math.abs(A[0] - bx) > 1) out.push([bx, A[1]]); if (Math.abs(B[0] - bx) > 1) out.push([bx, B[1]]); out.push(B); return out;
  }
  if (Math.abs(A[0] - B[0]) < 1 || Math.abs(A[1] - B[1]) < 1) return [A, B];
  return [A, [B[0], A[1]], B];
}

function buildCity() {
  if (city) { root.remove(city.g); disposeTree(city.g); }
  const T = S.topo, g = new THREE.Group(); root.add(g);
  city = { g, nodes: {}, comps: {}, figs: {}, roads: [], zones: [], pick: [], labels: [], bounds: [1e9, 1e9, -1e9, -1e9], figG: new THREE.Group(), fx: [], parts: [] };
  g.add(city.figG);
  built = (S.simple ? 's' : 't') + JSON.stringify(T.nodes.map(n => n.id)) + T.nodes.reduce((a, n) => a + (n.components || []).length, 0);

  /* Boden: grosse dunkle Flaeche + feines Raster */
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), std(0x070b14, { roughness: 1, metalness: 0 })); ground.rotation.x = -Math.PI / 2; ground.position.set(220, -.05, 120); ground.receiveShadow = true; g.add(ground);
  const grid = new THREE.GridHelper(1200, 120, 0x14213a, 0x0d1730); grid.position.set(220, 0, 120); grid.material.transparent = true; grid.material.opacity = .55; g.add(grid);

  /* Stadtviertel (Zonen) */
  T.zones.forEach(z => {
    const [x, zz, w, d] = zoneRect(z), col = new Col(z.color || '#6b7a99');
    city.bounds = [Math.min(city.bounds[0], x), Math.min(city.bounds[1], zz), Math.max(city.bounds[2], x + w), Math.max(city.bounds[3], zz + d)];
    const flat = (shape, depth) => { const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }); geo.rotateX(Math.PI / 2); geo.translate(x, depth, zz); return geo; };   // Form-y wird Welt-z, Aufbau nach oben
    const plate = new THREE.Mesh(flat(rrect(0, 0, w, d, 5), .5), std(mixHex(0x0b1222, col, .13), { roughness: .95, metalness: 0 })); plate.receiveShadow = true;
    const shape = rrect(0, 0, w, d, 5); shape.holes.push(rrectPath(.7, .7, w - 1.4, d - 1.4, 4.4));
    const rim = new THREE.Mesh(flat(shape, .7), new THREE.MeshStandardMaterial({ color: 0x050810, emissive: col, emissiveIntensity: 1.1, roughness: .9 }));
    g.add(plate, rim);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(36, 5.6), new THREE.MeshBasicMaterial({ map: textTex((S.simple && z.plain) || z.label, '#' + col.clone().lerp(new Col(0xffffff), .35).getHexString()), transparent: true, depthWrite: false }));
    lab.rotation.x = -Math.PI / 2; lab.position.set(x + 20, .75, zz + d - 4.5); g.add(lab);
    city.zones.push({ z, x, zz, w, d, col });
  });

  /* Gebaeude und Bauteile */
  const placed = [];
  T.nodes.forEach(n => {
    const ctx = newCtx(n), kind = n.id === 'rollo' ? 'house' : ICON_BUILD[n.icon] || 'generic';
    BUILD[kind](ctx);
    const [x, z] = nodeXZ(n.id), og = new THREE.Group(); og.position.set(x, .5, z); og.add(ctx.g); g.add(og);
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(ctx.w + 2, ctx.h, ctx.d + 2), new THREE.MeshBasicMaterial({ visible: false })); proxy.position.set(0, ctx.h / 2, 0); og.add(proxy);
    proxy.userData.pick = { type: 'node', id: n.id }; city.pick.push(proxy);
    const R = Math.max(ctx.w, ctx.d) * .62 + 2.4, ring = new THREE.Mesh(new THREE.RingGeometry(R, R + .55, 56), new THREE.MeshBasicMaterial({ color: ST_COL.unknown, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = .06; og.add(ring);
    const meter = new THREE.Mesh(new THREE.BoxGeometry(.9, 1, .9), new THREE.MeshStandardMaterial({ color: 0x050810, emissive: 0x34d399, emissiveIntensity: 2 })); meter.position.set(-ctx.w / 2 - 2.2, 0, ctx.d / 2 - .5); meter.visible = false; og.add(meter);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(.9, 14, 10), new THREE.MeshBasicMaterial({ color: ST_COL.down })); beacon.position.set(0, ctx.h + 4, 0); beacon.visible = false; og.add(beacon);
    const bm = new THREE.Mesh(new THREE.CylinderGeometry(.18, .18, 14, 8), new THREE.MeshBasicMaterial({ color: ST_COL.down, transparent: true, opacity: .45, depthWrite: false })); bm.position.set(0, ctx.h + 11, 0); bm.visible = false; og.add(bm);
    const o = { id: n.id, ctx, g: og, x, z, w: ctx.w, d: ctx.d, h: ctx.h, ring, meter, beacon, beam: bm, flash: 0, rt: { level: 1, state: 'unknown' }, kind, lbl: null, comps: [] };
    city.nodes[n.id] = o; placed.push([x, z, Math.max(ctx.w, ctx.d) / 2 + 3]);
    o.lbl = makeLabel('node', n.id, o);
    /* Bauteile in Reihen davor, nach Gruppe sortiert */
    const comps = (n.components || []).slice().sort((a, b) => String(a.group || a.sg || '').localeCompare(String(b.group || b.sg || '')));
    if (comps.length) {
      const cols = clamp(Math.ceil(Math.sqrt(comps.length * 1.9)), 1, 9), rows = Math.ceil(comps.length / cols), pitch = 5.4;
      const z0 = z + ctx.d / 2 + 7;
      comps.forEach((c, i) => {
        const r = Math.floor(i / cols), k = i % cols, inRow = Math.min(cols, comps.length - r * cols), cx = x + (k - (inRow - 1) / 2) * pitch, cz = z0 + r * pitch;
        const gc = new Col(GROUP_COLS[hash(c.group || c.sg || 'x') % GROUP_COLS.length]);
        const b = compBuild(c, gc); b.g.position.set(cx, .5, cz); g.add(b.g);
        const pr = new THREE.Mesh(new THREE.BoxGeometry(4.6, b.top, 4.6), new THREE.MeshBasicMaterial({ visible: false })); pr.position.set(0, b.top / 2, 0); b.g.add(pr);
        pr.userData.pick = { type: 'comp', id: c.id, node: n.id }; city.pick.push(pr);
        const co = { id: c.id, c, node: n.id, g: b.g, x: cx, z: cz, top: b.top, lamp: b.lamp, edge: b.edge, flash: 0, lbl: null, state: 'unknown' };
        co.lbl = makeLabel('comp', c.id, co); city.comps[c.id] = co; o.comps.push(co);
      });
      placed.push([x, z0 + (rows - 1) * pitch / 2, Math.max(cols * pitch / 2 + 2, 6)]);
      o.compDepth = rows * pitch;
    }
  });

  /* Strassen (Verbindungen) und Seilbahnen (Dienste) */
  const roadM = std(0x131c30, { roughness: .95, metalness: 0 });
  const done = new Set();
  T.edges.forEach(e => {
    if (e.type === 'run' || !city.nodes[e.a] || !city.nodes[e.b]) return;
    const svc = (e.type || 'link') !== 'link', key = [e.a, e.b].sort().join('|');
    if (svc) {
      const A = city.nodes[e.a], B = city.nodes[e.b], p0 = new V3(A.x, A.h * .8 + .5, A.z), p2 = new V3(B.x, B.h * .8 + .5, B.z), mid = p0.clone().add(p2).multiplyScalar(.5); mid.y += 14 + p0.distanceTo(p2) * .12;
      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2), tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, .22, 6, false), new THREE.MeshBasicMaterial({ color: 0x4b6a9b, transparent: true, opacity: .75 }));
      g.add(tube); const rd = { e, key, svc: true, line: tube, curve, label: null };
      const txt = S.simple ? (e.plain || '') : (e.label || ''); if (txt) { rd.label = makeLabel('edge', key, { anchor: curve.getPoint(.5), text: txt }); }
      city.roads.push(rd); return;
    }
    const pts = roadPts(e.a, e.b), segs = [];
    for (let i = 1; i < pts.length; i++) {
      const [x1, z1] = pts[i - 1], [x2, z2] = pts[i], len = Math.hypot(x2 - x1, z2 - z1); if (len < .1) continue;
      const road = new THREE.Mesh(new THREE.BoxGeometry(len + 1.8, .12, 2.6), roadM); road.position.set((x1 + x2) / 2, .56, (z1 + z2) / 2); road.rotation.y = -Math.atan2(z2 - z1, x2 - x1); road.receiveShadow = true; g.add(road);
      const lm = new THREE.MeshBasicMaterial({ color: 0x25395f }), line = new THREE.Mesh(new THREE.BoxGeometry(len, .06, .22), lm); line.position.set((x1 + x2) / 2, .64, (z1 + z2) / 2); line.rotation.y = road.rotation.y; g.add(line); segs.push(lm);
    }
    city.roads.push({ e, key, svc: false, mats: segs, pts, drop: !!e.drop });
    if (e.label && !done.has(key)) { done.add(key); const a = pts[Math.floor(pts.length / 2) - 1] || pts[0], b = pts[Math.floor(pts.length / 2)] || pts[0]; city.roads[city.roads.length - 1].label = makeLabel('edge', key, { anchor: new V3((a[0] + b[0]) / 2, 2.2, (a[1] + b[1]) / 2), text: S.simple ? (e.plain || '') : e.label }); }
    // Laternen
    const lampsM = std(0x050810, { emissive: 0x7aa2ff, emissiveIntensity: 1.6 });
    for (let i = 1; i < pts.length; i++) { const [x1, z1] = pts[i - 1], [x2, z2] = pts[i], len = Math.hypot(x2 - x1, z2 - z1), cnt = Math.floor(len / 14); for (let k = 1; k <= cnt; k++) { const f = k / (cnt + 1), px = x1 + (x2 - x1) * f, pz = z1 + (z2 - z1) * f; if (placed.some(p => Math.hypot(p[0] - px, p[1] - pz) < p[2] + 1)) continue; const lp = new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, 2.6, 5), std(0x3a4a66)); lp.position.set(px + (Math.abs(x2 - x1) > Math.abs(z2 - z1) ? 0 : 1.9), 1.85, pz + (Math.abs(x2 - x1) > Math.abs(z2 - z1) ? 1.9 : 0)); g.add(lp); const lh = new THREE.Mesh(new THREE.SphereGeometry(.28, 8, 6), lampsM); lh.position.copy(lp.position); lh.position.y = 3.25; g.add(lh); } }
  });

  /* Auswahl-Zeiger */
  city.hoverRing = new THREE.Mesh(new THREE.RingGeometry(1, 1.12, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .7, side: THREE.DoubleSide, depthWrite: false })); city.hoverRing.rotation.x = -Math.PI / 2; city.hoverRing.visible = false; g.add(city.hoverRing);
  city.selRing = new THREE.Mesh(new THREE.RingGeometry(1, 1.2, 48), new THREE.MeshBasicMaterial({ color: 0x8ab4ff, transparent: true, opacity: .95, side: THREE.DoubleSide, depthWrite: false })); city.selRing.rotation.x = -Math.PI / 2; city.selRing.visible = false; g.add(city.selRing);
  city.selBeam = new THREE.Mesh(new THREE.CylinderGeometry(.25, .25, 60, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0x8ab4ff, transparent: true, opacity: .35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); city.selBeam.visible = false; g.add(city.selBeam);
  applyState(); syncFigures(true); syncSelection();
}
function distSeg(px, pz, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1, t = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / l2, 0, 1); return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t)); }

/* ================================================================== Beschriftungen (HTML ueber dem Bild) */
function makeLabel(kind, id, o) {
  const el = document.createElement('div'); el.className = 'c3l k-' + kind; el.style.display = 'none'; $q('#c3lbl').appendChild(el);
  const l = { el, kind, id, o, anchor: new V3(), vis: false, html: '' };
  if (kind === 'edge') { l.anchor.copy(o.anchor); el.textContent = o.text; }
  city.labels.push(l); return l;
}
function labelHtml(l) {
  if (l.kind === 'node') {
    const n = S.N[l.id], s = S.nodes[l.id] || { state: 'unknown' }, f = figuresAt(l.id), busy = f.all.some(e => !e.via && e.j.state === 'run' && (l.id !== S.home || e.j.kind === 'agent'));
    const word = S.simple && typeof statusWord === 'function' ? statusWord(n, s, busy) : STATE_TXT[s.state];
    return `<i class="dot ${s.state}"></i><b>${esc(nlabel(l.id))}</b><small>${esc(word)}</small>`;
  }
  if (l.kind === 'comp') { const c = S.comp[l.id], st = l.o.state; return `<i class="dot ${st === 'up' ? 'on' : st === 'down' ? 'down' : 'unknown'}"></i><b>${esc(compName(c))}</b>`; }
  return '';
}

/* ================================================================== Zustand -> Aussehen */
function applyState() {
  if (!city) return;
  Object.values(city.nodes).forEach(o => {
    const s = S.nodes[o.id] || { state: 'unknown', metrics: {}, detail: {} }, m = s.metrics || {}, d = s.detail || {};
    o.rt.state = s.state; o.rt.level = ST_LEVEL[s.state] ?? .3; o.rt.cpu = m.cpu; o.rt.gpu = m.gpu; o.rt.printer = d.printer;
    o.rt.busy = figuresAt(o.id).all.some(e => !e.via && e.j.state === 'run'); o.rt.claudeRun = Object.values(S.jobs).filter(j => j.state === 'run').length;
    o.ring.material.color.setHex(ST_COL[s.state] ?? ST_COL.unknown); o.ring.material.opacity = s.state === 'off' ? .35 : .9;
    const bad = s.state === 'down' || s.state === 'warn'; o.beacon.visible = o.beam.visible = bad; if (bad) { o.beacon.material.color.setHex(ST_COL[s.state]); o.beam.material.color.setHex(ST_COL[s.state]); }
    const load = Math.max(m.cpu ?? -1, m.gpu ?? -1); o.meter.visible = load >= 0 && (s.state === 'on' || s.state === 'warn'); if (o.meter.visible) { const h = 1.5 + load / 100 * 12; o.meter.scale.y = h; o.meter.position.y = h / 2; o.meter.material.emissive.setHex(load > 85 ? 0xf43f5e : load > 60 ? 0xfbbf24 : 0x34d399); }
    const html = labelHtml(o.lbl); if (html !== o.lbl.html) { o.lbl.html = html; o.lbl.el.innerHTML = html; }
    o.comps.forEach(co => {
      const st = (s.comp || {})[co.id], idle = s.state === 'off' || (co.c.optional && st === 'down'); co.state = idle ? 'idle' : st === 'up' ? 'up' : st === 'down' ? 'down' : 'unknown';
      const col = CP_COL[co.state]; co.lamp.material.emissive.setHex(col); co.lamp.material.emissiveIntensity = co.state === 'idle' ? .5 : 2.4;
      const h2 = labelHtml(co.lbl); if (h2 !== co.lbl.html) { co.lbl.html = h2; co.lbl.el.innerHTML = h2; }
    });
  });
  city.roads.forEach(r => { if (r.svc) return; const ok = q => { const s = S.nodes[q]; return s && (s.state === 'on' || s.state === 'warn'); }; r.on = ok(r.e.a) && ok(r.e.b); });
}

/* ================================================================== Figuren (Sitzungen und Helfer) */
function figSlot(node, comp, idx, total) {
  const o = city.nodes[node]; if (!o) return null;
  if (comp && city.comps[comp]) { const c = city.comps[comp], a = idx * 2.4, r = 1.9 + Math.floor(idx / 6) * 1.2; return [c.x + Math.cos(a) * r, c.z + 3.3 + Math.sin(a) * r * .4 - 1]; }
  if (node === S.home && o.ctx.plaza) { const a = idx * .95, r = 2 + Math.floor(idx / 8) * 1.9; return [o.x + o.ctx.plaza[0] + Math.cos(a) * r * 1.1, o.z + o.ctx.plaza[1] + Math.sin(a) * r * .9]; }
  const per = 8, row = Math.floor(idx / per), k = idx % per, n = Math.min(per, total - row * per);
  return [o.x + (k - (n - 1) / 2) * 2.2, o.z - o.d / 2 - 3.4 - row * 2.2];
}
function makeFigure(j) {
  const col = new Col(jcol(j)), boss = j.kind === 'session', g = new THREE.Group(), mat = std(col, { emissive: col, emissiveIntensity: .45, roughness: .45 });
  let body;
  if (boss) { body = new THREE.Mesh(new THREE.OctahedronGeometry(1.15), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.2 })); body.position.y = 2.6; g.add(body); const r = new THREE.Mesh(new THREE.TorusGeometry(1.7, .06, 6, 28), new THREE.MeshBasicMaterial({ color: col })); r.position.y = 2.6; r.rotation.x = Math.PI / 2; g.add(r); g.userData.ring = r; }
  else {
    body = new THREE.Group(); const cap = new THREE.Mesh(new THREE.CapsuleGeometry(.5, .9, 4, 10), mat); cap.position.y = 1.15; const head = new THREE.Mesh(new THREE.SphereGeometry(.42, 14, 10), std(0xf1f5f9, { roughness: .5 })); head.position.y = 2.4; body.add(cap, head); g.add(body);
  }
  body.traverse(o => o.castShadow = true);
  const base = new THREE.Mesh(new THREE.RingGeometry(.9, 1.15, 28), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false })); base.rotation.x = -Math.PI / 2; base.position.y = .08; g.add(base);
  const pr = new THREE.Mesh(new THREE.SphereGeometry(1.7, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); pr.position.y = 1.7; g.add(pr); pr.userData.pick = { type: 'job', id: j.id };
  city.figG.add(g); city.pick.push(pr);
  const el = document.createElement('div'); el.className = 'c3l k-fig'; el.style.display = 'none'; $q('#c3lbl').appendChild(el);
  return { g, body, boss, mat, base, proxy: pr, lbl: { el, kind: 'fig', anchor: new V3(), vis: false, html: '' }, pos: null, ph: Math.random() * 6 };
}
function syncFigures(force) {
  if (!city) return;
  const want = {};
  Object.values(S.jobs).filter(onDuty).forEach(j => workplaces(j).forEach(w => { (want[w.node] ||= []).push({ j, w }); }));
  const seen = new Set();
  Object.keys(want).forEach(node => {
    const list = want[node].sort((a, b) => bySender({ j: a.j }, { j: b.j })), byComp = {};
    list.forEach(e => { const k = e.w.comps[0] || ''; (byComp[k] ||= []).push(e); });
    Object.keys(byComp).forEach(ck => byComp[ck].forEach((e, i, arr) => {
      const key = `${e.j.id}@${node}:${ck}`; seen.add(key);
      let f = city.figs[key]; if (!f) { f = city.figs[key] = makeFigure(e.j); f.key = key; f.isNew = true; }
      f.j = e.j; f.node = node; f.comp = ck; f.via = e.w.via;
      const p = figSlot(node, ck, i, arr.length) || [0, 0]; f.target = p;
      if (!f.pos || force) { const src = city.nodes[S.home] ? [city.nodes[S.home].x + 6, city.nodes[S.home].z + 8] : p; f.pos = f.isNew && !force ? src.slice() : p.slice(); f.g.position.set(f.pos[0], .5, f.pos[1]); }
      f.isNew = false;
    }));
  });
  Object.keys(city.figs).forEach(k => { if (seen.has(k)) return; const f = city.figs[k]; city.figG.remove(f.g); disposeTree(f.g); city.pick.splice(city.pick.indexOf(f.proxy), 1); f.lbl.el.remove(); delete city.figs[k]; });
  Object.values(city.figs).forEach(f => {
    const j = f.j, wait = j.state === 'wait'; f.mat.emissiveIntensity = wait ? .1 : .6; f.base.material.opacity = f.via ? .35 : .95;
    const html = `<i class="mk" style="--h:${jcol(j)}">${esc(j.mark || '?')}</i><span class="nm">${esc(jname(j))}${j.state === 'wait' ? ' Ⅱ' : ''}</span>`; if (html !== f.lbl.html) { f.lbl.html = html; f.lbl.el.innerHTML = html; }
  });
}

/* ================================================================== Auswahl */
let internalPick = false;
function syncSelection() {
  if (!city) return; const sel = S.sel; let target = null;
  if (sel && sel.type === 'node' && sel.comp && city.comps[sel.comp]) { const c = city.comps[sel.comp]; target = { x: c.x, z: c.z, r: 3.6, h: c.top }; }
  else if (sel && sel.type === 'node' && city.nodes[sel.id]) { const o = city.nodes[sel.id]; target = { x: o.x, z: o.z, r: Math.max(o.w, o.d) * .7 + 3.2, h: o.h }; }
  else if (sel && sel.type === 'job') { const f = Object.values(city.figs).find(q => q.j.id === sel.id && !q.via) || Object.values(city.figs).find(q => q.j.id === sel.id); if (f) target = { x: f.g.position.x, z: f.g.position.z, r: 2.2, h: 4, fig: f }; }
  city.sel = target; city.selRing.visible = city.selBeam.visible = !!target;
  if (target) { city.selRing.scale.setScalar(target.r); city.selRing.position.set(target.x, .7, target.z); city.selBeam.position.set(target.x, 30 + target.h * .3, target.z); }
}
function focusOn(x, z, size, h = 0) {
  if (cfg.cam === 'rts') { goal.tx = x; goal.tz = z; goal.ty = h * .3; goal.dist = clamp(size * 2.6 + 26, 30, 200); }
  else flight = { t: 0, from: { x: free.x, y: free.y, z: free.z, yaw: free.yaw, pitch: free.pitch }, to: { x: x, y: Math.max(14, h + 12), z: z + size * 1.5 + 26, yaw: 0, pitch: -.36 } };
}
function focusSelection() {
  const s = city && city.sel; if (!s) return;
  const o = S.sel && S.sel.type === 'node' && city.nodes[S.sel.id];
  focusOn(s.x, s.z, o ? Math.max(o.w, o.d) : 8, s.h);
}
function overview() {
  if (!city) return; const [x0, z0, x1, z1] = city.bounds, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
  if (cfg.cam === 'rts') {
    goal.tx = cx; goal.tz = cz; goal.ty = 0; goal.yaw = 0; goal.pitch = 1.05; const th = 2 * Math.tan(camera.fov * Math.PI / 360), Dw = w * 1.06 / (th * camera.aspect), Dh = d * 1.12 * Math.sin(goal.pitch) / th * 1.1 + 14;
    goal.dist = clamp(Math.max(Dw, Dh), 60, 520);
  }
  else flight = { t: 0, from: { x: free.x, y: free.y, z: free.z, yaw: free.yaw, pitch: free.pitch }, to: { x: cx, y: 150, z: cz + 110, yaw: 0, pitch: -.9 } };
}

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
function stepCamera(dt) {
  const sens = .0022 * cfg.sens;
  if (flight) {
    flight.t += dt / .9; const k = flight.t >= 1 ? 1 : 1 - Math.pow(1 - flight.t, 3), a = flight.from, b = flight.to;
    free.x = lerp(a.x, b.x, k); free.y = lerp(a.y, b.y, k); free.z = lerp(a.z, b.z, k); free.yaw = lerp(a.yaw, b.yaw, k); free.pitch = lerp(a.pitch, b.pitch, k); if (flight.t >= 1) flight = null;
  }
  if (cfg.cam === 'rts') {
    const sp = Math.max(20, goal.dist * .95) * (keys.ShiftLeft || keys.ShiftRight ? 2.4 : 1) * cfg.speed;
    let fx = 0, fz = 0;
    if (keys.KeyW || keys.ArrowUp) fz -= 1; if (keys.KeyS || keys.ArrowDown) fz += 1; if (keys.KeyA || keys.ArrowLeft) fx -= 1; if (keys.KeyD || keys.ArrowRight) fx += 1;
    if (cfg.edge && document.fullscreenElement && mouse.inside && !mouse.dragging && !locked) { const m = 5; if (mouse.x < m) fx -= 1; if (mouse.x > innerWidth - m) fx += 1; if (mouse.y < m + 2) fz -= 1; if (mouse.y > innerHeight - m) fz += 1; }
    if (fx || fz) { const l = Math.hypot(fx, fz), c = Math.cos(goal.yaw), s = Math.sin(goal.yaw); goal.tx += (fx * c + fz * s) / l * sp * dt; goal.tz += (-fx * s + fz * c) / l * sp * dt; flight = null; }
    if (keys.KeyQ) goal.yaw -= dt * 1.4; if (keys.KeyE) goal.yaw += dt * 1.4;
    if (keys.PageUp) goal.pitch = clamp(goal.pitch + dt, .25, 1.5); if (keys.PageDown) goal.pitch = clamp(goal.pitch - dt, .25, 1.5);
    const nowMs = performance.now(); if (Object.keys(keys).length || mouse.dragging) lastInput = nowMs;       // nur Tasten und Ziehen zaehlen (Randscrollen im Vollbild nicht)
    if (cfg.spin && nowMs - lastInput > 2500) goal.yaw += dt * .14;
    const [x0, z0, x1, z1] = city ? city.bounds : [0, 0, 400, 240]; goal.tx = clamp(goal.tx, x0 - 40, x1 + 40); goal.tz = clamp(goal.tz, z0 - 40, z1 + 40);
  } else if (!flight) {
    const fast = keys.ShiftLeft || keys.ShiftRight ? 3 : 1, sp = 26 * cfg.speed * free.speedMul * fast, fwd = new V3(-Math.sin(free.yaw) * Math.cos(free.pitch), Math.sin(free.pitch), -Math.cos(free.yaw) * Math.cos(free.pitch)), rgt = new V3(Math.cos(free.yaw), 0, -Math.sin(free.yaw));
    const mv = new V3(); if (keys.KeyW || keys.ArrowUp) mv.add(fwd); if (keys.KeyS || keys.ArrowDown) mv.sub(fwd); if (keys.KeyD || keys.ArrowRight) mv.add(rgt); if (keys.KeyA || keys.ArrowLeft) mv.sub(rgt);
    if (keys.Space || keys.KeyE) mv.y += 1; if (keys.ControlLeft || keys.KeyC || keys.KeyQ) mv.y -= 1;
    if (mv.lengthSq()) { mv.normalize().multiplyScalar(sp * dt); free.x += mv.x; free.y += mv.y; free.z += mv.z; }
    free.y = clamp(free.y, 1.2, 420); const [x0, z0, x1, z1] = city ? city.bounds : [0, 0, 400, 240]; free.x = clamp(free.x, x0 - 200, x1 + 200); free.z = clamp(free.z, z0 - 200, z1 + 200);
  }
  placeCamera(dt);
}
function setCam(mode) {
  if (mode === cfg.cam) return;
  if (mode === 'free') {
    free.x = camera.position.x; free.y = camera.position.y; free.z = camera.position.z; free.yaw = rts.yaw; free.pitch = -rts.pitch; flight = null;
  } else {
    if (document.pointerLockElement) document.exitPointerLock();
    const d = new V3(); camera.getWorldDirection(d); let tg = null;
    if (d.y < -.05) { const t = (.5 - free.y) / d.y; tg = new V3(free.x + d.x * t, 0, free.z + d.z * t); } else tg = new V3(free.x + d.x * 80, 0, free.z + d.z * 80);
    const dist = clamp(Math.hypot(free.x - tg.x, free.y - tg.y, free.z - tg.z), 40, 360), pitch = clamp(Math.asin(clamp((free.y - tg.y) / dist, 0, 1)), .35, 1.4);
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
  const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(nx, ny), camera); rc.far = 600;
  const hit = rc.intersectObjects(city.pick, false)[0]; return hit ? hit.object.userData.pick : null;
}
function doSelect(p) {
  internalPick = true;
  try { if (!p) select(null); else if (p.type === 'node') select({ type: 'node', id: p.id }); else if (p.type === 'comp') select({ type: 'node', id: p.node, comp: p.id }); else if (p.type === 'job') select({ type: 'job', id: p.id }); } finally { internalPick = false; }
}
function bindInput() {
  const cv = canvasEl();
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = 0; mouse.btn = e.button;
    if (locked) { if (e.button === 0) { const p = pickAt(0, 0, true); if (p) doSelect(p); } return; }
    if (cfg.cam === 'free' && e.button === 0) { lockMouse(); return; }                  // wie im Spiel: der erste Klick faengt die Maus, ab dann steuert sie den Blick
    mouse.dragging = { sx: e.clientX, sy: e.clientY, btn: e.button, sel: pickAt(e.clientX, e.clientY) }; cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    mouse.inside = true; if (mouse.dragging && e.buttons === 0) mouse.dragging = null;      // verpasstes Loslassen darf die Drehung nicht blockieren
    if (locked) { const dx = clamp(e.movementX, -250, 250), dy = clamp(e.movementY, -250, 250), s = .0022 * cfg.sens * (cfg.invertY ? -1 : 1); free.yaw -= dx * .0022 * cfg.sens; free.pitch = clamp(free.pitch - dy * s, -1.55, 1.55); flight = null; return; }
    const dr = mouse.dragging, dx = e.clientX - mouse.x, dy = e.clientY - mouse.y; mouse.x = e.clientX; mouse.y = e.clientY;
    if (!dr) return; mouse.moved += Math.abs(dx) + Math.abs(dy);
    if (cfg.cam === 'free') { if (mouse.moved > 3) { const s = .0022 * cfg.sens; free.yaw -= dx * s; free.pitch = clamp(free.pitch - dy * s * (cfg.invertY ? -1 : 1), -1.55, 1.55); } return; }
    if (dr.btn === 2 || (dr.btn === 0 && (e.altKey || e.ctrlKey))) { const s = .005 * cfg.sens; goal.yaw -= dx * s; goal.pitch = clamp(goal.pitch + dy * s * (cfg.invertY ? -1 : 1), .22, 1.5); rts.yaw = goal.yaw; rts.pitch = goal.pitch; }
    else if (mouse.moved > 4) { const upp = 2 * rts.dist * Math.tan(camera.fov * Math.PI / 360) / canvasEl().clientHeight, c = Math.cos(rts.yaw), s = Math.sin(rts.yaw), sp = Math.sin(rts.pitch); const px = -dx * upp, pz = -dy * upp / Math.max(.3, sp); goal.tx += px * c + pz * s; goal.tz += -px * s + pz * c; rts.tx = goal.tx; rts.tz = goal.tz; flight = null; }
  });
  const up = e => {
    const dr = mouse.dragging; mouse.dragging = null; try { cv.releasePointerCapture(e.pointerId); } catch (x) { }
    if (!dr || locked) return;
    if (mouse.moved < 5 && dr.btn === 0) { const p = pickAt(e.clientX, e.clientY); if (p) doSelect(p); else if (cfg.cam === 'free') lockMouse(); else if (S.sel) doSelect(null); }
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { mouse.inside = false; if (!locked) setHover(null); });
  cv.addEventListener('pointerenter', () => mouse.inside = true);
  cv.addEventListener('dblclick', e => { if (locked) return; const p = pickAt(e.clientX, e.clientY); if (p) { doSelect(p); setTimeout(focusSelection, 0); } else overview(); });
  cv.addEventListener('wheel', e => {
    e.preventDefault(); const dy = clamp(e.deltaY, -240, 240);
    if (cfg.cam === 'free') { free.speedMul = clamp(free.speedMul * Math.exp(-dy * .0035), .08, 12); flashSpeed(); return; }
    const r = cv.getBoundingClientRect(), nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = -((e.clientY - r.top) / r.height) * 2 + 1, before = ground(nx, ny), d0 = goal.dist;
    goal.dist = clamp(goal.dist * Math.exp(dy * .0014), 14, 520);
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
    if (e.code === 'KeyV') setCam(cfg.cam === 'rts' ? 'free' : 'rts');
    else if (e.code === 'KeyF' || e.code === 'Home') overview();
    else if (e.code === 'Space' && cfg.cam === 'rts') focusSelection();
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') toggleFs();
    else if (e.code === 'KeyH' || e.code === 'F1') { e.preventDefault(); showHint(true); }
    else if (e.code === 'KeyM') $q('#c3map').classList.toggle('hidden');
    else if (e.code === 'KeyL') { cfg.labels = !cfg.labels; saveCfg(); syncHud(); }
  });
  window.addEventListener('keyup', e => { delete keys[e.code]; syncMods(e); });
  const dropKeys = () => { for (const k in keys) delete keys[k]; };
  window.addEventListener('blur', dropKeys); document.addEventListener('visibilitychange', dropKeys); document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) dropKeys(); });
  document.addEventListener('fullscreenchange', () => { document.body.classList.toggle('v3d-fs', !!document.fullscreenElement && active); syncHud(); resize(); });
}
function toggleFs() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => { }); }

/* ================================================================== Oberflaeche (HUD) */
function ensureDom() {
  if ($q('#c3')) return;
  const d = document.createElement('div'); d.id = 'c3'; d.hidden = true;
  d.innerHTML = `<canvas id="c3cv"></canvas><div id="c3lbl"></div>
  <div id="c3hud">
    <div class="c3bar">
      <div class="seg" id="c3cam"><button data-c="rts" title="Strategie-Ansicht (V)">Strategie</button><button data-c="free" title="Freiflug wie Zuschauer in Counter-Strike (V)">Freiflug</button></div>
      <button class="c3b" id="c3fs" title="Vollbild (Enter)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg><span>Vollbild</span></button>
      <button class="c3b" id="c3ov" title="Alles zeigen (F)"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/></svg><span>Überblick</span></button>
      <button class="c3b" id="c3sb" title="Einstellungen"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg><span>Einstellungen</span></button>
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
      <label class="chk"><input type="checkbox" id="s-orb"> Stadt dreht sich von selbst (Strategie)</label>
      <button class="c3b" id="s-reset">Zurücksetzen</button>
    </div>
    <div id="c3cross" hidden></div>
    <div id="c3tip" hidden></div>
    <div id="c3spd" hidden></div>
    <div id="c3hint"></div>
    <div id="c3click" hidden>Klick ins Bild: Maus einfangen und losfliegen</div>
    <canvas id="c3map" width="480" height="270"></canvas>
  </div>`;
  document.body.appendChild(d);
}
let hintTimer = 0;
function hintText() {
  return cfg.cam === 'rts'
    ? ['<b>WASD / Pfeile</b> Karte bewegen', '<b>Q / E</b> drehen', '<b>Mausrad</b> zoomen', '<b>Rechte Taste ziehen</b> drehen &amp; neigen', '<b>Linke Taste ziehen</b> verschieben', '<b>Klick</b> auswählen', '<b>Doppelklick / Leertaste</b> hinfliegen', '<b>F</b> Überblick', '<b>V</b> Freiflug', '<b>Enter</b> Vollbild']
    : ['<b>Klick ins Bild</b> Maus einfangen', '<b>Maus</b> umsehen', '<b>WASD</b> fliegen', '<b>Leertaste / Strg</b> hoch / runter', '<b>Shift</b> schneller', '<b>Mausrad</b> Geschwindigkeit', '<b>Klick</b> Ziel im Fadenkreuz auswählen', '<b>Tab / Esc</b> Maus freigeben', '<b>V</b> Strategie', '<b>Enter</b> Vollbild'];
}
function showHint(force) {
  const h = $q('#c3hint'); if (!h) return; h.innerHTML = hintText().map(t => `<span>${t}</span>`).join(''); h.classList.add('on'); clearTimeout(hintTimer);
  hintTimer = setTimeout(() => h.classList.remove('on'), force ? 14000 : 9000);
}
let spdTimer = 0;
function flashSpeed() { const e = $q('#c3spd'); e.hidden = false; e.textContent = `Fluggeschwindigkeit ×${free.speedMul.toFixed(2)}`; clearTimeout(spdTimer); spdTimer = setTimeout(() => e.hidden = true, 1400); }
function syncHud() {
  document.querySelectorAll('#c3cam button').forEach(b => b.classList.toggle('on', b.dataset.c === cfg.cam));
  $q('#c3cross').hidden = !(cfg.cam === 'free' && locked); $q('#c3click').hidden = !(cfg.cam === 'free' && !locked && !$q('#c3set').matches(':hover'));
  $q('#c3fs').classList.toggle('on', !!document.fullscreenElement); document.body.classList.toggle('c3-free', cfg.cam === 'free'); document.body.classList.toggle('c3-nolbl', !cfg.labels);
  $q('#s-sens').value = cfg.sens; $q('#v-sens').textContent = '×' + (+cfg.sens).toFixed(2); $q('#s-speed').value = cfg.speed; $q('#v-speed').textContent = '×' + (+cfg.speed).toFixed(2);
  $q('#s-fov').value = cfg.fov; $q('#v-fov').textContent = cfg.fov + '°'; $q('#s-inv').checked = cfg.invertY; $q('#s-edge').checked = cfg.edge; $q('#s-lbl').checked = cfg.labels; $q('#s-shd').checked = cfg.shadows; $q('#s-orb').checked = cfg.spin;
  if (camera) { camera.fov = cfg.fov; camera.updateProjectionMatrix(); }
  const shOn = cfg.shadows && autoLevel < 1; if (renderer && syncHud.sh !== shOn) { syncHud.sh = shOn; renderer.shadowMap.enabled = shOn; sun.castShadow = shOn; scene.traverse(o => { if (o.material) { const m = Array.isArray(o.material) ? o.material : [o.material]; m.forEach(q => q.needsUpdate = true); } }); }
}
function bindHud() {
  const on = (s, ev, f) => $q(s).addEventListener(ev, f);
  document.querySelectorAll('#c3cam button').forEach(b => b.addEventListener('click', () => setCam(b.dataset.c)));
  on('#c3fs', 'click', toggleFs); on('#c3ov', 'click', overview); on('#c3hb', 'click', () => showHint(true)); on('#c3sb', 'click', () => { const s = $q('#c3set'); s.hidden = !s.hidden; $q('#c3sb').classList.toggle('on', !s.hidden); syncHud(); });
  const rng = (id, key, f) => { on(id, 'input', e => { cfg[key] = +e.target.value; saveCfg(); syncHud(); if (f) f(); }); on(id, 'change', e => e.target.blur()); };
  rng('#s-sens', 'sens'); rng('#s-speed', 'speed'); rng('#s-fov', 'fov');
  const chk = (id, key) => on(id, 'change', e => { cfg[key] = e.target.checked; saveCfg(); syncHud(); e.target.blur(); });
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
  if (!city) return; const r = e.target.getBoundingClientRect(), m = mapGeom(), x = ((e.clientX - r.left) / r.width * 480 - m.ox) / m.k, z = ((e.clientY - r.top) / r.height * 270 - m.oz) / m.k;
  if (cfg.cam === 'rts') { goal.tx = x; goal.tz = z; flight = null; } else { free.x = x; free.z = z + 40; flight = null; }
}
function drawMap() {
  if (!city || $q('#c3map').classList.contains('hidden')) return; const cv = $q('#c3map'), g = cv.getContext('2d'), m = mapGeom();
  g.clearRect(0, 0, 480, 270); g.fillStyle = 'rgba(8,13,24,.82)'; g.fillRect(0, 0, 480, 270);
  city.zones.forEach(zn => { g.fillStyle = '#' + zn.col.getHexString() + '33'; g.strokeStyle = '#' + zn.col.getHexString() + 'aa'; g.lineWidth = 1.5; g.fillRect(zn.x * m.k + m.ox, zn.zz * m.k + m.oz, zn.w * m.k, zn.d * m.k); g.strokeRect(zn.x * m.k + m.ox, zn.zz * m.k + m.oz, zn.w * m.k, zn.d * m.k); });
  g.strokeStyle = '#3a5380'; g.lineWidth = 1.4; city.roads.forEach(r => { if (!r.pts) return; g.beginPath(); r.pts.forEach((p, i) => i ? g.lineTo(p[0] * m.k + m.ox, p[1] * m.k + m.oz) : g.moveTo(p[0] * m.k + m.ox, p[1] * m.k + m.oz)); g.stroke(); });
  Object.values(city.nodes).forEach(o => { g.fillStyle = '#' + (ST_COL[o.rt.state] ?? ST_COL.unknown).toString(16).padStart(6, '0'); const s = Math.max(5, Math.max(o.w, o.d) * m.k * .8); g.fillRect(o.x * m.k + m.ox - s / 2, o.z * m.k + m.oz - s / 2, s, s); if (S.sel && S.sel.id === o.id) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(o.x * m.k + m.ox - s / 2 - 2, o.z * m.k + m.oz - s / 2 - 2, s + 4, s + 4); } });
  Object.values(city.figs).forEach(f => { g.fillStyle = jcol(f.j); g.beginPath(); g.arc(f.g.position.x * m.k + m.ox, f.g.position.z * m.k + m.oz, 3.2, 0, 7); g.fill(); });
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const p = ground(a, b); return p && [p.x * m.k + m.ox, p.z * m.k + m.oz]; });
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath();
  if (pts.every(Boolean) && cfg.cam === 'rts') pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); else { const cx = camera.position.x * m.k + m.ox, cz = camera.position.z * m.k + m.oz, d = new V3(); camera.getWorldDirection(d); g.moveTo(cx, cz); g.lineTo(cx + d.x * 40, cz + d.z * 40); g.arc(cx, cz, 4, 0, 7); }
  g.closePath(); g.stroke();
}

/* ================================================================== Hover-Hinweis und Namensschilder */
function setHover(p) {
  const key = p ? p.type + ':' + p.id : ''; if (hover && hover.key === key) return; hover = p ? Object.assign({ key }, p) : null;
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
  tip.innerHTML = h; tip.hidden = !h;
  if (hr) { hr.visible = true; hr.scale.setScalar(r); hr.position.set(x, .72, z); }
}

const _v = new V3();
function updateLabels() {
  if (!city) return; const W = innerWidth, H = innerHeight, cp = camera.position, near = cfg.cam === 'free' ? 70 : Math.max(24, 150 - rts.dist * .3);
  const selId = S.sel && S.sel.type === 'node' ? S.sel.id : null;
  const compShow = new Set();                                                  // Bauteil-Schilder: nur die naechsten wenigen, dazu das Angezeigte/Ausgewaehlte
  if (cfg.labels) {
    const cand = Object.values(city.comps).map(c => ({ c, d: cp.distanceTo(_v.set(c.x, 2, c.z)) })).filter(q => q.d < (cfg.cam === 'free' ? 46 : 52)).sort((a, b) => a.d - b.d).slice(0, 7);
    cand.forEach(q => compShow.add(q.c.id)); if (hover && hover.type === 'comp') compShow.add(hover.id); if (S.sel && S.sel.comp) compShow.add(S.sel.comp);
  }
  city.labels.forEach(l => {
    let show = cfg.labels;
    if (l.kind === 'node') { const o = l.o; l.anchor.set(o.x, .5 + o.h + 3.2, o.z); }
    else if (l.kind === 'comp') { const c = l.o; l.anchor.set(c.x, .5 + c.top + 1, c.z); show = show && compShow.has(l.id); }
    else if (l.kind === 'edge') show = show && cp.distanceTo(l.anchor) < 150;
    place(l, show, W, H);
  });
  Object.values(city.figs).forEach(f => {
    const l = f.lbl; l.anchor.set(f.g.position.x, .5 + (f.boss ? 4.7 : 4.3), f.g.position.z); const d = cp.distanceTo(l.anchor);
    const full = d < 45 || f.boss && d < 120 || (hover && hover.key === 'job:' + f.j.id) || (S.sel && S.sel.id === f.j.id); l.el.classList.toggle('c3full', !!full);
    place(l, cfg.labels && d < 230, W, H);
  });
}
const _rc = new THREE.Raycaster(), _dir = new V3();
function occluded(l, ts) {                                  // Schild hinter einem naeheren Gebaeude/Bauteil verstecken (alle 150 ms neu geprueft)
  if (l.occAt && ts - l.occAt < 150) return l.occ; l.occAt = ts;
  _dir.copy(l.anchor).sub(camera.position); const dist = _dir.length(); _dir.normalize(); _rc.set(camera.position, _dir); _rc.far = dist - 2.5;
  const own = l.kind === 'node' ? l.id : null, hit = _rc.intersectObjects(city.pick, false).find(h => { const p = h.object.userData.pick; return !(p.type === 'node' && p.id === own); });
  return l.occ = !!hit;
}
function place(l, show, W, H) {
  if (show && l.kind !== 'edge' && occluded(l, performance.now())) show = false;
  if (show) { _v.copy(l.anchor).project(camera); show = _v.z < 1 && _v.z > -1 && Math.abs(_v.x) < 1.15 && Math.abs(_v.y) < 1.2; }
  if (!show) { if (l.vis) { l.el.style.display = 'none'; l.vis = false; } return; }
  if (!l.vis) { l.el.style.display = ''; l.vis = true; }
  const d = camera.position.distanceTo(l.anchor), k = l.kind === 'node' ? clamp(95 / d * (S.sel ? 1 : 1), .5, 1) : l.kind === 'fig' ? clamp(70 / d, .7, 1) : 1;
  l.el.style.transform = `translate(${((_v.x + 1) / 2 * W).toFixed(1)}px,${((1 - _v.y) / 2 * H).toFixed(1)}px) translate(-50%,-100%) scale(${k.toFixed(2)})`;
  l.el.style.transformOrigin = '50% 100%'; if (l.kind === 'node') l.el.classList.toggle('c3far', d > 210);
  l.el.style.zIndex = String(Math.round((1 - _v.z) * 1000));
}

/* ================================================================== Datenfluss (Teilchen und Aufleuchten) */
let glowSprite;
function emit3d(ids, hex, opt = {}) {
  if (!city || ids.length < 2 || city.parts.length > 60) return;
  const pts = []; let prev = ids[0];
  for (let i = 1; i < ids.length; i++) { const a = ids[i - 1], b = ids[i]; if (!city.nodes[a] || !city.nodes[b]) { continue; } const e = S.topo.edges.find(q => (q.a === a && q.b === b) || (q.a === b && q.b === a)); let seg;
    if (e && (e.type || 'link') !== 'link') { const rd = city.roads.find(r => r.svc && r.key === [e.a, e.b].sort().join('|')); seg = rd ? Array.from({ length: 21 }, (_, k) => rd.curve.getPoint(k / 20)).map(p => [p.x, p.y, p.z]) : null; if (seg && e.a !== a) seg.reverse(); }
    if (!seg) { const p2 = roadPts(a, b).map(p => [p[0], .5 + 2.2, p[1]]); seg = p2; }
    if (!pts.length) pts.push(...seg); else pts.push(...seg.slice(1)); prev = b; }
  if (pts.length < 2) return;
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  const col = new Col(hex), sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); sp.scale.setScalar((opt.r || 7) * .55); city.g.add(sp);
  const trail = Array.from({ length: 7 }, (_, i) => { const t = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .5 - i * .06 })); t.scale.setScalar((opt.r || 7) * .42 * (1 - i * .1)); city.g.add(t); return t; });
  const p = { pts, cum, d: 0, sp, trail, speed: (opt.speed || 520) * SC * 1.7, dest: ids[ids.length - 1], hex, hist: [] };
  city.parts.push(p);
  for (let i = 1; i < ids.length; i++) (city.traffic ||= {})[[ids[i - 1], ids[i]].sort().join('|')] = performance.now();
}
function pulse3d(id, hex) {
  if (!city || !city.nodes[id]) return; const o = city.nodes[id]; o.flash = 1;
  const m = new THREE.Mesh(new THREE.RingGeometry(1, 1.25, 48), new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); m.rotation.x = -Math.PI / 2; m.position.set(o.x, .8, o.z); city.g.add(m); city.fx.push({ m, t: 0, r: Math.max(o.w, o.d) * .6 + 2 });
}
function stepFx(dt) {
  if (!city) return; const now = performance.now();
  for (let i = city.parts.length - 1; i >= 0; i--) {
    const p = city.parts[i]; p.d += p.speed * dt; const L = p.cum[p.cum.length - 1];
    if (p.d >= L) { city.g.remove(p.sp); p.trail.forEach(t => city.g.remove(t)); p.sp.material.dispose(); p.trail.forEach(t => t.material.dispose()); city.parts.splice(i, 1); pulse3d(p.dest, p.hex); continue; }
    const at = d => { let k = 1; while (k < p.cum.length - 1 && p.cum[k] < d) k++; const f = clamp((d - p.cum[k - 1]) / (p.cum[k] - p.cum[k - 1] || 1), 0, 1), a = p.pts[k - 1], b = p.pts[k]; return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)]; };
    const q = at(p.d); p.sp.position.set(q[0], q[1], q[2]); p.trail.forEach((t, i2) => { const r = at(Math.max(0, p.d - (i2 + 1) * 2.2)); t.position.set(r[0], r[1], r[2]); });
  }
  for (let i = city.fx.length - 1; i >= 0; i--) { const f = city.fx[i]; f.t += dt / 1.1; if (f.t >= 1) { city.g.remove(f.m); f.m.geometry.dispose(); f.m.material.dispose(); city.fx.splice(i, 1); continue; } f.m.scale.setScalar(f.r * (1 + f.t * 1.6)); f.m.material.opacity = (1 - f.t) * .8; }
  city.roads.forEach(r => {
    if (r.svc) { const a = (city.traffic || {})[r.key]; const k = a ? clamp(1 - (now - a) / 1800, 0, 1) : 0; r.line.material.color.setRGB(lerp(.29, .55, k), lerp(.42, .75, k), lerp(.6, 1, k)); return; }
    const a = (city.traffic || {})[r.key], k = a ? clamp(1 - (now - a) / 1800, 0, 1) : 0, base = r.on ? [.16, .26, .46] : [.07, .1, .17];
    r.mats.forEach(m => m.color.setRGB(lerp(base[0], .45, k), lerp(base[1], .75, k), lerp(base[2], 1, k)));
  });
}

/* ================================================================== Auftragsverkehr: Claude faehrt auf den Strassen */
let dashTex, carGeo;
function laneTex() {
  if (dashTex) return dashTex;
  dashTex = canvasTex(64, 8, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w * .55, h); }); dashTex.wrapS = dashTex.wrapT = THREE.RepeatWrapping; return dashTex;
}
function carMesh(hex) {
  if (!carGeo) carGeo = { body: new THREE.BoxGeometry(1.3, .55, 2.6), cab: new THREE.BoxGeometry(1.05, .5, 1.3), lamp: new THREE.BoxGeometry(.3, .22, .08), top: new THREE.BoxGeometry(.6, .1, .8) };
  const col = new Col(hex), g = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: 0x050810, emissive: col, emissiveIntensity: 1.6 });
  const a = new THREE.Mesh(carGeo.body, body); a.position.y = .55; const b = new THREE.Mesh(carGeo.cab, new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(.25), roughness: .4 })); b.position.set(0, 1.08, -.2);
  g.add(a, b); g.traverse(o => o.castShadow = false); return g;
}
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
function syncLanes() {
  if (!city || !S.jobs) return;
  const run = Object.values(S.jobs).filter(j => j.state === 'run' && (j.targets || []).some(t => t !== S.home && S.N[t])).slice(0, 14), sig = run.map(j => j.id + ':' + (j.targets || []).join(',')).join('|');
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
}
function stepLanes(dt) {
  if (!city || !city.lanes) return;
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
    o.nextPing = (o.nextPing ?? 0) - dt; if (o.nextPing <= 0) { o.nextPing = 1.7; pulse3d(o.id, hex); }
    if (!o.sparks) o.sparks = Array.from({ length: 7 }, (_, i) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: hex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.scale.setScalar(1.8); s.userData.i = i; city.g.add(s); return s; });
    o.sparks.forEach(s => { const i = s.userData.i, p = (clock * .42 + i / 7 + (hash(o.id) % 5) / 5) % 1; s.visible = true; s.material.color.set(hex); s.material.opacity = 1 - p; s.position.set(o.x + Math.sin(i * 2.3 + o.x) * o.w * .3, .5 + o.h + 1 + p * 11, o.z + Math.cos(i * 1.7 + o.x) * o.d * .3); });
  });
}

/* ================================================================== Hauptschleife */
// Laeuft die Ansicht auf einem langsamen Rechner (Software-Rendering, viel Last), wird sie von selbst leichter: erst ohne Schatten, dann mit weniger Pixeln.
let autoLevel = 0, emaMs = 16, emaN = 0, pixelBase = 0;
function autoQuality(raw) {
  if (raw > .5) return;                                                       // Pause (anderer Tab) zaehlt nicht
  emaMs = emaMs * .93 + raw * 1000 * .07; emaN++;
  if (emaN < 90 || emaMs < 45 || autoLevel >= 3) return;
  autoLevel++; emaN = 0; emaMs = 16;
  if (autoLevel === 1) syncHud();
  else { pixelBase = pixelBase || Math.min(devicePixelRatio || 1, 2); renderer.setPixelRatio(autoLevel === 2 ? Math.min(pixelBase, 1) : .7); resize(); }
}
let sun, hemi;
function frame(ts) {
  raf = requestAnimationFrame(frame); if (!active || !city) return;
  const t = ts / 1000, raw = t - lastT || .016, dt = Math.min(.25, raw); lastT = t; clock += dt; autoQuality(raw);
  stepCamera(dt); stepFx(dt); stepLanes(dt); stepWork(dt);
  Object.values(city.nodes).forEach(o => {
    o.ctx.anims.forEach(a => a(clock, dt, o.rt)); o.flash = Math.max(0, o.flash - dt * 1.6);
    const lv = o.rt.level, base = lv * (1 + o.flash * 1.4) * (o.rt.busy ? 1 + .12 * Math.sin(clock * 5) : 1);
    o.ctx.lights.forEach(l => l.m.emissiveIntensity = l.base * base);
    if (o.beacon.visible) { o.beacon.position.y = o.h + 4 + Math.sin(clock * 3) * .5; o.beacon.scale.setScalar(1 + .25 * Math.sin(clock * 6)); }
  });
  Object.values(city.comps).forEach(c => { const pulse = c.state === 'down' ? .6 + .4 * Math.sin(clock * 6) : 1; c.lamp.material.emissiveIntensity = (c.state === 'idle' ? .5 : 2.4) * pulse; });
  Object.values(city.figs).forEach(f => {
    const p = f.pos, tg = f.target; if (!p || !tg) return; const dx = tg[0] - p[0], dz = tg[1] - p[1], dd = Math.hypot(dx, dz);
    if (dd > .05) { const st = Math.min(dd, dt * (10 + dd * .7)); p[0] += dx / dd * st; p[1] += dz / dd * st; f.moving = true; f.g.rotation.y = Math.atan2(dx, dz); } else f.moving = false;
    const wait = f.j.state === 'wait', b = wait ? 0 : Math.abs(Math.sin(clock * (f.moving ? 9 : 3) + f.ph)) * (f.moving ? .5 : .22);
    f.g.position.set(p[0], .5 + b, p[1]); if (f.boss) { f.body.rotation.y += dt * 1.4; if (f.g.userData.ring) f.g.userData.ring.rotation.z += dt; }
  });
  const sc = city.sel; if (sc) { const fg = sc.fig; if (fg) { sc.x = fg.g.position.x; sc.z = fg.g.position.z; city.selRing.position.set(sc.x, .7, sc.z); city.selBeam.position.x = sc.x; city.selBeam.position.z = sc.z; } city.selRing.material.opacity = .65 + .3 * Math.sin(clock * 4); city.selRing.rotation.z += dt; city.selBeam.material.opacity = .26 + .1 * Math.sin(clock * 3); }
  if (cfg.cam === 'free' && locked) { if (!mouse.hoverAt || ts - mouse.hoverAt > 90) { mouse.hoverAt = ts; setHover(pickAt(0, 0, true)); } }
  else if (mouse.inside && !mouse.dragging && (!mouse.hoverAt || ts - mouse.hoverAt > 70)) { mouse.hoverAt = ts; setHover(pickAt(mouse.x, mouse.y)); }
  if (hover) { const tip = $q('#c3tip'); if (locked) { tip.style.left = innerWidth / 2 + 28 + 'px'; tip.style.top = innerHeight / 2 + 18 + 'px'; } else { tip.style.left = Math.min(innerWidth - 400, mouse.x + 22) + 'px'; tip.style.top = Math.min(innerHeight - 200, mouse.y + 18) + 'px'; } }
  renderer.render(scene, camera); updateLabels();
  if (!frame.m || ts - frame.m > 120) { frame.m = ts; drawMap(); }
}
function resize() { if (!renderer) return; const c = $q('#c3'), w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }

/* ================================================================== Start / Verknuepfung mit der 2D-Oberflaeche */
function init() {
  ensureDom();
  const cv = canvasEl();
  renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.shadowMap.enabled = cfg.shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  scene = new THREE.Scene(); scene.background = new Col(0x05080f); scene.fog = new THREE.FogExp2(0x060a14, .0019);
  camera = new THREE.PerspectiveCamera(cfg.fov, 1.6, .3, 2200); root = new THREE.Group(); scene.add(root);
  hemi = new THREE.HemisphereLight(0x8aa4ff, 0x0a0f1c, .85); scene.add(hemi); scene.add(new THREE.AmbientLight(0x6f86c8, .35));
  sun = new THREE.DirectionalLight(0xb8ccff, 1.25); sun.position.set(-120, 220, -60); sun.target.position.set(220, 0, 100); scene.add(sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -260; sc.right = 260; sc.top = 170; sc.bottom = -170; sc.near = 10; sc.far = 700; sun.shadow.bias = -.0006; sun.shadow.normalBias = .4;
  const r = rng(99), sp = new Float32Array(1800 * 3); for (let i = 0; i < 1800; i++) { const a = r() * 6.283, e = Math.acos(1 - r() * .95), R = 1500; sp[i * 3] = Math.cos(a) * Math.sin(e) * R + 220; sp[i * 3 + 1] = Math.cos(e) * R * .9 + 40; sp[i * 3 + 2] = Math.sin(a) * Math.sin(e) * R + 100; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xbcd0ff, size: 3.2, sizeAttenuation: false, fog: false, transparent: true, opacity: .7 })));
  ['pointerdown', 'wheel', 'keydown'].forEach(ev => addEventListener(ev, () => { lastInput = performance.now(); }, true));
  bindInput(); bindHud(); new ResizeObserver(resize).observe($q('#c3')); window.addEventListener('resize', resize);
  ready = true; syncHud();
}

function wrapGlobals() {
  if (wrapGlobals.done) return; wrapGlobals.done = true;
  const _select = select; select = sel => { _select(sel); if (active) { syncSelection(); if (!internalPick && sel && city && city.sel) setTimeout(focusSelection, 0); } };
  const _onTick = onTick; onTick = t => { _onTick(t); if (active) { rebuildIfNeeded(); applyState(); syncFigures(); syncLanes(); syncSelection(); } };
  const _emit = emit; emit = (ids, h, o) => { _emit(ids, h, o); if (active) emit3d(ids, h, o); };
  const _onEvent = onEvent; onEvent = e => { _onEvent(e); if (active && e && e.type === 'evt' && (e.kind === 'tool' || e.kind === 'spawn' || e.kind === 'msg') && !(e.targets || []).filter(t => S.N[t]).length) pulse3d(S.home, jcol(S.jobs[e.job] || {}) || '#8ab4ff'); };
  const _np = nodePanel; nodePanel = id => { const c = S.sel && S.sel.type === 'node' && S.sel.id === id && S.sel.comp && S.comp[S.sel.comp]; return (c ? compCard(c) : '') + _np(id); };
  const _applyMode = applyMode; applyMode = function () { _applyMode.apply(this, arguments); if (active) { rebuildIfNeeded(); } };
}
function compCard(c) {
  const n = S.N[c.node], s = S.nodes[c.node] || { state: 'unknown', comp: {}, compinfo: {} }, f = figuresAt(c.node).comps[c.id] || [];
  return `<div class="compcard" style="--cc:${n.color}"><h3>Bauteil</h3><div class="comps">${compRows({ components: [Object.assign({}, c, { group: null })] }, s).replace('compact', '')}</div>${c.link ? `<div class="lnks"><a class="lnk" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer" title="${esc(c.link)}">${icon('open', 13)}Web-Zugang öffnen</a></div>` : ''}${f.length ? `<div class="figs" style="margin:8px 0">${f.map(e => figure(e.j, e.via)).join('')}</div>` : ''}<div class="sub" style="margin:6px 0 0">Gehört zu <b>${esc(nlabel(c.node))}</b> – darunter alles zum Gerät.</div></div>`;
}
function rebuildIfNeeded() {
  if (!S.topo || !ready) return;
  const key = (S.simple ? 's' : 't') + JSON.stringify(S.topo.nodes.map(n => n.id)) + S.topo.nodes.reduce((a, n) => a + (n.components || []).length, 0);
  if (!city || key !== built) { document.querySelectorAll('#c3lbl .c3l').forEach(e => e.remove()); buildCity(); overviewOnce(); }
}
let didOverview = false;
function overviewOnce() { if (didOverview) return; didOverview = true; overview(); Object.assign(rts, goal); rts.dist = goal.dist * 1.8; rts.yaw = goal.yaw - .9; rts.pitch = .45; placeCamera(0); }

export function enter() {
  if (active) return;
  if (!ready) { try { init(); } catch (e) { console.error(e); document.body.classList.remove('v3d'); alert('3D-Ansicht nicht möglich: ' + e.message); return false; } }
  wrapGlobals(); active = true; lastT = performance.now() / 1000; const c = $q('#c3'); c.hidden = false;
  const tk = $q('#ticker'); if (tk && tk.parentElement !== c) { c.appendChild(tk); }
  document.body.classList.add('v3d'); document.body.classList.toggle('v3d-fs', !!document.fullscreenElement);
  resize(); rebuildIfNeeded(); syncHud(); showHint(); if (cfg.cam === 'free') lockMouse(); if (!raf) raf = requestAnimationFrame(frame); return true;
}
export function leave() {
  if (!active) return; active = false; if (document.pointerLockElement) document.exitPointerLock(); cancelAnimationFrame(raf); raf = 0;
  $q('#c3').hidden = true; const tk = $q('#ticker'); if (tk && tk.parentElement !== world) world.appendChild(tk);
  document.body.classList.remove('v3d', 'v3d-fs'); setHover(null); layout(); fit();
}
export const isActive = () => active;

export const dbg = { rts, goal, free, cfg, setCam, overview, focusOn, setHover, get city() { return city; }, get camera() { return camera; }, get renderer() { return renderer; } };
