/* Prozedurale Texturen fuer die Gebaeude Teil A (Beton, gebuerstetes Metall, Fassaden, Neon, Platinen ...). Alles einmal erzeugt und in TEX gecacht (Schluessel a_*). */
import { THREE, rng, TEX, Q } from './c3kit.js';

/* Canvas -> Textur. srgb=false fuer Rauheits-/Hoehenkarten. */
export function ctex(w, h, draw, o = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h, c);
  const t = new THREE.CanvasTexture(c); t.colorSpace = o.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = Q.aniso;
  if (o.repeat !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}

/* kachelbares Wertrauschen (Gitter nx*ny) und Fraktalsumme */
function lat(seed, nx, ny) {
  const r = rng(seed), g = new Float32Array(nx * ny); for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    const fx = x * nx, fy = y * ny, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const x0 = ix % nx, x1 = (ix + 1) % nx, y0 = iy % ny, y1 = (iy + 1) % ny;
    const a = g[y0 * nx + x0], b = g[y0 * nx + x1], c = g[y1 * nx + x0], d = g[y1 * nx + x1];
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };
}
export function fbm(seed, oct, bx, by = bx) {
  const ns = []; for (let i = 0; i < oct; i++) ns.push(lat(seed + i * 17, bx << i, by << i));
  return (x, y) => { let s = 0, a = .5, t = 0; for (let i = 0; i < oct; i++) { s += a * ns[i](x, y); t += a; a *= .5; } return s / t; };
}
/* Graustufenkarte aus Funktion (x,y in 0..1 -> 0..255) */
function grey(N, fn, o) { return ctex(N, N, (g) => { const im = g.createImageData(N, N), d = im.data; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const v = Math.max(0, Math.min(255, fn(x / N, y / N, x, y))), i = (y * N + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; } g.putImageData(im, 0, 0); }, o); }

