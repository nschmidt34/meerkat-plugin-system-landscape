/* Laborkarte 3D – Sprung zu einem Teil der Szene, wie "Go to" in einer Entwicklungsumgebung: X, ein paar Buchstaben tippen, Enter.
   Die Kamera fliegt hin. Liegt das Ziel nah, schwenkt sie direkt; liegt es weit weg, zieht sie auf, schwenkt hinueber und zoomt wieder heran
   (van Wijk & Nuij, "Smooth and efficient zooming and panning"): wie weit, ergibt sich aus Abstand und Bildausschnitt.
   Diese Datei hat keine Importe und steht in index.html vor conf.js: so bekommt die Liste ihre Tasten vor allem anderen. */
const RHO = 1.42, RECENT = 'lk.3d.sprung';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k, ease = x => x * x * (3 - 2 * x);

/* ------------------------------------------------------------------ Flugbahn: d = Abstand der Blickpunkte, w0/w1 = sichtbare Breite am Anfang und Ende */
export function path(d, w0, w1) {
  if (d < 1e-3) { const S = Math.abs(Math.log(w1 / w0)) / RHO, k = w1 < w0 ? -1 : 1; return { S, at: s => ({ e: S ? s / S : 1, w: w0 * Math.exp(k * RHO * s) }) }; }
  const r2 = RHO * RHO, b = (w, sign) => (w1 * w1 - w0 * w0 + sign * r2 * r2 * d * d) / (2 * w * r2 * d), r = x => Math.log(Math.sqrt(x * x + 1) - x);
  const r0 = r(b(w0, 1)), r1 = r(b(w1, -1)), c = Math.cosh(r0);
  return { S: (r1 - r0) / RHO, at: s => ({ e: w0 / (r2 * d) * (c * Math.tanh(RHO * s + r0) - Math.sinh(r0)), w: w0 * c / Math.cosh(RHO * s + r0) }) };
}

/* ------------------------------------------------------------------ Suche: Wortanfaenge und Binnengrossbuchstaben zaehlen, Umlaute auch ohne Punkte */
const flat = s => Array.from(String(s), c => c === 'ß' ? 's' : c.toLowerCase().normalize('NFD')[0]).join('');      // gleich lang wie das Original
const starts = s => Array.from(s, (c, i) => !i || !/[\p{L}\p{N}]/u.test(s[i - 1]) || (/\p{Ll}/u.test(s[i - 1]) && /\p{Lu}/u.test(c)) || (/\p{L}/u.test(s[i - 1]) && /\p{N}/u.test(c)));
function humps(q, t, start) {                              // q Buchstabe fuer Buchstabe: entweder direkt weiter oder am naechsten Wortanfang
  const seen = new Set();
  const go = (i, at) => {
    if (i === q.length) return [];
    const key = i * 1000 + at; if (seen.has(key)) return null; seen.add(key);
    for (let p = at; p < t.length; p++) {
      if (t[p] !== q[i] || !(start[p] || (i && p === at))) continue;
      const rest = go(i + 1, p + 1); if (rest) { rest.unshift(p); return rest; }
    }
    return null;
  };
  return go(0, 0);
}
export function score(query, text) {                       // null = passt nicht; sonst { n, hits: Stellen im Text }
  if (!text) return null;
  const t = flat(text), start = starts(String(text)), plain = flat(query);
  for (const q of [plain, plain.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')]) {
    const run = i => Array.from(q, (_, k) => i + k);
    for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + 1)) if (start[i]) return { n: i ? 80 : 100, hits: run(i) };
    const h = humps(q, t, start);
    if (h) return { n: 60 - h.filter((p, k) => k && p !== h[k - 1] + 1).length * 2, hits: h };
    if (q.length > 1 && t.includes(q)) return { n: 40, hits: run(t.indexOf(q)) };
  }
  return null;
}
const WEIGHT = { station: 6, node: 5, zone: 4, comp: 3, job: 2 };
/* mehrere Woerter: jedes muss im Namen, in einem Zweitnamen oder in der Zeile darunter stehen ("server git") */
export function rank(query, items, recent = []) {
  const words = query.trim().split(/\s+/).filter(Boolean), out = [];
  for (const it of items) {
    let n = 0, hits = [], via = '';                       // via: der Zweitname, ueber den gefunden wurde; er wird mit angezeigt
    const all = words.every(w => {
      const a = score(w, it.name);
      let best = 0, alias = '';
      for (const x of it.alias || []) { const s = (score(w, x)?.n || 0) * .9 - String(x).length / 100; if (s > best) { best = s; alias = String(x); } }
      if (a && a.n >= best) { n += a.n; hits.push(...a.hits); return true; }
      if (best) { n += best; via ||= alias; return true; }
      const o = Math.max(score(w, it.sub)?.n || 0, ...(it.more || []).map(x => score(w, x)?.n || 0)) * .4;
      n += o; return o > 0;
    });
    const r = recent.indexOf(it.key);
    if (all) out.push({ it, hits, via, n: words.length ? n + WEIGHT[it.kind] + (r >= 0 ? 4 : 0) - it.name.length / 20 : (r >= 0 ? 100 - r : WEIGHT[it.kind]) });
  }
  return out.sort((a, b) => b.n - a.n || a.it.name.localeCompare(b.it.name, 'de')).slice(0, 60);
}

