/* Wiederverwendbare Kleinteile fuer die Gebaeude Teil A: Gelaender, Baeume, Klimageraete, Laternen, Solarpaneele, Tanks, Treppen, Antennen. Alle schreiben in einen Sammler (Acc). */
import { THREE, Col, rng, glowTex } from './c3kit.js';
import { MAT, emis, halo, pool } from './c3a_kit.js';
import { solarTex } from './c3a_tex.js';

/* Stab/Balken von (x0,z0) nach (x1,z1) auf Hoehe y (Unterkante), Dicke th, Hoehe h */
export function seg(A, m, x0, z0, x1, z1, y, th, h, o = {}) { const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); return A.box(m, th, h, L, (x0 + x1) / 2, y, (z0 + z1) / 2, Object.assign({ rot: [0, Math.atan2(dx, dz), 0], cast: false }, o)); }
/* Gelaender mit Pfosten, Handlauf und Glasfeld laengs eines Linienzugs */
export function rail(A, ctx, pts, y, h = 1, o = {}) {
  const post = o.post || MAT.metal(0xc3ccdc), glass = o.glass || MAT.glass(0x9ec5ff, { transparent: true, opacity: .2, depthWrite: false, roughness: .05, metalness: 0 }), step = o.step || 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / step));
    for (let k = 0; k <= n; k++) A.cyl(post, .06, .06, h, x0 + (x1 - x0) * k / n, y, z0 + (z1 - z0) * k / n, { seg: 6, cast: false });
    seg(A, post, x0, z0, x1, z1, y + h - .05, .09, .09); if (glass !== false) seg(A, glass, x0, z0, x1, z1, y + .12, .03, h - .2, { cast: false, recv: false });
  }
}
/* Baum: Stamm + facettierte Krone (leicht leuchtende Blaetter fuer die Nacht ueber Farbe) */
export function tree(A, x, z, r = 1.6, h = 3, seed = 1, y0 = 0) {
  const rg = rng(seed * 7 + 3), bark = MAT.matte(0x3a2d24, { roughness: .95 }), leaf = MAT.matte(0x2f6f4a, { roughness: .9 }), leaf2 = MAT.matte(0x3f8a58, { roughness: .9 });
  A.cyl(bark, r * .12, r * .18, h, x, y0, z, { seg: 7 });
  const g = new THREE.IcosahedronGeometry(r, 1);
  A.geo(leaf, g, x, y0 + h + r * .55, z, { scl: [1, .9, 1], rot: [0, rg() * 3, 0] }); A.geo(leaf2, g, x + r * .45, y0 + h + r * .2, z + r * .2, { scl: [.55, .5, .55], rot: [0, rg() * 3, 0] }); A.geo(leaf2, g, x - r * .4, y0 + h + r * .9, z - r * .2, { scl: [.5, .5, .5], rot: [0, rg() * 3, 0] });
}
export function bush(A, x, z, w, d, y0 = 0, seed = 1) {
  const rg = rng(seed), leaf = MAT.matte(0x2a6a45, { roughness: .9 }), leaf2 = MAT.matte(0x3b8656, { roughness: .9 }), g = new THREE.IcosahedronGeometry(.5, 1), n = Math.max(2, Math.round(w * d / .9));
  for (let i = 0; i < n; i++) { const s = .7 + rg() * .6; A.geo(i % 3 ? leaf : leaf2, g, x + (rg() - .5) * w, y0 + .3 + rg() * .15, z + (rg() - .5) * d, { scl: [s, s * .8, s], rot: [0, rg() * 3, 0], cast: false }); }
}
/* Pflanzkasten (Beton) mit Buschwerk */
export function planter(A, x, z, w, d, y0 = 0, seed = 1) { A.box(MAT.concrete(0xb9bfca), w, .55, d, x, y0, z, { r: .08 }); A.box(MAT.matte(0x2a1f18), w - .2, .06, d - .2, x, y0 + .52, z, { cast: false }); bush(A, x, z, w - .3, d - .3, y0 + .55, seed); }
/* Klimageraet (Dach): Kasten, Lamellen, Ventilatorgitter oben. Rueckgabe: Ventilatormitte fuer Drehfluegel */
export function hvac(A, ctx, x, y, z, w = 2.6, d = 1.8, h = 1.4, rotY = 0) {
  A.box(MAT.paint(0xc9d0de, { metalness: .5, roughness: .55 }), w, h, d, x, y, z, { r: .06, rot: [0, rotY, 0] });
  const c = Math.cos(rotY), s = Math.sin(rotY);
  A.box(MAT.louver(0xb4bccc), w - .3, h - .3, .06, x + s * (d / 2 + .0), y + .15, z + c * (d / 2 + .0), { rot: [0, rotY, 0], cast: false, uv: 'native' });
  A.cyl(MAT.matte(0x0d1220), d * .36, d * .36, .06, x, y + h, z, { seg: 20, cast: false }); A.torus(MAT.metal(0x9aa6bc), d * .37, .04, x, y + h + .03, z, { cast: false });
  for (let k = 0; k < 3; k++) A.box(MAT.metal(0x9aa6bc), d * .72, .025, .04, x, y + h + .05, z, { rot: [0, k * 1.0472, 0], cast: false });
}
/* Rohrleitung: senkrecht + waagerecht, Isolierung hell */
export function pipeRun(A, pts, r, mat, o = {}) { A.tube(mat || MAT.metal(0xb8c2d4), pts, r, Object.assign({ sharp: true, radial: 10, cast: true }, o)); }
/* Antenne / Funkmast mit Querstreben und Warnlicht */
export function mast(A, ctx, x, y, z, h, o = {}) {
  const m = MAT.metal(0xd0d6e2, { metalness: .5 });
  A.cyl(m, .06, .1, h, x, y, z, { seg: 8 });
  for (let k = 1; k <= (o.bars || 3); k++) { const yy = y + h * (k / ((o.bars || 3) + 1)), w = (o.bars || 3) + 1 - k + .6; A.box(m, w, .05, .05, x, yy, z, { cast: false }); A.box(m, .05, .05, w * .8, x, yy + .35, z, { cast: false }); }
}
/* Laterne: Mast, Lampenkopf, Leuchthof und Bodenfleck */
export function lamp(A, ctx, x, z, h = 4, col = 0xffe2a8, k = 2.2) {
  A.cyl(MAT.paint(0x1a2236), .07, .11, h, x, 0, z, { seg: 8 }); A.sph(emis(ctx, col, k), .22, x, h + .15, z, { seg: 10, cast: false });
  halo(ctx, col, 3.0, x, h + .15, z, .3); pool(ctx, col, 7, x, z, .08, .22);
}
/* Poller mit Leuchtring */
export function bollard(A, ctx, x, z, col = 0xc4b5fd) { A.cyl(MAT.metal(0x8f9ab0), .16, .18, .75, x, 0, z, { seg: 10 }); A.cyl(emis(ctx, col, 2), .165, .165, .06, x, .6, z, { seg: 10, cast: false }); }
/* Solarpaneel-Reihe: n Paneele nebeneinander (Breite b), geneigt */
export function solar(A, x, y, z, n = 4, b = 2.2, d = 1.5, tilt = .5, rotY = 0) {
  const tx = solarTex(); const m = TEXM.solar ||= new THREE.MeshStandardMaterial({ color: 0xffffff, map: tx, roughness: .22, metalness: .55 });
  const c = Math.cos(rotY), s = Math.sin(rotY), fr = MAT.metal(0xc3ccdc);
  for (let i = 0; i < n; i++) { const off = (i - (n - 1) / 2) * (b + .08); A.box(m, b, .07, d, x + c * off, y + .55 + .35, z - s * off, { rot: [-tilt, rotY, 0], tile: 1, uv: 'native' }); }
  for (let i = 0; i <= n; i++) { const off = (i - n / 2) * (b + .08); A.cyl(fr, .04, .04, .9, x + c * off, y, z - s * off, { seg: 6 }); }
}
const TEXM = {};
/* Treppe (gerade): von (x,y0,z) aufwaerts in +z oder +x, n Stufen */
export function stairs(A, m, x, y0, z, w, n, rise, run, dir = 'z') { for (let i = 0; i < n; i++) { if (dir === 'z') A.box(m, w, rise * (i + 1), run, x, y0, z + i * run + run / 2, { r: .02 }); else A.box(m, run, rise * (i + 1), w, x + i * run + run / 2, y0, z, { r: .02 }); } }
