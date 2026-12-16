/* Strassennetz der 3D-Stadt: Asphalt, Markierungen, Buergersteige, Zebrastreifen, Laternen, Ampeln, Schilder, Poller, Gullys, Pfuetzen.
   buildRoad (c3world.js) meldet jede Strasse nur an (roadRegister) und gibt das Leuchtband-Material zurueck; erst buildExtras ruft buildNetwork,
   dann kennt man alle Strassen und Gebaeude: gleichlaufende Strecken werden vereinigt, an Gebaeuden gekappt, Kreuzungen sauber gemacht. */
import { THREE, V3, Col, clamp, lerp, hash, rng, TEX, SKY, WS, GB, mat4, instMesh, surfMat, asphaltTex, pavingTex, concreteTex, signTex, Y_ROAD, Y_SIDE } from './c3w_kit.js';
import { glowTex } from './c3kit.js';

export const CW = 3.7, KB = 3.95, SW = 5.6, Y_KERB = Y_SIDE + .03;

export function roadRegister(g, pts) {
  const idx = WS.roads.length;
  const mat = new THREE.MeshBasicMaterial({ color: 0x25395f, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 - idx * 2 });
  mat.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight *= 2.6;\n#include <opaque_fragment>'); };   // Leuchtband: Farbe kommt von city3d, Verstaerkung fuer Bloom
  mat.customProgramCacheKey = () => 'roadglow';
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); mesh.frustumCulled = false; mesh.renderOrder = 2; g.add(mesh);
  WS.roads.push({ pts, mat, mesh }); return [mat];
}

/* ---------- Hilfen fuer achsparallele Strecken ---------- */
const sortInt = a => a.sort((p, q) => p[0] - q[0]);
function subtract(ints, cuts) {                         // Intervalle [a,b] minus Schnitte
  let out = ints.map(i => i.slice());
  for (const [ca, cb] of cuts) { const nx = []; for (const [a, b] of out) { if (cb <= a || ca >= b) { nx.push([a, b]); continue; } if (ca > a) nx.push([a, ca]); if (cb < b) nx.push([cb, b]); } out = nx; }
  return out;
}
const world = (o, along, perp) => o === 'h' ? [along, perp] : [perp, along];

function gatherSegments() {
  const m = new Map(), obl = [];
  WS.roads.forEach(r => { for (let i = 1; i < r.pts.length; i++) {
    const [x1, z1] = r.pts[i - 1], [x2, z2] = r.pts[i];
    if (Math.hypot(x2 - x1, z2 - z1) < .5) continue;
    if (Math.abs(z1 - z2) < .05) { const k = 'h' + Math.round((z1 + z2) * 2.5); (m.get(k) || m.set(k, { o: 'h', c: (z1 + z2) / 2, iv: [] }).get(k)).iv.push([Math.min(x1, x2), Math.max(x1, x2)]); }
    else if (Math.abs(x1 - x2) < .05) { const k = 'v' + Math.round((x1 + x2) * 2.5); (m.get(k) || m.set(k, { o: 'v', c: (x1 + x2) / 2, iv: [] }).get(k)).iv.push([Math.min(z1, z2), Math.max(z1, z2)]); }
    else obl.push([x1, z1, x2, z2]);
  } });
  const segs = [];
  m.forEach(s => { sortInt(s.iv); let cur = null; for (const [a, b] of s.iv) { if (cur && a <= cur.b + .3) cur.b = Math.max(cur.b, b); else { cur = { o: s.o, c: s.c, a, b }; segs.push(cur); } } });
  return { segs, obl };
}
function nodeCuts(o, c, nodes, pad = 1.1, band = CW) {   // Bereiche entlang der Strecke, die von Gebaeuden belegt sind
  const cuts = [];
  for (const n of nodes) {
    const hx = n.w / 2 + pad, hz = n.d / 2 + pad;
    if (o === 'h') { if (Math.abs(n.z - c) < hz + band) cuts.push([n.x - hx, n.x + hx]); } else if (Math.abs(n.x - c) < hx + band) cuts.push([n.z - hz, n.z + hz]);
  }
  return cuts;
}

