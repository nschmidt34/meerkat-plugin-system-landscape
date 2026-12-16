/* Ausstattung der Stadtviertel und des Umlands: Baeume, Buesche, Baenke, Beete, Teiche, Brunnen, Spielplatz, Parkplaetze mit Autos, Zaeune, Weihnachtsschmuck, Wald. */
import { THREE, V3, Col, clamp, lerp, hash, rng, fbm, GB, mat4, instMesh, WS, SKY, surfMat, pavingTex, asphaltTex, concreteTex, gravelTex, cobbleTex, TEX, Y_ZONE, Y_ROAD, Y_SIDE, leafTex } from './c3w_kit.js';
import { placeTrees, placeBushes, bushGeo, treeMat } from './c3w_trees.js';
import { lin, benchGeo, binGeo, carGeo, CAR_COLS, playgroundGeo, fountainGeo, hedgeGeo, fenceGeo, ponMat, bulbPoints, XMAS } from './c3w_props.js';
import { SW } from './c3w_roads.js';
import { glowTex } from './c3kit.js';

export function registerObstacles(occ, city, plan) {
  Object.values(city.nodes).forEach(n => {
    occ.rect(n.x - n.w / 2 - 3.5, n.z - n.d / 2 - 3.5, n.x + n.w / 2 + 3.5, n.z + n.d / 2 + 3.5);
    occ.circle(n.x, n.z, Math.max(n.w, n.d) * .62 + 3.6);
    if (n.comps && n.comps.length) { const xs = n.comps.map(c => c.x), zs = n.comps.map(c => c.z); occ.rect(Math.min(...xs) - 4.5, Math.min(...zs) - 4.5, Math.max(...xs) + 4.5, Math.max(...zs) + 4.5); }
  });
  plan.bands.forEach(b => occ.rect(b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1));
}

const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
const tintOf = (r, k = .14) => new Col(1 + (r() - .5) * k * 2, 1 + (r() - .5) * k * 2, 1 + (r() - .5) * k * 2);

