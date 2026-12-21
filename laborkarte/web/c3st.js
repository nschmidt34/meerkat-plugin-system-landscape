/* Laborkarte 3D – Setting "Raumstation". Dieselben Rechner, Bauteile, Leitungen und Helfer wie in der Stadt, aber als Stationen im Orbit:
   Claude Code hat eine eigene kleine Station mit dem Kristall, die Rechner zuhause sitzen auf einer grossen Ringstation, die Internetdienste auf einem
   Verbund kleiner Plattformen. Jeder Rechner/Dienst ist ein Modul, Bauteile haengen als Kapseln davor. Fast alles ist zu wenigen grossen Meshes
   zusammengefasst (Ziel: eingebaute Intel-Grafik). city3d.js ruft die Funktionen hier an den Stellen, an denen sonst die Stadt gebaut wird. */
import * as THREE from './vendor/three.module.min.js';
import { clamp, hash, rng, glowTex, canvasTex } from './c3kit.js';
import { createSpace } from './c3st_space.js';
import { createHighway } from './c3highway.js';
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
    this.list.push({ geo, col, m: new M4().multiplyMatrices(this.m, t) }); return this;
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
const ICON_KIND = { brain: 'hub', router: 'router', laptop: 'cupola', gpu: 'reactor', server: 'vault', mini: 'iss', printer: 'fab', board: 'probe', globe: 'globe', cloud: 'shield', cloudserver: 'habitat', disk: 'cargo', mail: 'mail', git: 'yard', spark: 'spire', pulse: 'radar' };
function solarWing(H, x, y, z, len, wid, ry = 0, n = 4) {
  const c = Math.cos(ry), s = Math.sin(ry);
  H.box(len, .22, .22, x, y, z, H2, ry);
  for (let i = 0; i < n; i++) { const t = (i + .5) / n * len - len / 2; for (const side of [-1, 1]) { const u = side * (wid / 4 + .2); H.box(len / n * .9, .14, wid / 2, x + c * t + s * u, y, z - s * t + c * u, i % 2 ? SOLAR2 : SOLAR, ry); } }
}
const MOD = {
  hub(k) {
    const { H, G, A, mov } = k, R = 29;
    H.cyl(R + 3, R + 5, 2.4, 0, 1.2, 0, H2, 48); H.tor(R + 1, .8, 0, 2.6, 0, H1);
    for (let i = 0; i < 8; i++) H.tor(R, .45, 0, 2.4, 0, H1, 0, i * Math.PI / 8, 0, 40, Math.PI);
    H.tor(R * .707, .35, 0, 2.4 + R * .707, 0, H1);
    for (const [r, c] of [[9, A], [15, mul(A, .6)], [21, mul(A, .4)], [R - 1.5, mul(A, .8)]]) G.tor(r, .22, 0, 2.5, 0, c, Math.PI / 2, 0, 0, 72);
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; G.box(.3, .12, 11, Math.sin(a) * 15, 2.5, Math.cos(a) * 15, mul(A, .35), a); }
    G.band(R + 4.1, 1.3, 72, WIN, 1.3, .7);
    H.cyl(.5, 1.5, 58, 0, 2.4 + R + 28, 0, H1, 10);
    for (const [y, r] of [[R + 12, 6.5], [R + 26, 4.5], [R + 39, 3]]) { H.tor(r, .3, 0, y, 0, H2); G.tor(r + .1, .16, 0, y + .45, 0, COOL); H.box(r * 2, .25, .25, 0, y, 0, H2); H.box(.25, .25, r * 2, 0, y, 0, H2); }
    G.sph(1.1, 0, R + 61.5, 0, mul(A, 2));
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(9.5), new THREE.MeshStandardMaterial({ color: k.col, emissive: k.col, emissiveIntensity: .85, roughness: .15, metalness: .2, flatShading: true }));
    gem.scale.y = 1.35; gem.position.y = 17.5; k.ctx.g.add(gem); k.ctx.lights.push({ m: gem.material, base: .85 });
    const O = new Parts(); O.tor(14.5, .22, 0, 0, 0, mul(A, 2.2), 1.25, 0, 0, 72); O.tor(17.5, .16, 0, 0, 0, mul(A, 1.6), 1.9, 0, .5, 72);
    for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; O.add(unit('oct', () => { const g = new THREE.OctahedronGeometry(1); return g; }), mul(A, 2.6), Math.sin(a) * 20.5, Math.sin(a * 2) * 4, Math.cos(a) * 20.5, 0, a, 0, 1.3, 2, 1.3); }
    const orb = mov(O, 'glow'); orb.position.y = 17.5;
    k.ctx.anims.push((t) => { gem.rotation.y = t * .35; gem.position.y = 17.5 + Math.sin(t * .8) * 1.2; orb.rotation.y = -t * .22; orb.position.y = gem.position.y; });
    const glass = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 16, 0, TAU, 0, Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uC: { value: new Col(.25, .45, .95) } },
      vertexShader: `varying vec3 vN, vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vV = -mv.xyz; vN = normalMatrix*normal; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 uC; varying vec3 vN, vV; void main(){ float f = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.4); gl_FragColor = vec4(uC*(f*.85 + .025), 1.);
        #include <colorspace_fragment>
      }`,
    }));
    glass.position.y = 2.4; glass.renderOrder = 5; k.ctx.g.add(glass);
    return { w: 62, d: 62, h: 46, pad: 0 };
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
   Drei Orte im selben Orbit: Claude Code (klein, mit dem Kristall), das Heimlabor (grosse Ringstation) und die Internetdienste (Verbund aus kleinen Plattformen).
   Alles uebrige (z. B. ein Rechner bei jemand anderem) bekommt einen kleinen Aussenposten. */
