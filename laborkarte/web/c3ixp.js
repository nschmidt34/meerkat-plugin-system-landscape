/* Laborkarte 3D – der Internet-Knoten ("ixp": true) als Autobahnkreuz (Raumstation, Scheibe "Internet"). In der Mitte das Zeichen ueber der Vermittlungshalle, darum
   zwei Autobahnringe und eine Hochbahn. Die Bewegung bedeutet etwas:
     Fahrzeuge      Datenverkehr: je mehr gemeldet ist (Auftraege, Sicherungen, Netzrate der Rechner), desto mehr und schneller;
                    Knoten weg = alles steht, Lichter rot. Auf den Speichen zu den Diensten faehrt nichts Erfundenes, nur echte Auftraege (c3highway.js).
     Zuege          dasselbe auf der Hochbahn
     Pakete         kreisen mit dem Datenverkehr schneller um die Halle
   Den innersten Ring und die Strassen zu den Knoten zeichnet c3highway.js. Alles Stehende hier wandert in die beiden Sammelnetze der
   Station (kein eigener Zeichenaufruf); was faehrt, sind wenige InstancedMeshes.
   Wuselfaktor: weniger Fahrzeuge, Zuege und Pakete; "aus" haelt city3d ohnehin die Zeit an. */
import * as THREE from './vendor/three.module.min.js';
import { clamp, rng, glowTex } from './c3kit.js';

const Col = THREE.Color, TAU = Math.PI * 2, RAD = Math.PI / 180;
const DECK = .45;
const H1 = [.50, .55, .63], H2 = [.25, .29, .37], H3 = [.075, .09, .13], H4 = [.135, .16, .22];
const WIN = [2.3, 1.75, .95], COOL = [.75, 1.55, 2.5], AKZENT = [.1, .55, 1], WHITE = [1.7, 1.8, 2.1];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const polar = (a, r) => [Math.sin(a) * r, Math.cos(a) * r];
const ab = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

const BAHN_R = 76, BAHN_Y = 9;                       // Hochbahn: innen vor dem Tor des Servers, hoch ueber den Fahrbahnen
const WAGEN = 4, WAGEN_L = 8.6, ZUEGE = 3, ZG = 1.25;                                    // ZG: Groesse der Zuege
/* Hoehe des Ganzen: im Rundblick (1536x864, Kamera nah und flach wie im Heimlabor) bleiben Zeichen und Knopf unter der oberen Leiste */
const DACH = 11.4, ZEICHEN = 30, FUSS = 13.85, TURM_Y = DACH + FUSS, TURM_H = 40, PAKET_Y = 12;   // FUSS: Zeichenmitte ueber seiner Unterkante
/* Fahrbahnen (Halbmesser um die Mitte). Der innerste Ring (14 Spuren bis 52) kommt aus c3highway.js; dazwischen liegt der Schriftzug bei 55. */
const SPUR = 1.5, Y_A = .52, Y_M = .565;
const R2 = 65;                                        // zweiter Ring (6 Spuren)
const ASPHALT = [.028, .034, .05], MITTE = [.012, .03, .03], RAND = [.34, .46, .72], STRICH = [.22, .27, .38], WEISS = [.8, .84, .92], LEITPL = [1.5, 1.05, .25];

