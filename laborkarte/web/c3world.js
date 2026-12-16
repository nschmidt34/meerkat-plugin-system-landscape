/* Umgebung der 3D-Stadt: Boden, Stadtviertel, Strassen, Laternen, Landschaft. Gebaeude stehen in c3build.js, Licht/Himmel/Nachbearbeitung in c3fx.js.
   Schnittstelle zu city3d.js (bitte beibehalten):
     buildGround(g)              -> { update(t, dt) } | null        Boden, Horizont, Hintergrund
     buildZone(g, zone)          -> void                            zone = { x, zz, w, d, col (THREE.Color), label (Text), id }
     buildRoad(g, pts, info)     -> THREE.MeshBasicMaterial[]       pts = [[x,z],...] Mittellinie; info = { placed: [[x,z,r],...] Bauplaetze zum Auslassen }
                                                                    Rueckgabe: Materialien, deren .color city3d.js bei Datenverkehr aufleuchten laesst
     buildExtras(g, city)        -> { update(t, dt) } | null        am Ende: Baeume, Kleinteile, Ambiente (city.zones, city.nodes, city.bounds, city.roads sind gefuellt) */
import { WS } from './c3w_kit.js';
import { roadRegister, buildNetwork, planNetwork } from './c3w_roads.js';
import { terrainSystem, horizonSystem } from './c3w_terrain.js';
import { Occ, buildZones } from './c3w_zones.js';
import { registerObstacles, decorate, forest } from './c3w_scene.js';
import { buildAmbient } from './c3w_amb.js';
import { THREE, V3, Col, clamp, lerp, hash, rng, mixHex, std, canvasTex, glowTex, textTex } from './c3kit.js';

const rrect = (x, y, w, h, r) => { const s = new THREE.Shape(); s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s; };
function rrectPath(x, y, w, h, r) { const p = new THREE.Path(); p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r); p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h); p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r); p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y); return p; }

export function buildGround(g) {
  WS.reset();
  return { update(t, dt) { WS.uTime.value = t; WS.upd.forEach(f => f(t, dt)); } };
}

export function buildZone(g, z) { WS.zoneInfo.set(z.x + '|' + z.zz, z); }

export function buildRoad(g, pts, info) { return roadRegister(g, pts, info); }

/* unbebaute Flaechen innerhalb der Stadtgrenzen als eigene Gruenflaechen */
function fillZones(city) {
  const zs = city.zones, [x0, z0, x1, z1] = city.bounds, X = [...new Set([x0, x1, ...zs.flatMap(z => [z.x, z.x + z.w])])].sort((a, b) => a - b), Z = [...new Set([z0, z1, ...zs.flatMap(z => [z.zz, z.zz + z.d])])].sort((a, b) => a - b);
  const cov = (i, j) => { const cx = (X[i] + X[i + 1]) / 2, cz = (Z[j] + Z[j + 1]) / 2; return zs.some(z => cx > z.x - 1.6 && cx < z.x + z.w + 1.6 && cz > z.zz - 1.6 && cz < z.zz + z.d + 1.6); };
  const used = X.slice(1).map(() => Z.slice(1).map(() => false)), out = [];
  for (let j = 0; j < Z.length - 1; j++) for (let i = 0; i < X.length - 1; i++) {
    if (used[i][j] || cov(i, j)) continue; let i2 = i; while (i2 + 1 < X.length - 1 && !used[i2 + 1][j] && !cov(i2 + 1, j)) i2++;
    let j2 = j; outer: while (j2 + 1 < Z.length - 1) { for (let k = i; k <= i2; k++) if (used[k][j2 + 1] || cov(k, j2 + 1)) break outer; j2++; }
    for (let a = i; a <= i2; a++) for (let b = j; b <= j2; b++) used[a][b] = true;
    const x = X[i] + 1.5, zz = Z[j] + 1.5, w = X[i2 + 1] - X[i] - 3, d = Z[j2 + 1] - Z[j] - 3;
    if (w >= 26 && d >= 18) { const id = 'fill' + out.length; WS.zoneInfo.set(x + '|' + zz, { label: '' }); out.push({ z: { id, label: '' }, x, zz, w, d, col: new THREE.Color(0x8fb4d8), kind: out.length % 2 ? 'garden' : 'park' }); }
  }
  return out;
}

export function buildExtras(g, city) {
  const plan = planNetwork(city), T = terrainSystem(g, city), hz = horizonSystem(g, city, T);
  const occ = new Occ(city.bounds, 1); registerObstacles(occ, city, plan);
  const zones = city.zones.concat(fillZones(city)), zl = buildZones(g, zones, plan, occ), dec = decorate(g, city, plan, occ, zl, T);
  const net = buildNetwork(g, city, plan, dec.extraLamps), after = dec.afterNet(net), fo = forest(g, city, T), amb = buildAmbient(g, city, T);
  WS.upd.push((t, dt) => net.update(t, dt));
  if (typeof window !== 'undefined') window.__c3w = WS;
  WS.stats = { terrain: T.tris, horizon: hz.tris, forest: fo.tris, decor: dec.tris, net: net.tris, after };
  return null;
}
