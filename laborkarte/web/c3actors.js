/* Bewegliche Figuren der 3D-Stadt: Helfer (kleine Arbeiter-Roboter mit Armen und Beinen), Sitzungen (schwebende Kristalle mit Umlaufbahn), Autos.
   Geometrien und Materialien werden geteilt; nur Farben/Gruppen sind je Figur eigen. */
import { THREE, Col, clamp, std, glowTex } from './c3kit.js';

const G = {};                                                   // geteilte Geometrien
const geo = () => G.ready ? G : Object.assign(G, {
  ready: true,
  torso: new THREE.CapsuleGeometry(.4, .62, 6, 16), head: new THREE.SphereGeometry(.36, 22, 16), visor: new THREE.SphereGeometry(.372, 22, 12, -.9, 1.8, .9, 1.25),
  limb: new THREE.CapsuleGeometry(.12, .5, 4, 8), foot: new THREE.BoxGeometry(.3, .14, .46), pack: new THREE.BoxGeometry(.55, .62, .26), ant: new THREE.CylinderGeometry(.025, .025, .42, 6), bulb: new THREE.SphereGeometry(.09, 10, 8),
  gem: new THREE.OctahedronGeometry(1.1), core: new THREE.OctahedronGeometry(.55), gemS: new THREE.OctahedronGeometry(.22), orbit: new THREE.TorusGeometry(1.75, .045, 8, 48),
  carBody: new THREE.BoxGeometry(1.3, .42, 2.6), carCab: new THREE.BoxGeometry(1.08, .42, 1.3), wheel: new THREE.CylinderGeometry(.28, .28, .2, 12), lamp: new THREE.BoxGeometry(.32, .14, .06),
  disc: new THREE.CircleGeometry(.7, 20),
});
const M = {};                                                   // Materialien je Farbe, geteilt
const key = (n, c) => n + c;
const mat = (n, c, make) => M[key(n, c)] ||= make();

export function makeWorker(col) {
  const g = geo(), c = new Col(col), hex = c.getHex(), grp = new THREE.Group();
  const suit = (() => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: .35, roughness: .38, metalness: .35 }))();
  const dark = mat('dark', 0, () => new THREE.MeshStandardMaterial({ color: 0x141a2a, roughness: .5, metalness: .5 }));
  const shell = mat('shell', 0, () => new THREE.MeshStandardMaterial({ color: 0xeef2fb, roughness: .35, metalness: .15 }));
  const glass = mat('visor', hex, () => new THREE.MeshStandardMaterial({ color: 0x06101f, emissive: c, emissiveIntensity: 1.5, roughness: .1, metalness: .6 }));
  const body = new THREE.Group(); grp.add(body);
  const add = (geom, m, x, y, z, parent = body) => { const o = new THREE.Mesh(geom, m); o.position.set(x, y, z); o.castShadow = false; parent.add(o); return o; };
  add(g.torso, suit, 0, 1.28, 0); add(g.pack, dark, 0, 1.36, -.36); add(g.head, shell, 0, 2.28, 0);
  const v = add(g.visor, glass, 0, 2.28, 0); v.rotation.y = 0;                                         // Blick nach +z
  add(g.ant, dark, .16, 2.72, -.05); const bulb = add(g.bulb, glass, .16, 2.96, -.05);
  const pivot = (x, y) => { const p = new THREE.Group(); p.position.set(x, y, 0); body.add(p); return p; };
  const armL = pivot(-.52, 1.7), armR = pivot(.52, 1.7), legL = pivot(-.2, .85), legR = pivot(.2, .85);
  [armL, armR].forEach(p => add(g.limb, suit, 0, -.34, 0, p)); [legL, legR].forEach(p => { add(g.limb, dark, 0, -.34, 0, p); add(g.foot, suit, 0, -.78, .08, p); });
  const ring = new THREE.Mesh(new THREE.RingGeometry(.9, 1.15, 36), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = .08; grp.add(ring);
  const rig = { armL, armR, legL, legR, bulb };
  return { g: grp, body, mat: suit, base: ring, rig, boss: false };
}