/* ------------------------------------------------------------------ was gerade gemeldet ist (nichts Eigenes wird gemessen) */
let stand = null, standAt = -1e9, standIds = '';
function lage(ids, ixp) {
  const now = performance.now(), key = ixp + '|' + ids.size;
  if (now - standAt < 500 && key === standIds) return stand;
  standAt = now; standIds = key;
  const s = typeof S !== 'undefined' ? S : { nodes: {}, jobs: {} };
  const online = !['down', 'off'].includes(((s.nodes || {})[ixp] || {}).state);
  const auftraege = Object.values(s.jobs || {}).filter(j => j.state === 'run' && (j.targets || []).some(t => ids.has(t))).length;
  const sicherungen = typeof uebertragungen === 'function' ? uebertragungen().length : 0;
  let netz = 0; for (const n of Object.values(s.nodes || {})) { const m = n.metrics || {}; netz += (m.rx || 0) + (m.tx || 0); }   // Byte je Sekunde
  const last = online ? clamp(auftraege / 5 + sicherungen * .3 + clamp((Math.log10(netz + 1) - 5) / 2.3, 0, 1) * .6, 0, 1) : 0;
  return stand = { online, auftraege, sicherungen, netz, last };
}
const wusel = () => { const w = typeof window !== 'undefined' && window.lk3d && window.lk3d.city && window.lk3d.city.wusel; return w ? clamp(w.level, 0, 3) : 0; };

/* bewegte Teile: nicht zusammenfassen, nicht wegschneiden */
function flotte(geo, mat, n, g) {
  const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.userData.noBatch = true; g.add(m); return m;
}
const still = o => { o.userData.noBatch = true; return o; };

/* ------------------------------------------------------------------ die Halle mit dem Zeichen: ersetzt das Modul des Internet-Knotens */
export function turm({ H, G, ctx, logo3d, ids, ixp }) {
  /* Sockel in zwei Stufen, flach und ohne Leuchtringe: in der Mitte soll es ruhig sein */
  H.cyl(22.5, 24.5, 2, 0, 1, 0, H2, 48); G.band(23.75, 1, 100, WIN, .8, .6, 0, 0, .35, 2);
  H.cyl(18, 20, 2, 0, 3, 0, H4, 48); G.band(19.15, 3, 72, COOL, .9, .8, 0, 0, .25, 3);
  /* Vermittlungshalle mit zwei Fensterreihen und Krone */
  H.cyl(13.5, 13.5, 5, 0, 6.5, 0, H1, 32);
  for (let j = 0; j < 2; j++) G.band(13.55, 5.4 + j * 2.3, 46, j ? COOL : WIN, 1.1, 1.1, 0, 0, .2, j + 4);
  H.cyl(15.2, 15.2, .8, 0, 9.4, 0, H2, 40);
  H.cyl(8, 5, 1.6, 0, 10.6, 0, H1, 24);
  /* sechs Anschlussmasten, je eine Bruecke zur Halle */
  for (let i = 0; i < 6; i++) {
    const a = i * TAU / 6 + TAU / 12, [x, z] = polar(a, 19.6);
    H.cyl(.5, 1, 8, x, 6, z, H1, 8); G.sph(.8, x, 10.4, z, mul(AKZENT, 2.8), 10);
    const [mx, mz] = polar(a, 17.3);
    H.box(.9, .5, 4.6, mx, 9, mz, H2, a); G.box(.3, .25, 4.6, mx, 9.4, mz, mul(COOL, 1.2), a);
  }
  /* die zwei Bahnen der Datenpakete um das Zeichen (unsichtbar: nur die Pakete selbst) */
  const bahnen = [{ R: 22, tilt: .2, dreh: .4 }, { R: 24.5, tilt: -.19, dreh: 2.1 }];

  const l = logo3d({ logo: ctx.n.logo, icon: ctx.n.icon || 'globe', size: ZEICHEN, side: 0x8a93a8, thick: .06, motion: (o, s, cam) => {
    const e = o.matrixWorld.elements, c = cam.matrixWorld.elements, dx = c[12] - e[12], dz = c[14] - e[14];
    o.rotation.order = 'YXZ'; o.rotation.y = Math.atan2(dx, dz) + Math.sin(s * .6) * .2; o.rotation.x = -.5 * Math.atan2(c[13] - e[13], Math.hypot(dx, dz)); } });
  for (const teil of l.children[0].children) teil.position.y += FUSS;       // es steht mit der Unterkante auf dem Dach und neigt sich um diese
  l.position.y = DACH; ctx.g.add(l);
  const soft = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false };
  const schein = still(new THREE.Sprite(new THREE.SpriteMaterial({ ...soft, map: glowTex(), color: 0x3aa0ff, opacity: .2 })));
  schein.position.y = TURM_Y; schein.scale.setScalar(46); ctx.g.add(schein);

  const N = 32, paket = flotte(new THREE.OctahedronGeometry(1.15), new THREE.MeshBasicMaterial(), N, ctx.g), o = new THREE.Object3D(), c = new Col();
  for (let i = 0; i < N; i++) paket.setColorAt(i, c.setRGB(...(i % 4 === 3 ? mul(AKZENT, 3) : i % 2 ? COOL : WHITE)));
  let w = 0;
  ctx.anims.push((t, dt) => {
    const z = lage(ids, ixp), lv = wusel(), n = [N, N / 2, 0, 0][lv];
    w += dt * (z.online ? .16 + z.last * .9 : 0);
    paket.count = z.online ? n : 0;
    for (let i = 0; i < n; i++) {
      const b = bahnen[i % 2], a = i / n * TAU * 2 + (i % 2 ? -w : w);
      o.position.set(Math.sin(a) * b.R, 0, Math.cos(a) * b.R).applyEuler(new THREE.Euler(b.tilt, b.dreh, 0, 'YXZ')); o.position.y += PAKET_Y;
      o.rotation.set(a, a * 1.7, 0); o.scale.setScalar(.8 + z.last * .7); o.updateMatrix(); paket.setMatrixAt(i, o.matrix);
    }
    paket.instanceMatrix.needsUpdate = true;
    schein.material.opacity = z.online ? .17 + z.last * .12 : .06;
  });
  return { w: 44, d: 44, h: TURM_H };
}

