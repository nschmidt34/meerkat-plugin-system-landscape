/* Kleinteile der Umgebung als Geometrie: Bank, Muelleimer, Auto, Spielplatz, Brunnen, Zaun, Hecke, Beet, Lichterkette. Alles mit Vertexfarben (linear), zum Instanzieren oder statischen Zusammenfuehren. */
import { THREE, V3, Col, clamp, lerp, rng, vnoise, GB, mat4, instMesh, WS, SKY, TEX, leafTex, addWind, waterNormalTex, MAT } from './c3w_kit.js';
import { glowTex } from './c3kit.js';

export const lin = (r, g, b) => [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
const WOOD = lin(.5, .3, .16), IRON = lin(.13, .14, .16), STONE = lin(.62, .62, .64);
const cylG = (gb, r0, r1, h, x, y, z, col, seg = 10, ry = 0) => { const geo = new THREE.CylinderGeometry(r1, r0, h, seg); gb.geo(geo, mat4(x, y + h / 2, z, ry), col); geo.dispose(); };

export function benchGeo() {
  const gb = new GB();
  for (let k = 0; k < 3; k++) gb.box(-.9, .43, -.24 + k * .16, .9, .48, -.24 + k * .16 + .13, { col: WOOD });
  for (let k = 0; k < 3; k++) gb.box(-.9, .62 + k * .15, -.31 - k * .015, .9, .62 + k * .15 + .11, -.27 - k * .015, { col: WOOD });
  for (const sx of [-.78, .78]) { gb.box(sx - .035, 0, -.26, sx + .035, .43, .22, { col: IRON }); gb.box(sx - .035, .43, -.34, sx + .035, 1.0, -.28, { col: IRON }); gb.box(sx - .045, .56, -.3, sx + .045, .6, .2, { col: IRON }); }
  return gb.build(true);
}
export function binGeo() {
  const gb = new GB(); cylG(gb, .24, .27, .8, 0, 0, 0, lin(.1, .26, .16), 12); cylG(gb, .29, .29, .07, 0, .8, 0, lin(.12, .13, .15), 12); cylG(gb, .275, .275, .05, 0, .42, 0, lin(.5, .5, .52), 12); return gb.build(true);
}

/* Auto: Seitenprofil als Extrusion, Scheiben als dunkle Platte, Raeder. Laenge entlang x, Breite entlang z, Mitte auf dem Boden. */
const carProf = {
  sedan: { body: [[-2.1, .3], [2.1, .3], [2.17, .6], [1.55, .78], [.9, .82], [.5, 1.32], [-.75, 1.32], [-1.3, .86], [-2.1, .82], [-2.16, .5]], glass: [[-1.12, .9], [-.7, 1.24], [.42, 1.24], [.8, .9]] },
  hatch: { body: [[-1.8, .3], [1.85, .3], [1.9, .6], [1.35, .78], [.8, .82], [.45, 1.36], [-1.35, 1.36], [-1.8, 1.0], [-1.85, .5]], glass: [[-1.5, 1.0], [-1.28, 1.3], [.38, 1.3], [.72, .9], [-1.5, .9]] },
  van: { body: [[-2.3, .3], [2.3, .3], [2.35, .7], [1.9, .95], [1.3, 1.0], [.95, 1.7], [-2.2, 1.78], [-2.35, 1.4]], glass: [[.88, 1.05], [.58, 1.62], [-.4, 1.62], [-.4, 1.05]] },
};
export function carGeo(kind = 'sedan') {
  const gb = new GB(), P = carProf[kind], W = kind === 'van' ? 1.85 : 1.72;
  const ex = (pts, depth, col, off = 0) => { const s = new THREE.Shape(); pts.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])); const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: .05, bevelThickness: .08, bevelSegments: 2 }); geo.translate(0, 0, -depth / 2 + off); gb.geo(geo, new THREE.Matrix4(), col); geo.dispose(); };
  ex(P.body, W - .2, [1, 1, 1]); ex(P.glass, W - .06, lin(.04, .06, .09));
  const tire = lin(.04, .04, .045), hub = lin(.6, .62, .65), xs = kind === 'van' ? [-1.5, 1.55] : [-1.3, 1.32];
  for (const x of xs) for (const z of [-W / 2 + .04, W / 2 - .04]) { const geo = new THREE.CylinderGeometry(.34, .34, .24, 12); geo.rotateX(Math.PI / 2); gb.geo(geo, mat4(x, .34, z), tire); const hb = new THREE.CylinderGeometry(.19, .19, .26, 10); hb.rotateX(Math.PI / 2); gb.geo(hb, mat4(x, .34, z), hub); geo.dispose(); hb.dispose(); }
  gb.box(1.95, .45, -W / 2 + .12, 2.2, .62, -W / 2 + .42, { col: lin(.95, .9, .75) }); gb.box(1.95, .45, W / 2 - .42, 2.2, .62, W / 2 - .12, { col: lin(.95, .9, .75) });
  gb.box(-2.18, .5, -W / 2 + .12, -1.95, .62, -W / 2 + .45, { col: lin(.8, .08, .06) }); gb.box(-2.18, .5, W / 2 - .45, -1.95, .62, W / 2 - .12, { col: lin(.8, .08, .06) });
  return gb.build(true);
}
export const CAR_COLS = [0xb3202a, 0x1d4fa8, 0xe8e8ea, 0x1b1c20, 0x9aa0a8, 0x2c6b3f, 0xd49a1c, 0x5a2a6b, 0x707a86, 0xf0f0f2];

