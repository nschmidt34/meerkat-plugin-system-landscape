/* Bausteine der Umgebung (c3world.js): Rauschen, Geometrie-Sammler, prozedurale Texturen (mit Normal-/Rauheitskarte), gemeinsamer Weltzustand. Alles offline, deterministisch. */
import { THREE, V3, Col, clamp, lerp, hash, rng, Q, TEX, SKY } from './c3kit.js';

/* ---------------------------------------------------------------- Weltzustand (wird in buildGround zurueckgesetzt) */
export const WS = {
  upd: [],                // update(t, dt)-Funktionen aller Teile
  roads: [],              // gesammelte Strassen { pts, mat, mesh, idx }
  zones: [],              // gesammelte Zonen
  uTime: { value: 0 },    // gemeinsame Zeit fuer Wind-Shader
  reset() { this.upd = []; this.roads = []; this.zones = []; this.H = () => 0; this.water = () => -9; this.occ = null; this._fountain = []; this.zoneInfo = new Map(); this.bollardMat = null; delete MAT.pond; }
};
WS.H = () => 0; WS.water = () => -9;

export const Y_ROAD = .62, Y_SIDE = .74, Y_ZONE = .5;

/* ---------------------------------------------------------------- Rauschen */
const H2 = (x, y, s) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1103515245); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const wrap = (i, p) => p ? ((i % p) + p) % p : i;
export function vnoise(x, y, s = 0, per = 0, perY = per) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const x0 = wrap(xi, per), x1 = wrap(xi + 1, per), y0 = wrap(yi, perY), y1 = wrap(yi + 1, perY);
  const a = H2(x0, y0, s), b = H2(x1, y0, s), c = H2(x0, y1, s), d = H2(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4, s = 0, per = 0, perY = per) {
  let a = .5, f = 1, sum = 0, nrm = 0;
  for (let o = 0; o < oct; o++) { sum += a * vnoise(x * f, y * f, s + o * 17, per ? per * f : 0, perY ? perY * f : 0); nrm += a; a *= .5; f *= 2; }
  return sum / nrm;
}
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------------------------------------------------------------- Geometrie-Sammler (statisch zusammenfuehren, Flaechen-UV in Weltmassen) */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export class GB {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  _v(p, n, uv, c) { const k = this.p.length / 3; this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.u.push(uv[0], uv[1]); this.c.push(c[0], c[1], c[2]); return k; }
  quad(a, b, c, d, exp, uvf, col = [1, 1, 1]) {            // Ecken a,b,c,d; Wicklung wird passend zur erwarteten Normale gewaehlt
    let n = cross(sub(b, a), sub(c, b)); const l = Math.hypot(n[0], n[1], n[2]) || 1; n = [n[0] / l, n[1] / l, n[2] / l];
    if (n[0] * exp[0] + n[1] * exp[1] + n[2] * exp[2] < 0) { [b, d] = [d, b]; n = [-n[0], -n[1], -n[2]]; }
    const k = this._v(a, n, uvf(a), col); this._v(b, n, uvf(b), col); this._v(c, n, uvf(c), col); this._v(d, n, uvf(d), col);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  flat(x0, z0, x1, z1, y, o = {}) { const s = o.uv ?? .125, f = p => [p[0] * s, p[2] * s]; this.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], [0, 1, 0], o.uvf || f, o.col); }
  box(x0, y0, z0, x1, y1, z1, o = {}) {
    const s = o.uv ?? .125, col = o.col, ft = p => [p[0] * s, p[2] * s], fx = p => [p[0] * s, p[1] * s], fz = p => [p[2] * s, p[1] * s];
    if (o.top !== false) this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0], o.uvf || ft, o.topCol || col);
    if (o.sides !== false) {
      this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], fx, col);
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], fx, col);
      this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], fz, col);
      this.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], fz, col);
    }
    if (o.bottom) this.quad([x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [0, -1, 0], ft, col);
  }
  geo(g, m, col = [1, 1, 1]) {                              // fremde Geometrie (indiziert oder nicht) mit Matrix und Farbe anhaengen
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, base = this.p.length / 3, v = new V3(), nn = new V3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(m); nn.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); this.p.push(v.x, v.y, v.z); this.n.push(nn.x, nn.y, nn.z); this.u.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0); this.c.push(col[0], col[1], col[2]); }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.i.push(base + g.index.getX(i)); else for (let i = 0; i < pos.count; i++) this.i.push(base + i);
  }
  build(keepColor = true) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (keepColor) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i.length > 65000 || this.p.length / 3 > 65000 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); return g;
  }
  get tris() { return this.i.length / 3; }
}
const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), E4 = new THREE.Euler(), S3 = new V3(), P3 = new V3();
export const mat4 = (x, y, z, ry = 0, sx = 1, sy = sx, sz = sx, rx = 0, rz = 0) => { E4.set(rx, ry, rz, 'YXZ'); Q4.setFromEuler(E4); return M4.clone().compose(P3.set(x, y, z), Q4, S3.set(sx, sy, sz)); };
export function instMesh(geo, mat, mats, cols, o = {}) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length)); m.count = mats.length;
  mats.forEach((a, i) => m.setMatrixAt(i, a)); m.instanceMatrix.needsUpdate = true;
  if (cols) { cols.forEach((c, i) => m.setColorAt(i, c)); if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  m.castShadow = !!o.cast; m.receiveShadow = o.receive !== false; if (o.noCull !== false) m.frustumCulled = false; return m;
}

