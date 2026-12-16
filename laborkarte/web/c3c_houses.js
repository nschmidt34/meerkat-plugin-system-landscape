/* Bauteile: die fuenf Hausformen als Geometrie-Baukaesten. Jede Funktion fuellt ein GeoB (Haus-Rahmen: y=0 Oberkante Boden, Pad .2 hoch) und traegt in M ein:
   M.peak (Hoehe der Dachspitze), M.lamp [x,z] (Lampensockel), M.smoke [[x,y,z,s]..], M.clock [{x,y,z,ry,r}..] */
import { THREE } from './c3kit.js';
import { GeoB } from './c3c_geo.js';
import { PAL, win, door, wallLamp, bush, tuftFlowers, fence, gardenLamp, mailbox, barrel, crate, decalQuad, discZ, ringZ } from './c3c_parts.js';

const BASE = .2;                       // Oberkante des Pads
export function padGeo(b) {            // Bodenplatte aus Steinplatten (Vertexfarben) mit Weg
  b.box('trim', 4.4, .18, 4.4, 0, 0, 0, 0x2f3542, { bev: .03, skip: ['-y'] });
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x = -1.4 + i * .93, z = -1.4 + j * .93, c = (i + j) % 2 ? PAL.slabHi : PAL.slab;
    b.box('trim', .88, .028, .88, x, .17, z, c, { bev: .008, skip: ['-y'], jit: .1, ao: false });
  }
}
export function edgeGeo() {            // leuchtende Einfassung: Rahmen um den Sockel + feine Linie auf dem Pad
  const b = new GeoB(); b.ao = false;
  const L = 4.6, w = .13, h = .12;
  for (const s of [-1, 1]) { b.box('trim', L, h, w, 0, 0, s * (L / 2 - w / 2), 0xffffff, { bev: .025, skip: [], jit: 0 }); b.box('trim', w, h, L - 2 * w, s * (L / 2 - w / 2), 0, 0, 0xffffff, { bev: .025, skip: [], jit: 0 }); }
  const q = 2.03, lw = .035;
  for (const s of [-1, 1]) { b.box('trim', q * 2, .02, lw, 0, .18, s * q, 0xffffff, { skip: [], jit: 0 }); b.box('trim', lw, .02, q * 2, s * q, .18, 0, 0xffffff, { skip: [], jit: 0 }); }
  // die z-Linien laufen als kurze Stuecke (x-Linien oben zaehlen doppelt, deshalb hier gedreht)
  return b;
}

/* Dach mit Giebel zur Front: Rueckgabe { yU0 (Unterkante am First), peak } */
function gableRoof(b, W, D, y1, o = {}) {
  const so = o.so ?? .38, eo = o.eo ?? .34, rise = o.rise ?? 1.45, half = W / 2 + so, th = Math.atan2(rise, half), L = Math.hypot(half, rise), Dr = D + 2 * eo, t = o.t ?? .1;
  const yE = y1 - so * Math.tan(th), tan = Math.tan(th), yU0 = yE + half * tan;
  for (const sx of [-1, 1]) {
    b.push(); b.t(sx * half, yE, 0); if (sx > 0) b.ry(Math.PI); b.rz(th);
    b.box('roof', L + .03, t, Dr, L / 2, 0, 0, 0xffffff, { bev: .02, uv: o.uv ?? .62, skip: [] });
    if (o.verge !== false) for (const sz of [-1, 1]) b.box('trim', L + .03, .13, .05, L / 2, -.12, sz * (Dr / 2 - .025), o.vergeCol ?? PAL.white, { bev: .01, skip: [] });
    // Schindelreihen am Rand: zweite Lage an der Traufe
    b.pop();
    if (o.gutter !== false) { b.box('trim', .09, .08, Dr - .1, sx * (half + .01), yE - .09, 0, PAL.zinc, { bev: .02, skip: [] }); }
  }
  for (const sz of [-1, 1]) b.poly('wall', [[-W / 2, y1, sz * D / 2], [W / 2, y1, sz * D / 2], [0, y1 + (W / 2) * tan, sz * D / 2]], 0xffffff, { out: [0, y1 - 1, 0], uv: .5 });
  b.box('trim', .26, .09, Dr + .02, 0, yU0 + t / Math.cos(th) - .03, 0, o.ridge ?? PAL.stone2, { bev: .025, skip: [] });
  return { yU0, peak: yU0 + t / Math.cos(th) + .06, yE, half, tan, Dr };
}