/* ------------------------------------------------------------------ die Scheibe um die Halle */
/* Fahrbahnen malen: Streifen zwischen zwei Linienzuegen [[x,z],…], je Farbe gesammelt und am Ende als ein Teil ins Sammelnetz gelegt */
function maler(G) {
  const toepfe = new Map();
  const band = (a, b, col, y) => {
    let t = toepfe.get(col); if (!t) toepfe.set(col, t = []);
    const tri = (p, q, r) => {                                  // immer so herum, dass die Flaeche nach oben zeigt
      const hoch = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]);
      for (const v of hoch < 0 ? [p, r, q] : [p, q, r]) t.push(v[0], y, v[1]);
    };
    for (let i = 1; i < a.length; i++) { tri(a[i - 1], b[i - 1], a[i]); tri(b[i - 1], b[i], a[i]); }
  };
  const fertig = () => {
    for (const [col, t] of toepfe) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(t, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(t.map((_, i) => i % 3 === 1 ? 1 : 0), 3));
      G.add(g, col);
    }
  };
  return { band, fertig };
}
/* Linienzug, seitlich um off versetzt */
const neben = (pts, off) => pts.map((p, i) => {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [p[0] - (b[1] - a[1]) / l * off, p[1] + (b[0] - a[0]) / l * off];
});
const linie = (m, pts, off, half, col, y = Y_M) => m.band(neben(pts, off - half), neben(pts, off + half), col, y);
function striche(m, pts, off, col = STRICH) { const p = neben(pts, off); for (let i = 0; i + 1 < p.length; i += 2) linie(m, [p[i], p[i + 1]], 0, .09, col); }
const bogen = (a0, a1, r, schritt = .03) => { const n = Math.max(2, Math.ceil((a1 - a0) / schritt)); return Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return polar(a, typeof r === 'function' ? r(a) : r); }); };

