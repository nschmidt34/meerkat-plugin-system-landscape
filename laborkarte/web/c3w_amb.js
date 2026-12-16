/* Ambiente: Bodennebel, Voegel, Drohnen mit Blinklichtern. Alles in update(t, dt) bzw. im Shader, sparsam. */
import { THREE, V3, Col, clamp, lerp, rng, GB, mat4, WS, SKY, wispTex } from './c3w_kit.js';
import { bulbPoints } from './c3w_props.js';

export function buildAmbient(g, city, T) {
  const [x0, z0, x1, z1] = city.bounds, cx = T.cx, cz = T.cz, R = rng(555);
  /* ---- Bodennebel: weiche Flaechen (ein Points-Objekt), treiben langsam; viele ueber dem Fluss */
  { const n = 36, pos = new Float32Array(n * 3), meta = []; const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    for (let i = 0; i < n; i++) { const onRiver = i < 14, x = onRiver ? lerp(cx - 480, cx + 480, R()) : lerp(x0 - 90, x1 + 90, R()), z = onRiver ? T.riverZ(x) + (R() - .5) * 18 : lerp(z0 - 60, z1 + 60, R()); pos[i * 3] = x; pos[i * 3 + 1] = 3 + R() * 6; pos[i * 3 + 2] = z; meta.push({ v: .4 + R() * .9, ph: R() * 6.28, onRiver }); }
    const m = new THREE.PointsMaterial({ map: wispTex(), color: 0x8899bb, size: 75, sizeAttenuation: true, transparent: true, opacity: .2, depthWrite: false }), pts = new THREE.Points(geo, m); pts.frustumCulled = false; pts.renderOrder = 4; pts.userData.wusel = 'nebel'; g.add(pts);
    WS.upd.push((t, dt) => { const L = 1 - SKY.night; for (let i = 0; i < n; i++) { const mt = meta[i]; pos[i * 3] += mt.v * dt; if (pos[i * 3] > cx + 500) pos[i * 3] -= 1000; if (mt.onRiver) pos[i * 3 + 2] = T.riverZ(pos[i * 3]) + Math.sin(mt.ph + t * .05) * 8; } geo.attributes.position.needsUpdate = true; m.opacity = .17 * (1 - .3 * L); m.color.setRGB(lerp(.42, .95, L), lerp(.5, .96, L), lerp(.68, 1, L)); }); }

  /* ---- Voegel: ein Schwarm kreist ueber der Stadt (nur Tag/Daemmerung) */
  { const gb = new GB(), dark = [1, 1, 1];
    const body = new THREE.ConeGeometry(.1, .6, 5); body.rotateX(Math.PI / 2); gb.geo(body, new THREE.Matrix4(), dark); body.dispose();
    const wing = (s) => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, .15, s * .9, 0, -.05, 0, 0, -.2], 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2)); geo.setIndex(s > 0 ? [0, 2, 1] : [0, 1, 2]); return geo; };
    const wl = wing(-1), wr = wing(1); gb.geo(wl, new THREE.Matrix4(), dark); gb.geo(wr, new THREE.Matrix4(), dark); wl.dispose(); wr.dispose();
    const geo = gb.build(false), N = 34, mat = new THREE.MeshBasicMaterial({ color: 0x10141c, side: THREE.DoubleSide, fog: false });
    mat.onBeforeCompile = s => { s.uniforms.uT = WS.uTime; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ph = instanceMatrix[3].x * .37 + instanceMatrix[3].z * .21; transformed.y += abs(position.x) * sin(uT * 11. + ph) * .55;'); };
    mat.customProgramCacheKey = () => 'voegel';
    const mesh = new THREE.InstancedMesh(geo, mat, N); mesh.frustumCulled = false; mesh.userData.wusel = 'leben'; g.add(mesh); const birds = Array.from({ length: N }, (_, i) => ({ r: 70 + R() * 90, a: R() * 6.28, sp: (.05 + R() * .05) * (R() < .5 ? 1 : -1), y: 55 + R() * 40, ph: R() * 6.28, cx: cx + (R() - .5) * 100, cz: cz + (R() - .5) * 60, wob: R() * 3 }));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new V3(), sc = new V3(1.3, 1.3, 1.3);
    WS.upd.push((t) => { mesh.visible = SKY.night < .82; if (!mesh.visible) return; const k = 1 - SKY.night; mat.color.setRGB(lerp(.15, .02, SKY.night), lerp(.18, .025, SKY.night), lerp(.22, .035, SKY.night));
      birds.forEach((b, i) => { const a = b.a + t * b.sp, x = b.cx + Math.cos(a) * b.r, z = b.cz + Math.sin(a) * b.r * .7, y = b.y + Math.sin(t * .6 + b.ph) * 4 + Math.sin(a * 3 + b.wob) * 3; e.set(Math.sin(t * .8 + b.ph) * .12, Math.atan2(-Math.sin(a) * b.sp * b.r, Math.cos(a) * b.sp * b.r * .7), -Math.sign(b.sp) * .3, 'YXZ'); q.setFromEuler(e); m4.compose(p.set(x, y, z), q, sc); mesh.setMatrixAt(i, m4); });
      mesh.instanceMatrix.needsUpdate = true; }); }

  /* ---- Drohnen mit Blinklichtern */
  { const gb = new GB(), dk = [.12, .13, .16], N = 6;
    const bx = new THREE.BoxGeometry(.9, .28, .9); gb.geo(bx, new THREE.Matrix4(), dk); bx.dispose();
    for (const [ax, az] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const arm = new THREE.BoxGeometry(1.5, .08, .1); gb.geo(arm, mat4(ax * .6, 0, az * .6, ax * az * Math.PI / 4), dk); arm.dispose(); const rotor = new THREE.CylinderGeometry(.55, .55, .02, 14); gb.geo(rotor, mat4(ax * 1.1, .12, az * 1.1), [.3, .32, .36]); rotor.dispose(); const mot = new THREE.CylinderGeometry(.1, .1, .15, 6); gb.geo(mot, mat4(ax * 1.1, .05, az * 1.1), [.06, .06, .07]); mot.dispose(); }
    const cam = new THREE.SphereGeometry(.2, 8, 6); gb.geo(cam, mat4(0, -.25, .35), [.02, .02, .03]); cam.dispose();
    const geo = gb.build(true), mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .4 }), N); mesh.frustumCulled = false; mesh.castShadow = false; mesh.userData.wusel = 'leben'; g.add(mesh);
    const dr = Array.from({ length: N }, (_, i) => ({ ax: 60 + R() * 120, az: 40 + R() * 70, fx: .03 + R() * .04, fz: .04 + R() * .04, ph: R() * 6.28, y: 28 + R() * 30, y2: 3 + R() * 5 }));
    const lp = new Float32Array(N * 3 * 3), lc = new Float32Array(N * 3 * 3), pts = bulbPoints(lp, lc, 1.1); const pa = pts.geometry.attributes.position, ca = pts.geometry.attributes.color;
    pa.setUsage(THREE.DynamicDrawUsage); ca.setUsage(THREE.DynamicDrawUsage);
    pts.userData.wusel = 'leben'; pts.userData.wuselJe = 3; g.add(pts); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new V3(), sc = new V3(1, 1, 1), l = new V3();
    WS.upd.push(t => {
      dr.forEach((d, i) => {
        const f = (tt) => [cx + Math.sin(tt * d.fx + d.ph) * d.ax, d.y + Math.sin(tt * .3 + d.ph) * d.y2, cz + Math.sin(tt * d.fz * 1.3 + d.ph * 2) * d.az], a = f(t), b = f(t + .5), yaw = Math.atan2(b[0] - a[0], b[2] - a[2]);
        e.set(.12, yaw, Math.sin(t * 1.3 + d.ph) * .05, 'YXZ'); q.setFromEuler(e); m4.compose(p.set(a[0], a[1], a[2]), q, sc); mesh.setMatrixAt(i, m4);
        const nav = [[-1.1, 0, .7, 1, .1, .08], [1.1, 0, .7, .1, 1, .2], [0, .25, -.9, 1, 1, 1]];
        nav.forEach((n, k) => { l.set(n[0], n[1], n[2]).applyQuaternion(q); const j = (i * 3 + k) * 3; pa.array[j] = a[0] + l.x; pa.array[j + 1] = a[1] + l.y; pa.array[j + 2] = a[2] + l.z; const on = k < 2 ? (Math.floor(t * 1.6 + i * .3) % 2 ? 1 : .15) : (((t * 1.15 + i * .37) % 1) < .09 ? 2.2 : 0); ca.array[j] = n[3] * on; ca.array[j + 1] = n[4] * on; ca.array[j + 2] = n[5] * on; });
      });
      mesh.instanceMatrix.needsUpdate = true; pa.needsUpdate = true; ca.needsUpdate = true; }); }
  /* ---- Boote auf Fluss und See, mit Laternen */
  { const gb = new GB(), hull = lin3b(.55, .3, .18), N = 7;
    const prof = new THREE.Shape(); [[-2.2, .4], [-1.6, -.1], [1.6, -.1], [2.4, .5], [2.4, .65], [-2.2, .65]].forEach((p, i) => i ? prof.lineTo(p[0], p[1]) : prof.moveTo(p[0], p[1]));
    const hg = new THREE.ExtrudeGeometry(prof, { depth: 1.5, bevelEnabled: true, bevelSize: .08, bevelThickness: .1, bevelSegments: 2 }); hg.translate(0, 0, -.75); gb.geo(hg, new THREE.Matrix4(), hull); hg.dispose();
    const mast = new THREE.CylinderGeometry(.05, .06, 3.4, 6); gb.geo(mast, mat4(.3, 2.0, 0), [.7, .7, .72]); mast.dispose();
    const sail = new THREE.BufferGeometry(); sail.setAttribute('position', new THREE.Float32BufferAttribute([.3, 3.6, 0, .3, .9, 0, -1.9, .9, 0, .3, 3.6, 0, -1.9, .9, 0, .3, .9, 0], 3)); sail.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3)); sail.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(12).fill(0), 2)); gb.geo(sail, new THREE.Matrix4(), [.9, .88, .82]); sail.dispose();
    const geo = gb.build(true), mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, side: THREE.DoubleSide }), N); mesh.frustumCulled = false; mesh.castShadow = false; mesh.userData.wusel = 'leben'; g.add(mesh);
    const lk = T.lake, boats = Array.from({ length: N }, (_, i) => { const onLake = i >= 4; return { onLake, u: R(), sp: (.004 + R() * .006) * (R() < .5 ? 1 : -1), off: (R() - .5) * 8, a: R() * 6.28, r: .25 + R() * .45, ry0: R() * 6 }; });
    const lp = new Float32Array(N * 3), lc = new Float32Array(N * 3), pts = bulbPoints(lp, lc, 1.3); for (let i = 0; i < N; i++) { lc[i * 3] = 1; lc[i * 3 + 1] = .7; lc[i * 3 + 2] = .3; } pts.geometry.attributes.color.needsUpdate = true; pts.userData.wusel = 'leben'; g.add(pts);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new V3(), sc = new V3(1, 1, 1);
    WS.upd.push(t => { boats.forEach((b, i) => { let x, z, yaw;
        if (b.onLake) { const a = b.a + t * b.sp * 3; x = lk.x + Math.cos(a) * lk.rx * b.r; z = lk.z + Math.sin(a) * lk.rz * b.r; const sg = Math.sign(b.sp); yaw = Math.atan2(-(Math.cos(a) * lk.rz * sg), -Math.sin(a) * lk.rx * sg); }
        else { const xx = lerp(cx - 140, cx + 330, (b.u + t * b.sp) % 1 < 0 ? 1 + ((b.u + t * b.sp) % 1) : (b.u + t * b.sp) % 1); x = xx; z = T.riverZ(xx) + b.off * .5; const sg = Math.sign(b.sp), dz = (T.riverZ(xx + 1) - T.riverZ(xx - 1)) * .5; yaw = Math.atan2(-dz * sg, sg); }
        e.set(Math.sin(t * 1.1 + i) * .025, yaw, Math.sin(t * .9 + i * 2) * .03, 'YXZ'); q.setFromEuler(e); m4.compose(p.set(x, -.62 + Math.sin(t * 1.3 + i) * .04, z), q, sc); mesh.setMatrixAt(i, m4);
        const l = new V3(-.3, 3.8, 0).applyQuaternion(q); lp[i * 3] = x + l.x; lp[i * 3 + 1] = -.62 + l.y; lp[i * 3 + 2] = z + l.z; });
      mesh.instanceMatrix.needsUpdate = true; pts.geometry.attributes.position.needsUpdate = true; }); }
  return {};
}
const lin3b = (r, g, b) => [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
