/* Geraete-Gebaeude Teil A (ohne Notebook): GPU-Turm, Server-Halle, Mini-PC, 3D-Drucker, Platine, Router-Mast, Globus. Vertrag und Animationen wie in c3build_a.js. */
import { THREE, Col, clamp, lerp, rng, TEX, glowTex } from './c3kit.js';
import { Acc, MAT, emis, facadeMat, wallBox, halo, lightCone, pool } from './c3a_kit.js';
import { seg, rail, tree, bush, planter, hvac, lamp, bollard, solar, mast, pipeRun } from './c3a_props.js';
import { ctex, neonTex, claudeMark, fbm } from './c3a_tex.js';

/* Ventilator-Laufrad (Gruppe, dreht um z): n gewoelbte Schaufeln, Nabe, Aussenring. Rueckgabe Gruppe. */
export function rotor(ctx, r, n, bladeMat, hubMat, ringMat) {
  const g = new THREE.Group(), A = new Acc(ctx, g), bl = new THREE.BoxGeometry(r * .62, r * .5, r * .035, 2, 2, 1).rotateX(.55);
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; A.geo(bladeMat, bl, Math.cos(a) * r * .58, Math.sin(a) * r * .58, 0, { rot: [0, 0, a + .35], cast: false, uv: 'native' }); }
  A.cyl(hubMat, r * .24, r * .24, r * .12, 0, -r * .06, 0, { seg: 20, rot: [Math.PI / 2, 0, 0], cast: false }); if (ringMat) A.torus(ringMat, r * .97, r * .035, 0, 0, 0, { rot: [0, 0, 0], cast: false });
  A.flush(); return g;
}
/* Rahmen fuer Lueftergitter: Ring + Speichen */
function grille(A, m, r, x, y, z, spokes = 6) { A.torus(m, r, .06, x, y, z, { rot: [0, 0, 0], cast: false }); for (let i = 0; i < spokes; i++) A.box(m, r * 1.9, .05, .05, x, y, z, { rot: [0, 0, i * Math.PI / spokes], cast: false }); }

