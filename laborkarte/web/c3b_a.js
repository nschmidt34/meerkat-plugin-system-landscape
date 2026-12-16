/* Gebaeude Teil B (Hi-Res): Wolke (cloud), Rechenzentrum (cloudserver), Speichertuerme (disk). Bauhilfen: c3b_kit.js, Texturen: c3b_tex.js. */
import { THREE, SKY, std, rng } from './c3kit.js';
import { blockSet, metalSet, concreteSet, facadeSet, signSet, mkCanvas, toTex, drawGrille, cloudBump, grassSet, plasterSet } from './c3b_tex.js';
import { mergeGeos, batch, stdSet, glassMat, emis, cmat, commonMats, wallBox, facadeMat, pool, halos, smoke, points, lampPost, treeRound, conifer, bush, picketFence, stairs, signPlane } from './c3b_kit.js';

const hx = c => '#' + new THREE.Color(c).getHexString();
const TAU = Math.PI * 2;

/* Luefter-Rotor: Nabe + 7 verwundene Fluegel; Rueckgabe Group (dreht um y), liegt waagerecht */
function rotor(r, mat, n = 7) {
  const gs = [], hub = new THREE.CylinderGeometry(r * .2, r * .2, .18, 14); gs.push(hub);
  for (let i = 0; i < n; i++) { const b = new THREE.BoxGeometry(r * .78, .05, r * .26), a = i * TAU / n, m = new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * r * .55, 0, Math.sin(a) * r * .55), new THREE.Quaternion().setFromEuler(new THREE.Euler(.35, -a, 0)), new THREE.Vector3(1, 1, 1)); b.applyMatrix4(m); gs.push(b); }
  const g = new THREE.Group(); const me = new THREE.Mesh(mergeGeos(gs), mat); me.castShadow = true; g.add(me); return g;
}
/* Server-Fassade: Bandfenster mit LED-Zellen + Lueftungsgitter; wird als extra/extraE von facadeSet gerufen. fw,fh Weltmasse */
function serverExtra(col, seed, o = {}) {
  const strip = o.strip || [1.4, 3.4], grille = o.grille !== false, cells = o.cells || 2.2;
  return {
    extra(g, W, H, ppu) {
      const R = rng(seed + 1); g.fillStyle = '#0a101c'; g.fillRect(1.2 * ppu, strip[0] * ppu, W - 2.4 * ppu, (strip[1] - strip[0]) * ppu);
      g.strokeStyle = '#c3c8d2'; g.lineWidth = 4; g.strokeRect(1.2 * ppu, strip[0] * ppu, W - 2.4 * ppu, (strip[1] - strip[0]) * ppu);
      g.fillStyle = '#9aa3b2'; for (let x = 1.2; x < W / ppu - 1.2; x += cells) g.fillRect(x * ppu - 2, strip[0] * ppu, 4, (strip[1] - strip[0]) * ppu);
      if (grille) for (let x = 1.4; x < W / ppu - 3; x += 5) drawGrille(g, x * ppu, (H / ppu - 2.6) * ppu, 3.4 * ppu, 1.8 * ppu, 8, '#121722');
    },
    extraE(e, W, H, ppu) {
      const R = rng(seed); for (let x = 1.2; x < W / ppu - 1.2 - cells + .01; x += cells) { const k = R(); if (k < .22) continue; const cc = k < .5 ? col : k < .8 ? '#38bdf8' : '#e6f1ff'; e.fillStyle = cc; e.globalAlpha = .45 + R() * .45; e.fillRect((x + .08) * ppu, (strip[0] + .45) * ppu, (cells - .16) * ppu, (strip[1] - strip[0] - .9) * ppu); e.globalAlpha = 1; e.fillStyle = '#000'; for (let j = 0; j < 4; j++) e.fillRect((x + .08) * ppu, (strip[0] + .5 + j * ((strip[1] - strip[0] - .9) / 4)) * ppu, (cells - .16) * ppu, 2); }
      for (let i = 0; i < 70; i++) { e.fillStyle = R() < .3 ? '#fbbf24' : col; e.globalAlpha = .9; e.fillRect(R() * W, (strip[1] + .2 + R() * .3) * ppu, 5, 4); } e.globalAlpha = 1;
    },
  };
}

