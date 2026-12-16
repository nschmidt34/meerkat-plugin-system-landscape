/* Bauhilfen fuer die Gebaeude Teil B: Geometrie-Sammler (je Material ein Mesh), Rundkanten-Kisten, Dach, Punktwolken (Halos/Rauch), Lampen, Baeume, Zaeune, Treppen, Schilder. */
import { THREE, SKY, rng, std } from './c3kit.js';
import { RoundedBoxGeometry } from './vendor/jsm/geometries/RoundedBoxGeometry.js';
import { softDot, toTex } from './c3b_tex.js';

const MAT = {};
export const cmat = (key, f) => MAT[key] ||= f();                       // gemeinsame Materialien (nicht beleuchtungsgesteuert)
export const stdSet = (set, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ map: set.map, bumpMap: set.bump, bumpScale: 1.5, roughnessMap: set.rough, roughness: 1, metalness: 0 }, o));
export const glassMat = (color = 0x9fc4ff, op = .35, o = {}) => new THREE.MeshPhysicalMaterial(Object.assign({ color, roughness: .06, metalness: 0, transparent: true, opacity: op, clearcoat: 1, clearcoatRoughness: .05, depthWrite: false, side: THREE.DoubleSide }, o));
/* Leuchtmaterial (von city3d gedimmt): emissive = Farbe, Basisfarbe dunkel */
export function emis(ctx, color, k = 1.5, o = {}) { const m = new THREE.MeshStandardMaterial(Object.assign({ color: 0x07090f, emissive: color, emissiveIntensity: k, roughness: .6, metalness: 0 }, o)); ctx.lights.push({ m, base: k }); return m; }

/* UV nach Weltmassen: je Flaeche nach dominanter Normale (Kisten); ppu = Textur-Wiederholungen je Welteinheit */
export function worldUV(geo, ppu = .2, swap = false) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); let u, v;
    if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); } else if (ay >= az) { u = p.getX(i); v = p.getZ(i); if (swap) { const t = u; u = v; v = t; } } else { u = p.getX(i); v = p.getY(i); }
    uv.setXY(i, u * ppu, v * ppu);
  }
  return geo;
}
export function uvScale(geo, su, sv) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return geo; }
export function tint(geo, color) { const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; }

export function mergeGeos(list) {
  let n = 0, hasCol = false; const gs = list.map(g => g.index ? g.toNonIndexed() : g);
  for (const g of gs) { n += g.attributes.position.count; if (g.attributes.color) hasCol = true; }
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), C = hasCol ? new Float32Array(n * 3).fill(1) : null; let o = 0;
  for (const g of gs) {
    const c = g.attributes.position.count; P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) U.set(g.attributes.uv.array, o * 2); if (hasCol && g.attributes.color) C.set(g.attributes.color.array, o * 3); o += c;
  }
  for (let i = 0; i < N.length; i += 3) if (N[i] * N[i] + N[i + 1] * N[i + 1] + N[i + 2] * N[i + 2] < 1e-6) { N[i] = 0; N[i + 1] = 1; N[i + 2] = 0; }   // Nullnormalen (entartete Dreiecke) erzeugen NaN im Bloom
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.BufferAttribute(N, 3)); r.setAttribute('uv', new THREE.BufferAttribute(U, 2)); if (C) r.setAttribute('color', new THREE.BufferAttribute(C, 3));
  r.computeBoundingSphere(); return r;
}

