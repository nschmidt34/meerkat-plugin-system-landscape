/* Prozedurale Texturen fuer die Gebaeude Teil B (c3build_b.js): Stein, Ziegel, Dachziegel, Beton, Metall, Putz, Holz, Rasen, Fassaden mit Fenstern, Neonschilder.
   Alles wird einmal erzeugt und gecacht (SET). Jeder Satz hat map (Farbe), bump (Hoehe), rough (Rauheit) und die Roh-Canvas (cv) zum Weiterverwenden. */
import { THREE, rng, Q } from './c3kit.js';

const SET = {};
export const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function toTex(c, srgb = true, wrap = true) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = Q.aniso;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const hex = (h, k = 1) => { const c = new THREE.Color(h); return `rgb(${Math.min(255, c.r * 255 * k) | 0},${Math.min(255, c.g * 255 * k) | 0},${Math.min(255, c.b * 255 * k) | 0})`; };
const gray = v => { v = Math.max(0, Math.min(255, v)) | 0; return `rgb(${v},${v},${v})`; };

/* Kachelbares Fraktalrauschen n x n, Werte 0..1 */
export function noise(n, seed, oct = 4, base = 4) {
  const r = rng(seed), out = new Float32Array(n * n); let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const g = base << o, lat = new Float32Array(g * g); for (let i = 0; i < lat.length; i++) lat[i] = r();
    const xi = new Int32Array(n), xt = new Float32Array(n);
    for (let x = 0; x < n; x++) { const f = x / n * g, i = f | 0, t = f - i; xi[x] = i; xt[x] = t * t * (3 - 2 * t); }
    for (let y = 0; y < n; y++) {
      const f = y / n * g, y0 = f | 0, t0 = f - y0, ty = t0 * t0 * (3 - 2 * t0), y1 = ((y0 + 1) % g) * g, ya = y0 * g;
      for (let x = 0; x < n; x++) {
        const x0 = xi[x], x1 = (x0 + 1) % g, tx = xt[x];
        const a = lat[ya + x0] + (lat[ya + x1] - lat[ya + x0]) * tx, b = lat[y1 + x0] + (lat[y1 + x1] - lat[y1 + x0]) * tx;
        out[y * n + x] += (a + (b - a) * ty) * amp;
      }
    }
    tot += amp; amp *= .5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot; return out;
}
/* Rauschen auf Canvas-Pixel anwenden: rgb *= 1 + (n-.5)*amt (mul) oder rgb += (n-.5)*amt*255 (add) */
function applyNoise(c, nz, amt, add = false, tint = null) {
  const g = c.getContext('2d'), w = c.width, h = c.height, im = g.getImageData(0, 0, w, h), d = im.data, n = Math.sqrt(nz.length) | 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = (nz[((y * n / h) | 0) * n + ((x * n / w) | 0)] - .5) * amt, i = (y * w + x) * 4;
    if (add) { const a = v * 255; d[i] += a; d[i + 1] += a; d[i + 2] += a; } else { const k = 1 + v; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
  }
  g.putImageData(im, 0, 0);
}
function pack(key, cm, cb, cr, extra) {
  return SET[key] = Object.assign({ tw: cm.width, th: cm.height, map: toTex(cm), bump: toTex(cb, false), rough: toTex(cr, false), cv: { map: cm, bump: cb, rough: cr } }, extra);
}
/* Roundrect-Helfer (Chrome kennt roundRect, sonst Rechteck) */
function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }

