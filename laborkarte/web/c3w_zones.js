/* Stadtviertel: Oberflaeche je nach Art (Park, Platz, Garten, Hof), Wege, Bordstein mit Neonband, Bodenschrift; Belegungsraster fuer die Ausstattung. */
import { THREE, V3, Col, clamp, lerp, hash, rng, GB, mat4, instMesh, WS, SKY, surfMat, grassTex, pavingTex, cobbleTex, concreteTex, asphaltTex, gravelTex, TEX, Y_ZONE } from './c3w_kit.js';
import { textTex, glowTex } from './c3kit.js';
import { rrectS, rrectP, scaleUV } from './c3w_terrain.js';
import { SW } from './c3w_roads.js';

/* ---------- Belegungsraster ---------- */
export class Occ {
  constructor(b, cell = 1) { this.x0 = b[0] - 8; this.z0 = b[1] - 8; this.cell = cell; this.w = Math.ceil((b[2] - b[0] + 16) / cell); this.h = Math.ceil((b[3] - b[1] + 16) / cell); this.a = new Uint8Array(this.w * this.h); }
  rect(x0, z0, x1, z1) { const c = this.cell; for (let j = Math.max(0, Math.floor((z0 - this.z0) / c)); j <= Math.min(this.h - 1, Math.floor((z1 - this.z0) / c)); j++) for (let i = Math.max(0, Math.floor((x0 - this.x0) / c)); i <= Math.min(this.w - 1, Math.floor((x1 - this.x0) / c)); i++) this.a[j * this.w + i] = 1; }
  circle(x, z, r) { const c = this.cell; for (let j = Math.max(0, Math.floor((z - r - this.z0) / c)); j <= Math.min(this.h - 1, Math.floor((z + r - this.z0) / c)); j++) for (let i = Math.max(0, Math.floor((x - r - this.x0) / c)); i <= Math.min(this.w - 1, Math.floor((x + r - this.x0) / c)); i++) { const px = this.x0 + (i + .5) * c, pz = this.z0 + (j + .5) * c; if (Math.hypot(px - x, pz - z) <= r + c * .5) this.a[j * this.w + i] = 1; } }
  freeRect(x0, z0, x1, z1) { const c = this.cell; for (let j = Math.floor((z0 - this.z0) / c); j <= Math.floor((z1 - this.z0) / c); j++) for (let i = Math.floor((x0 - this.x0) / c); i <= Math.floor((x1 - this.x0) / c); i++) { if (i < 0 || j < 0 || i >= this.w || j >= this.h || this.a[j * this.w + i]) return false; } return true; }
  free(x, z, r) { return this.freeRect(x - r, z - r, x + r, z + r); }
}

export function zoneKind(z) {                                      // Art der Flaeche aus Farbe/Kennung
  const c = z.col, hsl = {}; c.getHSL(hsl); const h = hsl.h * 360;
  if (h > 85 && h < 175) return 'park'; if (h >= 175 && h < 270) return 'plaza'; if (h >= 25 && h <= 85) return 'garden';
  return ['park', 'plaza', 'garden', 'court'][hash(z.id || z.label || 'z') % 4];
}

