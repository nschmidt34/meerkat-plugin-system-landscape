/* Notebook = Claude-Haus: Sockel, Lobby mit Saeulengang, Lochfassade, Gesims, Dachterrasse (Landeplatz, Solar, Klima, Wassertank), Glasturm mit Neonschild,
   schwebender Kristall mit Ringen/Splittern/Lichtstrahl und dem Schild 'Claude arbeitet · N Auftraege'. Vertrag siehe c3build_a.js. */
import { THREE, Col, clamp, lerp, rng, TEX, glowTex } from './c3kit.js';
import { Acc, MAT, emis, facadeMat, wallBox, halo, lightCone, pool } from './c3a_kit.js';
import { seg, rail, tree, bush, planter, hvac, lamp, bollard, solar, mast, pipeRun } from './c3a_props.js';
import { ctex, lobbyTex, neonTex, claudeMark, paverSet } from './c3a_tex.js';

export function laptop(ctx) {
  const c = ctx.col, A = new Acc(ctx), PUR = 0xa78bfa, rg = rng(5);
  const conc = MAT.concrete(0xcfd3dd), concD = MAT.concrete(0x8f96a6), metal = MAT.metal(0xb7c0d2), dark = MAT.matte(0x11182a), steel = MAT.paint(0x2a3550, { metalness: .6, roughness: .4 });
  const trim = emis(ctx, c, 1.3), trimP = emis(ctx, PUR, 1.5), warm = emis(ctx, 0xffe2b0, 1.8), red = emis(ctx, 0xff4d4d, 2.2), green = emis(ctx, 0x34d399, 2.2);
  const glassT = MAT.glass(0x9ec5ff, { transparent: true, opacity: .2, depthWrite: false, roughness: .05, metalness: 0 });
  const facade = facadeMat(ctx, { cols: 8, rows: 8, pw: 3, ph: 3.8, cw: 120, ch: 152, style: 'punched', lit: .5, seed: 11, wall: '#d9dde8', color: new Col(0xffffff).lerp(c, .22), em: 1.15 });
  const curtain = facadeMat(ctx, { cols: 8, rows: 8, pw: 2, ph: 2.9, cw: 96, ch: 140, style: 'curtain', lit: .38, seed: 23, wall: '#1b2438', color: 0xffffff, em: .95 });
  const lobbyT = lobbyTex(6, 4), lobby = emis(ctx, 0xffffff, 1.05, { map: lobbyT.em, mat: { map: lobbyT.map } });
  lobby.map = lobbyT.map;

  /* ---- Sockel und Plaza-Anschluss ---- */
  A.box(MAT.pave(0x9aa2b4), 26, .5, 16, 0, 0, 0, { r: .12 }); A.box(concD, 24.6, .12, 14.6, 0, .5, 0, { r: .05 });
  // Stufen zum Eingang (drei, nach vorn fallend) und Rampe
  for (let i = 0; i < 3; i++) A.box(conc, 9.4 - i * .2, .17 * (3 - i), 1.0, -4.2, 0, 8.0 + i * 1.0 - .5 + .5, { r: .03 });
  // ---- Erdgeschoss: Saeulengang vor Schaufenster-Lobby ----
  const GY = .62, GH = 4.1;
  A.box(MAT.concrete(0x808aa0), 23.0, GH, 12.8, 0, GY, 0, { r: .1 });                                       // Kern
  // Schaufenster (vorn +z und links -x), um 1.0 nach innen versetzt
  const lw = A.plane(lobby, 21.6, GH - .5, 0, GY + .25 + (GH - .5) / 2, 6.62, { cast: false, uv: 'native' });
  const lx = A.plane(lobby, 11.4, GH - .5, -11.62, GY + .25 + (GH - .5) / 2, 0, { cast: false, uv: 'native', rot: [0, -Math.PI / 2, 0] });
  for (let i = 0; i < 9; i++) A.box(conc, .75, GH, .75, -12 + .45 + i * 2.89, GY, 7 - .45, { r: .1 });          // Saeulen vorn
  for (let i = 1; i < 5; i++) A.box(conc, .75, GH, .75, -12 + .45, GY, 7 - .45 - i * 3.14, { r: .1 });        // Saeulen links
  A.box(conc, 24, .4, 14, 0, GY + GH, 0, { r: .1 });                                                           // Deckenplatte / Gurtgesims
  A.box(trimP, 23.4, .1, 13.6, 0, GY + GH - .06, 0, { cast: false });                                          // Lichtband unter der Decke
  // ---- Obergeschoss (Lochfassade) ----
  const F2 = GY + GH + .4, F2H = 3.8;
  wallBox(A, facade, 24, F2H, 14, 0, F2, 0);
  // Pilaster (senkrechte Betonrippen) vorn und seitlich
  for (let i = 0; i <= 8; i++) A.box(conc, .5, F2H, .28, -12 + i * 3, F2, 7.1, { r: .05 });
  for (let i = 0; i <= 4; i++) A.box(conc, .28, F2H, .5, -12.1, F2, -7 + i * 3.5, { r: .05 });
  // Attika / Gesims
  const TOP = F2 + F2H; A.box(conc, 24.9, .5, 14.9, 0, TOP, 0, { r: .1 }); A.box(trim, 24.96, .09, 14.96, 0, TOP + .16, 0, { cast: false });
  A.box(conc, 24.5, .75, .35, 0, TOP + .5, 7.1, { r: .06 }); A.box(conc, 24.5, .75, .35, 0, TOP + .5, -7.1, { r: .06 }); A.box(conc, .35, .75, 14.5, 12.1, TOP + .5, 0, { r: .06 }); A.box(conc, .35, .75, 14.5, -12.1, TOP + .5, 0, { r: .06 });
  const DK = TOP + .02; A.box(MAT.pave(0x6f7890), 24, .08, 14, 0, DK - .02, 0);
  // Fensterbaenke als Ziergurt unter Obergeschoss
  A.box(conc, 24.5, .16, 14.5, 0, F2 - .08, 0, { r: .05 });

  /* ---- Eingang: Vordach, Drehtuer, Lichtkegel ---- */
  const EX = -4.2, CY = GY + GH - .05;
  A.box(conc, 9.6, .38, 4.0, EX, CY, 7 + 1.5, { r: .12 }); A.box(warm, 9.0, .08, .12, EX, CY - .03, 7 + 3.45, { cast: false }); A.box(trimP, 9.0, .06, .06, EX, CY + .38, 7 + 3.5, { cast: false });
  for (const s of [-1, 1]) A.cyl(metal, .13, .15, CY - .5, EX + s * 4.4, .5, 7 + 3.2, { seg: 10 });
  A.box(emis(ctx, 0xffe2b0, 1.8), .4, .05, 3.0, EX - 2.5, CY - .02, 7 + 1.6, { cast: false }); A.box(emis(ctx, 0xffe2b0, 1.8), .4, .05, 3.0, EX + 2.5, CY - .02, 7 + 1.6, { cast: false });
  A.box(MAT.glass(0x16243f), 2.5, 3.0, .12, EX, GY + .1, 6.5, { cast: false });                                                         // Glasfeld der Tuer
  A.box(metal, .16, 3.2, .2, EX - 1.4, GY, 6.55, { r: .04 }); A.box(metal, .16, 3.2, .2, EX + 1.4, GY, 6.55, { r: .04 }); A.box(metal, 3.0, .2, .2, EX, GY + 3.2, 6.55, { r: .04 });
  const door = new THREE.Group(); door.position.set(EX, GY + .1, 6.85); ctx.g.add(door);
  const dm = MAT.glass(0x9ec5ff, { transparent: true, opacity: .28, depthWrite: false }), dmm = MAT.metal(0xdde3ee);
  for (let k = 0; k < 4; k++) { const w = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.7, .05), dm); w.position.set(Math.cos(k * Math.PI / 2) * .5, 1.35, Math.sin(k * Math.PI / 2) * .5); w.rotation.y = -k * Math.PI / 2; door.add(w); }
  const dc = new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, 2.8, 8), dmm); dc.position.y = 1.4; door.add(dc);
  lightCone(ctx, 0xffe2b0, 3.4, 4.4, 4.4, EX, 0, 10.6, .08); pool(ctx, 0xffd9a0, 9, EX, 10.6, .09, .3);
  // Vordachlampen + Poller
  for (let i = 0; i < 5; i++) bollard(A, ctx, EX - 4.4 + i * 2.2, 12.8, PUR);

  /* ---- Schild an der Front des Erdgeschosses (Neon) ---- */
  const nt = neonTex([{ t: 'CLAUDE', color: '#c4b5fd', core: '#f5f0ff', px: 150, w: 800, dx: 70 }, { t: 'C O D E', color: '#a78bfa', core: '#e9e1ff', px: 46, w: 500, dx: 70 }], 1024, 320);
  const nm = new THREE.MeshStandardMaterial({ color: 0x050810, emissive: 0xffffff, emissiveMap: nt, emissiveIntensity: 1.7, roughness: .6, metalness: 0 }); ctx.lights.push({ m: nm, base: 1.7 });
  const markT = ctex(256, 256, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.shadowColor = '#c4b5fd'; for (const b of [30, 14, 6]) { g.shadowBlur = b; claudeMark(g, 128, 128, 90, '#c4b5fd', 16); } g.shadowBlur = 0; claudeMark(g, 128, 128, 90, '#f5efff', 7); }, { repeat: false });
  const mm = new THREE.MeshStandardMaterial({ color: 0x050810, emissive: 0xffffff, emissiveMap: markT, emissiveIntensity: 1.7, roughness: .6 }); ctx.lights.push({ m: mm, base: 1.7 });
  // Schildtraeger auf Turmvorderseite (Obergeschoss des Turms)
  A.box(steel, 10.2, 2.8, .22, -3.5, 12.0, 4.18, { r: .08 }); A.plane(nm, 9.6, 3.0, -3.5, 13.4, 4.31, { cast: false, uv: 'native' }); A.plane(mm, 2.4, 2.4, -7.5, 13.4, 4.32, { cast: false, uv: 'native' });
  // Wandscheinwerfer
  for (let i = 0; i < 4; i++) { A.cyl(metal, .1, .1, .5, -7.6 + i * 2.5, 11.4, 4.4, { seg: 8, rot: [Math.PI / 2, 0, 0] }); A.sph(emis(ctx, 0xfff0d0, 2.4), .1, -7.6 + i * 2.5, 11.4, 4.7, { seg: 8, cast: false }); }
  // grosses Zeichen an der rechten Seitenwand
  A.plane(mm, 4.2, 4.2, 12.14, F2 + 2, 0, { cast: false, uv: 'native', rot: [0, Math.PI / 2, 0] });

  /* ---- Dachterrasse ---- */
  // Landeplatz rechts
  const padT = ctex(256, 256, (g, w, h) => { g.fillStyle = '#2b3347'; g.fillRect(0, 0, w, h); g.strokeStyle = '#f2f4fa'; g.lineWidth = 8; g.beginPath(); g.arc(128, 128, 112, 0, 7); g.stroke(); g.fillStyle = '#f2f4fa'; g.font = '700 150px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', 128, 138); }, { repeat: false });
  const padM = new THREE.MeshStandardMaterial({ color: 0xffffff, map: padT, roughness: .7, metalness: .1 });
  A.cyl(padM, 3.3, 3.35, .24, 8.3, DK, 0, { seg: 40 }); A.cyl(conc, 3.5, 3.5, .1, 8.3, DK, 0, { seg: 40 });
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; A.sph(emis(ctx, i % 2 ? 0xffffff : 0x7dd3fc, 2.4), .11, 8.3 + Math.cos(a) * 3.4, DK + .28, Math.sin(a) * 3.4, { seg: 6, cast: false }); }
  // Garten vorn
  planter(A, -9, 5.4, 4.2, 1.2, DK, 1); planter(A, -3.6, 5.8, 3.6, 1.2, DK, 2); planter(A, 3.2, 5.7, 4.6, 1.2, DK, 3); planter(A, 10.2, 5.6, 2.6, 1.2, DK, 4);
  tree(A, -6.5, 5.6, 1.0, 1.4, 1, DK); tree(A, 0.5, 5.7, .9, 1.2, 2, DK); tree(A, 6.4, 5.8, 1.1, 1.5, 3, DK);
  for (let i = 0; i < 3; i++) { A.box(MAT.metal(0xa8b2c6), 1.8, .12, .5, -1.5 + i * 2.2 - 6.2, DK + .4, 4.4, { r: .04 }); A.box(dark, .1, .4, .4, -2.2 + i * 2.2 - 6.2, DK, 4.4); A.box(dark, .1, .4, .4, -.8 + i * 2.2 - 6.2, DK, 4.4); }
  rail(A, ctx, [[-11.6, 6.6], [11.6, 6.6], [11.6, -6.6], [-11.6, -6.6], [-11.6, 6.6]], DK + 0, 0, { glass: false });
  // hinten: Klimageraete, Rohre, Wassertank, Solar
  hvac(A, ctx, -10.2, DK, -5.4, 2.6, 1.8, 1.4); hvac(A, ctx, -6.8, DK, -5.4, 2.6, 1.8, 1.4); hvac(A, ctx, -3.4, DK, -5.6, 2.2, 1.6, 1.8); hvac(A, ctx, -.2, DK, -5.5, 2.6, 1.8, 1.4);
  pipeRun(A, [[-10.2, DK + .3, -4.4], [-10.2, DK + .3, -3.0], [-11.2, DK + .3, -3.0], [-11.2, DK + 3.6, -3.0]], .11, MAT.paint(0xdfe4ee, { metalness: .2 }));
  // Wassertank
  const wood = MAT.matte(0x7a4f30, { roughness: .9 });
  for (const [dx, dz] of [[-.8, -.8], [.8, -.8], [-.8, .8], [.8, .8]]) A.cyl(steel, .07, .07, 2.2, 2.6 + dx, DK, -5.6 + dz, { seg: 6 });
  A.cyl(wood, 1.15, 1.15, 2.1, 2.6, DK + 2.2, -5.6, { seg: 20 }); A.cyl(wood, .05, 1.2, .8, 2.6, DK + 4.3, -5.6, { seg: 20 }); for (const dy of [2.7, 3.6]) A.torus(metal, 1.17, .05, 2.6, DK + dy, -5.6, { seg: 24 });
  solar(A, 7.0, DK, -5.4, 3, 2.2, 1.5, .5, 0); solar(A, 7.0, DK, -2.9, 3, 2.2, 1.5, .5, 0);
  // Regenrohre und Kabelrinne an den Ecken
  for (const [x, z] of [[-12.0, 7.1], [12.0, 7.1], [12.0, -7.1], [-12.0, -7.1]]) A.cyl(metal, .11, .11, TOP - .5, x, .55, z, { seg: 8 });
  /* ---- Turm (Glas) ---- */
  const TX = -3.5, TW = 14, TD = 8, TH = 8.7, TY = DK;
  wallBox(A, curtain, TW, TH, TD, TX, TY, 0, { r: .12 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) A.box(conc, .75, TH + .3, .75, TX + sx * (TW / 2 - .2), TY, sz * (TD / 2 - .2), { r: .15 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const px = TX + sx * (TW / 2 - .2), pz = sz * (TD / 2 - .2); A.box(trimP, .07, TH, .07, px + sx * .4, TY, pz, { cast: false }); A.box(trimP, .07, TH, .07, px, TY, pz + sz * .4, { cast: false }); }
  for (let i = 0; i < 9; i++) A.box(emis(ctx, 0xffe2b0, 1.6), .22, .08, .1, -12 + .45 + i * 2.89, GY + .1, 7.0, { cast: false });
  for (let k = 1; k <= 2; k++) A.box(conc, TW + .3, .2, TD + .3, TX, TY + k * 2.9 - .1, 0, { r: .06 });
  const TT = TY + TH; A.box(conc, TW + .9, .5, TD + .9, TX, TT, 0, { r: .12 }); A.box(trimP, TW + .96, .1, TD + .96, TX, TT + .16, 0, { cast: false });
  A.box(conc, TW + .5, .55, .3, TX, TT + .5, TD / 2 + .3, { r: .05 }); A.box(conc, TW + .5, .55, .3, TX, TT + .5, -TD / 2 - .3, { r: .05 }); A.box(conc, .3, .55, TD + .5, TX + TW / 2 + .3, TT + .5, 0, { r: .05 }); A.box(conc, .3, .55, TD + .5, TX - TW / 2 - .3, TT + .5, 0, { r: .05 });
  // Balkon vorn am 2. Turmgeschoss + seitlich
  A.box(conc, 5.2, .22, 1.5, TX + 4.4, TY + 2.7, TD / 2 + .65, { r: .06 }); rail(A, ctx, [[TX + 1.9, TD / 2 + 1.4], [TX + 6.9, TD / 2 + 1.4], [TX + 6.9, TD / 2 - .1]], TY + 2.92, 1, { step: 1.7 });
  A.box(conc, 1.6, .22, 5.0, TX + TW / 2 + .85, TY + 5.6, -.4, { r: .06 }); rail(A, ctx, [[TX + TW / 2 + .1, 2.2], [TX + TW / 2 + 1.65, 2.2], [TX + TW / 2 + 1.65, -2.9], [TX + TW / 2 + .1, -2.9]], TY + 5.82, 1, { step: 1.7 });
  // Dachaufbau: Pylon fuer den Kristall
  const PY = TT + .55;
  A.box(concD, 3.4, .6, 3.4, TX, PY, 0, { r: .2 }); A.cyl(metal, 1.1, 1.5, 1.4, TX, PY + .6, 0, { seg: 8 }); A.cyl(trimP, 1.15, 1.15, .1, TX, PY + 1.35, 0, { seg: 8, cast: false }); A.cyl(metal, .35, .6, 1.2, TX, PY + 2.0, 0, { seg: 12 });
  A.torus(trimP, .95, .09, TX, PY + 2.45, 0, { seg: 32, cast: false });
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .78; A.box(metal, .12, 1.9, .12, TX + Math.cos(a) * 1.15, PY + .5, Math.sin(a) * 1.15, { rot: [Math.sin(a) * .45, 0, -Math.cos(a) * .45] }); }
  // Antennen mit Warnlampen
  mast(A, ctx, TX + 5.4, TT + .55, -2.8, 6.5, { bars: 3 }); mast(A, ctx, TX - 5.6, TT + .55, 2.4, 4.5, { bars: 2 });
  const blinkM = new THREE.MeshStandardMaterial({ color: 0x200505, emissive: 0xff2a2a, emissiveIntensity: 2.4, roughness: .5 }); const bl1 = new THREE.Mesh(new THREE.SphereGeometry(.22, 10, 8), blinkM); bl1.position.set(TX + 5.4, TT + 7.15, -2.8); ctx.g.add(bl1);
  const bl2 = new THREE.Mesh(new THREE.SphereGeometry(.18, 10, 8), blinkM); bl2.position.set(TX - 5.6, TT + 5.1, 2.4); ctx.g.add(bl2); const bh1 = halo(ctx, 0xff3030, 2.4, TX + 5.4, TT + 7.15, -2.8, .6), bh2 = halo(ctx, 0xff3030, 2, TX - 5.6, TT + 5.1, 2.4, .6);
  // Blitzableiter
  A.cyl(metal, .03, .05, 2.2, TX + 6.4, TT + .55, 3.0, { seg: 6 }); A.sph(metal, .08, TX + 6.4, TT + 2.78, 3.0, { seg: 6 });
  // Lueftungsstutzen auf dem Turmdach
  for (const [x, z] of [[TX - 3.8, -2.2], [TX - 2.2, -2.4], [TX + 2.2, -2.2]]) { A.cyl(metal, .4, .5, .9, x, TT + .55, z, { seg: 12 }); A.cyl(concD, .62, .62, .12, x, TT + 1.45, z, { seg: 12 }); }
  // Feuertreppe rechte Seite (Gitterboden)
  const grate = MAT.grate(0x8d97ab), FX = 12.65;
  A.box(grate, 1.5, .1, 3.2, FX + .4, F2 - .05, 3, { cast: false }); A.box(grate, 1.5, .1, 3.2, FX + .4, GY + 1.55, -3.4, { cast: false });
  rail(A, ctx, [[FX - .35, 4.6], [FX + 1.15, 4.6], [FX + 1.15, 1.4]], F2, 1, { glass: false, step: 1.5 }); rail(A, ctx, [[FX - .35, -5.0], [FX + 1.15, -5.0], [FX + 1.15, -1.8]], GY + 1.6, 1, { glass: false, step: 1.5 });
  for (let i = 0; i < 12; i++) A.box(grate, 1.0, .06, .44, FX + .4, GY + .1 + i * (F2 - GY - 1.7) / 12 * .98, -1.2 + (i - 6) * .0, { cast: false, rot: [0, 0, 0] });
  seg(A, metal, FX + .3, -1.2, FX + .3, -1.9, F2 - .6, .08, .5);
  // Garagen-/Lieferklappe rechts unten, Luftgitter
  A.box(MAT.matte(0x3a4258), 3.4, 2.6, .12, 12.2, GY, -2.5, { rot: [0, Math.PI / 2, 0] }); A.box(MAT.louver(0xb4bccc), 2.4, 1.2, .08, 12.18, GY + 1.2, 2.4, { rot: [0, Math.PI / 2, 0], uv: 'native' }); A.box(MAT.louver(0xb4bccc), 3.0, 1.4, .08, -3.0, GY + 1.0, -6.9, { uv: 'native' });
  A.box(green, .9, .35, .06, 5.2, GY + 3.4, 7.0, { cast: false });                                  // EXIT
  /* ---- Baeume am Boden, Pflanzbeete ---- */
  tree(A, -12.4, 8.6, 1.5, 2.4, 4); tree(A, 12.2, 8.9, 1.6, 2.6, 5); tree(A, 14.6, -2.4, 1.4, 2.2, 6); tree(A, -13.8, -5.5, 1.7, 2.6, 7);
  bush(A, -9.5, 8.5, 4.2, 1.2, .1, 9); bush(A, 9, 8.8, 5, 1.2, .1, 10); bush(A, 14.3, 4.6, 1.2, 4.4, .1, 11);
  lamp(A, ctx, 13.4, 9.4, 4.2, 0xffe2a8); lamp(A, ctx, -13.8, 2.6, 4.2, 0xffe2a8);

  /* ---- Plaza (-15, 10) ---- */
  const PX = -15, PZ = 10;
  A.cyl(MAT.pave(0x7f889d), 7.6, 7.7, .16, PX, 0, PZ, { seg: 56, uv: 'native' }); A.cyl(concD, 7.9, 7.9, .1, PX, 0, PZ, { seg: 56, uv: 'native' });
  const ring1 = emis(ctx, PUR, 1.9), ring2 = emis(ctx, 0xc4b5fd, 1.3);
  A.torus(ring1, 4.5, .12, PX, .22, PZ, { seg: 64, cast: false }); A.torus(ring2, 2.2, .09, PX, .22, PZ, { seg: 48, cast: false }); A.torus(emis(ctx, PUR, 1.2), 7.2, .08, PX, .2, PZ, { seg: 72, cast: false });
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; A.sph(emis(ctx, 0xe9e1ff, 2.2), .1, PX + Math.cos(a) * 5.8, .2, PZ + Math.sin(a) * 5.8, { seg: 6, cast: false }); }
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + .78; lamp(A, ctx, PX + Math.cos(a) * 8.2, PZ + Math.sin(a) * 8.2, 4.4, PUR === 0 ? 0 : 0xd8cbff, 2.4); }
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + .3; bush(A, PX + Math.cos(a) * 7.0, PZ + Math.sin(a) * 7.0, 1.5, 1.5, .1, 20 + i); }
  halo(ctx, PUR, 14, PX, .6, PZ, .1);
  A.flush();

  /* ---- Kristall ---- */
  const BX = TX, Y0 = 27;
  const crM = new THREE.MeshPhysicalMaterial({ color: 0x1a1030, emissive: PUR, emissiveIntensity: 1.6, roughness: .12, metalness: .2, clearcoat: 1, clearcoatRoughness: .05, flatShading: true }); ctx.lights.push({ m: crM, base: 1.6 });
  const inM = emis(ctx, 0xf1ecff, 1.35), shM = emis(ctx, 0xc4b5fd, 1.6), ringM = emis(ctx, 0xc4b5fd, 1.7), ring2M = emis(ctx, PUR, 1.3), beamM = emis(ctx, PUR, 1.6);
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(3.0), crM); core.scale.y = 1.4; core.position.set(BX, Y0, 0); core.castShadow = true; ctx.g.add(core);
  const inner = new THREE.Mesh(new THREE.OctahedronGeometry(1.5), inM); inner.scale.y = 1.4; inner.position.set(BX, Y0, 0); ctx.g.add(inner);
  const halo1 = new THREE.Mesh(new THREE.TorusGeometry(6.5, .13, 8, 72), ringM), halo2 = new THREE.Mesh(new THREE.TorusGeometry(9, .1, 8, 80), ring2M); [halo1, halo2].forEach(h => { h.position.set(BX, Y0, 0); h.rotation.x = Math.PI / 2; ctx.g.add(h); });
  const orb = new THREE.Group(); orb.position.set(BX, Y0, 0); ctx.g.add(orb); const shG = new THREE.OctahedronGeometry(.5), shards = [];
  for (let i = 0; i < 7; i++) { const s = new THREE.Mesh(shG, shM), a = i / 7 * Math.PI * 2, r = 5.0 + (i % 3) * .7; s.position.set(Math.cos(a) * r, Math.sin(i * 2.1) * 1.6, Math.sin(a) * r); s.scale.set(1, 1.7, 1); orb.add(s); shards.push(s); }
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: PUR, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .2 })); aura.scale.setScalar(15); aura.position.set(BX, Y0, 0); ctx.g.add(aura);
  const beamTop = Y0 - 4, beamBot = PY + 2.5, beam = lightCone(ctx, PUR, .9, .15, beamTop - beamBot, BX, beamBot, 0, .5);      // oben am Kristall breit, unten am Pylon schmal
  halo(ctx, 0xc4b5fd, 3.4, BX, PY + 2.45, 0, .6);
  // Schild (Claude arbeitet / ruht)
  const cv = document.createElement('canvas'); cv.width = 768; cv.height = 110; const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false })); tag.scale.set(28, 4.0, 1); tag.position.set(BX, Y0 + 7.4, 0); ctx.g.add(tag); let shown = '';
  const drawTag = (txt, run) => {
    const g = cv.getContext('2d'); g.clearRect(0, 0, 768, 110);
    const gr = g.createLinearGradient(0, 0, 0, 110); gr.addColorStop(0, 'rgba(24,18,48,.92)'); gr.addColorStop(1, 'rgba(8,10,24,.92)'); g.fillStyle = gr; g.strokeStyle = run ? 'rgba(196,181,253,.95)' : 'rgba(167,139,250,.55)'; g.lineWidth = 4; g.beginPath(); g.roundRect(5, 8, 758, 94, 44); g.fill(); g.stroke();
    g.shadowColor = '#a78bfa'; g.shadowBlur = run ? 16 : 6; claudeMark(g, 62, 55, 30, run ? '#e9e1ff' : '#a78bfa', 6); g.shadowBlur = 0;
    g.font = '700 46px system-ui,sans-serif'; g.fillStyle = '#f1ecff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 424, 57); tx.needsUpdate = true;
  };
  ctx.anims.push((t, dt, rt) => {
    const run = !!rt.claudeRun, sp = run ? 1.9 : .7;
    core.rotation.y += dt * sp; inner.rotation.y -= dt * sp * 1.6; const by = Y0 + Math.sin(t * 1.6) * .5; core.position.y = inner.position.y = by; orb.position.y = by; orb.rotation.y += dt * (run ? 1.4 : .5);
    shards.forEach((s, i) => { s.rotation.y += dt * (1 + i * .2); s.position.y = Math.sin(t * 1.2 + i * 2.1) * 1.6; });
    halo1.position.y = halo2.position.y = by; halo1.rotation.z += dt * (run ? .9 : .4); halo1.rotation.x = Math.PI / 2 + Math.sin(t * .8) * .35; halo2.rotation.z -= dt * (run ? .7 : .3); halo2.rotation.x = Math.PI / 2 + Math.cos(t * .6) * .5;
    aura.position.y = by; aura.material.opacity = run ? .24 + Math.sin(t * 5) * .06 : .13; beam.material.opacity = (run ? .32 + Math.sin(t * 8) * .08 : .18) * clamp(rt.level, 0, 1);
    door.rotation.y += dt * (rt.level > .3 ? .5 : 0);
    const on = Math.sin(t * 3.2) > .3, on2 = Math.sin(t * 3.2 + 1.5) > .3, lv = clamp(rt.level, 0, 1); blinkM.emissiveIntensity = (on ? 2.6 : .15) * lv; bh1.material.opacity = (on ? .65 : .05) * lv; bh2.material.opacity = (on2 ? .65 : .05) * lv; bl2.visible = true;
    const txt = run ? `Claude arbeitet · ${rt.claudeRun} ${rt.claudeRun === 1 ? 'Auftrag' : 'Aufträge'}` : 'Claude ruht'; if (txt !== shown) { shown = txt; drawTag(txt, run); }
  });
  ctx.w = 24; ctx.d = 14; ctx.h = 24; ctx.plaza = [-15, 10]; ctx.claude = true;
}
