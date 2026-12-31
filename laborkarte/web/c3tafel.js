/* Laborkarte 3D – feste Schilder (Raumstation). Die Namen der Geraete stehen wie die dreieckigen Namensschilder auf Schreibtischen auf der
   Grundplatte: zwei schraege Seiten mit demselben Namen, die eine von aussen zu lesen, die andere von der Mitte aus; im Bogen um die Mitte,
   auf jeder Platte im selben Abstand, gleich gross und mit demselben Abstand neben der Leitung nach draussen. Die Namen der Bauteile ragen
   vom aeusseren Rand ihrer Plattform waagerecht in den Weltraum, im rechten Winkel zum Rand. Alle stehen fest in der Welt, drehen nicht mit
   der Kamera, werden von allem davor verdeckt und sind wie das Teil selbst anklickbar. */
import * as THREE from './vendor/three.module.min.js';

const H = 112, FONT = '600 68px system-ui, "Segoe UI", sans-serif', PAD = 30, DOT = 30, TEILE = 48;
const PUNKT = { on: '#34d399', warn: '#fbbf24', down: '#f87171', off: '#64748b', unknown: '#94a3b8', an: '#ff2d2d', alt: '#9f2a2a', aus: '#4a2b2e', unbekannt: '#d98a10' };
const ALARM = { warn: ['#33270a', '#fbbf24'], down: ['#3d0d12', '#f87171'] };
const NEIGUNG = 62 * Math.PI / 180;                       // Aufsteller: Winkel seiner beiden Seiten zum Boden
const SEITE = (TEILE + 1) * 2;                            // Ecken je Seite

