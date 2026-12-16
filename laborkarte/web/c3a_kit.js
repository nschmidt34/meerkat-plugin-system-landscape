/* Bauhilfen der Gebaeude Teil A: Sammler (Acc) fuehrt Teile je Material zu einer Geometrie zusammen (wenige Zeichenaufrufe),
   dazu gecachte Materialien (Beton, Metall, Glas, Putz ...) und Leuchtmaterialien. Koordinaten wie in c3bkit.js: x,z = Mitte, y = Unterkante. */
import { THREE, Col, TEX, Q, rng, std, glowTex } from './c3kit.js';
import { RoundedBoxGeometry } from './vendor/jsm/geometries/RoundedBoxGeometry.js';
import { concreteSet, brushedSet, plasterSet, paverSet, gratingSet, louverSet, facadeSet, ctex, coneTex, poolTex } from './c3a_tex.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _n3 = new THREE.Matrix3(), _v = new THREE.Vector3();
const GC = new Map();
const cached = (k, f) => { let g = GC.get(k); if (!g) GC.set(k, g = f()); return g; };

/* Sammler: put(geo, mat, matrix, opt) sammelt, flush() erzeugt je Material (und Schattenart) genau ein Mesh. */
export class Acc {
  constructor(ctx, parent) { this.ctx = ctx; this.parent = parent || ctx.g; this.b = new Map(); this.meshes = []; }
  put(geo, mat, matrix, o = {}) {
    const cast = o.cast !== false, recv = o.recv !== false, key = mat.uuid + (cast ? 'c' : 'n') + (recv ? 'r' : 'x');
    let b = this.b.get(key); if (!b) this.b.set(key, b = { mat, cast, recv, pos: [], nor: [], uv: [], idx: [], n: 0 });
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv, cnt = P.count, base = b.n;
    _n3.getNormalMatrix(matrix);
    const proj = o.uv !== 'native', tile = o.tile || (mat.userData && mat.userData.tile) || [4, 4], tu = tile[0] || tile, tv = tile[1] || tile[0] || tile, sh = o.shift || [0, 0];
    const wp = [], wn = []; let mnx = 1e9, mny = 1e9, mnz = 1e9;
    for (let i = 0; i < cnt; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(matrix); wp.push(_v.x, _v.y, _v.z); mnx = Math.min(mnx, _v.x); mny = Math.min(mny, _v.y); mnz = Math.min(mnz, _v.z);
      _v.fromBufferAttribute(N, i).applyMatrix3(_n3).normalize(); wn.push(_v.x, _v.y, _v.z);
    }
    for (let i = 0; i < cnt; i++) {
      const x = wp[i * 3], y = wp[i * 3 + 1], z = wp[i * 3 + 2], nx = wn[i * 3], ny = wn[i * 3 + 1], nz = wn[i * 3 + 2];
      b.pos.push(x, y, z); b.nor.push(nx, ny, nz);
      if (proj) { const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz); let u, v; if (ax >= ay && ax >= az) { u = z - mnz; v = y - mny; } else if (az >= ay) { u = x - mnx; v = y - mny; } else { u = x - mnx; v = z - mnz; } b.uv.push(u / tu + sh[0], v / tv + sh[1]); }
      else if (U) b.uv.push(U.getX(i), U.getY(i)); else b.uv.push(0, 0);
    }
    if (geo.index) { const ix = geo.index; for (let i = 0; i < ix.count; i++) b.idx.push(ix.getX(i) + base); } else for (let i = 0; i < cnt; i++) b.idx.push(i + base);
    b.n += cnt; return this;
  }
  xf(x, y, z, rot, scl) { _e.set(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z); if (scl) _s.set(scl[0], scl[1], scl[2]); else _s.set(1, 1, 1); return _m.compose(_p, _q, _s); }
  /* Kiste: o.r = Kantenradius (abgefast), o.rot = [rx,ry,rz] */
  box(mat, w, h, d, x, y, z, o = {}) { const r = Math.min(o.r || 0, Math.min(w, h, d) / 2 - .001); const g = r > 0 ? cached(`rb${w}|${h}|${d}|${r}|${o.seg || 2}`, () => new RoundedBoxGeometry(w, h, d, o.seg || 2, r)) : cached(`b${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d)); return this.put(g, mat, this.xf(x, y + h / 2, z, o.rot), o); }
  cyl(mat, rt, rb, h, x, y, z, o = {}) { const g = cached(`c${rt}|${rb}|${h}|${o.seg || 24}|${o.open ? 1 : 0}`, () => new THREE.CylinderGeometry(rt, rb, h, o.seg || 24, 1, !!o.open)); return this.put(g, mat, this.xf(x, y + h / 2, z, o.rot), Object.assign({ uv: 'native' }, o)); }
  sph(mat, r, x, y, z, o = {}) { const g = cached(`s${r}|${o.seg || 16}`, () => new THREE.SphereGeometry(r, o.seg || 16, Math.max(6, (o.seg || 16) * .7 | 0))); return this.put(g, mat, this.xf(x, y, z, o.rot, o.scl), Object.assign({ uv: 'native' }, o)); }
  torus(mat, R, t, x, y, z, o = {}) { const g = cached(`t${R}|${t}|${o.seg || 40}`, () => new THREE.TorusGeometry(R, t, 8, o.seg || 40)); return this.put(g, mat, this.xf(x, y, z, o.rot || [Math.PI / 2, 0, 0]), Object.assign({ uv: 'native' }, o)); }
  plane(mat, w, h, x, y, z, o = {}) { const g = cached(`p${w}|${h}`, () => new THREE.PlaneGeometry(w, h)); return this.put(g, mat, this.xf(x, y, z, o.rot), Object.assign({ uv: 'native' }, o)); }
  geo(mat, g, x, y, z, o = {}) { return this.put(g, mat, this.xf(x, y, z, o.rot, o.scl), o); }
  /* Rohr/Kabel entlang Punkten [[x,y,z]...] (Catmull-Rom, o.sharp = eckig) */
  tube(mat, pts, r, o = {}) {
    const P = pts.map(p => new THREE.Vector3(...p)); const curve = o.sharp ? new THREE.CatmullRomCurve3(P, false, 'catmullrom', 0) : new THREE.CatmullRomCurve3(P, false, 'catmullrom', .3);
    const g = new THREE.TubeGeometry(curve, o.segs || P.length * (o.sharp ? 2 : 8), r, o.radial || 8, false); this.put(g, mat, _m.identity(), Object.assign({ uv: 'native', cast: false }, o)); g.dispose(); return this;
  }
  /* Spiegel an x=0 (fuer symmetrische Teile): fn(sx) wird fuer sx=-1 und 1 aufgerufen */
  mirror(fn) { fn(1); fn(-1); }
  flush() {
    for (const b of this.b.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setIndex(b.n > 65000 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      const m = new THREE.Mesh(g, b.mat); m.castShadow = b.cast; m.receiveShadow = b.recv; this.parent.add(m); this.meshes.push(m); this.ctx.tris = (this.ctx.tris || 0) + b.idx.length / 3;
    }
    this.b.clear(); return this.meshes;
  }
}

/* ---------- Materialien (global gecacht) ---------- */
const MC = {};
const mat = (k, f) => MC[k] ||= f();
const tint = (c) => new Col(c);
export const MAT = {
  /* Sichtbeton, Kachel 8 Einheiten */
  concrete: (c = 0xc9ced8, o = {}) => mat('conc' + c + JSON.stringify(o), () => { const s = concreteSet(), m = new THREE.MeshStandardMaterial(Object.assign({ color: c, map: s.map, roughnessMap: s.rough, bumpMap: s.bump, bumpScale: 1.6, roughness: 1, metalness: 0 }, o)); m.userData.tile = [8, 8]; return m; }),
  plaster: (c = 0xe8e2d6, o = {}) => mat('pla' + c + JSON.stringify(o), () => { const s = plasterSet(), m = new THREE.MeshStandardMaterial(Object.assign({ color: c, map: s.map, roughnessMap: s.rough, bumpMap: s.bump, bumpScale: .6, roughness: 1, metalness: 0 }, o)); m.userData.tile = [6, 6]; return m; }),
  /* gebuerstetes Metall (mittlere Metallizitaet, damit es auch ohne Umgebungskarte nicht schwarz wird) */
  metal: (c = 0xaab4c8, o = {}) => mat('met' + c + JSON.stringify(o), () => { const s = brushedSet(), m = new THREE.MeshStandardMaterial(Object.assign({ color: c, map: s.map, roughnessMap: s.rough, bumpMap: s.bump, bumpScale: .5, roughness: .75, metalness: .62 }, o)); m.userData.tile = [6, 6]; return m; }),
  paint: (c = 0x2a3550, o = {}) => mat('pai' + c + JSON.stringify(o), () => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: .5, metalness: .35 }, o))),
  matte: (c = 0x161d2e, o = {}) => mat('mat' + c + JSON.stringify(o), () => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: .85, metalness: .05 }, o))),
  glass: (c = 0x16243f, o = {}) => mat('gla' + c + JSON.stringify(o), () => new THREE.MeshPhysicalMaterial(Object.assign({ color: c, roughness: .08, metalness: .25, clearcoat: 1, clearcoatRoughness: .04, reflectivity: .9 }, o))),
  pave: (c = 0x8a93a6, o = {}) => mat('pav' + c + JSON.stringify(o), () => { const s = paverSet(), m = new THREE.MeshStandardMaterial(Object.assign({ color: c, map: s.map, roughnessMap: s.rough, bumpMap: s.bump, bumpScale: 1.2, roughness: 1, metalness: 0 }, o)); m.userData.tile = [4, 4]; return m; }),
  grate: (c = 0x8791a6, o = {}) => mat('gra' + c + JSON.stringify(o), () => { const s = gratingSet(), m = new THREE.MeshStandardMaterial(Object.assign({ color: c, map: s.map, roughnessMap: s.rough, bumpMap: s.bump, bumpScale: 1, roughness: 1, metalness: .5 }, o)); m.userData.tile = [2, 2]; return m; }),
  louver: (c = 0xb4bccc, o = {}) => mat('lou' + c + JSON.stringify(o), () => { const s = louverSet(), m = new THREE.MeshStandardMaterial(Object.assign({ color: c, map: s.map, roughnessMap: s.rough, bumpMap: s.bump, bumpScale: 1.5, roughness: 1, metalness: .4 }, o)); m.userData.tile = [2, 2]; return m; }),
};

/* Leuchtmaterial (ueber ctx.lights dimmbar), gleiche Farbe+Staerke teilen ein Material */
export function emis(ctx, color, k = 1.6, o = {}) {
  const key = 'e' + new Col(color).getHexString() + '|' + k + '|' + (o.map ? o.map.uuid : ''); ctx._em = ctx._em || {};
  if (ctx._em[key]) return ctx._em[key];
  const m = new THREE.MeshStandardMaterial(Object.assign({ color: 0x050810, emissive: color, emissiveIntensity: k, roughness: .9, metalness: 0 }, o.map ? { emissiveMap: o.map, emissive: 0xffffff } : {}, o.mat || {}));
  ctx.lights.push({ m, base: k }); return ctx._em[key] = m;
}
/* Fassadenmaterial: Putz/Beton mit Fenstern, Leuchtkarte in ctx.lights. opt: cols,rows (Zellen je Kachel), pw,ph (Zellgroesse in Welteinheiten), style, lit, seed, wall (Wandton), color (Multiplikator), em (Leuchtstaerke), glass (true: Physical) */
export function facadeMat(ctx, o = {}) {
  const { cols = 8, rows = 8, pw = 3, ph = 3.6, style = 'punched', lit = .55, seed = 1, wall = '#d8dde8', color = 0xffffff, em = 1.6, accent } = o;
  const s = facadeSet({ cols, rows, style, lit, seed, wall, accent, cw: o.cw || 128, ch: o.ch || 128 });
  const base = { color, map: s.map, roughnessMap: s.rough, bumpMap: s.bump, bumpScale: style === 'curtain' ? .8 : 2.2, emissive: 0xffffff, emissiveMap: s.em, emissiveIntensity: em, roughness: 1, metalness: style === 'curtain' ? .35 : .08 };
  const m = style === 'curtain' ? new THREE.MeshPhysicalMaterial(Object.assign(base, { clearcoat: .6, clearcoatRoughness: .08 })) : new THREE.MeshStandardMaterial(base);
  m.userData.tile = [cols * pw, rows * ph]; ctx.lights.push({ m, base: em }); return m;
}
/* Wandkiste mit zufaelliger Spaltenverschiebung der Fensterkarte (jede Wand sieht anders aus). */
export function wallBox(acc, m, w, h, d, x, y, z, o = {}) {
  const t = m.userData.tile, pw = t[0] / (o.cols || 8), ph = t[1] / (o.rows || 8), r = acc._wr ||= rng(7);
  const sh = [Math.floor(r() * (o.cols || 8)) * pw / t[0], Math.floor(r() * (o.rows || 8)) * ph / t[1]];
  return acc.box(m, w, h, d, x, y, z, Object.assign({ shift: sh, r: .22, seg: 2 }, o));
}

/* weiche additive Sprites/Kegel (Leuchthof, Lichtkegel, Bodenfleck) */
export function halo(ctx, color, size, x, y, z, op = .5, map) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: map || glowTex(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: op, fog: false })); s.scale.setScalar(size); s.position.set(x, y, z); s.raycast = () => { }; ctx.g.add(s); return s; }
/* Lichtkegel (Kegelstumpf, additiv) von oben nach unten: oben Radius r0, unten r1, Hoehe h, Unterkante y */
export function lightCone(ctx, color, r0, r1, h, x, y, z, op = .22, map) {
  const m = new THREE.MeshBasicMaterial({ color, map: map || coneTex(), transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }); const g = new THREE.CylinderGeometry(r0, r1, h, 24, 1, true);
  const o = new THREE.Mesh(g, m); o.position.set(x, y + h / 2, z); o.raycast = () => { }; ctx.g.add(o); return o;
}
/* Bodenfleck (Lichtlache) additiv */
export function pool(ctx, color, size, x, z, y = .06, op = .5, map) { const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: map || poolTex(), color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.raycast = () => { }; ctx.g.add(m); return m; }
