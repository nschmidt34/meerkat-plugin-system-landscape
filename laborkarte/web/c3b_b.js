/* Gebaeude Teil B (Hi-Res): Postamt (mail), Bibliothek (git), Haus (house), Standard (generic). Bauhilfen: c3b_kit.js, Texturen: c3b_tex.js. */
import { THREE, SKY, std, rng, Q } from './c3kit.js';
import { blockSet, tileSet, plasterSet, woodSet, grassSet, metalSet, facadeSet, signSet, mkCanvas, toTex, drawGrille, concreteSet } from './c3b_tex.js';
import { batch, stdSet, glassMat, emis, cmat, commonMats, wallBox, facadeMat, pool, halos, smoke, points, lampPost, treeRound, conifer, bush, flowers, picketFence, stairs, signPlane } from './c3b_kit.js';

const hx = c => '#' + new THREE.Color(c).getHexString();
const shade = (c, k) => hx(new THREE.Color(c).multiplyScalar(k));
const G = (g, ...a) => g;

/* Uhr-Zifferblatt */
function clockTex() {
  return cmat('clockTex', () => { const c = mkCanvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#f2ecd8'; g.beginPath(); g.arc(128, 128, 122, 0, 7); g.fill(); g.strokeStyle = '#5a4b2a'; g.lineWidth = 9; g.stroke(); g.fillStyle = '#2a2418';
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.save(); g.translate(128, 128); g.rotate(a); g.fillRect(-4, -110, 8, i % 3 ? 14 : 24); g.restore(); }
    g.lineCap = 'round'; g.lineWidth = 9; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 - 30, 128 - 36); g.stroke(); g.lineWidth = 6; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + 6, 128 - 80); g.stroke(); return toTex(c, true, false); });
}
/* Briefumschlag (Luftpost) */
function envelopeTex() {
  return cmat('envTex', () => { const w = 512, h = 340, c = mkCanvas(w, h), g = c.getContext('2d'); g.fillStyle = '#f4efe3'; g.fillRect(0, 0, w, h);
    const bw = 22; for (let i = 0; i < w; i += bw * 2) { g.fillStyle = '#d33a3a'; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + bw, 0); g.lineTo(i + bw - 14, 14); g.lineTo(i - 14, 14); g.fill(); g.fillStyle = '#2f5fd0'; g.beginPath(); g.moveTo(i + bw, 0); g.lineTo(i + bw * 2, 0); g.lineTo(i + bw * 2 - 14, 14); g.lineTo(i + bw - 14, 14); g.fill(); g.fillStyle = '#d33a3a'; g.fillRect(i, h - 14, bw, 14); g.fillStyle = '#2f5fd0'; g.fillRect(i + bw, h - 14, bw, 14); }
    g.strokeStyle = 'rgba(80,70,50,.55)'; g.lineWidth = 3; g.beginPath(); g.moveTo(14, 16); g.lineTo(w / 2, h * .52); g.lineTo(w - 14, 16); g.stroke(); g.fillStyle = '#ddd'; g.strokeStyle = '#a33'; g.lineWidth = 5; g.fillRect(w - 110, h - 140, 80, 96); g.strokeRect(w - 110, h - 140, 80, 96);
    g.fillStyle = '#555'; for (let i = 0; i < 3; i++) g.fillRect(60, h - 120 + i * 26, 200 - i * 30, 8); return toTex(c, true, false); });
}
/* Holztuer mit Rundbogen und beleuchteten Glasfeldern; Rueckgabe { map, emissive } */
export function doorTex(key, wood) {
  return cmat(key, () => { const w = 256, h = 400, M = mkCanvas(w, h), E = mkCanvas(w, h), g = M.getContext('2d'), e = E.getContext('2d');
    const path = (gg, ins) => { gg.beginPath(); gg.moveTo(ins, h); gg.lineTo(ins, w / 2); gg.arc(w / 2, w / 2, w / 2 - ins, Math.PI, 0); gg.lineTo(w - ins, h); gg.closePath(); };
    g.clearRect(0, 0, w, h); path(g, 0); g.fillStyle = wood; g.fill(); path(g, 18); g.fillStyle = shade(wood, .7); g.fill();
    e.fillStyle = '#000'; e.fillRect(0, 0, w, h);
    const panes = [[40, 50, 82, 90], [134, 50, 82, 90], [40, 160, 82, 90], [134, 160, 82, 90]];
    for (const [x, y, ww, hh] of panes) { g.fillStyle = '#243046'; g.fillRect(x, y, ww, hh); const gr = e.createLinearGradient(0, y, 0, y + hh); gr.addColorStop(0, '#ffe4b0'); gr.addColorStop(1, '#ffb060'); e.fillStyle = gr; e.fillRect(x, y, ww, hh); g.fillStyle = wood; e.fillStyle = '#000'; for (const gg of [g, e]) { gg.fillRect(x + ww / 2 - 2, y, 4, hh); gg.fillRect(x, y + hh / 2 - 2, ww, 4); } }
    g.fillStyle = shade(wood, .55); g.fillRect(40, 280, 176, 100); g.fillStyle = '#c9a24a'; g.beginPath(); g.arc(210, 260, 8, 0, 7); g.fill();
    return { map: toTex(M, true, false), emissive: toTex(E, true, false) }; });
}