/* ------------ Cottage (systemd) ------------ */
function cottage(b, v, M) {
  const P = [
    { dx: 0, wins: [-1.0, 1.0], ww: .46, sh: 0x2f5d62, chim: .85, shed: false, wood: false, door: 0x6a3b2a },
    { dx: -.75, wins: [.7], ww: .8, sh: 0x7a2f2f, chim: -.75, shed: true, wood: false, door: 0x2f5d62 },
    { dx: .7, wins: [-.7], ww: .62, sh: 0x3a5a40, chim: -.85, shed: false, wood: true, door: 0x7a2f2f },
  ][v];
  const W = v === 1 ? 2.7 : 3.2, D = 2.5, WH = 1.9, X0 = v === 1 ? -.4 : 0, Z0 = -.45, plH = .28, y0 = BASE + plH, y1 = y0 + WH, fz = D / 2;
  b.push().t(X0, 0, Z0);
  b.box('trim', W + .1, plH, D + .1, 0, BASE, 0, PAL.stone, { bev: .03, skip: [], jit: .08 });
  b.box('wall', W, WH, D, 0, y0, 0, 0xffffff, { bev: .02, uv: .5, skip: ['-y'] });
  const wd = PAL.wood;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('trim', .13, WH, .13, sx * W / 2, y0, sz * D / 2, wd, { bev: .012, skip: [] });
  for (const sz of [-1, 1]) { b.box('trim', W + .12, .13, .09, 0, y1 - .13, sz * D / 2, wd, { bev: .01, skip: [] }); b.box('trim', W + .12, .1, .09, 0, y0 + .02, sz * D / 2, wd, { bev: .01, skip: [] }); }
  for (const sx of [-1, 1]) {
    b.box('trim', .09, .13, D + .12, sx * W / 2, y1 - .13, 0, wd, { bev: .01, skip: [] }); b.box('trim', .09, .1, D + .12, sx * W / 2, y0 + .02, 0, wd, { bev: .01, skip: [] });
    b.box('trim', .09, WH - .15, .09, sx * W / 2, y0 + .1, 0, wd, { bev: .01, skip: [] });
    b.beam('trim', [sx * W / 2, y0 + .12, -D / 2 + .1], [sx * W / 2, y1 - .15, -.05], .1, wd, { d: .08 });
    b.beam('trim', [sx * W / 2, y0 + .12, D / 2 - .1], [sx * W / 2, y1 - .15, .05], .1, wd, { d: .08 });
  }
  const R = gableRoof(b, W, D, y1, { rise: 1.4 });
  for (const sz of [-1, 1]) { b.box('trim', .1, R.yU0 - y1, .08, 0, y1, sz * D / 2, wd, { skip: [] }); for (const sx of [-1, 1]) b.beam('trim', [sx * (W / 2 - .1), y1 + .02, sz * D / 2], [0, y1 + .78, sz * D / 2], .08, wd, { d: .1 }); }
  // Tuer, Fenster
  b.push().t(P.dx, y0 + .02, fz); door(b, .7, 1.3, { leaf: P.door }); b.pop();
  b.push().t(P.dx + (P.dx > .3 ? -.62 : .62), y0 + 1.15, fz); wallLamp(b, 0, 0); b.pop();
  P.wins.forEach((x, i) => { b.push().t(x, y0 + .72, fz); win(b, P.ww, .62, { shutter: P.ww < .7 ? P.sh : 0, flowers: v + i + 1 }); b.pop(); });
  b.push().t(0, y1 + .5, fz); discZ(b, 'glow', .17, .01, 0xffffff, 12, { jit: 0, ao: false }); ringZ(b, 'trim', .17, .25, 0, .05, PAL.white, 12); b.pop();
  for (const sx of [-1, 1]) { if (sx > 0 && (P.shed || P.wood)) continue; for (const z of (sx > 0 ? [-.5, .5] : [-.55, .55])) { b.push().t(sx * W / 2, y0 + .72, z).ry(sx * Math.PI / 2); win(b, .38, .58, { flowers: 0 }); b.pop(); } }
  b.push().t(0, y0 + .72, -fz).ry(Math.PI); win(b, .5, .6, { shutter: P.sh }); b.pop();
  // Anbau (v1): Schuppen mit Pultdach auf der +x-Seite
  if (P.shed) {
    const SW = .95, SH = 1.0, SD = 1.5, sx = W / 2 + SW / 2, sz = .2;
    b.box('trim', SW, .22, SD + .06, sx - .02, BASE, sz, PAL.stone, { bev: .02, skip: [] });
    b.box('wall', SW, SH, SD, sx, y0 - .06, sz, 0xffffff, { bev: .02, uv: .5, skip: ['-y'] });
    b.push().t(W / 2 - .04, y0 + SH - .06 + .08, sz).rz(-.2); b.box('roof', SW + .38, .07, SD + .3, (SW + .38) / 2, 0, 0, 0xffffff, { bev: .015, uv: .62, skip: [] }); b.pop();
    b.push().t(sx, y0 - .06, sz + SD / 2); b.push().t(0, 0, 0); door(b, .5, .95, { leaf: 0x5b3a2a, canopy: false, steps: false }); b.pop(); b.pop();
    for (const z of [-SD / 2 + .08, SD / 2 - .08]) b.box('trim', .1, SH, .1, W / 2 + SW, y0 - .06, sz + z, wd, { bev: .01, skip: [] });
  }
  // Holzstapel (v2) an der +x-Wand
  if (P.wood) for (let r = 0; r < 4; r++) for (let k = 0; k < 4 - (r > 2 ? 1 : 0); k++) { const x = W / 2 + .14 + k * .12 + (r % 2) * .06, y = BASE + .065 + r * .115; b.rod('trim', [x, y, -.2], [x, y, .8], .058, k % 2 ? PAL.woodL : 0x6e4a30, 6); }
  // Schornstein
  const cx = P.chim, yb = R.yE + (R.half - Math.abs(cx)) * R.tan - .3, ytop = R.peak + .45;
  b.box('trim', .46, ytop - yb, .46, cx, yb, -.3, PAL.brick, { bev: .012, skip: [], jit: .1 });
  for (let k = 0; k < 4; k++) b.box('trim', .48, .028, .48, cx, yb + (ytop - yb) * (k + 1) / 5, -.3, 0x4a2c26, { skip: [], jit: 0 });
  b.box('trim', .6, .08, .6, cx, ytop, -.3, PAL.stone, { bev: .02, skip: [] }); b.cyl('trim', .1, .22, cx - .1, ytop + .08, -.3, 0x7a3a2a, 8); b.cyl('trim', .1, .22, cx + .1, ytop + .08, -.3, 0x7a3a2a, 8);
  M.smoke.push([X0 + cx, ytop + .35, Z0 - .3, 1]);
  // Regenfallrohr + Tonne
  b.box('trim', .06, R.yE - .1 - BASE, .06, -(R.half - .1), BASE, fz - .12, PAL.zinc, { skip: [] }); b.box('trim', .06, R.yE - .1 - BASE, .06, R.half - .1, BASE, fz - .12, PAL.zinc, { skip: ['-y'] });
  M.peak = R.peak; M.lamp = [X0, Z0];
  b.pop();
  // Hof: Weg, Zaun, Tor, Briefkasten, Gartenlampe, Buesche
  const gx = X0 + P.dx, ff = 2.0, hw = 1.95;
  for (let i = 0; i < 3; i++) b.box('trim', .5, .02, .34, gx + (i % 2 ? .05 : -.05), BASE - .01 + .01, Z0 + fz + .72 + i * .4, PAL.stone, { bev: .01, skip: ['-y'], jit: .08, ao: false });
  const gl = Math.max(-hw, gx - .34), gr = Math.min(hw, gx + .34);
  fence(b, -hw, ff, gl, ff); fence(b, gr, ff, hw, ff);
  for (const s of [-1, 1]) b.box('trim', .09, .6, .09, gx + s * .36, BASE, ff, PAL.white, { bev: .015, skip: [] });
  fence(b, -hw, ff, -hw, ff - 1.3);
  if (!P.shed) fence(b, hw, ff, hw, ff - 1.3);
  const side = gx > .3 ? -1 : 1;
  mailbox(b, side * 1.5, ff + .08, side > 0 ? -.4 : .4);
  gardenLamp(b, -side * 1.6, 1.72);
  bush(b, X0 - W / 2 - .22, Z0 + fz - .05, .3); tuftFlowers(b, X0 - W / 2 - .22, Z0 + fz + .3, .22, v);
  if (!P.shed) { bush(b, X0 + W / 2 + .25, Z0 + fz - .1, .28); }
  bush(b, X0 - W / 2 - .2, Z0 - .5, .26); bush(b, X0 + .6, Z0 - D / 2 - .25, .3);
  barrel(b, X0 - (R.half - .2), Z0 + fz + .15, .17, .4, 0x2f6f9a);
}