export function playgroundGeo() {
  const gb = new GB(), red = lin(.8, .12, .1), yel = lin(.95, .72, .1), blu = lin(.15, .35, .8), wood = WOOD, steel = lin(.6, .62, .66);
  // Sandkasten
  gb.box(-6, 0, -4, -1.5, .35, -.3, { col: wood }); gb.box(-5.7, .2, -3.7, -1.8, .36, -.6, { col: lin(.82, .72, .5), sides: false });
  // Rutsche
  gb.box(1.3, 0, -3.6, 3.3, .12, -1.6, { col: wood }); cylG(gb, .09, .09, 2.2, 1.4, 0, -3.5, steel); cylG(gb, .09, .09, 2.2, 3.2, 0, -3.5, steel); cylG(gb, .09, .09, 2.2, 1.4, 0, -1.7, steel); cylG(gb, .09, .09, 2.2, 3.2, 0, -1.7, steel);
  gb.box(1.3, 2.1, -3.6, 3.3, 2.25, -1.6, { col: yel }); gb.box(1.3, 2.25, -3.6, 1.38, 2.95, -1.6, { col: blu }); gb.box(3.22, 2.25, -3.6, 3.3, 2.95, -1.6, { col: blu }); gb.box(1.3, 2.25, -3.6, 3.3, 2.95, -3.52, { col: blu });
  { const sl = new THREE.BoxGeometry(1.1, .08, 4); gb.geo(sl, mat4(2.3, 1.05, .6, 0, 1, 1, 1, .5), red); const sb = new THREE.BoxGeometry(.06, .22, 4); gb.geo(sb, mat4(1.8, 1.16, .6, 0, 1, 1, 1, .5), red); gb.geo(sb, mat4(2.8, 1.16, .6, 0, 1, 1, 1, .5), red); sl.dispose(); sb.dispose(); }
  { const lad = new THREE.BoxGeometry(.06, 2.2, .06); gb.geo(lad, mat4(1.65, 1.1, -1.55, 0, 1, 1, 1, -.3), steel); gb.geo(lad, mat4(2.95, 1.1, -1.55, 0, 1, 1, 1, -.3), steel); lad.dispose(); for (let k = 0; k < 6; k++) gb.box(1.65, .3 + k * .35, -1.78 + k * .05 - .35, 2.95, .34 + k * .35, -1.7 + k * .05 - .35, { col: steel }); }
  // Schaukel (A-Rahmen)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const poleG = new THREE.CylinderGeometry(.06, .06, 3.2, 6); gb.geo(poleG, mat4(6 + sx * 2.1 + 0 * sz, 1.55, 2 + sz * .9, 0, 1, 1, 1, sz * -.28, sx * .0), steel); poleG.dispose(); }
  cylG(gb, .06, .06, 4.4, 0, 0, 0, steel, 6); { const top = new THREE.CylinderGeometry(.07, .07, 4.4, 6); top.rotateZ(Math.PI / 2); gb.geo(top, mat4(6, 3.0, 2), steel); top.dispose(); }
  for (const sx of [-.9, .9]) { cylG(gb, .012, .012, 2.4, 6 + sx, .5, 2, lin(.2, .2, .2), 4); gb.box(6 + sx - .25, .46, 1.88, 6 + sx + .25, .52, 2.12, { col: red }); }
  // Wippe
  { const pl = new THREE.BoxGeometry(4, .1, .35); gb.geo(pl, mat4(-3.5, .7, 3, 0, 1, 1, 1, 0, .16), yel); const pv = new THREE.CylinderGeometry(.08, .22, .6, 6); gb.geo(pv, mat4(-3.5, .3, 3), steel); pl.dispose(); pv.dispose(); }
  // Drehscheibe
  cylG(gb, 1.0, 1.0, .1, -1.0, .18, 4.6, blu, 16); cylG(gb, .06, .06, .3, -1.0, .1, 4.6, steel);
  // Federtier-Wippen
  for (const sx of [0, 1.1, 2.2]) { cylG(gb, .05, .05, .55, 2 + sx, 0, 4.2, steel); const body = new THREE.SphereGeometry(.34, 8, 6); gb.geo(body, mat4(2 + sx, .72, 4.2, 0, 1.1, .9, .7), sx < 1 ? red : sx < 2 ? yel : blu); body.dispose(); }
  return gb.build(true);
}