/* Die Fahrbahnen ausserhalb des innersten Rings. Liefert die Spuren, auf denen Fahrzeuge fahren, und wo die Hochbahn keine Pfeiler haben darf */
function strassen(H, G, s, L, tore) {
  const m = maler(G), spuren = [];
  const spur = (pts, rang, o) => spuren.push({ pts, rang, ...o });
  const eigene = s.nodes.filter(id => !L[id].mid);
  const winkel = eigene.map(id => ((L[id].a % TAU) + TAU) % TAU).sort((a, b) => a - b);

  /* zweiter Ring: sechs Spuren, Mittelstreifen mit Leitplanke */
  const voll = r => bogen(0, TAU, r);
  m.band(voll(R2 - 6.6), voll(R2 + 6.6), ASPHALT, Y_A);
  for (const d of [-1, 1]) { linie(m, voll(R2), d * 4.8, .2, WEISS); linie(m, voll(R2), d * 6.4, .12, RAND); linie(m, voll(R2), d * .32, .09, WEISS); }
  linie(m, voll(R2), 0, .1, LEITPL, Y_M + .02);
  for (const o of [-3, -1.5, 1.5, 3]) striche(m, voll(R2), o);
  for (let j = 0; j < 6; j++) { const aussen = j > 2, p = voll(R2 + (j - 2.5) * SPUR); spur(aussen ? p : p.reverse(), aussen ? j - 3 : 2 - j, { zu: true }); }

  m.fertig();
  /* wo die Hochbahn (Halbmesser 76) von einer Fahrbahn gekreuzt wird, steht kein Pfeiler */
  const pfeiler = a => winkel.every(w => ab(a, w) > 5 * RAD) && tore.every(w => ab(a, w) > 6.5 * RAD);
  return { spuren, pfeiler };
}

/* ein gedrehtes Profil [Radius, Hoehe] von Winkel a0 bis a1 */
const profil = (P, pts, a0, a1, col, seg) => {
  const g = new THREE.LatheGeometry(pts.map(q => new THREE.Vector2(q[0], q[1])), seg || Math.max(3, Math.ceil((a1 - a0) / .06)), a0, a1 - a0); g.computeVertexNormals(); return P.add(g, col);
};

/* Hochbahn: frei sind die Winkel, unter denen keine Fahrbahn kreuzt; dort steht ein Pfeiler */
function hochbahn(H, G, frei) {
  const R = BAHN_R, Y = BAHN_Y;
  profil(H, [[R - 3.1, Y], [R + 3.1, Y], [R + 3.1, Y + .9], [R - 3.1, Y + .9], [R - 3.1, Y]], 0, TAU, H2, 144);
  for (const d of [-1.15, 1.15]) H.tor(R + d, .26, 0, Y + 1.15, 0, H1, Math.PI / 2, 0, 0, 160);
  for (let i = 0; i < 150; i++) { const a = i / 150 * TAU, [x, z] = polar(a, R); H.box(.9, .16, 4, x, Y + .98, z, H3, a + Math.PI / 2); }
  /* Pfeiler etwa alle 20 Grad, neben die Fahrbahnen gerueckt; findet sich kein Platz, traegt die Bahn dort frei */
  for (let i = 0; i < 18; i++) {
    const soll = (i * 20 + 4) * RAD, a = [0, 2, -2, 4, -4, 6, -6, 8, -8].map(d => soll + d * RAD).find(frei);
    if (a === undefined) continue;
    const [x, z] = polar(a, R);
    H.box(1.7, Y - DECK, 1.7, x, (Y + DECK) / 2, z, H1, a); H.box(6.6, .8, 2.2, x, Y - .3, z, H2, a + Math.PI / 2); H.box(3, .7, 3, x, DECK + .2, z, H3, a);
    G.sph(.42, x + Math.sin(a) * 3.3, Y - .4, z + Math.cos(a) * 3.3, WIN, 8);
  }
}

