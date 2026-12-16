/* Bauteile: kleiner Geometrie-Baukasten. Sammelt flache Vielecke, Kisten mit Fase, Drehkoerper und Blobs je Materialgruppe
   mit Vertexfarben, Weltmassstab-UVs und billiger Boden-/Unterseiten-Verdunkelung (AO) und fuehrt alles zu EINER BufferGeometry zusammen. */
import { THREE } from './c3kit.js';

export const GROUPS = ['wall', 'roof', 'trim', 'decal', 'glow'];      // feste Reihenfolge = Materialindex
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Color();
const _m3 = new THREE.Matrix3(), _mt = new THREE.Matrix4(), _q = new THREE.Quaternion();
const colOf = c => (c && c.isColor) ? c : _c.set(c);

export class GeoB {
  constructor() { this.s = {}; this.stack = []; this.m = new THREE.Matrix4(); this.ao = true; this.jit = .05; this.seed = 1; }
  rnd() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  S(g) { return this.s[g] ||= { p: [], n: [], u: [], c: [], i: [], ao: [] }; }
  /* Matrix-Stapel: push/pop und Verschiebung/Drehung fuer lokale Rahmen (z. B. Fenster an einer Wand) */
  push() { this.stack.push(this.m.clone()); return this; }
  pop() { this.m = this.stack.pop(); return this; }
  t(x, y, z) { this.m.multiply(_mt.makeTranslation(x, y, z)); return this; }
  rx(a) { this.m.multiply(_mt.makeRotationX(a)); return this; }
  ry(a) { this.m.multiply(_mt.makeRotationY(a)); return this; }
  rz(a) { this.m.multiply(_mt.makeRotationZ(a)); return this; }
  sc(x, y, z) { this.m.multiply(_mt.makeScale(x, y, z)); return this; }
  /* Vieleck (konvex) mit flacher Normale; pts = [[x,y,z]..]; o: uv (Dichte), uvq (feste UV je Ecke), out (Punkt im Inneren -> Windung automatisch), nrm (Normalen je Ecke, glatt), jit */
  poly(grp, pts, col, o = {}) {
    const s = this.S(grp), k = pts.length, m = this.m;
    const P = pts.map(p => new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(m));
    _u.subVectors(P[1], P[0]); _w.subVectors(P[2], P[0]); _n.crossVectors(_u, _w);
    if (_n.lengthSq() < 1e-14) return this;
    _n.normalize();
    let rev = false;
    if (o.out) { const O = new THREE.Vector3(o.out[0], o.out[1], o.out[2]).applyMatrix4(m); const cen = new THREE.Vector3(); P.forEach(p => cen.add(p)); cen.multiplyScalar(1 / k); if (cen.sub(O).dot(_n) < 0) rev = true; }
    if (rev) { P.reverse(); _n.negate(); if (o.uvq) o = Object.assign({}, o, { uvq: o.uvq.slice().reverse() }); if (o.nrm) o = Object.assign({}, o, { nrm: o.nrm.slice().reverse() }); }
    const N = _n.clone();
    const base = s.p.length / 3, jt = 1 + ((this.rnd() - .5) * 2) * (o.jit ?? this.jit);
    const c0 = colOf(col), r = c0.r * jt, g = c0.g * jt, b = c0.b * jt;
    // UV-Rahmen: u entlang der ersten Kante (waagerecht), v = n x u
    const U = _u.subVectors(P[1], P[0]).normalize().clone(), V = new THREE.Vector3().crossVectors(N, U);
    const dens = o.uv || 0, ox = o.uo || 0, oy = o.vo || 0;
    for (let i = 0; i < k; i++) {
      const p = P[i];
      s.p.push(p.x, p.y, p.z);
      if (o.nrm) { const nn = new THREE.Vector3(o.nrm[i][0], o.nrm[i][1], o.nrm[i][2]).applyMatrix3(_m3.getNormalMatrix(m)).normalize(); s.n.push(nn.x, nn.y, nn.z); } else s.n.push(N.x, N.y, N.z);
      if (o.uvq) s.u.push(o.uvq[i][0], o.uvq[i][1]);
      else { _v.subVectors(p, P[0]); s.u.push(_v.dot(U) * dens + ox, _v.dot(V) * dens + oy); }
      s.c.push(r, g, b);
      s.ao.push(o.ao === false ? 0 : 1);
    }
    for (let i = 1; i < k - 1; i++) s.i.push(base, base + i, base + i + 1);
    return this;
  }
  /* Kiste mit Fase (bev). Boden steht auf y, Mitte bei x,z. o: bev, uv, skip (z. B. ['-y']), jit */
  box(grp, w, h, d, x, y, z, col, o = {}) {
    const b = Math.min((o.bev || 0) < .025 ? 0 : o.bev, w / 2.01, h / 2.01, d / 2.01), H = [w / 2, h / 2, d / 2], C = [x, y + h / 2, z], skip = o.skip || ['-y'];
    const pt = (v) => [C[0] + v[0], C[1] + v[1], C[2] + v[2]];
    const oo = Object.assign({}, o, { out: C });
    const ax = [[2, 1], [2, 1], [0, 2]];            // je Hauptachse: (j,k) mit u waagerecht
    const jk = [[2, 1], [2, 0], [0, 1]];            // x-Flaeche: u=z,v=y; y-Flaeche: u=z,v=x; z-Flaeche: u=x,v=y
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
      if (skip.includes((s < 0 ? '-' : '+') + 'xyz'[i])) continue;
      const [j, kk] = jk[i], pts = [];
      for (const [sj, sk] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const v = [0, 0, 0]; v[i] = s * H[i]; v[j] = sj * (H[j] - b); v[kk] = sk * (H[kk] - b); pts.push(pt(v)); }
      this.poly(grp, pts, col, oo);
    }
    if (b > 0) {
      for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
        const k = 3 - i - j;
        for (const si of [-1, 1]) for (const sj of [-1, 1]) {
          if (skip.includes((si < 0 ? '-' : '+') + 'xyz'[i]) && skip.includes((sj < 0 ? '-' : '+') + 'xyz'[j])) continue;
          const a = [0, 0, 0], bb = [0, 0, 0], c2 = [0, 0, 0], d2 = [0, 0, 0];
          a[i] = si * H[i]; a[j] = sj * (H[j] - b); a[k] = -(H[k] - b);
          bb[i] = si * H[i]; bb[j] = sj * (H[j] - b); bb[k] = (H[k] - b);
          c2[i] = si * (H[i] - b); c2[j] = sj * H[j]; c2[k] = (H[k] - b);
          d2[i] = si * (H[i] - b); d2[j] = sj * H[j]; d2[k] = -(H[k] - b);
          this.poly(grp, [pt(a), pt(bb), pt(c2), pt(d2)], col, oo);
        }
      }
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        if (skip.includes((sy < 0 ? '-' : '+') + 'y') && sy < 0) continue;
        this.poly(grp, [pt([sx * H[0], sy * (H[1] - b), sz * (H[2] - b)]), pt([sx * (H[0] - b), sy * H[1], sz * (H[2] - b)]), pt([sx * (H[0] - b), sy * (H[1] - b), sz * H[2]])], col, oo);
      }
    }
    return this;
  }
  /* Drehkoerper um die y-Achse: prof = [[r,y]..] von unten nach oben, seg Seiten, glatte oder flache Normalen. o: uv, flat, cap (unten/oben geschlossen), jit */
  lathe(grp, prof, seg, col, o = {}) {
    const dens = o.uv || 0, rmax = Math.max(...prof.map(p => p[0])), circ = Math.max(1, Math.round(2 * Math.PI * rmax * dens));
    let arc = 0;
    const ox = o.out || [0, 0, 0];
    for (let q = 0; q < prof.length - 1; q++) {
      const [r0, y0] = prof[q], [r1, y1] = prof[q + 1], dr = r1 - r0, dy = y1 - y0, L = Math.hypot(dr, dy) || 1, ny = -dr / L, nr = dy / L;   // Aussennormale im Profil
      const v0 = arc * dens, v1 = (arc + L) * dens; arc += L;
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, am = (a0 + a1) / 2;
        const C = Math.cos, S = Math.sin;
        const p00 = [r0 * C(a0), y0, r0 * S(a0)], p10 = [r0 * C(a1), y0, r0 * S(a1)], p11 = [r1 * C(a1), y1, r1 * S(a1)], p01 = [r1 * C(a0), y1, r1 * S(a0)];
        const nm = (a) => [nr * C(a), ny, nr * S(a)];
        const u0 = i / seg * circ, u1 = (i + 1) / seg * circ;
        const pts = [p00, p10, p11, p01], uvq = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
        let nrm = o.flat ? null : [nm(a0), nm(a1), nm(a1), nm(a0)];
        if (r1 < 1e-5) { pts.splice(2, 2, p01); uvq.splice(2, 2, [(u0 + u1) / 2, v1]); if (nrm) nrm = [nm(a0), nm(a1), nm(am)]; }
        if (r0 < 1e-5) { pts.splice(0, 2, p00); uvq.splice(0, 2, [(u0 + u1) / 2, v0]); if (nrm) nrm = [nm(am), nm(a1), nm(a0)]; }
        // Windung: Aussennormale muss nach aussen zeigen; Hinweis ueber Punkt auf der Achse
        const oo = { uvq: dens ? uvq : undefined, uv: 0, nrm: nrm || undefined, jit: o.jit, ao: o.ao, outAxis: true };
        const cenY = (y0 + y1) / 2; oo.out = [ox[0], cenY, ox[2]];
        if (!o.flat && r1 >= 1e-5 && r0 >= 1e-5) { /* ok */ }
        this.poly(grp, pts, col, oo);
      }
    }
    if (o.cap) {
      const bot = prof[0], top = prof[prof.length - 1];
      for (const [pr, up] of [[bot, false], [top, true]]) {
        if (pr[0] < 1e-5) continue;
        if (up ? o.cap === 'bottom' : o.cap === 'top') continue;
        const pts = []; for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; pts.push([pr[0] * Math.cos(a), pr[1], pr[0] * Math.sin(a)]); }
        this.poly(grp, pts, col, { out: [0, pr[1] + (up ? -1 : 1), 0], uv: 0 });
      }
    }
    return this;
  }
  cyl(grp, r, h, x, y, z, col, seg = 10, o = {}) { this.push().t(x, y, z); this.lathe(grp, [[r, 0], [r, h]], seg, col, Object.assign({ cap: true }, o)); return this.pop(); }
  cone(grp, r, h, x, y, z, col, seg = 8, o = {}) { this.push().t(x, y, z); this.lathe(grp, [[r, 0], [0, h]], seg, col, Object.assign({ flat: true }, o)); return this.pop(); }
  /* Stab zwischen zwei Punkten (Mast, Strebe, Draht) mit rundem Querschnitt */
  rod(grp, a, b, r, col, seg = 5) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(); if (L < 1e-5) return this;
    this.push(); this.t(a[0], a[1], a[2]);
    _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()); this.m.multiply(_mt.makeRotationFromQuaternion(_q));
    this.lathe(grp, [[r, 0], [r, L]], seg, col, { cap: true, out: [0, 0, 0] }); return this.pop();
  }
  /* kantiger Stab (Balken) zwischen zwei Punkten mit quadratischem Querschnitt s x s */
  beam(grp, a, b, s, col, o = {}) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(); if (L < 1e-5) return this;
    this.push(); this.t(a[0], a[1], a[2]);
    _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()); this.m.multiply(_mt.makeRotationFromQuaternion(_q));
    this.box(grp, s, L, o.d || s, 0, 0, 0, col, Object.assign({ skip: [] }, o)); return this.pop();
  }
  /* unregelmaessiger Klumpen (Busch, Heu, Blume): Ikosaeder mit Rauschen, flach schattiert, Farbe je Flaeche leicht gestreut */
  blob(grp, r, x, y, z, col, o = {}) {
    const geo = new THREE.IcosahedronGeometry(r, o.detail ?? 1), pa = geo.attributes.position, c0 = colOf(col).clone();
    const sx = o.sx || 1, sy = o.sy || 1, sz = o.sz || 1, jt = o.rough ?? .22;
    const hv = new Map(), jitter = (v) => { const k = v.x.toFixed(3) + v.y.toFixed(3) + v.z.toFixed(3); if (!hv.has(k)) hv.set(k, 1 + (this.rnd() - .5) * jt); return hv.get(k); };
    this.push().t(x, y, z);
    for (let i = 0; i < pa.count; i += 3) {
      const pts = []; for (let j = 0; j < 3; j++) { const v = new THREE.Vector3().fromBufferAttribute(pa, i + j), k = jitter(v); pts.push([v.x * k * sx, v.y * k * sy, v.z * k * sz]); }
      const cc = c0.clone().multiplyScalar(.85 + this.rnd() * .3); if (o.hue) cc.offsetHSL((this.rnd() - .5) * o.hue, 0, 0);
      this.poly(grp, pts, cc, { out: [0, 0, 0], jit: 0, ao: o.ao });
    }
    geo.dispose(); return this.pop();
  }
  /* zu einer BufferGeometry mit Gruppen (Materialindex = Reihenfolge in GROUPS) */
  build() {
    const P = [], N = [], U = [], C = [], I = [], groups = []; let vtx = 0, idx = 0;
    GROUPS.forEach((name, mi) => {
      const s = this.s[name]; if (!s || !s.i.length) return;
      const n = s.p.length / 3;
      for (let i = 0; i < n; i++) {
        let k = 1;
        if (this.ao && name !== 'glow' && name !== 'decal' && s.ao[i]) {
          const y = s.p[i * 3 + 1], ny = s.n[i * 3 + 1];
          k *= .5 + .5 * Math.min(1, Math.max(0, (y - .2) / 1.3)) ** .8;         // Boden-AO
          if (ny < -.4) k *= .6;                                                  // Unterseiten (Dachueberstand)
        }
        C.push(s.c[i * 3] * k, s.c[i * 3 + 1] * k, s.c[i * 3 + 2] * k);
      }
      for (let i = 0; i < s.p.length; i++) P.push(s.p[i]); for (let i = 0; i < s.n.length; i++) N.push(s.n[i]); for (let i = 0; i < s.u.length; i++) U.push(s.u[i]);
      for (let i = 0; i < s.i.length; i++) I.push(s.i[i] + vtx);
      groups.push([idx, s.i.length, mi]); idx += s.i.length; vtx += n;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    geo.setIndex(vtx > 65000 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1));
    groups.forEach(g => geo.addGroup(g[0], g[1], g[2]));
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    return geo;
  }
  tris() { let n = 0; for (const k in this.s) n += this.s[k].i.length / 3; return n; }
}
