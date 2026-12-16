/* Bauteile: wiederverwendbare Einzelteile (Fenster, Tuer, Zaun, Laterne, Busch ...) fuer die Haeuser. Alles in lokalen Rahmen: +z zeigt aus der Wand heraus. */
import { THREE } from './c3kit.js';
import { decalUV } from './c3c_tex.js';

export const PAL = {
  stone: 0x7a808c, stone2: 0x666c78, slab: 0x59606c, slabHi: 0x6c7480, wood: 0x4b3326, woodL: 0x8a6240, white: 0xe9e4d6, zinc: 0x9aa4b0, brass: 0xd0a24a, brick: 0x8b4a39, dark: 0x1a1f2c,
  green: 0x3d7a46, green2: 0x2f6a3a, green3: 0x58935a, red: 0xc0392b, steel: 0x7e8a9c, steelD: 0x434c5c,
};
const C = h => new THREE.Color(h);
const FLOWER = [0xe85a7a, 0xf2c94c, 0xf5f0ff, 0xb07cf0, 0xf08a3c];

/* Fenster: Mitte unten bei x=0, Wand bei z=0, Glas leuchtet ('glow'). w,h = Lichtmass */
export function win(b, w, h, o = {}) {
  const fw = o.fw ?? .07, dep = .1, frame = o.frame ?? PAL.white;
  b.push();
  b.box('glow', w, h, .03, 0, 0, .0, 0xffffff, { skip: ['-z'], jit: 0, ao: false });             // Scheibe
  b.box('trim', w + fw * 2, fw, dep, 0, -fw, 0, frame, { bev: .012, skip: ['-z'] });             // unten (Fensterbrett folgt)
  b.box('trim', w + fw * 2, fw, dep, 0, h, 0, frame, { bev: .012, skip: ['-z'] });
  b.box('trim', fw, h, dep, -w / 2 - fw / 2, 0, 0, frame, { bev: .012, skip: ['-z'] });
  b.box('trim', fw, h, dep, w / 2 + fw / 2, 0, 0, frame, { bev: .012, skip: ['-z'] });
  if (o.cross !== false) { b.box('trim', fw * .55, h, dep * .8, 0, 0, .0, frame, { skip: ['-z'] }); b.box('trim', w, fw * .55, dep * .8, 0, h * .52, 0, frame, { skip: ['-z'] }); }
  if (o.sill !== false) b.box('trim', w + .3, .07, .2, 0, -fw - .07, .06, PAL.stone, { bev: .015, skip: ['-z'] });
  if (o.shutter) {
    const sc = o.shutter; for (const s of [-1, 1]) {
      b.box('trim', w * .46, h, .05, s * (w / 2 + fw + w * .23 + .02), 0, .0, sc, { bev: .01, skip: ['-z'] });
      for (let i = 1; i < 6; i++) b.box('trim', w * .4, .014, .03, s * (w / 2 + fw + w * .23 + .02), h * i / 6, .03, 0x0, { skip: ['-z'], jit: 0, ao: false });
    }
  }
  if (o.flowers) flowerBox(b, w + .1, o.flowers);
  b.pop();
}
export function flowerBox(b, w, seedHue = 0) {
  b.push();
  b.box('trim', w, .15, .17, 0, -.27, .14, PAL.woodL, { bev: .015, skip: [] });
  const n = Math.max(3, Math.round(w / .12));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + .08 + i * (w - .16) / (n - 1);
    b.blob('trim', .075, x, -.12, .14, PAL.green2, { detail: 0, rough: .3, ao: false });
    if (i % 2 === 0 || n < 5) b.blob('trim', .05, x + .015, -.045, .16, FLOWER[(i + seedHue) % FLOWER.length], { detail: 0, rough: .15, ao: false });
  }
  b.pop();
}
/* Kreisfoermige Flaeche/Ring in der xy-Ebene, Normale +z: Ring zwischen r0 und r1 */
export function discZ(b, grp, r, z, col, seg = 16, o = {}) {
  const pts = []; for (let i = 0; i < seg; i++) { const a = i / seg * Math.PI * 2; pts.push([Math.cos(a) * r, Math.sin(a) * r, z]); }
  b.poly(grp, pts, col, Object.assign({ out: [0, 0, z - 1] }, o));
}
export function ringZ(b, grp, r0, r1, z, dz, col, seg = 16) {
  for (let i = 0; i < seg; i++) {
    const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    b.poly(grp, [[c0 * r1, s0 * r1, z + dz], [c1 * r1, s1 * r1, z + dz], [c1 * r0, s1 * r0, z + dz], [c0 * r0, s0 * r0, z + dz]], col, { out: [0, 0, z - 1], jit: 0 });   // Stirnseite
    b.poly(grp, [[c0 * r1, s0 * r1, z], [c1 * r1, s1 * r1, z], [c1 * r1, s1 * r1, z + dz], [c0 * r1, s0 * r1, z + dz]], col, { out: [0, 0, z + dz / 2], jit: 0 });     // Aussenwand
  }
}
/* Tuer: Mitte unten bei x=0 an der Wand z=0. Rahmen, Blatt, Glasfenster (leuchtet), Klinke, Vordach auf Konsolen, Stufen */
export function door(b, w, h, o = {}) {
  const leaf = o.leaf ?? 0x5b3a2a;
  b.push();
  b.box('trim', w + .22, h + .1, .12, 0, 0, -.02, PAL.white, { bev: .015, skip: ['-z'] });
  b.box('trim', w, h, .1, 0, 0, .0, leaf, { bev: .015, skip: ['-z'] });
  for (const dx of [-1, 1]) b.box('trim', w * .38, h * .42, .03, dx * w * .22, h * .08, .06, new THREE.Color(leaf).multiplyScalar(1.25), { bev: .01, skip: ['-z'] });   // Fuellung unten
  if (o.glass !== false) b.box('glow', w * .62, h * .22, .03, 0, h * .64, .06, 0xffffff, { skip: ['-z'], jit: 0, ao: false });
  if (o.glass !== false) { b.box('trim', w * .66, .03, .05, 0, h * .64 - .03, .07, PAL.white, { skip: ['-z'] }); b.box('trim', w * .66, .03, .05, 0, h * .86, .07, PAL.white, { skip: ['-z'] }); b.box('trim', .03, h * .22, .05, 0, h * .64, .07, PAL.white, { skip: ['-z'] }); }
  b.rod('trim', [w * .36, h * .45, .1], [w * .36, h * .45, .17], .022, PAL.brass, 5);                           // Klinke
  b.blob('trim', .035, w * .36, h * .45, .17, PAL.brass, { detail: 0, rough: 0, ao: false });
  if (o.canopy !== false) {
    const cw = w + .5, cd = .62;
    b.push().t(0, h + .22, .05).rx(-.2);
    b.box('roof', cw, .07, cd, 0, 0, cd / 2, 0xffffff, { bev: .02, uv: .5, skip: ['-z'] }); b.pop();
    for (const s of [-1, 1]) b.beam('trim', [s * (cw / 2 - .08), h + .02, .02], [s * (cw / 2 - .08), h + .2, .5], .045, PAL.wood, {});
  }
  if (o.steps !== false) { b.box('trim', w + .5, .09, .34, 0, -.2, .17, PAL.slabHi, { bev: .015, skip: ['-z'] }); b.box('trim', w + .3, .09, .22, 0, -.11, .1, PAL.slab, { bev: .015, skip: ['-z'] }); }
  b.pop();
}
/* kleine Wandlaterne neben der Tuer (leuchtet) */
export function wallLamp(b, x, y) { b.push().t(x, y, 0); b.box('trim', .08, .2, .06, 0, 0, .03, PAL.steelD, { skip: [] }); b.box('trim', .06, .04, .16, 0, .08, .1, PAL.steelD, { skip: [] }); b.box('glow', .1, .14, .1, 0, -.04, .2, 0xffffff, { bev: .01, skip: [], ao: false }); b.pop(); }

