/* Laborkarte 3D – alles vorab, hinter einer kurzen Ladeanzeige. Sonst uebersetzt der Grafiktreiber jeden Shader und laedt jede Geometrie und Textur
   erst, wenn sie zum ersten Mal ins Bild kommt, und der erste Kameraflug ruckelt. city3d.js (warm) ruft die Schritte auf. */

export const nextFrame = () => new Promise(r => { let done = false; const go = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(go); setTimeout(go, 200); });   // verdeckter Tab: dort kommt kein Bild
/* auf p warten, aber nie haengen bleiben: nach ms (oder bei einem Fehler) geht es ohne weiter */
export const atMost = (p, ms) => Promise.race([Promise.resolve(p).catch(e => console.error(e)), new Promise(r => setTimeout(r, ms))]);

/* ---------------------------------------------------------------- Ladeanzeige (Aussehen: city3d.css) */
export function cover(text, share) {
  let el = document.getElementById('lk-load');
  if (!el) { el = document.createElement('div'); el.id = 'lk-load'; el.innerHTML = '<div><b></b><span><i></i></span></div>'; document.body.appendChild(el); }
  el.querySelector('b').textContent = text;
  el.querySelector('i').style.transform = `scaleX(${share})`;
}
export const uncover = () => { const el = document.getElementById('lk-load'); if (el) el.remove(); };

/* ---------------------------------------------------------------- Grafik */
/* Shader uebersetzen, ohne die Seite anzuhalten, wo der Browser das kann. target: wohin spaeter gezeichnet wird (davon haengt der Shader ab) */
export async function compile(renderer, scene, camera, target) {
  let done;
  renderer.setRenderTarget(target || null);
  try { done = renderer.compileAsync(scene, camera); } finally { renderer.setRenderTarget(null); }
  await atMost(done, 6000);
}

/* einmal zeichnen, als waere alles im Bild: auch Ausgeblendetes und was hinter der Kamera liegt. Lichter bleiben, wie sie sind (ein Licht mehr waere ein anderer Shader). */
export function drawAll(scene, draw) {
  const undo = [], lights = [];
  scene.traverse(o => { if (o.isLight) { let on = true; for (let p = o; p; p = p.parent) on = on && p.visible; lights.push([o, on]); } });
  scene.traverse(o => { undo.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
  for (const [l, on] of lights) l.visible = on;
  try { draw(); } finally { for (const [o, visible, culled] of undo) { o.visible = visible; o.frustumCulled = culled; } }
}

const MAPS = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'bumpMap', 'alphaMap'];
const loaded = t => t.isDataTexture || (!!t.image && t.image.complete !== false);
/* alle Bilder abwarten und auf die Grafikkarte legen */
export async function upload(renderer, scene) {
  const list = new Set();
  scene.traverse(o => { for (const m of [].concat(o.material || [])) for (const k of MAPS) if (m[k]) list.add(m[k]); });
  for (let i = 0; i < 100 && ![...list].every(loaded); i++) await new Promise(r => setTimeout(r, 50));
  for (const t of list) if (loaded(t) && !t.isRenderTargetTexture && !t.isVideoTexture) renderer.initTexture(t);
}