/* ---------------------------------------------------------------- Texturen */
function mkTex(cv, srgb, rep = true) {
  const t = new THREE.CanvasTexture(cv); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = Q.aniso || 4;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}
function cvOf(size, fill) { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); const im = g.createImageData(size, size); fill(im.data); g.putImageData(im, 0, 0); return c; }
/* gen(size) -> { col: Float32Array(3n) sRGB 0..1, h: Float32Array(n), rough?: Float32Array(n) }; Ergebnis { map, normalMap, roughnessMap } (gecacht) */
export function texSet(key, size, gen, nStr = 2.2) {
  return TEX['w_' + key] ||= (() => {
    const { col, h, rough } = gen(size), n = size * size;
    const map = mkTex(cvOf(size, d => { for (let i = 0; i < n; i++) { d[i * 4] = clamp(col[i * 3], 0, 1) * 255; d[i * 4 + 1] = clamp(col[i * 3 + 1], 0, 1) * 255; d[i * 4 + 2] = clamp(col[i * 3 + 2], 0, 1) * 255; d[i * 4 + 3] = 255; } }), true);
    const normalMap = h ? mkTex(cvOf(size, d => {
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const xl = (x + size - 1) % size, xr = (x + 1) % size, yu = (y + size - 1) % size, yd = (y + 1) % size;
        const dx = (h[y * size + xr] - h[y * size + xl]) * nStr * 4, dy = (h[yd * size + x] - h[yu * size + x]) * nStr * 4, l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
        d[i] = (-dx / l * .5 + .5) * 255; d[i + 1] = (dy / l * .5 + .5) * 255; d[i + 2] = (1 / l * .5 + .5) * 255; d[i + 3] = 255;
      }
    }), false) : null;
    const roughnessMap = rough ? mkTex(cvOf(size, d => { for (let i = 0; i < n; i++) { d[i * 4] = 255; d[i * 4 + 1] = clamp(rough[i], 0, 1) * 255; d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; } }), false) : null;
    return { map, normalMap, roughnessMap };
  })();
}
const TT = (u, v, f, o, s) => fbm(u * f, v * f, o, s, f);          // kachelbares Rauschen: u,v in 0..1, f ganze Zahl
const TA = (u, v, fx, fy, o, s) => fbm(u * fx, v * fy, o, s, fx, fy);   // anisotrop (gestreckt) und kachelnd
function maskCanvas(size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, size, size); draw(g, size); const d = g.getImageData(0, 0, size, size).data, m = new Float32Array(size * size); for (let i = 0; i < m.length; i++) m[i] = d[i * 4] / 255; return m; }
function cracks(g, size, r, n, len) {
  g.strokeStyle = '#fff'; g.lineCap = 'round';
  for (let k = 0; k < n; k++) {
    let x = r() * size, y = r() * size, a = r() * 6.28, w = .8 + r() * 1.2; const pts = [[x, y]];
    for (let s = 0; s < len; s++) { a += (r() - .5) * .9; x += Math.cos(a) * (4 + r() * 8); y += Math.sin(a) * (4 + r() * 8); pts.push([x, y]); if (r() < .06) { const bx = x, by = y, ba = a + (r() < .5 ? 1 : -1) * (.6 + r() * .6); let px = bx, py = by; g.lineWidth = w * .6; g.beginPath(); g.moveTo(px, py); for (let q = 0; q < 6; q++) { px += Math.cos(ba + (r() - .5) * .7) * 6; py += Math.sin(ba + (r() - .5) * .7) * 6; g.lineTo(px, py); } g.stroke(); } }
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { g.lineWidth = w; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0] + ox, p[1] + oy) : g.moveTo(p[0] + ox, p[1] + oy)); g.stroke(); }
  }
}
function blurMask(m, size, k = 1) {                                   // einfacher Weichzeichner (kachelnd), k Durchgaenge
  let a = m, b = new Float32Array(m.length);
  for (let it = 0; it < k; it++) { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const xl = (x + size - 1) % size, xr = (x + 1) % size, yu = (y + size - 1) % size, yd = (y + 1) % size; b[y * size + x] = (a[y * size + x] * 4 + a[y * size + xl] + a[y * size + xr] + a[yu * size + x] + a[yd * size + x]) / 8; } [a, b] = [b, a]; }
  return a;
}

