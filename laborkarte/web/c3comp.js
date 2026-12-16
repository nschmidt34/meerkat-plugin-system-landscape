/* Bauteile: kleine Haeuser vor den Gebaeuden, Form nach Art der Pruefung (docker, timer, systemd, process, sonstiges). Rueckgabe { g, lamp, top, edge }.
   Geometrien/Texturen/Materialien werden je Typ (und Variante, Farbe) einmal erzeugt und geteilt; je Haus: Koerper (1 Mesh, 5 Materialgruppen), Rand, Lampe (+ ggf. Rauch, Uhr, Blinklicht).
   updateComp(t) wird von city3d jeden Frame gerufen (Fensterlicht nach SKY.lamp, Rauch, Uhrzeiger, Blinklicht). Bausteine: c3c_geo.js, c3c_tex.js, c3c_parts.js, c3c_houses.js. */
import { THREE, hash, SKY, clamp } from './c3kit.js';
import { GeoB } from './c3c_geo.js';
import { bodyMats, edgeMat, allEdgeMats, SHARED, faceTex, smokeTex } from './c3c_tex.js';
import { BUILDERS, padGeo, edgeGeo } from './c3c_houses.js';
import { PAL } from './c3c_parts.js';

const TYPES = { docker: 'docker', timer: 'timer', systemd: 'systemd', 'systemd-user': 'systemd', process: 'process' };
const _gc = {};            // Geometrie-Cache je Typ+Variante
let _edgeG = null, _lampG = null, _smokeG = null, _blinkG = null;

/* Lampenhalter, Sockel, Haube und Spitze (Teil des Hauskoerpers): Lampenkugel selbst sitzt bei yb+.55 */
function lampFixture(b, x, yb, z) {
  b.rod('trim', [x, yb - .04, z], [x, yb + .27, z], .035, PAL.steelD, 6);
  b.cyl('trim', .17, .05, x, yb + .22, z, PAL.steelD, 8);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .4; b.rod('trim', [x + Math.cos(a) * .22, yb + .3, z + Math.sin(a) * .22], [x + Math.cos(a) * .2, yb + .82, z + Math.sin(a) * .2], .018, PAL.steelD, 4); }
  b.cone('trim', .3, .2, x, yb + .84, z, PAL.steelD, 8); b.blob('trim', .045, x, yb + 1.08, z, PAL.brass, { detail: 0, rough: 0, ao: false });
}
function house(type, v) {
  const key = type + v;
  if (_gc[key]) return _gc[key];
  const b = new GeoB(); b.seed = hash(key) | 1;
  const M = { peak: 3.5, lamp: [0, 0], smoke: [], clock: null, blink: null };
  padGeo(b);
  (BUILDERS[type] || BUILDERS.systemd)(b, v, M);
  lampFixture(b, M.lamp[0], M.peak, M.lamp[1]);
  const geo = b.build();
  return _gc[key] = { geo, M, tris: b.tris() };
}

/* ---- gemeinsame Kleinteile ---- */
function lampGeo() {
  if (_lampG) return _lampG;
  const pts = [[0, -.29], [.09, -.29], [.2, -.23], [.27, -.1], [.28, .05], [.22, .2], [.11, .28], [0, .3]].map(p => new THREE.Vector2(p[0], p[1]));
  return _lampG = new THREE.LatheGeometry(pts, 10);
}
function smokeGeo() {
  if (_smokeG) return _smokeG;
  const b = new GeoB(); b.ao = false; const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const a of [0, Math.PI / 2]) { b.push().ry(a); b.poly('trim', [[-.5, 0, 0], [.5, 0, 0], [.5, 2.6, 0], [-.5, 2.6, 0]], 0xffffff, { uvq: uv, jit: 0 }); b.pop(); }
  return _smokeG = b.build();
}
let _smokeM = null;
function smokeMat() {
  if (_smokeM) return _smokeM;
  const t = smokeTex(); t.env.wrapS = t.env.wrapT = THREE.ClampToEdgeWrapping;
  return _smokeM = new THREE.MeshBasicMaterial({ map: t.map, alphaMap: t.env, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: 0xaab4c4, opacity: .55, fog: true });
}
let _blinkM = null;
function blinkMats() { return _blinkM ||= [0, 1, 2].map(() => new THREE.MeshStandardMaterial({ color: 0x200808, emissive: 0xff2a1a, emissiveIntensity: 2, roughness: .4 })); }

