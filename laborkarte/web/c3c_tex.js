/* Bauteile: Canvas-Texturen (Putz, Backstein, Container-Wellblech, Holz, Schindeln, Dachbleche, Zifferblatt, Beschriftungen, Rauch) mit Hoehenkarten (bumpMap) und die gemeinsamen Materialien. */
import { THREE, Q, rng } from './c3kit.js';

function mk(S, draw, o = {}) {
  const c = document.createElement('canvas'); c.width = o.w || S; c.height = o.h || S;
  draw(c.getContext('2d'), c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = o.lin ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = Q.aniso;
  if (!o.noRepeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const gray = v => { v = Math.max(0, Math.min(255, v | 0)); return `rgb(${v},${v},${v})`; };
const tint = (v, r, g, b) => `rgb(${Math.min(255, v * r) | 0},${Math.min(255, v * g) | 0},${Math.min(255, v * b) | 0})`;

/* Jede Textur wird als { map, bump } erzeugt: draw(g, S, pass) mit pass 0 = Farbe, 1 = Hoehe (hell = hoch). Gleicher Zufall in beiden Durchgaengen. */
function pair(S, seed, draw) {
  const one = pass => mk(S, (g, w) => { draw(g, w, pass, rng(seed)); }, { lin: pass === 1 });
  return { map: one(0), bump: one(1) };
}
function speckle(g, S, r, n, a0, a1, sz, light) {
  for (let i = 0; i < n; i++) { const v = r() < .5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${a0 + r() * (a1 - a0)})`; const s = 1 + r() * sz; g.fillRect(r() * S, r() * S, s, s); }
}
function blotch(g, S, x, y, rad, rgb, a) {
  for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
    const px = x + dx, py = y + dy; if (px + rad < 0 || px - rad > S || py + rad < 0 || py - rad > S) continue;
    const gr = g.createRadialGradient(px, py, 0, px, py, rad); gr.addColorStop(0, `rgba(${rgb},${a})`); gr.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = gr; g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
}

const DRAW = {
  plaster(g, S, p, r) {
    g.fillStyle = p ? gray(128) : '#efebe2'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 70; i++) blotch(g, S, r() * S, r() * S, 20 + r() * 60, p ? '255,255,255' : (r() < .5 ? '120,110,95' : '255,250,240'), p ? .12 : .07);
    speckle(g, S, r, 5000, .04, .16, 2.2);
    for (let i = 0; i < 22; i++) { g.strokeStyle = p ? 'rgba(0,0,0,.08)' : 'rgba(110,100,85,.06)'; g.lineWidth = 3 + r() * 6; const y = r() * S; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(S * .3, y + r() * 20 - 10, S * .6, y + r() * 20 - 10, S, y + r() * 12 - 6); g.stroke(); }
  },
  brick(g, S, p, r) {
    const cols = 6, rows = 18, bw = S / cols, bh = S / rows;
    g.fillStyle = p ? gray(40) : '#bdb7ab'; g.fillRect(0, 0, S, S);
    for (let j = 0; j < rows; j++) for (let i = -1; i <= cols; i++) {
      const x = i * bw + (j % 2) * bw / 2, y = j * bh, v = 196 + r() * 44 - (r() < .12 ? 28 : 0);
      for (const dx of [0, -S, S]) {
        if (p) { g.fillStyle = gray(165 + r() * 50); g.fillRect(x + dx + 2, y + 2, bw - 4, bh - 4); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + dx + 2, y + 2, bw - 4, 3); }
        else { g.fillStyle = tint(v, 1, .96, .9); g.fillRect(x + dx + 2, y + 2, bw - 4, bh - 4); g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(x + dx + 2, y + bh - 6, bw - 4, 4); g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(x + dx + 2, y + 2, bw - 4, 3); }
      }
    }
    speckle(g, S, r, 3500, .05, .18, 2);
    for (let i = 0; i < 18; i++) blotch(g, S, r() * S, r() * S, 25 + r() * 50, '60,50,40', p ? 0 : .10);
  },
  container(g, S, p, r) {
    const rib = 8, pw = S / rib;
    for (let i = 0; i < S; i++) {
      const s = .5 + .5 * Math.sin((i / pw) * Math.PI * 2 - Math.PI / 2), tr = s * s * (3 - 2 * s);
      g.fillStyle = p ? gray(70 + 180 * tr) : gray(150 + 85 * tr); g.fillRect(i, 0, 1, S);
    }
    if (!p) {
      g.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < rib; i++) g.fillRect(i * pw + pw * .76, 0, 3, S);
    }
    for (let i = 0; i < 26; i++) { const x = r() * S, y = r() * S, rad = 14 + r() * 50; blotch(g, S, x, y, rad, p ? '255,255,255' : '138,70,34', p ? .28 : .34); if (!p) blotch(g, S, x + 3, y + 3, rad * .5, '90,40,20', .25); }
    for (let i = 0; i < 40; i++) { const x = r() * S, y = r() * S, L = 30 + r() * 150; const gr = g.createLinearGradient(0, y, 0, y + L); gr.addColorStop(0, p ? 'rgba(255,255,255,.14)' : 'rgba(100,48,24,.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y, 2 + r() * 3, L); }
    for (let i = 0; i < 70; i++) { g.strokeStyle = p ? 'rgba(0,0,0,.35)' : 'rgba(255,255,255,.28)'; g.lineWidth = 1; const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r() * 40 - 20, y + r() * 16 - 8); g.stroke(); }
    speckle(g, S, r, 3000, .04, .13, 2);
  },
  planks(g, S, p, r) {
    const n = 5, bw = S / n;
    for (let i = 0; i < n; i++) {
      const v = 175 + r() * 55, x = i * bw;
      g.fillStyle = p ? gray(150 + r() * 40) : tint(v, 1, .86, .68); g.fillRect(x, 0, bw, S);
      for (let k = 0; k < 34; k++) { const gx = x + 5 + r() * (bw - 10); g.strokeStyle = p ? `rgba(0,0,0,${.05 + r() * .12})` : `rgba(70,40,15,${.06 + r() * .14})`; g.lineWidth = .8 + r() * 1.6; g.beginPath(); g.moveTo(gx, 0); g.bezierCurveTo(gx + r() * 8 - 4, S * .3, gx + r() * 8 - 4, S * .6, gx + r() * 6 - 3, S); g.stroke(); }
      if (r() < .85) { const ky = r() * S, kx = x + bw * (.3 + r() * .4); for (const dy of [0, -S, S]) { g.fillStyle = p ? 'rgba(0,0,0,.35)' : 'rgba(60,30,10,.55)'; g.beginPath(); g.ellipse(kx, ky + dy, 5 + r() * 3, 10 + r() * 4, 0, 0, 7); g.fill(); g.strokeStyle = p ? 'rgba(0,0,0,.2)' : 'rgba(60,30,10,.3)'; g.lineWidth = 2; g.beginPath(); g.ellipse(kx, ky + dy, 10, 18, 0, 0, 7); g.stroke(); } }
      g.fillStyle = p ? 'rgb(8,8,8)' : 'rgba(25,14,6,.9)'; g.fillRect(x, 0, 3, S); g.fillStyle = p ? 'rgba(255,255,255,.2)' : 'rgba(255,230,190,.12)'; g.fillRect(x + 3, 0, 2, S);
    }
    speckle(g, S, r, 2500, .03, .1, 2);
  },
  clap(g, S, p, r) {
    const n = 8, bh = S / n;
    for (let i = 0; i < n; i++) {
      const y = i * bh, v = 205 + r() * 30;
      const gr = g.createLinearGradient(0, y, 0, y + bh);
      if (p) { gr.addColorStop(0, gray(70)); gr.addColorStop(.85, gray(235)); gr.addColorStop(1, gray(20)); } else { gr.addColorStop(0, tint(v * .92, 1, 1, 1)); gr.addColorStop(.8, tint(v, 1, 1, 1)); gr.addColorStop(.93, tint(v * .6, 1, 1, 1)); gr.addColorStop(1, tint(v * .35, 1, 1, 1)); }
      g.fillStyle = gr; g.fillRect(0, y, S, bh);
      for (let k = 0; k < 9; k++) { g.strokeStyle = `rgba(${p ? '0,0,0' : '60,50,40'},${.04 + r() * .08})`; g.lineWidth = 1; const yy = y + 3 + r() * (bh - 8); g.beginPath(); g.moveTo(0, yy); g.lineTo(S, yy + r() * 3 - 1.5); g.stroke(); }
    }
    speckle(g, S, r, 3000, .03, .1, 2);
  },
  shingle(g, S, p, r) {
    const rows = 8, rh = S / rows, sw = S / 8;
    g.fillStyle = p ? gray(10) : '#2a2a2a'; g.fillRect(0, 0, S, S);
    for (let j = 0; j < rows; j++) for (let i = -1; i < 9; i++) {
      const x = i * sw + (j % 2) * sw / 2, y = j * rh, v = 170 + r() * 70, hh = rh * 1.45;
      for (const dx of [0, -S, S]) for (const dy of [0, -S, S]) {
        if (y + dy > S || y + dy + hh < 0) continue;
        const gr = g.createLinearGradient(0, y + dy, 0, y + dy + hh);
        if (p) { gr.addColorStop(0, gray(90)); gr.addColorStop(.75, gray(235)); gr.addColorStop(1, gray(200)); } else { gr.addColorStop(0, tint(v * .8, 1, 1, 1)); gr.addColorStop(.7, tint(v, 1, 1, 1)); gr.addColorStop(1, tint(v * .85, 1, 1, 1)); }
        g.fillStyle = gr; g.fillRect(x + dx + 1.5, y + dy, sw - 3, hh);
        if (!p) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x + dx + 1.5, y + dy + hh - 4, sw - 3, 4); }
      }
    }
    speckle(g, S, r, 3500, .05, .15, 2);
  },
  fish(g, S, p, r) {
    const nc = 8, rw = S / nc, rows = 16, rh = S / rows;
    g.fillStyle = p ? gray(10) : '#202020'; g.fillRect(0, 0, S, S);
    for (let j = -1; j < rows + 2; j++) for (let i = -1; i <= nc; i++) {
      const cx = i * rw + (j % 2) * rw / 2 + rw / 2, cy = j * rh + rw / 2, v = 170 + r() * 70;
      for (const dx of [0, -S, S]) for (const dy of [0, -S, S]) {
        const px = cx + dx, py = cy + dy; if (py < -rw || py > S + rw || px < -rw || px > S + rw) continue;
        const gr = g.createRadialGradient(px, py - rw * .25, 1, px, py, rw * .62);
        if (p) { gr.addColorStop(0, gray(200)); gr.addColorStop(.8, gray(120)); gr.addColorStop(1, gray(60)); } else { gr.addColorStop(0, tint(v, 1, 1, 1)); gr.addColorStop(.8, tint(v * .8, 1, 1, 1)); gr.addColorStop(1, tint(v * .45, 1, 1, 1)); }
        g.fillStyle = gr; g.beginPath(); g.arc(px, py, rw / 2, 0, Math.PI * 2); g.fill();
        g.strokeStyle = p ? 'rgba(0,0,0,.5)' : 'rgba(0,0,0,.5)'; g.lineWidth = 2; g.stroke();
      }
    }
    speckle(g, S, r, 2500, .04, .12, 2);
  },
  seam(g, S, p, r) {
    const n = 8, w = S / n;
    for (let i = 0; i < n; i++) {
      const x = i * w, v = 175 + r() * 30;
      g.fillStyle = p ? gray(120) : tint(v, 1, 1.02, 1.05); g.fillRect(x, 0, w, S);
      g.fillStyle = p ? gray(250) : tint(v * 1.15, 1, 1, 1); g.fillRect(x, 0, 6, S);
      g.fillStyle = p ? gray(20) : 'rgba(0,0,0,.4)'; g.fillRect(x + 6, 0, 3, S);
      g.fillStyle = p ? gray(210) : 'rgba(255,255,255,.2)'; g.fillRect(x + w - 6, 0, 3, S);
    }
    for (let i = 0; i < 30; i++) { const x = r() * S, y = r() * S, L = 20 + r() * 120; const gr = g.createLinearGradient(0, y, 0, y + L); gr.addColorStop(0, p ? 'rgba(0,0,0,.12)' : 'rgba(120,60,30,.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x, y, 3 + r() * 6, L); }
    for (let i = 0; i < 16; i++) blotch(g, S, r() * S, r() * S, 20 + r() * 40, p ? '0,0,0' : '125,66,32', p ? .1 : .26);
    speckle(g, S, r, 3000, .03, .1, 2);
  },
};
const TEXKEYS = { plaster: 512, brick: 512, container: 512, planks: 512, clap: 512, shingle: 512, fish: 512, seam: 512 };
const _tc = {};
export function surfTex(name) { return _tc[name] ||= pair(TEXKEYS[name], name.length * 977 + 13, DRAW[name]); }

/* Beschriftungen: Atlas 4 x 4 Zellen (je 256 x 128), weisse Schrift/Zeichen auf klar; UVs per decalUV(zelle) */
export function decalTex() {
  return _tc.decal ||= mk(0, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.textAlign = 'center'; g.textBaseline = 'middle';
    const cell = (c, r) => [c * 256, r * 128];
    let [x, y] = cell(0, 0); g.fillStyle = '#fff'; g.font = '900 78px "Arial Black",Impact,system-ui,sans-serif'; g.fillText('DOCKER', x + 128, y + 66);
    [x, y] = cell(1, 0); g.font = '700 26px monospace'; g.fillText('CNTR 4821 073-9', x + 128, y + 36); g.font = '600 18px monospace'; g.fillText('MAX GROSS 30480 KG', x + 128, y + 66); g.fillText('TARE 2200 KG', x + 128, y + 90); g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(x + 30, y + 14, 196, 100);
    [x, y] = cell(2, 0); g.save(); g.beginPath(); g.rect(x + 6, y + 6, 244, 116); g.clip(); g.fillStyle = '#f2c200'; g.fillRect(x, y, 256, 128); g.fillStyle = '#16120a'; for (let i = -6; i < 14; i++) { g.beginPath(); g.moveTo(x + i * 34, y); g.lineTo(x + i * 34 + 17, y); g.lineTo(x + i * 34 - 38 + 17, y + 128); g.lineTo(x + i * 34 - 38, y + 128); g.fill(); } g.restore();
    [x, y] = cell(3, 0); g.fillStyle = '#fff'; for (let r = 0; r < 2; r++) for (let c = 0; c < 3 - r; c++) { g.fillRect(x + 64 + c * 42 + r * 21, y + 78 - r * 32, 38, 28); } g.fillRect(x + 78, y + 22, 100, 6);
    [x, y] = cell(0, 1); g.fillStyle = '#fff'; g.font = '900 70px "Arial Black",Impact,system-ui,sans-serif'; g.fillText('FUNK', x + 128, y + 64);
    [x, y] = cell(1, 1); g.font = '900 70px "Arial Black",Impact,system-ui,sans-serif'; g.fillText('PROC', x + 128, y + 64);
    [x, y] = cell(2, 1); g.fillStyle = '#f4f1e8'; g.beginPath(); g.roundRect(x + 40, y + 16, 176, 96, 14); g.fill(); g.fillStyle = '#2a2420'; g.font = '800 70px Georgia,serif'; g.fillText('12', x + 128, y + 68);
    [x, y] = cell(3, 1); g.fillStyle = '#f2c200'; g.beginPath(); g.moveTo(x + 128, y + 8); g.lineTo(x + 196, y + 120); g.lineTo(x + 60, y + 120); g.closePath(); g.fill(); g.fillStyle = '#16120a'; g.beginPath(); g.moveTo(x + 136, y + 38); g.lineTo(x + 108, y + 82); g.lineTo(x + 126, y + 82); g.lineTo(x + 118, y + 110); g.lineTo(x + 150, y + 64); g.lineTo(x + 132, y + 64); g.closePath(); g.fill();
    [x, y] = cell(0, 2); g.fillStyle = '#fff'; g.font = '800 44px system-ui,sans-serif'; g.fillText('TIMER', x + 128, y + 64);
    [x, y] = cell(1, 2); g.fillStyle = '#fff'; g.font = '800 40px system-ui,sans-serif'; g.fillText('BEREIT', x + 128, y + 64);
    [x, y] = cell(2, 2); g.fillStyle = '#fff'; g.font = '700 30px monospace'; g.fillText('UNIT 07', x + 128, y + 64);
    [x, y] = cell(3, 2); g.fillStyle = '#fff'; g.fillRect(x + 20, y + 52, 216, 24); g.fillRect(x + 100, y + 8, 24, 112);   // Kreuz fuer Funk
  }, { w: 1024, h: 512, noRepeat: true });
}
export const decalUV = (c, r, tight = 0) => { const u0 = c / 4 + tight, u1 = (c + 1) / 4 - tight, v1 = 1 - r / 4 - tight * 2, v0 = 1 - (r + 1) / 4 + tight * 2; return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]; };
// bei 1024x512 sind die Zellen 256x128: v-Teilung ist 1/4 (r = 0..3)

export function faceTex() {
  return _tc.face ||= mk(512, (g, S) => {
    g.fillStyle = '#f3eddc'; g.fillRect(0, 0, S, S);
    const gr = g.createRadialGradient(S / 2, S / 2, S * .1, S / 2, S / 2, S * .5); gr.addColorStop(0, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(140,110,70,.25)'); g.fillStyle = gr; g.fillRect(0, 0, S, S);
    g.strokeStyle = '#2a2018'; g.lineWidth = 9; g.beginPath(); g.arc(S / 2, S / 2, S * .46, 0, 7); g.stroke(); g.lineWidth = 3; g.beginPath(); g.arc(S / 2, S / 2, S * .33, 0, 7); g.stroke();
    for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2, big = i % 5 === 0, r0 = S * (big ? .38 : .41), r1 = S * .45; g.lineWidth = big ? 6 : 2.5; g.beginPath(); g.moveTo(S / 2 + Math.sin(a) * r0, S / 2 - Math.cos(a) * r0); g.lineTo(S / 2 + Math.sin(a) * r1, S / 2 - Math.cos(a) * r1); g.stroke(); }
    g.fillStyle = '#2a2018'; g.font = '700 62px Georgia,"Times New Roman",serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const rom = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, rr = S * .27; g.save(); g.translate(S / 2 + Math.sin(a) * rr, S / 2 - Math.cos(a) * rr); g.font = (rom[i].length > 2 ? '700 40px' : '700 54px') + ' Georgia,serif'; g.fillText(rom[i], 0, 3); g.restore(); }
  }, { noRepeat: true });
}
export function smokeTex() {
  return _tc.smoke ||= (() => {
    const map = mk(0, (g, w, h) => {
      g.clearRect(0, 0, w, h); const r = rng(5);
      for (let i = 0; i < 16; i++) { const x = w * (.3 + r() * .4), y = r() * h, rad = 16 + r() * 22; for (const dy of [-h, 0, h]) { const gr = g.createRadialGradient(x, y + dy, 0, x, y + dy, rad); gr.addColorStop(0, 'rgba(255,255,255,.85)'); gr.addColorStop(.6, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - rad, y + dy - rad, rad * 2, rad * 2); } }
    }, { w: 128, h: 256 });
    const env = mk(0, (g, w, h) => {
      for (let y = 0; y < h; y++) { const k = y / h, a = Math.pow(k, .7) * 1, wid = .12 + .38 * (1 - k); for (let x = 0; x < w; x += 2) { const d = Math.abs(x / w - .5) / wid, v = Math.max(0, 1 - d * d) * a; g.fillStyle = gray(255 * v); g.fillRect(x, y, 2, 1); } }
    }, { w: 128, h: 256, lin: true, noRepeat: true });
    return { map, env };
  })();
}

/* Materialien: Wand/Dach je Typ und Farbe, Rest gemeinsam */
export const SHARED = {};
const WALLTEX = { docker: 'container', timer: 'brick', systemd: 'plaster', process: 'planks', other: 'clap' };
const ROOFTEX = { docker: 'seam', timer: 'shingle', systemd: 'shingle', process: 'fish', other: 'seam' };
const _mc = {};
export function bodyMats(type, col) {
  const k = type + col.getHexString();
  if (_mc[k]) return _mc[k];
  const w = surfTex(WALLTEX[type]), r = surfTex(ROOFTEX[type]);
  const wallC = col.clone().lerp(new THREE.Color(0xecf0fa), type === 'docker' ? .2 : .5), roofC = type === 'docker' ? wallC.clone().multiplyScalar(.95) : col.clone().multiplyScalar(type === 'timer' ? .5 : .62).lerp(new THREE.Color(0x303848), .25);
  const wall = new THREE.MeshStandardMaterial({ color: wallC, map: w.map, bumpMap: w.bump, bumpScale: type === 'docker' ? 3 : 2, roughness: type === 'docker' ? .55 : .86, metalness: type === 'docker' ? .55 : .03, vertexColors: true });
  const roof = new THREE.MeshStandardMaterial({ color: roofC, map: r.map, bumpMap: r.bump, bumpScale: 2.5, roughness: type === 'other' || type === 'docker' ? .5 : .78, metalness: type === 'other' || type === 'docker' ? .55 : .05, vertexColors: true });
  return _mc[k] = [wall, roof, shared('trim'), shared('decal'), shared('glow')];
}
function shared(n) {
  return SHARED[n] ||= n === 'trim' ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .66, metalness: .22 })
    : n === 'decal' ? new THREE.MeshStandardMaterial({ map: decalTex(), vertexColors: true, transparent: true, alphaTest: .35, roughness: .6, metalness: .1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    : n === 'glow' ? new THREE.MeshStandardMaterial({ color: 0x1c2638, emissive: 0xffbe72, emissiveIntensity: 2, roughness: .2, metalness: .35 })
    : null;
}
const _ec = {};
export function edgeMat(col) {      // leuchtende Einfassung je Gruppenfarbe
  const k = col.getHexString();
  return _ec[k] ||= new THREE.MeshStandardMaterial({ color: 0x050810, emissive: col.clone(), emissiveIntensity: .9, roughness: .5, metalness: .2 });
}
export function allEdgeMats() { return Object.values(_ec); }
