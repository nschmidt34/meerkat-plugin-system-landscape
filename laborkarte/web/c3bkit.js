/* Hilfsfunktionen zum Bauen der Gebaeude (Kontext ctx, Kisten, Zylinder, Leuchtmaterial, Fassade, Daecher). Von c3build_*.js und c3comp.js genutzt. */
import { THREE, V3, Col, clamp, lerp, WARM, hash, rng, mixHex, std, canvasTex, TEX, winBase, winTex, glowTex, textTex } from './c3kit.js';

export function newCtx(n) { return { n, col: new Col(n.color || '#6b7a99'), g: new THREE.Group(), lights: [], anims: [], w: 12, d: 12, h: 10 }; }
export function addMesh(ctx, geo, mat, x, y, z, cast = true) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; ctx.g.add(m); return m; }
export const box = (ctx, w, h, d, x, y, z, mat, cast) => addMesh(ctx, new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z, cast);
export const cyl = (ctx, rt, rb, h, x, y, z, mat, seg = 28) => addMesh(ctx, new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y + h / 2, z);
export const sph = (ctx, r, x, y, z, mat, seg = 20) => addMesh(ctx, new THREE.SphereGeometry(r, seg, seg * .7), mat, x, y, z);
export function glow(ctx, color, k = 1.4) { const m = new THREE.MeshStandardMaterial({ color: 0x050810, emissive: color, emissiveIntensity: k, roughness: .9 }); ctx.lights.push({ m, base: k }); return m; }
export function facade(ctx, w, h, d, tint = .45) {
  const wall = new Col(0xffffff).lerp(ctx.col, tint).multiplyScalar(.92), em = ctx.col.clone().lerp(WARM, .55);
  const side = (rx, ry) => { const m = new THREE.MeshStandardMaterial({ color: wall, map: winTex(false, rx, ry), emissive: em, emissiveMap: winTex(true, rx, ry), emissiveIntensity: 1, roughness: .7, metalness: .15 }); ctx.lights.push({ m, base: 1 }); return m; };
  const rx = Math.max(1, Math.round(d / 4)), rz = Math.max(1, Math.round(w / 4)), ry = Math.max(1, Math.round(h / 4));
  const roof = std(ctx.col.clone().multiplyScalar(.45), { roughness: .85 });
  return [side(rx, ry), side(rx, ry), roof, roof, side(rz, ry), side(rz, ry)];
}
export function block(ctx, w, h, d, x = 0, y = 0, z = 0, tint) { return addMesh(ctx, new THREE.BoxGeometry(w, h, d), facade(ctx, w, h, d, tint), x, y + h / 2, z); }
export function pyramidRoof(ctx, w, d, h, x, y, z, mat) { const m = addMesh(ctx, new THREE.CylinderGeometry(0, 1, h, 4, 1), mat, x, y + h / 2, z); m.rotation.y = Math.PI / 4; m.scale.set(w / 1.414, 1, d / 1.414); return m; }
export function gableRoof(ctx, w, d, h, x, y, z, mat) {      // Satteldach: Giebel zeigt nach vorn (+z), First laeuft in z-Richtung
  const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, h); sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false }); geo.translate(0, 0, -d / 2);
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; ctx.g.add(m); return m;
}
export function ringOf(ctx, r, tube, x, y, z, mat) { const m = addMesh(ctx, new THREE.TorusGeometry(r, tube, 8, 48), mat, x, y, z); m.rotation.x = Math.PI / 2; return m; }
export function fan(ctx, r, x, y, z, mat, faceZ = true) {
  const g = new THREE.Group(); g.position.set(x, y, z); ctx.g.add(g);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, .4, 24), std(0x0b1020)); disc.rotation.x = Math.PI / 2; g.add(disc);
  const rotor = new THREE.Group(); rotor.position.z = .3; g.add(rotor);
  for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(r * .85, r * .28, .15), mat); b.position.set(Math.cos(i * 1.2566) * r * .45, Math.sin(i * 1.2566) * r * .45, 0); b.rotation.z = i * 1.2566 + .3; rotor.add(b); }
  if (!faceZ) g.rotation.x = -Math.PI / 2;
  return rotor;
}