/* ---- Uhr: Zifferblaetter + Zeiger, Zeigerstellung im Vertexshader (gemeinsame Uniforms, keine CPU-Arbeit je Haus) ---- */
const CLK = { uHr: { value: 0 }, uMin: { value: 0 } };
let _faceM = null, _handM = null;
function clockMats() {
  if (_faceM) return [_faceM, _handM];
  _faceM = new THREE.MeshStandardMaterial({ map: faceTex(), emissiveMap: faceTex(), emissive: 0xffd9a0, emissiveIntensity: 1, roughness: .35, metalness: 0 });
  _handM = new THREE.MeshStandardMaterial({ color: 0x15110e, roughness: .45, metalness: .5, side: THREE.DoubleSide });
  _handM.onBeforeCompile = sh => {
    sh.uniforms.uHr = CLK.uHr; sh.uniforms.uMin = CLK.uMin;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aPivot; attribute vec3 aAxis; attribute float aKind; uniform float uHr; uniform float uMin;\nvec3 rotA(vec3 v, vec3 a, float g){ float c=cos(g), s=sin(g); return v*c + cross(a,v)*s + a*dot(a,v)*(1.-c); }')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nfloat hang = -(aKind < .5 ? uHr : uMin);\nobjectNormal = rotA(objectNormal, aAxis, hang);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = aPivot + rotA(transformed - aPivot, aAxis, hang);');
  };
  _handM.customProgramCacheKey = () => 'c3c_hands';
  return [_faceM, _handM];
}
function clockGeo(faces) {
  const P = [], N = [], U = [], PV = [], AX = [], K = [], I = [], gr = [];
  const add = (x, y, z, nx, ny, nz, u, v, pv, ax, k) => { P.push(x, y, z); N.push(nx, ny, nz); U.push(u, v); PV.push(pv[0], pv[1], pv[2]); AX.push(ax[0], ax[1], ax[2]); K.push(k); return P.length / 3 - 1; };
  let i0 = 0;
  for (const f of faces) {                         // Zifferblaetter (Gruppe 0)
    const c = Math.cos(f.ry), s = Math.sin(f.ry), rot = (x, y, z) => [f.x + x * c + z * s, f.y + y, f.z - x * s + z * c], nn = [s, 0, c], ax = nn;
    const cen = add(...rot(0, 0, .02), ...nn, .5, .5, [0, 0, 0], ax, 2); const seg = 28, ring = [];
    for (let k = 0; k < seg; k++) { const a = k / seg * Math.PI * 2; ring.push(add(...rot(Math.cos(a) * f.r, Math.sin(a) * f.r, .02), ...nn, .5 + Math.cos(a) * .5, .5 + Math.sin(a) * .5, [0, 0, 0], ax, 2)); }
    for (let k = 0; k < seg; k++) I.push(cen, ring[k], ring[(k + 1) % seg]);
  }
  gr.push([0, I.length, 0]); const gs = I.length;
  for (const f of faces) {                         // Zeiger (Gruppe 1): Stundenzeiger kurz, Minutenzeiger lang
    const c = Math.cos(f.ry), s = Math.sin(f.ry), rot = (x, y, z) => [f.x + x * c + z * s, f.y + y, f.z - x * s + z * c], nn = [s, 0, c], pv = rot(0, 0, .05);
    [[0, f.r * .5, f.r * .085, .04, 0], [1, f.r * .82, f.r * .06, .075, 1]].forEach(([kind, L, w, zz, k]) => {
      const poly = [[0, -L * .22], [w, 0], [0, L], [-w, 0]], th = .018, front = [], back = [];
      for (const [x, y] of poly) { front.push(add(...rot(x, y, zz + th), ...nn, 0, 0, pv, nn, k)); }
      for (const [x, y] of poly) { back.push(add(...rot(x, y, zz - th), ...nn.map(q => -q), 0, 0, pv, nn, k)); }
      I.push(front[0], front[1], front[2], front[0], front[2], front[3], back[0], back[2], back[1], back[0], back[3], back[2]);
      for (let q = 0; q < 4; q++) {      // Seitenflaechen (flach mit eigenen Punkten)
        const q2 = (q + 1) % 4, [x0, y0] = poly[q], [x1, y1] = poly[q2], ex = x1 - x0, ey = y1 - y0, l = Math.hypot(ex, ey) || 1, sx = ey / l, sy = -ex / l;
        const nw = [sx * c, sy, -sx * s]; const nl = Math.hypot(...nw) || 1;
        const a = add(...rot(x0, y0, zz + th), ...nw, 0, 0, pv, nn, k), b2 = add(...rot(x1, y1, zz + th), ...nw, 0, 0, pv, nn, k), c2 = add(...rot(x1, y1, zz - th), ...nw, 0, 0, pv, nn, k), d = add(...rot(x0, y0, zz - th), ...nw, 0, 0, pv, nn, k);
        I.push(a, b2, c2, a, c2, d);
      }
    });
  }
  gr.push([gs, I.length - gs, 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('aPivot', new THREE.Float32BufferAttribute(PV, 3)); g.setAttribute('aAxis', new THREE.Float32BufferAttribute(AX, 3)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(K, 1));
  g.setIndex(I); gr.forEach(q => g.addGroup(q[0], q[1], q[2])); g.computeBoundingSphere();
  return g;
}

export function compBuild(c, col) {
  const type = TYPES[(c.check && c.check.type) || 'none'] || 'other', v = c._v ?? (hash(String(c.id)) % 3);
  const g = new THREE.Group(), H = house(type, v), M = H.M;
  const body = new THREE.Mesh(H.geo, bodyMats(type, col)); body.castShadow = body.receiveShadow = true; g.add(body);
  if (!_edgeG) _edgeG = edgeGeo().build();
  const edge = new THREE.Mesh(_edgeG, edgeMat(col)); edge.position.y = .03; g.add(edge);
  const lamp = new THREE.Mesh(lampGeo(), new THREE.MeshStandardMaterial({ color: 0x1a2030, emissive: 0x94a3b8, emissiveIntensity: 2, roughness: .35, metalness: 0 }));
  lamp.position.set(M.lamp[0], M.peak + .55, M.lamp[1]); g.add(lamp);
  for (const s of M.smoke) { const m = new THREE.Mesh(smokeGeo(), smokeMat()); m.position.set(s[0], s[1], s[2]); m.scale.setScalar(s[3] * (.85 + (hash(c.id + 's') % 30) / 100)); m.renderOrder = 3; g.add(m); }
  if (M.clock) {
    if (!H.clk) H.clk = clockGeo(M.clock);
    const cm = new THREE.Mesh(H.clk, clockMats()); g.add(cm);
  }
  if (M.blink) { const m = new THREE.Mesh(_blinkG ||= new THREE.IcosahedronGeometry(.1, 1), blinkMats()[hash(c.id) % 3]); m.position.set(...M.blink); g.add(m); }
  return { g, lamp, top: Math.max(M.top || 0, M.peak + 1.3), edge };
}

export function updateComp(t) {
  const L = clamp(SKY.lamp ?? 1, 0, 1);
  if (SHARED.glow) SHARED.glow.emissiveIntensity = .1 + 2.0 * L;
  if (_faceM) _faceM.emissiveIntensity = .06 + 1.0 * L;
  for (const m of allEdgeMats()) m.emissiveIntensity = .5 + .6 * L;
  if (_smokeM) { const d = clamp(SKY.night ?? 1, 0, 1); _smokeM.color.setRGB(.82 - .5 * d, .86 - .5 * d, .92 - .45 * d); _smokeM.map.offset.y = -t * .09; _smokeM.map.offset.x = Math.sin(t * .3) * .04; }
  if (_blinkM) _blinkM.forEach((m, i) => { const ph = (t * .8 + i / 3) % 1; m.emissiveIntensity = (ph < .12 ? 3.2 : .15) * (.4 + .6 * L + .0); });
  if (_faceM) { const d = new Date(), mi = d.getMinutes() + d.getSeconds() / 60, hr = (d.getHours() % 12) + mi / 60; CLK.uMin.value = mi / 60 * Math.PI * 2; CLK.uHr.value = hr / 12 * Math.PI * 2; }
}
