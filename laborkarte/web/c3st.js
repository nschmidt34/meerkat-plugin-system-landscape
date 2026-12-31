/* Laborkarte 3D – Setting "Raumstation". Dieselben Rechner, Bauteile, Leitungen und Helfer wie in der Stadt, aber als Stationen im Orbit:
   Claude Code hat eine eigene kleine Station mit dem Kristall, die Rechner zuhause sitzen auf einer grossen Ringstation, die Internetdienste auf einer
   gemeinsamen grossen Scheibe mit dem Internet-Knoten in der Mitte. Jeder Rechner/Dienst ist ein Modul, Bauteile haengen als Kapseln davor. Fast alles ist zu wenigen grossen Meshes
   zusammengefasst (Ziel: eingebaute Intel-Grafik). city3d.js ruft die Funktionen hier an den Stellen, an denen sonst die Stadt gebaut wird. */
import * as THREE from './vendor/three.module.min.js';
import { clamp, hash, rng, glowTex, canvasTex } from './c3kit.js';
import { createSpace } from './c3st_space.js';
import { createHighway } from './c3highway.js';
import { logo3d, hasLogo } from './c3logo.js';
import { turm, umland } from './c3ixp.js';
export { createSpace };

const V3 = THREE.Vector3, Col = THREE.Color, M4 = THREE.Matrix4, TAU = Math.PI * 2;
const DECK = .45;
const polar = (a, r) => [Math.sin(a) * r, Math.cos(a) * r];

/* Farben (linear) */
const H1 = [.50, .55, .63], H2 = [.25, .29, .37], H3 = [.075, .09, .13], H4 = [.135, .16, .22], GOLD = [.55, .38, .10], SOLAR = [.025, .055, .17], SOLAR2 = [.10, .19, .42];
const WIN = [2.3, 1.75, .95], COOL = [.75, 1.55, 2.5];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rgb = c => [c.r, c.g, c.b];

/* ------------------------------------------------------------------ Baukasten: viele Teile -> eine Geometrie mit Farben je Ecke */
const UNIT = {};
const unit = (key, make) => UNIT[key] ||= make();
export class Parts {
  constructor() { this.list = []; this.m = new M4(); }
  at(m) { this.m = m || new M4(); return this; }
  add(geo, col, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const t = new M4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(sx, sy, sz));
    this.list.push({ geo, col, m: new M4().multiplyMatrices(this.m, t), own: this.own }); return this;
  }
  box(w, h, d, x, y, z, col, ry = 0, rx = 0, rz = 0) { return this.add(unit('box', () => new THREE.BoxGeometry(1, 1, 1)), col, x, y, z, rx, ry, rz, w, h, d); }
  cyl(rt, rb, h, x, y, z, col, seg = 16, rx = 0, ry = 0, rz = 0) { return this.add(unit('cyl' + seg + '|' + (rt / rb).toFixed(3), () => new THREE.CylinderGeometry(rt / rb, 1, 1, seg)), col, x, y, z, rx, ry, rz, rb, h, rb); }
  sph(r, x, y, z, col, seg = 16, sy = 1) { return this.add(unit('sph' + seg, () => new THREE.SphereGeometry(1, seg, Math.max(6, seg * .6 | 0))), col, x, y, z, 0, 0, 0, r, r * sy, r); }
  dome(r, x, y, z, col, seg = 20, sy = 1) { return this.add(unit('dome' + seg, () => new THREE.SphereGeometry(1, seg, Math.max(5, seg * .35 | 0), 0, TAU, 0, Math.PI / 2)), col, x, y, z, 0, 0, 0, r, r * sy, r); }
  tor(R, t, x, y, z, col, rx = Math.PI / 2, ry = 0, rz = 0, seg = 48, arc = TAU) { return this.add(unit(['tor', (t / R).toFixed(4), seg, arc].join('|'), () => new THREE.TorusGeometry(1, t / R, 6, seg, arc)), col, x, y, z, rx, ry, rz, R, R, R); }
  /* Fensterband um einen stehenden Zylinder */
  band(r, y, n, col, w = .9, h = .55, x = 0, z = 0, skip = .28, seed = 1) {
    const q = rng(seed + (r * 97 | 0) + (y * 31 | 0));
    for (let i = 0; i < n; i++) { if (q() < skip) continue; const a = i / n * TAU; this.box(w, h, .18, x + Math.sin(a) * r, y, z + Math.cos(a) * r, col, a); }
    return this;
  }
  get empty() { return !this.list.length; }
  geometry() {
    let nv = 0, ni = 0;
    for (const p of this.list) { nv += p.geo.attributes.position.count; ni += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const v = new V3(), nm = new THREE.Matrix3();
    let ov = 0, oi = 0;
    for (const p of this.list) {
      const a = p.geo.attributes.position, b = p.geo.attributes.normal; nm.getNormalMatrix(p.m);
      for (let i = 0; i < a.count; i++) {
        v.fromBufferAttribute(a, i).applyMatrix4(p.m); pos[(ov + i) * 3] = v.x; pos[(ov + i) * 3 + 1] = v.y; pos[(ov + i) * 3 + 2] = v.z;
        v.fromBufferAttribute(b, i).applyMatrix3(nm).normalize(); nor[(ov + i) * 3] = v.x; nor[(ov + i) * 3 + 1] = v.y; nor[(ov + i) * 3 + 2] = v.z;
        col[(ov + i) * 3] = p.col[0]; col[(ov + i) * 3 + 1] = p.col[1]; col[(ov + i) * 3 + 2] = p.col[2];
      }
      if (p.geo.index) { const ix = p.geo.index.array; for (let i = 0; i < ix.length; i++) idx[oi++] = ix[i] + ov; } else for (let i = 0; i < a.count; i++) idx[oi++] = i + ov;
      ov += a.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); return g;
  }
}
export const hullMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .76, metalness: .34 });
export function glowMat() {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true }); let k = 1;
  Object.defineProperty(m, 'emissiveIntensity', { get: () => k, set: v => { k = v; m.color.setScalar(v); } });
  return m;
}
export const meshOf = (parts, mat) => new THREE.Mesh(parts.geometry(), mat);