export const BUILD_A2 = {
  /* ---------------- Wolke ueber Saeule (cloud) ---------------- */
  cloud(ctx) {
    const c = ctx.col, B = batch(ctx), M = commonMats(ctx), hc = hx(c), r = rng(33);
    const conc = concreteSet('conc_a', { base: '#9aa0aa', seed: 71 }), Mc = stdSet(conc, { bumpScale: 1.2 }), Mtr = emis(ctx, c, 2.2);
    const darkM = metalSet('dark_panel', { kind: 'panel', base: '#2a3140', seed: 19, cols: 4, rows: 6 }), Mdk = stdSet(darkM, { metalness: .6, roughness: .45, bumpScale: 1 });
    // Plattform
    B.cy(Mc, 6.4, 6.6, .3, 0, 0, 0, { seg: 48, u: .15 }); B.cy(Mc, 5.6, 5.8, .25, 0, .3, 0, { seg: 48, u: .15 }); B.ring(Mtr, 5.9, .07, 0, .42, 0, { seg: 64, seg2: 5 }); B.ring(Mtr, 4.7, .05, 0, .56, 0, { seg: 64, seg2: 5 });
    // Saeule mit leuchtenden Datenbahnen
    const colTex = cmat('cfCol' + hc, () => { const w = 256, h = 512, Mm = mkCanvas(w, h), Ee = mkCanvas(w, h), g = Mm.getContext('2d'), e = Ee.getContext('2d'), R = rng(9); g.fillStyle = '#272e3c'; g.fillRect(0, 0, w, h); e.fillStyle = '#000'; e.fillRect(0, 0, w, h);
      for (let i = 0; i < 10; i++) { const x = (i + .5) * w / 10; g.fillStyle = '#10151f'; g.fillRect(x - 5, 0, 10, h); let y = R() * 40; while (y < h) { const l = 20 + R() * 70; e.fillStyle = hc; e.globalAlpha = .55 + R() * .45; e.fillRect(x - 2.5, y, 5, l); e.globalAlpha = 1; y += l + 14 + R() * 50; } }
      for (let y = 0; y < h; y += 64) { g.fillStyle = '#566178'; g.fillRect(0, y, w, 3); } return { map: toTex(Mm), emissive: toTex(Ee) }; });
    const Mcol = new THREE.MeshStandardMaterial({ map: colTex.map, emissiveMap: colTex.emissive, emissive: 0xffffff, emissiveIntensity: 1.2, metalness: .5, roughness: .5 }); ctx.lights.push({ m: Mcol, base: 1.2 });
    B.cy(Mdk, 2.4, 2.7, .6, 0, .5, 0, { seg: 32, u: .2 }); B.cy(Mcol, 1.1, 1.5, 8.2, 0, 1.1, 0, { seg: 32 }); B.cy(Mdk, 1.9, 1.5, .5, 0, 9.3, 0, { seg: 32, u: .2 }); B.ring(Mtr, 1.9, .06, 0, 9.55, 0, { seg: 40, seg2: 5 });
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6; B.bx(Mdk, .35, 2.3, .6, Math.cos(a) * 1.55, 1.1, Math.sin(a) * 1.55, { r: .05, ry: -a }); }
    // Tor (neonorange) vor der Saeule
    B.add(new THREE.TorusGeometry(4.6, .3, 10, 48, Math.PI), Mtr, 0, .5, 7, {}); B.add(new THREE.TorusGeometry(3.9, .1, 6, 48, Math.PI), M.steel, 0, .5, 7, {});
    for (const s of [-1, 1]) { B.cy(Mc, .55, .6, 1.0, s * 4.25, .3, 7, { seg: 16 }); B.cy(Mdk, .5, .5, .2, s * 4.25, 1.3, 7, { seg: 16 }); }
    // Beleuchtete Wege
    for (const s of [-1, 1]) B.bx(Mtr, .1, .03, 3.0, s * 1.4, .34, 3.6, { nocast: true }); 
    // Wolke
    const CB = batch(ctx), Mcl = new THREE.MeshStandardMaterial({ color: 0xfff3dc, roughness: 1, metalness: 0, bumpMap: cloudBump().bump, bumpScale: 3, emissive: new THREE.Color(0xffd9b0), emissiveIntensity: .16, vertexColors: true }); ctx.lights.push({ m: Mcl, base: .16 });
    const lumps = [[0, 0, 0, 3.4], [-3.4, -.8, .4, 2.6], [3.7, -.7, -.3, 2.8], [-1.3, 1.6, 1, 2.4], [1.8, 1.4, -1, 2.6], [-5.2, -1.4, -.5, 1.8], [5.5, -1.4, .3, 1.9], [0, -1.3, 1.8, 2.2], [0, -1.1, -2, 2.3], [-2.8, .2, -1.8, 2.0], [2.7, .3, 2.0, 2.0], [-.4, 2.5, -.2, 1.9]];
    for (const [x, y, z, rad] of lumps) { const low = Math.max(0, Math.min(1, (1.2 - y) / 3)), col = new THREE.Color(0xffffff).lerp(new THREE.Color(0xffc08a), low * .6); CB.add(new THREE.SphereGeometry(rad, 18, 12), Mcl, x, y, z, { col }); }
    for (let i = 0; i < 26; i++) { const a = r() * TAU, d = 2.5 + r() * 3.2, rad = .7 + r() * 1.1, y = -.9 + r() * 2.4 - d * .1; CB.add(new THREE.SphereGeometry(rad, 12, 9), Mcl, Math.cos(a) * d, y, Math.sin(a) * d * .75, { col: new THREE.Color(0xffffff).lerp(new THREE.Color(0xffc08a), Math.max(0, -y) * .15) }); }
    const cloudG = new THREE.Group(); cloudG.position.y = 12.5; ctx.g.add(cloudG);
    B.flush(); CB.flush().forEach(m => cloudG.add(m));
    // Wolkenglanz-Halo + Datenstrom
    const halo = points(ctx, 3, { cy: 12.5, rad: 14 }), stream = points(ctx, 36, { cy: 6, rad: 10 }), sr = rng(4), sph = Array.from({ length: 36 }, () => [sr(), sr() * TAU, .15 + sr() * .9, sr() < .5 ? 1 : -1]);
    const hal = [[3, 1.8, 7, 2.2, 0xffd9a0, .6], [-3, 1.8, 7, 2.2, 0xffd9a0, .6]]; lampPost(B, M, 5.4, 4.8, 3, hal); lampPost(B, M, -5.4, 4.8, 3, hal);
    // Rundherum Bepflanzung
    const PB = batch(ctx); for (const [x, z, s] of [[-7.8, -3, 1.1], [7.8, -3.5, 1.2], [-7.4, 4.8, .9]]) treeRound(PB, M, x, z, s, 2 + (z * 3 | 0)); for (let i = 0; i < 10; i++) { const a = Math.PI * (.15 + i * .09); bush(PB, M, Math.cos(a) * 6.9, Math.sin(a) * 6.9 - 1, .9, i + 3, 0x3a7a46); } PB.flush();
    // Kleine Wolkenbegleiter, kreisen
    const mini = [0, 1, 2].map(i => { const m = new THREE.Mesh(new THREE.SphereGeometry(.9 - i * .15, 14, 10), Mcl.clone()); m.material.vertexColors = false; ctx.lights.push({ m: m.material, base: .4 }); ctx.g.add(m); return m; });
    ctx.anims.push((t, dt, rt) => {
      cloudG.position.y = 12.5 + Math.sin(t * .9) * .6; cloudG.rotation.y = Math.sin(t * .15) * .25; const on = Math.min(1, rt.level), lamp = .2 + .8 * SKY.lamp;
      halo.set(0, 0, 11.2 + Math.sin(t * .9) * .6, 0, 15, c, .22 * on * lamp); halo.set(1, 0, 8.6, 0, 6, 0xffd9a0, .18 * on * lamp); halo.set(2, 0, 1.0, 0, 11, c, .15 * on * lamp); halo.touch();
      for (let i = 0; i < 36; i++) { const [p, a, sp, dir] = sph[i], k = (t * sp * .22 * dir + p + 10) % 1, y = 1.3 + k * 9.6, rr2 = 1.35 - k * .25; stream.set(i, Math.cos(a) * rr2, y, Math.sin(a) * rr2, .22, i % 4 ? c : 0xffffff, Math.sin(k * Math.PI) * .95 * on); } stream.touch();
      mini.forEach((m, i) => { const a = t * (.5 + i * .12) + i * 2.1, R = 6.8 + i * .6; m.position.set(Math.cos(a) * R, 12.5 + Math.sin(a * 1.3 + i) * 1.2 + i * .5, Math.sin(a) * R * .8); });
    });
    halos(ctx, hal, .9);
    ctx.w = 12; ctx.d = 12; ctx.h = 18;
  },

  /* ---------------- Rechenzentrum (vm, "cloudserver") ---------------- */
  cloudserver(ctx) {
    const c = ctx.col, B = batch(ctx), M = commonMats(ctx), hc = hx(c);
    const conc = concreteSet('conc_dc', { base: '#8d939d', seed: 81, cols: 6, rows: 3 }), Mc = stdSet(conc, { bumpScale: 1.2 }), Mtr = emis(ctx, c, 2.0), Mfan = std(0x9aa3b2, { roughness: .4, metalness: .85 });
    const roofM = metalSet('roof_tar', { kind: 'brushed', base: '#3a3f4a', seed: 31 }), Mroof = stdSet(roofM, { roughness: .9, bumpScale: .5 });
    B.bx(Mc, 40, .2, 23, 0, 0, 1.5, { r: .08, ppu: .1 });
    const dcF = (key, fw, fh, seed, o = {}) => { const ex = serverExtra(hc, seed, o); return facadeMat(ctx, facadeSet(key + hc, { wall: conc, wallTile: 8, fw, fh, cols: 1, rows: 1, skip: () => true, lit: 0, seed, extra: ex.extra, extraE: ex.extraE, ppu: 30 }), { k: 1.3, bs: 1.5 }); };
    // Unterbau und Oberbau
    wallBox(ctx, [dcF('dR', 16, 8, 1, { strip: [2.2, 4.4], cells: 2 }), dcF('dL', 16, 8, 2, { strip: [2.2, 4.4], cells: 2 }), dcF('dF', 34, 8, 3, { strip: [1.5, 3.6] }), dcF('dB', 34, 8, 4, { strip: [1.5, 3.6], grille: false })], 34, 8, 16, 0, .2, 0, .2);
    wallBox(ctx, [dcF('uR', 12, 7, 5, { strip: [1.6, 3.4], grille: false }), dcF('uL', 12, 7, 6, { strip: [1.6, 3.4], grille: false }), dcF('uF', 26, 7, 7, { strip: [1.4, 3.2], grille: false }), dcF('uB', 26, 7, 8, { strip: [1.4, 3.2], grille: false })], 26, 7, 12, -2, 8.2, 0, .18);
    B.bx(Mtr, 34.4, .22, 16.4, 0, 7.95, 0, { nocast: true }); B.bx(Mtr, 26.3, .2, 12.3, -2, 14.9, 0, { nocast: true });
    B.bx(Mc, 34.6, .5, 16.6, 0, 8.2 - .05, 0, { r: .06, ppu: .1 }); B.bx(Mc, 26.5, .5, 12.5, -2, 15.2, 0, { r: .06, ppu: .1 });
    B.bx(Mroof, 33.6, .12, 15.6, 0, 8.7, 0, { ppu: .1 });
    for (const s of [-1, 1]) B.bx(Mc, 26.5, .45, .3, -2, 15.75, s * 6.1, { ppu: .15 }), B.bx(Mc, .3, .45, 12.5, -2 + s * 13.1, 15.75, 0, { ppu: .15 });
    // Dachanlagen (Oberbau): Luefter
    const rots = [];
    for (const x of [-9, -2, 5]) { B.bx(M.iron, 5.2, 1.2, 5.2, x, 15.7, -1, { r: .1 }); B.ring(Mfan, 2.2, .1, x, 16.95, -1, { seg: 28, seg2: 6 }); B.cy(Mfan, 2.0, 2.0, .06, x, 16.9, -1, { seg: 28, open: true }); for (let i = -3; i <= 3; i++) B.bx(M.iron, 4, .04, .06, x, 16.85, -1 + i * .55); const rt0 = rotor(1.9, Mfan); rt0.position.set(x, 16.75, -1); ctx.g.add(rt0); rots.push(rt0); }
    // Kuehltuerme, Rohre
    for (const [x, z] of [[8.6, 3.6], [8.6, -3.6]]) { B.cy(Mc, 1.8, 1.8, 2.2, x, 15.7, z, { seg: 24, u: .15 }); B.ring(M.steel, 1.82, .08, x, 17.9, z, { seg: 24, seg2: 5 }); const r2 = rotor(1.5, Mfan, 9); r2.position.set(x, 17.8, z); ctx.g.add(r2); rots.push(r2); }
    for (const z of [-4, 4]) B.cy(M.steel, .22, .22, 14, -9, 15.9, z, { seg: 10, rz: Math.PI / 2 });
    B.cy(M.steel, .3, .3, 7, 6.5, 15.6, 0, { seg: 12, rx: Math.PI / 2 }); B.bx(M.iron, 5, .25, .7, -3, 15.7, 4.8, { r: .03 });
    // Antennenmast
    B.cy(M.steel, .1, .18, 6.5, -12.4, 15.7, 4.8, { seg: 8 }); for (let i = 0; i < 4; i++) B.bx(M.steel, 1.3 - i * .25, .06, .06, -12.4, 17.0 + i * 1.25, 4.8, { ry: i * .5 }); const red = emis(ctx, 0xff3b3b, 3); B.sp(red, .22, -12.4, 22.4, 4.8, { seg: 10 });
    B.cy(M.steel, .05, .05, .8, -11, 15.7, 5.2, { seg: 5, rz: .4 }); B.sp(M.steel, .9, -10.4, 17.2, 5.0, { seg: 14, tl: Math.PI / 2, rx: -2.1, ry: .4 });
    // Eingangsfoyer (Glas)
    const Mgl = glassMat(0x9fd0ff, .22), Mfr = M.iron;
    B.bx(Mc, 9, .3, 3.4, 9, 3.55, 9.6, { r: .06, ppu: .15 }); B.bx(Mtr, 8.9, .07, 3.3, 9, 3.5, 9.6, { nocast: true });
    for (let i = 0; i <= 6; i++) B.bx(Mfr, .12, 3.4, .12, 5.8 + i * 1.07, .2, 11.2, { r: .02 });
    B.bx(Mfr, 6.5, .12, .12, 9, .2, 11.2); B.bx(Mfr, 6.5, .12, .12, 9, 3.5, 11.2);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(6.4, 3.3, .06), Mgl); glass.position.set(9, 1.9, 11.2); ctx.g.add(glass);
    const lobbyL = emis(ctx, 0xcfe6ff, 1.0); B.bx(lobbyL, 6.3, 3.2, .08, 9, .25, 10.2, { nocast: true });
    for (const x of [6.2, 11.8]) B.cy(Mc, .3, .32, 3.4, x, .2, 11.4, { seg: 14 });
    pool(ctx, 9, 14, 8, 4, 0xcfe6ff, .5, .26);
    const sg = signSet('sign_dc' + hc, 'DATA CENTER', hc, { w: 1024, h: 200, font: '800 120px system-ui,Arial,sans-serif' }); signPlane(ctx, sg, 9, 1.75, 9, 5.9, 8.25, 0, 1.5);
    // Generatoren (rechts) und Transformatoren (links)
    for (let i = 0; i < 3; i++) { const z = -4 + i * 4.2; B.bx(Mc, 5.2, 2.6, 2.4, 20, .2, z, { r: .08, ppu: .2 }); for (let j = 0; j < 8; j++) B.bx(M.iron, .06, 2.0, .04, 17.6 + .0, .5, z - 1.0 + j * .28 + .0, {}); B.cy(M.iron, .22, .22, 1.6, 21.5, 2.8, z + .6, { seg: 8 }); B.bx(emis(ctx, 0xfbbf24, 2), .4, .1, .06, 17.45, 2.2, z, { nocast: true }); }
    B.cy(Mfan, .9, .9, 5.5, 22.4, .5, 7, { seg: 16, rx: Math.PI / 2 }); B.bx(M.iron, .3, .5, .3, 22.4, .2, 4.6); 
    picketFence(B, M, 17.6, -7, 17.6, 9); for (const [x0, z0, x1, z1] of [[17.6, 9, 23.6, 9], [23.6, 9, 23.6, -7], [23.6, -7, 17.6, -7]]) picketFence(B, M, x0, z0, x1, z1, 1.6, .5);
    for (const z of [-2, -6.5]) { B.bx(M.iron, 2.4, 2.2, 3.2, -20.2, .2, z, { r: .06 }); for (let j = 0; j < 6; j++) B.bx(M.iron, .1, 1.8, 3.0, -21.6, .3, z - 1.2 + j * .5 + 0, { }); for (let k = 0; k < 3; k++) { B.cy(Mc, .12, .2, .9, -20.2 + (k - 1) * .75, 2.4, z, { seg: 8 }); B.cone(Mc, .2, .5, -20.2 + (k - 1) * .75, 3.3, z, { seg: 8 }); } B.bx(Mtr, .15, .15, .15, -19.0, 2.2, z + 1.7, { nocast: true }); }
    picketFence(B, M, -22.6, 1.5, -22.6, -9, 1.6, .5); picketFence(B, M, -22.6, -9, -17.8, -9, 1.6, .5); picketFence(B, M, -17.8, -9, -17.8, 1.5, 1.6, .5); picketFence(B, M, -22.6, 1.5, -17.8, 1.5, 1.6, .5);
    // Laternen, Hecken
    const hal = []; for (const x of [-14, -4, 4, 14]) lampPost(B, M, x, 11.0, 3.6, hal);
    for (const x of [-13, -9, -5, 3]) bush(B, M, x, 9.2, 1.4, x + 30 | 0, 0x3a7a46);
    B.flush();
    // blinkende Status-LEDs (eigene Takte)
    const blink = [0, 1, 2].map(i => { const m = new THREE.MeshStandardMaterial({ color: 0x07090f, emissive: [c, 0x34d399, 0xfbbf24][i], emissiveIntensity: 2 }); const bb = batch(ctx); for (let k = 0; k < 10; k++) bb.bx(m, .35, .22, .1, -16 + k * 3.2 + i * .9, 6.2 + i * .0, 8.06 + .0, { nocast: true }); bb.flush(); return m; });
    ctx.anims.push((t, dt, rt) => { rots.forEach((f, i) => f.rotation.y += dt * (rt.level > .5 ? 6 - i * .5 : .4)); blink.forEach((m, i) => { m.emissiveIntensity = (rt.level > .3 ? (Math.sin(t * (3 + i * 1.7) + i) > .1 ? 2.2 : .15) : .1) * Math.min(1, rt.level + .2); }); red.emissiveIntensity = (Math.sin(t * 2.2) > .2 ? 3.2 : .3) * Math.min(1, rt.level + .3); });
    halos(ctx, hal.concat([[9, 4.4, 12, 7, 0xcfe6ff, .45]]), .9);
    ctx.w = 34; ctx.d = 16; ctx.h = 18;
  },

  /* ---------------- Speichertuerme ("disk") ---------------- */
  disk(ctx) {
    const c = ctx.col, B = batch(ctx), M = commonMats(ctx), hc = hx(c);
    const conc = concreteSet('conc_dk', { base: '#8a8f99', seed: 91 }), Mc = stdSet(conc, { bumpScale: 1.2 }), Mtr = emis(ctx, c, 2.0);
    const steelS = metalSet('steel_tower', { kind: 'panel', base: '#6e7788', seed: 5, cols: 6, rows: 6 });
    // Laufwerks-Turmhaut: dunkles Metall, Schachtreihen mit LED
    const tex = cmat('diskTex' + hc, () => { const w = 512, h = 512, Mm = mkCanvas(w, h), Ee = mkCanvas(w, h), g = Mm.getContext('2d'), e = Ee.getContext('2d'), R = rng(7); g.fillStyle = '#2b3140'; g.fillRect(0, 0, w, h); e.fillStyle = '#000'; e.fillRect(0, 0, w, h);
      const rows = 16, rh = h / rows; for (let i = 0; i < rows; i++) { const y = i * rh; g.fillStyle = '#171b26'; g.fillRect(8, y + 6, w - 16, rh - 12); g.fillStyle = '#3a4152'; g.fillRect(8, y + 6, w - 16, 3);
        for (let j = 0; j < 10; j++) { const x = 20 + j * 48; g.fillStyle = '#242a38'; g.fillRect(x, y + 12, 40, rh - 24); const k = R(); e.fillStyle = k < .15 ? '#fbbf24' : k < .3 ? hc : '#34d399'; e.globalAlpha = .6 + R() * .4; e.fillRect(x + 4, y + 16, 6, 5); e.globalAlpha = 1; } }
      return { map: toTex(Mm), emissive: toTex(Ee) }; });
    const Mtw = new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.emissive, emissive: 0xffffff, emissiveIntensity: 1.2, metalness: .55, roughness: .45 }); ctx.lights.push({ m: Mtw, base: 1.2 });
    B.bx(Mc, 21, .2, 17, 0, 0, 1, { r: .08, ppu: .1 });
    // Tresorgebaeude vorn
    const ex = serverExtra(hc, 12, { strip: [1.0, 2.0], cells: 1.8, grille: false });
    const F = (key, fw, seed) => facadeMat(ctx, facadeSet(key + hc, { wall: conc, wallTile: 8, fw, fh: 3.6, cols: 1, rows: 1, skip: () => true, lit: 0, seed, extra: ex.extra, extraE: ex.extraE, ppu: 36 }), { k: 1.3, bs: 1.2 });
    wallBox(ctx, [F('kR', 8, 1), F('kL', 8, 2), F('kF', 18, 3), F('kB', 18, 4)], 18, 3.6, 8, 0, .2, 3.6, .15);
    B.bx(Mc, 18.5, .45, 8.5, 0, 3.8, 3.6, { r: .06, ppu: .1 }); B.bx(Mtr, 18.3, .08, 8.3, 0, 3.75, 3.6, { nocast: true });
    // Tresortuer (Rundluke) vorn
    const vz = 7.7, vy = 1.95;
    B.cy(M.iron, 1.55, 1.55, .3, 0, vy - .15, vz - .1, { seg: 32, rx: Math.PI / 2 }); B.cy(M.steel, 1.3, 1.3, .22, 0, vy - .1, vz + .12, { seg: 32, rx: Math.PI / 2 }); B.ring(Mtr, 1.3, .07, 0, vy, vz + .26, { seg: 40, seg2: 5, rx: 0 });
    for (let i = 0; i < 8; i++) B.bx(M.steel, 1.2, .1, .1, 0, vy, vz + .3, { rz: i * Math.PI / 8 });
    B.cy(M.steel, .28, .28, .2, 0, vy - .1, vz + .3, { seg: 16, rx: Math.PI / 2 });
    const sg = signSet('sign_disk' + hc, 'BACKUP', hc, { w: 768, h: 190, font: '800 120px system-ui,Arial,sans-serif' }); signPlane(ctx, sg, 5.2, 1.3, 0, 4.1 + .1, 7.65 + .15, 0, 1.5);
    // Rohre / Kuehler
    for (const x of [-7.5, 7.5]) { B.bx(M.iron, 3.0, 1.0, 2.2, x, 4.25, 3.6, { r: .05 }); for (let i = 0; i < 6; i++) B.bx(M.steel, .08, .8, 2.0, x - 1.2 + i * .48, 4.3, 3.6); const fr = rotor(.9, M.steel); fr.position.set(x, 5.3, 3.6); ctx.g.add(fr); ctx.anims.push((t, dt, rt) => fr.rotation.y += dt * (rt.level > .5 ? 6 : .3)); }
    // Tuerme
    const spin = [], hal = [];
    const towers = [[-5.5, 11, 2.6], [0, 12.4, 2.7], [5.5, 11, 2.6]];
    const glassD = glassMat(0xbfe0ff, .22), Mpl = std(0xdfe6f2, { roughness: .12, metalness: 1 });
    for (const [x, H, R] of towers) {
      const z = -4;
      B.cy(Mc, R + .35, R + .5, .6, x, .2, z, { seg: 36, u: .15 }); B.cy(Mtw, R, R, H - 1.4, x, .8, z, { seg: 36, u: 1 / (TAU * R) * 3, v: 1 / (H - 1.4) * 2 });
      for (const k of [.22, .5, .78]) B.ring(Mtr, R + .02, .09, x, .8 + (H - 1.4) * k, z, { seg: 40, seg2: 5 });
      B.cy(Mc, R + .25, R + .25, .35, x, H - .6, z, { seg: 36, u: .15 }); B.ring(Mtr, R + .26, .07, x, H - .4, z, { seg: 40, seg2: 5 });
      const gdome = new THREE.Mesh(new THREE.SphereGeometry(R * .95, 28, 12, 0, TAU, 0, Math.PI / 2), glassD); gdome.position.set(x, H - .25, z); ctx.g.add(gdome);
      B.cy(M.iron, R * .95, R * .95, .25, x, H - .25, z, { seg: 28 });
      const plat = new THREE.Group(); plat.position.set(x, H + .0, z); ctx.g.add(plat);
      for (let i = 0; i < 3; i++) { const d = new THREE.Mesh(new THREE.CylinderGeometry(R * .72, R * .72, .06, 40), Mpl); d.position.y = .1 + i * .28; plat.add(d); const hub = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .12, 14), M.iron); hub.position.y = d.position.y; plat.add(hub); }
      const arm = new THREE.Group(); arm.position.set(R * .8, .12, R * .5); const ab = new THREE.Mesh(new THREE.BoxGeometry(R * 1.3, .06, .14), M.iron); ab.position.x = -R * .65; arm.add(ab); ctx.g.add(arm); arm.position.add(new THREE.Vector3(x, H, z));
      spin.push([plat, arm]); hal.push([x, H + .3, z, 5, c, .5]);
    }
    // Verbindungsbruecken (Rohre) und Zaun/Lampen
    for (const y of [5.5, 8.5]) { B.cy(M.steel, .2, .2, 11, 0, y, -4 - 2.6 + 0, { seg: 10, rz: Math.PI / 2 }); }
    for (const [x, z] of [[-8.5, 8.5], [8.5, 8.5], [-9.4, -3], [9.4, -3]]) lampPost(B, M, x, z, 3.2, hal);
    picketFence(B, M, -10, 9.4, -4, 9.4, 1.2, .45); picketFence(B, M, 4, 9.4, 10, 9.4, 1.2, .45); picketFence(B, M, -10, 9.4, -10, -7.4, 1.2, .45); picketFence(B, M, 10, 9.4, 10, -7.4, 1.2, .45); picketFence(B, M, -10, -7.4, 10, -7.4, 1.2, .45);
    for (const x of [-8, 8]) bush(B, M, x, 9.8, 1.3, x + 50 | 0, 0x3a6a4a);
    B.flush();
    ctx.anims.push((t, dt, rt) => { const on = rt.level > .5; spin.forEach(([p, a], i) => { p.rotation.y += dt * (on ? 4 + i * .6 : .3); a.rotation.y = Math.sin(t * (.8 + i * .3)) * .35 + (on ? 0 : -.5); }); });
    halos(ctx, hal, .9); pool(ctx, 0, 11.2, 6, 3.5, 0xffcf8a, .35, .26);
    ctx.w = 18; ctx.d = 14; ctx.h = 14;
  },
};