export function decorate(g, city, plan, occ, zl, T) {
  const R0 = rng(2025), trees = [], bushes = [], benches = [], bins = [], hedges = [], lamps = [], flowers = [], carsK = { sedan: [], hatch: [], van: [] }, carCols = { sedan: [], hatch: [], van: [] };
  const pondRing = new GB(), pondWat = new GB(), walk = new GB(), slabs = new GB(), lines = new GB(), beds = new GB(), pondG = [], stat = new GB(), fence = new GB(), plant = new GB(), lilies = [], rocks = [], jets = [], bulbs = { p: [], c: [] };
  const mark = (x0, z0, x1, z1) => occ.rect(x0, z0, x1, z1);
  const zoneStats = [];

  const cutsFor = (axis, c0, a0, a1, half) => { const cuts = []; plan.segs.forEach(s => { if (axis === 'h' ? s.o === 'v' : s.o === 'h') { if (s.c < a0 - 4 || s.c > a1 + 4) return; if (c0 < s.a - 1 || c0 > s.b + 1) return; cuts.push([s.c - SW - .4, s.c + SW + .4]); } }); return cuts; };
  const run = (a0, a1, cuts) => { let cur = [[a0, a1]]; for (const [ca, cb] of cuts) { const nx = []; for (const [a, b] of cur) { if (cb <= a || ca >= b) nx.push([a, b]); else { if (ca > a) nx.push([a, ca]); if (cb < b) nx.push([cb, b]); } } cur = nx; } return cur.filter(q => q[1] - q[0] > 1); };

  const tryRect = (r, x0, z0, x1, z1, w, d, tries = 80, pad = 1.5) => {
    for (let k = 0; k < tries; k++) { const x = lerp(x0 + w / 2, x1 - w / 2, r()), z = lerp(z0 + d / 2, z1 - d / 2, r()); if (x1 - x0 < w || z1 - z0 < d) return null; if (occ.freeRect(x - w / 2 - pad, z - d / 2 - pad, x + w / 2 + pad, z + d / 2 + pad)) { occ.rect(x - w / 2 - pad, z - d / 2 - pad, x + w / 2 + pad, z + d / 2 + pad); return { x, z }; } }
    return null;
  };
  const addTree = (k, x, z, s, r) => trees.push({ k, x, y: Y_ZONE, z, s, ry: r() * 6.28, tint: tintOf(r) });
  const flowerBed = (x, z, w, d, ry, r, palette) => {
    const c = Math.cos(ry), s = Math.sin(ry), W = (px, pz) => [x + px * c + pz * s, z - px * s + pz * c];
    const gb = beds; const soil = lin(.16, .11, .08), stone = lin(.55, .55, .58);
    // Rahmen und Erde (an Achsen ausgerichtet, ry nur 0 oder pi/2 verwendet)
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    gb.box(x0, Y_ZONE, z0, x1, Y_ZONE + .3, z0 + .28, { col: stone }); gb.box(x0, Y_ZONE, z1 - .28, x1, Y_ZONE + .3, z1, { col: stone }); gb.box(x0, Y_ZONE, z0 + .28, x0 + .28, Y_ZONE + .3, z1 - .28, { col: stone }); gb.box(x1 - .28, Y_ZONE, z0 + .28, x1, Y_ZONE + .3, z1 - .28, { col: stone });
    gb.box(x0 + .28, Y_ZONE, z0 + .28, x1 - .28, Y_ZONE + .26, z1 - .28, { col: soil });
    const n = Math.floor(w * d * 2.4);
    for (let i = 0; i < n; i++) { const px = lerp(x0 + .6, x1 - .6, r()), pz = lerp(z0 + .6, z1 - .6, r()); flowers.push([px, Y_ZONE + .3 + r() * .22, pz, .09 + r() * .07, new Col(...pick(r, palette))]); }
    for (let i = 0; i < Math.floor(w * d * .5); i++) bushes.push({ x: lerp(x0 + .5, x1 - .5, r()), y: Y_ZONE + .26, z: lerp(z0 + .5, z1 - .5, r()), s: .26 + r() * .12, sy: .6, tint: tintOf(r, .2), ry: r() * 6 });
  };
  const PAL = [[.95, .3, .55], [.7, .3, .9], [1, 1, .95], [1, .75, .15], [.9, .25, .2], [.5, .6, 1]];

  const lot = (r, x, z, slots, rows, kindK) => {
    const sw = 2.7, sd = 5.2, aisle = 6, w = slots * sw, d = rows === 2 ? sd * 2 + aisle : sd + aisle * .6;
    const x0 = x - w / 2, z0 = z - d / 2, asc = [.3, .3, .32];
    slabs.box(x0 - .6, Y_ZONE, z0 - .6, x0 + w + .6, Y_ZONE + .045, z0 + d + .6, { col: [1.9, 1.9, 2.0], uv: .125 });
    const L = lin(.85, .85, .85);
    const rowZ = rows === 2 ? [z0, z0 + d - sd] : [z0];
    rowZ.forEach((zr, ri) => {
      for (let s = 0; s <= slots; s++) lines.flat(x0 + s * sw - .05, zr, x0 + s * sw + .05, zr + sd, Y_ZONE + .052, { col: L, uv: 1 });
      lines.flat(x0, ri ? zr : zr + sd - .05, x0 + w, ri ? zr + .05 : zr + sd, Y_ZONE + .052, { col: L, uv: 1 });
      for (let s = 0; s < slots; s++) {
        if (r() < .34) continue; const kind = pick(r, ['sedan', 'sedan', 'hatch', 'hatch', 'van']), cx = x0 + (s + .5) * sw + (r() - .5) * .35, cz = zr + sd / 2 + (r() - .5) * .5 + (ri ? 0 : 0), ry = Math.PI / 2 * (ri ? 1 : -1) + (r() - .5) * .05;
        carsK[kind].push(mat4(cx, Y_ZONE + .05, cz, ry)); carCols[kind].push(new Col(pick(r, CAR_COLS)));
      }
    });
    // Wasserstreifen-Ketten: Randpoller als Hecke
    hedges.push([x0 - 1.2, z0 - 1.6, x0 + w + 1.2, z0 - 1.0]);
    occ.rect(x0 - 2, z0 - 2.4, x0 + w + 2, z0 + d + 2);
    // Parkplatz-Laterne
    lamps.push([x0 - .8, z0 + d / 2, 1, 0], [x0 + w + .8, z0 + d / 2, -1, 0]);
  };

  const pond = (x, z, rad, r) => {
    const pts = [], n = 28, ph = r() * 6; for (let i = 0; i < n; i++) { const a = i / n * 6.2832, k = 1 + .16 * Math.sin(a * 3 + ph) + .1 * Math.sin(a * 5 + ph * 2); pts.push([x + Math.cos(a) * rad * k * 1.2, z + Math.sin(a) * rad * k]); }
    const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), sh2 = new THREE.Shape(pts.map(p => new THREE.Vector2(x + (p[0] - x) * 1.14 + 0, z + (p[1] - z) * 1.18)));
    sh2.holes.push(new THREE.Path(pts.map(p => new THREE.Vector2(p[0], p[1])))); const ring = new THREE.ExtrudeGeometry(sh2, { depth: .26, bevelEnabled: false }); ring.rotateX(Math.PI / 2); ring.translate(0, Y_ZONE + .26, 0);
    const wg = new THREE.ShapeGeometry(sh); wg.rotateX(Math.PI / 2); wg.translate(0, Y_ZONE + .17, 0);
    { const sc = ring.attributes.uv; for (let i = 0; i < sc.count; i++) sc.setXY(i, sc.getX(i) * .2, sc.getY(i) * .2); const wuv = wg.attributes.uv; for (let i = 0; i < wuv.count; i++) wuv.setXY(i, wuv.getX(i) * .15, wuv.getY(i) * .15); pondRing.geo(ring, new THREE.Matrix4()); pondWat.geo(wg, new THREE.Matrix4()); ring.dispose(); wg.dispose(); }
    pondG.push(1);
    for (let i = 0; i < n; i++) { const a = i / n * 6.2832, k = 1.15 + r() * .1, px = x + (pts[i][0] - x) * k, pz = z + (pts[i][1] - z) * k * 1.0; rocks.push(mat4(px, Y_ZONE + .12, pz, r() * 6, .5 + r() * .5, .35 + r() * .3, .5 + r() * .4)); }
    for (let i = 0; i < 9; i++) { const a = r() * 6.28, rr = r() * rad * .8; lilies.push(mat4(x + Math.cos(a) * rr * 1.1, Y_ZONE + .18, z + Math.sin(a) * rr, r() * 6, .55 + r() * .4, 1, .55 + r() * .4)); }
  };

  const xmasTree = (x, z, s) => {
    trees.push({ k: 'pine', x, y: Y_ZONE, z, s, ry: 0, tint: new Col(1, 1, 1) });
    const n = 110; for (let i = 0; i < n; i++) { const t = i / n, y = Y_ZONE + (1.6 + t * 6.3) * s, rr = (1 - t) * 2.6 * s * .95 + .2, a = t * 6.2832 * 7 + (i % 2) * 3.1; bulbs.p.push(x + Math.cos(a) * rr, y, z + Math.sin(a) * rr); bulbs.c.push(...XMAS[i % XMAS.length]); }
    bulbs.p.push(x, Y_ZONE + 8.3 * s, z); bulbs.c.push(1.2, 1, .5);
    occ.circle(x, z, 3.2 * s);
  };

  zl.forEach(({ zn, kind, r: _ }) => {
    const { x, zz, w, d } = zn, r = rng(hash(zn.z.id || 'q') + 17), ix0 = x + 8.5, iz0 = zz + 8.5, ix1 = x + w - 8.5, iz1 = zz + d - 8.5;
    // Rundweg
    if (kind === 'park' || kind === 'garden') {
      const ins = [2.4, 4.6];
      [['h', zz + ins[0], zz + ins[1], 1], ['h', zz + d - ins[1], zz + d - ins[0], -1], ['v', x + ins[0], x + ins[1], 1], ['v', x + w - ins[1], x + w - ins[0], -1]].forEach(([ax, p0, p1, sgn]) => {
        const a0 = ax === 'h' ? x + 4.5 : zz + 4.5, a1 = ax === 'h' ? x + w - 4.5 : zz + d - 4.5;
        run(a0, a1, cutsFor(ax, (p0 + p1) / 2, a0, a1)).forEach(([u0, u1]) => { if (ax === 'h') walk.box(u0, Y_ZONE, p0, u1, Y_ZONE + .035, p1, { uv: .156 }); else walk.box(p0, Y_ZONE, u0, p1, Y_ZONE + .035, u1, { uv: .156 }); });
      });
      occ.rect(x, zz, x + w, zz + 6.2); occ.rect(x, zz + d - 6.2, x + w, zz + d); occ.rect(x, zz, x + 6.2, zz + d); occ.rect(x + w - 6.2, zz, x + w, zz + d);
      // Laternen und Baenke am Rundweg
      const sideLamp = (px, pz, dx, dz) => { if (occ.free(px, pz, .8) || true) lamps.push([px, pz, dx, dz]); };
      for (let u = x + 22; u < x + w - 14; u += 34) { if (run(u - 2, u + 2, cutsFor('h', zz + 3, u - 3, u + 3)).length === 1 && occ.free(u, zz + 6.5, .8)) { lamps.push([u, zz + 3.5, 0, 1]); } if (occ.free(u, zz + d - 6.5, .8)) lamps.push([u + 13, zz + d - 3.5, 0, -1]); }
      for (let u = zz + 24; u < zz + d - 14; u += 36) { if (occ.free(x + 6.5, u, .8)) lamps.push([x + 3.5, u, 1, 0]); if (occ.free(x + w - 6.5, u, .8)) lamps.push([x + w - 3.5, u + 14, -1, 0]); }
      for (let u = x + 14; u < x + w - 10; u += 27 + r() * 12) for (const [bz, fz] of [[zz + 6.0, -1], [zz + d - 6.0, 1]]) { if (occ.free(u, bz, 1.4) || true) { if (run(u - 1, u + 1, cutsFor('h', bz, u - 2, u + 2)).length === 1 && r() < .7) { benches.push(mat4(u, Y_ZONE, bz, fz > 0 ? 0 : Math.PI)); if (r() < .6) bins.push(mat4(u + 1.8, Y_ZONE, bz, 0)); } } }
    }
    // Spielplatz (Park)
    if (kind === 'park') {
      const p = tryRect(r, ix0, iz0, ix1, iz1, 20, 14, 120, 1.2);
      if (p) { stat.geo(playgroundGeo(), mat4(p.x, Y_ZONE + .02, p.z), [1, 1, 1]); slabs.box(p.x - 9.8, Y_ZONE, p.z - 6.8, p.x + 9.8, Y_ZONE + .05, p.z + 6.8, { col: [2.6, 2.1, 1.4], uv: .35 }); fenceGeo(fence, [[p.x - 10.2, p.z + 7.2], [p.x + 10.2, p.z + 7.2], [p.x + 10.2, p.z - 7.2], [p.x - 10.2, p.z - 7.2], [p.x - 10.2, p.z + 3]], { h: .85 }); benches.push(mat4(p.x - 5, Y_ZONE, p.z + 8.4, 0), mat4(p.x + 5, Y_ZONE, p.z + 8.4, 0)); }
      for (let i = 0; i < 2; i++) { const q = tryRect(r, ix0, iz0, ix1, iz1, 16, 11, 120, 2); if (q) { pond(q.x, q.z, 5.2, r); for (const a of [.8, 2.4, 4.0]) benches.push(mat4(q.x + Math.cos(a) * 9.4 * 1.1, Y_ZONE, q.z + Math.sin(a) * 9.4 * .85, -a + Math.PI / 2 + Math.PI)); } if (!p) break; }
    }
    // Brunnen / Platz
    if (kind === 'plaza') {
      const f = tryRect(r, ix0, iz0, ix1, iz1, 16, 16, 150, 3);
      if (f) { stat.geo(fountainGeo(6.5), mat4(f.x, Y_ZONE, f.z), [1, 1, 1]); WS._fountain = WS._fountain || []; WS._fountain.push([f.x, f.z]); for (let a = 0; a < 6.28; a += .62) benches.push(mat4(f.x + Math.cos(a) * 10, Y_ZONE, f.z + Math.sin(a) * 10, -a + Math.PI / 2 + Math.PI)); }
      const x2 = tryRect(r, ix0, iz0, ix1, iz1, 8, 8, 100, 2); if (x2) xmasTree(x2.x, x2.z, 1.4);
    }
    // Parkplatz
    { const slots = kind === 'plaza' ? 8 : 6, rows = kind === 'plaza' ? 2 : 1, l = tryRect(r, ix0, iz0, ix1, iz1, slots * 2.7 + 2, rows === 2 ? 20 : 12, 150, 2); if (l) lot(r, l.x, l.z, slots, rows); }
    // Beete
    const nb = kind === 'garden' ? 7 : kind === 'park' ? 4 : 3;
    for (let i = 0; i < nb; i++) { const rot = r() < .5, bw = rot ? 3.4 : 10 + r() * 6, bd = rot ? 10 + r() * 6 : 3.4, q = tryRect(r, ix0, iz0, ix1, iz1, bw, bd, 80, 1.5); if (q) flowerBed(q.x, q.z, bw, bd, 0, r, PAL); }
    if (kind === 'garden') { const q = tryRect(r, ix0, iz0, ix1, iz1, 14, 10, 100, 2); if (q) { pond(q.x, q.z, 4.2, r); } const xt = tryRect(r, ix0, iz0, ix1, iz1, 8, 8, 100, 2); if (xt) xmasTree(xt.x, xt.z, 1.3); }
    if (kind === 'park') { const xt = tryRect(r, ix0, iz0, ix1, iz1, 9, 9, 100, 2); if (xt) xmasTree(xt.x, xt.z, 1.7); }
    // Baeume streuen
    const area = w * d, density = kind === 'park' ? 1 / 240 : kind === 'garden' ? 1 / 200 : kind === 'plaza' ? 1 / 1500 : 1 / 1100, want = Math.floor(area * density), centers = [];
    for (let i = 0; i < 6; i++) centers.push([lerp(ix0, ix1, r()), lerp(iz0, iz1, r()), 12 + r() * 20]);
    const speciesW = kind === 'plaza' ? [['oak', .5], ['birch', .5]] : kind === 'garden' ? [['oak', .45], ['birch', .3], ['pine', .25]] : [['oak', .35], ['birch', .25], ['pine', .4]];
    let placed = 0;
    for (let k = 0; k < want * 8 && placed < want; k++) {
      let px, pz; if (r() < .7) { const c = pick(r, centers), a = r() * 6.28, rr = Math.sqrt(r()) * c[2]; px = c[0] + Math.cos(a) * rr; pz = c[1] + Math.sin(a) * rr; } else { px = lerp(ix0, ix1, r()); pz = lerp(iz0, iz1, r()); }
      if (px < ix0 || px > ix1 || pz < iz0 || pz > iz1) continue; if (!occ.free(px, pz, 2.4)) continue;
      let q = r(), kk = 'oak'; for (const [n, wgt] of speciesW) { if (q < wgt) { kk = n; break; } q -= wgt; }
      const s = kk === 'birch' ? .9 + r() * .5 : .85 + r() * .65; addTree(kk, px, pz, s, r); occ.circle(px, pz, 1.9 * s); placed++;
      if (r() < .5) { const a = r() * 6.28; for (let b = 0; b < 2; b++) { const bx = px + Math.cos(a + b) * 2.6 * s, bz = pz + Math.sin(a + b) * 2.6 * s; if (occ.free(bx, bz, .9)) { bushes.push({ x: bx, y: Y_ZONE, z: bz, s: .7 + r() * .5, sy: .9, tint: tintOf(r), ry: r() * 6 }); occ.circle(bx, bz, .9); } } }
    }
    // Plaza: Baumquadrate
    if (kind === 'plaza' || kind === 'court') for (let px = ix0 + 6; px < ix1; px += 16) for (let pz = iz0 + 6; pz < iz1; pz += 16) { if (!occ.free(px, pz, 2.2)) continue; plant.box(px - 1, Y_ZONE, pz - 1, px + 1, Y_ZONE + .45, pz + 1, { col: lin(.5, .5, .52) }); plant.box(px - .8, Y_ZONE + .4, pz - .8, px + .8, Y_ZONE + .5, pz + .8, { col: lin(.14, .1, .07), sides: false }); addTree(r() < .6 ? 'birch' : 'oak', px, pz, .7 + r() * .25, r); trees[trees.length - 1].y = Y_ZONE + .45; occ.circle(px, pz, 2.2); }
    zoneStats.push({ zn, kind });
  });

  // ----- Meshes
  const wm = surfMat('walk', pavingTex, { color: 0xd9cfba }), smat = surfMat('lotz', asphaltTex, { color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const addG = (gb, mat, shadow = true, vc = false) => { if (!gb.i.length) return null; const m = new THREE.Mesh(gb.build(vc), mat); m.receiveShadow = shadow; g.add(m); return m; };
  addG(walk, wm); addG(slabs, new THREE.MeshStandardMaterial({ map: asphaltTex().map, normalMap: asphaltTex().normalMap, roughnessMap: asphaltTex().roughnessMap, roughness: 1, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), true, true);
  addG(lines, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false, true);
  addG(beds, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 }), true, true);
  addG(plant, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 }), true, true);
  { const m = addG(stat, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, metalness: .1 }), true, true); if (m) m.castShadow = true; }
  { const m = addG(fence, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 }), true, true); if (m) m.castShadow = true; }
  // Teiche
  if (pondG.length) {
    const rm = surfMat('pondring', concreteTex, { color: 0xaab0ba }), wmP = ponMat();
    { const a = new THREE.Mesh(pondRing.build(false), rm); a.receiveShadow = true; const b = new THREE.Mesh(pondWat.build(false), wmP); b.renderOrder = 1; g.add(a, b); }
    const rg = new THREE.IcosahedronGeometry(.8, 1); const rp = rg.attributes.position; for (let i = 0; i < rp.count; i++) { const k = 1 + (Math.sin(rp.getX(i) * 7 + rp.getZ(i) * 5) * .15); rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k, rp.getZ(i) * k); } rg.computeVertexNormals();
    g.add(instMesh(rg, new THREE.MeshStandardMaterial({ color: 0x8a8f98, roughness: .9, map: concreteTex().map }), rocks, null, { cast: true }));
    const lg = new THREE.CircleGeometry(.5, 10); lg.rotateX(-Math.PI / 2); g.add(instMesh(lg, new THREE.MeshStandardMaterial({ color: 0x2c7a38, roughness: .7, side: THREE.DoubleSide }), lilies, null, { receive: false }));
  }
  // Brunnenwasser und Fontaenen
  (WS._fountain || []).forEach(([fx, fz]) => {
    const wg = new THREE.CircleGeometry(5.9, 40); wg.rotateX(-Math.PI / 2); const wmesh = new THREE.Mesh(wg, ponMat()); wmesh.position.set(fx, Y_ZONE + .62, fz); wmesh.renderOrder = 1; g.add(wmesh);
    const N = 220, pos = new Float32Array(N * 3), ph = new Float32Array(N), geo = new THREE.BufferGeometry(); for (let i = 0; i < N; i++) ph[i] = Math.random();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const m = new THREE.PointsMaterial({ map: glowTex(), color: 0xbfe0ff, size: .5, transparent: true, opacity: .7, depthWrite: false, blending: THREE.AdditiveBlending }), pts = new THREE.Points(geo, m); pts.frustumCulled = false; pts.renderOrder = 5; g.add(pts);
    WS.upd.push(t => { for (let i = 0; i < N; i++) { const jet = i % 5, k = (ph[i] + t * .55) % 1, ang = jet * 1.2566 + i * .01, spread = jet === 0 ? 0 : 1.0, up = jet === 0 ? 6.2 : 3.6, y = 4 * k * (1 - k) * up + (jet === 0 ? 2.2 : 1.9), rr = jet === 0 ? .15 * k : spread * k * 3.2 * (jet === 0 ? 0 : 1); pos[i * 3] = fx + Math.cos(ang) * rr; pos[i * 3 + 1] = Y_ZONE + 1.0 + y; pos[i * 3 + 2] = fz + Math.sin(ang) * rr; } geo.attributes.position.needsUpdate = true; });
  });
  // Baenke, Eimer, Hecken, Autos, Blumen
  g.add(instMesh(benchGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, metalness: .2 }), benches, null, { cast: true }));
  g.add(instMesh(binGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, metalness: .3 }), bins, null, { cast: true }));
  if (hedges.length) { const hm = hedges.map(([x0, z0, x1, z1]) => mat4((x0 + x1) / 2, Y_ZONE, (z0 + z1) / 2, 0, x1 - x0, .9, Math.max(.8, z1 - z0))); g.add(instMesh(hedgeGeo(), treeMat(), hm, hm.map(() => new Col(1, 1, 1)), { cast: true })); }
  let carTris = 0;
  for (const k of Object.keys(carsK)) if (carsK[k].length) { const cg = carGeo(k), m = instMesh(cg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .32, metalness: .55, envMapIntensity: 1.3 }), carsK[k], carCols[k], { cast: true }); g.add(m); carTris += cg.index.count / 3 * carsK[k].length; }
  if (flowers.length) { const fg = new THREE.OctahedronGeometry(1, 0); g.add(instMesh(fg, new THREE.MeshStandardMaterial({ roughness: .5, emissive: 0x000000 }), flowers.map(f => mat4(f[0], f[1], f[2], 0, f[3], f[3] * .8, f[3])), flowers.map(f => f[4]), { receive: false })); }
  // Baeume/Buesche (Stadtteile)
  placeBushes(g, bushes, { cast: true });
  // Weihnachtsbaum-Lichter
  if (bulbs.p.length) g.add(bulbPoints(bulbs.p, bulbs.c, .5));
  const D = { extraLamps: lamps, tris: carTris, occ,
    afterNet(net) {
      // Strassenbaeume
      const R = rng(808), st = []; net.treeSpots.forEach(([x, z]) => { if (!occ.free(x, z, .6) && false) return; st.push({ k: R() < .5 ? 'oak' : R() < .5 ? 'birch' : 'pine', x, y: Y_SIDE, z, s: .5 + R() * .22, ry: R() * 6, tint: tintOf(R) }); });
      const t2 = placeTrees(g, trees.concat(st), { cast: true, seed: 3 }); D.tris += t2.tris;
      // Lichterketten zwischen Laternen
      const L = net.lamps, ps = [], cs = [], wire = [], seen = new Set();
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const dx = L[j][0] - L[i][0], dz = L[j][1] - L[i][1], dd = Math.hypot(dx, dz); if (dd < 8 || dd > 20) continue;
        const key = i + ':' + j; if (seen.has(key)) continue; seen.add(key);
        const a = [L[i][0] + L[i][2] * 2.35, 6.25 + Y_SIDE, L[i][1] + L[i][3] * 2.35], b = [L[j][0] + L[j][2] * 2.35, 6.25 + Y_SIDE, L[j][1] + L[j][3] * 2.35], n = Math.round(dd / .85), sag = dd * .075 + .3;
        let prev = null; for (let k = 0; k <= n; k++) { const f = k / n, y = lerp(a[1], b[1], f) - Math.sin(f * Math.PI) * sag, p = [lerp(a[0], b[0], f), y, lerp(a[2], b[2], f)]; if (prev) wire.push(...prev, ...p); prev = p; if (k > 0 && k < n && k % 1 === 0) { ps.push(...p); cs.push(...XMAS[(k + i) % XMAS.length]); } }
      }
      if (ps.length) { g.add(bulbPoints(ps, cs, .42)); const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3)); const wl = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x14161a })); wl.frustumCulled = false; g.add(wl); }
      return { tris: t2.tris, bulbs: ps.length / 3 };
    } };
  return D;
}