/* ------------ Docker: Container-Stapel ------------ */
function container(b, o) {
  const cw = 1.75, ch = 1.45, cl = 3.6, hw = cw / 2, hl = cl / 2, tc = o.t || [1, 1, 1], col = new THREE.Color(tc[0], tc[1], tc[2]);
  const steel = 0x3a4352, cast = 0x242a35;
  b.push().t(o.x, o.y, o.z).ry(o.ry || 0);
  b.box('wall', cw, ch, cl, 0, 0, 0, col, { bev: .025, uv: .8, skip: ['-y', '+y'] });
  b.poly('roof', [[-hw + .03, ch, hl - .03], [hw - .03, ch, hl - .03], [hw - .03, ch, -hl + .03], [-hw + .03, ch, -hl + .03]], 0xffffff, { out: [0, 0, 0], uv: .8 });
  for (const sy of [0, ch - .07]) for (const sx of [-1, 1]) { b.box('trim', .07, .07, cl, sx * hw, sy, 0, steel, { skip: [] }); b.box('trim', cw, .07, .07, 0, sy, sx * hl, steel, { skip: [] }); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { b.box('trim', .17, ch, .17, sx * (hw - .06), 0, sz * (hl - .06), cast, { bev: .02, skip: [] }); }
  if (o.doors !== false) {
    for (const x of [-.62, -.24, .24, .62]) { b.rod('trim', [x, .1, hl + .035], [x, ch - .1, hl + .035], .02, 0xaab2c0, 5); b.box('trim', .09, .05, .035, x, .38, hl + .05, steel, { skip: [] }); b.box('trim', .09, .05, .035, x, ch - .42, hl + .05, steel, { skip: [] }); }
    b.box('trim', .025, ch - .16, .03, 0, .06, hl + .02, 0x15191f, { skip: [] });
    b.box('trim', .12, .09, .05, 0, .62, hl + .05, steel, { bev: .01, skip: [] }); b.blob('trim', .05, 0, .55, hl + .09, PAL.brass, { detail: 0, rough: .05, ao: false });
    if (o.decals) {
      b.push().t(0, ch - .3, hl + .012); decalQuad(b, 1.1, .2, [1, 0], 0xf0f0f0); b.pop();
      b.push().t(-.3, .05, hl + .012); decalQuad(b, .7, .12, [2, 0], 0xffffff); b.pop();
    }
  }
  if (o.decals) {
    b.push().t(hw + .012, .42, o.dshift || 0).ry(Math.PI / 2); decalQuad(b, 1.7, .5, [0, 0], 0xf4f4f4); b.pop();
    b.push().t(-hw - .012, .5, .2).ry(-Math.PI / 2); decalQuad(b, .8, .4, [2, 2], 0xe0e0e0); b.pop();
    b.push().t(hw + .012, .3, -1.2).ry(Math.PI / 2); decalQuad(b, .5, .25, [3, 0], 0xf0f0f0); b.pop();
  }
  if (o.win) {
    b.push().t(hw, .5, .7).ry(Math.PI / 2); win(b, .95, .6, { shutter: o.win, flowers: 2 }); b.pop();
    b.push().t(hw, .5, -.8).ry(Math.PI / 2); win(b, .5, .6, { cross: false }); b.pop();
    b.push().t(hw, 1.12, .7).ry(Math.PI / 2).rx(-.25); b.box('roof', 1.45, .06, .45, 0, 0, .22, 0xffffff, { bev: .015, uv: .8, skip: [] }); b.pop();
  }
  b.pop();
}
function ladder(b, x, y, z, h, ry = 0) { b.push().t(x, y, z).ry(ry); for (const s of [-.14, .14]) b.rod('trim', [s, 0, 0], [s, h, 0], .022, PAL.steel, 5); for (let i = 1; i < h / .24; i++) b.rod('trim', [-.14, i * .24, 0], [.14, i * .24, 0], .015, PAL.steel, 4); b.pop(); }
function docker(b, v, M) {
  const T = [[1.12, 1.12, 1.2], [.86, .92, 1], [1.05, .85, .72], [.95, 1.02, .9]];
  const ch = 1.45, Z0 = -.2;
  let top = BASE + ch * 2, sx = 0, sz = 0;
  if (v === 0) {
    container(b, { x: -.92, y: BASE, z: Z0, t: T[0], decals: true, dshift: .2 }); container(b, { x: .92, y: BASE, z: Z0, t: T[1], win: 0x2f5d62, decals: false });
    container(b, { x: 0, y: BASE + ch, z: Z0 - .05, ry: Math.PI / 2, t: T[2], decals: true, doors: true, dshift: 0 });
    b.cyl('trim', .07, .55, -1.2, BASE + ch * 2, Z0 + .6, PAL.steelD, 8); b.cyl('trim', .11, .06, -1.2, BASE + ch * 2 + .55, Z0 + .6, PAL.steelD, 8); M.smoke.push([-1.2, BASE + ch * 2 + .65, Z0 + .6, .9]);
    top = BASE + ch * 2; sx = 0.0; sz = Z0 - .05;
    ladder(b, -.2, BASE, Z0 + 1.7, ch * 2 - .1, 0);
  } else if (v === 1) {
    container(b, { x: -.92, y: BASE, z: Z0 - .35, t: T[3], decals: true, dshift: .0 }); container(b, { x: .92, y: BASE, z: Z0 + .25, t: T[0], decals: true, dshift: -.3 });
    container(b, { x: -.92, y: BASE + ch, z: Z0 + .25, t: T[1], win: 0x7a2f2f, decals: false }); b.box('glow', .5, .07, .05, 0, BASE + ch - .5, 0, 0xffffff, { skip: [], ao: false });
    top = BASE + ch * 2; sx = -.92; sz = Z0 + .25;
    ladder(b, .1, BASE, Z0 + 1.9, ch - .1, 0);
  } else {
    container(b, { x: -.92, y: BASE, z: Z0, t: T[2], decals: true }); container(b, { x: -.92, y: BASE + ch, z: Z0, t: T[0], decals: true, dshift: .3 }); container(b, { x: -.92, y: BASE + ch * 2, z: Z0, t: T[1], win: 0x3a5a40, decals: false });
    container(b, { x: .92, y: BASE, z: Z0 + .15, t: T[3], decals: true, dshift: -.2 });
    top = BASE + ch * 3; sx = -.92; sz = Z0;
    b.cyl('trim', .07, .5, -1.5, top, Z0 - .9, PAL.steelD, 8); M.smoke.push([-1.5, top + .6, Z0 - .9, .9]);
    ladder(b, .1, BASE + .01, Z0 + 1.9, ch - .1, 0);
  }
  // Beleuchtung ueber den Tueren und Umfeld
  for (const x of v === 0 ? [-.92, .92] : v === 1 ? [-.92, .92] : [-.92, .92]) { const zf = v === 1 ? (x < 0 ? Z0 - .35 : Z0 + .25) : Z0 + (v === 2 && x > 0 ? .15 : 0); b.box('trim', .5, .06, .12, x, BASE + ch - .02, zf + 1.86, PAL.steelD, { skip: [] }); b.box('glow', .4, .05, .08, x, BASE + ch - .06, zf + 1.86, 0xffffff, { skip: [], ao: false }); }
  // Paletten, Fass, Kisten
  for (let i = 0; i < 3; i++) b.box('trim', .85, .06, .12, -.2 + (v === 0 ? 0 : 1.2), BASE, 1.45 + i * .32 - .0, PAL.woodL, { skip: ['-y'], jit: .15 });
  crate(b, v === 2 ? 1.5 : .0, 1.65, .34, .3); crate(b, v === 2 ? 1.5 : .0, 1.65, .3, -.2, PAL.wood); b.push().t(0, .34, 0); crate(b, v === 2 ? 1.5 : .0, 1.65, .26, .7); b.pop();
  barrel(b, 1.75, 1.6, .2, .45, 0xc0392b); barrel(b, 1.45, 1.8, .18, .4, 0x2f6f9a);
  bush(b, 1.75, -1.7, .28); bush(b, -1.7, 1.6, .24); gardenLamp(b, 1.8, 1.0);
  M.peak = top; M.lamp = [sx, sz];
}

/* ------------ Timer: Uhrturm ------------ */
function tower(b, v, M) {
  const Zt = -.4, y0 = BASE + .4, SH = 2.2, y1 = y0 + SH, CH = 1.2, y2 = y1 + .16, y3 = y2 + CH, BH = .85, y4 = y3 + .16, y5 = y4 + BH;
  b.push().t(0, 0, Zt);
  b.box('trim', 2.15, .4, 2.15, 0, BASE, 0, PAL.stone2, { bev: .04, skip: [], jit: .08 });
  b.box('wall', 1.65, SH, 1.65, 0, y0, 0, 0xffffff, { bev: .02, uv: .6, skip: ['-y'] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('trim', .2, SH, .2, sx * .83, y0, sz * .83, 0xcfc7b4, { bev: .02, skip: [], jit: .05 });
  for (const yy of [y0 + .9, y0 + 1.5]) b.box('trim', 1.78, .06, 1.78, 0, yy, 0, 0xcfc7b4, { bev: .01, skip: [] });
  b.box('trim', 1.95, .16, 1.95, 0, y1, 0, 0xd8d0bc, { bev: .03, skip: [] });
  b.box('wall', 1.5, CH, 1.5, 0, y2, 0, 0xffffff, { bev: .02, uv: .6, skip: ['-y'] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('trim', .17, CH, .17, sx * .75, y2, sz * .75, 0xcfc7b4, { bev: .02, skip: [], jit: .05 });
  b.box('trim', 1.9, .16, 1.9, 0, y3, 0, 0xd8d0bc, { bev: .03, skip: [] });
  // Zifferblaetter auf vier Seiten
  M.clock = []; const cy = y2 + CH / 2;
  for (let i = 0; i < 4; i++) { const ry = i * Math.PI / 2, off = .76; b.push().ry(ry).t(0, cy, off); ringZ(b, 'trim', .5, .6, 0, .07, PAL.brass, 22); b.pop(); M.clock.push({ x: Math.sin(ry) * off, y: cy, z: Zt + Math.cos(ry) * off, ry, r: .5 }); }
  // Glockenstube mit Rundbogen-Oeffnungen, innen warm
  b.box('trim', 1.3, BH, 1.3, 0, y4, 0, 0x1a1f2a, { skip: [] });
  for (let i = 0; i < 4; i++) { b.push().ry(i * Math.PI / 2); b.box('glow', .5, BH * .62, .03, 0, y4 + .1, .66, 0xffffff, { skip: [], ao: false }); b.box('trim', .06, BH * .65, .05, 0, y4 + .08, .67, 0x1a1f2a, { skip: [] }); b.box('trim', .6, .08, .09, 0, y4 + .1 + BH * .62, .66, 0xd8d0bc, { bev: .015, skip: [] }); b.pop(); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('trim', .22, BH, .22, sx * .64, y4, sz * .64, 0xcfc7b4, { bev: .03, skip: [] });
  b.lathe('trim', [[.0, y4 + .3], [.1, y4 + .32], [.2, y4 + .12], [.22, y4 + .04]], 10, PAL.brass, {});       // Glocke
  // Dach
  const hb = 1.12, hh = v === 1 ? 1.95 : 1.5, rr = [PAL.stone2];
  b.box('trim', 2.3, .1, 2.3, 0, y5, 0, 0xd8d0bc, { bev: .02, skip: [] });
  for (let i = 0; i < 4; i++) { b.push().ry(i * Math.PI / 2); b.poly('roof', [[-hb, y5 + .1, hb], [hb, y5 + .1, hb], [0, y5 + .1 + hh, 0]], 0xffffff, { out: [0, y5, 0], uv: .62 }); b.pop(); }
  if (v === 2) { b.blob('trim', .3, 0, y5 + .1 + hh, 0, PAL.brass, { detail: 1, rough: 0, ao: false }); }
  b.rod('trim', [0, y5 + hh, 0], [0, y5 + hh + .5, 0], .03, PAL.steelD, 5); b.box('trim', .28, .1, .03, .16, y5 + hh + .33, 0, PAL.brass, { skip: [] });
  M.peak = y5 + hh + .3; M.lamp = [0, Zt];
  // Tuer mit Bogen, Fenster
  b.push().t(0, y0 + .02, .83); door(b, .62, 1.05, { leaf: 0x3a2a22, canopy: true }); b.pop();
  b.push().t(0, y0 + 1.55, .83); win(b, .32, .5, { cross: true }); b.pop();
  for (const sx of [-1, 1]) { b.push().t(sx * .83, y0 + 1.35, 0).ry(sx * Math.PI / 2); win(b, .26, .6, {}); b.pop(); }
  b.push().t(0, y0 + 1.1, -.83).ry(Math.PI); win(b, .26, .6, {}); b.pop();
  b.pop();
  // Platte "TIMER" und Umfeld
  b.push().t(1.15, BASE, Zt + 1.7); b.box('trim', .06, .6, .06, 0, 0, 0, PAL.wood, { skip: [] }); b.box('trim', .7, .3, .05, 0, .55, 0, 0x2a2018, { bev: .01, skip: [] }); b.push().t(0, .58, .03); decalQuad(b, .62, .26, [0, 2], 0xf0e4c0); b.pop(); b.pop();
  bush(b, -1.5, Zt + .9, .3); bush(b, 1.45, Zt + .75, .26); bush(b, -1.4, Zt - 1.2, .28); bush(b, 1.5, Zt - 1.2, .32); tuftFlowers(b, -1.5, Zt + 1.25, .25, 2);
  b.push().t(-1.3, BASE, 1.5); b.box('trim', 1.0, .05, .3, 0, .3, 0, PAL.woodL, { bev: .01, skip: [] }); b.box('trim', 1.0, .3, .04, 0, .38, -.14, PAL.woodL, { skip: [] }); for (const s of [-.4, .4]) b.box('trim', .06, .3, .26, s, 0, 0, PAL.steelD, { skip: [] }); b.pop();
  gardenLamp(b, 1.7, 1.55); gardenLamp(b, -1.75, .6, .8);
  for (let i = 0; i < 3; i++) b.box('trim', .5, .02, .34, (i % 2 ? .06 : -.06), BASE - .01 + .01, Zt + 1.3 + i * .4, PAL.stone, { bev: .01, skip: ['-y'], jit: .08, ao: false });
  fence(b, -1.95, 2.0, -.4, 2.0, 0x2c3340, .35); fence(b, .4, 2.0, 1.95, 2.0, 0x2c3340, .35);
}

/* ------------ Process: runde Scheune mit Kuppel ------------ */
function barn(b, v, M) {
  const R = 1.5, Zb = -.4, y0 = BASE + .3, WHt = 1.75, yt = y0 + WHt, Hd = 1.35;
  b.push().t(0, 0, Zb);
  b.lathe('trim', [[R + .1, BASE], [R + .1, BASE + .3]], 24, PAL.stone, { cap: 'top', uv: 0, jit: .06 });
  b.lathe('wall', [[R, y0], [R, yt]], 28, 0xffffff, { uv: .8 });
  for (let i = 0; i < 8; i++) { const a = (i + .5) * Math.PI / 4; b.push().ry(a).t(0, 0, R); b.box('trim', .16, WHt, .1, 0, y0, .0, PAL.wood, { bev: .01, skip: [] }); b.pop(); }
  b.lathe('trim', [[R + .1, yt - .14], [R + .1, yt + .06]], 28, 0x3a2a20, { cap: 'top' });
  b.lathe('trim', [[R + .06, y0 + .02], [R + .06, y0 + .12]], 28, 0x3a2a20, { cap: 'top' });
  const prof = []; for (let k = 0; k <= 7; k++) { const th = k / 7 * Math.PI / 2 * .98; prof.push([(R + .15) * Math.cos(th), yt + .06 + Hd * Math.sin(th)]); }
  b.lathe('roof', prof, 28, 0xffffff, { uv: .9 });
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; for (let k = 0; k < prof.length - 1; k++) { const p0 = prof[k], p1 = prof[k + 1], o = .02; b.rod('trim', [Math.cos(a) * (p0[0] + o), p0[1] + o, Math.sin(a) * (p0[0] + o)], [Math.cos(a) * (p1[0] + o), p1[1] + o, Math.sin(a) * (p1[0] + o)], .022, PAL.steelD, 4); } }
  let peak = yt + .06 + Hd;
  if (v === 1) {   // Laterne auf der Kuppel
    const ly = peak - .05; b.lathe('trim', [[.36, ly], [.36, ly + .5]], 8, 0x3a2a20, { cap: true, flat: true });
    for (let i = 0; i < 8; i++) { b.push().t(0, ly + .08, 0).ry(i * Math.PI / 4 + Math.PI / 8).t(0, 0, .35); b.box('glow', .22, .32, .03, 0, 0, 0, 0xffffff, { skip: [], ao: false }); b.pop(); }
    b.cone('roof', .5, .32, 0, ly + .5, 0, 0xffffff, 8, { uv: .9 }); peak = ly + .82;
  }
  if (v === 2) { // Silo mit Fischschuppen-Kegeldach, Baendern und Leiter
    const sx = 1.62, sz = -.55, sh = 2.9, sr = .45; b.push().t(sx, 0, sz);
    b.lathe('trim', [[sr + .07, BASE], [sr + .07, BASE + .25]], 14, PAL.stone, { cap: 'top' }); b.lathe('wall', [[sr, BASE + .25], [sr, BASE + sh]], 16, 0xffffff, { uv: .8 });
    for (const k of [.5, 1.3, 2.1]) b.lathe('trim', [[sr + .02, BASE + k], [sr + .02, BASE + k + .07]], 16, PAL.steelD, { cap: 'top' });
    b.lathe('roof', [[sr + .1, BASE + sh], [sr * .6, BASE + sh + .35], [.0, BASE + sh + .62]], 16, 0xffffff, { uv: .9, flat: true });
    b.rod('trim', [0, BASE + sh + .6, 0], [0, BASE + sh + .9, 0], .02, PAL.steel, 4);
    for (const s of [-.07, .07]) b.rod('trim', [s, BASE + .3, sr + .03], [s, BASE + sh - .1, sr + .03], .015, PAL.steel, 4); for (let i = 1; i < 11; i++) b.rod('trim', [-.07, BASE + .3 + i * .23, sr + .03], [.07, BASE + .3 + i * .23, sr + .03], .012, PAL.steel, 4);
    b.push().ry(.9).t(0, BASE + 1.0, sr + .01); b.box('glow', .14, .2, .03, 0, 0, 0, 0xffffff, { skip: [], ao: false }); b.pop();
    b.pop();
  }
  b.push();
  b.pop();
  // Bullaugen
  for (const a of [-1.05, -.55, .55, 1.05, 2.2, 3.1, 4.1]) { b.push().ry(a).t(0, y0 + 1.15, R + .01); discZ(b, 'glow', .2, 0, 0xffffff, 14, { jit: 0, ao: false }); ringZ(b, 'trim', .2, .28, 0, .05, PAL.brass, 14); b.rod('trim', [-.2, 0, .04], [.2, 0, .04], .014, PAL.brass, 4); b.rod('trim', [0, -.2, .04], [0, .2, .04], .014, PAL.brass, 4); b.pop(); }
  // grosses Tor mit Vordach, Lampe
  b.push().t(0, y0 + .02, R - .02);
  b.box('trim', 1.3, 1.5, .1, 0, 0, .0, 0x2a1d16, { bev: .02, skip: [] });
  for (const s of [-1, 1]) { b.box('trim', .58, 1.38, .06, s * .31, .05, .06, 0x6e4a30, { bev: .015, skip: [] }); b.beam('trim', [s * .58, .1, .1], [s * .04, 1.4, .1], .07, 0x3a2a20, { d: .04 }); b.beam('trim', [s * .04, .1, .1], [s * .58, 1.4, .1], .07, 0x3a2a20, { d: .04 }); }
  b.box('glow', .8, .16, .04, 0, 1.55, .0, 0xffffff, { skip: [], ao: false });
  b.push().t(0, 1.85, .0).rx(-.3); b.box('roof', 1.8, .07, .75, 0, 0, .37, 0xffffff, { bev: .02, uv: .9, skip: [] }); b.pop();
  for (const s of [-1, 1]) b.beam('trim', [s * .82, 1.62, .04], [s * .82, 1.9, .55], .06, PAL.wood, {});
  b.box('trim', 1.5, .1, .5, 0, -.2, .3, PAL.slabHi, { bev: .02, skip: [] });
  b.pop();
  M.peak = peak; M.lamp = [0, Zb];
  b.pop();
  // Heuballen, Fass, Kisten, Gartenbeet, Lampe
  for (const [x, z, ry] of v === 0 ? [[-1.55, 1.2, .3], [-1.0, 1.55, -.3]] : [[-1.5, 1.3, .2], [1.45, 1.45, .6]]) { b.push().t(x, BASE + .3, z).ry(ry).rx(Math.PI / 2); b.lathe('trim', [[.3, -.3], [.3, .3]], 12, 0xd8b45a, { cap: true, jit: .1 }); for (const k of [-.18, .18]) b.lathe('trim', [[.312, k - .015], [.312, k + .015]], 12, 0x5a3a20, {}); b.pop(); }
  b.push().t(-1.0, BASE + .6, 1.52).ry(.1).rx(Math.PI / 2); b.lathe('trim', [[.28, -.3], [.28, .3]], 12, 0xc9a24c, { cap: true, jit: .1 }); b.pop();
  barrel(b, 1.2, 1.7, .2, .45, 0x6b4a2f); crate(b, 1.7, 1.2, .32, .2); gardenLamp(b, -1.9, 1.95, .8); gardenLamp(b, 1.9, 1.95, .8);
  bush(b, 1.9, -.2, .3); bush(b, -1.95, -.8, .28); bush(b, .3, 1.95, .24); tuftFlowers(b, .3, 1.7, .25, 1);
  fence(b, -1.95, 2.05, -.8, 2.05, 0x7a5a3a, .36); fence(b, .8, 2.05, 1.95, 2.05, 0x7a5a3a, .36);
}

/* ------------ Sonstiges: Funkhuette mit Mast ------------ */
function hut(b, v, M) {
  const W = 2.9, D = 2.1, WH = 1.55, X0 = v === 1 ? -.2 : -.1, Z0 = -.2, plH = .2, y0 = BASE + plH, y1 = y0 + WH, fz = D / 2;
  b.push().t(X0, 0, Z0);
  b.box('trim', W + .1, plH, D + .1, 0, BASE, 0, PAL.stone2, { bev: .03, skip: [], jit: .08 });
  b.box('wall', W, WH, D, 0, y0, 0, 0xffffff, { bev: .02, uv: .6, skip: ['-y'] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box('trim', .12, WH, .12, sx * W / 2, y0, sz * D / 2, 0x2f3846, { bev: .01, skip: [] });
  const R = gableRoof(b, W, D, y1, { rise: .6, so: .3, eo: .3, t: .08, uv: .8, ridge: 0x3a4352, vergeCol: 0x2f3846 });
  // Tuer + Fenster + Schilder
  b.push().t(-.55, y0 + .02, fz); door(b, .66, 1.2, { leaf: 0x3a4b5e, canopy: true }); b.pop();
  b.push().t(-.55, y0 + 1.0, fz + .12); b.push().t(0, 0, 0); decalQuad(b, .5, .3, [3, 1], 0xffffff); b.pop(); b.pop();
  b.push().t(.85, y0 + .65, fz); win(b, .7, .6, { shutter: 0x3a4b5e }); b.pop();
  b.push().t(0, y1 + .2, fz + .02); b.box('trim', .78, .3, .04, 0, 0, -.0, 0x1b222c, { bev: .01, skip: [] }); b.push().t(0, .02, .025); decalQuad(b, .7, .26, [0, 1], 0xf5f5f5); b.pop(); b.pop();
  for (const z of [-.45, .45]) { b.push().t(-W / 2, y0 + .65, z).ry(-Math.PI / 2); win(b, .5, .5, {}); b.pop(); }
  b.push().t(W / 2, y0 + .65, 0).ry(Math.PI / 2); win(b, .6, .5, {}); b.pop();
  // Solarpaneel auf der Westseite des Dachs
  b.push().t(R.half * .45, R.yE + R.half * .55 * R.tan + .12, 0).rz(-Math.atan(R.tan) * 1).t(0, 0, 0);
  b.pop();
  b.push().t(-R.half * .5, R.yE + (R.half * .5) * R.tan + .13, .0).rz(Math.atan(R.tan));
  b.box('trim', 1.05, .05, 1.35, 0, 0, 0, 0x1c3a6b, { skip: [], jit: .04 });
  for (let i = 1; i < 4; i++) b.box('trim', 1.05, .01, .018, 0, .05, -.675 + i * .3375, 0x8aa3c8, { skip: [], jit: 0, ao: false });
  for (let i = 1; i < 3; i++) b.box('trim', .018, .01, 1.35, -.525 + i * .35, .05, 0, 0x8aa3c8, { skip: [], jit: 0, ao: false });
  b.pop();
  b.box('trim', .09, .4, .09, 1.2, R.yE + .35 * R.tan, 0, PAL.steelD, { skip: [] });
  if (v === 1) { b.cyl('trim', .06, .7, .9, R.peak - .1, -.45, PAL.steelD, 8); b.cyl('trim', .1, .05, .9, R.peak + .6, -.45, PAL.steelD, 8); M.smoke.push([X0 + .9, R.peak + .75, Z0 - .45, .8]); }
  b.pop();
  // Gittermast hinten rechts
  const mx = 1.45, mz = -1.45, MH = 3.9, bw = .34, tw = .1, levels = 6;
  const leg = (s1, s2, t) => { const k = 1 - t, w = bw * k + tw * t; return [mx + s1 * w, BASE + t * MH, mz + s2 * w]; };
  for (const [s1, s2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.rod('trim', leg(s1, s2, 0), leg(s1, s2, 1), .028, PAL.steel, 4);
  for (let l = 0; l < levels; l++) { const t0 = l / levels, t1 = (l + 1) / levels; const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) { const a = c[i], d = c[(i + 1) % 4]; b.rod('trim', leg(a[0], a[1], t1), leg(d[0], d[1], t1), .014, PAL.steel, 3); b.rod('trim', leg(a[0], a[1], t0), leg(d[0], d[1], t1), .012, PAL.steel, 3); } }
  b.box('trim', .5, .06, .5, mx, BASE, mz, PAL.steelD, { bev: .01, skip: [] });
  b.rod('trim', [mx, BASE + MH, mz], [mx, BASE + MH + .45, mz], .02, PAL.steel, 4);
  M.blink = [mx, BASE + MH + .5, mz];
  for (const [h, w] of [[.65, .5], [.78, .38]]) b.rod('trim', [mx - w, BASE + MH * h, mz], [mx + w, BASE + MH * h, mz], .015, PAL.steel, 4);
  // Kabel zur Huette
  b.rod('trim', [mx - .2, BASE + .3, mz + .2], [X0 + W / 2 + .02, BASE + .5, Z0 - .3], .02, 0x15181f, 4);
  // Parabolantenne
  b.push().t(X0 - W / 2 - .45, BASE, Z0 + .5); b.rod('trim', [0, 0, 0], [0, 1.9, 0], .035, PAL.steelD, 6); b.box('trim', .26, .08, .26, 0, 0, 0, PAL.steelD, { bev: .01, skip: [] });
  b.push().t(0, 1.9, 0).ry(.8).rz(1.0); b.lathe('trim', [[0, 0], [.16, .015], [.3, .065], [.43, .15], [.5, .22]], 14, 0xdfe5ee, { cap: false }); b.rod('trim', [0, 0, 0], [0, .62, 0], .014, PAL.steelD, 4); b.blob('trim', .05, 0, .62, 0, PAL.steelD, { detail: 0, rough: 0, ao: false }); b.pop(); b.pop();
  // Generator, Kanister, Kiste, Zaun, Lampe
  b.box('trim', .7, .5, .45, 1.45, BASE, .95, 0xb8472a, { bev: .03 }); b.box('trim', .5, .06, .3, 1.45, BASE + .5, .95, PAL.steelD, { skip: [] }); b.rod('trim', [1.25, BASE + .5, .95], [1.25, BASE + .85, .95], .025, PAL.steelD, 5);
  barrel(b, 1.9, 1.4, .18, .4, 0xc0392b); barrel(b, 1.6, 1.62, .18, .4, 0x2f6f9a); crate(b, -1.6, 1.5, .34, .4); crate(b, -1.25, 1.75, .28, -.2, PAL.wood);
  gardenLamp(b, -1.9, 1.0, .85); bush(b, -1.95, -1.4, .3); bush(b, 0, -1.9, .28); bush(b, 1.95, -.5, .26);
  for (let i = 0; i < 3; i++) b.box('trim', .5, .02, .34, -.62 + X0 * 0, BASE, Z0 + fz + .72 + i * .35, PAL.stone, { bev: .01, skip: ['-y'], jit: .08, ao: false });
  fence(b, -1.95, 2.05, -.95, 2.05, 0x6a7384, .4); fence(b, -.25, 2.05, 1.95, 2.05, 0x6a7384, .4);
  M.peak = R.peak; M.lamp = [X0, Z0]; M.top = BASE + MH + .7;
}
export const BUILDERS = { systemd: cottage, 'systemd-user': cottage, docker, timer: tower, process: barn, other: hut };