export function bush(b, x, z, r, cols = [PAL.green, PAL.green2, PAL.green3]) {
  b.blob('trim', r, x, .2 + r * .62, z, cols[Math.floor(b.rnd() * cols.length)], { detail: 1, sy: .82, rough: .35, ao: false });
  if (r > .2) b.blob('trim', r * .66, x + r * .6, .2 + r * .5, z + r * .3, cols[Math.floor(b.rnd() * cols.length)], { detail: 1, sy: .8, rough: .35, ao: false });
}
export function tuftFlowers(b, x, z, r, hue = 0) { for (let i = 0; i < 4; i++) { const a = i * 1.7 + hue; b.blob('trim', .045, x + Math.cos(a) * r, .2 + r * .9 + .05 * (i % 2), z + Math.sin(a) * r, FLOWER[(i + hue) % FLOWER.length], { detail: 0, rough: .1, ao: false }); } }

/* Zaunstueck von (x0,z0) nach (x1,z1) mit Latten */
export function fence(b, x0, z0, x1, z1, col = PAL.white, hgt = .42) {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(L / .17)), a = Math.atan2(x1 - x0, z1 - z0);
  b.push().t(x0, .2, z0).ry(a - Math.PI / 2 + Math.PI / 2);
  // lokale z-Achse zeigt entlang des Zauns
  b.box('trim', .035, .035, L, 0, hgt * .72, L / 2, col, { skip: [] }); b.box('trim', .035, .035, L, 0, hgt * .25, L / 2, col, { skip: [] });
  for (let i = 0; i <= n; i++) { const z = i * L / n; b.box('trim', .06, hgt, .035, 0, 0, z, col, { skip: [], jit: .08 }); b.poly('trim', [[-.03, hgt, z - .0175], [.03, hgt, z - .0175], [0, hgt + .05, z]], col, { out: [0, 0, 0], jit: 0 }); }
  b.pop();
}
export function gardenLamp(b, x, z, h = .95) {
  b.push().t(x, .2, z);
  b.cyl('trim', .06, .06, 0, 0, 0, PAL.steelD, 6);
  b.box('trim', .14, .06, .14, 0, 0, 0, PAL.steelD, { bev: .015, skip: [] });
  b.rod('trim', [0, .05, 0], [0, h, 0], .03, PAL.steelD, 6);
  b.box('glow', .17, .22, .17, 0, h, 0, 0xffffff, { bev: .03, skip: [], ao: false });
  b.cone('trim', .15, .12, 0, h + .22, 0, PAL.steelD, 4, { jit: .03 });
  b.pop();
}
export function mailbox(b, x, z, ry = 0) {
  b.push().t(x, .2, z).ry(ry);
  b.rod('trim', [0, 0, 0], [0, .6, 0], .03, PAL.woodL, 5);
  b.box('trim', .2, .15, .32, 0, .6, 0, PAL.steel, { bev: .03, skip: [] });
  b.box('trim', .2, .08, .3, 0, .75, 0, PAL.steel, { bev: .04, skip: [] });
  b.box('trim', .03, .14, .03, .12, .66, .06, PAL.red, { skip: [] }); b.box('trim', .1, .05, .03, .16, .78, .06, PAL.red, { skip: [] });
  b.pop();
}
export function barrel(b, x, z, r = .2, h = .42, col = 0x2f6f9a) {
  b.push().t(x, .2, z);
  b.lathe('trim', [[r * .92, 0], [r, h * .25], [r, h * .75], [r * .92, h]], 10, col, { cap: true });
  for (const k of [.2, .5, .8]) b.lathe('trim', [[r * 1.02, h * k - .012], [r * 1.02, h * k + .012]], 10, PAL.steelD, {});
  b.pop();
}
export function crate(b, x, z, s = .3, ry = 0, col = PAL.woodL) {
  b.push().t(x, .2, z).ry(ry);
  b.box('trim', s, s, s, 0, 0, 0, col, { bev: .015 });
  for (const sg of [-1, 1]) { b.box('trim', s * 1.02, .03, .03, 0, s * .5 + sg * s * .43 - .015, s * .5, PAL.wood, { skip: [] }); }
  b.pop();
}
/* Wellblech-Container (fuer docker): 2,4 breit, z lang; Tueren bei +z */
export function decalQuad(b, w, h, cell, col = 0xffffff, o = {}) {
  const [c, r] = cell, uv = decalUV(c, r, .004);
  b.poly('decal', [[-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0]], col, Object.assign({ uvq: uv, out: [0, 0, -1], jit: 0, ao: false }, o));
}