/* Aufsteller: zwei Streifen (aussen, innen), dazu die beiden Dreiecke an den Enden; die zeigen auf eine leere Stelle der Schriftflaeche */
function aufsteller() {
  const g = new THREE.BufferGeometry(), idx = [], n = SEITE * 2 + 6;
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  for (const s of [0, SEITE]) for (let i = 0; i < TEILE; i++) { const a = s + i, b = s + TEILE + 1 + i; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  for (const s of [SEITE * 2, SEITE * 2 + 3]) idx.push(s, s + 1, s + 2, s, s + 2, s + 1);        // von beiden Seiten zu sehen
  g.setIndex(idx);
  return g;
}

const LUFT = 5;                                               // so viel Abstand haelt ein Bogen zu einer Leitung

export function createTafel({ hoch, breit, ragt = false, pick, teil }) {
  const cv = document.createElement('canvas'), tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, fog: false });
  mat.depthWrite = !ragt;                                    // der Aufsteller ist ein Koerper: er verdeckt, was hinter ihm liegt
  mat.addEventListener('dispose', () => tex.dispose());
  const geo = ragt ? new THREE.PlaneGeometry(1, 1) : aufsteller(), m = new THREE.Mesh(geo, mat);
  m.rotation.order = 'YXZ'; m.userData.noBatch = true; m.userData.teil = teil; m.userData.pick = pick;
  m.userData.punkt = new THREE.Vector3();                    // Mitte der Schrift in der Welt (Sichtweite, Fuehrung)
  m.raycast = (rc, hits) => { if (m.visible) THREE.Mesh.prototype.raycast.call(m, rc, hits); };
  let key = '', breite = hoch * 4, dick = hoch, ort = null;

  const setze = () => {
    if (!ort) return;
    if (ragt) {                                               // gerade, vom Rand nach draussen
      const { x, y, z, w } = ort, sx = Math.sin(w), sz = Math.cos(w);
      const k = ort.rundum ? 1 : Math.abs(sx) > .15 ? Math.sign(sx) : -Math.sign(sz) || 1;       // rundum: alle vom Rand nach draussen; sonst in der Grundansicht nie auf dem Kopf
      m.position.set(x + sx * breite / 2, y, z + sz * breite / 2); m.scale.set(breite, dick, 1);
      m.rotation.set(-Math.PI / 2, Math.atan2(-sz * k, sx * k), 0);
      m.userData.punkt.copy(m.position);
      return;
    }
    /* Aufsteller: First auf dem Halbmesser r, die Fuesse der beiden Seiten davor und dahinter */
    const { x, y, z, w, r, seit } = ort;
    let mitte = w + (seit === null ? 0 : Math.sign(seit) * (Math.abs(seit) + breite / 2) / r);
    const um = a => Math.atan2(Math.sin(a), Math.cos(a)), halb = (breite / 2 + LUFT) / r;
    for (const f of ort.frei || []) { const d = um(mitte - f); if (Math.abs(d) < halb) mitte += (Math.sign(um(w - f)) || 1) * halb - d; }      // neben die Leitung, zum Geraet hin
    const p = geo.attributes.position, uv = geo.attributes.uv;
    const tief = dick * Math.cos(NEIGUNG), auf = dick * Math.sin(NEIGUNG), boden = -.4;        // Fuss knapp ueber dem Deck
    const setzeEcke = (i, a, rr, h) => p.setXYZ(i, Math.sin(a) * rr, h, Math.cos(a) * rr);
    for (const [s, blick] of [[0, 1], [SEITE, -1]]) for (let i = 0; i <= TEILE; i++) {       // blick = 1: von aussen zu lesen, -1: von der Mitte aus
      const u = i / TEILE, a = mitte + blick * (u - .5) * breite / r;
      setzeEcke(s + i, a, r, boden + auf); uv.setXY(s + i, u, 1);                              // First
      setzeEcke(s + TEILE + 1 + i, a, r + blick * tief, boden); uv.setXY(s + TEILE + 1 + i, u, 0);
    }
    const leer = 14 / (cv.width || 1);
    for (const [s, k] of [[SEITE * 2, -.5], [SEITE * 2 + 3, .5]]) {
      const a = mitte + k * breite / r;
      setzeEcke(s, a, r, boden + auf); setzeEcke(s + 1, a, r + tief, boden); setzeEcke(s + 2, a, r - tief, boden);
      for (let i = 0; i < 3; i++) uv.setXY(s + i, leer, .5);
    }
    p.needsUpdate = uv.needsUpdate = true; geo.computeBoundingBox(); geo.computeBoundingSphere();
    m.position.set(x, y, z);
    m.userData.punkt.set(x + Math.sin(mitte) * r, y + boden + auf / 2, z + Math.cos(mitte) * r);
  };
  m.userData.set = (text, zustand, hell) => {
    const t = text + '|' + zustand + '|' + !!hell; if (t === key) return false; key = t;
    let g = cv.getContext('2d'); g.font = FONT;
    const links = zustand === 'ohne' ? PAD : PAD + DOT + 16;            // 'ohne': kein Zustandspunkt
    const w = Math.ceil(g.measureText(text).width) + links + PAD;
    if (cv.width !== w || cv.height !== H) { cv.width = w; cv.height = H; tex.dispose(); g = cv.getContext('2d'); }
    const alarm = ALARM[zustand];
    g.clearRect(0, 0, w, H);
    g.fillStyle = alarm ? alarm[0] : hell ? '#16294d' : ragt ? 'rgba(11,20,36,.86)' : '#0b1424';
    g.lineWidth = alarm || hell ? 6 : 3; g.strokeStyle = alarm ? alarm[1] : hell ? '#8ab4ff' : '#3a5380';
    g.beginPath(); if (ragt) g.roundRect(3, 3, w - 6, H - 6, 30); else g.rect(0, 0, w, H);
    g.fill(); if (!ragt) { g.beginPath(); g.rect(3, 3, w - 6, H - 6); } g.stroke();
    if (zustand !== 'ohne') { g.fillStyle = PUNKT[zustand] || PUNKT.unknown; g.beginPath(); g.arc(PAD + DOT / 2, H / 2, DOT / 2, 0, Math.PI * 2); g.fill(); }
    g.font = FONT; g.textBaseline = 'middle'; g.fillStyle = '#e8f0ff'; g.fillText(text, links, H / 2 + 3);
    tex.needsUpdate = true;
    dick = Math.min(hoch, breit * H / w); breite = dick * w / H;          // alle gleich hoch; nur uebergrosse Namen werden kleiner
    setze();
    return true;
  };
  /* ragt: {x, y, z} = Ansatz am Rand, w = Richtung nach draussen. Sonst: {x, y, z} = Mittelpunkt des Bogens, r = sein Halbmesser,
     w = Richtung vom Mittelpunkt aus, seit = Abstand entlang des Bogens neben dieser Richtung (negativ: auf der anderen Seite; null: mittig darauf) */
  m.userData.stelle = o => { ort = o; setze(); };
  m.userData.weiche = frei => { if (ort) { ort = { ...ort, frei }; setze(); } };              // frei: Richtungen (wie w), in denen eine Leitung den Bogen quert
  m.userData.gegen = () => { if (ort && ort.seit) { ort = { ...ort, seit: Math.abs(ort.seit) }; setze(); } };     // auf die andere Seite der Leitung (c3kino.js)
  return m;
}
