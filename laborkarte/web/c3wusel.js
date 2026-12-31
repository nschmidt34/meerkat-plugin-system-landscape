/* Laborkarte 3D – Wuselfaktor. Reichen die Bilder pro Sekunde nicht, wird die Stadt nicht unscharf, sondern ruhiger: Funkeln, Rauch, Lichtschein, Voegel,
   Drohnen und Boote gehen stufenweise zurueck, das Entfernteste zuerst, jeweils weich ein- und ausgeblendet. Was etwas sagt (Auftraege auf den Spuren, Helfer,
   Claude-Kristall, Status, Auswahl) wird nie angefasst.  Stufen: 0 viel, 1 mittel, 2 wenig, 3 aus (dann haelt city3d.js zusaetzlich die Zeit an). */
import * as THREE from './vendor/three.module.min.js';

const OFF_LAYER = 30, HIDE_LAYER = 31;
/* wie viel je Art stehen bleibt: [viel, mittel, wenig] */
const KEEP = { funken: [1, .4, 0, 0], rauch: [1, .4, 0, 0], nebel: [1, 0, 0, 0], schein: [1, .6, 0, 0], strasse: [1, 1, 0, 0], leben: [1, .5, 0, 0] };

function kindOf(o, m) {
  if (o.userData.wusel) return o.userData.wusel;
  const add = m.blending === THREE.AdditiveBlending;
  if (o.isSprite) return add ? 'funken' : null;
  if (o.isPoints) { if (o.renderOrder < 4 || o.renderOrder > 6) return null; return add ? 'funken' : 'rauch'; }
  if (!o.isMesh || m.type !== 'MeshBasicMaterial' || !m.transparent || m.depthWrite) return null;
  if (m.alphaMap && !add && o.renderOrder === 3) return 'rauch';
  if (add && o.isInstancedMesh && o.renderOrder === 3) return 'strasse';
  if (add && m.map && /^(Plane|Cone)Geometry$/.test(o.geometry.type)) return 'schein';
  return null;
}

export function createWusel(city, camera, ready) {
  let items = null, level = 0, frameNo = 0, rankAt = 0, dirty = true;
  const hooked = [];
  const W = { get busy() { return !items || dirty || items.fade.some(it => it.f !== it.t) || items.life.some(it => it.k !== it.t); }, get level() { return level; }, set(l) { if (l !== level) { level = l; dirty = true; } } };
  const skip = o => o === city.figG || o === city.laneG || o === city.selRing || o === city.selBeam;

  function scan() {
    const byMat = new Map(), life = [], beacons = new Set(Object.values(city.nodes).map(n => n.beacon));
    city.g.updateMatrixWorld(true);
    const walk = o => {
      if (skip(o) || beacons.has(o) || o.userData.pick || o.name === 'stapel') return;
      const m = o.material;
      if (m && !Array.isArray(m)) {
        const k = kindOf(o, m);
        if (k === 'leben') life.push({ o, per: o.userData.wuselJe || 1, n: o.isInstancedMesh ? o.count : o.geometry.attributes.position.count / (o.userData.wuselJe || 1), k: 1, t: 1 });
        else if (k) {
          let it = byMat.get(m);
          if (!it) byMat.set(m, it = { kind: k, m, objs: [], c: new THREE.Vector3(), f: 1, t: 1, d: 0 });
          const p = new THREE.Vector3();
          if (o.isPoints) { o.geometry.computeBoundingSphere(); p.copy(o.geometry.boundingSphere.center).applyMatrix4(o.matrixWorld); } else o.getWorldPosition(p);
          it.c.add(p); it.objs.push(o); hook(o, it);
        }
      }
      for (const c of o.children) walk(c);
    };
    walk(city.g);
    items = { fade: [...byMat.values()], life };
    for (const it of items.fade) it.c.divideScalar(it.objs.length);
    dirty = true;
  }
  /* Deckkraft nur fuer die Dauer des Zeichnens herunterrechnen: der uebrige Code darf sie weiter frei animieren */
  function hook(o, it) {
    let u = null, m0 = null, v0 = 0;
    const b0 = o.onBeforeRender, a0 = o.onAfterRender;
    hooked.push([o, b0, a0]);
    o.onBeforeRender = function (...a) {
      b0.apply(this, a);
      if (it.f > .999) return;
      const m = it.m;
      if (m.uniforms) { u = m.uniforms.uOp || m.uniforms.uL; if (!u) return; v0 = u.value; u.value = v0 * it.f; m.uniformsNeedUpdate = true; }
      else { m0 = m; v0 = m.opacity; m.opacity = v0 * it.f; }
    };
    o.onAfterRender = function (...a) {
      if (u) { u.value = v0; u = null; }
      if (m0) { m0.opacity = v0; m0 = null; }
      a0.apply(this, a);
    };
  }
  function show(o, on) {
    const mask = o.layers.mask;
    if (!on && mask === 1) o.layers.set(OFF_LAYER);
    else if (on && mask === (1 << OFF_LAYER)) o.layers.set(0);
  }
  function rank() {
    const cp = camera.position, groups = {};
    for (const it of items.fade) { it.d = it.c.distanceTo(cp) * (it.t > 0 ? .88 : 1); (groups[it.kind] ||= []).push(it); }      // was an ist, bleibt etwas leichter an
    for (const k in groups) {
      const l = groups[k].sort((a, b) => a.d - b.d), n = Math.round(l.length * KEEP[k][level]);
      l.forEach((it, i) => { it.t = i < n ? 1 : 0; });
    }
    for (const it of items.life) it.t = KEEP.leben[level];
  }

  W.update = (dt, now) => {
    if (!ready()) return;
    if (!items) { if (++frameNo > 30) scan(); return; }
    if (dirty || (level === 1 && now - rankAt > 800)) { dirty = false; rankAt = now; rank(); }
    const step = Math.min(dt, .05);
    for (const it of items.fade) {
      if (it.f === it.t) continue;
      it.f = it.t > it.f ? Math.min(it.t, it.f + step / .9) : Math.max(it.t, it.f - step / .9);
      it.m.userData.lkFade = it.f;
      for (const o of it.objs) { if (o.layers.mask !== (1 << HIDE_LAYER)) show(o, it.f > .01); }
    }
    for (const it of items.life) {
      if (it.k === it.t) continue;
      it.k = it.t > it.k ? Math.min(it.t, it.k + step * .35) : Math.max(it.t, it.k - step * .35);
      const n = Math.round(it.n * it.k);
      if (it.o.isInstancedMesh) it.o.count = n; else it.o.geometry.setDrawRange(0, n * it.per);
      show(it.o, n > 0);
    }
  };
  /* wird durch einen neuen ersetzt: alles wieder wie ohne ihn, sonst bliebe Uebriggebliebenes gedimmt */
  W.stop = () => {
    for (const [o, b0, a0] of hooked.splice(0)) { o.onBeforeRender = b0; o.onAfterRender = a0; if (o.layers.mask === (1 << OFF_LAYER)) o.layers.set(0); }
    for (const it of items ? items.life : []) { if (it.o.isInstancedMesh) it.o.count = it.n; else it.o.geometry.setDrawRange(0, it.n * it.per); show(it.o, true); }
    items = null;
  };
  W.stats = () => { if (!items) return null; const s = {}; for (const it of items.fade) { const q = s[it.kind] ||= [0, 0]; q[0] += it.f > .01 ? it.objs.length : 0; q[1] += it.objs.length; } s.leben = items.life.map(it => Math.round(it.n * it.k) + '/' + it.n).join(' '); return s; };
  return W;
}