/* ------------------------------------------------------------------ Module (lokal: Ursprung auf dem Deck, +z zeigt nach aussen) */
/* Dienste im Netz: statt eines Stationsmoduls das drehende Logo auf einem Sockel */
function logoModule({ H, G, A, ctx }) {
  H.cyl(7, 9, 3, 0, 1.5, 0, H2, 24); H.cyl(1.2, 2.4, 7, 0, 6, 0, H1, 10); G.tor(7.2, .25, 0, 3.1, 0, mul(COOL, 1.3)); G.tor(3.2, .2, 0, 9.6, 0, mul(COOL, 1.3));
  const l = logo3d({ logo: ctx.n.logo, size: 20, phase: hash(ctx.n.id) % 6 }); l.position.y = 21; ctx.g.add(l);
  return { w: 22, d: 22, h: 32 };
}
/* Autobahnschild: blaue Tafel mit weissem Rand, darauf der Name des Internet-Knotens */
const signs = new Map();
function ixpSign(name) {
  if (signs.has(name)) return signs.get(name);
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192;
  const g = cv.getContext('2d'); g.fillStyle = '#10458f'; g.fillRect(0, 0, 512, 192); g.strokeStyle = '#fff'; g.lineWidth = 8; g.beginPath(); g.roundRect(10, 10, 492, 172, 18); g.stroke();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 68px system-ui,sans-serif'; g.fillText(name, 256, 68, 460); g.font = '600 46px system-ui,sans-serif'; g.fillText('Internet  ↑', 256, 136, 460);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; signs.set(name, tex); return tex;
}
/* Ausfahrtschild an jedem Abzweig vom Ring: wohin es geht und wo der Dienst grob steht; von innen wie von aussen lesbar */
function ausfahrt(H, g, cx, cz, a, seite, name, ort) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 200;
  const k = cv.getContext('2d'); k.fillStyle = '#10458f'; k.fillRect(0, 0, 512, 200); k.strokeStyle = '#fff'; k.lineWidth = 8; k.beginPath(); k.roundRect(10, 10, 492, 180, 18); k.stroke();
  k.fillStyle = '#fff'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.font = '800 66px system-ui,sans-serif'; k.fillText(`${name} \u2197`, 256, 72, 456); k.font = '600 48px system-ui,sans-serif'; k.fillText(ort, 256, 144, 456);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const r = IXP_PAD + 28, x = Math.sin(a) * r + Math.cos(a) * seite, z = Math.cos(a) * r - Math.sin(a) * seite, Y = 6.2;
  for (const d of [-4.2, 4.2]) H.box(.45, Y, .45, x + Math.cos(a) * d, Y / 2, z - Math.sin(a) * d, H3, a);
  const geo = new THREE.PlaneGeometry(11.5, 4.5), mat = new THREE.MeshBasicMaterial({ map: tex });
  for (const n of [a, a + Math.PI]) {
    const m = new THREE.Mesh(geo, mat); m.position.set(cx + x + Math.sin(n) * .12, Y + 1.6, cz + z + Math.cos(n) * .12); m.rotation.y = n; m.userData.noBatch = true; g.add(m);
  }
  return { x: cx + x, y: Y + 1.6, z: cz + z, w: a };            // w: nach aussen
}
/* Schilderbruecke quer ueber den Ring bei Winkel a; inner/outer: Stuetzen innen und aussen neben der Fahrbahn */
function gantry(H, G, g, cx, cz, a, inner, outer, name) {
  const sx = Math.sin(a), sz = Math.cos(a), mid = (inner + outer) / 2, ry = a - Math.PI / 2, Y = 13;
  for (const r of [inner, outer]) H.box(.9, Y, .9, sx * r, Y / 2, sz * r, H3, ry);
  H.box(outer - inner + 1, .8, .8, sx * mid, Y, sz * mid, H2, ry); H.box(outer - inner + 1, .5, .5, sx * mid, Y - 1.6, sz * mid, H2, ry);
  G.sph(.6, sx * inner, Y + 1, sz * inner, [2.2, 1.5, .4], 8); G.sph(.6, sx * outer, Y + 1, sz * outer, [2.2, 1.5, .4], 8);
  const geo = new THREE.PlaneGeometry(15, 5.6), mat = new THREE.MeshBasicMaterial({ map: ixpSign(name) }), tafeln = [];
  for (const side of [0, Math.PI]) {
    const m = new THREE.Mesh(geo, mat), n = a + Math.PI / 2 + side;
    m.position.set(cx + sx * mid + Math.sin(n) * .55, .5 + Y + 1.2, cz + sz * mid + Math.cos(n) * .55); m.rotation.y = n; m.userData.noBatch = true; g.add(m);
    tafeln.push({ x: m.position.x, y: m.position.y, z: m.position.z, w: n });      // w: wohin die Schrift zeigt
  }
  return tafeln;
}
const ICON_KIND = { brain: 'hub', router: 'router', laptop: 'cupola', gpu: 'reactor', server: 'vault', mini: 'iss', printer: 'fab', board: 'probe', globe: 'globe', cloud: 'shield', cloudserver: 'habitat', disk: 'cargo', mail: 'mail', git: 'yard', spark: 'spire', pulse: 'radar' };
function solarWing(H, x, y, z, len, wid, ry = 0, n = 4) {
  const c = Math.cos(ry), s = Math.sin(ry);
  H.box(len, .22, .22, x, y, z, H2, ry);
  for (let i = 0; i < n; i++) { const t = (i + .5) / n * len - len / 2; for (const side of [-1, 1]) { const u = side * (wid / 4 + .2); H.box(len / n * .9, .14, wid / 2, x + c * t + s * u, y, z - s * t + c * u, i % 2 ? SOLAR2 : SOLAR, ry); } }
}
const MOD = {
  hub({ H, G, A, ctx }) {                                  // die Claude-Station: gross das drehende Zeichen, schwebend ueber einem gestuften Sockel
    H.cyl(20, 25, 3, 0, 1.5, 0, H2, 6); H.cyl(12, 17, 5, 0, 5.5, 0, H4, 6);
    G.tor(20.4, .45, 0, 3.1, 0, mul(A, 1.3), Math.PI / 2, 0, 0, 6); G.tor(12.4, .4, 0, 8.1, 0, mul(A, 1.7), Math.PI / 2, 0, 0, 6);
    const Y = 54, soft = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(13, 9, 26, 6, 1, true), new THREE.MeshBasicMaterial({ ...soft, color: 0xe8825f, opacity: .14, side: THREE.DoubleSide }));
    beam.position.y = 21;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ ...soft, map: glowTex(), color: 0xff9466, opacity: .5 }));
    halo.position.y = Y; halo.scale.setScalar(108);
    const l = logo3d({ logo: 'claude', size: 68, front: 1.2, side: 0xc9c2c8,          // dreht sich wie ein Rad und schwenkt nur: nie nur die schmale Kante
      motion: (o, s) => { o.rotation.z = -s * .45; o.rotation.y = Math.sin(s * .55) * .65; } }); l.position.y = Y;
    const orbit = new THREE.Group(), tilt = new THREE.Group(); tilt.position.y = Y; tilt.rotation.z = .3; tilt.add(orbit);
    const bright = new THREE.MeshBasicMaterial({ color: new Col(2.6, 1.3, .8) });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(47, .4, 6, 72), bright); ring.rotation.x = Math.PI / 2;
    orbit.add(ring);
    for (const a of [0, Math.PI]) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(2.6, 1), bright); m.position.set(Math.sin(a) * 47, 0, Math.cos(a) * 47); orbit.add(m); }
    for (const o of [beam, halo, tilt]) { o.traverse(q => { q.userData.noBatch = true; }); ctx.g.add(o); }
    ctx.g.add(l);
    let turn = 0;
    ctx.anims.push((t, dt, rt) => {                        // schwebt und atmet; arbeitet Claude, kreist der Ring schneller
      const bob = Math.sin(t * 1.3) * 2.4;
      l.position.y = halo.position.y = tilt.position.y = Y + bob;
      orbit.rotation.y = turn += dt * (rt && rt.busy ? 1.4 : .45);
      halo.material.opacity = .44 + .12 * Math.sin(t * 2.1);
    });
    return { w: 40, d: 40, h: 92, pad: 0 };
  },
  router(k) {
    const { H, G, A, mov } = k;
    H.cyl(4.6, 5.6, 6, 0, 3, 0, H1, 8); G.band(5.15, 3.4, 20, WIN); G.tor(5, .2, 0, 6.1, 0, A);
    H.cyl(.5, 1, 12, 0, 12, 0, H2, 8); G.sph(.7, 0, 18.4, 0, mul(A, 2));
    for (let i = 0; i < 3; i++) {
      const D = new Parts(); D.cyl(3.4, .9, 1.3, 0, 0, 1.4, H1, 24, Math.PI / 2); D.cyl(.14, .14, 3, 0, 0, 2.6, H2, 6, Math.PI / 2);
      const L = new Parts(); L.sph(.45, 0, 0, 4.1, mul(A, 2.4), 10); L.tor(3.35, .12, 0, 0, 2.05, A, 0, 0, 0, 32);
      const a = i * TAU / 3, x = Math.sin(a) * 6.6, z = Math.cos(a) * 6.6, y = 9 + i * 1.6;
      H.box(.5, .5, 6.4, x / 2, y, z / 2, H2, a);
      const g = new THREE.Group(); g.position.set(x, y, z); g.add(mov(D, 'hull'), mov(L, 'glow')); k.ctx.g.add(g);
      k.ctx.anims.push(t => { g.rotation.set(-.55 + .2 * Math.sin(t * .23 + i * 2), a + .5 * Math.sin(t * .17 + i), 0, 'YXZ'); });
    }
    return { w: 20, d: 20, h: 19 };
  },
  cupola(k) {
    const { H, G, A } = k;
    H.cyl(7, 7.6, 6.5, 0, 3.25, 0, H1, 24); G.band(7.4, 2.4, 30, WIN); G.band(7.2, 4.7, 30, WIN);
    H.cyl(5.2, 6.8, 2, 0, 7.5, 0, H2, 24); G.dome(5, 0, 8.5, 0, mix(COOL, A, .5).map(x => x * .42), 24, .85);
    for (let i = 0; i < 6; i++) H.tor(5.05, .2, 0, 8.5, 0, H1, 0, i * Math.PI / 6, 0, 24, Math.PI);
    solarWing(H, -13, 5.5, 0, 10, 6); solarWing(H, 13, 5.5, 0, 10, 6);
    G.tor(7.45, .22, 0, 6.55, 0, A);
    return { w: 24, d: 17, h: 14 };
  },
  reactor(k) {
    const { H, G, A, mov } = k;
    H.cyl(6, 7.5, 4, 0, 2, 0, H2, 12); G.band(6.9, 2.1, 24, WIN);
    G.cyl(2.7, 2.7, 14, 0, 11, 0, mul(mix(A, COOL, .35), 1.5), 16);
    for (let i = 0; i < 4; i++) { H.tor(3.4, .55, 0, 6.5 + i * 3.4, 0, H3, Math.PI / 2, 0, 0, 28); }
    H.cyl(4.4, 4.4, 2.4, 0, 19.2, 0, H1, 12); G.sph(1.2, 0, 21.3, 0, mul(A, 2.6));
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; H.box(.35, 13, 5.4, Math.sin(a) * 7.4, 10.5, Math.cos(a) * 7.4, i % 2 ? H1 : H4, a); G.box(.42, 12, .3, Math.sin(a) * 10.15, 10.5, Math.cos(a) * 10.15, A, a); }
    const R = new Parts(); R.tor(12.4, .75, 0, 0, 0, mul(A, 1.7), Math.PI / 2, 0, 0, 72);
    const B = new Parts(); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; B.box(2.6, 2.2, 2.2, Math.sin(a) * 12.4, 0, Math.cos(a) * 12.4, H1, a); }
    const g = new THREE.Group(); g.position.y = 11; g.add(mov(R, 'glow'), mov(B, 'hull')); k.ctx.g.add(g);
    k.ctx.anims.push((t, dt, rt) => { g.rotation.y = t * .5; g.rotation.z = .12 * Math.sin(t * .4); });
    return { w: 26, d: 26, h: 23 };
  },
  vault(k) {
    const { H, G, A } = k;
    for (let i = 0; i < 4; i++) {
      const r = 8.6 - i * .9, y = i * 5.6;
      H.cyl(r, r, 4.7, 0, y + 2.35, 0, i % 2 ? H4 : H1, 6); G.cyl(r - .6, r - .6, .9, 0, y + 5.15, 0, mul(A, 1.3), 6);
      G.band(r * .9, y + 2.6, 24, i % 2 ? COOL : WIN, .7, .45, 0, 0, .35, i);
    }
    H.cyl(.25, .7, 8, 0, 26, 0, H2, 6); G.sph(.55, 0, 30.3, 0, mul(A, 2.6));
    return { w: 18, d: 17, h: 27 };
  },
  iss(k) {
    const { H, G, A } = k;
    for (const x of [-3.5, 3.5]) H.box(1, 4.4, 1, x, 2.2, 0, H2);
    H.cyl(3.4, 3.4, 15, 0, 6.6, 0, H1, 16, 0, 0, Math.PI / 2);
    for (const x of [-6, -2, 2, 6]) H.tor(3.5, .28, x, 6.6, 0, H2, 0, Math.PI / 2, 0, 24);
    for (const x of [-4, 0, 4]) for (const s of [-1, 1]) G.box(1.5, .8, .3, x, 7.2, s * 3.38, WIN);
    G.sph(1.4, -8.2, 6.6, 0, mul(A, 1.2)); G.sph(1.4, 8.2, 6.6, 0, mul(A, 1.2));
    H.box(.5, 5, .5, 0, 11.5, 0, H2); solarWing(H, 0, 14, 0, 26, 7, 0, 6);
    return { w: 19, d: 10, h: 15 };
  },
  fab(k) {
    const { H, G, A, mov } = k;
    for (const x of [-7, 7]) for (const z of [-6, 6]) H.box(.9, 13, .9, x, 6.5, z, H1);
    for (const y of [13, 7]) { for (const z of [-6, 6]) H.box(14.9, .7, .7, 0, y, z, H2); for (const x of [-7, 7]) H.box(.7, .7, 12.7, x, y, 0, H2); }
    H.box(13, 1.6, 11, 0, .8, 0, H3); G.box(10.5, .25, 8.5, 0, 1.72, 0, mul(mix([1, .45, .1], A, .25), 1.1));
    for (const z of [-6, 6]) G.box(13, .22, .22, 0, 13.5, z, A);
    const Hd = new Parts(); Hd.box(2.6, 2, 2.6, 0, 0, 0, H1); Hd.box(14, .5, .5, 0, 1, 0, H2);
    const L = new Parts(); L.cyl(.12, .5, 3, 0, -2.4, 0, [3, 1.4, .3], 8);
    const g = new THREE.Group(); g.position.y = 10.5; g.add(mov(Hd, 'hull'), mov(L, 'glow')); k.ctx.g.add(g);
    k.ctx.anims.push((t, dt, rt) => { const on = rt && (rt.busy || (rt.printer && /run/i.test(String(rt.printer.state || rt.printer)))); g.position.z = Math.sin(t * (on ? 1.6 : .25)) * 4; g.position.y = 10.5 + Math.sin(t * (on ? .7 : .1)) * 1.6; });
    k.ship(H, G, 0, 4.2, 0, 1.5);
    return { w: 17, d: 15, h: 15 };
  },
  probe(k) {
    const { H, G, A, mov } = k;
    H.box(8, 6, 8, 0, 3, 0, GOLD); G.box(6, .6, .25, 0, 4.2, 4.08, COOL); G.box(6, .6, .25, 0, 2.2, 4.08, COOL);
    H.cyl(.3, .3, 9, 0, 10.5, 0, H2, 6);
    for (let i = 0; i < 3; i++) { const a = i * TAU / 3 + .5; H.box(.25, .25, 9, Math.sin(a) * 4.5, 8, Math.cos(a) * 4.5, H2, a); G.sph(.7, Math.sin(a) * 9.2, 8, Math.cos(a) * 9.2, mul(A, 2), 10); }
    const D = new Parts(); D.cyl(4, 1, 1.5, 0, 0, 0, H1, 24);
    const d = mov(D, 'hull'); d.position.y = 15.4; k.ctx.anims.push(t => { d.rotation.set(.45, t * .25, 0, 'YXZ'); });
    return { w: 17, d: 15, h: 17 };
  },
  globe(k) {
    const { H, G, A, mov } = k;
    H.cyl(3.4, 6, 7, 0, 3.5, 0, H2, 12); G.band(4.9, 3.6, 18, WIN);
    H.sph(9.2, 0, 16.5, 0, H4, 32);
    for (const [y, c] of [[-5.5, .7], [0, 1.3], [5.5, .7]]) G.tor(Math.sqrt(9.35 ** 2 - y * y), .24, 0, 16.5 + y, 0, mul(mix(A, COOL, .4), c), Math.PI / 2, 0, 0, 56);
    for (let i = 0; i < 4; i++) G.tor(9.33, .14, 0, 16.5, 0, mul(COOL, .55), 0, i * Math.PI / 4, 0, 56);
    const R = new Parts(); R.tor(14, .35, 0, 0, 0, mul(A, 1.9), Math.PI / 2, 0, 0, 72); R.sph(1.5, 14, 0, 0, mul(COOL, 1.2), 12);
    const r = mov(R, 'glow'); r.position.y = 16.5; k.ctx.anims.push(t => { r.rotation.set(.45, t * .4, .12, 'YXZ'); });
    return { w: 22, d: 22, h: 27 };
  },
  shield(k) {
    const { H, G, A, mov } = k;
    H.cyl(10.5, 11.5, 3, 0, 1.5, 0, H1, 6); G.band(10.6, 1.6, 30, WIN);
    H.dome(8.2, 0, 3, 0, H4, 28);
    for (let i = 0; i < 6; i++) G.tor(8.3, .2, 0, 3, 0, mul(A, 1.5), 0, i * Math.PI / 6, 0, 32, Math.PI);
    for (let i = 1; i < 3; i++) G.tor(Math.cos(i * .48) * 8.3, .2, 0, 3 + Math.sin(i * .48) * 8.3, 0, mul(A, 1.5), Math.PI / 2, 0, 0, 48);
    const S_ = new Parts(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; S_.box(4.6, 5.5, .35, Math.sin(a) * 13.5, 0, Math.cos(a) * 13.5, mul(mix(A, COOL, .5), .75), a); }
    const s = mov(S_, 'glow'); s.position.y = 8.5; k.ctx.anims.push(t => { s.rotation.y = t * .18; s.position.y = 8.5 + Math.sin(t * .9) * .8; });
    return { w: 24, d: 24, h: 13 };
  },
  habitat(k) {
    const { H, G, A, mov } = k;
    let y = 0;
    for (const [r, h] of [[10.5, 11], [9, 10], [7, 9]]) {
      H.cyl(r, r, h, 0, y + h / 2, 0, H1, 28);
      for (let j = 0; j < Math.floor(h / 2.3); j++) G.band(r + .02, y + 1.5 + j * 2.2, Math.round(r * 4), j % 3 === 1 ? COOL : WIN, .85, .7, 0, 0, .3, j);
      y += h; H.cyl(r + .7, r + .7, .8, 0, y, 0, H2, 28); G.tor(r + .75, .18, 0, y + .45, 0, A);
    }
    H.dome(6.6, 0, y, 0, H4, 24, .6); H.cyl(.3, .8, 10, 0, y + 8, 0, H2, 6); G.sph(.7, 0, y + 13.4, 0, mul(A, 2.6));
    const R = new Parts(); R.tor(15, 1.15, 0, 0, 0, H1, Math.PI / 2, 0, 0, 72); for (let i = 0; i < 4; i++) { const a = i / 4 * TAU; R.box(.7, .7, 7, Math.sin(a) * 12, 0, Math.cos(a) * 12, H2, a); }
    const L = new Parts(); L.band(16.2, 0, 56, WIN, .8, .6, 0, 0, .2);
    const g = new THREE.Group(); g.position.y = 16; g.add(mov(R, 'hull'), mov(L, 'glow')); k.ctx.g.add(g);
    k.ctx.anims.push(t => { g.rotation.y = t * .16; });
    return { w: 26, d: 26, h: y + 8 };
  },
  cargo(k) {
    const { H, G, A } = k, q = rng(hash(k.n.id));
    const pal = [[.45, .12, .05], [.42, .30, .05], [.06, .25, .30], [.28, .30, .34], [.12, .28, .10]];
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) { const top = 1 + (q() * 3 | 0); for (let y = 0; y < top; y++) { H.box(5.2, 3.6, 5.2, x * 5.7, 1.9 + y * 3.8, z * 5.7, pal[q() * pal.length | 0]); G.box(3.4, .28, .2, x * 5.7, 3 + y * 3.8, z * 5.7 + 2.68, A); } }
    for (const x of [-9.5, 9.5]) H.box(.8, 17, .8, x, 8.5, 0, H1);
    H.box(20, 1, 1.4, 0, 17, 0, H1); G.box(18, .22, .22, 0, 16.3, 0, mul(A, 1.6));
    return { w: 21, d: 18, h: 18 };
  },
  mail(k) {
    const { H, G, A, mov } = k;
    H.cyl(7.5, 8.5, 4, 0, 2, 0, H1, 8); G.band(8.05, 2.1, 24, WIN);
    for (const s of [-1, 1]) {
      H.cyl(1.9, 1.9, 15, s * 3.4, 9.5, 1.2, H2, 14, .72);
      for (let i = 0; i < 4; i++) G.tor(2.02, .22, s * 3.4, 5.4 + i * 3.1, -2.4 + i * 2.75, mul(A, 1.6), Math.PI / 2 + .72, 0, 0, 20);
    }
    const P = new Parts(); P.sph(1.3, 0, 0, 0, mul(mix(A, COOL, .4), 2.2), 12);
    const p = mov(P, 'glow'); k.ctx.anims.push(t => { const u = (t * .16 + (hash(k.n.id) % 10) / 10) % 1; p.position.set((hash(k.n.id) & 1 ? 1 : -1) * 3.4, 9.5 + (u * 26 - 6) * .75, 1.2 + (u * 26 - 6) * .66); p.scale.setScalar(u < .06 || u > .94 ? .01 : 1); });
    return { w: 19, d: 18, h: 17 };
  },
  yard(k) {
    const { H, G, A } = k;
    for (const z of [-6.5, 0, 6.5]) { H.tor(10, .75, 0, 1, z, H1, 0, 0, 0, 36, Math.PI); G.tor(9.1, .2, 0, 1, z, mul(A, 1.6), 0, 0, 0, 36, Math.PI); }
    H.box(.8, .8, 14, 0, 11.7, 0, H2); H.box(20.5, 1.2, 17, 0, .6, 0, H3); G.box(17, .2, .3, 0, 1.3, 8.2, A); G.box(17, .2, .3, 0, 1.3, -8.2, A);
    k.ship(H, G, 0, 5.2, 0, 2.3);
    return { w: 23, d: 19, h: 13 };
  },
  spire(k) {
    const { H, G, A, mov } = k;
    H.cyl(8, 9.5, 3, 0, 1.5, 0, H2, 6); G.band(8.8, 1.6, 24, WIN);
    H.cyl(.4, 4.4, 27, 0, 16.5, 0, H1, 6);
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + Math.PI / 6; G.box(.3, 21, .3, Math.sin(a) * 2.6, 13.5, Math.cos(a) * 2.6, mul(A, 1.8), a, -.15); }
    const R = new Parts(); R.tor(8.5, .4, 0, 0, 0, mul(A, 2.2), Math.PI / 2, 0, 0, 64); R.tor(5.5, .3, 0, 5.5, 0, mul(A, 2.2), Math.PI / 2, 0, 0, 48); R.tor(3.2, .25, 0, 10, 0, mul(A, 2.2), Math.PI / 2, 0, 0, 36);
    const r = mov(R, 'glow'); k.ctx.anims.push(t => { r.position.y = 13 + Math.sin(t * .9) * 1.6; r.rotation.set(.1 * Math.sin(t * .5), t * .3, 0); });
    G.sph(1, 0, 31, 0, mul(A, 2.8));
    return { w: 20, d: 20, h: 31 };
  },
  radar(k) {
    const { H, G, A, mov } = k;
    H.cyl(6, 7, 4, 0, 2, 0, H1, 12); G.band(6.6, 2.1, 20, WIN);
    for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + .78; H.box(.6, 20, .6, Math.sin(a) * 2.5, 14, Math.cos(a) * 2.5, H2, a); }
    for (const y of [9, 16, 23]) H.tor(2.7, .28, 0, y, 0, H2, Math.PI / 2, 0, 0, 16);
    const D = new Parts(); D.box(17, 6, .6, 0, 3.5, 0, H1); D.box(1.4, 3.5, 1.4, 0, .5, 0, H2);
    const L = new Parts(); L.box(16, .35, .2, 0, 5.6, .42, mul(A, 2)); L.box(16, .35, .2, 0, 3.5, .42, mul(A, 1.4)); L.box(16, .35, .2, 0, 1.4, .42, mul(A, 2));
    const g = new THREE.Group(); g.position.y = 24; g.add(mov(D, 'hull'), mov(L, 'glow')); k.ctx.g.add(g);
    k.ctx.anims.push(t => { g.rotation.y = t * .7; });
    return { w: 18, d: 15, h: 31 };
  },
  generic(k) {
    const { H, G, A } = k;
    H.cyl(7.5, 8, 7, 0, 3.5, 0, H1, 20); G.band(7.85, 3.6, 30, WIN); H.dome(7.3, 0, 7, 0, H4, 24, .6); G.tor(7.6, .22, 0, 7.1, 0, A);
    return { w: 17, d: 17, h: 12 };
  },
};
function shipParts(H, G, x, y, z, s) {
  H.box(2.2 * s, .9 * s, 5.6 * s, x, y, z, H1); H.box(1.4 * s, .7 * s, 1.8 * s, x, y + .7 * s, z + .8 * s, H2);
  H.box(6 * s, .28 * s, 2 * s, x, y - .1 * s, z - 1.4 * s, H2); H.box(.25 * s, 1.8 * s, 1.5 * s, x, y + 1 * s, z - 2 * s, H1);
  G.box(1.2 * s, .25 * s, .2 * s, x, y + .8 * s, z + 1.72 * s, COOL);
  for (const u of [-.6, .6]) G.box(.7 * s, .55 * s, .3 * s, x + u * s, y, z - 2.9 * s, [.8, 2, 3.2]);
}