export const asphaltTex = () => texSet('asphalt', 512, size => {
  const r = rng(11), n = size * size, col = new Float32Array(n * 3), h = new Float32Array(n), rough = new Float32Array(n);
  const cr = blurMask(maskCanvas(size, (g, s) => cracks(g, s, r, 9, 26)), size, 1);
  const patch = maskCanvas(size, (g, s) => { g.fillStyle = '#fff'; for (let k = 0; k < 4; k++) { const w = 60 + r() * 120, hh = 50 + r() * 100, x = r() * (s - w), y = r() * (s - hh); g.fillRect(x, y, w, hh); } });
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size, v = y / size, big = TT(u, v, 4, 4, 1), stain = TT(u, v, 3, 3, 5), wet = TT(u, v, 3, 3, 9), gr = r(), sp = r();
    let g0 = .27 + .06 * big + gr * .055 - Math.max(0, stain - .58) * .35; if (sp > .985) g0 += .14 + r() * .12; else if (sp < .02) g0 -= .06;
    const p = patch[i]; g0 -= p * .035; const c = cr[i]; g0 -= c * .18;
    col[i * 3] = g0 * .98; col[i * 3 + 1] = g0 * 1.0; col[i * 3 + 2] = g0 * 1.07;
    h[i] = gr * .35 + (sp > .985 ? .5 : 0) - c * .9 + big * .3 - p * .12;
    rough[i] = clamp(.88 - smooth(.55, .72, wet) * .5 - p * .1 + (sp > .985 ? -.05 : 0), .2, 1);
  }
  return { col, h, rough };
}, 1.6);

export const pavingTex = () => texSet('paving', 512, size => {
  const r = rng(21), n = size * size, col = new Float32Array(n * 3), h = new Float32Array(n), rough = new Float32Array(n), N = 4, cs = size / N;
  const tone = []; for (let i = 0; i < N * N; i++) tone.push([(r() - .5) * .08, (r() - .5) * .03, (r() - .5) * .03]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size, v = y / size, cx = Math.floor(x / cs), cy = Math.floor(y / cs), lx = x - cx * cs, ly = y - cy * cs, e = Math.min(lx, cs - 1 - lx, ly, cs - 1 - ly), t = tone[cy * N + cx];
    const grain = TT(u, v, 24, 2, 3) * .06 + r() * .045, joint = e < 2.2, bev = smooth(2, 6, e);
    let g0 = .5 + grain + t[0] + (TT(u, v, 3, 3, 7) - .5) * .06; if (joint) g0 = .19 + r() * .05;
    col[i * 3] = g0 + t[1] + .01; col[i * 3 + 1] = g0; col[i * 3 + 2] = g0 + t[2] + .02;
    h[i] = joint ? 0 : .5 + bev * .3 + grain * 2; rough[i] = joint ? .95 : .72 - bev * .1;
  }
  return { col, h, rough };
}, 1.4);