const sectorGeo = (cx, cz, r0, r1, a0, a1, y0, y1) => {              // Viertelring (Kante an Zonenecken)
  const s = new THREE.Shape(), n = 8; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, x = cx + Math.cos(a) * r1, z = cz + Math.sin(a) * r1; i ? s.lineTo(x, z) : s.moveTo(x, z); }
  for (let i = n; i >= 0; i--) { const a = a0 + (a1 - a0) * i / n; s.lineTo(cx + Math.cos(a) * r0, cz + Math.sin(a) * r0); }
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false }); g.rotateX(Math.PI / 2); g.translate(0, y1, 0); scaleUV(g, .25); return g;
};
let EDGE = null;
const edgeTex = () => EDGE ||= (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 64; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.18, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 4, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();

export function buildZones(g, zones, plan, occ) {
  const out = [], segs = plan.segs, glowMats = [];
  const kerbM = surfMat('zkerb', concreteTex, { color: 0xb9bcc6 });
  zones.forEach(zn => {
    const { x, zz, w, d, col } = zn, kind = zn.kind || zoneKind(zn), R = 5, r = rng(hash(zn.z.id || 'z') + 5);
    const tint = new Col(0xffffff).lerp(col, .12);
    let topM;
    if (kind === 'park') topM = surfMat('zp_' + kind, grassTex, { color: new Col(1.5, 1.5, 1.3) });
    else if (kind === 'garden') topM = surfMat('zg_' + kind, grassTex, { color: new Col(1.7, 1.6, 1.15) });
    else if (kind === 'plaza') topM = surfMat('zc_' + kind, cobbleTex, { color: 0xd6dae6 });
    else topM = surfMat('zco', concreteTex, { color: 0xb6bac6 });
    // Zonenmaterial mit leichter Tonung der Zonenfarbe
    const topMat = topM.clone(); topMat.color.multiply(new Col(1, 1, 1).lerp(col, .14)); topMat.map = topM.map; topMat.normalMap = topM.normalMap; topMat.roughnessMap = topM.roughnessMap;
    const shape = rrectS(x, zz, w, d, R), geo = new THREE.ExtrudeGeometry(shape, { depth: Y_ZONE + .2, bevelEnabled: false }); geo.rotateX(Math.PI / 2); geo.translate(0, Y_ZONE, 0);
    scaleUV(geo, kind === 'plaza' ? .125 : kind === 'court' ? .125 : .0833);
    const plate = new THREE.Mesh(geo, [topMat, kerbM]); plate.receiveShadow = true; plate.name = 'zone_' + (zn.z.id || ''); g.add(plate);

    // Randstreifen (Bordstein) und Neonband, an Strassen unterbrochen
    const kg = new GB(), ng = new GB(), hg = new GB(), hgO = new GB(), ncorners = [];
    const cutsFor = (axis, c0, a0, a1) => {                                    // Strassen, die die Kante bei Koordinate c0 (axis 'h': z = c0) queren
      const cuts = []; segs.forEach(s => { if (axis === 'h' ? s.o === 'v' : s.o === 'h') { if (s.c < a0 || s.c > a1) return; if (c0 < s.a - 1 || c0 > s.b + 1) return; cuts.push([s.c - SW - .4, s.c + SW + .4]); } }); return cuts.sort((p, q) => p[0] - q[0]);
    };
    const run = (a0, a1, cuts) => { let cur = [[a0, a1]]; for (const [ca, cb] of cuts) { const nx = []; for (const [a, b] of cur) { if (cb <= a || ca >= b) nx.push([a, b]); else { if (ca > a) nx.push([a, ca]); if (cb < b) nx.push([cb, b]); } } cur = nx; } return cur.filter(q => q[1] - q[0] > .5); };
    const KW = 1.0, KY = Y_ZONE + .24;
    const sides = [['h', zz, 1, x + R, x + w - R], ['h', zz + d, -1, x + R, x + w - R], ['v', x, 1, zz + R, zz + d - R], ['v', x + w, -1, zz + R, zz + d - R]];
    const ccol = [0xcccccc];
    sides.forEach(([ax, c0, inw, a0, a1]) => {
      run(a0, a1, cutsFor(ax, c0, a0, a1)).forEach(([u0, u1]) => {
        const p0 = inw > 0 ? c0 : c0 - KW, p1 = inw > 0 ? c0 + KW : c0;
        const bx = (gb, uA, uB, pA, pB, yA, yB, o) => ax === 'h' ? gb.box(uA, yA, pA, uB, yB, pB, o) : gb.box(pA, yA, uA, pB, yB, uB, o);
        bx(kg, u0, u1, p0, p1, Y_ZONE, KY, { uv: .25 });
        const n0 = c0 + inw * (KW + .12), n1 = c0 + inw * (KW + .5);
        bx(ng, u0, u1, Math.min(n0, n1), Math.max(n0, n1), Y_ZONE, Y_ZONE + .07, { uv: 1, sides: false });
        const h0 = c0 + inw * (KW + .5), h1 = c0 + inw * (KW + 4.2); bx(hg, u0, u1, Math.min(h0, h1), Math.max(h0, h1), Y_ZONE + .02, Y_ZONE + .02, { uvf: p => ax === 'h' ? [0, Math.abs(p[2] - c0) / 4.2] : [0, Math.abs(p[0] - c0) / 4.2] , sides: false });
        const o0 = c0 - inw * KW, o1 = c0 - inw * (KW + 3.6); bx(hgO, u0, u1, Math.min(o0, o1), Math.max(o0, o1), .27, .27, { uvf: p => ax === 'h' ? [0, Math.abs(p[2] - c0) / 3.6] : [0, Math.abs(p[0] - c0) / 3.6], sides: false });
      });
    });
    // Ecken
    [[x + R, zz + R, Math.PI, Math.PI * 1.5], [x + w - R, zz + R, Math.PI * 1.5, Math.PI * 2], [x + w - R, zz + d - R, 0, Math.PI / 2], [x + R, zz + d - R, Math.PI / 2, Math.PI]].forEach(([cx, cz, a0, a1]) => {
      kg.geo(sectorGeo(cx, cz, R - KW, R, a0, a1, Y_ZONE, KY), new THREE.Matrix4());
      ng.geo(sectorGeo(cx, cz, R - KW - .5, R - KW - .12, a0, a1, Y_ZONE, Y_ZONE + .07), new THREE.Matrix4());
    });
    const km = new THREE.Mesh(kg.build(false), kerbM); km.receiveShadow = true; g.add(km);
    // Neonband: leuchtend (Farbe der Zone), plus weicher Lichtsaum auf dem Boden
    const neonMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.3) });
    const nmesh = new THREE.Mesh(ng.build(false), neonMat); g.add(nmesh);
    const hMat = new THREE.MeshBasicMaterial({ map: edgeTex(), color: col.clone().multiplyScalar(1.2), transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    hgO.p.forEach((v, i) => hg.p.push(v)); hgO.n.forEach(v => hg.n.push(v)); hgO.u.forEach(v => hg.u.push(v)); hgO.c.forEach(v => hg.c.push(v)); { const base = hg.p.length / 3 - hgO.p.length / 3; hgO.i.forEach(v => hg.i.push(v + base)); }
    const hm = new THREE.Mesh(hg.build(false), hMat); hm.renderOrder = 3; g.add(hm);
    glowMats.push({ neonMat, hMat, col });

    // Bodenschrift
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(36, 5.6), new THREE.MeshBasicMaterial({ map: textTex((WS.zoneInfo.get(x + '|' + zz) || {}).label ?? zn.z.label ?? '', '#' + col.clone().lerp(new Col(0xffffff), .35).getHexString()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    lab.rotation.x = -Math.PI / 2; lab.position.set(x + 20, Y_ZONE + .08, zz + d - 4.5); lab.renderOrder = 5; g.add(lab);
    occ.rect(x + 1, zz + d - 9, x + 40, zz + d);

    out.push({ zn, kind, r });
  });
  WS.upd.push(() => { const L = SKY.lamp; glowMats.forEach(m => { m.neonMat.color.copy(m.col).multiplyScalar(lerp(1.0, 2.4, L)); m.hMat.opacity = .12 + .45 * L; }); });
  return out.filter(o => o.zn);
}