/* ------------------------------------------------------------------ Liste und Flug */
let api = null, box = null, input = null, list = null, items = [], rows = [], sel = 0, fly = null;
const isOpen = () => !!box && !box.hidden;
const recent = () => { try { const r = JSON.parse(localStorage.getItem(RECENT) || '[]'); return Array.isArray(r) ? r : []; } catch (e) { return []; } };
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

function build() {
  box = el('div'); box.id = 'c3go-box'; box.hidden = true;
  const card = el('div', 'card'); input = el('input'); input.type = 'text'; input.placeholder = 'Wohin springen?'; input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('aria-label', 'Wohin springen?');
  list = el('ul'); list.setAttribute('role', 'listbox');
  card.append(input, list, el('div', 'foot', '↑ ↓ wählen  ·  Enter springen  ·  Esc schließen')); box.append(card); document.querySelector('#c3').append(box);
  input.addEventListener('input', () => { sel = 0; render(); });
  input.addEventListener('blur', () => setTimeout(() => { if (isOpen() && document.activeElement !== input) close(); }, 0));
  box.addEventListener('pointerdown', e => { if (e.target !== input) e.preventDefault(); if (e.target === box) close(); });      // das Feld behaelt den Fokus
  box.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
}
function marked(text, hits) {
  const b = el('b'), on = new Set(hits);
  for (let i = 0; i < text.length;) { let j = i; while (j < text.length && on.has(j) === on.has(i)) j++; b.append(on.has(i) ? el('mark', null, text.slice(i, j)) : text.slice(i, j)); i = j; }
  return b;
}
function render() {
  rows = rank(input.value, items, recent()); sel = clamp(sel, 0, Math.max(0, rows.length - 1));
  list.textContent = '';
  if (!rows.length) list.append(el('li', 'none', 'Nichts gefunden'));
  rows.forEach((r, i) => {
    const li = el('li', i === sel ? 'on' : ''); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', i === sel);
    li.append(el('i', 'k-' + r.it.kind), marked(r.it.name, r.hits), el('small', null, [r.via, r.it.sub].filter(Boolean).join(' · ')));
    li.addEventListener('pointermove', () => move(i - sel));
    li.addEventListener('click', () => { sel = i; pick(); });
    list.append(li);
  });
  list.scrollTop = 0; move(0);
}
function move(d) {
  if (!rows.length) return;
  const n = rows.length; sel = Math.abs(d) === 1 ? (sel + d + n) % n : clamp(sel + d, 0, n - 1);
  [...list.children].forEach((li, i) => { li.classList.toggle('on', i === sel); li.setAttribute('aria-selected', i === sel); });
  list.children[sel].scrollIntoView({ block: 'nearest' });
}
export function open() {
  if (!api || !api.canOpen()) return;
  if (!box) build();
  api.dropKeys(); items = api.items(); sel = 0; input.value = ''; box.hidden = false; render(); input.focus();
}
export function close() { if (!isOpen()) return; box.hidden = true; input.blur(); }
function pick() {
  const r = rows[sel]; if (!r) return;
  close();
  localStorage.setItem(RECENT, JSON.stringify([r.it.key, ...recent().filter(k => k !== r.it.key)].slice(0, 6)));
  go(r.it);
}
export function go(item) {
  fly = null;
  if (!api.begin(item)) return;                            // nichts (mehr) zum Anfliegen
  const to = item.view();
  if (!to) return;
  const from = { ...api.current() };
  fly = { item, from, t: 0, secs: 0 };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) fly.secs = 1e-3;
  api.kick();
}
/* pro Bild aus stepCamera: true, solange der Flug die Kamera hat */
export function step(dt) {
  if (!fly) return false;
  const to = fly.item.view();                              // ein Helfer laeuft weiter: das Ziel wird jedes Bild neu genommen
  if (!to) { cancel(); return false; }
  const a = fly.from, k = api.widthPer(), d = Math.hypot(to.tx - a.tx, to.ty - a.ty, to.tz - a.tz), p = path(d, a.dist * k, to.dist * k);
  fly.secs ||= clamp(p.S * .62, .8, 2.8);
  fly.t += dt;
  const u = Math.min(1, fly.t / fly.secs), x = ease(u), now = p.at(p.S * x), big = Math.max(a.dist, to.dist), dist = clamp(now.w / k, Math.min(a.dist, to.dist), Math.max(big, api.farthest()));
  const lift = clamp((dist - big) / (big * 1.5), 0, 1), pitch = lerp(a.pitch, to.pitch, x), yaw = a.yaw + Math.atan2(Math.sin(to.yaw - a.yaw), Math.cos(to.yaw - a.yaw)) * x;
  api.apply(u < 1 ? { tx: lerp(a.tx, to.tx, now.e), ty: lerp(a.ty, to.ty, now.e), tz: lerp(a.tz, to.tz, now.e), dist, yaw, pitch: lerp(pitch, Math.max(pitch, .95), lift) } : { ...to, yaw });     // unterwegs hoch oben: steiler, fuer den Ueberblick
  if (u >= 1) { const item = fly.item; fly = null; api.arrive(item); }
  return true;
}
export function cancel() { if (!fly) return; const item = fly.item; fly = null; api.stopped(item); }
export const flying = () => !!fly;
export function attach(a) { api = a; }

