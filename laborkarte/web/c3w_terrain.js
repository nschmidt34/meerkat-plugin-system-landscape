/* Gelaende der 3D-Stadt: Sockel, Huegelland mit Fluss und See, Strand, ferne Bergketten, ferne Stadt als Lichtermeer, Nebelhorizont. Alles prozedural. */
import { THREE, V3, Col, clamp, lerp, rng, hash, fbm, vnoise, smooth, GB, mat4, instMesh, WS, SKY, TEX, texSet, concreteTex, pavingTex, surfMat, waterNormalTex } from './c3w_kit.js';
import { glowTex } from './c3kit.js';

const lin3 = (r, g, b) => [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
export const WATER_Y = -.7;
/* Stadt-Lichtlucken: Winkel, in denen die Berge niedrig sind und die ferne Skyline steht */
const cities = [{ a: 3.3, w: .32 }, { a: 5.2, w: .22 }, { a: 1.1, w: .18 }];
const gap = a => { let m = 0; for (const c of cities) { let d = Math.abs(((a - c.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI); m = Math.max(m, smooth(c.w * 1.6, c.w * .6, d)); } return m; };


/* Gelaendetextur: helles, fast graues Rauschen (Farbe kommt aus den Vertexfarben) */
const terrTex = () => texSet('terr', 512, size => {
  const n = size * size, col = new Float32Array(n * 3), h = new Float32Array(n), r = rng(99);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size, v = y / size, a = fbm(u * 8, v * 8, 4, 3, 8), b = fbm(u * 64, v * 64, 2, 4, 64), c = fbm(u * 24, v * 24, 3, 6, 24), f = r();
    const l = .66 + (a - .5) * .45 + (b - .5) * .35 + (c - .5) * .2 + (f - .5) * .12;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = l * 1.18; h[i] = b * .6 + c * .5 + f * .2;
  }
  return { col, h };
}, 1.5);

export function terrainSystem(g, city) {
  const [x0, z0, x1, z1] = city.bounds, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const sdf = (x, z) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
  /* Wasser: Fluss im Sueden, See im Osten */
  const riverZ = x => z1 + 72 + 20 * Math.sin((x - cx) * .0105 + .6) + 9 * Math.sin(x * .027);
  const riverW = x => 15 + 4 * Math.sin(x * .017 + 1);
  const lk = { x: x1 + 215, z: riverZ(x1 + 215) + 12, rx: 125, rz: 88 };
  const wf = (x, z) => {                                                      // positiv = im Wasser (in Einheiten Abstand zum Ufer)
    const rv = x > lk.x ? -999 : riverW(x) * smooth(x0 - 150, x0 + 40, x) - Math.abs(z - riverZ(x)) * .98;
    const e = Math.hypot((x - lk.x) / lk.rx, (z - lk.z) / lk.rz), lake = (1 - e) * 70;
    return Math.max(rv, lake);
  };
  const forestMask = (x, z) => smooth(.5, .66, fbm(x * .007, z * .007, 3, 17));
  const hills = (x, z) => {
    const d = sdf(x, z), m = smooth(48, 300, d), far = smooth(150, 720, d);
    const n = fbm(x * .0042, z * .0042, 5, 3), ridge = 1 - Math.abs(2 * n - 1), low = fbm(x * .02, z * .02, 3, 8);
    const ga = gap(Math.atan2(z - cz, x - cx)) * smooth(250, 600, Math.hypot(x - cx, z - cz));
    return m * (4 * low + 16 * n + far * (140 * (Math.pow(n, 1.6) * .6 + ridge * ridge * .4))) * (1 - .93 * ga);
  };
  const H = (x, z) => {
    const w = wf(x, z), hh = hills(x, z) * smooth(-300, -30, w), c = smooth(-20, 5, w), bed = -1.3 - Math.min(Math.max(w, 0), 16) * .1;
    return hh * (1 - c) + bed * c;
  };
  WS.H = H; WS.water = wf; WS.sdf = sdf; WS.riverZ = riverZ; WS.forestMask = forestMask; WS.lake = lk;

  /* ------- Sockel (Betonplatte unter der ganzen Stadt) */
  const pad = 16, px0 = x0 - pad, pz0 = z0 - pad, pw = x1 - x0 + pad * 2, pd = z1 - z0 + pad * 2;
  const shape = rrectS(px0, pz0, pw, pd, 12), geo = new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false }); geo.rotateX(Math.PI / 2); geo.translate(0, .22, 0);
  scaleUV(geo, .125);
  const base = new THREE.Mesh(geo, surfMat('plinth', concreteTex, { color: 0x9aa0ac })); base.receiveShadow = true; g.add(base);
  // Kantenstein
  const ringShape = rrectS(px0 - .6, pz0 - .6, pw + 1.2, pd + 1.2, 12.6); ringShape.holes.push(rrectP(px0 + .3, pz0 + .3, pw - .6, pd - .6, 11.7));
  const kerbGeo = new THREE.ExtrudeGeometry(ringShape, { depth: .5, bevelEnabled: false }); kerbGeo.rotateX(Math.PI / 2); kerbGeo.translate(0, .38, 0); scaleUV(kerbGeo, .25);
  const kerb = new THREE.Mesh(kerbGeo, surfMat('plinthkerb', concreteTex, { color: 0xb4b8c2 })); kerb.receiveShadow = true; g.add(kerb);

  /* ------- Gelaendegitter */
  const tcol = (x, z, h, w, slope) => {
    const gv = fbm(x * .02, z * .02, 3, 5), dryv = smooth(.52, .72, fbm(x * .0065, z * .0065, 3, 9)), fm = forestMask(x, z), d = sdf(x, z);
    let c = lin3(lerp(.17, .27, gv), lerp(.3, .44, gv), lerp(.08, .13, gv));
    const dry = lin3(.4, .36, .17); c = [lerp(c[0], dry[0], dryv * .6), lerp(c[1], dry[1], dryv * .6), lerp(c[2], dry[2], dryv * .6)];
    const dk = lin3(.07, .18, .07); c = c.map((v, i) => lerp(v, dk[i], fm * .55 * smooth(40, 110, d)));
    if (d < 40) { const m = smooth(24, 40, d) , cl = lin3(.22, .38, .12); c = c.map((v, i) => lerp(cl[i] * .9, v, m)); }   // Rasen rund um den Sockel
    const sand = lin3(.7, .62, .44), wet = lin3(.42, .36, .26), rock = lin3(.4, .39, .42);
    const sa = smooth(-10, -3, w) * (1 - smooth(1.2, 3, h)), uw = smooth(-.5, 1.5, w);
    c = c.map((v, i) => lerp(v, sand[i], sa)); c = c.map((v, i) => lerp(v, wet[i], uw * .8));
    const ro = Math.max(smooth(48, 85, h), smooth(.55, 1.0, slope) * smooth(25, 45, h)); c = c.map((v, i) => lerp(v, rock[i], ro));
    return c;
  };
  function gridMesh(xs, zs, yOff, name) {
    const nx = xs.length, nz = zs.length, pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), hh = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, x = xs[i], z = zs[j]; hh[k] = H(x, z); pos[k * 3] = x; pos[k * 3 + 1] = hh[k] + yOff; pos[k * 3 + 2] = z; uv[k * 2] = x / 20; uv[k * 2 + 1] = z / 20; }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, dx = hh[j * nx + Math.min(nx - 1, i + 1)] - hh[j * nx + Math.max(0, i - 1)], dz = hh[Math.min(nz - 1, j + 1) * nx + i] - hh[Math.max(0, j - 1) * nx + i];
      const sl = Math.hypot(dx / (xs[Math.min(nx - 1, i + 1)] - xs[Math.max(0, i - 1)]), dz / (zs[Math.min(nz - 1, j + 1)] - zs[Math.max(0, j - 1)])), c = tcol(xs[i], zs[j], hh[k], wf(xs[i], zs[j]), sl);
      col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2];
    }
    const idx = new (nx * nz > 65000 ? Uint32Array : Uint16Array)((nx - 1) * (nz - 1) * 6); let q = 0;
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, c2 = a + nx, d = c2 + 1; idx[q++] = a; idx[q++] = c2; idx[q++] = b; idx[q++] = b; idx[q++] = c2; idx[q++] = d; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeVertexNormals();
    const t = terrTex(), m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(.8, .8), vertexColors: true, roughness: .96, metalness: 0 })); m.receiveShadow = true; m.name = name; g.add(m); return { mesh: m, tris: idx.length / 3 };
  }
  const lin = (a, b, step) => { const o = []; for (let v = a; v < b + step * .5; v += step) o.push(v); return o; };
  const nx0 = x0 - 170, nx1 = x1 + 470, nz0 = z0 - 170, nz1 = z1 + 300;               // feines Gitter ums die Stadt
  const near = gridMesh(lin(nx0, nx1, 4.2), lin(nz0, nz1, 4.2), 0, 'gelaende_nah');
  const fxs = [], fzs = []; const N = 150; for (let i = 0; i <= N; i++) { const s = i / N * 2 - 1, k = .3 * s + .7 * s * s * s; fxs.push(cx + 1000 * k); fzs.push(cz + 1000 * k); }
  const far = gridMesh(fxs, fzs, -.35, 'gelaende_fern');
  near.renderOrder = 5000; far.renderOrder = 5001;          // zuletzt zeichnen: was Haeuser verdecken, wird gar nicht erst beleuchtet
  // Wasser (nur dort, wo das Gelaende unter dem Wasserspiegel liegt)
  const wGeo = new GB(), step = 3.6, wuv = p => [p[0] / 16, p[2] / 16], cells = [];
  for (let x = nx0; x < nx1; x += step) for (let z = nz0; z < nz1; z += step) { const hs = [H(x, z), H(x + step, z), H(x, z + step), H(x + step, z + step)]; if (Math.min(...hs) < WATER_Y + .15) cells.push([x, z]); }
  const wpos = [], wcol = [], wuvA = [], widx = [];
  const vtx = (x, z) => { const d = WATER_Y - H(x, z), a = clamp(d * .6 + .35, .25, .96), deep = clamp(d / 2.2, 0, 1); const c = [lerp(.03, .006, deep), lerp(.13, .03, deep), lerp(.17, .06, deep)]; const k = wpos.length / 3; wpos.push(x, WATER_Y, z); wcol.push(c[0], c[1], c[2], a); wuvA.push(x / 16, z / 16); return k; };
  const vm = new Map(); const gv = (x, z) => { const key = Math.round(x / step) + ',' + Math.round(z / step); let k = vm.get(key); if (k === undefined) { k = vtx(x, z); vm.set(key, k); } return k; };
  cells.forEach(([x, z]) => { const a = gv(x, z), b = gv(x + step, z), c = gv(x, z + step), d = gv(x + step, z + step); widx.push(a, c, b, b, c, d); });
  let water = null;
  if (cells.length) {
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3)); wg.setAttribute('color', new THREE.Float32BufferAttribute(wcol, 4)); wg.setAttribute('uv', new THREE.Float32BufferAttribute(wuvA, 2)); wg.setAttribute('normal', new THREE.Float32BufferAttribute(wpos.map((v, i) => i % 3 === 1 ? 1 : 0), 3)); wg.setIndex(widx);
    const nm = waterNormalTex(), mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, transparent: true, roughness: .13, metalness: .05, normalMap: nm, normalScale: new THREE.Vector2(.5, .5), envMapIntensity: 1.6, depthWrite: false });
    const U = { uOff: { value: new THREE.Vector4() } };
    mat.onBeforeCompile = s => {
      s.uniforms.uOff = U.uOff;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uOff;').replace('#include <normal_fragment_maps>', `
        vec3 nA = texture2D(normalMap, vNormalMapUv * 1.3 + uOff.xy).xyz * 2.0 - 1.0; vec3 nB = texture2D(normalMap, vNormalMapUv * 2.7 + uOff.zw).xyz * 2.0 - 1.0;
        vec3 mapN = normalize(vec3(nA.xy + nB.xy, nA.z * nB.z)); mapN.xy *= normalScale; normal = normalize(tbn * mapN);`);
    };
    mat.customProgramCacheKey = () => 'wasser1';
    water = new THREE.Mesh(wg, mat); water.renderOrder = 1; water.receiveShadow = false; g.add(water);
    WS.upd.push(t => { U.uOff.value.set(t * .012, t * .007, -t * .009, t * .015); });
  }
  return { H, wf, sdf, tris: near.tris + far.tris + cells.length * 2, cx, cz, riverZ, riverW, lake: lk };
}

/* ------- Ferne Bergketten, Skyline und Lichtermeer */
export function horizonSystem(g, city, T) {
  const cx = T.cx, cz = T.cz, uni = { uFog: { value: new Col() }, uMtn: { value: new Col() }, uHaze: { value: 1 } };
  const ringMat = k => { const m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }); m.onBeforeCompile = s => { s.uniforms.uFog = uni.uFog; s.uniforms.uMtn = uni.uMtn; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float haze;\nvarying float vHz;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHz = haze;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHz;\nuniform vec3 uFog; uniform vec3 uMtn;').replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight * uMtn, uFog, clamp(vHz, 0., 1.));\n#include <opaque_fragment>'); }; m.customProgramCacheKey = () => 'bergring'; return m; };
  const layers = [{ R: 1250, hMax: 330, seed: 11, hz: .5, y0: -90, col: [.9, .95, 1.05] }, { R: 1130, hMax: 240, seed: 23, hz: .28, y0: -90, col: [.7, .75, .85] }, { R: 1030, hMax: 130, seed: 37, hz: .1, y0: -90, col: [.5, .55, .65] }];
  let tris = 0;
  layers.forEach(L => {
    const S = 540, rows = [0, .3, .55, .72, .86, 1], nr = rows.length, pos = [], col = [], hz = [], idx = [];
    for (let i = 0; i <= S; i++) {
      const a = i / S * Math.PI * 2, gp = gap(a), n = fbm(Math.cos(a) * 3 + 4, Math.sin(a) * 3 + 4, 5, L.seed, 0), r2 = fbm(a * 5.5, L.seed * .3, 4, L.seed + 3), ridge = 1 - Math.abs(2 * r2 - 1);
      const hgt = L.hMax * (.2 + .8 * (n * .7 + ridge * ridge * .5)) * (1 - gp * .93) + 12, x = cx + Math.cos(a) * L.R, z = cz + Math.sin(a) * L.R, tip = clamp(hgt / L.hMax, 0, 1);
      const shade = .78 + .4 * vnoise(a * 28 + L.seed, 3.1, L.seed);
      for (let k = 0; k < nr; k++) {
        const f = rows[k], y = lerp(L.y0, hgt, f), fo = 1 - smooth(.15, .45, f);
        const rock = [.2, .21, .27], forest = [.07, .12, .1];
        const c = [0, 1, 2].map(q => lerp(rock[q], forest[q], fo) * (shade * (.8 + .3 * f)));
        pos.push(x, y, z); col.push(c[0], c[1], c[2]); hz.push(clamp(L.hz * .5 + (1 - f) * .75 * (k === 0 ? 1.3 : 1) - f * .1, 0, 1));
      }
      if (i < S) for (let k = 0; k < nr - 1; k++) { const p = i * nr + k, q = (i + 1) * nr + k; idx.push(p, p + 1, q, p + 1, q + 1, q); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('haze', new THREE.Float32BufferAttribute(hz, 1)); geo.setIndex(idx);
    const m = new THREE.Mesh(geo, ringMat()); m.frustumCulled = false; m.renderOrder = -10; m.material.side = THREE.DoubleSide; g.add(m); tris += idx.length / 3; L.mesh = m;
  });
  // ferne Stadt: Hochhaus-Silhouetten und Fenster-Lichter in den Lichtluecken
  const R = rng(777), boxes = [], pts = [], pc = [], ph = [];
  cities.forEach((c, ci) => {
    const n = 60 + ci * 15;
    for (let i = 0; i < n; i++) {
      const a = c.a + (R() - .5) * c.w * 2.1, rad = 985 + R() * 22, core = 1 - Math.abs(a - c.a) / (c.w * 1.05), hgt = (12 + R() * 70 * Math.max(0, core) + R() * 15) * (ci === 0 ? 1.3 : 1), w = 8 + R() * 16, dp = 8 + R() * 14;
      const x = cx + Math.cos(a) * rad, z = cz + Math.sin(a) * rad; boxes.push(mat4(x, -2, z, Math.PI / 2 - a, w, hgt, dp));
      const wn = Math.floor(hgt * w / 14);
      for (let q = 0; q < wn; q++) { const u = (R() - .5) * w * .9, v = 2 + R() * (hgt - 3); pts.push(x - Math.cos(a) * (dp * .5 + 1.5) - Math.sin(a) * u, v, z - Math.sin(a) * (dp * .5 + 1.5) + Math.cos(a) * u); const warm = R(); pc.push(...(warm < .6 ? [1, .78, .42] : warm < .85 ? [.8, .9, 1] : [1, .5, .35])); ph.push(R() * 6.28); }
    }
  });
  const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, .5, 0);
  const bMat = new THREE.MeshBasicMaterial({ color: 0x1a2236, fog: false }); const sk = instMesh(bg, bMat, boxes, null, { receive: false }); sk.renderOrder = -9; g.add(sk);
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3)); pg.setAttribute('ph', new THREE.Float32BufferAttribute(ph, 1));
  const uT = { value: 0 }, uL = { value: 1 };
  const pm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, vertexColors: true, uniforms: { uT, uL, uPx: { value: 3.2 } },
    vertexShader: `attribute float ph; varying vec3 vC; varying float vA; uniform float uT, uL, uPx; void main(){ vC = color; float tw = .55 + .45 * sin(uT * (.6 + fract(ph) * 2.2) + ph * 9.); vA = uL * tw * step(.35, fract(ph * 7.3) + .15); vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = uPx * (900. / max(-mv.z, 1.)) * .75 + 1.2; }`,
    fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 d = gl_PointCoord - .5; float a = 1.0 - smoothstep(.05, .5, length(d)); gl_FragColor = vec4(vC * 1.6, a * vA * .85); }` });
  const lights = new THREE.Points(pg, pm); lights.frustumCulled = false; lights.renderOrder = -8; g.add(lights);
  tris += boxes.length * 12;
  // Himmelsfarben holen (Dom von c3fx.js)
  let sky = null;
  WS.upd.push((t) => {
    uT.value = t; uL.value = clamp(SKY.lamp * 1.1 + .0, 0, 1);
    const scene = g.parent && g.parent.parent; if (!scene) return;
    if (!sky) sky = scene.children.find(o => o.name === 'himmel') || false;
    const fog = scene.fog ? scene.fog.color : new Col(.02, .035, .075); uni.uFog.value.copy(sky ? sky.material.uniforms.uHor.value : fog).lerp(fog, .4);
    const n = SKY.night; uni.uMtn.value.setRGB(lerp(1.0, .07, n), lerp(1.0, .085, n), lerp(1.0, .15, n));
    bMat.color.setRGB(lerp(.24, .025, n), lerp(.3, .033, n), lerp(.4, .055, n)).lerp(uni.uFog.value, .3);
  });
  // Bodenplatte bis zum Horizont, in Nebelfarbe
  const skirt = new THREE.Mesh(new THREE.CircleGeometry(2200, 48), new THREE.MeshBasicMaterial({ color: 0x050810, fog: false })); skirt.rotation.x = -Math.PI / 2; skirt.position.set(cx, -3.5, cz); skirt.renderOrder = -11; g.add(skirt);
  WS.upd.push(() => { const scene = g.parent && g.parent.parent; if (scene && scene.fog) skirt.material.color.copy(scene.fog.color); });
  return { tris };
}

function rrectS(x, y, w, h, r) { const s = new THREE.Shape(); s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; }
function rrectP(x, y, w, h, r) { const p = new THREE.Path(); p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r); p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h); p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r); p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y); return p; }
function scaleUV(geo, k) { const a = geo.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * k, a.getY(i) * k); }
export { rrectS, rrectP, scaleUV };