/* Zuege auf der Hochbahn */
function zuege(g, T) {
  const { Parts } = T, K = new Parts(), F = new Parts();
  K.box(2.8, 2.3, WAGEN_L - 1.2, 0, 1.45, 0, [.72, .75, .82]); K.box(2.3, .5, WAGEN_L - 1.8, 0, 2.8, 0, [.30, .33, .42]); K.box(2.2, .6, WAGEN_L - .8, 0, .25, 0, [.10, .11, .15]);
  for (const e of [-1, 1]) K.cyl(1.15, 1.4, 2.8, 0, 1.45, e * (WAGEN_L / 2 - .6), [.72, .75, .82], 12, 0, 0, Math.PI / 2);
  for (const sx of [-1.43, 1.43]) { F.box(.1, .7, WAGEN_L - 2, sx, 1.95, 0, WIN); F.box(.1, .28, WAGEN_L - 1.3, sx, .95, 0, mul(AKZENT, 2.2)); }
  for (const e of [-1, 1]) F.box(1.5, .35, .14, 0, 1.2, e * (WAGEN_L / 2 + .74), WHITE);
  const n = ZUEGE * WAGEN, rumpf = flotte(K.geometry(), T.hullMat(), n, g), licht = flotte(F.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true }), n, g);
  const o = new THREE.Object3D(), pos = Array.from({ length: ZUEGE }, (_, i) => i * TAU / ZUEGE - .1);
  return (dt, z, lv) => {
    const zahl = !z.online ? 1 : Math.min([3, 2, 1, 1][lv], 1 + Math.floor(z.last * 2.99));
    const v = z.online ? 7 + z.last * 24 : 0;
    rumpf.count = licht.count = zahl * WAGEN;
    for (let i = 0; i < ZUEGE; i++) {
      pos[i] = (pos[i] + dt * v / BAHN_R) % TAU;
      for (let k = 0; k < WAGEN; k++) {
        const a = pos[i] - (k - (WAGEN - 1) / 2) * WAGEN_L * ZG / BAHN_R, [x, zz] = polar(a, BAHN_R);
        o.position.set(x, BAHN_Y + 1.3, zz); o.rotation.set(0, a + Math.PI / 2, 0); o.scale.setScalar(ZG); o.updateMatrix(); rumpf.setMatrixAt(i * WAGEN + k, o.matrix); licht.setMatrixAt(i * WAGEN + k, o.matrix);
      }
    }
    rumpf.instanceMatrix.needsUpdate = licht.instanceMatrix.needsUpdate = true;
    if (z.online) licht.material.color.setScalar(.55 + z.last * .65); else licht.material.color.setRGB(.45, .04, .04);
  };
}