/* Mauerwerk: Quader oder Ziegel, Reihen versetzt. o: w,h (Pixel), rows, bw (mittlere Steinbreite px), gap (Fuge px), pal (Farben), mortar, var, grain, rough, seed, round */
export function blockSet(key, o) {
  if (SET[key]) return SET[key];
  const { w = 1024, h = 1024, rows = 8, bw = 256, gap = 4, pal = ['#9aa0ab'], mortar = '#4b4e56', vr = .14, grain = .22, rough = 205, seed = 1, jit = .3, round = 2, bump = 60 } = o;
  const cm = mkCanvas(w, h), cb = mkCanvas(w, h), cr = mkCanvas(w, h), gm = cm.getContext('2d'), gb = cb.getContext('2d'), gr = cr.getContext('2d'), R = rng(seed);
  gm.fillStyle = mortar; gm.fillRect(0, 0, w, h); gb.fillStyle = '#000'; gb.fillRect(0, 0, w, h); gr.fillStyle = gray(rough + 35); gr.fillRect(0, 0, w, h);
  const rh = h / rows, nb = Math.max(1, Math.round(w / bw));
  for (let r = 0; r < rows; r++) {
    const ws = []; let s = 0; for (let i = 0; i < nb; i++) { const v = 1 + (R() - .5) * 2 * jit; ws.push(v); s += v; } ws.forEach((v, i) => ws[i] = v / s * w);
    let x = -(r % 2) * ws[0] * .5;
    for (let i = 0; i < nb; i++) {
      const bwid = ws[i], y = r * rh, col = pal[(R() * pal.length) | 0], k = 1 + (R() - .5) * 2 * vr;
      for (const xx of [x, x - w, x + w]) {
        if (xx > w || xx + bwid < 0) continue;
        gm.fillStyle = hex(col, k); rr(gm, xx + gap / 2, y + gap / 2, bwid - gap, rh - gap, round); gm.fill();
        gm.strokeStyle = 'rgba(255,255,255,.12)'; gm.lineWidth = 1.5; gm.beginPath(); gm.moveTo(xx + gap / 2 + 1, y + rh - gap / 2); gm.lineTo(xx + gap / 2 + 1, y + gap / 2 + 1); gm.lineTo(xx + bwid - gap / 2, y + gap / 2 + 1); gm.stroke();
        const bh = 150 + R() * 70; gb.fillStyle = gray(bh); rr(gb, xx + gap / 2, y + gap / 2, bwid - gap, rh - gap, round); gb.fill();
        gr.fillStyle = gray(rough + (R() - .5) * 40); rr(gr, xx + gap / 2, y + gap / 2, bwid - gap, rh - gap, round); gr.fill();
      }
      x += bwid;
    }
  }
  const nz = noise(256, seed + 11, 5, 4), nz2 = noise(256, seed + 29, 3, 16);
  applyNoise(cm, nz, grain * 1.6); applyNoise(cm, nz2, grain * .7); applyNoise(cb, nz2, bump / 255 * 2, true); applyNoise(cr, nz, .25);
  return pack(key, cm, cb, cr, { tw: w, th: h });
}

/* Dachziegel / Schindeln: ueberlappende Reihen mit runden Unterkanten */
export function tileSet(key, o) {
  if (SET[key]) return SET[key];
  const { w = 512, h = 512, rows = 10, cols = 9, pal = ['#8a3b2a'], seed = 2, rough = 190, shape = 'round' } = o;
  const cm = mkCanvas(w, h), cb = mkCanvas(w, h), cr = mkCanvas(w, h), gm = cm.getContext('2d'), gb = cb.getContext('2d'), gr = cr.getContext('2d'), R = rng(seed);
  gm.fillStyle = '#120a08'; gm.fillRect(0, 0, w, h); gb.fillStyle = '#000'; gb.fillRect(0, 0, w, h); gr.fillStyle = gray(rough); gr.fillRect(0, 0, w, h);
  const th = h / rows, tw = w / cols;
  for (let r = rows - 1; r >= 0; r--) for (let i = -1; i <= cols; i++) {
    const x = i * tw + (r % 2) * tw / 2, y = r * th, k = 1 + (R() - .5) * .3, col = hex(pal[(R() * pal.length) | 0], k);
    const path = g => { g.beginPath(); g.moveTo(x + 1, y - th * .6); g.lineTo(x + tw - 1, y - th * .6); g.lineTo(x + tw - 1, y + th * .5); if (shape === 'round') g.arc(x + tw / 2, y + th * .5, tw / 2 - 1, 0, Math.PI); else g.lineTo(x + 1, y + th * .5 + th * .5); g.lineTo(x + 1, y + th * .5); g.closePath(); };
    const grd = gm.createLinearGradient(0, y - th * .6, 0, y + th * 1.0); grd.addColorStop(0, hex(pal[0], k * .55)); grd.addColorStop(.5, col); grd.addColorStop(1, hex(pal[0], k * 1.15));
    gm.fillStyle = grd; path(gm); gm.fill(); gm.strokeStyle = 'rgba(0,0,0,.45)'; gm.lineWidth = 2; path(gm); gm.stroke();
    const gg = gb.createLinearGradient(0, y - th * .6, 0, y + th * 1.0); gg.addColorStop(0, '#303030'); gg.addColorStop(1, '#f0f0f0'); gb.fillStyle = gg; path(gb); gb.fill();
  }
  const nz = noise(256, seed + 5, 5, 4); applyNoise(cm, nz, .45); applyNoise(cb, nz, .3, true); applyNoise(cr, nz, .3);
  return pack(key, cm, cb, cr);
}