export function makeCrystal(col) {
  const g = geo(), c = new Col(col), hex = c.getHex(), grp = new THREE.Group();
  const shell = (() => new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: .9, roughness: .12, metalness: .1, clearcoat: 1, clearcoatRoughness: .1, flatShading: true }))();
  const coreM = mat('core', hex, () => new THREE.MeshStandardMaterial({ color: 0x050810, emissive: c.clone().lerp(new Col(0xffffff), .5), emissiveIntensity: 3 }));
  const body = new THREE.Group(); body.position.y = 2.7; grp.add(body);
  const gem = new THREE.Mesh(g.gem, shell); body.add(gem);
  const core = new THREE.Mesh(g.core, coreM); body.add(core);
  const orbit = new THREE.Group(); orbit.position.y = 2.7; grp.add(orbit);
  const ring = new THREE.Mesh(g.orbit, new THREE.MeshBasicMaterial({ color: c })); ring.rotation.x = Math.PI / 2; orbit.add(ring);
  const sparks = [0, 1, 2].map(i => { const s = new THREE.Mesh(g.gemS, coreM); s.userData.a = i * 2.094; orbit.add(s); return s; });
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: c, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .55 })); aura.scale.setScalar(6.5); aura.position.y = 2.7; grp.add(aura);
  const base = new THREE.Mesh(new THREE.RingGeometry(.9, 1.15, 36), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false })); base.rotation.x = -Math.PI / 2; base.position.y = .08; grp.add(base);
  return { g: grp, body, mat: shell, base, boss: true, rig: { orbit, sparks, aura } };
}

/* Bewegung: wird je Bild aufgerufen (moving = laeuft gerade, wait = wartet) */
export function animateFigure(f, t, dt, moving, wait) {
  const r = f.rig; if (!r) return;
  if (f.boss) { r.orbit.rotation.y += dt * (wait ? .4 : 1.3); r.orbit.rotation.x = Math.sin(t * .7 + f.ph) * .35; r.sparks.forEach(s => { const a = s.userData.a + t * (wait ? .6 : 2); s.position.set(Math.cos(a) * 1.75, 0, Math.sin(a) * 1.75); s.rotation.y = a; }); r.aura.material.opacity = wait ? .22 : .5 + .12 * Math.sin(t * 3 + f.ph); return; }
  const sw = moving ? Math.sin(t * 11 + f.ph) * .75 : Math.sin(t * 2.2 + f.ph) * .06;
  r.legL.rotation.x = sw; r.legR.rotation.x = -sw; r.armL.rotation.x = -sw * .9; r.armR.rotation.x = sw * .9;
  if (!moving && !wait) { r.armR.rotation.x = -1.1 + Math.sin(t * 7 + f.ph) * .25; r.armR.rotation.z = -.2; } else r.armR.rotation.z = 0;       // arbeitet: eine Hand tippt
  r.bulb.material.emissiveIntensity = wait ? .3 : 1.5 + Math.sin(t * 5 + f.ph) * .8;
}

export function makeCar(hex) {
  const g = geo(), c = new Col(hex), grp = new THREE.Group();
  const paint = mat('car', hex, () => new THREE.MeshPhysicalMaterial({ color: c.clone().multiplyScalar(.55), emissive: c, emissiveIntensity: .55, roughness: .3, metalness: .6, clearcoat: 1, clearcoatRoughness: .15 }));
  const win = mat('carwin', 0, () => new THREE.MeshStandardMaterial({ color: 0x0a1222, roughness: .08, metalness: .8 }));
  const tyre = mat('tyre', 0, () => new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: .9 }));
  const head = mat('head', 0, () => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff2cf, emissiveIntensity: 3 }));
  const tail = mat('tail', 0, () => new THREE.MeshStandardMaterial({ color: 0x110000, emissive: 0xff2a2a, emissiveIntensity: 2.4 }));
  const add = (geom, m, x, y, z, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(geom, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); grp.add(o); return o; };
  add(g.carBody, paint, 0, .56, 0); add(g.carCab, win, 0, .98, -.2, 1, 1, 1);
  add(g.carCab, paint, 0, 1.22, -.2, .96, .12, .95);
  [[-.62, 1], [.62, 1], [-.62, -1], [.62, -1]].forEach(([x, z]) => { const w = add(g.wheel, tyre, x, .3, z * .82); w.rotation.z = Math.PI / 2; });
  add(g.lamp, head, -.36, .6, 1.31); add(g.lamp, head, .36, .6, 1.31); add(g.lamp, tail, -.36, .6, -1.31); add(g.lamp, tail, .36, .6, -1.31);
  const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xfff0c8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .45 })); beam.scale.set(2.6, 2.6, 1); beam.position.set(0, .62, 2.1); grp.add(beam);
  grp.children.forEach(o => { o.castShadow = false; });
  return grp;
}