/* Sammler: add() legt transformierte Geometrie je Material ab, flush() erzeugt je Material ein Mesh */
export function batch(ctx) {
  const L = new Map(), tmp = new THREE.Object3D(), stat = { tris: 0 };
  const B = {
    nocast: new Set(),
    add(geo, mat, x = 0, y = 0, z = 0, o = {}) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (o.ppu) worldUV(g, o.ppu, o.swap);
      if (o.uvs) uvScale(g, o.uvs[0], o.uvs[1]);
      tmp.position.set(x, y, z); tmp.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0); const s = o.s ?? 1; tmp.scale.set(o.sx ?? s, o.sy ?? s, o.sz ?? s); tmp.updateMatrix(); g.applyMatrix4(tmp.matrix);
      if (o.col !== undefined) tint(g, o.col);
      if (!L.has(mat)) L.set(mat, []); L.get(mat).push(g); if (o.nocast) B.nocast.add(mat); return g;
    },
    /* Kiste, Unterkante bei y; r = Rundung (0 = scharfe Kante), ppu = Weltmass-UV */
    bx(mat, w, h, d, x, y, z, o = {}) { const r = o.r || 0, g = r > 0 ? new RoundedBoxGeometry(w, h, d, o.seg || 1, Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001)) : new THREE.BoxGeometry(w, h, d); return B.add(g, mat, x, y + h / 2, z, o); },
    cy(mat, rt, rb, h, x, y, z, o = {}) { const g = new THREE.CylinderGeometry(rt, rb, h, o.seg || 24, 1, !!o.open, o.t0 || 0, o.tl || Math.PI * 2); if (o.u) uvScale(g, Math.PI * 2 * Math.max(rt, rb) * o.u, h * (o.v ?? o.u)); return B.add(g, mat, x, y + h / 2, z, o); },
    sp(mat, r, x, y, z, o = {}) { const g = new THREE.SphereGeometry(r, o.seg || 20, o.seg2 || Math.round((o.seg || 20) * .7), o.p0 || 0, o.pl || Math.PI * 2, o.t0 || 0, o.tl || Math.PI); return B.add(g, mat, x, y, z, o); },
    cone(mat, r, h, x, y, z, o = {}) { const g = new THREE.ConeGeometry(r, h, o.seg || 16, 1, !!o.open); return B.add(g, mat, x, y + h / 2, z, o); },
    /* Ring, waagerecht liegend (Torus um y) */
    ring(mat, R, r, x, y, z, o = {}) { const g = new THREE.TorusGeometry(R, r, o.seg2 || 8, o.seg || 40, o.arc || Math.PI * 2); return B.add(g, mat, x, y, z, Object.assign({ rx: Math.PI / 2 }, o)); },
    lathe(mat, pts, x, y, z, o = {}) { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), o.seg || 32); return B.add(g, mat, x, y, z, o); },
    plane(mat, w, h, x, y, z, o = {}) { return B.add(new THREE.PlaneGeometry(w, h), mat, x, y, z, o); },
    ext(mat, shape, depth, x, y, z, o = {}) { const g = new THREE.ExtrudeGeometry(shape, Object.assign({ depth, bevelEnabled: false, curveSegments: 10 }, o.ex)); if (o.center) g.translate(0, 0, -depth / 2); if (o.ppu) { /* Kappen-UV sind schon Weltmasse */ uvScale(g, o.ppu, o.ppu); } return B.add(g, mat, x, y, z, o); },
    /* Satteldach: span = Breite quer zum First, len = Firstlaenge, h = Hoehe; ax 'z' (First in z, Giebel vorn) oder 'x' (First in x, Traufe vorn); mats {roof, ridge, gable} */
    gable(mats, span, len, h, x, y, z, o = {}) {
      const hw = span / 2, a = Math.atan2(h, hw), ex = o.over ?? .5, t = o.t ?? .28, oz = o.overZ ?? ex, ls = Math.hypot(hw, h) + ex, ppu = o.ppu || .25, X = o.ax === 'x';
      const put = (g, mat, lx, ly, lz, oo = {}) => { if (X) { oo = Object.assign({}, oo); oo.ry = (oo.ry || 0) + Math.PI / 2; return B.add(g, mat, x + lz, y + ly, z - lx, oo); } return B.add(g, mat, x + lx, y + ly, z + lz, oo); };
      for (const s of [1, -1]) {
        const rx = hw + ex * Math.cos(a), ry = -ex * Math.sin(a), mx = s * rx / 2, my = (h + ry) / 2, nx = Math.sin(a) * s, ny = Math.cos(a), g = new THREE.BoxGeometry(ls, t, len + oz * 2);
        worldUV(g, ppu, true); put(g, mats.roof, mx + nx * t / 2, my + ny * t / 2 - t * .1, 0, { rz: -s * a });
      }
      if (mats.ridge) { const g = new THREE.CylinderGeometry(t * .85, t * .85, len + oz * 2 + .05, 10); B.add(g, mats.ridge, x, y + h + t * .35, z, X ? { rz: Math.PI / 2 } : { rx: Math.PI / 2 }); }
      if (mats.gable) {
        const sh = new THREE.Shape(); sh.moveTo(-hw, 0); sh.lineTo(hw, 0); sh.lineTo(0, h); sh.closePath(); const gg = new THREE.ShapeGeometry(sh); uvScale(gg, o.gppu || .2, o.gppu || .2);
        put(gg, mats.gable, 0, 0, len / 2 + .02); put(gg, mats.gable, 0, 0, -len / 2 - .02, { ry: Math.PI });
      }
    },
    flush(o = {}) {
      const out = []; const cast = o.cast !== false;
      for (const [mat, list] of L) {
        const geo = mergeGeos(list); stat.tris += geo.attributes.position.count / 3; if (list.some(g => g.attributes.color)) mat.vertexColors = true;
        const m = new THREE.Mesh(geo, mat); m.castShadow = cast && !B.nocast.has(mat) && !mat.transparent; m.receiveShadow = true; ctx.g.add(m); out.push(m);
      }
      L.clear(); ctx.tris = (ctx.tris || 0) + stat.tris; ctx.draws = (ctx.draws || 0) + out.length; return out;
    },
  };
  return B;
}