/* Betonplatten mit Fugen, Schrauben, Wasserstreifen */
export function concreteSet(key, o = {}) {
  if (SET[key]) return SET[key];
  const { w = 1024, h = 1024, base = '#8d929b', cols = 4, rows = 4, seed = 3, rough = 215, stain = .5 } = o;
  const cm = mkCanvas(w, h), cb = mkCanvas(w, h), cr = mkCanvas(w, h), gm = cm.getContext('2d'), gb = cb.getContext('2d'), gr = cr.getContext('2d'), R = rng(seed);
  gm.fillStyle = base; gm.fillRect(0, 0, w, h); gb.fillStyle = '#b0b0b0'; gb.fillRect(0, 0, w, h); gr.fillStyle = gray(rough); gr.fillRect(0, 0, w, h);
  const pw = w / cols, ph = h / rows;
  for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) {
    gm.fillStyle = `rgba(${R() < .5 ? '255,255,255' : '0,0,0'},${R() * .06})`; gm.fillRect(i * pw, r * ph, pw, ph);
    for (const [bx, by] of [[10, 10], [pw - 10, 10], [10, ph - 10], [pw - 10, ph - 10]]) { gm.fillStyle = '#50545c'; gm.beginPath(); gm.arc(i * pw + bx, r * ph + by, 3, 0, 7); gm.fill(); gb.fillStyle = '#e0e0e0'; gb.beginPath(); gb.arc(i * pw + bx, r * ph + by, 3, 0, 7); gb.fill(); }
  }
  for (let i = 0; i <= cols; i++) { gm.fillStyle = 'rgba(20,22,28,.75)'; gm.fillRect(i * pw - 2, 0, 4, h); gb.fillStyle = '#000'; gb.fillRect(i * pw - 2, 0, 4, h); }
  for (let r = 0; r <= rows; r++) { gm.fillStyle = 'rgba(20,22,28,.75)'; gm.fillRect(0, r * ph - 2, w, 4); gb.fillStyle = '#000'; gb.fillRect(0, r * ph - 2, w, 4); }
  for (let i = 0; i < 40 * stain; i++) { const x = R() * w, y = R() * h * .6, l = h * (.15 + R() * .4), gs = gm.createLinearGradient(0, y, 0, y + l); gs.addColorStop(0, 'rgba(15,18,24,.30)'); gs.addColorStop(1, 'rgba(15,18,24,0)'); gm.fillStyle = gs; gm.fillRect(x, y, 3 + R() * 10, l); }
  const nz = noise(256, seed + 1, 6, 4), nz2 = noise(256, seed + 2, 3, 32);
  applyNoise(cm, nz, .35); applyNoise(cm, nz2, .12); applyNoise(cb, nz2, .25, true); applyNoise(cr, nz, .2);
  return pack(key, cm, cb, cr);
}