/* Sichtbeton: Schalungsfugen, Ankerloecher, Fleckung. Kachel = 8 Welteinheiten. */
export function concreteSet() {
  return TEX.a_conc ||= (() => {
    const N = 512, f = fbm(5, 5, 4), s = fbm(9, 3, 40), st = fbm(31, 4, 2, 8);
    const joint = (x, y) => { const a = x % 256, b = y % 256; return (a < 2 || b < 2) ? 1 : 0; };
    const hole = (x, y) => { const a = (x % 128) - 64, b = (y % 128) - 64; return (a * a + b * b < 9 && ((x / 128) | 0) % 2 === 0 && ((y / 128) | 0) % 2 === 0) ? 1 : 0; };
    const map = grey(N, (u, v, x, y) => 168 + (f(u, v) - .5) * 70 + (s(u, v) - .5) * 26 - st(u, v) * 18 - joint(x, y) * 40 - hole(x, y) * 60);
    const rough = grey(N, (u, v, x, y) => 205 + (f(u + .3, v) - .5) * 80 + (s(u, v) - .5) * 40, { srgb: false });
    const bump = grey(N, (u, v, x, y) => 128 + (f(u, v) - .5) * 100 + (s(u, v) - .5) * 70 - joint(x, y) * 90 - hole(x, y) * 90, { srgb: false });
    return { map, rough, bump };
  })();
}
/* gebuerstetes Metall: waagerechte Striche. Kachel = 6 Welteinheiten. */
export function brushedSet() {
  return TEX.a_brush ||= (() => {
    const N = 256, f = fbm(13, 3, 2, 96), g2 = fbm(77, 2, 4, 4);
    const map = grey(N, (u, v) => 190 + (f(u, v) - .5) * 60 + (g2(u, v) - .5) * 20);
    const rough = grey(N, (u, v) => 110 + (f(u + .5, v) - .5) * 120, { srgb: false });
    const bump = grey(N, (u, v) => 128 + (f(u, v) - .5) * 160, { srgb: false });
    return { map, rough, bump };
  })();
}
/* Putz/Anstrich, feiner Sand. Kachel = 6. */
export function plasterSet() {
  return TEX.a_plast ||= (() => {
    const N = 256, f = fbm(21, 4, 6), s = fbm(8, 2, 64);
    return { map: grey(N, (u, v) => 205 + (f(u, v) - .5) * 40 + (s(u, v) - .5) * 16), rough: grey(N, () => 215, { srgb: false }), bump: grey(N, (u, v) => 128 + (s(u, v) - .5) * 120 + (f(u, v) - .5) * 60, { srgb: false }) };
  })();
}
/* Asphalt/Pflaster fuer Plaetze: Steinplatten mit Fugen. Kachel = 4 (4x4 Platten). */
export function paverSet() {
  return TEX.a_pave ||= (() => {
    const N = 512, f = fbm(3, 4, 8), r = rng(4); const tone = []; for (let i = 0; i < 16; i++) tone.push((r() - .5) * 30);
    const cell = (x, y) => tone[((y / 128) | 0) * 4 + ((x / 128) | 0)];
    const fug = (x, y) => (x % 128 < 3 || y % 128 < 3) ? 1 : 0;
    return {
      map: grey(N, (u, v, x, y) => 120 + cell(x, y) + (f(u, v) - .5) * 40 - fug(x, y) * 60), rough: grey(N, (u, v, x, y) => 170 + (f(u, v) - .5) * 70 + fug(x, y) * 60, { srgb: false }),
      bump: grey(N, (u, v, x, y) => 128 + (f(u, v) - .5) * 60 - fug(x, y) * 110, { srgb: false })
    };
  })();
}
/* Riffelblech / Lochgitter fuer Daecher und Waende: Raute. Kachel = 2. */
export function gratingSet() {
  return TEX.a_grate ||= (() => {
    const N = 256; const hole = (x, y) => { const a = (x % 32) - 16, b = (y % 32) - 16; return Math.abs(a) + Math.abs(b) < 11 ? 1 : 0; };
    return { map: grey(N, (u, v, x, y) => 70 + hole(x, y) * -50 + 30 * (1 - hole(x, y))), rough: grey(N, (u, v, x, y) => 90 + hole(x, y) * 120, { srgb: false }), bump: grey(N, (u, v, x, y) => 128 - hole(x, y) * 120, { srgb: false }) };
  })();
}
/* Lueftungslamellen (waagerecht). Kachel = 2. */
export function louverSet() {
  return TEX.a_louv ||= (() => {
    const N = 256, k = 24; const fn = (y) => { const t = (y % k) / k; return t < .62 ? 150 + t * 110 : 20; };
    return { map: grey(N, (u, v, x, y) => fn(y)), rough: grey(N, () => 120, { srgb: false }), bump: grey(N, (u, v, x, y) => { const t = (y % k) / k; return t < .62 ? 128 + t * 160 : 10; }, { srgb: false }) };
  })();
}
/* Solarpaneel (Zellen, Busbars). UV 0..1 je Paneel. */
export function solarTex() {
  return TEX.a_solar ||= ctex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#16306b'); gr.addColorStop(.5, '#0d2250'); gr.addColorStop(1, '#193a80'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(190,210,255,.55)'; g.lineWidth = 1.2; for (let i = 0; i <= 6; i++) { g.beginPath(); g.moveTo(i * w / 6, 0); g.lineTo(i * w / 6, h); g.stroke(); } for (let j = 0; j <= 10; j++) { g.beginPath(); g.moveTo(0, j * h / 10); g.lineTo(w, j * h / 10); g.stroke(); }
    g.strokeStyle = 'rgba(220,230,255,.18)'; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(i * w / 6 + w / 12, 0); g.lineTo(i * w / 6 + w / 12, h); g.stroke(); }
    g.strokeStyle = '#c8d0e0'; g.lineWidth = 5; g.strokeRect(2, 2, w - 4, h - 4);
  }, { repeat: false });
}
/* Warnstreifen (gelb/schwarz). Kachel = 2. */
export function hazardTex() {
  return TEX.a_haz ||= ctex(128, 128, (g, w, h) => { g.fillStyle = '#f2c200'; g.fillRect(0, 0, w, h); g.fillStyle = '#15161a'; for (let i = -2; i < 6; i++) { g.beginPath(); g.moveTo(i * 32, h); g.lineTo(i * 32 + 16, h); g.lineTo(i * 32 + 16 + h, 0); g.lineTo(i * 32 + h, 0); g.fill(); } });
}

