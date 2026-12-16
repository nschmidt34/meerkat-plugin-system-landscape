/* Gebaeude Teil B: Wolke, Cloud-Server, Festplatte, Postfach, Git, Funken (Anthropic), Leuchtturm (Pulse), Haus (zweiter Standort), Standard. Siehe c3bkit.js. */
import { THREE, V3, Col, clamp, lerp, WARM, hash, rng, mixHex, std, canvasTex, TEX, winBase, winTex, glowTex, textTex } from './c3kit.js';
import { BUILD_B2 } from './c3b_b.js';
import { BUILD_C } from './c3b_c.js';
import { BUILD_A2 } from './c3b_a.js';
import { newCtx, addMesh, box, cyl, sph, glow, facade, block, pyramidRoof, gableRoof, ringOf, fan } from './c3bkit.js';

const OLD_B = {
  cloud(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7), wm = std(0xfff3dc, { roughness: .8, metalness: 0, emissive: 0x6b4a10, emissiveIntensity: .5 });
    cyl(ctx, 1.3, 1.8, 8, 0, 0, 0, std(0x2a3550));
    const g = new THREE.Group(); g.position.y = 12.5; ctx.g.add(g);
    for (const [x, y, z, r] of [[0, 0, 0, 3.6], [-3.6, -.8, .4, 2.7], [3.8, -.7, -.3, 2.9], [-1.4, 1.6, 1, 2.4], [1.7, 1.4, -1, 2.6]]) { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), wm); s.position.set(x, y, z); s.castShadow = true; g.add(s); }
    const arch = addMesh(ctx, new THREE.TorusGeometry(4.6, .4, 8, 32, Math.PI), trim, 0, .5, 7, false); arch.rotation.y = 0;
    ctx.anims.push((t) => { g.position.y = 12.5 + Math.sin(t * .9) * .6; });
    ctx.w = 12; ctx.d = 12; ctx.h = 18;
  },
  cloudserver(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.8);
    block(ctx, 34, 8, 16, 0, 0, 0, .4); block(ctx, 26, 7, 12, -2, 8, 0, .4); box(ctx, 34.6, .5, 16.6, 0, 8, 0, trim, false); box(ctx, 26.6, .5, 12.6, -2, 15, 0, trim, false);
    const rot = [-9, -2, 5].map(x => { box(ctx, 5, 1.2, 5, x, 15.5, 0, std(0x2a3550)); return fan(ctx, 2, x, 16.9, 0, glow(ctx, c, 1.1), false); });
    const r = rng(23); for (let i = 0; i < 14; i++) box(ctx, 1.6, .5, .15, -14 + i * 2.1, 2 + (i % 2) * 2.4, 8.1, glow(ctx, r() < .25 ? 0xfbbf24 : c, 1.6), false);
    ctx.anims.push((t, dt, rt) => rot.forEach(f => f.rotation.z += dt * (rt.level > .5 ? 5 : 0)));
    ctx.w = 34; ctx.d = 16; ctx.h = 18;
  },
  disk(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7), bm = std(0x2a3550);
    box(ctx, 18, 3, 9, 0, 0, 2, bm); block(ctx, 16, 2, 7, 0, 3, 2, .3);
    for (const x of [-5.5, 0, 5.5]) { cyl(ctx, 2.6, 2.6, 11, x, 0, -3, std(c.clone().multiplyScalar(.6))); ringOf(ctx, 2.65, .22, x, 8, -3, trim); ringOf(ctx, 2.65, .22, x, 3, -3, trim); sph(ctx, 2.6, x, 11, -3, std(c.clone().multiplyScalar(.5))); }
    ctx.w = 18; ctx.d = 14; ctx.h = 14;
  },
  mail(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.7), roof = std(c.clone().multiplyScalar(.55), { roughness: .8 });
    block(ctx, 14, 6, 9, 0, 0, 0, .4); gableRoof(ctx, 14.6, 9.6, 3.6, 0, 6, 0, roof); box(ctx, 14.6, .35, 9.6, 0, 6, 0, trim, false);
    const bx = box(ctx, 2, 3, 1.6, 8.6, 0, 3, std(0xdc2626)); const top = cyl(ctx, .8, .8, 1.6, 8.6, 3, 3, std(0xdc2626), 16); top.rotation.x = Math.PI / 2; top.position.y = 3;
    const env = addMesh(ctx, new THREE.BoxGeometry(2.6, .25, 1.8), glow(ctx, 0xffffff, 1.3), 0, 12, 0, false);
    ctx.anims.push((t) => { env.position.y = 11 + Math.sin(t * 1.5) * .6; env.rotation.y = t * .7; });
    ctx.w = 14; ctx.d = 9; ctx.h = 13;
  },
  git(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.1), stone = std(0xd9e2f2, { roughness: .8, metalness: 0, emissive: 0x1a2133, emissiveIntensity: .6 });
    box(ctx, 18, 1.1, 11, 0, 0, 0, stone); box(ctx, 16, 1.1, 9.4, 0, 1.1, 0, stone); block(ctx, 13, 7, 8, 0, 2.2, -.5, .12);
    for (let i = 0; i < 6; i++) cyl(ctx, .6, .6, 7.2, -6 + i * 2.4, 2.2, 4.1, stone, 12);
    box(ctx, 15, .8, 9, 0, 9.2, 0, stone); gableRoof(ctx, 15, 9, 3, 0, 10, 0, stone); box(ctx, 15, .3, .3, 0, 9.2, 4.7, trim, false);
    ctx.w = 18; ctx.d = 11; ctx.h = 14;
  },
  spark(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.8);
    cyl(ctx, 7, 7.6, 7, 0, 0, 0, std(0x2a3550)); ringOf(ctx, 7.1, .25, 0, 6.6, 0, trim);
    const dome = addMesh(ctx, new THREE.SphereGeometry(6.4, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), std(c.clone().multiplyScalar(.5), { emissive: c, emissiveIntensity: .55, roughness: .3 }), 0, 7, 0);
    ctx.lights.push({ m: dome.material, base: .55 });
    const gem = addMesh(ctx, new THREE.OctahedronGeometry(2.2), glow(ctx, c, 2.4), 0, 19, 0); const ring = ringOf(ctx, 3.8, .1, 0, 19, 0, glow(ctx, 0xffd7bf, 1.5));
    const beam = addMesh(ctx, new THREE.CylinderGeometry(.12, .12, 9, 8), glow(ctx, c, 1.6), 0, 13.2, 0, false);
    ctx.anims.push((t, dt) => { gem.rotation.y += dt * 1.3; gem.position.y = 19 + Math.sin(t * 1.4) * .6; ring.rotation.z += dt * .8; ring.rotation.x = Math.PI / 2 + Math.sin(t) * .4; });
    ctx.w = 15; ctx.d = 15; ctx.h = 23;
  },
  pulse(ctx) {
    const c = ctx.col, trim = glow(ctx, c, 1.8), stripe = [std(0xf3f4f6), std(c.clone().multiplyScalar(.7))];
    for (let i = 0; i < 4; i++) cyl(ctx, 3 - i * .35 - .35, 3 - i * .35, 4.6, 0, i * 4.6, 0, stripe[i % 2]);
    ringOf(ctx, 2.2, .25, 0, 18.6, 0, trim);
    const lamp = cyl(ctx, 1.5, 1.5, 2.2, 0, 18.8, 0, glow(ctx, c, 2.4), 16); cyl(ctx, 0, 2.2, 1.8, 0, 21, 0, std(0x2a3550));
    const beamM = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const beam = new THREE.Group(); beam.position.y = 19.9; ctx.g.add(beam);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(4, 22, 24, 1, true), beamM); cone.rotation.z = -Math.PI / 2; cone.position.x = 11; beam.add(cone);
    ctx.anims.push((t, dt, rt) => { beam.rotation.y += dt * 1.1; beam.visible = rt.level > .3; });
    ctx.w = 7; ctx.d = 7; ctx.h = 24;
  },
  house(ctx) {                                           // Rechner am zweiten Standort: kleines Haus
    const c = ctx.col, trim = glow(ctx, c, 1.7), roof = std(c.clone().multiplyScalar(.5), { roughness: .8 });
    block(ctx, 11, 5.5, 8, 0, 0, 0, .4); gableRoof(ctx, 11.6, 8.6, 3.4, 0, 5.5, 0, roof); box(ctx, 11.6, .3, 8.6, 0, 5.5, 0, trim, false);
    box(ctx, 2.2, 3.4, .25, 0, 0, 4.1, glow(ctx, 0xffd9a0, 1), false);
    cyl(ctx, .15, .25, 5, 4, 8, -1.5, std(0x8a9bb8)); sph(ctx, .5, 4, 13.2, -1.5, glow(ctx, 0x34d399, 2));
    ctx.w = 11; ctx.d = 8; ctx.h = 13;
  },
  generic(ctx) {
    const trim = glow(ctx, ctx.col, 1.7); block(ctx, 12, 9, 10, 0, 0, 0, .4); box(ctx, 12.5, .5, 10.5, 0, 9, 0, trim, false); ctx.w = 12; ctx.d = 10; ctx.h = 10;
  },
};

/* Hi-Res-Modelle (c3b_*.js) ueberschreiben die einfachen Vorgaenger (OLD_B, Rueckfall) */
export const BUILD_B = Object.assign({}, OLD_B, BUILD_B2, BUILD_C, BUILD_A2);