/* Metall: kind 'panel' (Paneele mit Nieten, gebuerstet), 'corrug' (Wellblech senkrecht), 'brushed' (Stahl) */
export function metalSet(key, o = {}) {
  if (SET[key]) return SET[key];
  const { w = 512, h = 512, kind = 'panel', base = '#7d8696', seed = 4, cols = 4, rows = 4 } = o;
  const cm = mkCanvas(w, h), cb = mkCanvas(w, h), cr = mkCanvas(w, h), gm = cm.getContext('2d'), gb = cb.getContext('2d'), gr = cr.getContext('2d'), R = rng(seed);
  gm.fillStyle = base; gm.fillRect(0, 0, w, h); gb.fillStyle = '#909090'; gb.fillRect(0, 0, w, h); gr.fillStyle = gray(110); gr.fillRect(0, 0, w, h);
  if (kind === 'corrug') {
    const n = o.ridges || 16; for (let i = 0; i < n; i++) { const x = i * w / n, gg = gm.createLinearGradient(x, 0, x + w / n, 0); gg.addColorStop(0, 'rgba(255,255,255,.22)'); gg.addColorStop(.5, 'rgba(0,0,0,0)'); gg.addColorStop(1, 'rgba(0,0,0,.3)'); gm.fillStyle = gg; gm.fillRect(x, 0, w / n, h); const bg = gb.createLinearGradient(x, 0, x + w / n, 0); bg.addColorStop(0, '#fff'); bg.addColorStop(1, '#202020'); gb.fillStyle = bg; gb.fillRect(x, 0, w / n, h); }
  } else {
    const pw = w / cols, ph = h / rows;
    for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) {
      gm.fillStyle = `rgba(${R() < .5 ? '255,255,255' : '0,0,0'},${R() * .07})`; gm.fillRect(i * pw, r * ph, pw, ph);
      if (kind === 'panel') for (const [bx, by] of [[8, 8], [pw - 8, 8], [8, ph - 8], [pw - 8, ph - 8]]) { gm.fillStyle = 'rgba(0,0,0,.45)'; gm.beginPath(); gm.arc(i * pw + bx, r * ph + by, 2.4, 0, 7); gm.fill(); gb.fillStyle = '#fff'; gb.beginPath(); gb.arc(i * pw + bx, r * ph + by, 2.4, 0, 7); gb.fill(); }
    }
    if (kind === 'panel') { gm.fillStyle = 'rgba(0,0,0,.6)'; gb.fillStyle = '#000'; for (let i = 0; i <= cols; i++) { gm.fillRect(i * pw - 1.5, 0, 3, h); gb.fillRect(i * pw - 1.5, 0, 3, h); } for (let r = 0; r <= rows; r++) { gm.fillRect(0, r * ph - 1.5, w, 3); gb.fillRect(0, r * ph - 1.5, w, 3); } }
  }
  for (let i = 0; i < 900; i++) { gm.fillStyle = `rgba(${R() < .5 ? '255,255,255' : '0,0,0'},${R() * .05})`; gm.fillRect(R() * w, R() * h, 20 + R() * 120, 1); }
  const nz = noise(256, seed + 3, 4, 8); applyNoise(cm, nz, .18); applyNoise(cr, nz, .3);
  return pack(key, cm, cb, cr);
}

/* Putz / Anstrich: weiche Flecken */
export function plasterSet(key, o = {}) {
  if (SET[key]) return SET[key];
  const { w = 512, h = 512, base = '#d9cdb8', seed = 5, rough = 225 } = o;
  const cm = mkCanvas(w, h), cb = mkCanvas(w, h), cr = mkCanvas(w, h), gm = cm.getContext('2d'), gb = cb.getContext('2d'), gr = cr.getContext('2d');
  gm.fillStyle = base; gm.fillRect(0, 0, w, h); gb.fillStyle = '#808080'; gb.fillRect(0, 0, w, h); gr.fillStyle = gray(rough); gr.fillRect(0, 0, w, h);
  const nz = noise(256, seed, 6, 4), nz2 = noise(256, seed + 4, 3, 64); applyNoise(cm, nz, .28); applyNoise(cb, nz2, .6, true); applyNoise(cr, nz, .2);
  return pack(key, cm, cb, cr);
}