/* Fassadensatz: cols x rows Zellen je cell px. style: 'punched' (Lochfassade, heller Putz), 'curtain' (Glasvorhang), 'ribbon' (Fensterband).
   Rueckgabe: map (Farbe), emissiveMap (beleuchtete Fenster mit Streuung), roughnessMap, bumpMap. tint = Wandfarbe als '#rrggbb' fuer map (Material-color multipliziert zusaetzlich). */
export function facadeSet(o = {}) {
  const { cols = 8, rows = 8, cell = 128, seed = 1, lit = .55, style = 'punched', wall = '#d8dde8', accent = '#c4b5fd', ch = cell, cw = cell } = o;
  const key = 'a_fac_' + JSON.stringify([cols, rows, cell, seed, lit, style, wall, accent, ch, cw]);
  return TEX[key] ||= (() => {
    const W = cols * cw, H = rows * ch, r = rng(seed), kinds = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const q = r(); kinds.push(q > lit ? 0 : q < lit * .12 ? 4 : q < lit * .3 ? 2 : q < lit * .45 ? 3 : 1); }   // 0 aus, 1 warm, 2 kuehl-weiss, 3 Bildschirm blau/violett, 4 Jalousie
    const rr = (g, x, y, w, h, rad) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, rad) : g.rect(x, y, w, h); };
    const win = (i, j) => style === 'curtain' ? [i * cw + 3, j * ch + ch * .10, cw - 6, ch * .78] : style === 'ribbon' ? [i * cw + 0, j * ch + ch * .22, cw, ch * .5] : [i * cw + cw * .17, j * ch + ch * .16, cw * .66, ch * .64];
    const map = ctex(W, H, (g) => {
      g.fillStyle = wall; g.fillRect(0, 0, W, H);
      const nz = fbm(seed + 3, 3, 8), im = g.getImageData(0, 0, W, H);       // leichte Fleckung der Wand
      for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const v = (nz(x / W, y / H) - .5) * 34; for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const p = ((y + dy) * W + x + dx) * 4; im.data[p] += v; im.data[p + 1] += v; im.data[p + 2] += v; } }
      g.putImageData(im, 0, 0);
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const [x, y, w, h] = win(i, j);
        if (style === 'punched') { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x - 3, y - 3, w + 6, h + 6); g.fillStyle = '#9aa3b6'; g.fillRect(x - 1, y - 1, w + 2, h + 2); g.fillStyle = '#e8ecf4'; g.fillRect(x - 6, y + h, w + 12, 7); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - 6, y + h + 7, w + 12, 3); }
        const gr = g.createLinearGradient(x, y, x + w * .6, y + h); gr.addColorStop(0, '#2a3f68'); gr.addColorStop(.45, '#10192e'); gr.addColorStop(1, '#0a1020'); g.fillStyle = gr; g.fillRect(x + 2, y + 2, w - 4, h - 4);
        g.fillStyle = 'rgba(170,200,255,.16)'; g.beginPath(); g.moveTo(x + 2, y + h * .5); g.lineTo(x + w * .55, y + 2); g.lineTo(x + w * .8, y + 2); g.lineTo(x + 2, y + h * .85); g.fill();        // Spiegelstreifen
        g.fillStyle = '#7d879c'; if (style !== 'ribbon') { g.fillRect(x + w / 2 - 1.5, y + 2, 3, h - 4); } g.fillRect(x + 2, y + h * .36, w - 4, 2.5);   // Pfosten + Kämpfer
        if (style === 'curtain') { g.fillStyle = '#05070d'; g.fillRect(i * cw, j * ch + ch * .88, cw, ch * .12); g.fillStyle = '#8f99b0'; g.fillRect(i * cw, j * ch, 3, ch); }
      }
    });
    const em = ctex(W, H, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H); const rg = rng(seed + 99);
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const k = kinds[j * cols + i]; if (!k) continue; const [x, y, w, h] = win(i, j), x0 = x + 2, y0 = y + 2, w0 = w - 4, h0 = h - 4;
        const gr = g.createLinearGradient(0, y0, 0, y0 + h0);
        if (k === 1) { gr.addColorStop(0, '#ffe7b8'); gr.addColorStop(1, '#d99a4c'); } else if (k === 2) { gr.addColorStop(0, '#f4f8ff'); gr.addColorStop(1, '#a9c4e6'); } else if (k === 3) { gr.addColorStop(0, '#7a8cff'); gr.addColorStop(1, '#3a2c9c'); } else { gr.addColorStop(0, '#d9b070'); gr.addColorStop(1, '#8a6430'); }
        g.fillStyle = gr; g.fillRect(x0, y0, w0, h0);
        if (k === 4) { g.fillStyle = 'rgba(0,0,0,.55)'; for (let s = 0; s < h0; s += 5) g.fillRect(x0, y0 + s, w0, 2); }
        else { g.fillStyle = 'rgba(0,0,0,.5)'; if (rg() < .6) { const fx = x0 + rg() * w0 * .6; g.fillRect(fx, y0 + h0 * .55, w0 * .28, h0 * .45); g.fillRect(fx + w0 * .05, y0 + h0 * .35, w0 * .06, h0 * .2); } if (rg() < .3) g.fillRect(x0, y0 + h0 * .2, w0, h0 * .06); }
        if (style !== 'ribbon') { g.fillStyle = '#000'; g.fillRect(x + w / 2 - 1.5, y + 2, 3, h - 4); } g.fillRect(x0, y + h * .36, w0, 2.5);
        if (style === 'curtain') { g.fillStyle = '#000'; g.fillRect(i * cw, j * ch + ch * .88, cw, ch * .12); }
      }
    });
    const rough = ctex(W, H, (g) => { g.fillStyle = '#d6d6d6'; g.fillRect(0, 0, W, H); g.fillStyle = '#2a2a2a'; for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const [x, y, w, h] = win(i, j); g.fillRect(x + 2, y + 2, w - 4, h - 4); } }, { srgb: false });
    const bump = ctex(W, H, (g) => { g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, W, H); for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const [x, y, w, h] = win(i, j); g.fillStyle = '#e2e2e2'; if (style === 'punched') g.fillRect(x - 4, y - 4, w + 8, h + 8); g.fillStyle = '#505050'; g.fillRect(x + 2, y + 2, w - 4, h - 4); g.fillStyle = '#a0a0a0'; if (style !== 'ribbon') g.fillRect(x + w / 2 - 1.5, y + 2, 3, h - 4); } }, { srgb: false });
    return { map, em, rough, bump, W, H };
  })();
}