export const DEV = {
  /* ===== GPU-Turm: stehende Grafikkarte ===== */
  gpu(ctx) {
    const c = ctx.col, A = new Acc(ctx), W = 13, D = 13, H = 26;
    const shroud = MAT.metal(0x6b7894, { metalness: .4, roughness: .5 }), shroudD = MAT.metal(0x3d4760, { metalness: .4, roughness: .45 }), plate = MAT.metal(0xb9c2d4, { roughness: .45, metalness: .7 }), gold = MAT.paint(0xd9b04a, { metalness: .9, roughness: .3 });
    const copper = MAT.paint(0xc8793f, { metalness: .85, roughness: .32 }), black = MAT.matte(0x0a0d16, { roughness: .6 }), pcb = MAT.matte(0x0d3b2c, { roughness: .45 });
    const strip = emis(ctx, c, 1.5), stripW = emis(ctx, 0xffffff, 1.3), amber = emis(ctx, 0xffb347, 1.8);
    /* Sockel = PCIe-Steckplatz */
    A.box(black, 13.8, .9, 14, 0, 0, 0, { r: .12 }); A.box(MAT.matte(0x1a2133), 13.0, .3, 13.2, 0, .9, 0, { r: .05 });
    for (let i = 0; i < 24; i++) A.box(gold, .3, .5, .12, -5.75 + i * .5 + (i > 10 ? .8 : 0), .35, 7.02, { cast: false });
    A.box(MAT.paint(0x2a3550), 1.2, .55, 1.4, 6.2, .8, 6.7, { r: .08 });                            // Halteklammer
    /* Hauptkoerper (Verkleidung) */
    A.box(shroud, 12.4, 24.2, 12.2, 0, 1.2, 0, { r: .55, seg: 3 });
    A.box(shroudD, 12.9, .5, 12.7, 0, 25.4, 0, { r: .2 }); A.box(shroudD, 12.9, .5, 12.7, 0, .9, 0, { r: .2 });
    for (let i = 0; i < 5; i++) A.box(shroudD, 12.5, .08, .15, 0, 4.2 + i * 5.3, 6.18, { cast: false });                      // Fugen
    /* Lueftermulden vorn */
    const ys = [6.2, 13.7, 21.2]; const wellM = MAT.matte(0x0c1222, { roughness: .8 });
    ys.forEach(y => { A.box(MAT.metal(0x8794b0, { metalness: .4 }), 8.4, 8.4, .12, 0, y - 4.2, 6.1, { r: .5, seg: 3 }); A.cyl(wellM, 3.55, 3.55, .1, 0, y, 6.13, { seg: 40, rot: [Math.PI / 2, 0, 0], cast: false }); A.torus(MAT.metal(0xc3ccdc), 3.6, .16, 0, y, 6.2, { rot: [0, 0, 0], seg: 48 }); A.torus(strip, 3.35, .06, 0, y, 6.26, { rot: [0, 0, 0], seg: 48, cast: false }); grille(A, MAT.metal(0x8892a8), 3.3, 0, y, 6.62, 4); });
    /* senkrechte RGB-Streifen und Querlichter */
    for (const sx of [-1, 1]) A.box(strip, .22, 22, .1, sx * 5.75, 2.4, 6.22, { cast: false, r: .04 });
    for (const y of [9.95, 17.45]) A.box(stripW, 9.8, .07, .1, 0, y, 6.24, { cast: false });
    /* Logo/Schriftzug oben */
    const lt = neonTex([{ t: 'GPU', color: '#' + c.getHexString(), core: '#fff', px: 190, w: 800 }], 512, 256), lm = new THREE.MeshStandardMaterial({ color: 0x050810, emissive: 0xffffff, emissiveMap: lt, emissiveIntensity: 1.5 }); ctx.lights.push({ m: lm, base: 1.5 });
    A.plane(lm, 5.2, 1.3, 0, 1.55, 6.3, { cast: false, uv: 'native' });
    /* Seite rechts: Kuehlrippen, links: Leuchtschlitze */
    for (let i = 0; i < 34; i++) A.box(plate, .7, 21.6, .09, 6.55, 1.9, -5.4 + i * .32, { cast: false }); A.box(MAT.metal(0x6a7488), .3, 22, 11.4, 6.25, 1.8, 0, { r: .05 });
    for (let i = 0; i < 6; i++) A.box(strip, .12, 20.5, .35, -6.25, 2.3, -4.2 + i * 1.7, { cast: false });
    /* Rueckseite: Backplate mit Logo */
    A.box(plate, 12.0, 23.4, .3, 0, 1.5, -6.2, { r: .06 }); for (let i = 0; i < 6; i++) A.box(MAT.matte(0x1a2133), 10.4, .35, .1, 0, 3.5 + i * 3.4, -6.4, { cast: false });
    A.plane(lm, 6, 3, 0, 12.5, -6.45, { cast: false, uv: 'native', rot: [0, Math.PI, 0] });
    /* Heatpipes + 12VHPWR-Stecker oben */
    for (let i = 0; i < 4; i++) { const x = -4.5 + i * 3; A.tube(copper, [[x, 25.6, -3], [x, 27.2, -3], [x, 27.7, -2], [x, 27.7, 2], [x, 27.2, 3], [x, 25.6, 3]], .32, { radial: 10, segs: 40 }); }
    A.box(black, 3.2, 1.3, 1.6, 4.3, 25.9, -4.0, { r: .12 }); for (let i = 0; i < 12; i++) A.box(gold, .16, .1, .1, 3.2 + (i % 6) * .43, 27.2, -4.0 + (i < 6 ? -.3 : .3), { cast: false }); A.box(amber, 2.6, .08, .05, 4.3, 26.6, -3.18, { cast: false });
    A.tube(MAT.matte(0x151a28, { roughness: .8 }), [[5.4, 26.2, -4.6], [7.2, 27, -6.5], [8.8, 20, -9.2], [8.9, 8, -8.5], [8.3, 1, -7.4]], .38, { radial: 10, segs: 60 });
    for (const [x, y, z] of [[7.2, 27, -6.5], [8.8, 20, -9.2], [8.9, 8, -8.5]]) A.torus(MAT.paint(0xe6e9f2), .42, .08, x, y, z, { rot: [Math.PI / 2, 0, 0], cast: false });
    A.box(MAT.paint(0x1d2438), 6, 2.2, 3.5, 8, 0, -7.6, { r: .15 }); A.box(amber, .5, .12, .06, 8, 1.3, -5.8, { cast: false });
    A.flush();
    /* Ventilatoren (drehen) */
    const bladeM = MAT.paint(0x4a5778, { metalness: .3, roughness: .45 }), rotors = ys.map(y => { const r = rotor(ctx, 3.3, 9, bladeM, MAT.metal(0xaab4c8), strip); r.position.set(0, y, 6.3); ctx.g.add(r); return r; });
    /* heisse Luft ueber dem Turm */
    const puffs = [...Array(5)].map((_, i) => { const s = halo(ctx, 0xffb070, 4, 0, 28, -2, 0); s.userData.p = i / 5; return s; });
    const hue = new Col(); const base = c.clone(); const hsl = {}; base.getHSL(hsl);
    ctx.anims.push((t, dt, rt) => {
      const sp = .3 + (rt.gpu || 0) / 100 * 14 + (rt.busy ? 4 : 0); rotors.forEach((r, i) => r.rotation.z -= dt * sp * (rt.level > .5 ? 1 : 0) * (i % 2 ? 1 : 1.07));
      const k = clamp((rt.gpu || 0) / 100, 0, 1) + (rt.busy ? .3 : 0);
      puffs.forEach(s => { s.userData.p = (s.userData.p + dt * (.12 + k * .2)) % 1; const p = s.userData.p; s.position.set(Math.sin(p * 6 + s.id) * .8, 27.5 + p * 8, -2 + p * 2); s.scale.setScalar(3 + p * 5); s.material.opacity = (1 - p) * .16 * k * (rt.level > .5 ? 1 : 0); });
    });
    ctx.w = W; ctx.d = D; ctx.h = 27;
  },

  /* ===== Server-Halle: Rack-Fensterwand, Dachanlagen, Ladetor ===== */
  server(ctx) {
    const c = ctx.col, A = new Acc(ctx), W = 28, D = 13;
    const conc = MAT.concrete(0xb3bacb), concD = MAT.concrete(0x7d869b), metal = MAT.metal(0xb7c0d2), steel = MAT.paint(0x2a3550, { metalness: .6, roughness: .4 }), dark = MAT.matte(0x0d1220);
    const trim = emis(ctx, c, 1.3), amber = emis(ctx, 0xffb347, 1.8), green = emis(ctx, 0x34d399, 2), wallp = emis(ctx, 0xfff0d0, 2.0);
    /* Rack-Wand: Textur mit blinkenden LEDs */
    const cols = 12, RW = 1536, RH = 400, st = [], r = rng(11); for (let i = 0; i < cols * 16 * 4; i++) st.push(r());
    const emc = document.createElement('canvas'); emc.width = RW; emc.height = RH; const emt = new THREE.CanvasTexture(emc); emt.colorSpace = THREE.SRGBColorSpace; emt.anisotropy = 4; const cw = '#' + c.getHexString();
    const drawEm = (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, RW, RH); const rw = RW / cols;
      for (let i = 0; i < cols; i++) {
        g.fillStyle = 'rgba(255,240,210,.22)'; g.fillRect(i * rw + 10, 10, rw - 20, 8);
        for (let u = 0; u < 16; u++) {
          const y = 28 + u * 22, base = i * 64 + u * 4;
          for (let k = 0; k < 4; k++) { const v = st[base + k]; if (v < .18) continue; g.fillStyle = v > .93 ? '#ffb347' : v > .8 ? '#fff' : v > .5 ? cw : '#34d399'; g.fillRect(i * rw + 16 + k * 9, y + 5, 6, 6); }
          g.fillStyle = 'rgba(160,190,255,.16)'; g.fillRect(i * rw + 60, y + 4, rw - 82, 8);
        }
      }
    };
    drawEm(emc.getContext('2d'));
    const rackMap = ctex(RW, RH, (g) => { g.fillStyle = '#080c16'; g.fillRect(0, 0, RW, RH); const rw = RW / cols; for (let i = 0; i < cols; i++) { g.fillStyle = '#161d30'; g.fillRect(i * rw + 6, 6, rw - 12, RH - 12); for (let u = 0; u < 16; u++) { g.fillStyle = '#2b3550'; g.fillRect(i * rw + 12, 24 + u * 22, rw - 24, 19); g.fillStyle = '#0c1020'; g.fillRect(i * rw + 60, 28 + u * 22, rw - 80, 11); } } const gr = g.createLinearGradient(0, 0, RW, RH); gr.addColorStop(0, 'rgba(170,200,255,.0)'); gr.addColorStop(.5, 'rgba(170,200,255,.12)'); gr.addColorStop(1, 'rgba(170,200,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, RW, RH); }, { repeat: false });
    const rackM = new THREE.MeshStandardMaterial({ color: 0xffffff, map: rackMap, emissive: 0xffffff, emissiveMap: emt, emissiveIntensity: 1.25, roughness: .25, metalness: .3 }); ctx.lights.push({ m: rackM, base: 1.25 });
    A.box(MAT.pave(0x8a93a6), 29.4, .5, 14.4, 0, 0, 0, { r: .12 }); A.box(conc, 28, 9, 13, 0, .5, 0, { r: .25 });
    A.plane(rackM, 25.6, 6.4, 0, 2.6, 6.58, { uv: 'native', cast: false });
    for (let i = 0; i <= 12; i++) A.box(steel, .24, 6.8, .26, -12.8 + i * 25.6 / 12, 2.4, 6.6, { cast: false }); A.box(steel, 26.2, .3, .3, 0, 2.3, 6.62, { r: .05 }); A.box(steel, 26.2, .3, .3, 0, 8.9, 6.62, { r: .05 });
    // Sockel-Lueftung unten
    for (let i = 0; i < 6; i++) A.box(MAT.louver(0xb4bccc), 3.6, 1.2, .1, -10.4 + i * 4.2, .8, 6.55, { uv: 'native', cast: false });
    // Gesims + Lichtband
    A.box(conc, 28.7, .45, 13.7, 0, 9.5, 0, { r: .12 }); A.box(trim, 28.8, .09, 13.8, 0, 9.0, 0, { cast: false }); A.box(trim, 28.8, .09, 13.8, 0, 9.7, 0, { cast: false });
    A.box(conc, 28.3, .7, .3, 0, 9.95, 6.7, { r: .05 }); A.box(conc, 28.3, .7, .3, 0, 9.95, -6.7, { r: .05 }); A.box(conc, .3, .7, 13.3, 14.0, 9.95, 0, { r: .05 }); A.box(conc, .3, .7, 13.3, -14.0, 9.95, 0, { r: .05 });
    const DK = 9.98; A.box(MAT.pave(0x6a7388), 27.6, .06, 12.6, 0, DK - .03, 0, { cast: false });
    // Ladetor links, Mannstuer rechts
    A.box(MAT.matte(0x3a4258), 3.6, 3.2, .16, -14.05, .5, 2.0, { rot: [0, Math.PI / 2, 0], cast: false }); for (let i = 0; i < 8; i++) A.box(MAT.metal(0x8f9ab0), 3.4, .05, .08, -14.1, 1 + i * .38, 2.0, { rot: [0, Math.PI / 2, 0], cast: false });
    A.box(MAT.paint(0xf2c200, { metalness: .1 }), .1, 3.4, 4.0, -14.12, .5, 2.0, { cast: false }); A.box(conc, 2.0, .3, 4.2, -15.0, 4.0, 2.0, { r: .08 }); A.cyl(metal, .1, .1, 3.5, -15.8, .5, .2, { seg: 8 }); A.cyl(metal, .1, .1, 3.5, -15.8, .5, 3.8, { seg: 8 });
    A.box(MAT.matte(0x2f3850), 1.6, 3, .14, 11.2, .5, 6.55, { cast: false }); A.box(green, 1.2, .3, .08, 11.2, 3.7, 6.6, { cast: false });
    // Wandlampen (Lichtkegel nach unten)
    for (const x of [-8, 0, 8]) { A.box(metal, .5, .25, .5, x, 8.4 - .2, 6.9, { r: .05 }); A.sph(wallp, .15, x, 8.0, 7.0, { seg: 8, cast: false }); lightCone(ctx, 0xfff0d0, .3, 2.6, 4.5, x, 0, 7.5, .07); }
    // Dach: Kuehlmaschinen mit Ventilatoren
    const fans = []; const chill = MAT.paint(0xc4ccdc, { metalness: .4, roughness: .55 });
    [-9.5, -2.5, 4.5].forEach((x, i) => { A.box(chill, 5.4, 2.0, 3.8, x, DK, -1.4, { r: .12 }); A.box(MAT.louver(0xb4bccc), 5.0, 1.5, .08, x, DK + .25, .55, { uv: 'native', cast: false }); [-1.3, 1.3].forEach(dx => { A.cyl(dark, 1.0, 1.0, .08, x + dx, DK + 2.0, -1.4, { seg: 20, cast: false }); A.torus(metal, 1.02, .06, x + dx, DK + 2.06, -1.4, { rot: [Math.PI / 2, 0, 0], seg: 24, cast: false }); }); });
    // Kuehlturm
    A.box(MAT.paint(0x8ea0be, { metalness: .3 }), 4.2, 3.2, 4.2, 10.5, DK, -2.6, { r: .15 }); A.box(MAT.louver(0xcfd6e4), 4.0, 2.6, .08, 10.5, DK + .3, -.45, { uv: 'native', cast: false }); A.cyl(dark, 1.6, 1.6, .1, 10.5, DK + 3.2, -2.6, { seg: 24, cast: false }); A.torus(metal, 1.7, .1, 10.5, DK + 3.25, -2.6, { rot: [Math.PI / 2, 0, 0], seg: 24, cast: false });
    // Schornsteine (gestreift) + Rohre
    for (const x of [-12, 12.4]) { A.cyl(MAT.paint(0xe8ecf4), .9, 1.15, 5.6, x, DK, 3.4, { seg: 16 }); A.torus(MAT.paint(0xdc2626), 1.0, .3, x, DK + 1.4, 3.4, { seg: 20 }); A.torus(MAT.paint(0xdc2626), .95, .3, x, DK + 3.6, 3.4, { seg: 20 }); }
    pipeRun(A, [[-9.5, DK + 1.5, 0.6], [-9.5, DK + 1.5, 3.0], [4.5, DK + 1.5, 3.0], [4.5, DK + 1.5, .6]], .22, MAT.paint(0xdfe4ee, { metalness: .2 }));
    pipeRun(A, [[-2.5, DK + 1.4, .6], [-2.5, DK + 1.4, 3.0]], .22, MAT.paint(0xdfe4ee, { metalness: .2 })); pipeRun(A, [[4.5, DK + 1.5, 3.0], [10.5, DK + 1.5, 3.0], [10.5, DK + .5, -.6]], .2, MAT.paint(0x4aa3ff, { metalness: .2 }));
    // Kabelrinne zum Boden + Schaltschraenke
    A.box(MAT.grate(0x8d97ab), .6, .08, 9, 4, DK + .3, 4.8, { cast: false }); for (let i = 0; i < 4; i++) A.box(MAT.paint(0x4b5876), .9, 2.2, .7, -1.5 + i * 1.1, .5, -6.95, { r: .06 });
    // Satellitenschuessel
    A.cyl(metal, .1, .14, 2.2, -5.5, DK, 4.2, { seg: 8 }); A.geo(MAT.paint(0xeef1f8, { metalness: .3 }), new THREE.SphereGeometry(1.1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), -5.5, DK + 3.0, 4.2, { rot: [-1.0, .3, 0], uv: 'native' });
    // Generator-Container seitlich
    A.box(MAT.paint(0x3a5a8c), 5, 2.6, 2.4, 17.2, 0, -3.5, { r: .1 }); for (let i = 0; i < 6; i++) A.box(MAT.louver(0xb4bccc), .7, 1.6, .06, 15.6 + i * .62, .6, -2.28, { uv: 'native', cast: false }); A.cyl(metal, .2, .2, 1.4, 18.6, 2.6, -3.5, { seg: 8 });
    lamp(A, ctx, 16.2, 6.0, 4.5, 0xffe2a8); lamp(A, ctx, -16.5, 6.4, 4.5, 0xffe2a8); bush(A, 12, 8.6, 6, 1.4, .1, 3); bush(A, -9, 8.6, 6, 1.4, .1, 4);
    A.flush();
    const bm = MAT.paint(0x1a2236); const f1 = [-9.5, -2.5, 4.5].flatMap(x => [-1.3, 1.3].map(dx => { const f = rotor(ctx, .95, 6, MAT.metal(0x9fb0cc), bm); f.rotation.x = -Math.PI / 2; f.position.set(x + dx, DK + 2.02, -1.4); ctx.g.add(f); return f; }));
    const ct = rotor(ctx, 1.55, 7, MAT.metal(0x9fb0cc), bm); ct.rotation.x = -Math.PI / 2; ct.position.set(10.5, DK + 3.22, -2.6); ctx.g.add(ct);
    let acc = 0; const ec = emc.getContext('2d');
    ctx.anims.push((t, dt, rt) => {
      const on = rt.level > .5, sp = on ? 6 : 0; f1.forEach((f, i) => f.rotation.z -= dt * sp * (i % 2 ? 1.1 : 1)); ct.rotation.z -= dt * sp * .7;
      acc += dt; if (acc > .28 && on) { acc = 0; for (let k = 0; k < 40; k++) { const j = (Math.random() * st.length) | 0; st[j] = Math.random(); } drawEm(ec); emt.needsUpdate = true; }
    });
    ctx.w = W; ctx.d = D; ctx.h = 15;
  },

  /* ===== Mini-PC: kleines Alu-Haus mit Fensterband, Dach-Luefter und Anschluss-Schlitzen ===== */
  mini(ctx) {
    const c = ctx.col, A = new Acc(ctx);
    const alu = MAT.metal(0xe4e9f4, { metalness: .35, roughness: .5 }), aluD = MAT.metal(0xaab4c8, { metalness: .4, roughness: .55 }), dark = MAT.matte(0x0d1220), conc = MAT.concrete(0xb7bdcb);
    const trim = emis(ctx, c, 1.4), warm = emis(ctx, 0xffd9a0, 1.6), led = emis(ctx, 0xffffff, 2.0), blue = emis(ctx, 0x7dd3fc, 1.8), green = emis(ctx, 0x34d399, 2.0);
    // Fensterband-Textur (warm, mit Silhouetten)
    const wt = ctex(512, 128, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); const r = rng(3); for (let i = 0; i < 5; i++) { const x = i * 100 + 6, gr = g.createLinearGradient(0, 8, 0, h - 8); gr.addColorStop(0, '#ffeccb'); gr.addColorStop(1, '#e0a050'); g.fillStyle = gr; g.fillRect(x, 8, 88, h - 16); g.fillStyle = 'rgba(40,20,0,.55)'; if (r() < .6) { g.fillRect(x + 14, 60, 30, 60); g.fillRect(x + 50, 76, 30, 44); } g.fillStyle = '#000'; g.fillRect(x + 43, 8, 3, h - 16); } }, { repeat: false });
    const wm = new THREE.MeshStandardMaterial({ color: 0x0a1020, emissive: 0xffffff, emissiveMap: wt, emissiveIntensity: 1.0, roughness: .2, metalness: .3 }); ctx.lights.push({ m: wm, base: 1.0 });
    A.box(conc, 11.2, .4, 11.2, 0, 0, 0, { r: .12 });
    A.box(alu, 10, 6.2, 10, 0, .4, 0, { r: .9, seg: 4 }); A.box(aluD, 10.3, .5, 10.3, 0, 6.6, 0, { r: .22 }); A.box(trim, 10.4, .08, 10.4, 0, 6.4, 0, { cast: false });
    // Fensterband vorn und seitlich
    A.plane(wm, 8.4, 2.3, 0, 2.5, 5.02, { uv: 'native', cast: false }); A.box(aluD, 8.8, .18, .2, 0, 4.7, 5.06, { r: .04 }); A.box(aluD, 8.8, .18, .2, 0, 1.25, 5.06, { r: .04 });
    A.plane(wm, 6.6, 2.3, 5.02, 2.5, 0, { uv: 'native', cast: false, rot: [0, Math.PI / 2, 0] });
    // Eingang mit Vordach
    A.box(MAT.matte(0x1b2236), 1.7, 2.6, .14, -3.4, .4, 5.04, { cast: false }); A.box(warm, 1.3, 2.2, .06, -3.4, .6, 5.1, { cast: false }); A.box(aluD, 2.6, .18, 1.6, -3.4, 3.2, 5.7, { r: .06 }); A.box(led, 2.4, .05, .08, -3.4, 3.15, 6.45, { cast: false });
    for (let i = 0; i < 2; i++) A.box(conc, 2.6, .12 * (2 - i), .7, -3.4, .4 - .0, 5.6 + i * .7, { r: .02 });
    // Anschluss-Schlitze (USB-C, Ethernet, Strom) an der Vorderseite rechts unten + Power-LED
    for (let i = 0; i < 3; i++) A.box(dark, .5, .22, .12, 3.1 + i * .9, 5.4 - .2 - 0, 5.0, { cast: false, r: .05 }); A.box(dark, .9, .4, .12, 5.0, 5.2, 5.0, { cast: false, r: .05 }); A.sph(green, .1, 4.3, 5.7, 5.05, { seg: 8, cast: false }); A.sph(led, .1, 3.8, 5.7, 5.05, { seg: 8, cast: false });
    // Dach: Luefterschacht mit Gitter + Antennen + Klima
    A.box(aluD, 4.4, 1.6, 4.4, 2, 7.1, 2, { r: .3 }); A.cyl(dark, 1.65, 1.65, .08, 2, 8.7, 2, { seg: 24, cast: false });
    for (let i = 0; i < 6; i++) A.box(alu, 3.4, .05, .06, 2, 8.76, 2, { rot: [0, i * Math.PI / 6, 0], cast: false }); A.torus(alu, 1.7, .08, 2, 8.75, 2, { rot: [Math.PI / 2, 0, 0], seg: 28, cast: false });
    for (const x of [-3.6, -2.6]) { A.cyl(alu, .07, .1, 2.6, x, 6.9, -3.2, { seg: 8 }); A.sph(blue, .12, x, 9.55, -3.2, { seg: 8, cast: false }); }
    hvac(A, ctx, -2.5, 6.9, 0.4, 2.4, 1.6, 1.1); planter(A, -3.5, 3.1, 2.2, 1.2, 6.9, 5);
    // Rohre an der Rueckseite, Poller
    A.cyl(alu, .12, .12, 6.2, -4.6, .4, -4.6, { seg: 8 }); for (let i = 0; i < 4; i++) bollard(A, ctx, -3.4 - 1.6 + i * 1.7 + 1.5, 8.2, 0x7dd3fc);
    tree(A, 7.3, 6.8, 1.2, 1.8, 3); lamp(A, ctx, 6.8, 6.4, 3.6, 0xffe2a8);
    A.flush();
    const f = rotor(ctx, 1.5, 7, MAT.metal(0x9fb0cc), MAT.matte(0x1a2236), trim); f.rotation.x = -Math.PI / 2; f.position.set(2, 8.5, 2); ctx.g.add(f);
    ctx.anims.push((t, dt, rt) => { f.rotation.z -= dt * (rt.level > .5 ? 7 : 0); });
    ctx.w = 10; ctx.d = 10; ctx.h = 11;
  },

  /* ===== 3D-Drucker: Gehaeuse mit Glasfront, Spulenhalter, Display, wachsendes Werkstueck ===== */
  printer(ctx) {
    const c = ctx.col, A = new Acc(ctx);
    const body = MAT.paint(0x3a4663, { metalness: .4, roughness: .45 }), alu = MAT.metal(0xc3ccdc), dark = MAT.matte(0x0d1220), bed = MAT.matte(0x1c2236, { roughness: .6 });
    const trim = emis(ctx, c, 1.4), led = emis(ctx, 0xfff0d0, 1.5), green = emis(ctx, 0x34d399, 2.0);
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xcfe0ff, transparent: true, opacity: .09, roughness: .04, metalness: 0, clearcoat: 1, depthWrite: false });
    // Display-Textur
    const dc = document.createElement('canvas'); dc.width = 256; dc.height = 128; const dt = new THREE.CanvasTexture(dc); dt.colorSpace = THREE.SRGBColorSpace; let lastPct = -2;
    const drawDisp = (pct, run) => { const g = dc.getContext('2d'); g.fillStyle = '#05080f'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#' + c.getHexString(); g.font = '700 30px system-ui'; g.fillText(run ? 'Druckt' : 'Bereit', 14, 40); g.font = '700 44px system-ui'; g.fillStyle = '#fff'; g.fillText(run ? Math.round(pct) + '%' : '--', 14, 92); g.fillStyle = '#233048'; g.fillRect(120, 70, 120, 14); g.fillStyle = '#' + c.getHexString(); g.fillRect(120, 70, 1.2 * (run ? pct : 0), 14); g.fillStyle = '#34d399'; g.beginPath(); g.arc(224, 30, 8, 0, 7); g.fill(); dt.needsUpdate = true; }; drawDisp(0, false);
    const dm = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: dt, emissiveIntensity: 1.2 }); ctx.lights.push({ m: dm, base: 1.2 });
    // Sockel mit Elektronik, Display
    A.box(body, 15, 2.2, 12, 0, 0, 0, { r: .35 }); A.box(alu, 15.2, .2, 12.2, 0, 2.1, 0, { r: .06 }); A.plane(dm, 3.6, 1.6, 4.6, 1.1, 6.03, { uv: 'native', cast: false }); A.box(dark, 4.0, 1.9, .06, 4.6, .15, 6.0, { r: .05, cast: false });
    A.box(MAT.louver(0xb4bccc), 3.2, 1.2, .06, -4.6, .5, 6.02, { uv: 'native', cast: false }); A.box(trim, 15.0, .12, .06, 0, 1.85, 6.02, { cast: false }); A.sph(green, .12, 1.4, 1.1, 6.05, { seg: 8, cast: false });
    // Rahmen + Glas
    const ZT = 11.6; for (const [x, z] of [[-7.3, -5.8], [7.3, -5.8], [-7.3, 5.8], [7.3, 5.8]]) A.box(body, .6, ZT - 2.3, .6, x, 2.3, z, { r: .15 });
    A.box(glass, 14.6, ZT - 2.4, .08, 0, 2.3, 5.9, { cast: false, recv: false }); A.box(glass, 14.6, ZT - 2.4, .08, 0, 2.3, -5.9, { cast: false, recv: false }); A.box(glass, .08, ZT - 2.4, 11.6, 7.3, 2.3, 0, { cast: false, recv: false }); A.box(glass, .08, ZT - 2.4, 11.6, -7.3, 2.3, 0, { cast: false, recv: false });
    A.box(alu, .2, 3.2, .1, 5.0, 4.5, 6.0, { r: .04, cast: false }); A.box(body, 15.4, .7, 12.4, 0, ZT, 0, { r: .3 }); A.box(trim, 15.5, .1, 12.5, 0, ZT + .05, 0, { cast: false }); A.box(led, 13.8, .1, .3, 0, ZT - .05, 5.4, { cast: false }); A.box(led, 13.8, .1, .3, 0, ZT - .05, -5.4, { cast: false });
    // Druckbett + Z-Saeulen + Waerme-Gitter
    A.box(bed, 9.4, .35, 9.4, 0, 2.6, 0, { r: .1 }); A.box(MAT.pave(0x5b6580), 9.0, .06, 9.0, 0, 2.95, 0, { cast: false }); for (const x of [-6.4, 6.4]) A.box(alu, .3, 8.4, .3, x, 2.4, 0, { r: .08 });
    // Spulenhalter oben mit Spule + Schlauch
    const SX = -4.6, SY = ZT + 1.9, fl = MAT.paint(0xdfe4ee, { metalness: .2 });
    A.cyl(fl, 2.4, 2.4, .2, SX - .95, SY - 2.4, 0, { seg: 32, rot: [0, 0, Math.PI / 2] }); A.cyl(fl, 2.4, 2.4, .2, SX + .95, SY - 2.4, 0, { seg: 32, rot: [0, 0, Math.PI / 2] });
    A.cyl(MAT.paint(c.clone().multiplyScalar(.9), { roughness: .35, metalness: .1 }), 2.1, 2.1, 1.7, SX, SY - 2.4, 0, { seg: 32, rot: [0, 0, Math.PI / 2] }); A.cyl(dark, .7, .7, 2.2, SX, SY - 2.4, 0, { seg: 16, rot: [0, 0, Math.PI / 2] });
    for (const x of [SX - 1.1, SX + 1.1]) A.box(body, .3, 1.2, .5, x, ZT + .4, 0, { r: .05 });
    A.box(body, 3.0, .2, .4, SX, ZT + .5, 0, { r: .05 });
    A.tube(MAT.paint(0xf0f3fa), [[SX + 1.6, SY - .3, 0], [-1, ZT + 3.4, -.3], [1, ZT + 2.6, -.5], [2.2, ZT + .8, -.5], [2.2, ZT - .3, -.3]], .1, { radial: 6 });
    // AMS-Box seitlich
    A.box(MAT.paint(0x3a4560), 4.4, 3.4, 4.2, 9.9, 0, -2.6, { r: .3 }); A.box(glass, 3.4, 2.4, .1, 9.9, .5, -.44, { cast: false }); for (let i = 0; i < 4; i++) A.cyl(MAT.paint(i % 2 ? 0xdc2626 : 0x34d399, { roughness: .4 }), .5, .5, .6, 8.6 + i * .9, 1.0, -2.6, { seg: 14, rot: [Math.PI / 2, 0, 0] });
    A.cyl(MAT.metal(0xaab4c8), .25, .25, 3.8, 9.9, 3.4, -2.6, { seg: 8 }); A.sph(trim, .25, 9.9, 7.4, -2.6, { seg: 10, cast: false });
    // Boden
    A.box(MAT.pave(0x8a93a6), 20, .3, 14, 2.4, -.3, 0, { cast: false, recv: true }); bush(A, -9.4, 5.0, 1.2, 4, .0, 2); lamp(A, ctx, -9.4, -5.8, 3.4, 0xffe2a8);
    halo(ctx, 0xfff0d0, 11, 0, 7.5, 0, .1);
    A.flush();
    // beweglich: Werkstueck, Portal, Kopf
    const g2 = new THREE.Group(); ctx.g.add(g2); const A2 = new Acc(ctx, g2);
    const objM = emis(ctx, c, 1.1); const objG = new THREE.CylinderGeometry(1.3, 1.9, 1, 20, 1); const obj = new THREE.Mesh(objG, objM); obj.position.y = 3.3; g2.add(obj);
    const bar = new THREE.Group(); g2.add(bar); const AB = new Acc(ctx, bar); AB.box(alu, 14.4, .35, .5, 0, 0, 0, { r: .1 }); AB.box(body, .5, .6, .8, 6.9, -.1, 0, { r: .1 }); AB.box(body, .5, .6, .8, -6.9, -.1, 0, { r: .1 }); AB.flush();
    const head = new THREE.Group(); bar.add(head); const AH = new Acc(ctx, head); AH.box(body, 1.8, 1.2, 1.4, 0, -.9, 0, { r: .2 }); AH.cyl(MAT.paint(0xd9b04a, { metalness: .9 }), .35, .05, .7, 0, -1.6, 0, { seg: 8 }); AH.box(MAT.matte(0x66708a), 1.2, .5, .5, 0, -.2, .9, { r: .1 }); AH.flush();
    const tip = new THREE.Mesh(new THREE.SphereGeometry(.16, 8, 6), emis(ctx, 0xff9a3c, 3)); tip.position.y = -1.95; head.add(tip); const hh = halo(ctx, 0xff9a3c, 1.8, 0, -1.95, 0, .5); head.add(hh);
    ctx.anims.push((t, dt, rt) => {
      const p = rt.printer, run = p && p.gcode_state === 'RUNNING' && rt.level > .5, pc = run ? clamp((p.percent || 0) / 100, .05, 1) : .25, h = Math.max(.3, pc * 4.8);
      obj.scale.y = h; obj.position.y = 2.96 + h / 2; const y = 2.96 + h + 1.1; bar.position.y = y;
      if (run) { head.position.x = Math.sin(t * 2.3) * 3.6; bar.position.z = Math.cos(t * 1.7) * 3; } else { head.position.x = lerp(head.position.x, 0, dt * 3); bar.position.z = lerp(bar.position.z, 0, dt * 3); }
      hh.material.opacity = run ? .55 : .12; const pr = Math.round(pc * 100); if (pr !== lastPct) { lastPct = pr; drawDisp(pr, run); }
    });
    ctx.w = 15; ctx.d = 12; ctx.h = 12;
  },

  /* ===== Platine (Raspberry Pi): PCB mit Leiterbahnen, Chips als Hochhaeuser, GPIO-Leiste, Buchsen ===== */
  board(ctx) {
    const c = ctx.col, A = new Acc(ctx), W = 16, D = 10;
    const pcbT = ctex(1024, 640, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0f6a3e'); gr.addColorStop(1, '#0a5530'); g.fillStyle = gr; g.fillRect(0, 0, w, h); const r = rng(9);
      g.strokeStyle = 'rgba(200,230,170,.32)'; g.lineWidth = 3; g.lineJoin = 'round'; for (let i = 0; i < 70; i++) { let x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 4; k++) { if (k % 2) y += (r() - .5) * 160; else x += (r() - .5) * 220; g.lineTo(x, y); } g.stroke(); }
      g.fillStyle = 'rgba(230,200,110,.8)'; for (let i = 0; i < 260; i++) { g.beginPath(); g.arc(r() * w, r() * h, 3 + r() * 3, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(255,255,255,.75)'; g.font = '700 34px system-ui'; g.fillText('Raspberry Pi 3 B+', 300, 590); g.font = '600 22px system-ui'; g.fillText('2016 · Made in UK', 560, 612); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 4; g.strokeRect(8, 8, w - 16, h - 16);
    }, { repeat: false });
    const pm = new THREE.MeshStandardMaterial({ color: 0xffffff, map: pcbT, roughness: .42, metalness: .1 });
    const chip = MAT.matte(0x14192a, { roughness: .35, metalness: .2 }), alu = MAT.metal(0xc6cedd), gold = MAT.paint(0xe0b84a, { metalness: .9, roughness: .3 }), blk = MAT.matte(0x0a0d16);
    const trim = emis(ctx, c, 1.5), green = emis(ctx, 0x34d399, 2.2), red = emis(ctx, 0xff4d4d, 2.0), warm = emis(ctx, 0xffd9a0, 1.4);
    A.box(MAT.concrete(0x8e96a8), 17.4, .35, 11.4, 0, 0, 0, { r: .12 });
    A.box(pm, 16, .7, 10, 0, .35, 0, { r: .25, seg: 3, uv: 'native' }); A.box(trim, 16.3, .14, 10.3, 0, .3, 0, { cast: false });
    for (const [x, z] of [[-7.1, -4.1], [7.1, -4.1], [-7.1, 4.1], [7.1, 4.1]]) { A.torus(gold, .5, .13, x, 1.06, z, { rot: [Math.PI / 2, 0, 0], seg: 16, cast: false }); A.cyl(blk, .32, .32, .03, x, 1.05, z, { seg: 12, cast: false }); }
    // SoC (grosser Chip mit Waermeverteiler)
    A.box(chip, 3.6, .9, 3.6, -1.2, 1.05, -.4, { r: .15 }); A.box(alu, 3.0, .35, 3.0, -1.2, 1.9, -.4, { r: .1 }); A.box(trim, 2.2, .04, 2.2, -1.2, 2.26, -.4, { cast: false });
    A.box(chip, 2.0, .6, 2.0, -4.5, 1.05, -.2, { r: .1 }); A.box(chip, 2.4, .6, 1.6, 2.3, 1.05, -2.6, { r: .1 }); A.box(chip, 1.4, .6, 1.4, 2.6, 1.05, 1.6, { r: .1 }); A.box(chip, 1.8, .55, 1.0, -5.2, 1.05, 2.8, { r: .1 });
    for (let i = 0; i < 7; i++) A.box(blk, .5, .35 + (i % 3) * .1, .5, -6 + i * .9, 1.05, -3.7, { r: .05 }); for (let i = 0; i < 5; i++) A.box(gold, .3, .25, .3, -3.5 + i * .6, 1.05, 3.5, { cast: false });
    // GPIO-Leiste (2x20)
    A.box(blk, 15.6 * .5, .8, 1.5, -1.6, 1.05, -4.1, { r: .06 }); for (let i = 0; i < 20; i++) for (let j = 0; j < 2; j++) A.box(gold, .14, 1.0, .14, -5.2 + i * .39, 1.05, -4.1 + (j ? .35 : -.35), { cast: false });
    // Buchsen rechts: 2 USB-Stapel + Ethernet, innen leuchtend
    A.box(alu, 3.4, 2.3, 3.4, 6.9, 1.05, 2.4, { r: .1 }); A.box(alu, 3.4, 2.3, 3.4, 6.9, 1.05, -1.2, { r: .1 }); A.box(alu, 3.6, 2.6, 3.6, 6.7, 1.05, -4.0, { r: .1, rot: [0, 0, 0] });
    for (const z of [2.4, -1.2]) for (const y of [1.55, 2.75]) A.box(blk, .1, .75, 2.4, 8.62, y, z, { cast: false });
    A.box(blk, .1, 1.3, 2.3, 8.55, 1.5, -4.0, { cast: false }); A.box(green, .5, .1, .12, 8.6, 2.6, -3.2, { cast: false }); A.box(warm, .5, .1, .12, 8.6, 2.6, -4.8, { cast: false });
    // Anschluesse unten (HDMI, Audio, Strom), Kamera/Display-Kabel, SD-Schacht
    A.box(alu, 2.0, .9, 1.4, -5.2, 1.05, 4.5, { r: .06 }); A.box(blk, 1.6, .4, .06, -5.2, 1.3, 5.22, { cast: false }); A.box(alu, 1.1, .6, 1.1, -2.3, 1.05, 4.6, { r: .05 }); A.box(blk, .8, .25, .06, -2.3, 1.2, 5.17, { cast: false }); A.box(alu, 1.1, .6, 1.1, .1, 1.05, 4.6, { r: .05 });
    A.box(MAT.paint(0xeeeeee), .8, .4, 2.6, 3.8, 1.05, 3.8, { r: .04 }); A.box(MAT.paint(0xeeeeee), .8, .4, 2.6, 4.9, 1.05, 3.8, { r: .04 });
    A.box(alu, 2.6, .35, 2.0, -7.8, .3, 0, { r: .05 }); A.box(blk, .3, .2, 1.3, -9.0, .5, 0, { cast: false });
    A.sph(green, .14, 4.6, 1.2, -3.5, { seg: 8, cast: false }); A.sph(red, .14, 5.1, 1.2, -3.5, { seg: 8, cast: false });
    lamp(A, ctx, -8.8, 5.6, 3.2, 0xffe2a8); lamp(A, ctx, 8.8, -5.8, 3.2, 0xffe2a8);
    A.flush();
    const led = new THREE.Mesh(new THREE.SphereGeometry(.2, 8, 8), emis(ctx, 0x34d399, 2.4)); led.position.set(5.6, 1.25, -3.5); ctx.g.add(led); const lh = halo(ctx, 0x34d399, 2.2, 5.6, 1.4, -3.5, .45);
    ctx.anims.push((t, dt, rt) => { const on = rt.level > .3 && Math.sin(t * 5) > -.2; led.visible = on; lh.visible = on; });
    ctx.w = W; ctx.d = D; ctx.h = 4;
  },

  /* ===== Router: Wlan-Haus mit Funkmast (Gitterturm), Sektor-Antennen, Warnlicht, Funkringe ===== */
  router(ctx) {
    const c = ctx.col, A = new Acc(ctx);
    const wh = MAT.paint(0xdfe4ee, { metalness: .15, roughness: .4 }), dk = MAT.paint(0x232b40, { metalness: .4, roughness: .5 }), steel = MAT.metal(0xb4bdd0), conc = MAT.concrete(0xaab2c4), dark = MAT.matte(0x0d1220);
    const trim = emis(ctx, c, 1.4), green = emis(ctx, 0x34d399, 2.0), amber = emis(ctx, 0xffb347, 2.0), led = emis(ctx, 0xffffff, 1.6);
    // Haus: Router-Gehaeuse mit LED-Reihe und Lueftungsschlitzen
    A.box(conc, 8, .4, 8, 0, 0, 0, { r: .12 }); A.box(wh, 7, 4.1, 7, 0, .4, 0, { r: .5, seg: 3 }); A.box(dk, 7.2, .3, 7.2, 0, 4.2, 0, { r: .1 }); A.box(trim, 7.3, .07, 7.3, 0, 4.1, 0, { cast: false });
    A.box(dark, 5.6, .9, .1, 0, 2.5, 3.5, { r: .05, cast: false }); const lit = [green, green, amber, green, led, green]; lit.forEach((m, i) => A.box(m, .55, .22, .08, -2.1 + i * .85, 2.85, 3.56, { cast: false }));
    for (let i = 0; i < 5; i++) A.box(dark, 5, .12, .06, 0, .9 + i * .22, 3.52, { cast: false });
    for (let i = 0; i < 4; i++) A.box(dark, .8, .8, .1, -2.4 + i * 1.6, 1.0 - .55 + .45, -3.5, { cast: false, r: .05 }), A.box(i === 0 ? amber : green, .3, .1, .05, -2.4 + i * 1.6, 1.2, -3.56, { cast: false });
    for (const x of [-2.6, 2.6]) { A.cyl(dk, .18, .18, 2.2, x, 4.5, -2.4, { seg: 8 }); A.box(wh, .5, 2.6, .12, x, 6.6, -2.4, { r: .05 }); A.box(trim, .5, .12, .14, x, 6.7, -2.4, { cast: false }); }
    // Gitterturm: 3 Beine, Querstreben, Plattformen
    const L = 20, bx = 4.9, r0 = .85, r1 = .2, legs = [0, 1, 2].map(i => i * Math.PI * 2 / 3 + .5), pt = (a, y) => { const k = (y - bx) / L, r = lerp(r0, r1, k); return [Math.cos(a) * r, y, Math.sin(a) * r]; };
    for (const a of legs) A.tube(steel, [pt(a, bx), pt(a, bx + L)], .06, { sharp: true, radial: 6, segs: 4 });
    for (let k = 0; k < 14; k++) { const y0 = bx + k * L / 14, y1 = bx + (k + 1) * L / 14; for (let i = 0; i < 3; i++) { const a = legs[i], b = legs[(i + 1) % 3]; A.tube(steel, [pt(a, y0), pt(b, y1)], .035, { sharp: true, radial: 4, segs: 2 }); A.tube(steel, [pt(b, y0), pt(a, y1)], .035, { sharp: true, radial: 4, segs: 2 }); } if (k % 3 === 0) for (let i = 0; i < 3; i++) A.tube(steel, [pt(legs[i], y0), pt(legs[(i + 1) % 3], y0)], .04, { sharp: true, radial: 4, segs: 2 }); }
    A.cyl(steel, .12, .2, 5.5, 0, bx + L - .2, 0, { seg: 8 });
    // Plattform mit Sektor-Antennen
    A.cyl(dk, 1.3, 1.3, .2, 0, bx + 13.0, 0, { seg: 12 }); A.torus(steel, 1.3, .05, 0, bx + 14.1, 0, { seg: 12, cast: false });
    for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3 + .5; A.box(wh, .9, 3.0, .22, Math.cos(a) * 1.55, bx + 13.4, Math.sin(a) * 1.55, { r: .08, rot: [0, -a + Math.PI / 2, 0] }); A.box(trim, .5, .14, .24, Math.cos(a) * 1.6, bx + 16.1, Math.sin(a) * 1.6, { cast: false, rot: [0, -a + Math.PI / 2, 0] }); }
    // Parabolschuesseln
    A.geo(wh, new THREE.SphereGeometry(1.0, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), 1.1, bx + 9.0, .9, { rot: [Math.PI / 2 - .1, -.8, 0], uv: 'native' }); A.geo(wh, new THREE.SphereGeometry(.8, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), -.7, bx + 6.5, -1.0, { rot: [Math.PI / 2 - .1, 3.0, 0], uv: 'native' });
    lamp(A, ctx, 4.8, 4.8, 3, 0xffe2a8);
    A.flush();
    const redM = new THREE.MeshStandardMaterial({ color: 0x200505, emissive: 0xff2a2a, emissiveIntensity: 2.4, roughness: .5 }), bl = new THREE.Mesh(new THREE.SphereGeometry(.7, 14, 10), redM); bl.position.set(0, 25.9, 0); ctx.g.add(bl); const bh = halo(ctx, 0xff3030, 5, 0, 25.9, 0, .6);
    const rings = [0, 1, 2].map(i => { const m = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .5, depthWrite: false, side: THREE.DoubleSide }); const r = new THREE.Mesh(new THREE.TorusGeometry(1, .06, 6, 48), m); r.position.y = 22; r.rotation.x = Math.PI / 2; r.raycast = () => { }; ctx.g.add(r); return r; });
    ctx.anims.push((t, dt, rt) => { const lv = clamp(rt.level, 0, 1), on = Math.sin(t * 2.6) > .1; redM.emissiveIntensity = (on ? 2.6 : .2) * lv; bh.material.opacity = (on ? .6 : .05) * lv; rings.forEach((r, i) => { const k = ((t * .6 + i / 3) % 1); r.scale.setScalar(1 + k * 8); r.material.opacity = rt.level > .3 ? (1 - k) * .55 : 0; }); });
    ctx.w = 7; ctx.d = 7; ctx.h = 26;
  },

  /* ===== Globus (Internet): Erde mit Kontinenten, Wolken, Atmosphaere, Meridianring, Satelliten ===== */
  globe(ctx) {
    const c = ctx.col, A = new Acc(ctx);
    const conc = MAT.concrete(0xaab2c4), steel = MAT.metal(0xc3ccdc), brass = MAT.paint(0xc9a24a, { metalness: .85, roughness: .35 }), dark = MAT.matte(0x141a2c);
    const trim = emis(ctx, c, 1.3);
    // Erdtextur (Aequirektangular): Land = Rauschschwelle
    const EW = 1024, EH = 512, land = fbm(5, 5, 4, 2), cl = fbm(11, 5, 6, 3), cn = (u, v) => { const lat = Math.abs(v - .5) * 2; return land(u, v) * 1.0 - lat * .08; };
    const er = rng(71), lights = [];
    const earth = ctex(EW, EH, (g) => {
      const im = g.createImageData(EW, EH), d = im.data;
      for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
        const u = x / EW, v = y / EH, h = cn(u, v), lat = Math.abs(v - .5) * 2, i = (y * EW + x) * 4; let R, G, B;
        if (h > .52) { const k = (h - .52) * 6, dry = Math.max(0, 1 - lat * 1.1) * (land(u * 2 % 1, v) > .5 ? 1 : 0); R = 60 + k * 50 + dry * 70; G = 110 + k * 30 - dry * 10; B = 55 + k * 20; if (lat > .86 || k > .8) { R = G = B = 225; } }
        else { const k = (h - .38) * 5; R = 12 + Math.max(0, k) * 20; G = 50 + Math.max(0, k) * 50; B = 110 + Math.max(0, k) * 70; if (lat > .9) { R = G = B = 220; } }
        d[i] = R; d[i + 1] = G; d[i + 2] = B; d[i + 3] = 255;
      }
      g.putImageData(im, 0, 0);
    }, { repeat: false });
    const emT = ctex(EW, EH, (g) => { g.fillStyle = '#000'; g.fillRect(0, 0, EW, EH); for (let i = 0; i < 2600; i++) { const u = er(), v = .12 + er() * .76; if (cn(u, v) > .55) { g.fillStyle = er() < .6 ? 'rgba(255,210,130,.95)' : 'rgba(180,220,255,.9)'; g.fillRect(u * EW, v * EH, 1.6, 1.6); } } }, { repeat: false });
    const cloudT = ctex(1024, 512, (g) => { const im = g.createImageData(1024, 512), d = im.data; for (let y = 0; y < 512; y++) for (let x = 0; x < 1024; x++) { const v = Math.max(0, cl(x / 1024, y / 512) - .5) * 3.2, i = (y * 1024 + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.min(255, v * 255); } g.putImageData(im, 0, 0); }, { repeat: false });
    // Sockel: Stufen, Saeule
    A.cyl(conc, 4.4, 4.8, .6, 0, 0, 0, { seg: 40 }); A.cyl(MAT.pave(0x7f889d), 3.6, 3.8, .5, 0, .6, 0, { seg: 40, uv: 'native' }); A.cyl(steel, 1.0, 1.7, 2.6, 0, 1.1, 0, { seg: 24 }); A.torus(trim, 3.7, .06, 0, 1.12, 0, { seg: 48, cast: false });
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; A.box(dark, .4, .2, .4, Math.cos(a) * 3.1, 1.1, Math.sin(a) * 3.1, { r: .05, cast: false }); }
    A.flush();
    const G = new THREE.Group(); G.position.y = 9.2; ctx.g.add(G); const tilt = new THREE.Group(); tilt.rotation.z = .41; G.add(tilt);
    const emM = new THREE.MeshStandardMaterial({ color: 0xffffff, map: earth, emissive: 0xffffff, emissiveMap: emT, emissiveIntensity: 1.3, roughness: .62, metalness: 0 }); ctx.lights.push({ m: emM, base: 1.3 });
    const core = new THREE.Mesh(new THREE.SphereGeometry(5.2, 64, 44), emM); core.castShadow = true; tilt.add(core);
    const clouds = new THREE.Mesh(new THREE.SphereGeometry(5.32, 48, 32), new THREE.MeshStandardMaterial({ color: 0xffffff, map: cloudT, transparent: true, opacity: .75, roughness: 1, depthWrite: false })); tilt.add(clouds);
    const atm = new THREE.Mesh(new THREE.SphereGeometry(5.75, 40, 28), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide, uniforms: { c: { value: new Col(0x5aa8ff) } }, vertexShader: 'varying vec3 vN, vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }', fragmentShader: 'varying vec3 vN, vV; uniform vec3 c; void main(){ float f = pow(clamp(dot(-vN, vV), 0., 1.), 2.2); gl_FragColor = vec4(c * f * 1.1, f * .9); }' })); G.add(atm);
    // Meridianring + Achse + Halter
    const Am = new Acc(ctx, tilt); Am.torus(brass, 6.0, .13, 0, 0, 0, { rot: [0, 0, 0], seg: 80 }); Am.cyl(brass, .1, .1, 13.4, 0, -6.7, 0, { seg: 8 }); Am.sph(brass, .3, 0, 6.8, 0, { seg: 10 }); Am.sph(brass, .3, 0, -6.8, 0, { seg: 10 }); Am.flush();
    const Ay = new Acc(ctx, G); Ay.torus(steel, 6.3, .12, 0, 0, 0, { rot: [Math.PI / 2, 0, 0], seg: 80, cast: false }); Ay.flush();
    // Orbit mit Satelliten
    const orb = new THREE.Group(); orb.rotation.x = 1.15; G.add(orb); const ring = new THREE.Mesh(new THREE.TorusGeometry(7.5, .07, 6, 90), trim); orb.add(ring);
    const sats = [0, 1, 2].map(i => { const s = new THREE.Group(), As = new Acc(ctx, s); As.box(MAT.metal(0xdfe4ee), .5, .5, .5, 0, -.25, 0, { r: .06 }); As.box(MAT.matte(0x1d3a7a, { roughness: .3, metalness: .5 }), 1.5, .05, .55, .0, 0, 0, { cast: false, rot: [0, 0, 0] }); As.box(MAT.matte(0x1d3a7a, { roughness: .3, metalness: .5 }), 1.5, .05, .55, 1.1, 0, 0, { cast: false }); As.box(MAT.matte(0x1d3a7a, { roughness: .3, metalness: .5 }), 1.5, .05, .55, -1.1, 0, 0, { cast: false }); As.flush(); const l = new THREE.Mesh(new THREE.SphereGeometry(.12, 8, 6), emis(ctx, 0xff6b6b, 2.4)); l.position.y = .35; s.add(l); s.scale.setScalar(.8); orb.add(s); return s; });
    ctx.anims.push((t, dt, rt) => {
      core.rotation.y += dt * .22; clouds.rotation.y += dt * .3; tilt.rotation.y += 0; ring.rotation.z += 0; const sp = rt.level > .3 ? .5 : .15;
      sats.forEach((s, i) => { const a = t * sp + i * 2.0944; s.position.set(Math.cos(a) * 7.5, Math.sin(a) * 7.5, 0); s.rotation.z = a + Math.PI / 2; });
    });
    ctx.w = 11; ctx.d = 11; ctx.h = 16;
  },
};
