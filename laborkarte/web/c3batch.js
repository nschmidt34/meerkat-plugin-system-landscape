/* Laborkarte 3D – Sammelzeichnen. Die Stadt besteht aus Hunderten kleiner Meshes mit eigenem Material; einzeln gezeichnet kostet jedes einen Aufruf.
   Hier werden alle, die stillstehen, nach Shader-Art zu wenigen grossen Meshes zusammengefasst. Farbe, Leuchten, Rauheit und Metall jedes
   urspruenglichen Materials liegen in einer kleinen Datentextur und werden in jedem Bild abgeglichen: Lampen, Fenster und Pulse animieren weiter wie bisher.
   Teile, die sich staendig bewegen (Luefter, Schuesseln, Ausleger), stecken mit drin und bekommen ihre Lage in jedem Bild aus einer zweiten Datentextur.
   Was erst spaeter anfaengt sich zu bewegen, faellt von selbst aus dem Stapel und wird wieder einzeln gezeichnet; was ausgeblendet wird, verschwindet im Stapel mit. */
import * as THREE from './vendor/three.module.min.js';

const HIDE_LAYER = 31;
const HIDDEN = new THREE.MeshBasicMaterial({ visible: false });
const OWN_OBC = Object.prototype.hasOwnProperty;

const isGlow = m => m.type === 'MeshBasicMaterial' && m.transparent && m.blending === THREE.AdditiveBlending && !m.depthWrite;
function solid(m) { return !m.transparent && m.opacity === 1 && m.blending === THREE.NormalBlending && m.depthWrite; }
function matOk(m) {
  return m && (m.type === 'MeshStandardMaterial' ? solid(m) : m.type === 'MeshBasicMaterial' && (solid(m) || isGlow(m))) && m.visible && m.depthTest && m.colorWrite
    && !m.wireframe && !m.alphaMap && !m.aoMap && !m.lightMap && !m.envMap && !m.displacementMap && !m.clippingPlanes && !m.polygonOffset
    && !OWN_OBC.call(m, 'onBeforeCompile') && !OWN_OBC.call(m, 'onBeforeRender');
}
const tid = t => t ? t.uuid : '';
function keyOf(o, m, g) {
  const a = g.attributes;
  return [m.type, m.transparent, m.side, m.shadowSide, m.flatShading, m.vertexColors && a.color ? a.color.itemSize : 0, m.fog, m.alphaTest, m.envMapIntensity, m.dithering, m.toneMapped,
    tid(m.map), tid(m.normalMap), m.normalMap ? m.normalScale.x + ',' + m.normalScale.y + ',' + m.normalMapType : '', tid(m.roughnessMap), tid(m.metalnessMap), tid(m.emissiveMap), tid(m.bumpMap), m.bumpMap ? m.bumpScale : '',
    o.castShadow, o.receiveShadow].join('|');
}