const CLAUDE = '#claude';
const KIND = { claude: { R: 122, top: 108, col: '#e8825f' }, ring: { R: 222, top: 98, col: '#34d399' }, cluster: { R: 210, top: 70, col: '#60a5fa' }, post: { R: 72, top: 52, col: '#fbbf24' } };

export function createStation() {
  let L = {}, ST = [], H = null, G = null, pods = [], rings = null, shipGeo = null, hw = null, fixed = [], drive = null, figGeo = null, gemGeo = null;
  const api = { stations: ST, bounds: [-600, -500, 600, 450], focus: null, lampDirty: true };
  const home = () => (typeof S !== 'undefined' && S.home) || 'nb';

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
    const put = (n, s, x, z, a, extra) => { L[n.id] = Object.assign({ st: s, x: s.cx + x, z: s.cz + z, a, lx: x, lz: z }, extra || {}); };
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
      put(mid, s, 0, 0, 0, { mid: true });
      const k = list.length, Rc = Math.max(140, k * 17);
      s.Rc = Rc; s.R = Rc + 66;
      const big = list.findIndex(n => (n.components || []).length > 8), shift = big < 0 ? 0 : big;
      list.forEach((n, i) => { const a = Math.PI * .38 + (i - shift) / k * TAU, [x, z] = polar(a, Rc); put(n, s, x, z, a); });
    }
    rest.forEach((zid, j) => {
      const list = sortN(by.get(zid)), s = make('post', zid, zname(zinfo(zid)), [0, 270, -270][j % 3], 370 + (j / 3 | 0) * 230, list, zinfo(zid).color);
      if (list.length === 1) put(list[0], s, 0, 0, 0);
      else { const r = Math.max(42, list.length * 13); s.R = r + 55; list.forEach((n, i) => { const a = i / list.length * TAU, [x, z] = polar(a, r); put(n, s, x, z, a); }); }
    });
    const b = [1e9, 1e9, -1e9, -1e9];
    for (const s of ST) { b[0] = Math.min(b[0], s.cx - s.R); b[1] = Math.min(b[1], s.cz - s.R); b[2] = Math.max(b[2], s.cx + s.R); b[3] = Math.max(b[3], s.cz + s.R); }
    api.bounds = b;
    H = new Parts(); G = new Parts(); pods = []; rings = null; api.focus = null;
    hw = createHighway(L, ST, CLAUDE); fixed = []; drive = null;
  };
  api.nodeXZ = id => { const l = L[id]; return l ? [l.x, l.z] : [0, 0]; };
  api.stationOf = id => (L[id] ? L[id].st : null);
  const claude = () => ST[0];

  /* -------------------------------------------- Wege: immer ueber die Mitte des Bereichs (c3highway.js). Eine feste Verbindung hat ihre eigene Spur. */
  api.roadPts3 = (u, v) => {
    const f = fixed.find(q => (q.chain[0] === u && q.chain[1] === v) || (q.chain[0] === v && q.chain[1] === u));
    let p = f && hw.path(f.id);
    if (p) return f.chain[0] === u ? p : p.slice().reverse();
    p = hw.center([u, v]);
    return p.length ? p : [[0, .58, 0], [0, .58, 0]];
  };
  api.roadPts = (u, v) => api.roadPts3(u, v).map(p => [p[0], p[2]]);
  /* Weg einer Figur entlang einer Knotenkette; auf der Spur ihres Auftrags, wenn der schon eine hat */
  api.travel = chain => hw.center(chain);
  api.lanes = () => hw.all();                            // alle Spuren mit ihrer Knotenkette (Pruefungen)

  api.buildNode = (n, at) => {
    const col = new Col(n.color || '#6b7a99'), l = at || L[n.id], g = new THREE.Group();
    const ctx = { n, col, g, lights: [], anims: [], w: 16, d: 16, h: 12, rot: l.a || 0 };
    const big = l.big || 1; g.scale.setScalar(big);                               // die Mitte des Heimnetzes ist groesser als die Knoten am Ring
    const world = new M4().makeRotationY(ctx.rot).scale(new V3(big, big, big)).setPosition(l.x, .5, l.z);
    const own = new Parts(), hm = hullMat(), gm = glowMat();
    const A = mul(rgb(col.clone().lerp(new Col(0x66aaff), .15)), 1.9);
    const mov = (p, kind) => { const m = meshOf(p, kind === 'glow' ? gm : hm); if (kind === 'glow' && !ctx.lights.some(q => q.m === gm)) ctx.lights.push({ m: gm, base: 1 }); ctx.g.add(m); return m; };
    H.at(world); own.at();
    const kind = ICON_KIND[n.icon] || 'generic';
    const dim = MOD[kind]({ n, col, ctx, H, G: own, A, mov, ship: (h, gg, x, y, z, s) => shipParts(h, gg, x, y, z, s) });
    Object.assign(ctx, { w: dim.w * big, d: dim.d * big, h: dim.h * big });
    if (kind !== 'hub') {
      const r = Math.max(dim.w, dim.d) * .56;
      H.cyl(r, r + 1, 1, 0, 0, 0, H4, 8); own.tor(r + .15, .16, 0, .55, 0, mul(A, .8), Math.PI / 2, 0, 0, 48);
    }
    H.at();
    if (!own.empty) { const m = meshOf(own, gm); ctx.g.add(m); if (!ctx.lights.some(q => q.m === gm)) ctx.lights.push({ m: gm, base: 1 }); }
    return ctx;
  };

  api.compLayout = (o, count) => {
    const l = L[o.id], big = count > 10, cols = big ? 6 : count > 6 ? 4 : count > 1 ? 2 : 1, rows = Math.ceil(count / cols), px = big ? 16.2 : 5.6, pz = big ? 9.4 : 6.2;   // viele Dienste: je Kachel Platz fuer ein einzeiliges Schild
    const side = big && l.st.kind === 'cluster';          // das volle Deck der Cloud liegt gerade (nicht strahlenfoermig gedreht) rechts neben seinem Server
    const z0 = o.d / 2 + (l.st.kind === 'cluster' ? 14 : 7.5), len = rows * pz + 3, wid = cols * px + 1.5;
    const turn = side ? 0 : l.a, c = Math.cos(turn), s = Math.sin(turn);
    const ox = side ? l.x + o.w / 2 + 8 + wid / 2 : l.x, oz = side ? l.z - (rows - 1) * pz / 2 - z0 : l.z;
    const at = (lx, lz) => [ox + lx * c + lz * s, oz - lx * s + lz * c];
    const [px0, pz0] = at(0, z0 + (rows - 1) * pz / 2);
    H.at(new M4().makeRotationY(turn).setPosition(px0, 0, pz0));
    H.box(wid, 1.4, len, 0, -.3, 0, H4); H.box(1.2, 5, 1.2, 0, -3.4, len / 2 - 1.5, H2);
    if (side) H.box(px0 - wid / 2 - l.x, .9, 3.2, -wid / 2 - (px0 - wid / 2 - l.x) / 2, -.2, 0, H2);          // Steg zum Server
    else H.box(2.4, .9, z0 - o.d / 2, 0, -.2, -len / 2 - (z0 - o.d / 2) / 2 + 1.6, H2);
    G.at(H.m); for (const sx of [-1, 1]) G.box(.22, .2, len - 1, sx * wid / 2, .48, 0, mul(rgb(o.ctx.col), 1.5));
    H.at(); G.at();
    return Array.from({ length: count }, (_, i) => {
      const r = Math.floor(i / cols), k = i % cols, inRow = Math.min(cols, count - r * cols);
      return at((k - (inRow - 1) / 2) * px, z0 + r * pz);
    });
  };
  /* das Symbol eines Dienstes als Scheibe ueber seinem Modul (die Module selbst sind alle gleich) */
  function emblem(name, col, flat) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const x = cv.getContext('2d'), hex = '#' + col.getHexString();
    x.fillStyle = 'rgba(8,16,34,.92)'; x.beginPath(); x.arc(64, 64, 58, 0, TAU); x.fill(); x.lineWidth = 7; x.strokeStyle = hex; x.stroke();
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const img = new Image();
    img.onload = () => { x.drawImage(img, 26, 26, 76, 76); tex.needsUpdate = true; api.lampDirty = true; };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(icon(name, 76).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace('currentColor', '#f2f6ff'));
    let sp;
    if (flat) {                                                   // liegt auf der Kachel: nichts verschiebt sich gegen sie, egal von wo man schaut
      sp = new THREE.Mesh(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      sp.position.set(0, 1.62, -.35);
    } else { sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false })); sp.scale.setScalar(3.1); sp.position.set(0, 6.1, 0); }
    sp.userData.noBatch = true;
    return sp;
  }
  api.compBuild = (c, gc, o) => {
    const l = L[o.id], g = new THREE.Group();
    const flat = ((o.ctx.n && o.ctx.n.components) || []).length > 10;
    g.rotation.y = flat && l.st.kind === 'cluster' ? 0 : l.a;
    const i = pods.length, pod = { g, flat, col: gc, lamp: new Col(0x94a3b8), k: 2.4 };
    pods.push(pod);
    const material = { emissive: { setHex(h) { pod.lamp.setHex(h); api.lampDirty = true; } } };
    Object.defineProperty(material, 'emissiveIntensity', { get: () => pod.k, set: v => { if (v !== pod.k) { pod.k = v; api.lampDirty = true; } } });
    if (c.icon && window.ICONS[c.icon]) g.add(emblem(c.icon, gc, flat));
    return { g, flat, top: flat ? 2 : c.icon ? 7 : 4.6, lamp: { material }, edge: null, i };
  };

  api.statusRing = (x, z, R) => {
    rings ||= { list: [] };
    const e = { x, z, R, col: new Col(0x94a3b8), op: .9 };
    rings.list.push(e);
    const paint = () => { rings.dirty = true; };
    const material = { color: { setHex(h) { if (e.col.getHex() !== h) { e.col.setHex(h); paint(); } } }, dispose() { } };
    Object.defineProperty(material, 'opacity', { get: () => e.op, set: v => { if (v !== e.op) { e.op = v; paint(); } } });
    return { material };
  };
  /* Feste Verbindungen: jede eine Spur. Die Farbe setzt city3d (Verkehr leuchtet auf); der Faktor faerbt sie nach ihrer Art. */
  const KINDS = { link: [1, 1, 1], service: [2.6, 1.25, .45], drop: [2.2, .5, .5], claude: [3, 1.2, .55] };
  function connect(id, a, b, kind) {
    const tint = new Col(.16, .26, .46);
    fixed.push({ id, chain: [a, b], color: KINDS[kind], tint });
    return { color: { setRGB(r, g, bl) { if (Math.abs(tint.r - r) + Math.abs(tint.g - g) + Math.abs(tint.b - bl) > .004) tint.setRGB(r, g, bl); } }, dispose() { } };
  }
  api.buildRoad = (u, v, key, kind = 'link') => [connect('e:' + key + ':' + u + '>' + v, u, v, kind)];

  /* -------------------------------------------- Helfer und Sitzungen */
  let dockN = 0;
  api.resetDock = () => { dockN = 0; };
  api.slotFor = (f, o, co, idx, total) => {
    if (!f.via && (f.boss || (!co && o.id === home()))) {
      const i = dockN++, per = 10, row = Math.floor(i / per), a = (i % per) / per * TAU + .3 + row * .31, [x, z] = polar(a, 41 + row * 8), s = claude();
      f.station = s; return [s.cx + x, s.cz + z];
    }
    const l = L[o.id]; f.station = l.st;
    if (co) { const t = idx * 2.4, r = 2.6 + Math.floor(idx / 6) * 1.4; return [co.x + Math.cos(t) * r, co.z + Math.sin(t) * r]; }
    const per = 6, row = Math.floor(idx / per), k = idx % per, n = Math.min(per, total - row * per);
    const lx = (k - (n - 1) / 2) * 2.7, lz = -(Math.max(o.w, o.d) * .56 + 3 + row * 2.6), c = Math.cos(l.a), s = Math.sin(l.a);
    return [l.x + lx * c + lz * s, l.z - lx * s + lz * c];
  };
  api.dockXZ = () => [claude().cx, claude().cz + 30];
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
  api.buildLanes = (g, jobs, dash) => {
    if (!shipGeo) { const P = new Parts(); shipParts(P, P, 0, 1.6, 0, 1); shipGeo = P.geometry(); }
    drive = hw.build(g, fixed.concat(jobs.map(j => ({ id: 'j:' + j.id, chain: j.chain, color: j.hex, flow: true }))), dash, shipGeo.clone());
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
    claude(s, g, upd) {
      const C = rgb(s.col.clone()), A = mul(C, 2);
      H.add(deckLathe(0, 66, 20, 72), DECKC); H.tor(65.4, .7, 0, DECK, 0, H2, Math.PI / 2, 0, 0, 96);
      G.tor(61.5, .5, 0, DECK + .1, 0, mul(C, 1.7), Math.PI / 2, 0, 0, 96); G.tor(36, .22, 0, DECK + .08, 0, mul(C, 1), Math.PI / 2, 0, 0, 72);
      G.band(68.6, -6, 150, WIN, 1.3, 1.1);
      for (let i = 0; i < 5; i++) {                                       // Andockarme wie Blaetter
        const a = i / 5 * TAU + .25, [x, z] = polar(a, 84), [px, pz] = polar(a, 106);
        H.box(7, 2.2, 40, x, -1, z, H1, a); G.box(.3, .25, 36, x + Math.cos(a) * 3.4, .2, z - Math.sin(a) * 3.4, A, a); G.box(.3, .25, 36, x - Math.cos(a) * 3.4, .2, z + Math.sin(a) * 3.4, A, a);
        H.cyl(15, 12, 3.2, px, -1.3, pz, H4, 6); G.tor(12.5, .35, px, .45, pz, A, Math.PI / 2, 0, 0, 6);
        shipParts(H, G, px, 2.4, pz, 1.25);
      }
      H.cyl(30, 12, 46, 0, -43, 0, H4, 32);
      for (let j = 0; j < 5; j++) G.band(28.5 - j * 3.3, -26 - j * 8, 80 - j * 10, j % 2 ? mul(C, 1.6) : WIN, 1.1, .9, 0, 0, .3, j);
      H.cyl(12, 1.5, 84, 0, -108, 0, H1, 14);
      for (const [y, r] of [[-92, 26], [-116, 17], [-136, 10]]) { H.tor(r, .8, 0, y, 0, H2); G.tor(r + .3, .35, 0, y + 1.2, 0, A); H.box(r * 2, .7, .7, 0, y, 0, H2); H.box(.7, .7, r * 2, 0, y, 0, H2); }
      G.sph(3, 0, -153, 0, mul(C, 3));
      const hub = api.buildNode({ id: CLAUDE, icon: 'brain', color: '#d97757' }, { x: s.cx, z: s.cz, a: 0 });
      H.at(new M4().makeTranslation(s.cx, 0, s.cz));
      const hg = new THREE.Group(); hg.name = 'nabe'; hg.position.set(s.cx, .5, s.cz); hg.add(hub.g); g.add(hg);
      /* drei Kreiselringe um die Station */
      const gy = new THREE.Group(); gy.position.set(s.cx, 16, s.cz); gy.userData.noBatch = true;
      const RP = new Parts(), RL = new Parts();
      [[92, .28, 0], [103, -.5, .35], [114, .75, -.55]].forEach(([r, tx, tz], i) => {
        RP.tor(r, 1.3, 0, 0, 0, i ? H2 : H1, Math.PI / 2 + tx, 0, tz, 120); RL.tor(r, .42, 0, 1.45, 0, mul(C, i ? 1.5 : 2.2), Math.PI / 2 + tx, 0, tz, 120);
      });
      gy.add(meshOf(RP, hullMat()), meshOf(RL, glowMat())); g.add(gy);
      upd.push((t, dt) => { gy.rotation.y = t * .06; hub.anims.forEach(a => a(t, dt, {})); hub.lights.forEach(l => l.m.emissiveIntensity = l.base); });
    },
    ring(s, g, upd) {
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
      const RH = 208 * k, YH = -56, rh = new Parts(), rg = new Parts();
      const hp = [[RH - 12, YH - 8], [RH + 12, YH - 8], [RH + 17, YH - 2.5], [RH + 17, YH + 2.5], [RH + 12, YH + 8], [RH - 12, YH + 8], [RH - 17, YH + 2.5], [RH - 17, YH - 2.5], [RH - 12, YH - 8]].map(p => new THREE.Vector2(p[0], p[1]));
      const hg = new THREE.LatheGeometry(hp, 144); hg.computeVertexNormals(); rh.add(hg, H1);
      for (let i = 0; i < 18; i++) { const a = i / 18 * TAU, [x, z] = polar(a, RH); rh.box(37, 19, 6.5, x, YH, z, i % 3 ? H4 : H2, a + Math.PI / 2); }
      rg.band(RH + 17.1, YH, 360, WIN, 1.8, 1.4, 0, 0, .3); rg.band(RH - 17.1, YH, 320, COOL, 1.6, 1.2, 0, 0, .45);
      rg.tor(RH, .5, 0, YH + 8.3, 0, mul(C, 1.4), Math.PI / 2, 0, 0, 144);
      { const q = rng(5); for (let i = 0; i < 260; i++) { const a = q() * TAU, [x, z] = polar(a, RH - 10 + q() * 20); rg.box(.9 + q() * 2, .3, .9, x, YH + 8.2, z, q() < .7 ? WIN : COOL, a); } }
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * TAU, len = RH - 16 - 18, [x, z] = polar(a, 18 + len / 2);
        rh.cyl(3, 3, len, x, YH, z, H2, 10, Math.PI / 2, a);
        for (let j = 0; j < 12; j++) { const [wx, wz] = polar(a, 32 + j * 13); rg.box(.4, .7, 3, wx, YH + 3.1, wz, WIN, a); }
      }
      const spin = new THREE.Group(); spin.name = 'habitatring'; spin.position.set(s.cx, 0, s.cz); spin.userData.noBatch = true;
      spin.add(meshOf(rh, hullMat()), meshOf(rg, glowMat())); g.add(spin);
      upd.push(t => { spin.rotation.y = t * .022; });
    },
    cluster(s) {
      const C = rgb(s.col.clone()), pads = s.nodes.map(id => L[id]);
      const outer = pads.filter(l => !l.mid).sort((a, b) => a.a - b.a);
      pads.forEach((l, i) => {
        const r = l.mid ? 36 : 27, m = H.m;
        const T = new M4().multiplyMatrices(m, new M4().makeRotationY(l.a).setPosition(l.lx, 0, l.lz));
        H.at(T); G.at(T);
        H.add(deckLathe(0, r, 11, 6), DECKC); G.tor(r - 1.8, .42, 0, DECK + .1, 0, mul(C, 1.7), Math.PI / 2, 0, 0, 6);
        G.band(r + 1.7, -3.6, 42, WIN, 1.1, .9, 0, 0, .35, i);
        const kl = 26 + (i * 17) % 34;
        H.cyl(r * .42, r * .25, kl, 0, -11 - kl / 2, 0, H1, 12);
        for (let j = 0; j < kl / 7; j++) G.band(r * (.42 - j * .022), -15 - j * 6, 28, j % 3 === 2 ? mul(C, 1.6) : WIN, .8, .7, 0, 0, .35, i + j);
        H.cyl(1.2, .3, 26, 0, -11 - kl - 13, 0, H2, 6); G.sph(1.3, 0, -11 - kl - 27, 0, mul(C, 2.6));
        if (!l.mid && i % 2) solarWing(H, 0, -11 - kl * .55, 0, r * 3.1, 17, 0, 6);
        else if (!l.mid) { H.tor(r * .95, 1.6, 0, -11 - kl * .5, 0, H2, Math.PI / 2, 0, 0, 48); G.tor(r * .95 + 1.65, .3, 0, -11 - kl * .5, 0, mul(C, 1.5), Math.PI / 2, 0, 0, 48); H.box(r * 1.9, .9, .9, 0, -11 - kl * .5, 0, H2); H.box(.9, .9, r * 1.9, 0, -11 - kl * .5, 0, H2); }
        H.at(m); G.at(m);
      });
      outer.forEach((l, i) => {
        const n = outer[(i + 1) % outer.length], d0 = 30 / Math.hypot(l.lx, l.lz);
        tube(l.lx * d0, l.lz * d0, l.lx * (1 - 24 / s.Rc), l.lz * (1 - 24 / s.Rc), -4.5, 3.2, H1, WIN);
        if (outer.length > 2) {
          const dx = n.lx - l.lx, dz = n.lz - l.lz, len = Math.hypot(dx, dz), f = 24 / len;
          if (len > 56) {
            const x0 = l.lx + dx * f, z0 = l.lz + dz * f, x1 = n.lx - dx * f, z1 = n.lz - dz * f, a = Math.atan2(dx, dz);
            for (const o of [-3, 3]) H.box(.9, .9, len - 48, (x0 + x1) / 2 + Math.cos(a) * o, -6, (z0 + z1) / 2 - Math.sin(a) * o, H2, a);
            for (let t = 8; t < len - 48; t += 11) H.box(6.6, .6, .6, x0 + Math.sin(a) * t, -6, z0 + Math.cos(a) * t, H1, a);
            G.sph(1.1, (x0 + x1) / 2, -4.6, (z0 + z1) / 2, mul(C, 2.4), 8);
          }
        }
      });
    },
    post(s) {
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
      const rim = s.kind === 'ring' ? 140 * s.scale : s.kind === 'cluster' ? s.Rc + 34 : s.kind === 'claude' ? 124 : s.R - 18, n = s.kind === 'post' ? 8 : 24, c = rgb(s.col);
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
  api.buildExtras = (g, city) => {
    const hull = meshOf(H, hullMat()); hull.name = 'rumpf'; hull.userData.noBatch = true; g.add(hull);
    const glow = meshOf(G, glowMat()); glow.name = 'fenster'; glow.userData.noBatch = true; g.add(glow);
    H = new Parts(); G = new Parts();
    const cs = claude(), proxy = new THREE.Mesh(new THREE.BoxGeometry(34, 40, 34), new THREE.MeshBasicMaterial({ visible: false }));
    proxy.position.set(cs.cx, 19, cs.cz); proxy.userData.pick = { type: 'claude', id: CLAUDE }; g.add(proxy); city.pick.push(proxy);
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
    if (s.kind === 'kino') return s.html();                    // das Kino (c3kino.js) bringt Schild und Blickpunkt selbst mit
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
  api.labelAnchor = (s, cam, out) => {
    if (s.kind === 'kino') return s.anchor(out);
    const dx = s.cx - cam.x, dz = s.cz - cam.z, h = Math.hypot(dx, dz) || 1, f = s.R * { claude: .85, ring: 1, cluster: .98, post: .9 }[s.kind] / h;
    return out.set(s.cx + dx * f, { claude: 50, ring: -25, cluster: 8, post: 30 }[s.kind], s.cz + dz * f);
  };
  api.near = (mode, rts, camera) => {
    let best = null, bd = 1e9;
    for (const s of ST) {
      let d;
      if (mode === 'rts') { d = Math.hypot(rts.tx - s.cx, rts.tz - s.cz) / s.R; if (d > 1.15 || rts.dist > Math.max(430, s.R * 3.1)) continue; }
      else { const p = camera.position; d = Math.hypot(p.x - s.cx, p.y * .8, p.z - s.cz) / s.R; if (d > Math.max(3.2, 330 / s.R)) continue; }
      if (d < bd) { bd = d; best = s; }
    }
    api.focus = best; return best;
  };
  api.viewOf = (s, cam) => {
    if (s.kind === 'kino') return s.view(cam);
    const d = s.R * { claude: 2.55, ring: 1.75, cluster: 1.9, post: 3.3 }[s.kind];
    return cam === 'rts' ? { tx: s.cx, ty: 0, tz: s.cz + s.R * .08, yaw: 0, pitch: .8, dist: d }
      : { x: s.cx, y: Math.sin(.6) * d, z: s.cz + Math.cos(.6) * d, yaw: 0, pitch: -.6 };
  };
  api.overview = (cam, fov, aspect) => {
    const b = api.bounds, cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2, w = b[2] - b[0], d = b[3] - b[1], th = 2 * Math.tan(fov * Math.PI / 360), pitch = .82;
    const dist = clamp(Math.max(w * 1.1 / (th * aspect), d * Math.sin(pitch) * 1.55 / th), 500, 2400);
    return cam === 'rts' ? { tx: cx, ty: 0, tz: cz + d * .1, yaw: 0, pitch, dist }
      : { x: cx, y: Math.sin(pitch) * dist, z: cz + d * .1 + Math.cos(pitch) * dist, yaw: 0, pitch: -pitch };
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
    for (const t of [home(), 'anthropic']) {
      const a = claude(), b = L[t] && L[t].st; if (!b || b === a) continue;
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