/* ------------------------------------------------------------------ Tasten (Fangphase am Fenster) */
const take = e => { e.preventDefault(); e.stopImmediatePropagation(); };
window.addEventListener('keydown', e => {
  const combo = e.code === 'KeyX' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
  const schreibt = e.target && e.target.closest && e.target.closest('input, textarea, [contenteditable]');
  if (isOpen()) {
    e.stopImmediatePropagation();                          // nichts davon steuert die Karte; das Tippen selbst bleibt
    if (e.key === 'Escape') { take(e); close(); }
    else if (e.key === 'Enter') { take(e); pick(); }
    else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) { take(e); move(1); }
    else if (e.key === 'ArrowUp' || e.key === 'Tab') { take(e); move(-1); }
    else if (e.key === 'PageDown' || e.key === 'PageUp') { take(e); move(e.key === 'PageDown' ? 8 : -8); }
    return;
  }
  if (combo && !schreibt && !e.repeat && api && api.canOpen()) { take(e); open(); }      // wo getippt wird, bleibt x ein x
  else if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) cancel();      // wer selbst steuert, bekommt die Kamera sofort
}, true);
window.addEventListener('keyup', e => { if (isOpen()) e.stopImmediatePropagation(); }, true);
['pointerdown', 'wheel'].forEach(t => window.addEventListener(t, () => cancel(), { capture: true, passive: true }));
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) close(); });      // Esc bei gefangener Maus kommt nicht als Taste an