const MOVE_PARS = '\nattribute float aObj;\nuniform highp sampler2D uObjTex;\nmat4 lkObj(){ int r = int(aObj + .5); return mat4(texelFetch(uObjTex, ivec2(0, r), 0), texelFetch(uObjTex, ivec2(1, r), 0), texelFetch(uObjTex, ivec2(2, r), 0), texelFetch(uObjTex, ivec2(3, r), 0)); }';
function moveChunks(src, normals) {
  if (normals) src = src.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nif (aObj > -.5) objectNormal = mat3(lkObj()) * objectNormal;');
  return src.replace('#include <begin_vertex>', '#include <begin_vertex>\nif (aObj > -.5) transformed = (lkObj() * vec4(transformed, 1.)).xyz;');
}
function patch(mat, b) {
  const basic = mat.type === 'MeshBasicMaterial', glow = isGlow(mat);
  mat.onBeforeCompile = s => {
    s.uniforms.uMatTex = { value: b.tex }; s.uniforms.uObjTex = { value: b.objTex };
    s.vertexShader = moveChunks(s.vertexShader, !basic)
      .replace('#include <common>', '#include <common>\nattribute float aSlot;\nuniform highp sampler2D uMatTex;\nvarying vec4 vBatchCol;\nvarying vec3 vBatchEmi;\nvarying vec2 vBatchRM;' + MOVE_PARS)
      .replace('void main() {', 'void main() {\n{ int bs = int(aSlot + .5); vec4 ba = texelFetch(uMatTex, ivec2(0, bs), 0); vec4 bb = texelFetch(uMatTex, ivec2(1, bs), 0); vBatchCol = vec4(ba.rgb, ' + (glow ? 'bb.a' : '1.') + '); vBatchEmi = bb.rgb; vBatchRM = vec2(ba.a, bb.a); }');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vBatchCol;\nvarying vec3 vBatchEmi;\nvarying vec2 vBatchRM;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vBatchCol;')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vBatchEmi;')
      .replace('#include <roughnessmap_fragment>', THREE.ShaderChunk.roughnessmap_fragment.replace('float roughnessFactor = roughness;', 'float roughnessFactor = vBatchRM.x;'))
      .replace('#include <metalnessmap_fragment>', THREE.ShaderChunk.metalnessmap_fragment.replace('float metalnessFactor = metalness;', 'float metalnessFactor = vBatchRM.y;'));
  };
  mat.customProgramCacheKey = () => 'lk-stapel' + (glow ? '-g' : '') + (window.__pk || '');
}
function depthMat(b, src) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = s => {
    s.uniforms.uObjTex = { value: b.objTex };
    s.vertexShader = moveChunks(s.vertexShader, false).replace('#include <common>', '#include <common>' + MOVE_PARS);
  };
  m.customProgramCacheKey = () => 'lk-stapel-tiefe'; return m;
}

/* Durchsichtiges, beidseitiges Leuchten zeichnet three sonst zweimal und prueft dabei jedes Mal den Shader neu; ohne Tiefenschreiben ist einmal dasselbe Bild. */
export function singlePass(root, only) {
  root.traverse(o => {
    if (!o.material || (only && !only(o))) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m && m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass && !m.depthWrite && !m.transmission) m.forceSinglePass = true;
  });
}