export function fountainGeo(R = 6) {
  const gb = new GB(), stone = lin(.55, .55, .58);
  const prof = [[0, .0], [R, .0], [R, .75], [R - .5, .75], [R - .5, .62], [R - .15, .62]].map(p => new THREE.Vector2(p[0], p[1]));
  const wall = new THREE.LatheGeometry([new THREE.Vector2(R - .6, 0), new THREE.Vector2(R, 0), new THREE.Vector2(R, .8), new THREE.Vector2(R + .08, .88), new THREE.Vector2(R + .08, 1.0), new THREE.Vector2(R - .65, 1.0), new THREE.Vector2(R - .65, .85), new THREE.Vector2(R - .6, .8)], 48); gb.geo(wall, new THREE.Matrix4(), stone); wall.dispose();
  const bowl = new THREE.LatheGeometry([[.0, 0], [.9, 0], [.9, .5], [1.0, 1.5], [.4, 1.55]].map(p => new THREE.Vector2(p[0], p[1])), 20); gb.geo(bowl, mat4(0, .05, 0), stone); bowl.dispose();
  cylG(gb, .35, .22, 2.0, 0, .05, 0, stone, 14);
  const b2 = new THREE.LatheGeometry([[0, 0], [1.9, .1], [2.6, 1.0], [2.4, 1.1], [1.7, .35], [0, .3]].map(p => new THREE.Vector2(p[0], p[1])), 28); gb.geo(b2, mat4(0, .5, 0), stone); b2.dispose();
  const b3 = new THREE.LatheGeometry([[0, 0], [1.0, .08], [1.5, .6], [1.35, .66], [.9, .25], [0, .22]].map(p => new THREE.Vector2(p[0], p[1])), 24); gb.geo(b3, mat4(0, 1.75, 0), stone); b3.dispose();
  cylG(gb, .12, .12, 1.0, 0, 1.9, 0, stone, 8);
  return gb.build(true);
}