export const cobbleTex = () => texSet('cobble', 512, size => {
  const r = rng(31), n = size * size, col = new Float32Array(n * 3), h = new Float32Array(n), rough = new Float32Array(n), rows = 16, rh = size / rows, bw = size / 8, tone = [];
  for (let i = 0; i < rows * 9; i++) tone.push([r(), r()]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size, v = y / size, row = Math.floor(y / rh), off = (row % 2) * bw * .5, xx = (x + off) % size, bi = Math.floor(xx / bw), lx = xx - bi * bw, ly = y - row * rh, e = Math.min(lx, bw - 1 - lx, ly, rh - 1 - ly), t = tone[row * 9 + bi];
    const grain = r() * .06 + TT(u, v, 32, 2, 5) * .05, joint = e < 1.6, bev = smooth(1.5, 5, e);
    let g0 = .36 + t[0] * .14 + grain; const warm = t[1] * .05;
    if (joint) g0 = .13 + r() * .04;
    col[i * 3] = g0 + warm + .02; col[i * 3 + 1] = g0 + warm * .4; col[i * 3 + 2] = g0 - warm * .5 + .015;
    h[i] = joint ? 0 : .55 + bev * .45 + grain; rough[i] = joint ? .95 : .68;
  }
  return { col, h, rough };
}, 1.7);

export const concreteTex = () => texSet('concrete', 512, size => {
  const r = rng(41), n = size * size, col = new Float32Array(n * 3), h = new Float32Array(n), rough = new Float32Array(n), cs = size / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size, v = y / size, e = Math.min(x % cs, cs - 1 - (x % cs), y % cs, cs - 1 - (y % cs)), panel = ((Math.floor(x / cs) + Math.floor(y / cs) * 2) % 4) * .012;
    const blot = TT(u, v, 6, 4, 2), streak = TA(u, v, 28, 2, 2, 8);
    let g0 = .44 + blot * .1 + panel + r() * .035 - (streak > .6 ? (streak - .6) * .12 : 0); if (r() > .995) g0 -= .12;
    if (e < 1.5) g0 = .22; else if (e < 3.5) g0 -= .05;
    col[i * 3] = g0; col[i * 3 + 1] = g0 * 1.01; col[i * 3 + 2] = g0 * 1.03;
    h[i] = (e < 1.5 ? 0 : .5) + r() * .15 + blot * .25; rough[i] = .78 + r() * .1;
  }
  return { col, h, rough };
}, 1.2);

export const grassTex = () => texSet('grass', 512, size => {
  const r = rng(51), n = size * size, col = new Float32Array(n * 3), h = new Float32Array(n);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size, v = y / size, m1 = TT(u, v, 5, 4, 4), m2 = TT(u, v, 2, 3, 8), bl = TA(u, v, 64, 24, 2, 13), bl2 = TA(u, v, 128, 48, 1, 14), fl = r();
    const dry = smooth(.55, .75, m2), k = m1 * .7 + bl * .35 + bl2 * .2 + (fl - .5) * .12;
    col[i * 3] = lerp(.10, .26, k) + dry * .09; col[i * 3 + 1] = lerp(.2, .42, k) + dry * .03; col[i * 3 + 2] = lerp(.06, .12, k);
    h[i] = bl * .6 + bl2 * .3 + fl * .3;
  }
  return { col, h };
}, 1.1);