export const BUILD_B2 = {
  mail(ctx) {
    const c = ctx.col, B = batch(ctx), M = commonMats(ctx), hc = hx(c), W = 14, D = 9;
    const wallTop = 6.98, wallY = .68, wallH = wallTop - wallY;
    // ---- Materialien ----
    const bcol = new THREE.Color(0x7a3a2c).lerp(c, .16);
    const brick = blockSet('brick_' + hc, { w: 512, h: 512, rows: 24, bw: 64, gap: 3, pal: [shade(bcol, .9), shade(bcol, 1), shade(bcol, 1.12), shade(bcol, .78)], mortar: '#a79c90', vr: .16, seed: 11, rough: 215, jit: .12, round: 1 });
    const stoneS = blockSet('stone_warm', { w: 512, h: 512, rows: 6, bw: 170, gap: 5, pal: ['#d6cfbf', '#c9c1ae', '#ddd6c6', '#bfb7a3'], mortar: '#8d8678', seed: 21, jit: .2, round: 3 });
    const paveS = blockSet('pave_dark', { w: 512, h: 512, rows: 16, bw: 64, gap: 3, pal: ['#5a6070', '#656b7b', '#4e5464', '#6e7484'], mortar: '#2a2e38', seed: 31, jit: .25, round: 5, rough: 190 });
    const slate = tileSet('slate_' + hc, { pal: [shade(new THREE.Color(0x5d6a82).lerp(c, .05), 1), shade(new THREE.Color(0x52607a).lerp(c, .05), 1), shade(new THREE.Color(0x6a7790).lerp(c, .05), 1)], seed: 5, rows: 12, cols: 10 });
    const grass = grassSet('grass_a', { seed: 7 });
    const wood = woodSet('wood_dark', { base: '#5a3d26', n: 7, seed: 12 });
    const copper = metalSet('copper_green', { kind: 'panel', base: '#5d9c86', seed: 9, cols: 6, rows: 6 });
    const Mst = stdSet(stoneS, { color: 0xffffff, bumpScale: 2 }), Mbr = stdSet(brick, { bumpScale: 2.5 }), Mpv = stdSet(paveS, { bumpScale: 2 }), Msl = stdSet(slate, { bumpScale: 3, color: 0xffffff }), Mgr = stdSet(grass, { bumpScale: .5 }), Mwd = stdSet(wood, { bumpScale: 1 });
    const Mcu = stdSet(copper, { bumpScale: 1, metalness: .55, roughness: .55, color: 0xffffff }), Mtr = emis(ctx, c, 2), Mred = std(0xc41e1e, { roughness: .32, metalness: .35 }), Mbrass = std(0xc9a14a, { roughness: .3, metalness: .9 });
    // ---- Grundstueck ----
    B.bx(Mpv, 19.4, .2, 13.8, 0, 0, .8, { r: .08, ppu: .2 });
    for (const sx of [-1, 1]) { B.bx(Mgr, 5.2, .26, 3.6, sx * 6.4, .1, 6.6, { r: .12, ppu: .14 }); B.bx(Mst, 5.5, .32, .24, sx * 6.4, .1, 8.5, { r: .05, ppu: .25 }); B.bx(Mst, .24, .32, 3.8, sx * 9.0, .1, 6.6, { r: .05, ppu: .25 }); }
    B.bx(Mst, 3, .24, 4, 0, .1, 7.0, { r: .03, ppu: .25 });                                   // Weg zur Tuer
    // ---- Gebaeude ----
    B.bx(Mst, W + .5, .5, D + .5, 0, .18, 0, { r: .06, ppu: .25 });                            // Sockel
    const lit = (key, fw, cols, skip, seed) => facadeMat(ctx, facadeSet(key + hc, {
      wall: brick, wallTile: 4, fw, fh: wallH, cols, rows: 2, lit: .52, seed, top: .4, bottom: .1, side: .3, skip, glass: '#17243a',
      win: { frame: '#d6cfc0', w: .5, h: .55, y0: .2, mull: 1 }, rowWin: cy => cy === 1 ? { arch: false } : { arch: true, w: .55, h: .7, y0: .15 }
    }), { bs: 3, k: 1.5 });
    wallBox(ctx, [lit('mR', D, 3, null, 2), lit('mL', D, 3, null, 3), lit('mF', W, 5, (x, y) => x === 2 && (y === 0 || y === 1), 4), lit('mB', W, 5, null, 5)], W, wallH, D, 0, wallY, 0, .14);
    B.bx(Mst, W + .3, .22, D + .3, 0, 3.57, 0, { r: .04, ppu: .25 });                          // Gurtgesims
    B.bx(Mst, W + .7, .38, D + .7, 0, wallTop, 0, { r: .07, ppu: .25 });                         // Hauptgesims
    B.bx(Mtr, W + .3, .07, D + .3, 0, wallTop - .08, 0, { nocast: true });                       // Neonband unter dem Gesims
    for (let i = 0; i < 27; i++) { const x = -W / 2 + .35 + i * (W - .7) / 26; B.bx(Mst, .18, .16, .16, x, wallTop - .16, D / 2 + .22, { r: .02 }); B.bx(Mst, .18, .16, .16, x, wallTop - .16, -D / 2 - .22, { r: .02 }); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let i = 0; i < 8; i++) B.bx(Mst, i % 2 ? .5 : .78, .66, .5, sx * (W / 2 - .02), wallY + i * .78 + .05, sz * (D / 2 - .02), { r: .05, ppu: .35 });   // Eckquader
    // ---- Dach ----
    B.gable({ roof: Msl, ridge: Mcu, gable: Mbr }, D + .1, W, 3.0, 0, wallTop + .38, 0, { ax: 'x', over: .6, overZ: .55, t: .3, ppu: .2, gppu: .25 });
    // Dachrinnen
    for (const s of [-1, 1]) B.cy(M.steel, .08, .08, W + 1.1, 0, wallTop + .3, s * (D / 2 + .5), { seg: 8, rz: Math.PI / 2 });
    // Schornstein
    B.bx(Mbr, 1.1, 2.9, 1.1, -3.6, 8.5, -1.3, { r: .04, ppu: .25 }); B.bx(Mst, 1.4, .22, 1.4, -3.6, 11.3, -1.3, { r: .04 }); for (const dx of [-.28, .28]) B.cy(Mbr, .17, .2, .6, -3.6 + dx, 11.5, -1.3, { seg: 10 });
    smoke(ctx, -3.6, 12.1, -1.3, { size: .9, rise: 6, wind: 1.6, n: 14 });
    // Gauben (Dachfenster) auf der Vorderseite
    const dormF = facadeMat(ctx, facadeSet('mailDorm' + hc, { wall: brick, wallTile: 4, fw: 1.8, fh: 1.7, cols: 1, rows: 1, lit: 1, seed: 9, top: .15, bottom: .1, side: .2, win: { w: .6, h: .7, y0: .1, arch: false, frame: '#d6cfc0' } }), { k: 1.4 });
    for (const dx of [-3.6, 3.6]) {
      const z0 = 2.3; B.bx(Mbr, 1.8, 1.7, 1.2, dx, 7.75, z0, { r: .03, ppu: .25 }); B.plane(dormF, 1.8, 1.7, dx, 8.6, z0 + .61);
      B.gable({ roof: Msl, ridge: Mcu, gable: Mbr }, 2.2, 1.5, .9, dx, 9.45, z0 - .05, { over: .2, overZ: .25, t: .12, ppu: .3, gppu: .25 });
    }
    // Uhr-Kuppel auf dem First
    const Mclk = new THREE.MeshStandardMaterial({ map: clockTex(), emissiveMap: clockTex(), emissive: 0xffffff, emissiveIntensity: .6, roughness: .5 }); ctx.lights.push({ m: Mclk, base: .6 });
    B.bx(Mbr, 1.9, 1.5, 1.9, 0, 10.3, 0, { r: .05, ppu: .25 }); B.bx(Mst, 2.2, .2, 2.2, 0, 11.8, 0, { r: .04 }); B.bx(Mst, 2.1, .18, 2.1, 0, 10.2, 0, { r: .04 });
    for (const s of [1, -1]) B.add(new THREE.CircleGeometry(.62, 28), Mclk, 0, 11.05, s * .96, { ry: s > 0 ? 0 : Math.PI });
    B.cone(Msl, 1.55, 1.3, 0, 12.0, 0, { seg: 4, ry: Math.PI / 4, ppu: .3 }); B.cy(M.steel, .03, .05, .9, 0, 13.2, 0, { seg: 6 }); B.sp(Mbrass, .09, 0, 14.1, 0, { seg: 8 });
    // ---- Eingang ----
    const dt = doorTex('mailDoor', '#6a432a');
    const Mdoor = new THREE.MeshStandardMaterial({ map: dt.map, emissiveMap: dt.emissive, emissive: 0xffffff, emissiveIntensity: 1.3, roughness: .6, transparent: true, alphaTest: .5 }); ctx.lights.push({ m: Mdoor, base: 1.3 });
    const dz = D / 2 + .1; B.plane(Mdoor, 1.9, 3.0, 0, wallY + 1.5, dz + .02);
    for (const s of [-1, 1]) B.bx(Mst, .28, 3.1, .3, s * 1.1, wallY, dz, { r: .04, ppu: .3 });
    B.bx(Mst, 2.7, .34, .34, 0, wallY + 3.0, dz, { r: .05 });
    B.bx(Mst, 4.9, .3, 2.7, 0, 3.97, D / 2 + 1.35, { r: .08, ppu: .25 }); B.bx(Mtr, 4.8, .08, 2.6, 0, 3.92, D / 2 + 1.35, { nocast: true });
    for (const s of [-1, 1]) { B.cy(Mst, .24, .26, 3.0, s * 2.0, wallY + .1, D / 2 + 2.3, { seg: 18, u: .5 }); B.cy(Mst, .38, .34, .22, s * 2.0, wallY + .1, D / 2 + 2.3, { seg: 14 }); B.cy(Mst, .38, .38, .25, s * 2.0, wallY + 3.0, D / 2 + 2.3, { seg: 14 }); }
    stairs(B, Mst, 3.9, 3, .17, .55, 0, D / 2 + 2.9 - .6, .68, { ppu: .25 });
    const sg = signSet('sign_post' + hc, 'POST', hc, { w: 1024, h: 300, font: '800 170px system-ui,Arial,sans-serif', sub: 'POSTAMT', iconL: (g, cx, cy, r, glowOn, col) => { g.save(); g.fillStyle = glowOn ? col : '#444'; g.fillRect(cx - r, cy - r * .6, r * 2, r * 1.2); g.strokeStyle = glowOn ? '#fff' : '#222'; g.lineWidth = 6; g.beginPath(); g.moveTo(cx - r, cy - r * .6); g.lineTo(cx, cy + r * .15); g.lineTo(cx + r, cy - r * .6); g.stroke(); g.restore(); } });
    signPlane(ctx, sg, 3.7, 1.08, 0, 5.25, D / 2 + .06);
    // Laternen an der Tuer
    for (const s of [-1, 1]) { B.bx(M.iron, .14, .5, .14, s * 1.7, wallY + 2.7, D / 2 + .22, { r: .03 }); B.bx(M.lamp, .26, .34, .26, s * 1.7, wallY + 3.2, D / 2 + .3, { r: .06, nocast: true }); }
    const hal = [[-1.7, 4.1, D / 2 + .5, 2.2, 0xffd9a0, .8], [1.7, 4.1, D / 2 + .5, 2.2, 0xffd9a0, .8]];
    pool(ctx, 0, D / 2 + 3.5, 6, 5, 0xffcf8a, .5);
    // ---- Fensterkaesten ----
    for (const x of [-5.6, -2.8, 2.8, 5.6]) { B.bx(Mwd, 1.5, .26, .42, x, 1.05, D / 2 + .22, { r: .04, ppu: .6 }); flowers(B, M, x, D / 2 + .22, 1.3, .25, 9, [0xff6b9d, 0xffd24a, 0xffffff, 0xff8a3d], 5 + x * 3 | 0); }
    // ---- Briefkasten (rot) und Zubehoer ----
    const bxX = 7.0, bxZ = 6.2;
    B.cy(Mred, .5, .52, 1.5, bxX, .2, bxZ, { seg: 20 }); B.sp(Mred, .5, bxX, 1.7, bxZ, { seg: 20, t0: 0, tl: Math.PI / 2 }); B.cy(Mbrass, .53, .53, .12, bxX, 1.1, bxZ, { seg: 20 }); B.cy(M.iron, .54, .56, .14, bxX, .2, bxZ, { seg: 20 }); B.bx(M.iron, .55, .1, .1, bxX, 1.35, bxZ + .5, { r: .02 }); B.cy(Mred, .13, .13, .2, bxX, 2.2, bxZ, { seg: 10 });
    B.bx(Mst, .9, .25, .9, 7.0, .2, 6.2 - 0, { r: .03, nocast: true }); // Sockelplatte
    for (const [x, z, s] of [[-8.0, 6.6, 1], [-7.6, -4.8, 1.2], [8.6, -4.5, 1.1]]) treeRound(B, M, x, z, s, 3 + (x * 7 | 0));
    for (const x of [-4.2, -3.4, 3.4, 4.2, -6.8, 6.8]) bush(B, M, x, D / 2 + .55, 1, (x * 10 | 0) + 4, 0x2f6b3a);
    for (const s of [-1, 1]) { picketFence(B, M, s * 9.4, 7.35, s * 2.6, 7.35); }
    picketFence(B, M, -9.4, 7.35, -9.4, -5.9); picketFence(B, M, 9.4, 7.35, 9.4, -5.9); picketFence(B, M, -9.4, -5.9, 9.4, -5.9);
    for (const x of [-3.6, 3.6]) { lampPost(B, M, x, 7.8, 3.4, hal); }
    // Paketstapel und Fahrrad
    for (const [x, z, w, h, d, r] of [[-6.8, 5.0, .9, .6, .7, .3], [-6.3, 5.2, .6, .5, .6, -.2], [-6.7, 5.0, .5, .4, .5, .1]]) B.bx(cmat('cardboard', () => std(0xb08a58, { roughness: .9 })), w, h, d, x, .2 + (h === .4 ? .6 : 0) + (w === .6 ? 0 : 0), z, { r: .03, ry: r });
    B.flush(); ctx.draws = (ctx.draws || 0) + 0;
    halos(ctx, hal.concat([[0, 5.3, D / 2 + .8, 6, hx(c), .35]]), .9);
    // ---- fliegender Brief ----
    const Menv = new THREE.MeshStandardMaterial({ map: envelopeTex(), emissiveMap: envelopeTex(), emissive: 0xffffff, emissiveIntensity: 1.1, roughness: .7 }); ctx.lights.push({ m: Menv, base: 1.1 });
    const env = new THREE.Mesh(new THREE.BoxGeometry(2.6, .1, 1.75), Menv); ctx.g.add(env); const tr = points(ctx, 12, { cy: 12, rad: 14 });
    ctx.anims.push((t, dt, rt) => {
      const a = t * .55, pos = k => { const aa = a - k * .11; return [Math.cos(aa) * 6.3, 11.9 + Math.sin(aa * 2.7) * .5, Math.sin(aa) * 5.2]; };
      const p = pos(0); env.position.set(p[0], p[1], p[2]); env.rotation.set(Math.sin(t * 1.1) * .12, -a + Math.PI / 2 - .6, Math.cos(a * 2.7) * .25);
      for (let k = 0; k < 12; k++) { const q = pos(k + 1); tr.set(k, q[0], q[1], q[2], .75 - k * .045, 0xfff2cc, (1 - k / 12) * .8 * Math.min(1, rt.level)); } tr.touch();
    });
    ctx.w = 14; ctx.d = 9; ctx.h = 13;
  },

  /* ---------------- Bibliothek im Tempelstil (git) ---------------- */
  git(ctx) {
    const c = ctx.col, B = batch(ctx), M = commonMats(ctx), hc = hx(c);
    const marble = blockSet('marble_a', { w: 1024, h: 1024, rows: 8, bw: 340, gap: 4, pal: ['#e6e8ec', '#dcdfe6', '#eceef2', '#d3d7e0'], mortar: '#9aa0ae', vr: .05, seed: 41, jit: .22, round: 2, grain: .2, rough: 150, bump: 40 });
    const flute = metalSet('flute', { kind: 'corrug', base: '#e1e3e8', ridges: 10, seed: 3 });
    const tilesT = tileSet('terra_light', { pal: ['#c98d62', '#bd7e55', '#d49970'], seed: 12, rows: 12, cols: 10 });
    const bronzeS = metalSet('bronze', { kind: 'panel', base: '#8a6a3a', seed: 14, cols: 3, rows: 5 });
    const grass = grassSet('grass_a', { seed: 7 });
    const Mm = stdSet(marble, { bumpScale: 1.4, roughness: .9 }), Mf = stdSet(flute, { bumpScale: 2.6, roughness: .8 }), Mt = stdSet(tilesT, { bumpScale: 3 }), Mbz = stdSet(bronzeS, { metalness: .85, roughness: .4, bumpScale: .6 }), Mgr = stdSet(grass, { bumpScale: .5 });
    const Mtr = emis(ctx, c, 1.5), Mfl = emis(ctx, 0xff9a3c, 3.2);
    // Grundflaeche
    B.bx(Mgr, 20, .16, 15, 0, 0, 1.5, { r: .06, ppu: .15 });
    B.bx(Mm, 18, .28, 13, 0, .16, 1.0, { r: .06, ppu: .12 }); B.bx(Mm, 17.2, .28, 10.2, 0, .44, 0, { r: .05, ppu: .12 }); B.bx(Mm, 16.4, .72, 9.4, 0, .72, 0, { r: .05, ppu: .12 });
    B.bx(Mtr, 16.5, .06, 9.5, 0, .62, 0, { nocast: true });
    for (let i = 0; i < 4; i++) B.bx(Mm, 7.6 + i * .5, 1.4 - i * .28 - .16, .5, 0, .16, 4.95 + i * .5 + .25, { r: .03, ppu: .12 });
    // Cella (innerer Bau)
    const F = (key, fw, cols, skip, seed) => facadeMat(ctx, facadeSet(key + hc, { wall: marble, wallTile: 6, fw, fh: 6.6, cols, rows: 1, lit: .95, seed, top: .9, bottom: .9, side: .5, skip, litCols: ['#ffe0a8', '#ffd08a', '#ffc27a'], glass: '#1a2333', win: { w: .55, h: .85, y0: .06, frame: '#b9a37a', mull: 2, cross: false, sill: false } }), { k: 1.3 });
    wallBox(ctx, [F('gR', 7.1, 3, null, 1), F('gL', 7.1, 3, null, 2), F('gF', 11.6, 5, (x) => x === 2, 3), F('gB', 11.6, 5, null, 4)], 11.6, 6.6, 7.1, 0, 1.44, -.55, .1);
    // Tuer in der Cella (Bronze, innen warm)
    const dt = doorTex('gitDoor', '#7d5a30');
    const Mdoor = new THREE.MeshStandardMaterial({ map: dt.map, emissiveMap: dt.emissive, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: .45, metalness: .3, transparent: true, alphaTest: .5 }); ctx.lights.push({ m: Mdoor, base: 1.2 });
    B.plane(Mdoor, 2.3, 4.0, 0, 1.44 + 2.0, 3.04); for (const s of [-1, 1]) B.bx(Mm, .3, 4.3, .35, s * 1.35, 1.44, 3.06, { r: .05, ppu: .2 }); B.bx(Mm, 3.0, .38, .38, 0, 5.4, 3.06, { r: .05, ppu: .2 });
    pool(ctx, 0, 6.2, 7, 4, 0xffc67a, .55, .46);
    // Saeulen (Peristyl): vorn 6, hinten 6, je Seite 3 dazwischen
    const cols = [];
    for (let i = 0; i < 6; i++) { cols.push([-7.5 + i * 3, 4.45], [-7.5 + i * 3, -4.45]); }
    for (let j = 1; j <= 3; j++) { const z = 4.45 - j * 2.225; cols.push([-7.5, z], [7.5, z]); }
    const y0 = 1.44;
    for (const [x, z] of cols) {
      B.cy(Mm, .66, .7, .2, x, y0, z, { seg: 20 }); B.ring(Mm, .62, .1, x, y0 + .3, z, { seg: 20, seg2: 6 }); B.ring(Mm, .55, .09, x, y0 + .45, z, { seg: 20, seg2: 6 });
      B.cy(Mf, .45, .52, 5.4, x, y0 + .5, z, { seg: 20 });
      B.ring(Mm, .47, .08, x, y0 + 5.82, z, { seg: 20, seg2: 6 }); B.cy(Mm, .56, .46, .3, x, y0 + 5.9, z, { seg: 20 });
      B.bx(Mm, 1.5, .26, 1.5, x, y0 + 6.2, z, { r: .04 });   // Abakus
      for (const s of [-1, 1]) { B.add(new THREE.TorusGeometry(.2, .085, 8, 18), Mm, x + s * .54, y0 + 5.95, z, { ry: Math.PI / 2 * 0 }); }
    }
    // Gebaelk
    const ty = y0 + 6.46;
    B.bx(Mm, 16.4, .62, 9.4, 0, ty, 0, { r: .04, ppu: .12 });
    const frz = new THREE.Shape(); frz.moveTo(0, 0);
    B.bx(Mm, 16.5, .6, 9.5, 0, ty + .62, 0, { r: .03, ppu: .12 });
    B.bx(Mtr, 16.55, .05, 9.55, 0, ty + .6, 0, { nocast: true });
    for (let i = 0; i < 33; i++) { const x = -8.0 + i * .5; B.bx(Mm, .26, .2, .22, x, ty + 1.2, 4.85, { r: .02 }); B.bx(Mm, .26, .2, .22, x, ty + 1.2, -4.85, { r: .02 }); }
    B.bx(Mm, 16.9, .22, 9.9, 0, ty + 1.22, 0, { r: .04, ppu: .12 });
    // Graph-Fries (vorn) und Giebelfeld
    const graphTex = (w, h, seed) => cmat('graph' + hc + w + seed, () => { const M0 = mkCanvas(w, h), E = mkCanvas(w, h), g = M0.getContext('2d'), e = E.getContext('2d'), R = rng(seed);
      g.fillStyle = '#10182a'; g.fillRect(0, 0, w, h); e.fillStyle = '#000'; e.fillRect(0, 0, w, h); const lanes = [h * .3, h * .5, h * .7], cols2 = [hc, '#7dd3fc', '#fbbf24'];
      for (let k = 0; k < 3; k++) { for (const [gg, a] of [[g, .4], [e, 1]]) { gg.strokeStyle = cols2[k]; gg.globalAlpha = a; gg.lineWidth = h * .035; gg.shadowColor = cols2[k]; gg.shadowBlur = a === 1 ? 14 : 0; gg.beginPath(); gg.moveTo(w * .03, lanes[k]); gg.lineTo(w * .97, lanes[k]); gg.stroke(); gg.shadowBlur = 0; gg.globalAlpha = 1; } }
      for (let i = 0; i < 9; i++) { const x0 = w * (.08 + i * .1 + R() * .02), k = (R() * 2) | 0, x1 = x0 + w * .07; for (const [gg, a] of [[g, .4], [e, 1]]) { gg.strokeStyle = cols2[k + 1]; gg.globalAlpha = a; gg.lineWidth = h * .03; gg.shadowColor = cols2[k + 1]; gg.shadowBlur = a === 1 ? 12 : 0; gg.beginPath(); gg.moveTo(x0, lanes[k]); gg.bezierCurveTo(x0 + w * .03, lanes[k], x1 - w * .03, lanes[k + 1], x1, lanes[k + 1]); gg.stroke(); gg.shadowBlur = 0; gg.globalAlpha = 1; } }
      for (let i = 0; i < 26; i++) { const k = (R() * 3) | 0, x = w * (.05 + R() * .9); for (const gg of [g, e]) { gg.fillStyle = '#fff'; gg.beginPath(); gg.arc(x, lanes[k], h * .06, 0, 7); gg.fill(); gg.strokeStyle = cols2[k]; gg.lineWidth = h * .025; gg.stroke(); } }
      return { map: toTex(M0, true, false), emissive: toTex(E, true, false) }; });
    signPlane(ctx, graphTex(1024, 128, 5), 15.8, .5, 0, ty + .92, 4.78, 0, 1.4);
    B.gable({ roof: Mt, ridge: Mm, gable: Mm }, 16.4, 9.8, 2.3, 0, ty + 1.44, 0, { over: .35, overZ: .4, t: .26, ppu: .22, gppu: .12 });
    // Tympanon: Leuchtgraph im Giebeldreieck
    { const hw = 7.4, hh = 1.9, sh = new THREE.Shape(); sh.moveTo(-hw, 0); sh.lineTo(hw, 0); sh.lineTo(0, hh * 1.0); sh.closePath(); const gg = new THREE.ShapeGeometry(sh); const uv = gg.attributes.uv, p = gg.attributes.position; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + hw) / (2 * hw), p.getY(i) / hh);
      const gt = graphTex(1024, 256, 8), m = new THREE.MeshStandardMaterial({ map: gt.map, emissiveMap: gt.emissive, emissive: 0xffffff, emissiveIntensity: 1.5, roughness: .5 }); ctx.lights.push({ m, base: 1.5 });
      for (const s of [1, -1]) { const mm = new THREE.Mesh(gg, m); mm.position.set(0, ty + 1.44 + .02, s * 4.96); if (s < 0) mm.rotation.y = Math.PI; mm.scale.set(1, 1, 1); ctx.g.add(mm); } ctx.draws += 2; }
    // Akroterien (Firstschmuck)
    for (const [x, z] of [[0, 5.2], [0, -5.2]]) { B.bx(Mm, .9, .5, .9, x, ty + 3.6, z, { r: .06 }); B.cone(Mm, .35, 1.0, x, ty + 4.1, z, { seg: 10 }); }
    for (const x of [-8.3, 8.3]) for (const z of [5.0, -5.0]) { B.bx(Mm, .7, .35, .7, x, ty + 1.44, z, { r: .05 }); B.cone(Mm, .26, .8, x, ty + 1.79, z, { seg: 8 }); }
    // Feuerschalen auf der Treppe
    const fl = [];
    for (const s of [-1, 1]) {
      const x = s * 4.8, z = 7.0; B.bx(Mm, .7, 1.0, .7, x, .16, z, { r: .06, ppu: .2 }); B.lathe(M.iron, [[.001, 0], [.32, .04], [.5, .5], [.56, .58], [.5, .6], [.34, .12], [.001, .1]], x, 1.2, z, { seg: 16 });
      B.cone(Mfl, .34, 1.1, x, 1.55, z, { seg: 8, nocast: true }); fl.push([x, 2.2, z, 3.0, 0xff9a3c, .9]);
    }
    // Laternen, Baeume, Hecken
    const hal = fl.slice();
    for (const [x, z] of [[-8.3, 7.6], [8.3, 7.6]]) lampPost(B, M, x, z, 3.0, hal);
    for (const [x, z] of [[-9.0, 2.5], [9.0, 2.5], [-9.0, -4.0], [9.0, -4.0], [-4.5, -6.2], [4.5, -6.2]]) conifer(B, M, x, z, 1.3, 7 + (x | 0) * 3 + (z | 0));
    for (const x of [-6.2, -4.0, 4.0, 6.2]) bush(B, M, x, 8.3, 1.1, x + 40 | 0);
    for (const sx of [-1, 1]) B.bx(Mgr, 3, .22, 2.6, sx * 7.6, .15, 8.6, { r: .1, ppu: .15 });
    B.flush();
    halos(ctx, hal.concat([[0, 4.0, 4.4, 5, 0xffd9a0, .6]]), .9);
    ctx.anims.push((t) => { const k = 1 + Math.sin(t * 9) * .1 + Math.sin(t * 13.7) * .06; Mfl.emissiveIntensity = ctx.lights.find(l => l.m === Mfl).base * (ctx.__lv ?? 1) * k; });
    ctx.anims.push((t, dt, rt) => { ctx.__lv = rt.level; });
    ctx.w = 18; ctx.d = 11; ctx.h = 14;
  },
  /* ---------------- Rechner am zweiten Standort: Haeuschen (house) ---------------- */
  house(ctx) {
    const c = ctx.col, B = batch(ctx), M = commonMats(ctx), hc = hx(c), W = 11, D = 8;
    const plaster = plasterSet('plaster_cream', { base: '#e3d6bb', seed: 51 }), brickS = blockSet('brick_cot', { w: 512, h: 512, rows: 24, bw: 64, gap: 3, pal: ['#8b4a38', '#97543f', '#7d4232'], mortar: '#a59a8d', seed: 61, vr: .15, jit: .12, round: 1 });
    const tiles = tileSet('terra_dark', { pal: ['#a8512f', '#9a4829', '#b45a36'], seed: 62, rows: 12, cols: 10 }), grass = grassSet('grass_a', { seed: 7 }), wood = woodSet('wood_dark', { base: '#5a3d26', n: 7, seed: 12 }), pave = blockSet('pave_dark', { w: 512, h: 512, rows: 16, bw: 64, gap: 3, pal: ['#5a6070', '#656b7b', '#4e5464', '#6e7484'], mortar: '#2a2e38', seed: 31, jit: .25, round: 5, rough: 190 });
    const Mpl = stdSet(plaster, { bumpScale: 1.2 }), Mbr = stdSet(brickS, { bumpScale: 2.5 }), Mt = stdSet(tiles, { bumpScale: 3 }), Mgr = stdSet(grass, { bumpScale: .5 }), Mwd = stdSet(wood, { bumpScale: 1 }), Mpv = stdSet(pave, { bumpScale: 2 });
    const Msh = std(new THREE.Color(c).multiplyScalar(.7), { roughness: .6 }), Mtr = emis(ctx, c, 1.8), Mgrn = emis(ctx, 0x34d399, 3);
    B.bx(Mpv, 15.6, .18, 12.2, 0, 0, .8, { r: .08, ppu: .2 }); B.bx(Mgr, 15, .24, 11.6, 0, .08, .8, { r: .2, ppu: .14 });
    B.bx(Mpv, 2.4, .26, 4.6, 0, .08, 6.2, { r: .04, ppu: .2 });
    B.bx(Mbr, W + .4, .7, D + .4, 0, .12, 0, { r: .05, ppu: .25 });
    const wallY = .82, wallH = 5.0, wallTop = wallY + wallH;
    const lit = (key, fw, cols, skip, seed) => facadeMat(ctx, facadeSet(key + hc, { wall: plaster, wallTile: 4, fw, fh: wallH, cols, rows: 1, lit: .75, seed, top: .5, bottom: .3, side: .5, skip, glass: '#17243a', litCols: ['#ffd9a0', '#ffe9c4', '#ffc27a'], win: { w: .5, h: .6, y0: .15, frame: '#f0ebe0', mull: 1, cross: true, sill: true } }), { k: 1.35, bs: 1.5 });
    wallBox(ctx, [lit('hR', D, 2, null, 1), lit('hL', D, 2, null, 2), lit('hF', W, 3, x => x === 1, 3), lit('hB', W, 3, null, 4)], W, wallH, D, 0, wallY, 0, .1);
    // Fachwerk-Balken vorn
    for (const x of [-W / 2 + .1, W / 2 - .1, -1.8, 1.8]) B.bx(Mwd, .2, wallH, .12, x, wallY, D / 2 + .05, { r: .02, ppu: .6 });
    B.bx(Mwd, W + .1, .2, .14, 0, wallY + wallH - .22, D / 2 + .05, { r: .02, ppu: .6 }); B.bx(Mtr, W + .5, .06, D + .5, 0, wallTop - .02, 0, { nocast: true });
    // Fensterlaeden
    for (const x of [-3.7, 3.7]) for (const s of [-1, 1]) B.bx(Msh, .5, 2.4, .1, x + s * 1.55, wallY + 1.2, D / 2 + .1, { r: .03 });
    // Dach
    B.gable({ roof: Mt, ridge: M.iron, gable: Mpl }, D + .1, W, 3.2, 0, wallTop + .02, 0, { ax: 'x', over: .55, overZ: .55, t: .26, ppu: .2, gppu: .25 });
    B.bx(Mbr, 1.0, 2.6, 1.0, 3.2, wallTop + 1.4, -1.2, { r: .04, ppu: .25 }); B.bx(Mpl, 1.3, .2, 1.3, 3.2, wallTop + 4.0, -1.2, { r: .04 });
    smoke(ctx, 3.2, wallTop + 4.4, -1.2, { size: .8, rise: 5.5, wind: 1.5, n: 12 });
    // Dachgaube mit Monitorlicht
    const dormF = facadeMat(ctx, facadeSet('houseDorm' + hc, { wall: plaster, wallTile: 4, fw: 1.9, fh: 1.7, cols: 1, rows: 1, lit: 1, seed: 8, top: .15, bottom: .1, side: .2, litCols: ['#7dd3fc', '#a5d8ff'], win: { w: .6, h: .7, y0: .1, frame: '#f0ebe0' } }), { k: 1.6 });
    B.bx(Mpl, 1.9, 1.7, 1.3, -2.2, wallTop + 1.1, 1.8, { r: .03, ppu: .25 }); B.plane(dormF, 1.9, 1.7, -2.2, wallTop + 1.95, 1.8 + .66); B.gable({ roof: Mt, ridge: M.iron, gable: Mpl }, 2.3, 1.6, .9, -2.2, wallTop + 2.8, 1.75, { over: .2, overZ: .25, t: .12, ppu: .3, gppu: .25 });
    // Eingang: Vordach
    const dt = doorTex('houseDoor', '#7a4b2a'), Mdoor = new THREE.MeshStandardMaterial({ map: dt.map, emissiveMap: dt.emissive, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: .6, transparent: true, alphaTest: .5 }); ctx.lights.push({ m: Mdoor, base: 1.2 });
    B.plane(Mdoor, 1.5, 2.55, 0, wallY + 1.3, D / 2 + .03); B.gable({ roof: Mt, ridge: M.iron, gable: Mpl }, 2.8, 1.6, .9, 0, wallY + 3.0, D / 2 + .9, { over: .15, overZ: .1, t: .1, ppu: .25, gppu: .25 });
    for (const s of [-1, 1]) B.bx(Mwd, .16, 3.0, .16, s * 1.3, wallY, D / 2 + 1.5, { r: .03, ppu: .5 });
    B.bx(Mpv, 2.6, .12, 1.4, 0, .08, D / 2 + .8, { ppu: .2 }); B.bx(M.lamp, .26, .32, .26, 1.7, wallY + 2.4, D / 2 + .15, { r: .06, nocast: true });
    pool(ctx, 0, D / 2 + 3, 5, 4, 0xffcf8a, .45);
    // Funkmast + Schuessel (Testrechner)
    B.cy(M.steel, .1, .2, 6.4, -3.9, wallTop + 1.3, -1.8, { seg: 8 }); B.sp(Mgrn, .42, -3.9, wallTop + 8.0, -1.8, { seg: 14 });
    for (let i = 0; i < 3; i++) B.bx(M.steel, 1.6 - i * .35, .07, .07, -3.9, wallTop + 3.3 + i * 1.5, -1.8, { ry: i * .6 });
    B.cy(M.steel, .05, .05, .9, -2.3, wallTop + .9, -2.3, { seg: 6, rz: .5 }); B.sp(M.steel, .55, -2.0, wallTop + 1.7, -2.6, { seg: 14, tl: Math.PI / 2, rx: -2.2 });
    // Garten
    picketFence(B, M, -7.2, 7.2, -1.6, 7.2); picketFence(B, M, 1.6, 7.2, 7.2, 7.2); picketFence(B, M, -7.2, 7.2, -7.2, -4.6); picketFence(B, M, 7.2, 7.2, 7.2, -4.6); picketFence(B, M, -7.2, -4.6, 7.2, -4.6);
    for (const x of [-5.3, 5.3]) { B.bx(Mwd, 2.8, .3, 1.2, x, .2, D / 2 + .7, { r: .05, ppu: .6 }); flowers(B, M, x, D / 2 + .7, 2.6, 1.0, 22, [0xff6b9d, 0xffd24a, 0xffffff, 0xc084fc], 9 + (x | 0)); }
    for (const [x, z, s] of [[-6.2, -3.2, 1.2], [6.4, -3.6, 1.0], [-6.4, 5.4, .9]]) treeRound(B, M, x, z, s, 3 + (z * 7 | 0));
    for (const x of [-3.0, 3.0, 5.2]) bush(B, M, x, D / 2 + .4, .9, x * 3 + 8 | 0);
    for (const i of [0, 1, 2]) { B.bx(Mgr, 2.4, .12, .7, 5.0, .2 + .12, -3 + i * 1.1 + 4.2, { r: .04, nocast: true }); }
    // Briefkasten
    B.bx(M.iron, .09, 1.1, .09, -2.4, 0, 7.5, { r: .02 }); B.bx(cmat('mboxB', () => std(0x3567c4, { roughness: .4, metalness: .3 })), .5, .35, .85, -2.4, 1.1, 7.5, { r: .1 });
    const hal = [[1.7, wallY + 2.7, D / 2 + .5, 2.0, 0xffd9a0, .8], [-3.9, wallTop + 8.0, -1.8, 2.6, 0x34d399, .9]]; lampPost(B, M, 3.6, 7.8, 2.8, hal); lampPost(B, M, -3.6, 7.8, 2.8, hal);
    B.flush(); halos(ctx, hal, 1);
    ctx.anims.push((t, dt, rt) => { Mgrn.emissiveIntensity = (rt.level > .3 ? 1.2 + 2.2 * (.5 + .5 * Math.sin(t * 3.2)) : .2) * Math.min(1, rt.level + .3); });
    ctx.w = 11; ctx.d = 8; ctx.h = 13;
  },
  generic(ctx) {
    const c = ctx.col, B = batch(ctx), M = commonMats(ctx), hc = hx(c);
    const conc = concreteSet('conc_a', { base: '#9aa0aa', seed: 71 }), Mc = stdSet(conc, { bumpScale: 1.2 }), Mtr = emis(ctx, c, 1.8);
    B.bx(stdSet(conc, {}), 13, .2, 11, 0, 0, 0, { r: .05, ppu: .15 });
    const lit = (key, fw, cols, seed) => facadeMat(ctx, facadeSet(key + hc, { wall: conc, wallTile: 6, fw, fh: 8.6, cols, rows: 3, lit: .55, seed, top: .3, bottom: .3, side: .4, win: { w: .55, h: .55, y0: .2, frame: '#b9bdc6' } }), { k: 1.4, bs: 1.4 });
    wallBox(ctx, [lit('qR', 10, 3, 1), lit('qL', 10, 3, 2), lit('qF', 12, 4, 3), lit('qB', 12, 4, 4)], 12, 8.6, 10, 0, .2, 0, .15);
    B.bx(Mc, 12.6, .4, 10.6, 0, 8.8, 0, { r: .08, ppu: .15 }); B.bx(Mtr, 12.7, .08, 10.7, 0, 8.7, 0, { nocast: true });
    B.bx(M.iron, 3, 1, 2.5, -2, 9.2, 1, { r: .06 }); B.cy(M.steel, .06, .06, 2.4, 3.5, 9.2, -2, { seg: 6 });
    B.flush(); ctx.w = 12; ctx.d = 10; ctx.h = 10;
  },
};