/* Holzbretter senkrecht oder waagerecht */
export function woodSet(key, o = {}) {
  if (SET[key]) return SET[key];
  const { w = 512, h = 512, base = '#7a5434', n = 8, seed = 6, horiz = false } = o;
  const cm = mkCanvas(w, h), cb = mkCanvas(w, h), cr = mkCanvas(w, h), gm = cm.getContext('2d'), gb = cb.getContext('2d'), gr = cr.getContext('2d'), R = rng(seed);
  gm.fillStyle = '#1a120a'; gm.fillRect(0, 0, w, h); gb.fillStyle = '#000'; gb.fillRect(0, 0, w, h); gr.fillStyle = gray(190); gr.fillRect(0, 0, w, h);
  const L = horiz ? h : w, bw = L / n;
  for (let i = 0; i < n; i++) {
    const k = .8 + R() * .4, x = i * bw; gm.fillStyle = hex(base, k); gb.fillStyle = gray(170 + R() * 50);
    if (horiz) { gm.fillRect(0, x + 1.5, w, bw - 3); gb.fillRect(0, x + 1.5, w, bw - 3); } else { gm.fillRect(x + 1.5, 0, bw - 3, h); gb.fillRect(x + 1.5, 0, bw - 3, h); }
    for (let j = 0; j < 26; j++) { gm.strokeStyle = `rgba(${R() < .5 ? '20,10,0' : '255,220,170'},${.05 + R() * .12})`; gm.lineWidth = 1 + R() * 1.5; gm.beginPath(); const o2 = R() * bw; if (horiz) { gm.moveTo(0, x + o2); gm.bezierCurveTo(w * .3, x + o2 + R() * 4 - 2, w * .6, x + o2 + R() * 4 - 2, w, x + o2); } else { gm.moveTo(x + o2, 0); gm.bezierCurveTo(x + o2 + R() * 4 - 2, h * .3, x + o2 + R() * 4 - 2, h * .6, x + o2, h); } gm.stroke(); }
  }
  const nz = noise(256, seed + 2, 5, 8); applyNoise(cm, nz, .25); applyNoise(cb, nz, .2, true);
  return pack(key, cm, cb, cr);
}

/* Rasen / Boden mit Variation */
export function grassSet(key, o = {}) {
  if (SET[key]) return SET[key];
  const { w = 512, h = 512, base = '#2f5d34', seed = 7 } = o;
  const cm = mkCanvas(w, h), cb = mkCanvas(w, h), cr = mkCanvas(w, h), gm = cm.getContext('2d'), gb = cb.getContext('2d'), gr = cr.getContext('2d'), R = rng(seed);
  gm.fillStyle = base; gm.fillRect(0, 0, w, h); gb.fillStyle = '#808080'; gb.fillRect(0, 0, w, h); gr.fillStyle = gray(235); gr.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { const x = R() * w, y = R() * h, l = 3 + R() * 6; gm.strokeStyle = `rgba(${R() < .5 ? '170,220,110' : '10,40,15'},${.12 + R() * .25})`; gm.lineWidth = 1; gm.beginPath(); gm.moveTo(x, y); gm.lineTo(x + R() * 4 - 2, y - l); gm.stroke(); gb.strokeStyle = `rgba(255,255,255,${.1 + R() * .2})`; gb.beginPath(); gb.moveTo(x, y); gb.lineTo(x, y - l); gb.stroke(); }
  const nz = noise(256, seed + 1, 6, 4); applyNoise(cm, nz, .5); applyNoise(cr, nz, .1);
  return pack(key, cm, cb, cr);
}