export const gravelTex = () => texSet('gravel', 512, size => {
  const r = rng(61), n = size * size, c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.fillStyle = '#6c6a66'; g.fillRect(0, 0, size, size);
  for (let k = 0; k < 2400; k++) {
    const x = r() * size, y = r() * size, rad = 2 + r() * 5, v = 70 + r() * 110, t = r() < .3 ? [1.05, .98, .85] : [1, 1, 1.03];
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { if (x + ox < -10 || x + ox > size + 10 || y + oy < -10 || y + oy > size + 10) continue; const gr = g.createRadialGradient(x + ox - rad * .3, y + oy - rad * .3, 0, x + ox, y + oy, rad); gr.addColorStop(0, `rgb(${v * t[0] * 1.25 | 0},${v * t[1] * 1.25 | 0},${v * t[2] * 1.25 | 0})`); gr.addColorStop(.85, `rgb(${v * t[0] | 0},${v * t[1] | 0},${v * t[2] | 0})`); gr.addColorStop(1, `rgba(${v * .35 | 0},${v * .35 | 0},${v * .35 | 0},.9)`); g.fillStyle = gr; g.beginPath(); g.ellipse(x + ox, y + oy, rad, rad * (.7 + r() * .3), r() * 3, 0, 6.3); g.fill(); }
  }
  const d = g.getImageData(0, 0, size, size).data, col = new Float32Array(n * 3), h = new Float32Array(n), rough = new Float32Array(n);
  for (let i = 0; i < n; i++) { const l = d[i * 4] / 255 * .62; col[i * 3] = l * 1.02; col[i * 3 + 1] = d[i * 4 + 1] / 255 * .62; col[i * 3 + 2] = d[i * 4 + 2] / 255 * .6; h[i] = d[i * 4] / 255; rough[i] = .92; }
  return { col, h, rough };
}, 3.2);

export const leafTex = () => texSet('leaf', 256, size => {                         // Laub-Fleckung fuer Baumkronen (Grauwerte, Farbe kommt aus Vertexfarben)
  const r = rng(71), n = size * size, c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, size, size);
  for (let k = 0; k < 900; k++) { const x = r() * size, y = r() * size, v = r() < .5 ? 60 + r() * 60 : 150 + r() * 100, rad = 3 + r() * 6; g.fillStyle = `rgba(${v | 0},${v | 0},${v | 0},.75)`; for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) { g.beginPath(); g.ellipse(x + ox, y + oy, rad, rad * .55, r() * 3.14, 0, 6.3); g.fill(); } }
  const d = g.getImageData(0, 0, size, size).data, col = new Float32Array(n * 3), h = new Float32Array(n), rough = new Float32Array(n);
  for (let i = 0; i < n; i++) { const l = d[i * 4] / 255; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = .35 + l * .75; h[i] = l; rough[i] = .88; }
  return { col, h, rough };
}, 1.6);

export const barkTex = (birch = false) => texSet(birch ? 'birch' : 'bark', 256, size => {
  const r = rng(birch ? 81 : 91), n = size * size, col = new Float32Array(n * 3), h = new Float32Array(n);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size, v = y / size;
    if (birch) { const dash = TA(u, v, 3, 14, 2, 3) > .68 && r() > .15, g0 = dash ? .08 : .78 + r() * .08 - TT(u, v, 6, 3, 2) * .1; col[i * 3] = col[i * 3 + 1] = g0; col[i * 3 + 2] = g0 * .97; h[i] = dash ? .1 : .5; }
    else { const f = TA(u, v, 10, 2, 3, 4), g0 = .16 + f * .3 + r() * .04; col[i * 3] = g0 * 1.1; col[i * 3 + 1] = g0 * .85; col[i * 3 + 2] = g0 * .65; h[i] = f + r() * .08; }
  }
  return { col, h };
}, 2.6);

export const waterNormalTex = () => TEX.w_waternormal ||= (() => {
  const size = 256, h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const u = x / size, v = y / size; h[y * size + x] = TT(u, v, 6, 4, 77) + Math.sin((u * 12 + TT(u, v, 3, 2, 5) * 2) * Math.PI * 2) * .06; }
  return mkTex(cvOf(size, d => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const xl = (x + size - 1) % size, xr = (x + 1) % size, yu = (y + size - 1) % size, yd = (y + 1) % size, dx = (h[y * size + xr] - h[y * size + xl]) * 5, dy = (h[yd * size + x] - h[yu * size + x]) * 5, l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
      d[i] = (-dx / l * .5 + .5) * 255; d[i + 1] = (dy / l * .5 + .5) * 255; d[i + 2] = (1 / l * .5 + .5) * 255; d[i + 3] = 255;
    }
  }), false);
})();

