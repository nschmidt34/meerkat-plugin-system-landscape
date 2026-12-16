/* Baeume und Buesche der 3D-Stadt: drei Arten (Laub, Nadel, Birke), je als InstancedMesh mit Wind im Vertex-Shader. */
import { THREE, V3, Col, clamp, lerp, rng, vnoise, GB, mat4, instMesh, leafTex, addWind, WS, TEX } from './c3w_kit.js';

const lin = (r, g, b) => [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];     // sRGB-aehnliche Angabe -> linear
const jit = (c, r, k = .12) => [c[0] * (1 + (r() - .5) * k * 2), c[1] * (1 + (r() - .5) * k * 2), c[2] * (1 + (r() - .5) * k * 2)];

/* verbeulte Laubkugel mit Farbverlauf (unten dunkel, oben hell) */
function blob(gb, cx, cy, cz, rad, detail, col, seed, sy = 1) {
  const geo = new THREE.IcosahedronGeometry(rad, detail), pos = geo.attributes.position, nor = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), n = vnoise(x * 1.7 + seed, y * 1.7 + z * .9 + seed * 1.3, seed) , k = 1 + (n - .5) * .5;
    pos.setXYZ(i, x * k, y * k * sy, z * k);
  }
  geo.computeVertexNormals();
  // Vertexfarben: Hoehe + Rauschen
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) / rad, n = vnoise(pos.getX(i) * 2.3 + seed, pos.getZ(i) * 2.3 + seed * 2, seed + 5), l = .62 + .38 * clamp(y * .5 + .5, 0, 1) + (n - .5) * .35; cols[i * 3] = col[0] * l; cols[i * 3 + 1] = col[1] * l; cols[i * 3 + 2] = col[2] * l; }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.translate(cx, cy, cz); gb.geoColored(geo); geo.dispose();
}
GB.prototype.geoColored = function (g) {                  // Geometrie mit eigenen Vertexfarben anhaengen
  const base = this.p.length / 3, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, col = g.attributes.color;
  for (let i = 0; i < pos.count; i++) { this.p.push(pos.getX(i), pos.getY(i), pos.getZ(i)); this.n.push(nor.getX(i), nor.getY(i), nor.getZ(i)); this.u.push(uv.getX(i) * 3, uv.getY(i) * 3); this.c.push(col.getX(i), col.getY(i), col.getZ(i)); }
  if (g.index) for (let i = 0; i < g.index.count; i++) this.i.push(base + g.index.getX(i)); else for (let i = 0; i < pos.count; i++) this.i.push(base + i);
};
function trunk(gb, r0, r1, h, col, lean = 0, y0 = 0, seg = 8) {
  const geo = new THREE.CylinderGeometry(r1, r0, h, seg, 3, true); geo.translate(0, h / 2 + y0, 0);
  const pos = geo.attributes.position; for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) + lean * (pos.getY(i) / h) ** 2);
  geo.computeVertexNormals(); gb.geo(geo, new THREE.Matrix4(), col); geo.dispose();
}