/* Wald und Gebuesch im Umland (Gelaende-Hoehen), ohne Schatten, schlankere Geometrie */
export function forest(g, city, T, count = 1150) {
  const r = rng(31337), items = [], [x0, z0, x1, z1] = city.bounds, cx = T.cx, cz = T.cz;
  for (let k = 0; k < count * 30 && items.length < count; k++) {
    const x = cx + (r() * 2 - 1) * 820, z = cz + (r() * 2 - 1) * 820, d = T.sdf(x, z); if (d < 22) continue;
    const w = T.wf(x, z); if (w > -7) continue; const hgt = T.H(x, z); if (hgt > 78) continue;
    const fm = WS.forestMask(x, z), near = d < 120 ? .35 : 0, p = fm > .5 ? .95 : near + .03; if (r() > p) continue;
    const q = r(), kind = hgt > 30 ? (q < .85 ? 'pine' : 'birch') : q < .4 ? 'oak' : q < .75 ? 'pine' : 'birch';
    items.push({ k: kind, x, y: hgt - .1, z, s: .9 + r() * 1.1, sy: .9 + r() * .4, ry: r() * 6.28, tint: tintOf(r, .18) });
  }
  // Buesche und Findlinge verstreut
  const bs = [], rk = [], rg = rng(4711);
  for (let k = 0; k < 9000 && (bs.length < 420 || rk.length < 90); k++) {
    const x = cx + (rg() * 2 - 1) * 650, z = cz + (rg() * 2 - 1) * 650, d = T.sdf(x, z); if (d < 20) continue; const w = T.wf(x, z); if (w > -3) continue; const hgt = T.H(x, z); if (hgt > 70) continue;
    if (rg() < .8 && bs.length < 420) bs.push({ x, y: hgt - .05, z, s: .8 + rg() * 1.1, sy: .8 + rg() * .5, tint: tintOf(rg, .2), ry: rg() * 6 });
    else if (rk.length < 90) rk.push(mat4(x, hgt - .2, z, rg() * 6, .8 + rg() * 2.2, .5 + rg() * 1.0, .8 + rg() * 2.0));
  }
  placeBushes(g, bs, { cast: false });
  { const rgeo = new THREE.IcosahedronGeometry(1, 1), rp = rgeo.attributes.position; for (let i = 0; i < rp.count; i++) { const k = 1 + Math.sin(rp.getX(i) * 5 + rp.getZ(i) * 3) * .18; rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k, rp.getZ(i) * k); } rgeo.computeVertexNormals();
    g.add(instMesh(rgeo, new THREE.MeshStandardMaterial({ color: 0x7c828c, roughness: .92, map: concreteTex().map, normalMap: concreteTex().normalMap }), rk, null, { cast: false })); }
  const res = placeTrees(g, items, { cast: false, lite: true, seed: 50 });
  return { tris: res.tris, n: items.length };
}