export const cloudTex = () => TEX.w_cloud ||= (() => {
  const size = 512, cv = cvOf(size, d => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size, n = TT(u, v, 4, 5, 123), a = smooth(.46, .78, n), sh = TT(u + .03, v + .03, 4, 5, 123), l = clamp(.75 + (n - sh) * 3, .4, 1.1), i = (y * size + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = clamp(l, 0, 1) * 255; d[i + 3] = a * 255;
    }
  }); return mkTex(cv, true);
})();

export const wispTex = () => TEX.w_wisp ||= (() => {
  const size = 128, cv = cvOf(size, d => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size - .5, v = y / size - .5, rr = Math.hypot(u, v) * 2, n = fbm(x / 22, y / 22, 3, 9), a = Math.max(0, 1 - rr) ** 1.6 * (.35 + n * .9), i = (y * size + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = clamp(a, 0, 1) * 255;
    }
  }); const t = mkTex(cv, true, false); return t;
})();

/* Strassenschilder-Atlas (4 Felder: Tempo 30, Halt, Parken, Einbahn) */
export const signTex = () => TEX.w_sign ||= (() => {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#e8ecf4'; g.fillRect(0, 0, 512, 128);
  const cell = i => i * 128 + 64;
  g.fillStyle = '#e8ecf4'; g.beginPath(); g.arc(cell(0), 64, 58, 0, 6.3); g.fill(); g.strokeStyle = '#d4202a'; g.lineWidth = 12; g.beginPath(); g.arc(cell(0), 64, 52, 0, 6.3); g.stroke(); g.fillStyle = '#10141c'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('30', cell(0), 68);
  g.fillStyle = '#d4202a'; g.beginPath(); for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + k * Math.PI / 4; g.lineTo(cell(1) + Math.cos(a) * 60, 64 + Math.sin(a) * 60); } g.fill(); g.fillStyle = '#fff'; g.font = 'bold 30px sans-serif'; g.fillText('STOP', cell(1), 66);
  g.fillStyle = '#1d5fd1'; g.fillRect(2 * 128 + 6, 6, 116, 116); g.fillStyle = '#fff'; g.font = 'bold 84px sans-serif'; g.fillText('P', cell(2), 70);
  g.fillStyle = '#1d5fd1'; g.fillRect(3 * 128 + 6, 6, 116, 116); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(3 * 128 + 18, 50); g.lineTo(3 * 128 + 70, 50); g.lineTo(3 * 128 + 70, 28); g.lineTo(3 * 128 + 112, 64); g.lineTo(3 * 128 + 70, 100); g.lineTo(3 * 128 + 70, 78); g.lineTo(3 * 128 + 18, 78); g.fill();
  return mkTex(c, true, false);
})();

/* Materialien (gecacht) */
export const MAT = {};
export function surfMat(key, texFn, o = {}) {
  return MAT[key] ||= (() => { const t = texFn(); const m = new THREE.MeshStandardMaterial(Object.assign({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(.9, .9) }, o)); return m; })();
}
/* Wind fuer Instanz-Materialien: biegt alles oberhalb von yMin pro Instanz hin und her */
export function addWind(mat, amp = .12, yMin = 1.2, speed = 1.4) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    prev && prev.call(mat, s, r);
    s.uniforms.uTime = WS.uTime; s.uniforms.uAmp = { value: amp }; s.uniforms.uYMin = { value: yMin }; s.uniforms.uSpd = { value: speed };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime,uAmp,uYMin,uSpd;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      { float ph = instanceMatrix[3].x * .13 + instanceMatrix[3].z * .17; float k = max(0., position.y - uYMin); k = k * k * .012 + k * .02;
        transformed.x += sin(uTime * uSpd + ph) * uAmp * k * .5 + sin(uTime * uSpd * 2.3 + ph * 1.7) * uAmp * k * .2;
        transformed.z += cos(uTime * uSpd * .9 + ph * 1.3) * uAmp * k * .4; }
      #endif`);
  };
  mat.customProgramCacheKey = () => 'wind' + amp + yMin + speed;
  return mat;
}
export { THREE, V3, Col, clamp, lerp, hash, rng, Q, TEX, SKY };