/* Schaufenster/Lobby: warmer Innenraum mit Deckenlampen, Empfangstresen, Pflanzen, Pfosten davor. cols = Felder. */
export function lobbyTex(cols = 6, seed = 4) {
  return TEX['a_lobby' + cols + seed] ||= (() => {
    const cw = 128, ch = 160, W = cols * cw, H = ch, r = rng(seed);
    const map = ctex(W, H, (g) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#16213a'); gr.addColorStop(1, '#0a0f1c'); g.fillStyle = gr; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(160,190,255,.10)'; g.beginPath(); g.moveTo(0, H * .8); g.lineTo(W * .35, 0); g.lineTo(W * .5, 0); g.lineTo(W * .1, H); g.fill(); g.fillStyle = '#69738a'; for (let i = 0; i <= cols; i++) g.fillRect(i * cw - 3, 0, 6, H); g.fillRect(0, 0, W, 6); g.fillRect(0, H * .18, W, 3); g.fillRect(0, H - 8, W, 8); }, { repeat: false });
    const em = ctex(W, H, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      for (let i = 0; i < cols; i++) {
        const x = i * cw + 6, w = cw - 12, k = r(); const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#fff0cc'); gr.addColorStop(.5, '#f0b866'); gr.addColorStop(1, '#a8672e'); g.fillStyle = gr; g.fillRect(x, H * .22, w, H * .7);
        g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(x + w / 2, H * .25, 5, 0, 7); g.fill();                          // Downlight
        g.fillStyle = 'rgba(40,20,0,.65)'; if (k < .45) { g.fillRect(x + 10, H * .6, w - 20, H * .32); g.fillStyle = 'rgba(255,230,180,.55)'; g.fillRect(x + 10, H * .6, w - 20, 4); }   // Tresen
        else if (k < .75) { g.fillRect(x + w * .35, H * .48, w * .3, H * .44); g.fillStyle = 'rgba(60,200,120,.5)'; g.beginPath(); g.arc(x + w / 2, H * .42, w * .22, 0, 7); g.fill(); }        // Pflanze
        else { g.fillRect(x + 8, H * .5, 16, H * .42); g.fillRect(x + w - 24, H * .5, 16, H * .42); }
      }
      g.fillStyle = '#000'; for (let i = 0; i <= cols; i++) g.fillRect(i * cw - 3, 0, 6, H); g.fillRect(0, 0, W, 6); g.fillRect(0, H * .18, W, 3); g.fillRect(0, H - 8, W, 8);
    }, { repeat: false });
    return { map, em };
  })();
}