/* ---------- Laternen-Geometrie ---------- */
function lampGeos() {
  const pole = new GB(), lens = new GB(), dark = [.16, .18, .21], mid = [.28, .3, .34];
  const cyl = (r0, r1, h, y, col, seg = 10) => { const geo = new THREE.CylinderGeometry(r0, r1, h, seg); pole.geo(geo, mat4(0, y + h / 2, 0), col); geo.dispose(); };
  cyl(.26, .3, .22, 0, mid, 12); cyl(.2, .24, .2, .22, dark, 12); cyl(.11, .15, 1.2, .4, dark, 12); cyl(.1, .075, 4.6, 1.5, dark, 10); cyl(.13, .13, .12, 1.5, mid, 10); cyl(.085, .085, .1, 6.05, mid, 8);
  const curve = new THREE.QuadraticBezierCurve3(new V3(0, 6.05, 0), new V3(.05, 6.75, 0), new V3(2.3, 6.38, 0)), tube = new THREE.TubeGeometry(curve, 10, .055, 6, false);
  pole.geo(tube, new THREE.Matrix4(), dark); tube.dispose();
  const hous = new THREE.BoxGeometry(1.0, .18, .42, 1, 1, 1); pole.geo(hous, mat4(2.5, 6.3, 0), [.2, .22, .26]); hous.dispose();
  const cap = new THREE.CylinderGeometry(.19, .2, .22, 8); cap.rotateZ(Math.PI / 2); pole.geo(cap, mat4(1.95, 6.36, 0), mid); cap.dispose();
  const ln = new THREE.BoxGeometry(.86, .03, .34); lens.geo(ln, mat4(2.5, 6.19, 0), [1, 1, 1]); ln.dispose();
  return { pole: pole.build(), lens: lens.build() };
}
const coneGeo = () => {                                        // offener Lichtkegel, Spitze oben, nach unten ausgeblendet
  const geo = new THREE.CylinderGeometry(.12, 3.4, 5.6, 20, 1, true); geo.translate(0, -2.8, 0);
  const pos = geo.attributes.position, col = []; for (let i = 0; i < pos.count; i++) { const k = 1 + pos.getY(i) / 5.6; col.push(k * .8, k * .8, k * .8); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return geo;
};

/* ---------- Planung (ohne Geometrie): Strecken, Kreuzungen ---------- */
export function planNetwork(city) {
  const nodes = Object.values(city.nodes), { segs: raw, obl } = gatherSegments(), plan = { nodes, obl, bands: [] };
  const segs = [];
  raw.forEach(s => { const parts = subtract([[s.a, s.b]], nodeCuts(s.o, s.c, nodes)); parts.forEach(([a, b]) => { if (b - a > 2.2) segs.push({ o: s.o, c: s.c, a, b }); }); });
  const H = segs.filter(s => s.o === 'h'), V = segs.filter(s => s.o === 'v');
  const perpOf = s => s.o === 'h' ? V : H;
  /* Bereiche, in denen eine kreuzende Strasse bei Quer-Abstand t von der Mittellinie von s hineinreicht: [von,bis] entlang s */
  const blocks = (s, t, half) => { const out = []; for (const p of perpOf(s)) { if (p.c < s.a - .2 || p.c > s.b + .2) continue; if (s.c + t < p.a - .2 || s.c + t > p.b + .2) continue; out.push([p.c - half, p.c + half]); } return out; };
  const junc = new Map();
  for (const h of H) for (const v of V) { if (v.c < h.a - .2 || v.c > h.b + .2 || h.c < v.a - .2 || h.c > v.b + .2) continue; const k = Math.round(v.c) + ':' + Math.round(h.c); if (junc.has(k)) continue;
    const arms = []; if (h.b - v.c > 9) arms.push([1, 0]); if (v.c - h.a > 9) arms.push([-1, 0]); if (v.b - h.c > 9) arms.push([0, 1]); if (h.c - v.a > 9) arms.push([0, -1]);
    junc.set(k, { x: v.c, z: h.c, arms }); }
  segs.forEach(s => plan.bands.push(s.o === 'h' ? [s.a - 1, s.c - SW - 1, s.b + 1, s.c + SW + 1] : [s.c - SW - 1, s.a - 1, s.c + SW + 1, s.b + 1]));
  Object.assign(plan, { segs, H, V, blocks, junctions: [...junc.values()] });
  return plan;
}

/* ---------- Hauptfunktion ---------- */
export function buildNetwork(g, city, plan, extraLamps = []) {
  const { nodes, obl, segs, H, V, blocks } = plan, net = { bands: plan.bands, lamps: [], treeSpots: [], junctions: plan.junctions, segs, signSpots: [] };
  // 2) Flaechen
  const asph = new GB(), side = new GB(), kerb = new GB(), mark = new GB(), markY = new GB(), zebra = new GB();
  const Y0 = .22;
  const bx = (gb, o, a0, a1, p0, p1, y0, y1, opt) => { const [x0, z0] = world(o, a0, p0), [x1, z1] = world(o, a1, p1); gb.box(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), opt); };
  const fl = (gb, o, a0, a1, p0, p1, y, col) => { const [x0, z0] = world(o, a0, p0), [x1, z1] = world(o, a1, p1); gb.flat(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), y, { uv: .5, col }); };
  segs.forEach(s => {
    const { o, c, a, b } = s;
    bx(asph, o, a, b, c - CW, c + CW, Y0, Y_ROAD, { uv: .125 });
    for (const sg of [-1, 1]) {
      const cut = blocks(s, sg * (KB + .9), KB + .05);
      const p0 = c + sg * CW, p1 = c + sg * SW;
      subtract([[a, b]], cut).forEach(([u0, u1]) => { if (u1 - u0 < .3) return; bx(side, o, u0, u1, c + sg * KB, p1, Y0, Y_SIDE, { uv: .156 }); bx(kerb, o, u0, u1, p0, c + sg * KB, Y0, Y_KERB, { uv: .25 }); });
      // Randlinie (durchgezogen)
      subtract([[a + .6, b - .6]], blocks(s, sg * 3.35, 4.1)).forEach(([u0, u1]) => { if (u1 - u0 > .6) fl(mark, o, u0, u1, c + sg * 3.35 - .07, c + sg * 3.35 + .07, Y_ROAD + .004, [1, 1, 1]); });
      // gestrichelte Mittellinie, zwei duenne Striche neben dem Leuchtband
      const cl = subtract([[a + .6, b - .6]], blocks(s, 0, 4.1));
      cl.forEach(([u0, u1]) => { for (let q = u0 + .4; q + 2 <= u1; q += 4.4) fl(mark, o, q, q + 2.2, c + sg * .55 - .045, c + sg * .55 + .045, Y_ROAD + .004, [.95, .95, .88]); });
    }
  });
  // Zebrastreifen an den Kreuzungsarmen
  net.junctions.forEach(j => j.arms.forEach(([dx, dz]) => {
    const o = dx ? 'h' : 'v', along = (dx ? j.x : j.z) + (dx || dz) * 0, c = dx ? j.z : j.x, dir = dx || dz;
    for (let q = -CW + .5; q <= CW - .5; q += 1.0) { const a0 = along + dir * 4.6, a1 = along + dir * 6.9; fl(zebra, o, Math.min(a0, a1), Math.max(a0, a1), c + q - .27, c + q + .27, Y_ROAD + .006, [.92, .92, .9]); }
  }));

  // 3) Materialien und Meshes
  const aM = surfMat('road', asphaltTex, { color: 0xffffff }), sM = surfMat('side', pavingTex, { color: 0xd8dae0 }), kM = surfMat('kerb', concreteTex, { color: 0xc9ccd4 });
  const mM = new THREE.MeshStandardMaterial({ color: 0xdadde4, roughness: .55, metalness: 0, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const zM = new THREE.MeshStandardMaterial({ color: 0xe0e2e8, roughness: .55, metalness: 0, vertexColors: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const add = (gb, m, name) => { if (!gb.i.length) return null; const mesh = new THREE.Mesh(gb.build(m === mM), m); mesh.receiveShadow = true; mesh.name = name; g.add(mesh); return mesh; };
  add(asph, aM, 'asphalt'); add(side, sM, 'gehweg'); add(kerb, kM, 'bordstein'); add(mark, mM, 'markierung'); add(zebra, zM, 'zebra');
  // oblique Reste (falls Strassen nicht achsparallel sind): einfache Platte
  obl.forEach(([x1, z1, x2, z2]) => { const len = Math.hypot(x2 - x1, z2 - z1), m = new THREE.Mesh(new THREE.BoxGeometry(len, Y_ROAD - Y0, CW * 2), aM); m.position.set((x1 + x2) / 2, (Y_ROAD + Y0) / 2, (z1 + z2) / 2); m.rotation.y = -Math.atan2(z2 - z1, x2 - x1); g.add(m); });

  // 4) Leuchtband je angemeldeter Strasse (Mitte, schmal)
  WS.roads.forEach(r => {
    const gb = new GB(), hw = .17;
    for (let i = 1; i < r.pts.length; i++) {
      const [x1, z1] = r.pts[i - 1], [x2, z2] = r.pts[i]; let o, c, a, b;
      if (Math.abs(z1 - z2) < .05) { o = 'h'; c = (z1 + z2) / 2; a = Math.min(x1, x2); b = Math.max(x1, x2); } else if (Math.abs(x1 - x2) < .05) { o = 'v'; c = (x1 + x2) / 2; a = Math.min(z1, z2); b = Math.max(z1, z2); } else { gb.quad([x1, Y_ROAD + .012, z1 - hw], [x1, Y_ROAD + .012, z1 + hw], [x2, Y_ROAD + .012, z2 + hw], [x2, Y_ROAD + .012, z2 - hw], [0, 1, 0], p => [0, 0]); continue; }
      subtract([[a, b]], nodeCuts(o, c, nodes)).forEach(([u0, u1]) => { if (u1 - u0 > .3) fl(gb, o, u0, u1, c - hw, c + hw, Y_ROAD + .012, [1, 1, 1]); });
    }
    if (gb.i.length) { r.mesh.geometry.dispose(); r.mesh.geometry = gb.build(false); }
  });

  // 5) Ausstattung: Laternen, Poller, Ampeln, Schilder, Gullys, Pfuetzen
  const R = rng(4242);
  const lampMats = [], bollard = [], gullyG = new GB(), puddleM = [], treeSpots = [], lampPts = [];
  const blockedAt = (x, z, r = 3) => nodes.some(n => Math.abs(n.x - x) < n.w / 2 + r && Math.abs(n.z - z) < n.d / 2 + r);
  segs.forEach(s => {
    const { o, c, a, b } = s, len = b - a, step = 15, n = Math.max(1, Math.floor((len - 6) / step)), off = (len - (n - 1) * step) / 2;
    const jb = [...blocks(s, KB + 1.9, 9)];                                // an Einmuendungen keine Laterne
    for (let k = 0; k < n; k++) for (const sg of [-1, 1]) {
      if ((k + (sg > 0 ? 1 : 0)) % 2) { /* versetzt: nur abwechselnd je Seite */ continue; }
      const u = a + off + k * step + (sg > 0 ? 0 : 0); if (jb.some(([p, q]) => u > p && u < q)) continue;
      const [wx, wz] = world(o, u, c + sg * 5.85); if (blockedAt(wx, wz, 1.5)) continue;
      const dx = o === 'h' ? 0 : -sg, dz = o === 'h' ? -sg : 0, ry = Math.atan2(-dz, dx);
      lampMats.push(mat4(wx, Y_SIDE, wz, ry)); lampPts.push([wx, wz, dx, dz]);
    }
    // Baumscheiben zwischen den Laternen
    for (let k = 0; k < n; k++) for (const sg of [-1, 1]) { if (!((k + (sg > 0 ? 1 : 0)) % 2)) continue; const u = a + off + k * step; if (jb.some(([p, q]) => u > p - 1 && u < q + 1)) continue; const [wx, wz] = world(o, u, c + sg * 6.9); if (!blockedAt(wx, wz, 2.2)) treeSpots.push([wx, wz]); }
    // Gullys am Fahrbahnrand und Schachtdeckel
    for (let u = a + 9 + R() * 6; u < b - 5; u += 17 + R() * 9) { const sg = R() < .5 ? -1 : 1; if (blocks(s, sg * 3.3, 6).some(([p, q]) => u > p && u < q)) continue; const [wx, wz] = world(o, u, c + sg * 3.3); gullyG.quad([wx - .3, Y_ROAD + .008, wz - .22], [wx - .3, Y_ROAD + .008, wz + .22], [wx + .3, Y_ROAD + .008, wz + .22], [wx + .3, Y_ROAD + .008, wz - .22], [0, 1, 0], p => [(p[0] - wx) * .5 + .5, (p[2] - wz) * 1.1 + .5], [1, 1, 1]); }
    for (let u = a + 7 + R() * 14; u < b - 5; u += 26 + R() * 22) { const sg = R() < .5 ? -1 : 1, [wx, wz] = world(o, u, c + sg * (.9 + R() * 1.5)); if (blocks(s, 0, 6).some(([p, q]) => u > p && u < q)) continue; puddleM.push(['m', wx, wz]); }
    // Pfuetzen
    for (let u = a + 6 + R() * 10; u < b - 4; u += 14 + R() * 18) { const sg = R() < .5 ? -1 : 1, t = sg * (1.2 + R() * 2.1); if (blocks(s, t, 5).some(([p, q]) => u > p && u < q)) continue; const [wx, wz] = world(o, u, c + t); puddleM.push(['p', wx, wz, (1 + R() * 2.2) * (o === 'h' ? 1 : .7), (.7 + R() * 1.1) * (o === 'h' ? .8 : 1.2), R() * 3]); }
  });
  net.treeSpots = treeSpots;
  extraLamps.forEach(([wx, wz, dx, dz]) => { lampMats.push(mat4(wx, Y_SIDE, wz, Math.atan2(-dz, dx))); lampPts.push([wx, wz, dx, dz]); });

  const lg = lampGeos(), lampM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .45, metalness: .55, vertexColors: true });
  const lensM = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd59a, emissiveIntensity: 3.2, roughness: .3 });
  g.add(instMesh(lg.pole, lampM, lampMats, null, { cast: true }), instMesh(lg.lens, lensM, lampMats, null, {}));
  // Lichtpfuetzen und Kegel
  const poolG = new THREE.PlaneGeometry(13, 13); poolG.rotateX(-Math.PI / 2);
  const poolMt = new THREE.MeshBasicMaterial({ map: glowTex(), color: 0xffc98a, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const coneMt = new THREE.MeshBasicMaterial({ color: 0xffd8a0, vertexColors: true, transparent: true, opacity: .1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const poolIn = lampPts.map(([x, z, dx, dz]) => mat4(x + dx * 2.9, Y_ROAD + .02, z + dz * 2.9, 0)), coneIn = lampPts.map(([x, z, dx, dz]) => mat4(x + dx * 2.45, 6.2 + Y_SIDE * 0, z + dz * 2.45, 0));
  const poolMesh = instMesh(poolG, poolMt, poolIn, null, { receive: false }), coneMesh = instMesh(coneGeo(), coneMt, coneIn, null, { receive: false }); poolMesh.renderOrder = 3; coneMesh.renderOrder = 3; g.add(poolMesh, coneMesh);
  const haloPos = []; lampPts.forEach(([x, z, dx, dz]) => haloPos.push(x + dx * 2.5, 6.12, z + dz * 2.5));
  const haloGeo = new THREE.BufferGeometry(); haloGeo.setAttribute('position', new THREE.Float32BufferAttribute(haloPos, 3));
  const haloM = new THREE.PointsMaterial({ map: glowTex(), color: 0xffcf90, size: 3.0, sizeAttenuation: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: .8 });
  const halo = new THREE.Points(haloGeo, haloM); halo.frustumCulled = false; halo.renderOrder = 4; g.add(halo);

  // Gullys (Rost-Textur)
  if (gullyG.i.length) { const gm = new THREE.MeshStandardMaterial({ map: gullyTex(), roughness: .5, metalness: .5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); const gl = new THREE.Mesh(gullyG.build(false), gm); gl.receiveShadow = true; g.add(gl); }
  // Pfuetzen und Schachtdeckel (spiegelnd)
  { const pg = new THREE.CircleGeometry(1, 20); pg.rotateX(-Math.PI / 2);
    const pm = new THREE.MeshStandardMaterial({ color: 0x0c1220, roughness: .13, metalness: .1, transparent: true, opacity: .88, envMapIntensity: 1.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const pI = puddleM.filter(q => q[0] === 'p').map(q => mat4(q[1], Y_ROAD + .012, q[2], q[5], q[3], 1, q[4]));
    if (pI.length) { const pms = instMesh(pg, pm, pI, null, { receive: false }); pms.renderOrder = 1; g.add(pms); }
    const mg = new THREE.CircleGeometry(.62, 24); mg.rotateX(-Math.PI / 2); const mm = new THREE.MeshStandardMaterial({ map: manholeTex(), roughness: .5, metalness: .6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const mI = puddleM.filter(q => q[0] === 'm').map(q => mat4(q[1], Y_ROAD + .008, q[2], 0)); if (mI.length) g.add(instMesh(mg, mm, mI, null, { receive: true })); }

  // Ampeln, Poller, Schilder
  const post = new GB(), heads = [], bolG = [];
  const lampDiscs = [], discCols = [];
  net.junctions.forEach((j, ji) => j.arms.forEach(([dx, dz], ai) => {
    const rx = dz, rz = -dx, px = j.x + dx * 7.6 + rx * 5.0, pz = j.z + dz * 7.6 + rz * 5.0;
    if (blockedAt(px, pz, 1)) return;
    const cyl = new THREE.CylinderGeometry(.07, .09, 3.7, 8); post.geo(cyl, mat4(px, Y_SIDE + 1.85, pz), [.2, .22, .25]); cyl.dispose();
    const hb = new THREE.BoxGeometry(.42, 1.12, .34); const ry = Math.atan2(dx, dz); post.geo(hb, mat4(px - rx * .2, Y_SIDE + 3.5, pz - rz * .2, ry), [.08, .09, .1]); hb.dispose();
    const vis = new THREE.BoxGeometry(.5, .05, .22); post.geo(vis, mat4(px - rx * .2 + dx * .2, Y_SIDE + 4.1, pz - rz * .2 + dz * .2, ry), [.08, .09, .1]); vis.dispose();
    const axis = dx ? 0 : 1; for (let q = 0; q < 3; q++) lampDiscs.push({ m: mat4(px - rx * .2 + dx * .175, Y_SIDE + 3.82 - q * .34, pz - rz * .2 + dz * .175, ry), ji: ji * 7 % 11, axis, q });
    // Poller an den Ecken des Zebrastreifens
    for (const sgn of [-1, 1]) { const qx = j.x + dx * 5.7 + (dz ? 1 : 0) * sgn * (SW - .6) , qz = j.z + dz * 5.7 + (dx ? 1 : 0) * sgn * (SW - .6); if (!blockedAt(qx, qz, .6)) bolG.push(mat4(qx, Y_SIDE, qz, 0)); }
  }));
  // Verkehrsschilder (Tempo 30, Parken, Einbahn) am Strassenrand
  {
    const sg2 = new GB(), pg = new THREE.CylinderGeometry(.045, .045, 2.7, 6); setUV(pg, .99, .01);
    segs.forEach(s => { const { o, c, a, b } = s; if (b - a < 40) return; const cnt = Math.floor((b - a) / 70) + 1;
      for (let k = 0; k < cnt; k++) { const u = a + 14 + R() * (b - a - 28), sg = R() < .5 ? -1 : 1; if (blocks(s, sg * 5, 9).some(([p, q]) => u > p && u < q)) continue; const [wx, wz] = world(o, u, c + sg * (SW - .4)); if (blockedAt(wx, wz, 1)) continue;
        const kind = (hash(wx + ':' + wz) % 3) | 0, ry = o === 'h' ? (sg > 0 ? Math.PI : 0) + (R() < .5 ? 0 : Math.PI) : (sg > 0 ? -Math.PI / 2 : Math.PI / 2) + (R() < .5 ? 0 : Math.PI);
        const kinds = [0, 2, 3], ki = kinds[kind];
        sg2.geo(pg, mat4(wx, Y_SIDE + 1.35, wz), [.45, .47, .5]);
        const pl = new THREE.PlaneGeometry(.9, .9); const uv = pl.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * .25 * .94 + ki * .25 + .015, uv.getY(i) * .94 + .03);
        sg2.geo(pl, mat4(wx, Y_SIDE + 2.45, wz, ry), [1, 1, 1]); const pb = pl.clone(); setUV(pb, .99, .01); sg2.geo(pb, mat4(wx, Y_SIDE + 2.45, wz, ry + Math.PI), [.55, .57, .6]); pl.dispose();
      } });
    if (sg2.i.length) { const sm = new THREE.Mesh(sg2.build(true), new THREE.MeshStandardMaterial({ map: signTex(), vertexColors: true, roughness: .5, metalness: .25 })); sm.castShadow = true; g.add(sm); }
  }
  if (post.i.length) { const pm = new THREE.Mesh(post.build(true), new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: .5, metalness: .4 })); pm.castShadow = true; g.add(pm); }
  const upd = [];
  if (lampDiscs.length) {
    const dg = new THREE.CircleGeometry(.14, 12), dm = new THREE.MeshBasicMaterial({ color: 0xffffff }), mesh = instMesh(dg, dm, lampDiscs.map(d => d.m), lampDiscs.map(() => new Col(0, 0, 0)), { receive: false }); g.add(mesh);
    const cols = [new Col(4, .25, .2), new Col(4, 2.6, .2), new Col(.3, 4, .7)], off = new Col(.05, .05, .05); let last = -1;
    upd.push(t => { const ph = Math.floor(t * 4); if (ph === last) return; last = ph; lampDiscs.forEach((d, i) => { const T = (t + d.ji) % 12, ax = d.axis; let st; const a = ax ? (T + 6) % 12 : T; st = a < 5 ? 2 : a < 6 ? 1 : 0; /* 2 gruen, 1 gelb, 0 rot */ const on = d.q === 0 ? st === 0 : d.q === 1 ? st === 1 : st === 2; mesh.setColorAt(i, on ? cols[d.q] : off); }); mesh.instanceColor.needsUpdate = true; });
  }
  if (bolG.length) { const bg = new GB(), c1 = new THREE.CylinderGeometry(.13, .15, .85, 10); bg.geo(c1, mat4(0, .42, 0), [.3, .32, .36]); const rg = new THREE.CylinderGeometry(.155, .155, .07, 10); bg.geo(rg, mat4(0, .75, 0), [.85, .85, .9]); g.add(instMesh(bg.build(true), new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: .4, metalness: .6 }), bolG, null, { cast: true })); const led = new THREE.CylinderGeometry(.11, .11, .04, 10), lm2 = new THREE.MeshBasicMaterial({ color: new Col(3, 1.9, .5) }); g.add(instMesh(led, lm2, bolG.map(m => m.clone().multiply(new THREE.Matrix4().makeTranslation(0, .875, 0))), null, { receive: false })); WS.bollardMat = lm2; }
  // Laternen-Material laufend an die Tageszeit anpassen
  upd.push(() => { const L = SKY.lamp; lensM.emissiveIntensity = 3.4 * L; poolMt.opacity = .55 * L; coneMt.opacity = .07 * L; haloM.opacity = .6 * L; poolMesh.visible = coneMesh.visible = halo.visible = L > .02; if (WS.bollardMat) WS.bollardMat.color.setRGB(3 * L + .08, 1.9 * L + .08, .5 * L + .08); });
  net.lamps = lampPts; net.update = (t, dt) => upd.forEach(f => f(t, dt));
  net.tris = [asph, side, kerb, mark, zebra].reduce((a, q) => a + q.tris, 0);
  return net;
}

function setUV(geo, u, v) { const a = geo.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, u, v); }

function gullyTex() { return TEX.w_gully ||= (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#14161a'; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#4b5058'; g.fillRect(3, 3, 58, 58); g.fillStyle = '#0a0b0d'; for (let i = 0; i < 8; i++) g.fillRect(7 + i * 6.8, 7, 3.4, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })(); }
function manholeTex() { return TEX.w_manhole ||= (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#0c0d10'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#3d4249'; g.beginPath(); g.arc(64, 64, 62, 0, 6.3); g.fill(); g.strokeStyle = '#22262b'; g.lineWidth = 3;
  for (let r = 14; r < 60; r += 12) { g.beginPath(); g.arc(64, 64, r, 0, 6.3); g.stroke(); } for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(i * .5236) * 60, 64 + Math.sin(i * .5236) * 60); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })(); }
