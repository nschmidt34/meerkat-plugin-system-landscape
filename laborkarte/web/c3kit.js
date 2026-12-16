/* Gemeinsame Bausteine der 3D-Stadt: Zufall, Materialien, Texturen. Nur three.js, keine Daten der Karte. */
import * as THREE from './vendor/three.module.min.js';
export { THREE };
export const V3 = THREE.Vector3, Col = THREE.Color;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, k) => a + (b - a) * k;
export const WARM = new Col(0xffe2a8);
export const Q = { aniso: 4 };                       // Qualitaetsstufe: Texturfilterung (wird von c3fx gesetzt)
export const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export const rng = seed => { let r = seed >>> 0; return () => (r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296; };
export const mixHex = (a, b, k) => new Col(a).lerp(new Col(b), k);
export const std = (color, o) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: .62, metalness: .22 }, o));

export function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Q.aniso; return t; }
export const TEX = {};
export function winBase(lit) {
  const k = lit ? 'lit' : 'wall';
  return TEX[k] ||= (() => {
    const t = canvasTex(128, 128, (g, w, h) => {
      const r = rng(lit ? 7 : 3); g.fillStyle = lit ? '#000' : '#1b2640'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const x = i * 32 + 6, y = j * 32 + 8;
        if (lit) { if (r() < .62) { g.fillStyle = r() < .2 ? '#ffd9a0' : '#fff'; g.fillRect(x, y, 20, 15); } } else { g.fillStyle = '#0a1120'; g.fillRect(x, y, 20, 15); }
      }
    });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  })();
}
export function winTex(lit, rx, ry) { const t = winBase(lit).clone(); t.needsUpdate = true; t.repeat.set(rx, ry); return t; }
export function glowTex() {
  return TEX.glow ||= canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
}
export function textTex(text, color, px = 110, wpx = 1400) {
  return canvasTex(wpx, px * 1.5, (g, w, h) => { g.font = `700 ${px}px system-ui,sans-serif`; g.textBaseline = 'middle'; g.fillStyle = color; g.globalAlpha = .9; g.fillText(text, 10, h / 2); });
}

/* Himmel und Tageszeit (von c3fx.js laufend gesetzt, von allen Modulen nur gelesen):
   night 0..1 (1 = tiefe Nacht, 0 = heller Tag), lamp 0..1 (wie stark kuenstliche Lichter leuchten sollen: Fenster, Laternen, Neon), sun = Richtung zur Sonne/zum Mond (V3) */
export const SKY = { night: 1, lamp: 1, sun: new V3(-.5, .8, -.3).normalize(), t: 0 };