export function createBatcher(rootG, skip, onChange, renderer, camera) {
  let batches = [], meshes = [], frameNo = 0, built = false, snap = null;
  const B = { stats: { meshes: 0, batches: 0, ejected: 0 } };

  function candidates() {
    const out = [];
    const walk = o => {
      if (skip(o)) return;
      if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !o.isBatchedMesh && o.layers.mask === 1 && !o.userData.pick && !o.userData.noBatch && o.renderOrder === 0
        && !OWN_OBC.call(o, 'onBeforeRender') && o.geometry && o.geometry.attributes.position && o.geometry.attributes.normal
        && !o.geometry.morphAttributes.position && !o.geometry.isInstancedBufferGeometry) out.push(o);
      for (const c of o.children) walk(c);
    };
    walk(rootG); return out;
  }
  function shown(rec) { for (let p = rec.o; p && p !== rootG; p = p.parent) { if (!p.visible) return false; if (!p.parent) return false; } return true; }

  function build() {
    built = true;
    rootG.updateMatrixWorld(true);
    const groups = new Map();
    for (const o of candidates()) {
      const before = snap && snap.get(o);
      if (snap && !before) continue;                                                                                    // gerade erst dazugekommen: einzeln lassen
      const moves = !!before && !before.every((v, i) => Math.abs(v - o.matrixWorld.elements[i]) < 1e-6);
      if (moves && o.matrixWorld.determinant() < 0) continue;
      const g = o.geometry, total = g.index ? g.index.count : g.attributes.position.count;
      if (!isFinite(o.matrixWorld.determinant()) || Math.abs(o.matrixWorld.determinant()) < 1e-12) continue;
      const multi = Array.isArray(o.material);
      if (multi && (g.drawRange.start !== 0 || g.drawRange.count !== Infinity)) continue;
      const parts = multi ? g.groups.map((q, i) => ({ start: q.start, count: Math.min(q.count, total - q.start), m: o.material[q.materialIndex], mi: q.materialIndex }))
        : [{ start: g.drawRange.start, count: Math.min(g.drawRange.count, total - g.drawRange.start), m: o.material, mi: -1 }];
      for (const p of parts) {
        if (!matOk(p.m) || !(p.count > 0)) continue;
        const k = keyOf(o, p.m, g); let l = groups.get(k); if (!l) groups.set(k, l = []);
        l.push({ o, p, moves });
      }
    }
    work = { lists: [...groups.values()].filter(l => l.length > 1), byMesh: new Map(), swap: null };
    snap = null;
  }
  /* In kleinen Schritten, damit es keinen Ruckler gibt: je Bild einen Stapel bauen, danach je Bild einen einschalten (jeder bringt hoechstens einen neuen Shader mit). */
  let work = null;
  function step() {
    const t0 = performance.now();
    if (work.lists.length) {
      do { batches.push(makeBatch(work.lists.shift(), work.byMesh)); } while (work.lists.length && performance.now() - t0 < 5);
      return false;
    }
    if (!work.swap) { work.swap = batches.slice(); rootG.updateMatrixWorld(true); }
    const b = work.swap.shift();
    if (b) {
      b.live = true; b.dirty = true;
      for (const rec of new Set(b.entries.map(p => p.rec))) hideOriginal(rec);
      return false;
    }
    meshes = [...work.byMesh.values()];
    B.stats.meshes = meshes.length; B.stats.batches = batches.length;
    work = null;
    if (onChange) onChange();
    return true;
  }

  function makeBatch(list, byMesh) {
    const m0 = list[0].p.m, g0 = list[0].o.geometry;
    const colSize = m0.vertexColors && g0.attributes.color ? g0.attributes.color.itemSize : 0;
    const needUv = !!(m0.map || m0.normalMap || m0.roughnessMap || m0.metalnessMap || m0.emissiveMap || m0.bumpMap);
    let nv = 0, ni = 0;
    for (const e of list) {                                  // nur die Ecken uebernehmen, die dieser Teil wirklich benutzt
      const g = e.o.geometry, idx = g.index, map = new Map(), order = [], ind = new Uint32Array(e.p.count);
      for (let j = 0; j < e.p.count; j++) { const s = idx ? idx.getX(e.p.start + j) : e.p.start + j; let t = map.get(s); if (t === undefined) { t = order.length; map.set(s, t); order.push(s); } ind[j] = t; }
      e.order = order; e.ind = ind; nv += order.length; ni += ind.length;
    }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), slot = new Float32Array(nv), obj = new Float32Array(nv).fill(-1), movers = new Map(), uv = needUv ? new Float32Array(nv * 2) : null, col = colSize ? new Float32Array(nv * colSize) : null, index = new Uint32Array(ni);
    const slots = new Map(), v = new THREE.Vector3(), nm = new THREE.Matrix3(), inv = new THREE.Matrix4().copy(rootG.matrixWorld).invert(), M = new THREE.Matrix4();
    const b = { entries: [], mats: [], movers: [], cache: null, tex: null, objTex: null, mesh: null, inv, dirty: false, live: false };
    let vo = 0, io = 0;
    for (const e of list) {
      const o = e.o, g = o.geometry, A = g.attributes; let oi = -1;
      if (e.moves) { oi = movers.get(o); if (oi === undefined) { oi = movers.size; movers.set(o, oi); b.movers.push(o); } M.identity(); } else M.multiplyMatrices(inv, o.matrixWorld);
      nm.getNormalMatrix(M);
      let s = slots.get(e.p.m); if (s === undefined) { s = slots.size; slots.set(e.p.m, s); b.mats.push({ m: e.p.m, map: e.p.m.map, emap: e.p.m.emissiveMap, entries: [] }); }
      for (let k = 0; k < e.order.length; k++) {
        const src = e.order[k], d = vo + k;
        v.fromBufferAttribute(A.position, src).applyMatrix4(M); pos[d * 3] = v.x; pos[d * 3 + 1] = v.y; pos[d * 3 + 2] = v.z;
        v.fromBufferAttribute(A.normal, src).applyMatrix3(nm).normalize(); nor[d * 3] = v.x; nor[d * 3 + 1] = v.y; nor[d * 3 + 2] = v.z;
        if (uv && A.uv) { uv[d * 2] = A.uv.getX(src); uv[d * 2 + 1] = A.uv.getY(src); }
        if (col) { col[d * colSize] = A.color.getX(src); col[d * colSize + 1] = A.color.getY(src); col[d * colSize + 2] = A.color.getZ(src); if (colSize === 4) col[d * 4 + 3] = A.color.getW(src); }
        slot[d] = s; obj[d] = oi;
      }
      const flip = M.determinant() < 0;
      for (let j = 0; j < e.ind.length; j += 3) {
        index[io + j] = vo + e.ind[j]; index[io + j + 1] = vo + e.ind[j + (flip ? 2 : 1)]; index[io + j + 2] = vo + e.ind[j + (flip ? 1 : 2)];
      }
      let rec = byMesh.get(o);
      if (!rec) { rec = { o, moves: e.moves, parts: [], mw: Float64Array.from(o.matrixWorld.elements), mat: o.material, geo: g, ver: A.position.version, on: true, out: false }; byMesh.set(o, rec); }
      const part = { b, rec, mi: e.p.mi, m: e.p.m, start: io, keep: index.slice(io, io + e.ind.length), s: null, vis: true };
      if (!e.moves && e.order.length) {
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (let k = vo; k < vo + e.order.length; k++) { const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
        const c = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2).applyMatrix4(rootG.matrixWorld);
        part.s = [c.x, c.y, c.z, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2];
      }
      rec.parts.push(part); b.entries.push(part);
      vo += e.order.length; io += e.ind.length; e.order = e.ind = null;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('aSlot', new THREE.BufferAttribute(slot, 1)); geo.setAttribute('aObj', new THREE.BufferAttribute(obj, 1));
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, colSize));
    geo.setIndex(new THREE.BufferAttribute(index, 1)); geo.computeBoundingSphere();
    b.cache = new Float32Array(slots.size * 8);
    b.tex = new THREE.DataTexture(b.cache, 2, slots.size, THREE.RGBAFormat, THREE.FloatType); b.tex.minFilter = b.tex.magFilter = THREE.NearestFilter; b.tex.generateMipmaps = false;
    fillSlots(b); b.tex.needsUpdate = true;
    b.objData = new Float32Array(Math.max(1, b.movers.length) * 16);
    b.objTex = new THREE.DataTexture(b.objData, 4, Math.max(1, b.movers.length), THREE.RGBAFormat, THREE.FloatType); b.objTex.minFilter = b.objTex.magFilter = THREE.NearestFilter; b.objTex.generateMipmaps = false;
    fillMovers(b); b.objTex.needsUpdate = true;
    const mat = m0.clone(); mat.name = 'stapel'; patch(mat, b);
    const mesh = b.mesh = new THREE.Mesh(geo, mat);
    if (b.movers.length) { mesh.frustumCulled = false; mesh.customDepthMaterial = depthMat(b); }
    mesh.name = 'stapel'; mesh.visible = false; mesh.userData.noBatch = true; mesh.castShadow = list[0].o.castShadow; mesh.receiveShadow = list[0].o.receiveShadow; mesh.matrixAutoUpdate = false;
    mat.addEventListener('dispose', () => { b.tex.dispose(); b.objTex.dispose(); });
    rootG.add(mesh); mesh.updateMatrixWorld(true);
    return b;
  }

  function fillMovers(b) {
    let changed = false; const d = b.objData;
    for (let i = 0; i < b.movers.length; i++) {
      T4.multiplyMatrices(b.inv, b.movers[i].matrixWorld); const e = T4.elements, o = i * 16;
      for (let k = 0; k < 16; k++) { const v = Math.fround(e[k]); if (d[o + k] !== v) { d[o + k] = v; changed = true; } }
    }
    return changed;
  }
  const T4 = new THREE.Matrix4();
  function fillSlots(b) {
    const c = b.cache; let changed = false;
    for (let i = 0; i < b.mats.length; i++) {
      const m = b.mats[i].m, o = i * 8, E = m.emissive, k = m.emissiveIntensity;
      const r = Math.fround(m.color.r), g = Math.fround(m.color.g), bl = Math.fround(m.color.b), ro = E ? Math.fround(m.roughness) : 0, er = E ? Math.fround(E.r * k) : 0, eg = E ? Math.fround(E.g * k) : 0, eb = E ? Math.fround(E.b * k) : 0, me = Math.fround(E ? m.metalness : m.opacity * (m.userData.lkFade ?? 1));
      if (c[o] !== r || c[o + 1] !== g || c[o + 2] !== bl || c[o + 3] !== ro || c[o + 4] !== er || c[o + 5] !== eg || c[o + 6] !== eb || c[o + 7] !== me) {
        c[o] = r; c[o + 1] = g; c[o + 2] = bl; c[o + 3] = ro; c[o + 4] = er; c[o + 5] = eg; c[o + 6] = eb; c[o + 7] = me; changed = true;
      }
    }
    return changed;
  }

  function hideOriginal(rec) {
    const o = rec.o;
    if (!Array.isArray(rec.mat)) { o.layers.set(HIDE_LAYER); return; }
    const take = new Set(rec.parts.filter(p => p.b.live).map(p => p.mi)), g = o.geometry;
    if (g.groups.every(q => take.has(q.materialIndex))) { o.layers.set(HIDE_LAYER); return; }
    o.material = rec.mat.map((m, i) => take.has(i) ? HIDDEN : m);
  }
  function setRange(part) { part.b.dirty = true; }
  /* nur Teile in den Index schreiben, die da sind, im Blickfeld liegen und wenigstens einen Bildpunkt gross sind (Schattenbild und VR: alle) */
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), last = new Float64Array(16); let wasFull = true;
  let lite = false;
  B.setLite = on => { if (on !== lite) { lite = on; wasFull = true; } };
  function cullParts() {
    const sm = renderer.shadowMap, full = renderer.xr.isPresenting || (sm.enabled && (sm.autoUpdate || sm.needsUpdate));
    let look = false;
    if (full) { look = !wasFull; wasFull = true; } else {
      camera.updateMatrixWorld();
      pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const e = pm.elements;
      if (wasFull || !e.every((v, i) => Math.abs(v - last[i]) < 1e-6)) { look = true; last.set(e); fr.setFromProjectionMatrix(pm); }
      wasFull = false;
    }
    if (look) {
      const P = fr.planes, cp = camera.position, pix = camera.projectionMatrix.elements[5] * renderer.domElement.height * .5, px = lite ? 1.6 : .45, lim = (px / pix) * (px / pix);
      for (const b of batches) for (const p of b.entries) {
        let v = true;
        if (!full && p.s) {
          const [x, y, z, r] = p.s;
          for (let k = 0; k < 6; k++) { const L = P[k], N = L.normal; if (N.x * x + N.y * y + N.z * z + L.constant < -r - .5) { v = false; break; } }
          if (v) { const dx = x - cp.x, dy = y - cp.y, dz = z - cp.z; if (r * r < lim * (dx * dx + dy * dy + dz * dz)) v = false; }
        }
        if (v !== p.vis) { p.vis = v; b.dirty = true; }
      }
    }
    for (const b of batches) {
      if (!b.dirty || !b.live) continue;
      b.dirty = false;
      const g = b.mesh.geometry, idx = g.index, a = idx.array; let n = 0;
      for (const p of b.entries) if (p.vis && p.rec.on && !p.rec.out) { a.set(p.keep, n); n += p.keep.length; }
      g.setDrawRange(0, n); b.mesh.visible = n > 0;
      idx.clearUpdateRanges(); if (n) { idx.addUpdateRange(0, n); idx.needsUpdate = true; }
    }
  }
  function eject(rec) {
    rec.out = true; B.stats.ejected++;
    for (const p of rec.parts) setRange(p);
    rec.o.layers.set(0);
    if (rec.o.material !== rec.mat && Array.isArray(rec.o.material) && rec.o.material.includes(HIDDEN)) rec.o.material = rec.mat;
  }

  /* in jedem Bild vor dem Zeichnen */
  B.update = () => {
    frameNo++;
    if (frameNo % 90 === 2) singlePass(rootG);
    let scene = rootG; while (scene.parent) scene = scene.parent;
    scene.matrixWorldAutoUpdate = true;
    if (!built) {
      const now = performance.now();
      if (frameNo === 1) B.t0 = now;
      else if (!snap && frameNo >= 8 && now - B.t0 > 1500) { rootG.updateMatrixWorld(true); snap = new Map(candidates().map(o => [o, Float64Array.from(o.matrixWorld.elements)])); B.t1 = now; }
      else if (snap && now - B.t1 > 2500) build();
      return;
    }
    if (work) {
      if (!step()) {
        for (const b of batches) if (b.live) { fillSlots(b) && (b.tex.needsUpdate = true); b.movers.length && (rootG.updateMatrixWorld(), fillMovers(b)) && (b.objTex.needsUpdate = true); }
        cullParts(); return;
      }
    }
    scene.updateMatrixWorld(); scene.matrixWorldAutoUpdate = false;              // einmal pro Bild rechnen, nicht hier und beim Zeichnen
    let gone = false;
    for (let i = 0; i < meshes.length; i++) {
      const rec = meshes[i]; if (rec.out) { gone = true; continue; }
      const o = rec.o, e = o.matrixWorld.elements, w = rec.mw;
      if ((!rec.moves && (e[12] !== w[12] || e[13] !== w[13] || e[14] !== w[14] || e[0] !== w[0] || e[5] !== w[5] || e[10] !== w[10] || e[2] !== w[2] || e[1] !== w[1] || e[6] !== w[6]))
        || o.geometry !== rec.geo || o.geometry.attributes.position.version !== rec.ver || (!Array.isArray(rec.mat) && o.material !== rec.mat)) { eject(rec); continue; }
      const on = shown(rec);
      if (on !== rec.on) { rec.on = on; for (const p of rec.parts) setRange(p); }
    }
    if (gone) meshes = meshes.filter(r => !r.out);
    for (const b of batches) {
      for (const s of b.mats) {
        const m = s.m;
        if (!m.visible || (!isGlow(m) && !solid(m)) || m.map !== s.map || m.emissiveMap !== s.emap) for (const p of b.entries) if (p.m === m && !p.rec.out) eject(p.rec);
      }
      if (fillSlots(b)) b.tex.needsUpdate = true;
      if (b.movers.length && fillMovers(b)) b.objTex.needsUpdate = true;
    }
    cullParts();
  };
  B.ready = () => built && !work;
  return B;
}