export function treeGeo(kind, seed = 1, lite = false) {
  const r = rng(seed * 7919 + 13), gb = new GB(), d = lite ? 0 : 1, bark = lin(.28, .2, .14);
  if (kind === 'oak') {                                                       // Laubbaum
    trunk(gb, .32, .18, 3.0, bark, .1, 0, lite ? 6 : 9);
    if (!lite) { const br = new THREE.CylinderGeometry(.05, .1, 1.6, 5); br.translate(0, .8, 0); [[.9, 2.6, 0, .9], [-.7, 2.8, .5, -.8], [.1, 3.0, -.8, 0]].forEach(([x, y, z, a], i) => gb.geo(br, mat4(0, y, 0, i * 2.1, 1, 1, 1, 0, a), bark)); br.dispose(); }
    const leaf = lin(.2, .36, .1);
    const bl = [[0, 5.2, 0, 2.3], [1.5, 4.3, .5, 1.6], [-1.4, 4.6, -.4, 1.7], [.3, 4.2, -1.5, 1.5], [-.2, 6.4, .3, 1.5], [.9, 5.9, 1.1, 1.3]];
    bl.forEach((b, i) => blob(gb, b[0], b[1], b[2], b[3], d + (lite ? 0 : 1), jit(leaf, r, .16), seed + i, .9));
  } else if (kind === 'pine') {                                               // Nadelbaum
    trunk(gb, .26, .14, 2.0, lin(.22, .15, .1), 0, 0, 6);
    const tiers = [[1.6, 3.2, 3.0], [3.0, 2.7, 2.7], [4.4, 2.2, 2.4], [5.7, 1.7, 2.1], [6.9, 1.15, 1.9]], seg = lite ? 7 : 12;
    tiers.forEach(([y, rad, h], i) => {
      const cone = new THREE.ConeGeometry(rad, h, seg, lite ? 1 : 2, false); cone.translate(0, y + h / 2, 0); const pos = cone.attributes.position, cols = new Float32Array(pos.count * 3), g0 = lin(.13, .34, .17);
      for (let q = 0; q < pos.count; q++) { const x = pos.getX(q), z = pos.getZ(q), a = Math.atan2(z, x), n = vnoise(a * 3 + i * 5, y, seed) * .5 + .75; const rr = Math.hypot(x, z); pos.setXYZ(q, x * n, pos.getY(q), z * n); }
      cone.computeVertexNormals();
      for (let q = 0; q < pos.count; q++) { const ty = (pos.getY(q) - y) / h, l = .65 + ty * .5 + (vnoise(pos.getX(q) * 3, pos.getZ(q) * 3, seed + i) - .5) * .35; cols[q * 3] = g0[0] * l; cols[q * 3 + 1] = g0[1] * l; cols[q * 3 + 2] = g0[2] * l; }
      cone.setAttribute('color', new THREE.BufferAttribute(cols, 3)); gb.geoColored(cone); cone.dispose();
    });
  } else {                                                                    // Birke
    const wh = lin(.82, .82, .78);
    trunk(gb, .17, .09, 5.2, wh, .35, 0, lite ? 5 : 7);
    if (!lite) for (let k = 0; k < 7; k++) { const ring = new THREE.CylinderGeometry(.115 + (1 - k / 7) * .06, .115 + (1 - k / 7) * .06, .09, 7, 1, true); gb.geo(ring, mat4(.35 * ((.5 + k * .6) / 5.2) ** 2 * 1, .5 + k * .62, 0), lin(.06, .06, .06)); ring.dispose(); }
    const leaf = lin(.55, .5, .14);
    [[.3, 5.8, 0, 1.15, 1.4], [.9, 4.9, .5, .9, 1.2], [-.4, 5.1, -.5, .95, 1.3], [.4, 6.8, -.2, .8, 1.3], [.2, 4.3, -.4, .7, 1].map(v => v)].forEach((b, i) => blob(gb, b[0], b[1], b[2], b[3], d, jit(leaf, r, .2), seed + 20 + i, b[4]));
  }
  return gb.build(true);
}

let TM = null;
export function treeMat() { return TM ||= addWind(new THREE.MeshStandardMaterial({ map: leafTex().map, normalMap: leafTex().normalMap, normalScale: new THREE.Vector2(.7, .7), vertexColors: true, roughness: .9, metalness: 0, side: THREE.FrontSide }), .22, 1.6, 1.3); }

/* items: [{ k: 'oak'|'pine'|'birch', x, y, z, s, ry, tint?:Col }] -> Gruppe */
export function placeTrees(g, items, o = {}) {
  const out = []; let tris = 0;
  for (const kind of ['oak', 'pine', 'birch']) {
    const its = items.filter(i => i.k === kind); if (!its.length) continue;
    const variants = 2, geos = Array.from({ length: variants }, (_, v) => treeGeo(kind, 3 + v * 11 + (o.seed || 0), !!o.lite)), per = variants;
    for (let v = 0; v < per; v++) {
      const sub = its.filter((_, i) => i % per === v); if (!sub.length) continue;
      const mats = sub.map(t => mat4(t.x, t.y, t.z, t.ry, t.s, t.s * (t.sy || 1), t.s)), cols = sub.map(t => t.tint || new Col(1, 1, 1));
      const m = instMesh(geos[v], treeMat(), mats, cols, { cast: !!o.cast }); g.add(m); out.push(m); tris += geos[v].index.count / 3 * sub.length;
    }
  }
  return { meshes: out, tris };
}

/* Buesche und Hecken: einfache verbeulte Kugeln, dicht gesetzt */
let BG = null;
export function bushGeo() { if (BG) return BG; const gb = new GB(), r = rng(5); const leaf = lin(.14, .3, .1); blob(gb, 0, .55, 0, .8, 1, leaf, 31, .75); blob(gb, .55, .4, .2, .55, 1, jit(leaf, r), 32, .8); blob(gb, -.5, .42, -.2, .6, 1, jit(leaf, r), 33, .8); return BG = gb.build(true); }
export function placeBushes(g, items, o = {}) {
  if (!items.length) return null; const mats = items.map(t => mat4(t.x, t.y || .5, t.z, t.ry || 0, t.s || 1, (t.s || 1) * (t.sy || 1), t.s || 1)), cols = items.map(t => t.tint || new Col(1, 1, 1));
  const m = instMesh(bushGeo(), treeMat(), mats, cols, { cast: !!o.cast }); g.add(m); return m;
}
