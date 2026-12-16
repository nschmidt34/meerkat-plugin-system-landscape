/* Gebaeude Teil B (Hi-Res): Kuppel mit Kristall (spark, Anthropic) und Leuchtturm (pulse, Ueberwachung). Bauhilfen: c3b_kit.js, Texturen: c3b_tex.js. */
import { THREE, SKY, std, rng } from './c3kit.js';
import { blockSet, tileSet, metalSet, concreteSet, facadeSet, mkCanvas, toTex, plasterSet, grassSet, fadeTex, noise } from './c3b_tex.js';
import { doorTex } from './c3b_b.js';
import { batch, stdSet, glassMat, emis, cmat, commonMats, wallBox, facadeMat, pool, halos, points, lampPost, treeRound, conifer, bush, flowers, stairs } from './c3b_kit.js';

const hx = c => '#' + new THREE.Color(c).getHexString();
const TAU = Math.PI * 2;

export const BUILD_C = {
  spark(ctx) {
    const c = ctx.col, B = batch(ctx), M = commonMats(ctx), hc = hx(c);
    const stone = blockSet('stone_warm', { w: 512, h: 512, rows: 6, bw: 170, gap: 5, pal: ['#d6cfbf', '#c9c1ae', '#ddd6c6', '#bfb7a3'], mortar: '#8d8678', seed: 21, jit: .2, round: 3 });
    const orange = metalSet('orange_metal_' + hc, { kind: 'panel', base: hx(new THREE.Color(0xb9684a).lerp(c, .4)), seed: 8, cols: 8, rows: 4 });
    const grass = grassSet('grass_a', { seed: 7 });
    const Mst = stdSet(stone, { bumpScale: 2 }), Mdome = stdSet(orange, { metalness: .65, roughness: .42, bumpScale: 1, emissive: c, emissiveIntensity: .35 }); ctx.lights.push({ m: Mdome, base: .35 });
    const Mbrass = std(0xd8b25a, { roughness: .28, metalness: .95 }), Mtr = emis(ctx, c, 2.0), Mgr = stdSet(grass, { bumpScale: .5 });
    // Platz: Stein mit Strahlenstern (Emissiv-Inlay)
    const plazaTex = cmat('plaza_' + hc, () => { const w = 1024, Mc = mkCanvas(w, w), Ec = mkCanvas(w, w), g = Mc.getContext('2d'), e = Ec.getContext('2d'), R = rng(5); g.fillStyle = '#4a4c58'; g.fillRect(0, 0, w, w); e.fillStyle = '#000'; e.fillRect(0, 0, w, w);
      for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${R() < .5 ? '255,255,255' : '0,0,0'},${R() * .07})`; g.fillRect(R() * w, R() * w, 20 + R() * 40, 6 + R() * 10); }
      for (const [gg, a] of [[g, .5], [e, 1]]) { gg.save(); gg.translate(w / 2, w / 2); gg.strokeStyle = hc; gg.globalAlpha = a; gg.lineCap = 'round'; for (let i = 0; i < 12; i++) { gg.rotate(TAU / 12); gg.lineWidth = i % 2 ? 6 : 12; gg.beginPath(); gg.moveTo(i % 2 ? 250 : 190, 0); gg.lineTo(i % 2 ? 360 : 470, 0); gg.stroke(); } gg.lineWidth = 8; for (const r of [175, 395, 485]) { gg.beginPath(); gg.arc(0, 0, r, 0, TAU); gg.stroke(); } gg.restore(); }
      return { map: toTex(Mc, true, false), emissive: toTex(Ec, true, false) }; });
    const Mplz = new THREE.MeshStandardMaterial({ map: plazaTex.map, emissiveMap: plazaTex.emissive, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: .7 }); ctx.lights.push({ m: Mplz, base: 1.1 });
    B.cy(Mst, 8.0, 8.1, .2, 0, 0, 0, { seg: 64, ppu: .2 });
    B.add(new THREE.CircleGeometry(7.9, 64), Mplz, 0, .205, 0, { rx: -Math.PI / 2 });
    B.cy(Mst, 7.0, 7.2, .25, 0, .2, 0, { seg: 48, u: .12 }); B.cy(Mst, 6.4, 6.6, .25, 0, .45, 0, { seg: 48, u: .12 }); B.ring(Mtr, 6.62, .06, 0, .58, 0, { seg: 64, seg2: 5 });
    // Trommel mit Rundbogenfenstern
    const dr = 5.8, dh = 5.6, y0 = .7;
    const drum = facadeMat(ctx, facadeSet('sparkDrum' + hc, { wall: stone, wallTile: 5, fw: TAU * dr, fh: dh, cols: 12, rows: 1, lit: .85, seed: 6, top: .5, bottom: .5, side: 0, skip: x => x === 0 || x === 11, litCols: ['#ffd9a0', '#ffc27a', '#ffe4c0'], glass: '#1a2333', win: { w: .5, h: .85, y0: .08, arch: true, frame: '#e6dfcf', mull: 0, cross: false, sill: false }, ppu: 28 }), { k: 1.3 });
    B.cy(drum, dr, dr, dh, 0, y0, 0, { seg: 72 });
    for (let i = 0; i < 12; i++) { const a = i * TAU / 12 + TAU / 24 * 0; const x = Math.sin(a) * (dr + .05), z = Math.cos(a) * (dr + .05); if (i === 0) continue; B.bx(Mst, .5, dh - .2, .42, x, y0 + .1, z, { r: .06, ry: a, ppu: .3 }); }
    B.cy(Mst, dr + .35, dr + .35, .35, 0, y0 + dh, 0, { seg: 72, u: .12 }); B.ring(Mtr, dr + .36, .07, 0, y0 + dh + .08, 0, { seg: 72, seg2: 5 }); B.cy(Mst, dr + .2, dr + .2, .3, 0, y0, 0, { seg: 72, u: .12 });
    // Portal
    const dz = dr;
    B.bx(M.iron, 2.6, 3.9, .2, 0, y0, dz - .05, { r: .04 }); const dt = doorTex('sparkDoor', '#6a432a'), gl = new THREE.MeshStandardMaterial({ map: dt.map, emissiveMap: dt.emissive, emissive: 0xffffff, emissiveIntensity: 1.3, roughness: .5, transparent: true, alphaTest: .5 }); ctx.lights.push({ m: gl, base: 1.3 }); B.plane(gl, 2.2, 3.5, 0, y0 + 1.75, dz + .06);
    for (const s of [-1, 1]) { B.cy(Mst, .3, .34, 4.6, s * 1.6, y0, dz + 1.5, { seg: 18, u: .5 }); B.cy(Mst, .42, .42, .25, s * 1.6, y0 + 4.6, dz + 1.5, { seg: 14 }); B.cy(Mst, .42, .42, .2, s * 1.6, y0, dz + 1.5, { seg: 14 }); }
    B.bx(Mst, 4.4, .35, 2.2, 0, y0 + 4.85, dz + 1.2, { r: .06, ppu: .25 }); B.bx(Mtr, 4.3, .08, 2.1, 0, y0 + 4.8, dz + 1.2, { nocast: true });
    B.add(new THREE.CylinderGeometry(.01, 1.6, .01), Mst, 0, 0, 0); // (leer)
    stairs(B, Mst, 3.6, 3, .15, .5, 0, dz + 2.2, .55, { ppu: .25 });
    pool(ctx, 0, dz + 3.4, 6, 4.2, 0xffcf8a, .55, .62);
    // Kuppel mit Rippen
    const dy = y0 + dh + .35, DR = 5.9, DH = 4.6, prof = []; for (let k = 0; k <= 20; k++) { const a = k / 20 * Math.PI / 2; prof.push([Math.max(.001, Math.cos(a) * DR), Math.sin(a) * DH]); }
    const lg = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1])), 64); const uvv = lg.attributes.uv; for (let i = 0; i < uvv.count; i++) uvv.setXY(i, uvv.getX(i) * 6, uvv.getY(i) * 3); B.add(lg, Mdome, 0, dy, 0);
    for (let k = 0; k < 16; k++) B.add(new THREE.TorusGeometry(DR + .06, .09, 6, 24, Math.PI / 2), Mbrass, 0, dy, 0, { ry: k * TAU / 16, sy: DH / DR });
    B.ring(Mbrass, DR * .5, .08, 0, dy + DH * .86, 0, { seg: 40, seg2: 6 }); B.ring(Mbrass, DR * .8, .09, 0, dy + DH * .55, 0, { seg: 48, seg2: 6 });
    // Laterne (Kuppelaufsatz)
    const ly = dy + DH - .1; B.cy(Mbrass, 1.1, 1.3, .3, 0, ly, 0, { seg: 24 });
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8; B.cy(Mbrass, .07, .07, 1.3, Math.cos(a) * .95, ly + .3, Math.sin(a) * .95, { seg: 6 }); }
    B.cy(emis(ctx, c, 1.6), .85, .85, 1.3, 0, ly + .3, 0, { seg: 16, nocast: true }); B.cy(Mbrass, 1.2, 1.2, .18, 0, ly + 1.6, 0, { seg: 24 }); B.cone(Mdome, 1.1, 1.0, 0, ly + 1.78, 0, { seg: 24 });
    // Garten
    const hal = [];
    for (let i = 0; i < 10; i++) { const a = i * TAU / 10 + .3, x = Math.sin(a) * 7.1, z = Math.cos(a) * 7.1; if (Math.abs(z - 7.1) < 1.8 && Math.abs(x) < 2) continue; lampPost(B, M, x, z, 2.6, hal); }
    for (const [x, z] of [[8.6, -6.6], [-8.6, -6.6], [9.2, 1.2], [-9.2, 1.2], [0, -9.4]]) conifer(B, M, x, z, 1.5, 3 + (x | 0));
    for (let i = 0; i < 14; i++) { const a = i * TAU / 14 + .15; if (Math.abs(Math.sin(a)) < .3 && Math.cos(a) > 0) continue; bush(B, M, Math.sin(a) * 8.9, Math.cos(a) * 8.9, 1.0, i + 5, 0x3a7a46); }
    B.flush();
    // Kristall
    const gy = 18, gemG = new THREE.Group(); gemG.position.y = gy; ctx.g.add(gemG);
    const outer = new THREE.Mesh(new THREE.OctahedronGeometry(2.0, 0), (() => { const m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: .9, roughness: .08, metalness: .2, transparent: true, opacity: .82, flatShading: true }); ctx.lights.push({ m, base: .9 }); return m; })()); outer.scale.set(1, 1.55, 1); outer.castShadow = true; gemG.add(outer);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.0, 0), emis(ctx, 0xfff0e0, 3.2)); core.scale.set(.8, 1.3, .8); gemG.add(core);
    const ringM = emis(ctx, 0xffd7bf, 1.6), rings = [];
    for (const [R, tilt, sp] of [[3.7, .5, .8], [4.8, -.35, -.55]]) { const g = new THREE.Group(); g.rotation.x = tilt; g.add(new THREE.Mesh(new THREE.TorusGeometry(R, .05, 6, 64), ringM)); const arm = new THREE.Group(); g.add(arm); for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(.2, 10, 8), ringM); const a = i * TAU / 6; b.position.set(Math.cos(a) * R, Math.sin(a) * R, 0); arm.add(b); } gemG.add(g); rings.push([g, arm, sp, tilt]); }
    const beamM = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .3, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.14, .3, 8, 10, 1, true), beamM); beam.position.y = 13.4; ctx.g.add(beam);
    const sp = points(ctx, 40, { cy: 16, rad: 14 }), rr = rng(9), ph = Array.from({ length: 40 }, () => [rr(), rr(), 1.2 + rr() * 3.8, (rr() > .5 ? 1 : -1) * (.3 + rr() * .6)]);
    const hl = points(ctx, 2, { cy: gy, rad: 8 }); hl.set(0, 0, gy, 0, 9, c, .55); hl.set(1, 0, gy, 0, 4, 0xfff0e0, .7); hl.touch();
    ctx.anims.push((t, dt, rt) => {
      const on = Math.min(1, rt.level), sp2 = rt.level > .3 ? 1 : .15;
      gemG.rotation.y += dt * 1.3 * sp2; gemG.position.y = gy + Math.sin(t * 1.4) * .6; outer.rotation.y = t * .3;
      for (const [g, arm, s, tilt] of rings) { arm.rotation.z += dt * s * sp2; g.rotation.z = Math.sin(t * .4 * s) * .3; g.rotation.x = tilt + Math.sin(t * .7) * .25; }
      beamM.opacity = .3 * on * (.3 + .7 * SKY.lamp); hl.mat.uniforms.uOp.value = on * (.2 + .8 * SKY.lamp);
      for (let i = 0; i < 40; i++) { const [a, b, r0, w] = ph[i], k = (t * .09 + a) % 1, ang = b * TAU + t * w, r = r0 * (.35 + .65 * Math.sin(k * Math.PI) ** .5); sp.set(i, Math.cos(ang) * r, 12.5 + k * 9.5 + Math.sin(t + b * 9) * .4, Math.sin(ang) * r, .28 + .22 * b, i % 3 ? c : 0xfff0e0, Math.sin(k * Math.PI) * .9 * on); } sp.touch();
    });
    halos(ctx, hal, .9);
    ctx.w = 15; ctx.d = 15; ctx.h = 23;
  },

  pulse(ctx) {
    const c = ctx.col, B = batch(ctx), M = commonMats(ctx), hc = hx(c);
    const conc = concreteSet('conc_a', { base: '#9aa0aa', seed: 71 }), Mc = stdSet(conc, { bumpScale: 1.2 });
    const rockT = (() => { const cc = mkCanvas(256, 256), g = cc.getContext('2d'), nz = noise(128, 77, 5, 4), im = g.createImageData(256, 256); for (let i = 0; i < 256 * 256; i++) { const v = 105 + nz[((i / 256 | 0) >> 1) * 128 + ((i % 256) >> 1)] * 100; im.data[i * 4] = v; im.data[i * 4 + 1] = v * .98; im.data[i * 4 + 2] = v * 1.04; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); return cmat('rockTex', () => ({ map: toTex(cc), bump: toTex(cc, false) })); })();
    const Mrock = new THREE.MeshStandardMaterial({ map: rockT.map, bumpMap: rockT.bump, bumpScale: 2, roughness: .95, metalness: 0, flatShading: true });
    const Mtr = emis(ctx, c, 2.0), Mcu = std(new THREE.Color(0x3a8f78).lerp(c, .2), { roughness: .5, metalness: .6 });
    // Fels und Plattform
    const r = rng(17);
    B.cy(Mrock, 5.7, 6.4, .5, 0, 0, 0, { seg: 28, u: .3 });
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU + r() * .3, d = 5 + r() * 1.3, s = .9 + r() * 1.3; B.add(new THREE.IcosahedronGeometry(s, 0), Mrock, Math.cos(a) * d, s * .3, Math.sin(a) * d, { sy: .7, ry: r() * 3, rz: r() * .4 }); }
    B.cy(Mc, 4.6, 4.8, .5, 0, .4, 0, { seg: 40, u: .2 }); B.cy(Mc, 4.1, 4.2, .2, 0, .9, 0, { seg: 40, u: .2 });
    for (let i = 0; i < 32; i++) { const a = i / 32 * TAU; B.cy(M.iron, .04, .04, .9, Math.cos(a) * 4.0, 1.1, Math.sin(a) * 4.0, { seg: 5 }); }
    B.ring(M.iron, 4.0, .05, 0, 1.95, 0, { seg: 48, seg2: 5 }); B.ring(M.iron, 4.0, .04, 0, 1.55, 0, { seg: 48, seg2: 5 });
    // Turm: Drehkoerper mit gemalter Haut (Streifen, Fenster, EKG-Band)
    const tex = cmat('towerTex' + hc, () => { const w = 512, h = 1024, Mc2 = mkCanvas(w, h), Ec = mkCanvas(w, h), g = Mc2.getContext('2d'), e = Ec.getContext('2d'), R = rng(3);
      g.fillStyle = '#eceff3'; g.fillRect(0, 0, w, h); e.fillStyle = '#000'; e.fillRect(0, 0, w, h);
      // v=0 ist die Spitze (oben) wenn Lathe-v von unten waechst: hier v waechst nach oben, Canvas-y waechst nach unten -> unten = Fuss
      const band = (v0, v1, col) => { g.fillStyle = col; g.fillRect(0, (1 - v1) * h, w, (v1 - v0) * h); };
      const dark = new THREE.Color(c).multiplyScalar(.55), mid = '#' + dark.getHexString();
      band(.0, .06, '#5a6070'); band(.2, .36, mid); band(.52, .68, mid); band(.82, .93, mid);
      for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${R() < .5 ? '255,255,255' : '40,45,60'},${R() * .06})`; g.fillRect(R() * w, R() * h, 4 + R() * 30, 2 + R() * 60); }
      for (let i = 0; i < 50; i++) { const x = R() * w, y0 = R() * h * .8, l = 60 + R() * 200, gr = g.createLinearGradient(0, y0, 0, y0 + l); gr.addColorStop(0, 'rgba(30,40,40,.22)'); gr.addColorStop(1, 'rgba(30,40,40,0)'); g.fillStyle = gr; g.fillRect(x, y0, 3 + R() * 6, l); }
      // Fenster
      for (const [v, u] of [[.15, .0], [.27, .25], [.43, .5], [.6, .75], [.74, .0], [.87, .25], [.15, .5], [.43, 0], [.6, .25], [.74, .5], [.87, .75], [.27, .75]]) { const x = u * w + w * .02, y = (1 - v) * h - 30; g.fillStyle = '#1b2436'; g.beginPath(); g.moveTo(x, y + 60); g.lineTo(x, y + 14); g.arc(x + 12, y + 14, 12, Math.PI, 0); g.lineTo(x + 24, y + 60); g.fill(); g.strokeStyle = '#8a8f9c'; g.lineWidth = 3; g.stroke(); if (R() < .85) { e.fillStyle = '#ffd9a0'; e.beginPath(); e.moveTo(x, y + 60); e.lineTo(x, y + 14); e.arc(x + 12, y + 14, 12, Math.PI, 0); e.lineTo(x + 24, y + 60); e.fill(); e.fillStyle = '#000'; e.fillRect(x + 11, y, 2, 60); } }
      // EKG-Band
      const ey = (1 - .46) * h; for (const [gg, a] of [[g, .6], [e, 1]]) { gg.strokeStyle = hc; gg.globalAlpha = a; gg.lineWidth = 6; gg.lineJoin = 'round'; if (a === 1) { gg.shadowColor = hc; gg.shadowBlur = 14; } gg.beginPath(); gg.moveTo(0, ey); let x = 0; while (x < w) { gg.lineTo(x + 30, ey); gg.lineTo(x + 40, ey - 14); gg.lineTo(x + 50, ey); gg.lineTo(x + 58, ey + 12); gg.lineTo(x + 66, ey - 70); gg.lineTo(x + 76, ey + 40); gg.lineTo(x + 86, ey); gg.lineTo(x + 104, ey - 18); gg.lineTo(x + 120, ey); x += 128; } gg.stroke(); gg.shadowBlur = 0; gg.globalAlpha = 1; }
      return { map: toTex(Mc2, true, false), emissive: toTex(Ec, true, false) }; });
    const Mtw = new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.emissive, emissive: 0xffffff, emissiveIntensity: 1.3, roughness: .75, metalness: 0 }); ctx.lights.push({ m: Mtw, base: 1.3 });
    const prof = []; for (let k = 0; k <= 24; k++) { const t = k / 24; prof.push([2.95 - 1.2 * t - .15 * Math.sin(t * Math.PI), 1.1 + t * 15.9]); }
    B.add(new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(p[0], p[1] - 1.1)), 48), Mtw, 0, 1.1, 0);
    // Tuer
    B.bx(M.iron, 1.1, 1.9, .3, 0, 1.1, 2.75, { r: .05, ry: 0 }); B.bx(emis(ctx, 0xffcf8a, 1.2), .8, 1.5, .1, 0, 1.2, 2.93, { nocast: true });
    // Galerie
    const gy = 17.0; for (let i = 0; i < 20; i++) { const a = i / 20 * TAU; B.bx(Mc, .35, .5, .5, Math.cos(a) * 1.95, gy - .5, Math.sin(a) * 1.95, { ry: -a + Math.PI / 2, r: .03 }); }
    B.cy(Mc, 2.9, 2.5, .3, 0, gy, 0, { seg: 40, u: .2 }); B.cy(Mc, 2.92, 2.92, .1, 0, gy + .3, 0, { seg: 40, u: .2 });
    for (let i = 0; i < 26; i++) { const a = i / 26 * TAU; B.cy(M.iron, .035, .035, .95, Math.cos(a) * 2.75, gy + .4, Math.sin(a) * 2.75, { seg: 5 }); }
    B.ring(M.iron, 2.75, .05, 0, gy + 1.35, 0, { seg: 48, seg2: 5 }); B.ring(M.iron, 2.75, .03, 0, gy + .9, 0, { seg: 48, seg2: 5 });
    B.ring(Mtr, 2.93, .05, 0, gy + .36, 0, { seg: 48, seg2: 5 });
    // Laternenhaus
    const ly = gy + .4; B.cy(M.iron, 1.65, 1.65, .25, 0, ly, 0, { seg: 24 });
    const glass = glassMat(0xbfe6ff, .16); const gm = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, 2.2, 24, 1, true), glass); gm.position.y = ly + 1.35; ctx.g.add(gm);
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; B.bx(M.iron, .09, 2.2, .09, Math.cos(a) * 1.46, ly + .25, Math.sin(a) * 1.46, { ry: -a }); }
    B.cy(M.iron, 1.55, 1.55, .12, 0, ly + 2.45, 0, { seg: 24 });
    const lamp = emis(ctx, 0xfff5d0, 3.4); B.cy(lamp, .35, .35, 1.4, 0, ly + .6, 0, { seg: 12, nocast: true });
    const lens = emis(ctx, c, 1.8); for (let i = 0; i < 5; i++) B.ring(lens, .8, .07, 0, ly + .5 + i * .32, 0, { seg: 24, seg2: 6 });
    B.cy(glassMat(0xffffff, .22), .8, .8, 1.7, 0, ly + .45, 0, { seg: 20, nocast: true });
    B.cone(Mcu, 1.9, 1.3, 0, ly + 2.5, 0, { seg: 24 }); B.sp(Mcu, .2, 0, ly + 3.9, 0, { seg: 10 }); B.cy(M.steel, .03, .03, 1.2, 0, ly + 4.0, 0, { seg: 5 });
    B.ring(Mcu, 1.5, .1, 0, ly + 2.5, 0, { seg: 24, seg2: 6 });
    // Wärterhaus (kleine Huette)
    const hut = plasterSet('plaster_cream', { base: '#e3d6bb', seed: 51 }); const Mh = stdSet(hut, { bumpScale: 1.2 });
    B.bx(Mh, 2.2, 1.5, 1.7, 4.1, .5, 2.7, { r: .05, ry: -.5, ppu: .3 }); B.gable({ roof: Mcu, ridge: M.iron, gable: Mh }, 2.4, 2.2, .8, 4.1, 2.0, 2.7, { over: .2, overZ: .2, t: .1, ppu: .4, gppu: .3 });
    B.bx(emis(ctx, 0xffd9a0, 1.4), .5, .5, .06, 3.75, 1.1, 3.6, { nocast: true, ry: -.5 });
    const hal = [[3.7, 1.5, 3.6, 2.0, 0xffd9a0, .6]]; lampPost(B, M, -3.2, 3.2, 2.2, hal); lampPost(B, M, 1.6, 3.8, 2.2, hal);
    B.flush();
    // Strahl
    const bm = new THREE.MeshBasicMaterial({ color: c, alphaMap: fadeTex(), transparent: true, opacity: .4, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const bm2 = bm.clone(); bm2.opacity = .55;
    const beam = new THREE.Group(); beam.position.y = ly + 1.35; ctx.g.add(beam);
    for (const s of [1, -1]) { const L = 26, cone = new THREE.Mesh(new THREE.ConeGeometry(5.0, L, 28, 1, true), bm); cone.rotation.z = s * Math.PI / 2; cone.position.x = s * L / 2; beam.add(cone); const core = new THREE.Mesh(new THREE.ConeGeometry(1.5, L * .85, 18, 1, true), bm2); core.rotation.z = s * Math.PI / 2; core.position.x = s * L * .425; beam.add(core); }
    const flare = points(ctx, 2, { cy: ly + 1.35, rad: 8 }); flare.set(0, 0, ly + 1.35, 0, 9, 0xfff5d0, .8); flare.set(1, 0, ly + 1.35, 0, 5, c, .7); flare.touch();
    // Herzschlag-Ring am Boden
    const hm = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const hr = new THREE.Mesh(new THREE.RingGeometry(1, 1.07, 64), hm); hr.rotation.x = -Math.PI / 2; hr.position.y = .15; ctx.g.add(hr);
    halos(ctx, hal, .9);
    ctx.anims.push((t, dt, rt) => {
      const on = rt.level > .3; beam.rotation.y += dt * (on ? 1.1 : .25); beam.visible = on; const lv = Math.min(1, rt.level), fl = (.3 + .7 * SKY.lamp);
      bm.opacity = .27 * fl; bm2.opacity = .38 * fl; flare.mat.uniforms.uOp.value = lv * (.2 + .8 * SKY.lamp);
      const ph = (t % 2.4) / 2.4, pulse = ph < .12 ? ph / .12 : ph < .22 ? 1 - (ph - .12) / .1 * .5 : ph < .32 ? .5 + (ph - .22) / .1 * .5 : Math.max(0, 1 - (ph - .32) / .5);
      const k = (t % 2.4) / 2.4; hr.scale.setScalar(4.8 + k * 9); hm.opacity = (1 - k) ** 1.6 * .5 * lv * (on ? 1 : .2);
    });
    ctx.w = 7; ctx.d = 7; ctx.h = 24;
  },
};