/* ------------------------------------------------------------------ Stationen
   Drei Orte im selben Orbit: Claude Code (klein, mit dem Kristall), das Heimlabor (grosse Ringstation) und die Internetdienste (grosse Scheibe).
   Alles uebrige (z. B. ein Rechner bei jemand anderem) bekommt einen kleinen Aussenposten. */
const CLAUDE = '#claude';
const IXP_PAD = 58;                                           // Mittelplattform des Internet-Knotens: rund, gross genug fuer den Autobahnring
const KIND = { claude: { R: 92, top: 108, col: '#e8825f' }, ring: { R: 222, top: 98, col: '#34d399' }, cluster: { R: 210, top: 70, col: '#60a5fa' }, post: { R: 72, top: 52, col: '#fbbf24' } };

export function createStation() {
  let L = {}, ST = [], H = null, G = null, pods = [], rings = null, shipGeo = null, hw = null, fixed = [], drive = null, figGeo = null, gemGeo = null;
  const teil = id => { if (H) H.own = id; if (G) G.own = id; };
  const api = { stations: ST, bounds: [-600, -500, 600, 450], focus: null, lampDirty: true };
  const home = () => (typeof S !== 'undefined' && S.home) || 'nb';

  let far = [], tap = null;
  let shuttles = [], lights = [];
  api.layout = (T, simple) => {
    L = {}; ST = api.stations = [];
    const by = new Map();
    for (const n of T.nodes) { const z = n.zone || ''; (by.get(z) || by.set(z, []).get(z)).push(n); }
    const zinfo = id => (T.zones || []).find(z => z.id === id) || { id };
    const zname = z => String((simple && z.plain) || (z.label || z.id || 'Station').split(' · ')[0]);
    const zones = [...by.keys()];
    const cloudZ = zones.find(z => /cloud|internet|web|extern/i.test(z) && by.get(z).length > 1) ?? null;
    const rest = zones.filter(z => z !== cloudZ).sort((a, b) => by.get(b).length - by.get(a).length);
    const make = (kind, id, name, cx, cz, nodes, col) => { const s = { id, kind, name, cx, cz, nodes: nodes.map(n => n.id), col: new Col(col || KIND[kind].col), R: KIND[kind].R, top: KIND[kind].top, scale: 1 }; ST.push(s); return s; };
    const sortN = list => list.slice().sort((a, b) => ((a.pos || [0, 0])[1] - (b.pos || [0, 0])[1]) || ((a.pos || [0, 0])[0] - (b.pos || [0, 0])[0]));
    make('claude', CLAUDE, 'Claude Code', 0, -430, []);
    const put = (n, s, x, z, a, extra) => { L[n.id] = Object.assign({ st: s, x: s.cx + x, z: s.cz + z, a, lx: x, lz: z, name: n.label || n.id, ort: n.ort || '' }, extra || {}); };
    if (rest.length) {
      const zid = rest.shift(), list = sortN(by.get(zid)), s = make('ring', zid, zname(zinfo(zid)), -400, 40, list, zinfo(zid).color);
      /* der Heimnetz-Router steht in der Mitte: ueber ihn laeuft der ganze Verkehr */
      const ri = list.findIndex(n => n.icon === 'router'), mid = ri < 0 ? null : list.splice(ri, 1)[0];
      const k = list.length;
      s.scale = k > 9 ? k / 9 : 1; s.R *= s.scale;
      if (mid) { put(mid, s, 0, 0, 0, { mid: true, big: 1.6 }); s.hub = mid.id; }
      list.forEach((n, i) => { const a = i / k * TAU, [x, z] = polar(a, 88 * s.scale); put(n, s, x, z, a); });
    }
    if (cloudZ !== null) {
      const list = sortN(by.get(cloudZ)), s = make('cluster', cloudZ, zname(zinfo(cloudZ)), 410, 20, list, zinfo(cloudZ).color);
      const ci = Math.max(0, list.findIndex(n => n.icon === 'globe')), mid = list.splice(ci, 1)[0];
      const ixp = mid.ixp === true;                             // Internet-Knoten mit eigenem Autobahnring (c3highway.js)
      put(mid, s, 0, 0, 0, { mid: true, ixp }); s.ixp = ixp; s.ixpName = mid.label || mid.id;
      const k = list.length, Rc = Math.max(150, k * 17);
      s.Rc = Rc; s.R = Rc + 66; s.Rd = Rc + 34;           // Rd: Rand der gemeinsamen Scheibe, dort beginnen die Bruecken (c3highway.js)
      const big = list.findIndex(n => (n.components || []).length > 8), shift = big < 0 ? 0 : big;
      list.forEach((n, i) => { const a = Math.PI * .38 + (i - shift) / k * TAU, [x, z] = polar(a, Rc); put(n, s, x, z, a, (n.components || []).length > 8 ? { big: 1.6, pad: 42 } : null); });
    }
    rest.forEach((zid, j) => {
      const list = sortN(by.get(zid)), s = make('post', zid, zname(zinfo(zid)), [0, 270, -270][j % 3], 370 + (j / 3 | 0) * 230, list, zinfo(zid).color);
      if (list.length === 1) put(list[0], s, 0, 0, 0);
      else { const r = Math.max(42, list.length * 13); s.R = r + 55; list.forEach((n, i) => { const a = i / list.length * TAU, [x, z] = polar(a, r); put(n, s, x, z, a); }); }
    });
    const b = [1e9, 1e9, -1e9, -1e9];
    for (const s of ST) { b[0] = Math.min(b[0], s.cx - s.R); b[1] = Math.min(b[1], s.cz - s.R); b[2] = Math.max(b[2], s.cx + s.R); b[3] = Math.max(b[3], s.cz + s.R); }
    far = [];                                              // Plattformen am Ausleger: liegen weit ausserhalb des Stationskreises, zaehlen aber dazu
    for (const n of T.nodes) { const l = L[n.id]; if (l && l.pad) { const q = outrigger(l, n.components.length), r = q.R + 9; far.push({ s: l.st, id: n.id, x: q.x, z: q.z, r: r * 1.5 }); b[0] = Math.min(b[0], q.x - r); b[1] = Math.min(b[1], q.z - r); b[2] = Math.max(b[2], q.x + r); b[3] = Math.max(b[3], q.z + r); } }
    api.bounds = b;
    H = new Parts(); G = new Parts(); pods = []; rings = null; api.focus = null;
    /* Gleiches Kabelsegment: was per "drop" am Internet-Knoten haengt, haengt in Wahrheit wie wir am Coax und zweigt vor ihm ab */
    const coax = T.edges.find(e => e.medium === 'coax'), drops = coax ? T.edges.filter(e => e.drop && e.a === coax.b && L[e.b]) : [];
    tap = drops.length && L[coax.a] && L[coax.b] && L[coax.a].st !== L[coax.b].st
      ? { router: coax.a, knoten: coax.b, von: L[coax.a].st, zu: L[coax.b].st, ziele: new Set(drops.map(e => L[e.b].st)), t: .45 } : null;
    hw = createHighway(L, ST, CLAUDE, tap); fixed = []; drive = null; shuttles = []; lights = [];
  };
  /* Ausleger des grossen Servers: Mitte und Radius seiner Rundplattform */
  function outrigger(l, count) {
    const R = Math.max(30, count * 13 / TAU), D = l.pad + 58 + R;
    return { R, D, x: l.x + Math.sin(l.a) * D, z: l.z + Math.cos(l.a) * D };
  }
  api.nodeXZ = id => { const l = L[id]; return l ? [l.x, l.z] : [0, 0]; };
  api.stationOf = id => (L[id] ? L[id].st : null);
  const claude = () => ST[0];

  /* -------------------------------------------- Wege: immer ueber die Mitte des Bereichs (c3highway.js). Eine feste Verbindung hat ihre eigene Spur. */
  /* die feste Linie zum Abzweig beginnt bei unserem Router, nicht am Internet-Knoten */
  const zuTap = id => !!(tap && L[id] && tap.ziele.has(L[id].st));
  const vonHier = (u, v) => tap && u === tap.knoten && zuTap(v) ? [tap.router, v] : tap && v === tap.knoten && zuTap(u) ? [u, tap.router] : [u, v];
  /* ein Auftrag von zu Hause zum Abzweig faehrt nicht erst zum Internet-Knoten */
  const kurz = chain => tap ? chain.filter((n, i) => !(n === tap.knoten && i && i < chain.length - 1 && [[chain[i - 1], chain[i + 1]], [chain[i + 1], chain[i - 1]]].some(([a, b]) => zuTap(b) && L[a] && L[a].st === tap.von))) : chain;
  api.roadPts3 = (u, v) => {
    [u, v] = vonHier(u, v);
    const f = fixed.find(q => (q.chain[0] === u && q.chain[1] === v) || (q.chain[0] === v && q.chain[1] === u));
    let p = f && hw.path(f.id);
    if (p) return f.chain[0] === u ? p : p.slice().reverse();
    p = hw.center([u, v]);
    return p.length ? p : [[0, .58, 0], [0, .58, 0]];
  };
  api.roadPts = (u, v) => api.roadPts3(u, v).map(p => [p[0], p[2]]);
  /* Weg einer Figur entlang einer Knotenkette; auf der Spur ihres Auftrags, wenn der schon eine hat */
  api.travel = chain => hw.center(chain.length === 2 ? vonHier(...chain) : kurz(chain));
  api.lanes = () => hw.all();                            // alle Spuren mit ihrer Knotenkette (Pruefungen)
  /* in welchen Richtungen feste Leitungen den Kreis um (x, z) queren: dort liegt kein Schild. Auftragsspuren kommen und gehen, sie zaehlen nicht */
  api.querungen = (x, z, r) => {
    const out = [];
    for (const { id, pts } of hw.all()) {
      if (id.startsWith('j:')) continue;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], da = Math.hypot(a[0] - x, a[2] - z) - r, db = Math.hypot(b[0] - x, b[2] - z) - r;
        if (da < 0 !== db < 0) { const t = da / (da - db); out.push(Math.atan2(a[0] + (b[0] - a[0]) * t - x, a[2] + (b[2] - a[2]) * t - z)); }
      }
    }
    return out;
  };

  api.buildNode = (n, at) => {
    const col = new Col(n.color || '#6b7a99'), l = at || L[n.id], g = new THREE.Group();
    const ctx = { n, col, g, Parts, lights: [], anims: [], w: 16, d: 16, h: 12, rot: l.a || 0 };
    const big = l.big || 1; g.scale.setScalar(big);                               // die Mitte des Heimnetzes ist groesser als die Knoten am Ring
    const world = new M4().makeRotationY(ctx.rot).scale(new V3(big, big, big)).setPosition(l.x, .5, l.z);
    teil(n.id === CLAUDE ? 'claude' : 'knoten:' + n.id);
    const own = new Parts(), hm = hullMat(), gm = glowMat();
    const A = mul(rgb(col.clone().lerp(new Col(0x66aaff), .15)), 1.9);
    const mov = (p, kind) => { const m = meshOf(p, kind === 'glow' ? gm : hm); if (kind === 'glow' && !ctx.lights.some(q => q.m === gm)) ctx.lights.push({ m: gm, base: 1 }); ctx.g.add(m); return m; };
    H.at(world); own.at();
    const kind = ICON_KIND[n.icon] || 'generic';
    const dim = l.ixp ? turm({ H, G: own, ctx, logo3d, ids: new Set(l.st.nodes), ixp: n.id })      // der Internet-Knoten: grosser Turm (c3ixp.js)
      : (hasLogo(n.logo) ? logoModule : MOD[kind])({ n, col, ctx, H, G: own, A, mov, ship: (h, gg, x, y, z, s) => shipParts(h, gg, x, y, z, s) });
    Object.assign(ctx, { w: dim.w * big, d: dim.d * big, h: dim.h * big });
    if (kind !== 'hub') {
      const r = Math.max(dim.w, dim.d) * .56;
      H.cyl(r, r + 1, 1, 0, 0, 0, H4, 8); own.tor(r + .15, .16, 0, .55, 0, mul(COOL, .8), Math.PI / 2, 0, 0, 48);
    }
    H.at();
    if (!own.empty) { const m = meshOf(own, gm); ctx.g.add(m); if (!ctx.lights.some(q => q.m === gm)) ctx.lights.push({ m: gm, base: 1 }); }
    return ctx;
  };

  /* Rundplattform am Ausleger: die Bauteile im Kreis, jedes mit seiner Leitung zum kleinen Ring in der Mitte, von dort der Steg zum Server */
  function roundLayout(o, l, count) {
    const q = outrigger(l, count), col = rgb(new Col('#34d399')), mine = Array.from({ length: count }, (_, i) => pods.length + i), P = q.R + 9, dx = Math.sin(l.a), dz = Math.cos(l.a), hub = 11;
    H.at(new M4().makeTranslation(q.x, 0, q.z)); G.at(H.m);
    H.add(deckLathe(0, P, 7, 96), DECKC); H.tor(P - .6, .6, 0, DECK, 0, H2, Math.PI / 2, 0, 0, 96);
    lights.push({ mine, zier: true, teil: H.own, ring: [P - 2, .4, q.x, DECK + .1, q.z] }, { mine, teil: H.own, ring: [hub, .34, q.x, .75, q.z] });
    H.cyl(8, 3, 20, 0, -17, 0, H1, 14); G.sph(1.4, 0, -28, 0, mul(COOL, 1.6));
    H.cyl(5, 6, 1.2, 0, .3, 0, H4, 20);
    l.rand = 12.4;                                        // vom Modul bis ueber den Rand der Scheibe (dort haengt sein Schild)
    const at = Array.from({ length: count }, (_, i) => {
      const a = l.a + Math.PI + (i + 1) / (count + 1) * TAU, sx = Math.sin(a), sz = Math.cos(a), from = hub, to = q.R - 4;       // die Luecke zeigt zum Steg
      H.box(.7, .3, to - from, sx * (from + to) / 2, .4, sz * (from + to) / 2, H2, a);
      lights.push({ mine: [mine[i]], teil: H.own, boxes: [[.22, .2, to - from, q.x + sx * (from + to) / 2, .65, q.z + sz * (from + to) / 2, a]] });
      return [q.x + sx * q.R, q.z + sz * q.R, a];
    });
    for (const p of at) p.weg = [[l.x + dx * (o.d / 2 + .8), l.z + dz * (o.d / 2 + .8)], [q.x - dx * hub, q.z - dz * hub], [q.x, q.z]];     // so fahren Helfer hin (city3d.js)
    H.at(); G.at();
    const x0 = l.x + dx * (o.d / 2 + .8), z0 = l.z + dz * (o.d / 2 + .8), x1 = q.x - dx * hub, z1 = q.z - dz * hub, len = Math.hypot(x1 - x0, z1 - z0);
    H.box(6, 1.6, len, (x0 + x1) / 2, -1.5, (z0 + z1) / 2, H1, l.a);                                                        // der Traeger des Auslegers
    track(x0, z0, x1, z1, col, mine);
    return at;
  }
  api.compLayout = (o, count) => {
    teil('knoten:' + o.id);
    if (L[o.id].pad && count > 8) return roundLayout(o, L[o.id], count);
    const l = L[o.id], turn = l.a, big = count > 10, cols = count, rows = 1, px = big ? 12 : 8.2, pz = big ? 9.4 : 6.2;   // alle nebeneinander in einer Linie
    /* die Module stehen ein kurzes Stueck jenseits des Randes ihrer Flaeche (Ring und Netz: Rand der Scheibe, Aussenposten: Rand der Plattform) */
    const st = l.st, edge = l.mid ? o.d / 2 : st.kind === 'ring' ? 134 * st.scale - Math.hypot(l.lx, l.lz) : st.kind === 'cluster' ? st.Rd - Math.hypot(l.lx, l.lz) : Math.max(o.d / 2, st.R - 26 - Math.hypot(l.lx, l.lz));
    const len = rows * pz + 3, wid = cols * px + 1.5, z0 = edge + 7 + len / 2 - (rows - 1) * pz / 2;
    l.rand = len / 2 + .4;
    const c = Math.cos(turn), s = Math.sin(turn);
    const ox = l.x, oz = l.z;
    const at = (lx, lz) => [ox + lx * c + lz * s, oz - lx * s + lz * c];
    const [px0, pz0] = at(0, z0 + (rows - 1) * pz / 2);
    H.at(new M4().makeRotationY(turn).setPosition(px0, 0, pz0));
    H.box(wid, 1.4, len, 0, -.3, 0, H4); H.box(1.2, 5, 1.2, 0, -3.4, len / 2 - 1.5, H2);
    H.at();
    const mine = Array.from({ length: count }, (_, i) => pods.length + i);
    lights.push({ mine, teil: H.own, boxes: [-1, 1].map(k => [.22, .2, len - 1, px0 + Math.cos(turn) * k * wid / 2, .48, pz0 - Math.sin(turn) * k * wid / 2, turn]) });
    const dir = [Math.sin(turn), Math.cos(turn)], from = o.d / 2 + .8, to = edge + 7.6;
    track(l.x + dir[0] * from, l.z + dir[1] * from, l.x + dir[0] * to, l.z + dir[1] * to, null, mine);
    return Array.from({ length: count }, (_, i) => {
      const r = Math.floor(i / cols), k = i % cols, inRow = Math.min(cols, count - r * cols), x = (k - (inRow - 1) / 2) * px, vorn = z0 - len / 2 + .7, weit = z0 + r * pz - 1.2 - vorn;
      const [qx, qz] = at(x / 2, vorn), [sx, sz] = at(x, vorn + weit / 2);                 // vom Steg quer zum Modul und hinein: jedes hat seine Leitung
      lights.push({ mine: [mine[i]], einzeln: true, teil: H.own, boxes: [[Math.abs(x) + .3, .2, .3, qx, .55, qz, turn], [.3, .2, weit, sx, .55, sz, turn]] });
      return Object.assign(at(x, z0 + r * pz), { weg: [[l.x + dir[0] * from, l.z + dir[1] * from], [l.x + dir[0] * to, l.z + dir[1] * to], at(x, vorn)] });
    });
  };
  /* das Symbol eines Dienstes als Scheibe ueber seinem Modul (die Module selbst sind alle gleich) */
  /* Gleisbahn von der Komponente zu ihren Modulen; der Wagen dazu entsteht in buildExtras */
  function track(x0, z0, x1, z1, col, mine) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz), a = Math.atan2(dx, dz), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sx = Math.cos(a), sz = -Math.sin(a);
    H.box(4.2, .7, len, cx, -.15, cz, H4, a);
    for (const o of [-1.05, 1.05]) H.box(.34, .4, len, cx + sx * o, .5, cz + sz * o, H2, a);
    lights.push({ mine, teil: H.own, boxes: [-2.15, 2.15].map(o => [.2, .2, len, cx + sx * o, DECK + .12, cz + sz * o, a]) });          // ueber dem Deck, sonst unsichtbar
    for (let d = 1.4; d < len; d += 2.6) H.box(3.2, .24, .7, x0 + dx * d / len, .3, z0 + dz * d / len, H1, a);
    shuttles.push({ x0, z0, x1, z1, a, col: rgb(new Col('#34d399')), teil: H.own, mine });
  }
  api.compRand = id => (L[id] && L[id].rand) || 5;
  api.compBuild = (c, gc, o) => {
    const l = L[o.id], g = new THREE.Group();
    const flat = ((o.ctx.n && o.ctx.n.components) || []).length > 10;
    g.rotation.y = l.a;
    const i = pods.length, pod = { g, flat, col: gc, lamp: new Col(0x94a3b8), k: 2.4, own: 'knoten:' + o.id };
    pods.push(pod);
    const material = { emissive: { setHex(h) { pod.lamp.setHex(h); api.lampDirty = true; } } };
    Object.defineProperty(material, 'state', { set: v => { pod.state = v; } });
    Object.defineProperty(material, 'used', { set: v => { pod.used = v; } });
    Object.defineProperty(material, 'arbeit', { set: v => { pod.arbeit = v; } });
    Object.defineProperty(material, 'emissiveIntensity', { get: () => pod.k, set: v => { if (v !== pod.k) { pod.k = v; api.lampDirty = true; } } });
    if (hasLogo(c.logo) || (c.icon && window.ICONS[c.icon])) {       // Logo oder Zeichen als drehendes 3D-Teil ueber der Kapsel
      const z = logo3d({ logo: c.logo, icon: c.icon, color: '#' + gc.getHexString(), size: flat ? 7.4 : l.st.kind === 'cluster' ? 4.4 : 7, phase: i }); z.position.y = flat ? 6.4 : l.st.kind === 'cluster' ? 8 : 9; g.add(z);
    }
    const zeichen = (hasLogo(c.logo) || (c.icon && window.ICONS[c.icon]));
    const luft = zeichen ? (flat ? 6.4 + 3.7 : l.st.kind === 'cluster' ? 8 + 2.2 : 9 + 3.5) : 0;       // Oberkante des Zeichens
    return { g, flat, top: flat ? 2 : c.icon || c.logo ? 9 : 4.6, lamp: { material }, edge: null, i, luft };
  };

  api.statusRing = (x, z, R) => {
    rings ||= { list: [] };
    const e = { x, z, R, col: new Col(0x94a3b8), op: .9, own: H.own };
    rings.list.push(e);
    const paint = () => { rings.dirty = true; };
    const material = { color: { setHex(h) { if (e.col.getHex() !== h) { e.col.setHex(h); paint(); } } }, dispose() { } };
    Object.defineProperty(material, 'opacity', { get: () => e.op, set: v => { if (v !== e.op) { e.op = v; paint(); } } });
    return { material };
  };
  /* Feste Verbindungen: jede eine Spur. Die Farbe setzt city3d (Verkehr leuchtet auf); der Faktor faerbt sie nach ihrer Art. */
  const KINDS = { link: [1, 1, 1], service: [2.6, 1.25, .45], drop: [2.2, .5, .5], claude: [3, 1.2, .55], coax: [1.6, .9, .4] };
  function connect(id, a, b, kind) {
    const tint = new Col(.16, .26, .46);
    fixed.push({ id, chain: [a, b], color: KINDS[kind], tint });
    return { color: { setRGB(r, g, bl) { if (Math.abs(tint.r - r) + Math.abs(tint.g - g) + Math.abs(tint.b - bl) > .004) tint.setRGB(r, g, bl); } }, dispose() { } };
  }
  api.buildRoad = (u, v, key, kind = 'link') => [connect('e:' + key + ':' + u + '>' + v, ...vonHier(u, v), kind)];

  /* -------------------------------------------- Helfer und Sitzungen */
  let dockN = 0;
  api.resetDock = () => { dockN = 0; };
  api.slotFor = (f, o, co, idx, total) => {
    if (!f.via && !co && o.id === home()) {                        // nur wer zuhause ohne Bauteil arbeitet, steht an der Claude-Station
      const i = dockN++, per = 10, row = Math.floor(i / per), a = (i % per) / per * TAU + .3 + row * .31, [x, z] = polar(a, 37 + row * 8), s = claude();
      f.station = s; return [s.cx + x, s.cz + z];
    }
    const l = L[o.id]; f.station = l.st;
    if (co) { const t = idx * 2.4, r = 2.6 + Math.floor(idx / 6) * 1.4; return [co.x + Math.cos(t) * r, co.z + Math.sin(t) * r]; }
    const per = 6, row = Math.floor(idx / per), k = idx % per, n = Math.min(per, total - row * per);
    const lx = (k - (n - 1) / 2) * 2.7, lz = -(Math.max(o.w, o.d) * .56 + 3 + row * 2.6), c = Math.cos(l.a), s = Math.sin(l.a);
    return [l.x + lx * c + lz * s, l.z - lx * s + lz * c];
  };
  api.dockXZ = () => [claude().cx, claude().cz + 40];
  api.makeFig = (hex, boss) => {
    const c = new Col(hex), g = new THREE.Group();
    if (!figGeo) {
      const P = new Parts();
      P.at(new M4().makeTranslation(0, 2.6, 0));
      P.cyl(.02, .16, 2.3, 0, .1, 0, [.5, .75, 1.1], 6);
      P.sph(.62, 0, 1.9, 0, [.62, .66, .74], 18); P.sph(.42, 0, 1.95, .34, [.03, .05, .1], 14); P.sph(.22, 0, 1.97, .68, [2.5, 2.8, 3.2], 10);
      P.tor(.98, .09, 0, 1.75, 0, [1.3, 1.3, 1.3], Math.PI / 2, 0, 0, 28); P.cyl(.04, .04, .7, 0, 2.8, 0, [.3, .3, .35], 6); P.sph(.15, 0, 3.2, 0, [2.4, 2.4, 2.4], 8);
      for (const x of [-.95, .95]) P.cyl(.2, .28, .55, x, 1.55, 0, [.3, .33, .4], 10);
      figGeo = P.geometry();
      const Q = new Parts();
      Q.add(new THREE.OctahedronGeometry(1.1), [1, 1, 1], 0, 0, 0, 0, 0, 0, 1, 1.35, 1); Q.tor(1.75, .07, 0, 0, 0, [2, 2, 2], 1.3, 0, 0, 40);
      gemGeo = Q.geometry();
    }
    const mat = boss
      ? new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.1, roughness: .15, metalness: .2, flatShading: true })
      : new THREE.MeshStandardMaterial({ vertexColors: true, emissive: c, emissiveIntensity: .5, roughness: .4, metalness: .35 });
    const body = new THREE.Mesh((boss ? gemGeo : figGeo).clone(), mat); if (boss) { body.geometry.deleteAttribute('color'); body.position.y = 2.9; } g.add(body);
    const base = new THREE.Mesh(new THREE.RingGeometry(.9, 1.2, 28), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false }));
    base.rotation.x = -Math.PI / 2; base.position.y = .1; g.add(base);
    return { g, body, mat, base, rig: null, boss };
  };

  /* -------------------------------------------- Auftragsverkehr auf den Autobahnen. jobs: [{id, hex, chain: [Ursprung, Ziele…]}] */
  /* feste Verbindungen der Claude-Station: zum Notebook (dort laeuft Claude Code) und, falls aufgebaut, zur Modell-API */
  api.buildLinks = (city) => {
    for (const t of [home(), 'anthropic']) {
      if (!L[t]) continue;
      const mat = connect('l:' + t, CLAUDE, t, 'claude');
      city.roads.push({ e: { a: CLAUDE, b: t }, key: [CLAUDE, t].sort().join('|'), svc: false, mats: [mat], pts: api.roadPts(CLAUDE, t) });
    }
  };
  const ship = () => { if (!shipGeo) { const P = new Parts(); shipParts(P, P, 0, 1.6, 0, 1); shipGeo = P.geometry(); } return shipGeo.clone(); };
  api.spares = dash => hw.spares(dash, ship());
  api.buildLanes = (g, jobs, dash, aus) => {
    drive = hw.build(g, fixed.concat(jobs.map(j => ({ id: 'j:' + j.id, chain: kurz(j.chain), color: j.hex, flow: true, platten: (j.platten || []).map(p => ({ ...p, mitte: api.nodeXZ(p.node) })) }))), dash, ship(), aus);
    for (const q of fixed) if (q.color === KINDS.coax) coaxCable(g, hw.path(q.id));
    for (const z of hw.zweige()) abzweig(g, z);
    for (const o of g.children) o.userData.teil ||= 'autobahn';
    return drive;
  };

  /* -------------------------------------------- Rumpf der Stationen */
  const DECKC = [.105, .125, .175];
  function deckLathe(r0, r1, depth, seg) {
    const p = (r0 > 0 ? [[r0, DECK], [r1, DECK], [r1 + 3, -2.5], [r1 + 3, -depth * .6], [r1 - 6, -depth], [r0 + 6, -depth], [r0 - 3, -depth * .6], [r0 - 3, -2.5], [r0, DECK]]
      : [[0, DECK], [r1, DECK], [r1 + 2.5, -2], [r1 + 2.5, -depth * .55], [r1 * .72, -depth], [0, -depth]]).map(q => new THREE.Vector2(q[0], q[1]));
    const g = new THREE.LatheGeometry(p.reverse(), seg); g.computeVertexNormals(); return g;
  }
  function tube(x0, z0, x1, z1, y, r, col, win) {
    const len = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(x1 - x0, z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    H.cyl(r, r, len, cx, y, cz, col, 10, Math.PI / 2, a);
    const n = Math.floor(len / 6.5);
    for (let j = 1; j < n; j++) { const t = j / n - .5; for (const s of [-1, 1]) G.box(.22, r * .32, 2.3, cx + Math.sin(a) * t * len + Math.cos(a) * s * (r + .05), y + r * .2, cz + Math.cos(a) * t * len - Math.sin(a) * s * (r + .05), win, a); }
  }
  const BUILD_ST = {
    claude(s, g, upd) {                                     // eine grosse Sechseck-Plattform wie im Netz, ohne Kreiselringe und Andockarme (Ruckeln)
      const C = rgb(s.col.clone()), R = 70;
      teil('claude');
      H.add(deckLathe(0, R, 15, 6), DECKC); G.tor(R - 2, .6, 0, DECK + .1, 0, mul(C, 1.8), Math.PI / 2, 0, 0, 6); G.tor(44, .3, 0, DECK + .08, 0, mul(C, 1.1), Math.PI / 2, 0, 0, 6);
      G.band(R + 1.7, -4.4, 48, WIN, 1.4, 1.1, 0, 0, .3);
      for (let i = 0; i < 6; i++) { const [x, z] = polar(i * TAU / 6, R - 8); H.cyl(.8, 1.6, 10, x, 5, z, H1, 6); G.sph(1.7, x, 11.4, z, mul(C, 2.6), 8); }
      H.cyl(R * .46, R * .18, 34, 0, -31, 0, H4, 6); G.band(R * .39, -23, 30, WIN, 1.2, 1); G.band(R * .28, -36, 22, mul(C, 1.6), 1.2, 1);
      H.cyl(3, 1, 30, 0, -63, 0, H1, 8); G.sph(3.4, 0, -80, 0, mul(C, 3), 10);
      const hub = api.buildNode({ id: CLAUDE, icon: 'brain', color: '#d97757' }, { x: s.cx, z: s.cz, a: 0 });
      H.at(new M4().makeTranslation(s.cx, 0, s.cz));
      const hg = new THREE.Group(); hg.name = 'nabe'; hg.userData.teil = 'claude'; hg.position.set(s.cx, .5, s.cz); hg.add(hub.g); g.add(hg);
      upd.push((t, dt) => {
        const busy = Object.values(S.jobs || {}).some(j => j.state === 'run');
        hub.anims.forEach(a => a(t, dt, { busy })); hub.lights.forEach(l => l.m.emissiveIntensity = l.base);
      });
    },
    ring(s, g, upd) {
      teil('plattform:' + s.id);
      const k = s.scale, RI = 46 * k, RO = 134 * k, C = rgb(s.col.clone());
      H.add(deckLathe(RI, RO, 12, 120), DECKC);
      H.tor(RI + .6, .7, 0, DECK, 0, H2, Math.PI / 2, 0, 0, 96); H.tor(RO - .6, .7, 0, DECK, 0, H2, Math.PI / 2, 0, 0, 144);
      G.tor(RO - 2.4, .7, 0, DECK + .1, 0, mul(C, 1.7), Math.PI / 2, 0, 0, 144);
      G.tor(55 * k, .18, 0, DECK + .06, 0, mul(COOL, .45), Math.PI / 2, 0, 0, 120); G.tor(61 * k, .18, 0, DECK + .06, 0, mul(COOL, .45), Math.PI / 2, 0, 0, 120);
      G.band(RO + 3.15, -4.7, 240, WIN, 1.5, 1, 0, 0, .3); G.band(RI - 3.1, -4.7, 100, COOL, 1.4, .8, 0, 0, .45);
      for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * TAU / 6, [x0, z0] = polar(a, 20), [x1, z1] = polar(a, RI); tube(x0, z0, x1, z1, -4.5, 3.6, H1, WIN); }
      if (s.hub) {                                                        // Mittelplattform: hier steht der Router, um ihn kreisen die Spuren
        H.cyl(24, 19, 18, 0, -9.3, 0, H1, 40); G.band(22.4, -5, 70, WIN, 1.3, .9); G.band(20.3, -12, 64, COOL, 1.2, .8);
        H.add(deckLathe(0, 43, 7, 72), DECKC); H.tor(43.4, .6, 0, DECK, 0, H2, Math.PI / 2, 0, 0, 96); G.tor(41.6, .4, 0, DECK + .08, 0, mul(C, 1.7), Math.PI / 2, 0, 0, 96);
      } else {
        H.cyl(24, 19, 18, 0, -8, 0, H1, 40); G.band(22.4, -5, 70, WIN, 1.3, .9); G.band(20.3, -12, 64, COOL, 1.2, .8);
        H.cyl(14, 18, 14, 0, 7, 0, H4, 32); G.band(16.6, 5, 48, WIN, 1.1, .9); G.band(15.2, 10, 44, COOL, 1, .8);
        H.dome(13.6, 0, 14, 0, H2, 28, .55); H.cyl(.5, 2, 50, 0, 44, 0, H1, 10);
        for (const [y, r] of [[34, 7], [48, 4.6], [60, 2.8]]) { H.tor(r, .35, 0, y, 0, H2); G.tor(r + .1, .2, 0, y + .5, 0, mul(C, 1.8)); }
        G.sph(1.3, 0, 70, 0, mul(C, 3));
      }
      H.cyl(19, 17, 58, 0, -46, 0, H1, 28);
      for (let j = 0; j < 9; j++) G.band(18.8 - j * .2, -24 - j * 5.6, 60, j % 4 === 2 ? COOL : WIN, 1, .9, 0, 0, .38, j + 9);
      G.cyl(19.6, 19.6, 4.5, 0, -78, 0, mul(C, 2.2), 28);
      H.cyl(17, 7, 30, 0, -95, 0, H4, 24); H.cyl(7, 2, 50, 0, -135, 0, H1, 14); G.sph(2.6, 0, -163, 0, mul(C, 2.6));
      for (let i = 0; i < 4; i++) {
        const a = i * TAU / 4 + Math.PI / 4, ry = a - Math.PI / 2, [tx, tz] = polar(a, 112);
        H.box(196, 1.8, 1.8, tx, -112, tz, H2, ry);
        for (let j = 0; j < 4; j++) {
          const [px, pz] = polar(a, 80 + j * 35);
          for (const sd of [-1, 1]) {
            const ox = Math.cos(a) * sd * 24, oz = -Math.sin(a) * sd * 24;
            H.box(31, .7, 42, px + ox, -112, pz + oz, SOLAR, ry);
            for (let q = 0; q < 5; q++) H.box(30, .9, .5, px + ox + Math.cos(a) * (q - 2) * 8.4, -112, pz + oz - Math.sin(a) * (q - 2) * 8.4, SOLAR2, ry);
            H.box(.5, .9, 41, px + ox, -112, pz + oz, SOLAR2, ry);
          }
        }
      }
      /* Wohnring: haengt fest direkt unter der Laborflaeche und steht still (wird mit dem Rumpf zusammengefasst, kostet keinen eigenen Zeichenaufruf) */
      const RH = 96 * k;
      const hp = [[RH - 15, -10], [RH + 15, -10], [RH + 19, -15], [RH + 19, -20], [RH + 12, -27], [RH - 12, -27], [RH - 19, -20], [RH - 19, -15], [RH - 15, -10]].map(p => new THREE.Vector2(p[0], p[1]));
      const hg = new THREE.LatheGeometry(hp.reverse(), 96); hg.computeVertexNormals(); H.add(hg, H1);
      G.band(RH + 19.1, -17.5, 170, WIN, 1.6, 1.2, 0, 0, .3); G.band(RH - 19.1, -17.5, 120, COOL, 1.5, 1.1, 0, 0, .45);
      G.tor(RH, .5, 0, -27.2, 0, mul(C, 1.4), Math.PI / 2, 0, 0, 96);
      for (let i = 0; i < 12; i++) { const a = i / 12 * TAU + Math.PI / 12, [x, z] = polar(a, RH); H.box(24, 15, 5.5, x, -19, z, i % 3 ? H4 : H2, a + Math.PI / 2); }
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, len = RH - 16 - 18, [x, z] = polar(a, 18 + len / 2); H.cyl(3, 3, len, x, -19, z, H2, 8, Math.PI / 2, a); }
    },
    cluster(s, g, upd) {                                    // eine gemeinsame Scheibe wie im Labor, in der Mitte der Internet-Knoten mit seinem Ring
      const C = rgb(s.col.clone()), RO = s.Rd;
      teil('plattform:' + s.id);
      H.add(deckLathe(0, RO, 12, 120), DECKC);
      H.tor(RO - .6, .7, 0, DECK, 0, H2, Math.PI / 2, 0, 0, 144);
      G.tor(RO - 2.4, .7, 0, DECK + .1, 0, mul(C, 1.7), Math.PI / 2, 0, 0, 144);
      if (!s.ixp) {                                           // um den Internet-Knoten keine Leuchtringe
        G.tor(IXP_PAD, .42, 0, DECK + .1, 0, mul(C, 1.7), Math.PI / 2, 0, 0, 96);
        G.tor(IXP_PAD + 7, .18, 0, DECK + .06, 0, mul(COOL, .45), Math.PI / 2, 0, 0, 96);
      }
      G.band(RO + 2.6, -4.7, 240, WIN, 1.5, 1, 0, 0, .3);
      /* Kern unter der Mitte: gibt der Scheibe Tiefe, ohne Streben */
      H.cyl(30, 22, 16, 0, -18, 0, H1, 32); G.band(27.6, -15, 80, WIN, 1.3, .9); G.band(24.2, -22, 70, COOL, 1.2, .8);
      H.cyl(16, 12, 34, 0, -43, 0, H4, 24);
      for (let j = 0; j < 5; j++) G.band(15.6 - j * .75, -30 - j * 6, 42, j % 3 === 2 ? mul(C, 1.6) : WIN, .9, .8, 0, 0, .35, j + 3);
      H.cyl(12, 2, 22, 0, -71, 0, H1, 16); G.sph(2.4, 0, -84, 0, mul(C, 2.6));
      const ixp = s.nodes.find(id => L[id].ixp);
      const outer = s.nodes.map(id => L[id]).filter(l => !l.mid);
      if (s.ixp && outer.length) {
        teil('knoten:' + ixp);                                        // zwei Schilderbruecken links und rechts, je in einer Luecke zwischen zwei Zufahrten
        const as = outer.map(l => ((l.a % TAU) + TAU) % TAU).sort((a, b) => a - b), gaps = as.map((a, i) => a + (((as[(i + 1) % as.length] - a + TAU) % TAU) || TAU) / 2);
        const off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
        const vorher = g.children.length;
        s.schilder = [];
        for (const want of [Math.PI / 2, -Math.PI / 2]) s.schilder.push(...gantry(H, G, g, s.cx, s.cz, gaps.reduce((best, a) => off(a, want) < off(best, want) ? a : best), IXP_PAD - 32, IXP_PAD - 3, s.ixpName));
        s.ausfahrten = s.nodes.map(id => L[id]).filter(l => !l.mid).map(l => ausfahrt(H, g, s.cx, s.cz, l.a, 8.5, l.name, l.ort));
        const labor = ST.find(o => o.kind === 'ring' && o.hub && L[o.hub].ort);          // auch die Bruecke nach Hause ist eine Ausfahrt
        if (labor) s.ausfahrten.push(ausfahrt(H, g, s.cx, s.cz, hw.tore(s)[ST.filter(o => o !== s).indexOf(labor)], 9, 'Labor', L[labor.hub].ort));
        s.ausfahrten.push(ausfahrt(H, g, s.cx, s.cz, hw.tore(s)[ST.filter(o => o !== s).indexOf(claude())], 9, 'Claude Code', (L.anthropic && L.anthropic.ort) || 'USA'));   // und die zu Claude
        for (const tafel of g.children.slice(vorher)) tafel.userData.teil = 'knoten:' + ixp;
        teil('plattform:' + s.id);
      }
      if (s.ixp) umland({ H, G, g, s, L, tore: hw.tore(s), upd, Parts, hullMat });     // Autobahnen und Hochbahn um den Knoten (c3ixp.js)
    },
    post(s) {
      teil('plattform:' + s.id);
      const C = rgb(s.col.clone()), r = s.R - 26;
      H.add(deckLathe(0, r, 13, 8), DECKC); G.tor(r - 2, .5, 0, DECK + .1, 0, mul(C, 1.7), Math.PI / 2, 0, 0, 8);
      G.band(r + 1.8, -4, 56, WIN, 1.2, 1, 0, 0, .3);
      H.cyl(r * .5, r * .2, 46, 0, -36, 0, H1, 12);
      for (let j = 0; j < 6; j++) G.band(r * (.49 - j * .04), -19 - j * 6.5, 36, j % 3 === 2 ? mul(C, 1.6) : WIN, .9, .8, 0, 0, .3, j);
      G.sph(2, 0, -61, 0, mul(C, 2.6));
      for (const sd of [-1, 1]) solarWing(H, sd * (r + 26), -5, 0, 46, 24, 0, 5);
      const [mx, mz] = polar(Math.PI * .78, r - 7);
      H.cyl(.5, 1, 34, mx, 17, mz, H2, 8); H.cyl(7, 2, 3, mx, 34, mz + 1.5, H1, 20, Math.PI / 2.6); G.sph(.9, mx, 38.5, mz, mul(C, 2.8), 10);
    },
  };

  api.buildGround = (g) => {
    const upd = [];
    for (const s of ST) {
      const m = new M4().makeTranslation(s.cx, 0, s.cz); H.at(m); G.at(m);
      BUILD_ST[s.kind](s, g, upd);
    }
    H.at(); G.at();
    const lp = [], lc = [], ph = [];
    const light = (x, y, z, c, p) => { lp.push(x, y, z); lc.push(...c); ph.push(p); };
    for (const s of ST) {
      const rim = s.kind === 'ring' ? 140 * s.scale : s.kind === 'cluster' ? s.Rc + 34 : s.kind === 'claude' ? 78 : s.R - 18, n = s.kind === 'claude' ? 12 : s.kind === 'post' ? 8 : 24, c = rgb(s.col);
      for (let i = 0; i < n; i++) { const [x, z] = polar(i / n * TAU, rim); light(s.cx + x, 2, s.cz + z, i % 2 ? c : [1, .9, .7], i / n * 3); }
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3)); pg.setAttribute('aPh', new THREE.Float32BufferAttribute(ph, 1));
    const nav = new THREE.Points(pg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, uniforms: { uT: { value: 0 } },
      vertexShader: `attribute float aPh; uniform float uT; varying vec3 vC; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); float b = .25 + 2.4*pow(.5+.5*sin(uT*2.6 + aPh*6.283), 6.); vC = color*b; gl_PointSize = clamp(1300./-mv.z, 3., 26.); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 q = gl_PointCoord - .5; float a = smoothstep(.5, 0., length(q)); gl_FragColor = vec4(vC*a*a, 1.);
        #include <colorspace_fragment>
      }`,
    }));
    nav.frustumCulled = false; nav.userData.noBatch = true; g.add(nav);

    const N = 36, SP = new Parts(); shipParts(SP, SP, 0, 0, 0, .8);
    const ships = new THREE.InstancedMesh(SP.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, color: new Col(1.5, 1.6, 1.8) }), N);
    const fl = new THREE.PlaneGeometry(1.5, 11); fl.rotateX(-Math.PI / 2); fl.translate(0, 0, -7.6);
    const flames = new THREE.InstancedMesh(fl, new THREE.MeshBasicMaterial({ color: new Col(.35, .9, 1.8), map: glowTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), N);
    const q = rng(42), orb = Array.from({ length: N }, (_, i) => {
      const s = ST[i % ST.length];
      return { s, r: s.R * (.85 + q() * .45), e: .78 + q() * .3, tilt: (q() - .5) * .7, node: q() * TAU, y: 30 + q() * 90, v: (q() < .5 ? -1 : 1) * (.07 + q() * .1), ph: q() * TAU };
    });
    for (const m of [ships, flames]) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.userData.wusel = 'leben'; m.userData.noBatch = true; g.add(m); }
    const o3 = new THREE.Object3D(), nx = new V3();
    const place = (p, t, out) => {
      const a = p.ph + t * p.v, x = Math.sin(a) * p.r, z = Math.cos(a) * p.r * p.e, y = p.y + Math.sin(a) * p.r * Math.sin(p.tilt), c = Math.cos(p.node), s = Math.sin(p.node);
      return out.set(p.s.cx + x * c + z * s, y, p.s.cz - x * s + z * c);
    };
    let at = null;
    return {
      update(t, dt) {
        upd.forEach(f => f(t, dt)); nav.material.uniforms.uT.value = t;
        if (t !== at) {
          at = t;
          for (let i = 0; i < N; i++) {
            const p = orb[i]; place(p, t, o3.position); place(p, t + .05, nx); o3.lookAt(nx); o3.updateMatrix();
            ships.setMatrixAt(i, o3.matrix); flames.setMatrixAt(i, o3.matrix);
          }
          ships.instanceMatrix.needsUpdate = flames.instanceMatrix.needsUpdate = true;
        }
      },
    };
  };

  /* -------------------------------------------- am Ende: alles Gesammelte zu Meshes */
  /* Coax: ein dickes schwarzes Kabel ueber der Fahrbahn, mit Kupferringen und an beiden Enden ein F-Stecker (Ueberwurfmutter, Seele) */
  function coaxCable(g, pts) {
    if (!pts || pts.length < 2) return;
    const up = pts.map(p => new V3(p[0], p[1] + 2.6, p[2])), curve = new THREE.CatmullRomCurve3(up, false, 'centripetal'), len = curve.getLength(), P = new Parts(), Y = new V3(0, 1, 0);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(600, len / 2 | 0), .8, 10, false), new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: .55, metalness: .25 }));
    const along = (geo, col, t, off, sx, sy) => {
      const d = curve.getTangentAt(t), p = curve.getPointAt(t).addScaledVector(d, off);
      P.list.push({ geo, col, m: new M4().compose(p, new THREE.Quaternion().setFromUnitVectors(Y, d), new V3(sx, sy, sx)) });
    };
    const ring = unit('cx-ring', () => new THREE.CylinderGeometry(1, 1, 1, 12)), hex = unit('cx-hex', () => new THREE.CylinderGeometry(1, 1, 1, 6));
    for (let d = 16; d < len - 10; d += 16) along(ring, [.9, .42, .14], d / len, 0, .92, .7);
    for (const [t, s] of [[0, -1], [1, 1]]) { along(hex, [.75, .77, .8], t, s * .9, 1.7, 1.8); along(ring, [.75, .77, .8], t, s * 2.3, 1.15, 1.2); along(ring, [1.6, .8, .3], t, s * 3.6, .22, 1.6); }
    tube.userData.noBatch = true; const m = meshOf(P, hullMat()); m.userData.noBatch = true; g.add(tube, m);
  }
  /* der Verteiler im Coax-Segment: Kabel zum Abzweig, silberner Kasten und klein darueber sein Name */
  function abzweig(g, pts) {
    coaxCable(g, pts);
    const [x, y, z] = pts[0], nx = pts[2][0] - x, nz = pts[2][2] - z, a = Math.atan2(nx, nz), P = new Parts();
    P.box(7, 3.4, 9, x, y + 3.4, z, [.72, .75, .8], a); P.box(7.4, .5, 9.4, x, y + 5.3, z, [1.6, .8, .3], a);
    const kasten = meshOf(P, hullMat()); kasten.userData.noBatch = true; g.add(kasten);
    const cv = document.createElement('canvas'); cv.width = 420; cv.height = 80;
    const k = cv.getContext('2d'); k.fillStyle = 'rgba(11,20,36,.78)'; k.beginPath(); k.roundRect(4, 4, 412, 72, 14); k.fill();
    k.fillStyle = '#b9c8ea'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.font = '600 40px system-ui,sans-serif'; k.fillText('Coax-Abzweiger', 210, 42, 390);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true })); sp.center.set(.5, 0); sp.scale.set(17, 17 * 80 / 420, 1); sp.position.set(x, y + 6.4, z); sp.userData.noBatch = true; g.add(sp);
  }
  api.buildExtras = (g, city) => {
    const GLOW = { up: [.16, 1.5, .62], down: [2.3, .16, .2], unknown: [.42, .5, .66] };
    for (const q of lights) {
      let geo;
      if (q.ring) { geo = new THREE.TorusGeometry(q.ring[0], q.ring[1], 8, 96).rotateX(Math.PI / 2).translate(q.ring[2], q.ring[3], q.ring[4]); }
      else { const P = new Parts(); for (const [w, h, d, x, y, z, ry] of q.boxes) P.box(w, h, d, x, y, z, [1, 1, 1], ry); geo = P.geometry(); }
      const mat = new THREE.MeshBasicMaterial(), m = new THREE.Mesh(geo, mat), mine = q.mine.map(k => pods[k]);
      const paint = () => {                                        // eine laufende genuegt fuer die gemeinsame Linie; jede Speiche zeigt ihr eigenes Bauteil
        const dran = !q.zier && mine.find(p => p && p.used);
        if (q.einzeln) m.position.y = dran ? .05 : 0;               // die benutzte liegt obenauf, wo sich die Leitungen ueberdecken
        if (dran) { mat.color.set(dran.used).offsetHSL(0, .3, -.14).multiplyScalar(2.1 + .9 * Math.sin(performance.now() / 190)); return; }   // in Benutzung: Farbe des Agenten, pulsierend
        const st = mine.map(p => (p && p.state) || 'unknown');
        mat.color.setRGB(...GLOW[st.includes('up') ? 'up' : st.every(v => v === 'unknown') ? 'unknown' : 'down']);
      };
      paint(); m.onBeforeRender = paint; m.userData.noBatch = true; m.userData.teil = q.teil; g.add(m);
    }
    shuttles.forEach((t, i) => {                                   // je Bahn ein Wagen; er faehrt nur, solange dahinter ein Auftrag laeuft
      const P = new Parts(), W = new Parts(), len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0), half = Math.min(2, len / 4);
      P.box(2.6, 1.3, half * 2, 0, 0, 0, [.62, .66, .74]); P.box(2.2, .4, half * 1.6, 0, .85, 0, [.2, .22, .3]);
      for (const sx of [-1.33, 1.33]) W.box(.08, .55, half * 1.6, sx, .15, 0, WIN);
      for (const sz of [-1, 1]) W.box(1.8, .3, .08, 0, .1, sz * (half + .02), mul(t.col, 2.4));
      const car = new THREE.Group(), body = meshOf(P, hullMat()), lamps = meshOf(W, glowMat()); car.add(body, lamps);
      const k = Math.min(.45, (half + .4) / len), mine = t.mine.map(i => pods[i]);
      const place = () => { const q = performance.now() / (len * 260) + i * .37, u = k + (1 - 2 * k) * (.5 - .5 * Math.cos(q)); car.position.set(t.x0 + (t.x1 - t.x0) * u, 1.6, t.z0 + (t.z1 - t.z0) * u); car.scale.setScalar(mine.some(p => p && p.arbeit) ? 1 : 0); };
      car.rotation.y = t.a; place(); body.frustumCulled = lamps.frustumCulled = false; body.onBeforeRender = place;
      car.traverse(o => { o.userData.noBatch = true; }); car.userData.teil = t.teil; g.add(car);
    });
    const hull = meshOf(H, hullMat()); hull.name = 'rumpf'; hull.userData.noBatch = true; g.add(hull);
    const glow = meshOf(G, glowMat()); glow.name = 'fenster'; glow.userData.noBatch = true; g.add(glow);
    H = new Parts(); G = new Parts();
    const cs = claude(), proxy = new THREE.Mesh(new THREE.BoxGeometry(56, 88, 56), new THREE.MeshBasicMaterial({ visible: false }));
    proxy.position.set(cs.cx, 43, cs.cz); proxy.userData.pick = { type: 'claude', id: CLAUDE }; g.add(proxy); city.pick.push(proxy);
    const lampSets = [];                                   // je Bauform (Tank, flache Kachel): Koerper und Lampen
    const podSet = (list, P, Lp) => {
      if (!list.length) return;
      const body = new THREE.InstancedMesh(P.geometry(), hullMat(), list.length), lamps = new THREE.InstancedMesh(Lp.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true }), list.length);
      list.forEach((p, i) => {
        p.g.updateMatrix(); body.setMatrixAt(i, p.g.matrix); lamps.setMatrixAt(i, p.g.matrix);
        body.setColorAt(i, new Col(1, 1, 1).lerp(p.col, .55)); lamps.setColorAt(i, p.lamp);
      });
      for (const m of [body, lamps]) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.userData.noBatch = true; g.add(m); }
      lampSets.push({ list, lamps });
    };
    {
      const P = new Parts();
      P.cyl(1.75, 1.75, 3.9, 0, 2, 0, [.8, .84, .92], 14, Math.PI / 2); P.sph(1.72, 0, 2, 1.95, [.55, .58, .66], 14); P.sph(1.72, 0, 2, -1.95, [.55, .58, .66], 14);
      for (const z of [-1.2, 0, 1.2]) P.tor(1.8, .14, 0, 2, z, [.3, .33, .4], 0, 0, 0, 16);
      P.box(1.2, 1, 3, 0, .4, 0, [.25, .28, .35]);
      const Lp = new Parts(); Lp.sph(.52, 0, 4.15, 0, [1, 1, 1], 10);
      for (const s of [-1, 1]) Lp.box(.14, .5, 2.7, s * 1.76, 2.35, 0, [.8, .8, .8]);
      podSet(pods.filter(p => !p.flat), P, Lp);
      const F = new Parts(); F.box(10, 1, 6.2, 0, .9, 0, [.34, .39, .52]); F.box(9, .2, 5.3, 0, 1.45, 0, [.2, .24, .34]);
      const Fl = new Parts(); Fl.box(7.8, .25, .4, 0, 1.6, 2.3, [1, 1, 1]);          // Zustandsbalken an der Vorderkante
      podSet(pods.filter(p => p.flat), F, Fl);
    }
    let ringMesh = null;
    if (rings && rings.list.length) {
      const unitRing = new THREE.RingGeometry(1, 1.06, 56), n = unitRing.attributes.position.count, N = rings.list.length;
      const pos = new Float32Array(n * N * 3), col = new Float32Array(n * N * 3), idx = [];
      rings.list.forEach((e, i) => {
        const a = unitRing.attributes.position;
        for (let j = 0; j < n; j++) pos.set([e.x + a.getX(j) * e.R, DECK + .2, e.z - a.getY(j) * e.R], (i * n + j) * 3);
        for (const k of unitRing.index.array) idx.push(k + i * n);
      });
      const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); rg.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage)); rg.setIndex(idx);
      ringMesh = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); ringMesh.frustumCulled = false; ringMesh.name = 'statusringe'; ringMesh.userData.noBatch = true; g.add(ringMesh);
      rings.n = n; rings.dirty = true;
    }
    const R0 = rings, c = new Col();
    api.lampDirty = true;
    return {
      update() {
        if (api.lampDirty) {
          api.lampDirty = false;
          for (const { list, lamps } of lampSets) { list.forEach((p, i) => lamps.setColorAt(i, c.copy(p.lamp).multiplyScalar(.35 + p.k * .75))); lamps.instanceColor.needsUpdate = true; }
        }
        if (ringMesh && R0.dirty) {
          R0.dirty = false; const a = ringMesh.geometry.attributes.color, n = R0.n;
          R0.list.forEach((e, i) => { for (let j = 0; j < n; j++) a.setXYZ(i * n + j, e.col.r * e.op, e.col.g * e.op, e.col.b * e.op); });
          a.needsUpdate = true;
        }
      },
    };
  };

  /* -------------------------------------------- Schilder, Kamera, Minimap */
  api.labelHtml = (s, esc) => {
    if (s.html) return s.html();                    // Kino (c3kino.js) und Konferenzraum (c3konf.js) bringen Schild und Blickpunkt selbst mit
    let dot = 'on', sub = '';
    const jobs = Object.values(S.jobs || {});
    if (s.kind === 'claude') {
      const ns = jobs.filter(j => j.kind === 'session').length, ag = jobs.filter(j => j.kind === 'agent' && j.state === 'run').length;
      dot = jobs.some(j => j.state === 'run') ? 'on' : 'off'; sub = ns || ag ? `${ns} ${ns === 1 ? 'Auftrag' : 'Aufträge'} · ${ag} Helfer` : 'wartet';
    } else {
      const st = s.nodes.map(id => ((S.nodes || {})[id] || { state: 'unknown' }).state), bad = st.filter(x => x === 'down').length, warn = st.filter(x => x === 'warn').length;
      dot = bad ? 'down' : warn ? 'warn' : st.some(x => x === 'on') ? 'on' : 'off';
      sub = bad ? `${bad} gestört` : warn ? `${warn} mit Hinweis` : dot === 'on' ? (st.length === 1 ? 'erreichbar' : 'alles in Ordnung') : (st.length === 1 ? 'nicht verbunden' : 'ruht');
    }
    return `<i class="dot ${dot}"></i><span><b>${esc(s.name)}</b><small>${esc(sub)}</small></span>`;
  };
  /* Stationsname steht ueber dem von der Kamera abgewandten Rand, damit er die Station nicht zudeckt */
  /* Schild eines Geraets: am Boden, am Aussenrand seiner Plattform (von der Stationsmitte weg); in der Mitte zur Kamera hin */
  api.schildOrt = (id, cam, ring, y, out) => {
    const l = L[id]; if (!l) return false;
    const s = l.st, cluster = s.kind === 'cluster';
    let dx = l.x - s.cx, dz = l.z - s.cz, x = l.x, z = l.z, r = cluster ? (l.ixp ? IXP_PAD : l.mid ? 36 : 15) - 2 : ring;
    if (Math.hypot(dx, dz) < 1) { dx = cam.x - l.x; dz = cam.z - l.z; }                    // in der Mitte: zur Kamera hin
    else if (s.kind === 'ring' || cluster) { x = s.cx; z = s.cz; r = cluster ? s.Rd - 12 : 122 * (s.scale || 1); }          // auf der grossen Scheibe: an ihrem Aussenrand
    // neben die Verbindung nach aussen (dort liegt die Leitung zu den Unterkomponenten), nicht darauf
    const d = Math.atan2(dx, dz) + (Math.hypot(l.x - s.cx, l.z - s.cz) < 1 ? 0 : s.kind === 'ring' || cluster ? .2 : .8);
    out.set(x + Math.sin(d) * r, y, z + Math.cos(d) * r); return true;
  };
  /* wo der Bogen mit dem Namen eines Geraets liegt (feste Schilder): auf den grossen Scheiben aussen, alle auf demselben Halbmesser */
  api.schildBogen = (id, R) => {
    const l = L[id]; if (!l) return null;
    const s = l.st, cluster = s.kind === 'cluster', scheibe = s.kind === 'ring' || cluster, mitte = Math.hypot(l.lx, l.lz) < 1;
    if (mitte) return { x: l.x, z: l.z, r: cluster ? (l.ixp ? IXP_PAD : l.mid ? 36 : 15) - 3 : R + 4, w: 0, seit: null, gross: scheibe };
    const w = Math.atan2(l.x - s.cx, l.z - s.cz);
    if (scheibe) return { x: s.cx, z: s.cz, r: cluster ? s.Rd - 11 : 122 * (s.scale || 1), w, seit: -6, gross: true };      // von der Mitte aus rechts neben dem Geraet
    return { x: l.x, z: l.z, r: R + 4, w, seit: null, gross: false };
  };
  api.labelAnchor = (s, cam, out) => {
    if (s.anchor) return s.anchor(out);
    if (s.kind === 'claude') return out.set(s.cx, 102, s.cz);        // ueber dem Zeichen
    const dx = s.cx - cam.x, dz = s.cz - cam.z, h = Math.hypot(dx, dz) || 1, f = s.R * { claude: .85, ring: 1, cluster: .98, post: .9 }[s.kind] / h;
    return out.set(s.cx + dx * f, { claude: 50, ring: -25, cluster: 8, post: 30 }[s.kind], s.cz + dz * f);
  };
  api.near = (mode, rts, camera) => {
    let best = null, bd = 1e9;
    for (const s of ST) {
      let d;
      if (mode === 'rts') { d = Math.hypot(rts.tx - s.cx, rts.tz - s.cz) / s.R; for (const q of far.filter(q => q.s === s)) d = Math.min(d, Math.hypot(rts.tx - q.x, rts.tz - q.z) / q.r); if (d > 1.15 || rts.dist > Math.max(430, s.R * 3.1)) continue; }
      else { const p = camera.position; d = Math.hypot(p.x - s.cx, p.y * .8, p.z - s.cz) / s.R; if (d > Math.max(3.2, 330 / s.R) && !far.some(q => q.s === s && Math.hypot(p.x - q.x, p.y * .8, p.z - q.z) < q.r * 4)) continue; }
      if (d < bd) { bd = d; best = s; }
    }
    api.focus = best; return best;
  };
  api.viewOf = (s, cam) => {
    if (s.view) return s.view(cam);
    const d = s.R * { claude: 2.05, ring: 1.75, cluster: 1.9, post: 3.3 }[s.kind];
    return cam === 'rts' ? { tx: s.cx, ty: s.kind === 'claude' ? 32 : 0, tz: s.cz + s.R * .08, yaw: 0, pitch: s.kind === 'claude' ? .55 : .8, dist: d }
      : { x: s.cx, y: Math.sin(.6) * d, z: s.cz + Math.cos(.6) * d, yaw: 0, pitch: -.6 };
  };
  api.overview = (cam, fov, aspect) => {
    /* Die Kamera dreht sich um ihren Zielpunkt: der ist die Mitte des kleinsten Kreises um alle Stationen, sonst wandern sie beim Drehen aus dem Bild */
    let cx = ST.reduce((a, s) => a + s.cx, 0) / ST.length, cz = ST.reduce((a, s) => a + s.cz, 0) / ST.length;
    const off = s => Math.hypot(s.cx - cx, s.cz - cz), outer = () => ST.reduce((a, s) => off(s) > off(a) ? s : a);
    for (let i = 1; i < 400; i++) { const f = outer(); cx += (f.cx - cx) / (i + 1); cz += (f.cz - cz) / (i + 1); }
    const r = off(outer()), th = 2 * Math.tan(fov * Math.PI / 360), pitch = .82;
    const dist = clamp(Math.max(r * 4 / th, (r + 170) * 2.1 / (th * aspect)), 500, 2400);
    return cam === 'rts' ? { tx: cx, ty: 0, tz: cz, yaw: 0, pitch, dist }
      : { x: cx, y: Math.sin(pitch) * dist, z: cz + Math.cos(pitch) * dist, yaw: 0, pitch: -pitch };
  };
  api.approach = (x, z, size, h) => {
    let s = ST[0], bd = 1e9;
    for (const q of ST) { const e = Math.hypot(x - q.cx, z - q.cz); if (e < bd) { bd = e; s = q; } }
    const a = bd < 5 ? 0 : Math.atan2(x - s.cx, z - s.cz), d = size * 1.6 + 34;
    return { x: x + Math.sin(a) * d, y: Math.max(22, h + 20), z: z + Math.cos(a) * d, yaw: a, pitch: -.42 };
  };
  const mapR = s => s.R * { ring: .63, claude: .8, post: .75, cluster: .9 }[s.kind];
  api.drawMapBg = (g2, m) => {
    g2.save();
    g2.strokeStyle = 'rgba(255,154,114,.55)'; g2.lineWidth = 1.8;
    const netz = ST.find(o => o.ixp);                                        // Claude haengt am Internet-Knoten
    for (const b of netz ? [netz] : [L[home()], L.anthropic].filter(Boolean).map(l => l.st)) {
      const a = claude(); if (b === a) continue;
      const d = Math.hypot(b.cx - a.cx, b.cz - a.cz) || 1, ux = (b.cx - a.cx) / d, uz = (b.cz - a.cz) / d;
      g2.beginPath(); g2.moveTo((a.cx + ux * mapR(a)) * m.k + m.ox, (a.cz + uz * mapR(a)) * m.k + m.oz); g2.lineTo((b.cx - ux * mapR(b)) * m.k + m.ox, (b.cz - uz * mapR(b)) * m.k + m.oz); g2.stroke();
    }
    for (const s of ST) {
      const c = '#' + s.col.getHexString();
      g2.fillStyle = c + '22'; g2.strokeStyle = c + 'cc'; g2.lineWidth = s === api.focus ? 3.5 : 1.8;
      g2.beginPath(); g2.arc(s.cx * m.k + m.ox, s.cz * m.k + m.oz, mapR(s) * m.k, 0, TAU); g2.fill(); g2.stroke();
    }
    g2.restore();
  };
  api.drawMapNames = (g2, m) => {
    g2.save(); g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.font = '600 17px system-ui,sans-serif';
    for (const s of ST) {
      const t = { claude: 'Claude', ring: 'Labor', cluster: 'Internet', post: s.name }[s.kind], x = s.cx * m.k + m.ox, r = mapR(s) * m.k, w = g2.measureText(t).width;
      let y = s.cz * m.k + m.oz + r + 11, px = x;
      if (s.kind === 'claude' || s.kind === 'post') { px = x + r + 10 + w / 2; y = s.cz * m.k + m.oz; }
      y = clamp(y, 11, 259); px = clamp(px, w / 2 + 6, g2.canvas.width - w / 2 - 6);        // lange Namen nicht am Rand abschneiden
      if (s.kind === 'post' && px - w / 2 < x + r + 6) y = clamp(y + r + 12, 11, 259);      // und dann unter die Station statt darueber
      g2.fillStyle = 'rgba(8,13,24,.75)'; g2.fillRect(px - w / 2 - 4, y - 10, w + 8, 20);
      g2.fillStyle = '#' + s.col.getHexString(); g2.fillText(t, px, y);
    }
    g2.restore();
  };
  return api;
}