/* Wandkasten mit Rundkanten ohne Ober-/Unterseite: 4 Materialien [+x, -x, +z, -z]; Rueckgabe Mesh (Mittelpunkt unten bei x,y,z) */
export function wallBox(ctx, mats, w, h, d, x, y, z, r = .12) {
  const src = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - .001, h / 2 - .001, d / 2 - .001)), per = src.attributes.position.count / 6, keep = [0, 1, 4, 5], g = new THREE.BufferGeometry();
  const P = new Float32Array(per * 12), N = new Float32Array(per * 12), U = new Float32Array(per * 8);
  keep.forEach((f, k) => { P.set(src.attributes.position.array.subarray(f * per * 3, (f + 1) * per * 3), k * per * 3); N.set(src.attributes.normal.array.subarray(f * per * 3, (f + 1) * per * 3), k * per * 3); U.set(src.attributes.uv.array.subarray(f * per * 2, (f + 1) * per * 2), k * per * 2); g.addGroup(k * per, per, k); });
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mats); m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true; ctx.g.add(m); ctx.tris = (ctx.tris || 0) + per * 4 / 3; ctx.draws = (ctx.draws || 0) + 4; return m;
}

/* Punktwolke mit Groesse/Farbe/Alpha je Punkt in Weltmassen (Halos, Rauch, Funken). Rueckgabe { obj, set(i,x,y,z,size,r,g,b,a), n } */
export function points(ctx, n, o = {}) {
  const pos = new Float32Array(n * 3), size = new Float32Array(n), col = new Float32Array(n * 4);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1)); geo.setAttribute('aCol', new THREE.BufferAttribute(col, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, o.cy ?? 10, 0), o.rad ?? 60);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 500 }, uOp: { value: 1 }, uTex: { value: o.tex || softDot() } }, transparent: true, depthWrite: false, blending: o.add === false ? THREE.NormalBlending : THREE.AdditiveBlending,
    vertexShader: 'attribute float aSize; attribute vec4 aCol; uniform float uScale; varying vec4 vC; void main(){ vC=aCol; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=min(aSize*uScale/-mv.z,220.); gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'uniform sampler2D uTex; uniform float uOp; varying vec4 vC; void main(){ vec4 t=texture2D(uTex,gl_PointCoord); gl_FragColor=vec4(vC.rgb,vC.a*t.a*uOp);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }',
  });
  const obj = new THREE.Points(geo, mat); obj.frustumCulled = false; obj.renderOrder = o.order ?? 5; ctx.g.add(obj);
  const v2 = new THREE.Vector2();
  obj.onBeforeRender = (r, sc, cam) => { r.getDrawingBufferSize(v2); mat.uniforms.uScale.value = v2.y / 2 * cam.projectionMatrix.elements[5]; };
  const c = new THREE.Color(), api = {
    obj, mat, n, pos, size, col,
    set(i, x, y, z, s, hexcol, a = 1) { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; size[i] = s; if (hexcol !== undefined) { c.set(hexcol); col[i * 4] = c.r; col[i * 4 + 1] = c.g; col[i * 4 + 2] = c.b; } col[i * 4 + 3] = a; },
    touch() { geo.attributes.position.needsUpdate = geo.attributes.aSize.needsUpdate = geo.attributes.aCol.needsUpdate = true; },
  };
  ctx.draws = (ctx.draws || 0) + 1; return api;
}
/* Halos (statische Leuchtpunkte), Deckkraft folgt Zustand und Tageszeit */
export function halos(ctx, list, k = 1) {
  const p = points(ctx, list.length); list.forEach((h, i) => p.set(i, h[0], h[1], h[2], h[3], h[4], h[5] ?? .8)); p.touch();
  ctx.anims.push((t, dt, rt) => { p.mat.uniforms.uOp.value = k * Math.min(1, rt.level) * (.15 + .85 * SKY.lamp); }); return p;
}
/* Schornstein-/Dampf-Rauch: n Puffs steigen, wachsen, verblassen. o: rise, wind, size, a, col */
export function smoke(ctx, x, y, z, o = {}) {
  const n = o.n || 14, p = points(ctx, n, { add: false, order: 4, cy: y + 4, rad: 40 }), r = rng((x * 73 + z * 31 + 5) | 0), ph = Array.from({ length: n }, (_, i) => i / n + r() * .03), sp = o.speed || .12;
  const ba = o.a ?? .45, base = new THREE.Color(o.col || 0x9aa4b8);
  ctx.anims.push((t, dt, rt) => {
    const on = o.always ? 1 : Math.min(1, Math.max(0, (rt.level - .25) * 3)), lit = .35 + .65 * (1 - SKY.night * .7);
    for (let i = 0; i < n; i++) {
      const a = (t * sp + ph[i]) % 1, wob = Math.sin(t * .8 + i * 2.1) * .25 * a;
      p.set(i, x + a * (o.wind ?? 1.2) + wob, y + a * (o.rise ?? 5), z + wob * .6 + a * (o.windZ ?? .3), (o.size ?? .7) * (.4 + a * 2.4), undefined, Math.sin(Math.PI * Math.pow(a, .6)) * ba * on);
      p.col[i * 4] = base.r * lit; p.col[i * 4 + 1] = base.g * lit; p.col[i * 4 + 2] = base.b * lit;
    }
    p.touch();
  }); return p;
}