/* Streugut (Baeume, Buesche, Baenke ...) liegt in Instanz-Meshes, die frueher immer komplett gezeichnet wurden. Hier bleiben pro Bild nur die Instanzen stehen,
   die im Blickfeld sind und wenigstens einen Bildpunkt gross; fuer das Schattenbild und in VR gilt weiter alles. */
export function createCuller(rootG, renderer, camera) {
  let sets = null, t0 = 0, snap = null, full = true;
  let lite = false;
  const C = { setLite(on) { if (on !== lite) { lite = on; last[0] = NaN; full = true; } }, stats: { sets: 0, all: 0, shown: 0 } }, fr = new THREE.Frustum(), pm = new THREE.Matrix4(), last = new Float64Array(16), sph = new THREE.Sphere();
  const scan = () => { const out = []; rootG.traverse(o => { if (o.isInstancedMesh && o.count >= 8 && !o.userData.pick && o.layers.mask === 1 && o.instanceMatrix.usage === THREE.StaticDrawUsage && !o.morphTexture) out.push(o); }); return out; };
  function build() {
    rootG.updateMatrixWorld(true);
    sets = [];
    const im = new THREE.Matrix4();
    for (const o of scan()) {
      const b = snap.get(o);
      if (!b || b.v !== o.instanceMatrix.version || b.n !== o.count) continue;                                        // wird laufend neu gesetzt (Voegel, Boote)
      const g = o.geometry; if (Object.values(g.attributes).some(a => a.isInstancedBufferAttribute)) continue;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const n = o.count, s = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        o.getMatrixAt(i, im); im.premultiply(o.matrixWorld); sph.copy(g.boundingSphere).applyMatrix4(im);
        s[i * 4] = sph.center.x; s[i * 4 + 1] = sph.center.y; s[i * 4 + 2] = sph.center.z; s[i * 4 + 3] = sph.radius;
      }
      const c = o.instanceColor;
      sets.push({ o, n, s, m: o.instanceMatrix.array.slice(0, n * 16), c: c ? c.array.slice(0, n * 3) : null, ver: o.instanceMatrix.version, keep: new Int32Array(n), k: -1, dead: false, sig: -1 });
    }
    C.stats.sets = sets.length; snap = null; full = true; last[0] = NaN;
  }
  function write(q, idx, k) {
    const a = q.o.instanceMatrix, m = a.array, c = q.o.instanceColor;
    for (let j = 0; j < k; j++) {
      const i = idx ? idx[j] : j;
      for (let e = 0; e < 16; e++) m[j * 16 + e] = q.m[i * 16 + e];
      if (q.c) { c.array[j * 3] = q.c[i * 3]; c.array[j * 3 + 1] = q.c[i * 3 + 1]; c.array[j * 3 + 2] = q.c[i * 3 + 2]; }
    }
    q.o.count = k;
    a.clearUpdateRanges(); if (k) a.addUpdateRange(0, k * 16); a.needsUpdate = true; q.ver = a.version;
    if (q.c) { c.clearUpdateRanges(); if (k) c.addUpdateRange(0, k * 3); c.needsUpdate = true; }
  }
  C.update = () => {
    const now = performance.now();
    if (!sets) {
      if (!t0) t0 = now;
      else if (!snap && now - t0 > 1500) snap = new Map(scan().map(o => [o, { v: o.instanceMatrix.version, n: o.count }]));
      else if (snap && now - t0 > 4000) build();
      return;
    }
    const sm = renderer.shadowMap;
    if (renderer.xr.isPresenting || (sm.enabled && (sm.autoUpdate || sm.needsUpdate))) {
      if (!full) { for (const q of sets) if (!q.dead && q.k !== q.n) { write(q, null, q.n); q.k = q.n; q.sig = -1; } full = true; }
      return;
    }
    camera.updateMatrixWorld();
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const e = pm.elements;
    if (!full && e.every((v, i) => Math.abs(v - last[i]) < 1e-6)) return;
    last.set(e); full = false; fr.setFromProjectionMatrix(pm);
    const P = fr.planes, cp = camera.position, pix = camera.projectionMatrix.elements[5] * renderer.domElement.height * .5, px = lite ? 2.2 : .3, lim = (px / pix) * (px / pix);
    let all = 0, shown = 0;
    for (const q of sets) {
      if (q.dead) continue;
      if (q.o.instanceMatrix.version !== q.ver) { q.dead = true; continue; }                                          // jemand anders hat die Instanzen neu gesetzt
      const s = q.s; let k = 0, sig = 0;
      out: for (let i = 0; i < q.n; i++) {
        const x = s[i * 4], y = s[i * 4 + 1], z = s[i * 4 + 2], r = s[i * 4 + 3], rr = r * 1.15 + .6;
        for (let p = 0; p < 6; p++) { const L = P[p], N = L.normal; if (N.x * x + N.y * y + N.z * z + L.constant < -rr) continue out; }
        const dx = x - cp.x, dy = y - cp.y, dz = z - cp.z;
        if (r * r < lim * (dx * dx + dy * dy + dz * dz)) continue;
        q.keep[k++] = i; sig = (sig * 31 + i + 1) | 0;
      }
      all += q.n; shown += k;
      if (k === q.k && sig === q.sig) continue;
      write(q, q.keep, k); q.k = k; q.sig = sig;
    }
    C.stats.all = all; C.stats.shown = shown;
  };
  return C;
}