/* Wolken-Bump: weiches Fraktalrauschen (Watteeffekt) */
export function cloudBump(key = 'cloudbump') {
  if (SET[key]) return SET[key];
  const w = 512, c = mkCanvas(w, w), nz = noise(256, 99, 6, 4), g = c.getContext('2d'), im = g.createImageData(w, w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const v = nz[(y >> 1) * 256 + (x >> 1)] * 255, i = (y * w + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0); return SET[key] = { bump: toTex(c, false) };
}

/* Weicher Strahl-/Kegel-Verlauf (alpha laengs und quer) fuer Lichtkegel */
export function beamTex() {
  return SET.beam ||= (() => { const c = mkCanvas(64, 128), g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,.0)'); gr.addColorStop(.15, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 128); g.globalCompositeOperation = 'destination-in'; const gh = g.createLinearGradient(0, 0, 64, 0); gh.addColorStop(0, 'rgba(0,0,0,0)'); gh.addColorStop(.5, 'rgba(0,0,0,1)'); gh.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gh; g.fillRect(0, 0, 64, 128); return toTex(c, true, false); })();
}
/* runder weicher Punkt (Glow/Rauch) */
export function softDot() {
  return SET.dot ||= (() => { const c = mkCanvas(64, 64), g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.55)'); gr.addColorStop(.6, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return toTex(c, true, false); })();
}

/* Fenstermuster-Pfad: rechteckig oder mit Rundbogen */
function winPath(g, x, y, w, h, arch) {
  g.beginPath();
  if (arch) { const r = w / 2; g.moveTo(x, y + h); g.lineTo(x, y + r); g.arc(x + r, y + r, r, Math.PI, 0); g.lineTo(x + w, y + h); } else g.rect(x, y, w, h);
  g.closePath();
}

/* Fassade mit Fenstern: eine Wandflaeche (fw x fh Weltmasse) mit cols x rows Fenstern.
   o: wall (blockSet-Ergebnis), wallTile (Welteinheiten je Wandtextur), cols, rows, win {w,h,y0,arch,frame,mull,sill}, lit (Anteil beleuchtet), litCols (Farben),
      skip(cx,cy) (Zelle ohne Fenster), inset (Pixel Rand links/rechts/oben/unten als Wand), seed, ppu (Pixel je Welteinheit), glass (Farbe), extra(g, w, h, ppu) (Zusatzzeichnung auf Farbe),
      extraE(g, ...) (Zusatzzeichnung auf Leuchtkarte) */
export function facadeSet(key, o) {
  if (SET[key]) return SET[key];
  const { wall, wallTile = 5, fw, fh, cols, rows, lit = .5, litCols = ['#ffd9a0', '#ffe9c4', '#ffc27a', '#cfe4ff'], seed = 1, glass = '#17243a', top = 0, bottom = 0, side = 0 } = o;
  const win0 = Object.assign({ w: .5, h: .6, y0: .2, arch: false, frame: '#d7d2c6', mull: 1, sill: true, cross: true }, o.win);
  const ppu = Math.min(o.ppu || 40, 1024 / Math.max(fw, fh)), W = Math.max(64, Math.round(fw * ppu)), H = Math.max(64, Math.round(fh * ppu));
  const cm = mkCanvas(W, H), cb = mkCanvas(W, H), cr = mkCanvas(W, H), ce = mkCanvas(W, H), gm = cm.getContext('2d'), gb = cb.getContext('2d'), gr = cr.getContext('2d'), ge = ce.getContext('2d'), R = rng(seed);
  const s = ppu * wallTile / wall.tw;
  for (const [g, src] of [[gm, wall.cv.map], [gb, wall.cv.bump], [gr, wall.cv.rough]]) { g.save(); g.scale(s, s); g.fillStyle = g.createPattern(src, 'repeat'); g.fillRect(0, 0, W / s, H / s); g.restore(); }
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  const areaW = W - (side * 2) * ppu, areaH = H - (top + bottom) * ppu, cw = areaW / cols, ch = areaH / rows;
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    if (o.skip && o.skip(cx, cy)) continue;
    const win = Object.assign({}, win0, o.rowWin ? o.rowWin(cy, cx) : null), ww = cw * win.w, wh = ch * win.h, wx = side * ppu + cx * cw + (cw - ww) / 2, wy = top * ppu + cy * ch + ch * win.y0, fr = Math.max(2, ww * .09);
    // Fensterlaibung / Rahmen
    gm.fillStyle = win.frame; winPath(gm, wx - fr, wy - fr, ww + fr * 2, wh + fr * 1.4, win.arch); gm.fill();
    gb.fillStyle = '#e8e8e8'; winPath(gb, wx - fr, wy - fr, ww + fr * 2, wh + fr * 1.4, win.arch); gb.fill();
    gr.fillStyle = gray(150); winPath(gr, wx - fr, wy - fr, ww + fr * 2, wh + fr * 1.4, win.arch); gr.fill();
    // Glas
    const gg = gm.createLinearGradient(wx, wy, wx + ww * .6, wy + wh); const tn = R() * .25; gg.addColorStop(0, hex(glass, 1.6 + tn)); gg.addColorStop(.5, hex(glass, 1)); gg.addColorStop(1, hex(glass, .55));
    gm.fillStyle = gg; winPath(gm, wx, wy, ww, wh, win.arch); gm.fill();
    gm.save(); winPath(gm, wx, wy, ww, wh, win.arch); gm.clip(); gm.fillStyle = 'rgba(190,215,255,.10)'; gm.beginPath(); gm.moveTo(wx + ww * .1, wy + wh); gm.lineTo(wx + ww * .55, wy); gm.lineTo(wx + ww * .8, wy); gm.lineTo(wx + ww * .35, wy + wh); gm.fill(); gm.restore();
    gb.fillStyle = '#303030'; winPath(gb, wx, wy, ww, wh, win.arch); gb.fill(); gr.fillStyle = gray(28 + R() * 18); winPath(gr, wx, wy, ww, wh, win.arch); gr.fill();
    // Sprossen
    const mull = (g, c1) => { g.fillStyle = c1; if (win.mull) for (let m = 1; m <= win.mull; m++) g.fillRect(wx + ww * m / (win.mull + 1) - fr / 2.5, wy, fr * .8, wh); if (win.cross) g.fillRect(wx, wy + wh * .38, ww, fr * .8); };
    mull(gm, win.frame); mull(gb, '#e0e0e0'); mull(gr, gray(150));
    if (win.sill) { gm.fillStyle = '#bdb8ac'; gm.fillRect(wx - fr * 1.6, wy + wh + fr * .3, ww + fr * 3.2, fr * 1.2); gb.fillStyle = '#fff'; gb.fillRect(wx - fr * 1.6, wy + wh + fr * .3, ww + fr * 3.2, fr * 1.2); }
    // beleuchtet?
    if (R() < lit) {
      const c = litCols[(R() * litCols.length) | 0], br = .55 + R() * .45, gl = ge.createLinearGradient(wx, wy, wx, wy + wh); gl.addColorStop(0, hex(c, br * 1.1)); gl.addColorStop(1, hex(c, br * .6));
      ge.fillStyle = gl; winPath(ge, wx, wy, ww, wh, win.arch); ge.fill();
      ge.save(); winPath(ge, wx, wy, ww, wh, win.arch); ge.clip();
      const v = R(); if (v < .35) { ge.fillStyle = 'rgba(0,0,0,.45)'; ge.fillRect(wx, wy, ww * (.25 + R() * .3), wh); } else if (v < .6) { ge.fillStyle = 'rgba(0,0,0,.35)'; ge.fillRect(wx, wy + wh * .55, ww, wh * .45); ge.fillStyle = 'rgba(255,255,255,.25)'; ge.fillRect(wx + ww * .2, wy + wh * .1, ww * .6, 3); }
      ge.restore();
      ge.fillStyle = '#000'; if (win.mull) for (let m = 1; m <= win.mull; m++) ge.fillRect(wx + ww * m / (win.mull + 1) - fr / 2.5, wy, fr * .8, wh); if (win.cross) ge.fillRect(wx, wy + wh * .38, ww, fr * .8);
    } else if (R() < .12) { ge.fillStyle = 'rgba(70,110,200,.28)'; winPath(ge, wx, wy, ww, wh, win.arch); ge.fill(); }   // Fernsehflimmern
  }
  if (o.extra) o.extra(gm, W, H, ppu, gb, gr); if (o.extraE) o.extraE(ge, W, H, ppu);
  const wash = o.wash ?? .1; if (wash > 0) { ge.save(); ge.globalCompositeOperation = 'lighter'; ge.globalAlpha = wash; ge.drawImage(cm, 0, 0); ge.restore(); }      // Stadtlicht-Schimmer auf der Wand (dimmt mit den Leuchten)
  return pack(key, cm, cb, cr, { emissive: toTex(ce), W, H });
}
/* Rolltore / Lueftungsgitter / Schriftzuege ueber extra-Hooks: Hilfsfunktion fuer Gitter */
export function drawGrille(g, x, y, w, h, n = 10, col = '#1a1e28', vertical = false) {
  g.fillStyle = col; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(255,255,255,.13)';
  for (let i = 0; i < n; i++) { if (vertical) g.fillRect(x + (i + .5) * w / n, y, 1.2, h); else g.fillRect(x, y + (i + .5) * h / n, w, 1.2); }
}

/* Neonschild: Platte (dunkel) + Leuchtschrift. Rueckgabe { map, emissive, w, h } (Pixel). o: font, color, plate, sub (Unterzeile), icon(g,cx,cy,r) */
export function signSet(key, text, color, o = {}) {
  if (SET[key]) return SET[key];
  const { w = 1024, h = 256, font = '800 150px system-ui,Arial,sans-serif', plate = '#0b0f1a', border = true, sub = '', subFont = '600 46px system-ui,Arial,sans-serif', iconL = null } = o;
  const cm = mkCanvas(w, h), ce = mkCanvas(w, h), gm = cm.getContext('2d'), ge = ce.getContext('2d');
  gm.fillStyle = plate; gm.fillRect(0, 0, w, h); ge.fillStyle = '#000'; ge.fillRect(0, 0, w, h);
  const draw = (g, glowOn) => {
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = font; const tx = w / 2 + (iconL ? 70 : 0), ty = sub ? h * .42 : h / 2;
    if (glowOn) { g.shadowColor = color; g.shadowBlur = 28; g.fillStyle = color; g.fillText(text, tx, ty); g.shadowBlur = 10; g.fillText(text, tx, ty); g.shadowBlur = 0; g.fillStyle = '#fff'; g.globalAlpha = .55; g.fillText(text, tx, ty); g.globalAlpha = 1; }
    else { g.fillStyle = color; g.globalAlpha = .55; g.fillText(text, tx, ty); g.globalAlpha = 1; }
    if (sub) { g.font = subFont; g.fillStyle = glowOn ? '#fff' : color; g.globalAlpha = glowOn ? .8 : .5; g.fillText(sub, tx, h * .8); g.globalAlpha = 1; }
    if (iconL) iconL(g, 100, h / 2, h * .32, glowOn, color);
    if (border) { g.strokeStyle = color; g.lineWidth = glowOn ? 7 : 3; g.globalAlpha = glowOn ? 1 : .35; if (glowOn) { g.shadowColor = color; g.shadowBlur = 18; } rr(g, 12, 12, w - 24, h - 24, 26); g.stroke(); g.shadowBlur = 0; g.globalAlpha = 1; }
  };
  draw(gm, false); draw(ge, true);
  return SET[key] = { map: toTex(cm, true, false), emissive: toTex(ce, true, false), w, h };
}

/* Verlauf nur laengs (Alpha 1 oben -> 0 unten) fuer Lichtkegel/Strahlen als alphaMap */
export function fadeTex() {
  return SET.fade ||= (() => { const c = mkCanvas(4, 128), g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#fff'); gr.addColorStop(.5, '#555'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 4, 128); const t = toTex(c, false, false); return t; })();
}