/* ---------- Kleinteile (alle in den Sammler B) ---------- */
/* Laterne: Mast + Kopf (leuchtend) + Halo; Rueckgabe Halo-Eintrag fuer halos() */
export function lampPost(B, M, x, z, h = 3.2, hal) {
  B.cy(M.iron, .06, .09, h, x, 0, z, { seg: 8 }); B.cy(M.iron, .14, .12, .12, x, 0, z, { seg: 10 });
  B.bx(M.iron, .38, .1, .38, x, h, z, { r: .03 }); B.sp(M.lamp, .17, x, h + .04, z, { seg: 12 }); B.cone(M.iron, .3, .16, x, h + .13, z, { seg: 4, ry: Math.PI / 4 });
  if (hal) hal.push([x, h + .04, z, 2.2, 0xffd9a0, .85]);
}
export function treeRound(B, M, x, z, s = 1, seed = 1) {
  const r = rng(seed); const tc = M.bark;
  B.cy(tc, .11 * s, .18 * s, 1.5 * s, x, 0, z, { seg: 8 });
  for (let i = 0; i < 4; i++) B.add(new THREE.IcosahedronGeometry((.85 + r() * .3) * s, 1), M.leaf, x + (r() - .5) * .9 * s, (1.9 + r() * .9) * s, z + (r() - .5) * .9 * s, { col: new THREE.Color(0x2f6b3a).offsetHSL((r() - .5) * .05, 0, (r() - .5) * .12), sy: .9 });
}
export function conifer(B, M, x, z, s = 1, seed = 1) {
  const r = rng(seed); B.cy(M.bark, .08 * s, .12 * s, .8 * s, x, 0, z, { seg: 6 });
  for (let i = 0; i < 4; i++) B.cone(M.leaf, (1.0 - i * .2) * s, 1.3 * s, x, (.6 + i * .8) * s, z, { seg: 9, col: new THREE.Color(0x1f5a3a).offsetHSL((r() - .5) * .04, 0, (r() - .5) * .08 + i * .015) });
}
export function bush(B, M, x, z, s = 1, seed = 1, col = 0x2f6b3a) {
  const r = rng(seed); for (let i = 0; i < 3; i++) B.add(new THREE.IcosahedronGeometry((.4 + r() * .15) * s, 1), M.leaf, x + (r() - .5) * .7 * s, .3 * s, z + (r() - .5) * .7 * s, { col: new THREE.Color(col).offsetHSL((r() - .5) * .05, 0, (r() - .5) * .1), sy: .8 });
}
export function flowers(B, M, x, z, w, d, n, cols, seed = 1) {
  const r = rng(seed); for (let i = 0; i < n; i++) B.sp(M.leaf, .09 + r() * .05, x + (r() - .5) * w, .16 + r() * .12, z + (r() - .5) * d, { seg: 6, col: new THREE.Color(cols[(r() * cols.length) | 0]) });
}
/* Lattenzaun entlang einer Strecke */
export function picketFence(B, M, x0, z0, x1, z1, h = .7, gap = .32) {
  const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(2, Math.round(L / gap)), a = Math.atan2(x1 - x0, z1 - z0);
  for (let i = 0; i <= n; i++) { const k = i / n; B.bx(M.fence, .1, h, .05, x0 + (x1 - x0) * k, 0, z0 + (z1 - z0) * k, { ry: a }); }
  for (const yy of [.2, .5]) B.bx(M.fence, .07, .06, L, (x0 + x1) / 2, yy, (z0 + z1) / 2, { ry: a });      // Strecke laeuft entlang lokaler z
}
/* Treppe: n Stufen zur Seite +z hin absteigend; b Breite, Mittelpunkt x,z (z = Rand der obersten Stufe), top = Hoehe der Oberkante */
export function stairs(B, mat, b, n, rise, run, x, z, top, o = {}) {
  for (let i = 0; i < n; i++) B.bx(mat, b, top - i * rise, run, x, 0, z + (i + .5) * run, { r: o.r ?? .04, ppu: o.ppu });
}
/* Neonschild auf einer Platte; ry dreht um y */
export function signPlane(ctx, set, w, h, x, y, z, ry = 0, k = 1.7) {
  const m = new THREE.MeshStandardMaterial({ map: set.map, emissiveMap: set.emissive, emissive: 0xffffff, emissiveIntensity: k, roughness: .5, metalness: 0 }); ctx.lights.push({ m, base: k });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.y = ry; ctx.g.add(p); ctx.draws = (ctx.draws || 0) + 1; ctx.tris = (ctx.tris || 0) + 2; return p;
}
/* Standard-Materialsatz fuer Zubehoer (gemeinsam) */
export function commonMats(ctx) {
  return {
    iron: cmat('iron', () => std(0x20242e, { roughness: .45, metalness: .75 })),
    steel: cmat('steel', () => std(0x9aa3b2, { roughness: .32, metalness: .9 })),
    bark: cmat('bark', () => std(0x4a3626, { roughness: .95, metalness: 0 })),
    leaf: cmat('leaf', () => std(0xffffff, { roughness: .88, metalness: 0 })),
    fence: cmat('fence', () => std(0xe8e4da, { roughness: .8, metalness: 0 })),
    lamp: emis(ctx, 0xffd9a0, 2.6),
  };
}

/* Fassadenmaterial aus facadeSet (Leuchtfenster werden von city3d gedimmt) */
export function facadeMat(ctx, set, o = {}) {
  const k = o.k ?? 1.5, m = new THREE.MeshStandardMaterial(Object.assign({ map: set.map, bumpMap: set.bump, bumpScale: o.bs ?? 2, roughnessMap: set.rough, roughness: 1, metalness: 0, emissive: 0xffffff, emissiveMap: set.emissive, emissiveIntensity: k }, o.m)); ctx.lights.push({ m, base: k }); return m;
}
/* Lichtpfuetze auf dem Boden (additiver weicher Fleck), folgt Zustand und Tageszeit */
export function pool(ctx, x, z, w, d, color = 0xffd9a0, k = .5, y = .22) {
  const m = new THREE.MeshBasicMaterial({ map: softDot(), color, transparent: true, opacity: k, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); p.rotation.x = -Math.PI / 2; p.position.set(x, y, z); p.renderOrder = 3; ctx.g.add(p); ctx.draws = (ctx.draws || 0) + 1;
  ctx.anims.push((t, dt, rt) => { m.opacity = k * Math.min(1, rt.level) * (.1 + .9 * SKY.lamp); }); return p;
}