export function hedgeGeo() {
  const geo = new THREE.BoxGeometry(1, 1, 1, 6, 3, 2), pos = geo.attributes.position, col = [];
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), n = vnoise(x * 5 + 3, y * 5 + z * 4, 4); const k = 1 + (n - .5) * .2; pos.setXYZ(i, x * k, y, z * k); const l = .55 + (y + .5) * .45 + (vnoise(x * 7, z * 7 + y * 3, 8) - .5) * .35, g = lin(.2, .44, .16); col.push(g[0] * l, g[1] * l, g[2] * l); }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.translate(0, .5, 0); geo.computeVertexNormals(); return geo;
}

export function fenceGeo(gb, pts, o = {}) {                                  // Holzzaun entlang Polylinie, Pfosten + 2 Latten
  const col = o.col || lin(.62, .5, .35), h = o.h || .95;
  for (let i = 1; i < pts.length; i++) {
    const [x1, z1] = pts[i - 1], [x2, z2] = pts[i], len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(len / 1.5)), ry = -Math.atan2(z2 - z1, x2 - x1);
    for (let k = 0; k <= n; k++) { const f = k / n, x = lerp(x1, x2, f), z = lerp(z1, z2, f); gb.geo(FP(), mat4(x, h / 2 + .5, z, 0, 1, h, 1), col); }
    for (const y of [.35, .72]) gb.geo(FR(), mat4((x1 + x2) / 2, .5 + y * h, (z1 + z2) / 2, ry, len, 1, 1), col);
  }
}
let _fp, _fr; const FP = () => _fp ||= new THREE.BoxGeometry(.09, 1, .09), FR = () => _fr ||= new THREE.BoxGeometry(1, .07, .04);

/* Wasser-Material fuer Teiche und Brunnen (Normalmap laeuft) */
export function ponMat() {
  return MAT.pond ||= (() => {
    const t = waterNormalTex().clone(); t.needsUpdate = true; t.repeat.set(.5, .5);
    const m = new THREE.MeshStandardMaterial({ color: 0x0b2a38, roughness: .13, metalness: .1, normalMap: t, normalScale: new THREE.Vector2(.5, .5), envMapIntensity: 1.7, transparent: true, opacity: .92, side: THREE.DoubleSide });
    WS.upd.push(tt => { t.offset.set(tt * .01, tt * .006); }); return m;
  })();
}

/* Gluehlampen als Punkte (Lichterketten, Baumschmuck): Farbe + Phase je Punkt, Flackern und Tageszeit im Shader */
export function bulbPoints(pos, cols, size = .55) {
  const n = pos.length / 3, ph = new Float32Array(n); for (let i = 0; i < n; i++) ph[i] = (i * 0.618 + (pos[i * 3] * .37 + pos[i * 3 + 2] * .21)) % 7;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setAttribute('ph', new THREE.BufferAttribute(ph, 1));
  const u = { uT: { value: 0 }, uL: { value: 1 }, uS: { value: size }, uMap: { value: glowTex() } };
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: u, vertexColors: true,
    vertexShader: `attribute float ph; varying vec3 vC; varying float vA; uniform float uT, uL, uS; void main(){ vC = color; float f = .75 + .25 * sin(uT * 2.1 + ph * 5.); vA = uL * f; vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uS * 520. / max(-mv.z, .5), 1.5, 40.); }`,
    fragmentShader: `uniform sampler2D uMap; varying vec3 vC; varying float vA; void main(){ float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vC * 2.2 * a, a * vA); }` });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 6; WS.upd.push((t) => { u.uT.value = t; u.uL.value = Math.max(.0, SKY.lamp); p.visible = SKY.lamp > .02; }); return p;
}
export const XMAS = [[1, .15, .12], [.2, 1, .3], [1, .75, .2], [.3, .6, 1], [1, 1, .85]];