/* Fahrzeuge auf allen Spuren: ein InstancedMesh. Jede Spur wird einmal gleichmaessig abgetastet, je Bild wird nur noch nachgeschlagen */
const TAKT = 2;                                        // Abstand der Stuetzpunkte
function abtasten({ pts, zu }) {
  if (zu && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) > .1) pts = pts.concat([pts[0]]);
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1], n = Math.max(1, Math.ceil(len / TAKT)), v = new Float32Array((n + 1) * 4); let j = 1;
  for (let i = 0; i <= n; i++) {
    const d = i * len / n; while (j < pts.length - 1 && cum[j] < d) j++;
    const a = pts[j - 1], b = pts[j], l = (cum[j] - cum[j - 1]) || 1, f = clamp((d - cum[j - 1]) / l, 0, 1);
    v.set([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, (b[0] - a[0]) / l, (b[1] - a[1]) / l], i * 4);
  }
  return { v, n, len };
}
function fahrzeug() {
  const g = new THREE.BoxGeometry(1, .65, 2.5).toNonIndexed(), pos = g.getAttribute('position'), nor = g.getAttribute('normal'), col = [];
  for (let i = 0; i < pos.count; i++) col.push(...(nor.getZ(i) > .5 ? [2.6, 2.5, 2.1] : nor.getZ(i) < -.5 ? [2.6, .12, .08] : nor.getY(i) > .5 ? [.55, .68, .95] : [.22, .28, .42]));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g;
}
function verkehr(g, spuren) {
  const q = rng(41), autos = [];
  for (const sp of spuren) {
    const weg = { ...abtasten(sp), zu: sp.zu, tempo: .8 + sp.rang * .14 };          // je Spur ein Tempo: niemand faehrt durch den Vordermann
    const n = Math.max(1, Math.round(weg.len / 30)), start = q();
    for (let i = 0; i < n; i++) autos.push({ weg, d: (i + start + (q() - .5) * .5) * weg.len / n, lkw: q() < .13, farbe: q(), los: q() });
  }
  autos.sort((a, b) => a.los - b.los);                                             // weniger Verkehr = gleichmaessig ueberall weniger
  const N = autos.length, m = flotte(fahrzeug(), new THREE.MeshBasicMaterial({ vertexColors: true }), N, g), c = new Col(), M = m.instanceMatrix.array;
  autos.forEach((a, i) => m.setColorAt(i, c.setRGB(...(a.lkw ? [1.5, .9, .35] : a.farbe < .2 ? [.75, .9, 1.25] : a.farbe < .3 ? [1.25, 1, .8] : [1, 1, 1]))));
  let weg = 0;
  return (dt, z, lv) => {
    weg += dt * (z.online ? 9 + z.last * 26 : 0);
    const n = Math.round(N * (z.online ? .4 + .6 * z.last : .4) * [1, .6, .3, .3][lv]);
    m.count = n;
    for (let i = 0; i < n; i++) {
      const a = autos[i], w = a.weg, d = (a.d + weg * w.tempo) % w.len, f = d / w.len * w.n, k = Math.min(w.n - 1, f | 0), t = f - k, v = w.v, o = k * 4;
      const sichtbar = w.zu ? 1 : clamp(Math.min(d, w.len - d) / 6, 0, 1);       // an offenen Enden ein- und ausblenden
      const sx = (a.lkw ? 1.15 : 1) * sichtbar, sy = (a.lkw ? 1.7 : 1) * sichtbar, sz = (a.lkw ? 2 : 1) * sichtbar, si = v[o + 2], co = v[o + 3], e = i * 16;
      M[e] = co * sx; M[e + 1] = 0; M[e + 2] = -si * sx; M[e + 3] = 0;
      M[e + 4] = 0; M[e + 5] = sy; M[e + 6] = 0; M[e + 7] = 0;
      M[e + 8] = si * sz; M[e + 9] = 0; M[e + 10] = co * sz; M[e + 11] = 0;
      M[e + 12] = v[o] + (v[o + 4] - v[o]) * t; M[e + 13] = Y_M + .4 + (a.lkw ? .25 : 0); M[e + 14] = v[o + 1] + (v[o + 5] - v[o + 1]) * t; M[e + 15] = 1;
    }
    m.instanceMatrix.needsUpdate = true;
    if (z.online) m.material.color.setScalar(.75 + z.last * .45); else m.material.color.setRGB(.4, .08, .08);
  };
}

/* H, G: die Sammelteile der Station (schon auf ihre Mitte gesetzt); tore: Winkel der Bruecken zu anderen Stationen */
export function umland({ H, G, g, s, L, tore, upd, ...T }) {
  const ixp = s.nodes.find(id => L[id].ixp), ids = new Set(s.nodes);
  const gruppe = new THREE.Group(); gruppe.name = 'ixp'; gruppe.position.set(s.cx, 0, s.cz); gruppe.userData.teil = 'plattform:' + s.id; g.add(gruppe);
  const netz = strassen(H, G, s, L, tore);
  hochbahn(H, G, netz.pfeiler);
  const bahn = zuege(gruppe, T), autos = verkehr(gruppe, netz.spuren);
  const tick = (t, dt) => {
    const z = lage(ids, ixp), lv = wusel();
    bahn(dt, z, lv); autos(dt, z, lv);
  };
  tick(0, 0); upd.push(tick);
}