/* Neon-Schriftzug: Zeilen { t, color } mit Leuchthof. Rueckgabe Textur (sRGB, schwarz = aus). */
export function neonTex(lines, w = 1024, h = 256, o = {}) {
  return ctex(w, h, (g) => {
    g.fillStyle = o.bg || '#000'; g.fillRect(0, 0, w, h); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const n = lines.length; lines.forEach((l, i) => {
      const px = l.px || h / n * .78, y = h / n * (i + .5); g.font = `${l.w || 700} ${px}px ${l.font || 'system-ui,sans-serif'}`;
      for (const [b, a, lw] of [[34, .35, 12], [18, .55, 8], [8, .8, 5], [0, 1, 3]]) { g.shadowColor = l.color; g.shadowBlur = b * (w / 1024); g.strokeStyle = l.color; g.globalAlpha = a; g.lineWidth = lw * (w / 1024); g.strokeText(l.t, w / 2 + (l.dx || 0), y); }
      g.shadowBlur = 0; g.globalAlpha = 1; g.fillStyle = l.core || '#fff'; g.fillText(l.t, w / 2 + (l.dx || 0), y);
    });
  }, { repeat: false });
}
/* Claude-Zeichen (Strahlenstern) in Zeichenflaeche g, Mitte cx,cy, Radius R. */
export function claudeMark(g, cx, cy, R, color = '#c4b5fd', lw = R * .16) {
  const rs = rng(42); g.save(); g.strokeStyle = color; g.lineCap = 'round'; g.lineWidth = lw;
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + .1, l = R * (i % 2 ? .72 : .98) * (.88 + rs() * .12); g.beginPath(); g.moveTo(cx + Math.cos(a) * R * .12, cy + Math.sin(a) * R * .12); g.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); g.stroke(); }
  g.restore();
}
/* senkrechter Lichtkegel-Verlauf (oben hell, unten transparent, seitlich weich) */
export function coneTex() {
  return TEX.a_cone ||= ctex(64, 128, (g, w, h) => {
    const im = g.createImageData(w, h), d = im.data; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = y / (h - 1), a = Math.pow(1 - v, 1.5) * .9; const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = a * 255; } g.putImageData(im, 0, 0);
  }, { repeat: false });
}
/* weicher Bodenfleck */
export function poolTex() {
  return TEX.a_pool ||= ctex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(.5, 'rgba(255,255,255,.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, { repeat: false });
}
