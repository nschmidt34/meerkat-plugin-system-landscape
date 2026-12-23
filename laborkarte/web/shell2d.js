/* Shell in der 2D-Karte: ein Fenster ueber der Karte, derselbe Dienst wie in der Stadt (lk/shell.py, nur ueber 127.0.0.1).
   window.LKSH.has(knoten) / .open(knoten, name). Die Knoepfe dazu setzt bridge.js ins Seitenpanel. */
import { ensure as consent } from './consent.js';

const MAX = 4;
const KEYS = { Enter: '\r', Backspace: '\x7f', Tab: '\t', Escape: '\x1b', ArrowUp: '\x1b[A', ArrowDown: '\x1b[B', ArrowRight: '\x1b[C', ArrowLeft: '\x1b[D', Home: '\x1b[H', End: '\x1b[F', Delete: '\x1b[3~', PageUp: '\x1b[5~', PageDown: '\x1b[6~', Insert: '\x1b[2~' };
const HEAD = { 'Content-Type': 'application/json', 'X-LK-Page': '1' };
const wins = [];
let info = null, top = 80;       // ueber Kopfleiste (50) und Inhaltsseite (45)

async function session() {
  try {
    const r = await fetch('/api/shell/session', { method: 'POST', headers: HEAD, body: '{}' });
    info = r.ok ? await r.json() : null;
  } catch (e) { info = null; }
}
async function call(op, body, retry = true) {
  if (!info) await session();
  if (!info) throw new Error('nicht verfügbar');
  const r = await fetch('/api/shell/' + op, { method: 'POST', headers: { ...HEAD, 'X-LK-Shell': info.token }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && retry) { info = null; return call(op, body, false); }
  if (!r.ok) throw new Error(d.error || String(r.status));
  return d;
}

function close(w) {
  const i = wins.indexOf(w); if (i < 0) return;
  wins.splice(i, 1); w.el.remove();
  if (w.id) call('close', { id: w.id }).catch(() => { });
}
function front(w) { w.el.style.zIndex = ++top; w.scr.focus({ preventScroll: true }); }

function draw(w, d) {
  const frag = document.createDocumentFragment();
  d.rows.forEach(runs => {
    const line = document.createElement('div');
    for (const [text, fg, bg, bold] of runs) {
      const s = document.createElement('span'); s.textContent = text;
      if (fg) s.style.color = fg;
      if (bg) s.style.background = bg;
      if (bold) s.style.fontWeight = 'bold';
      line.appendChild(s);
    }
    frag.appendChild(line);
  });
  if (d.cursor && d.alive) {
    const c = document.createElement('i'); c.className = 'sh2-cur';
    c.style.left = d.cursor[0] + 'ch'; c.style.top = `calc(${d.cursor[1]} * 1.25em)`;
    frag.appendChild(c);
  }
  w.pre.replaceChildren(frag);
}
async function watch(w) {
  let seq = 0, errors = 0;
  while (wins.includes(w)) {
    try {
      const d = await call('screen', { id: w.id, seq, wait: document.hidden ? 0 : 8 });
      errors = 0; seq = d.seq;
      if (d.rows) draw(w, d);
      if (!d.alive) { setTimeout(() => close(w), 900); return; }
      if (document.hidden) await new Promise(r => setTimeout(r, 1500));
    } catch (e) {
      if (++errors > 3) { close(w); return; }
      await new Promise(r => setTimeout(r, 700));
    }
  }
}
async function flush(w) {
  if (w.busy || !w.id) return;
  w.busy = true;
  while (w.text && wins.includes(w)) {
    const data = w.text.slice(0, 8000); w.text = w.text.slice(data.length);
    try { await call('input', { id: w.id, data }); } catch (e) { w.text = ''; }
  }
  w.busy = false;
}
const type = (w, data) => { w.text += data; flush(w); };
function key(w, e) {
  e.stopPropagation();                                          // die Kuerzel der Karte bleiben aus, solange die Shell den Fokus hat
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && k === 'v') return;                                // kommt als "paste" an
  if (ctrl && k === 'c' && String(getSelection())) return;      // Markiertes kopieren
  let data = '';
  if (e.key === 'Tab' && e.shiftKey) data = '\x1b[Z';
  else if (KEYS[e.key]) data = KEYS[e.key];
  else if ([...e.key].length === 1) {
    if (e.ctrlKey && !e.altKey && /^[a-z@[\\\]^_ ]$/i.test(e.key)) data = String.fromCharCode(e.key.toUpperCase().charCodeAt(0) & 31);
    else if (e.metaKey) return;
    else data = e.altKey && !e.ctrlKey ? '\x1b' + e.key : e.key;      // AltGr meldet Strg+Alt: das Zeichen selbst
  }
  if (!data) return;
  e.preventDefault(); type(w, data);
}

function build(node, label) {
  const el = document.createElement('div'); el.className = 'sh2';
  el.innerHTML = '<div class="sh2-bar"><b></b><button type="button" title="Shell beenden">✕</button></div><div class="sh2-scr" tabindex="0"><div class="sh2-pre">Verbindung wird aufgebaut …</div></div>';
  el.querySelector('b').textContent = 'Shell · ' + label;
  const w = { node, el, scr: el.querySelector('.sh2-scr'), pre: el.querySelector('.sh2-pre'), id: null, text: '', busy: false };
  const cols = (info && info.cols) || 100;
  w.pre.style.width = cols + 'ch';
  w.pre.style.height = `calc(${(info && info.rows) || 30} * 1.25em)`;
  w.pre.style.fontSize = `min(15px, calc((100vw - 48px) / ${cols * .62}))`;
  const n = wins.length;
  el.style.left = `max(8px, calc(30vw - 200px + ${n * 28}px))`; el.style.top = 80 + n * 28 + 'px';
  w.scr.addEventListener('keydown', e => key(w, e));
  w.scr.addEventListener('keyup', e => e.stopPropagation());
  w.scr.addEventListener('paste', e => { const t = e.clipboardData && e.clipboardData.getData('text'); e.preventDefault(); e.stopPropagation(); if (t) type(w, t.slice(0, 20000)); });
  el.addEventListener('pointerdown', () => { el.style.zIndex = ++top; });
  el.addEventListener('click', e => e.stopPropagation());
  el.querySelector('button').addEventListener('click', () => close(w));
  const bar = el.querySelector('.sh2-bar');                     // an der Titelleiste verschieben
  bar.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault(); bar.setPointerCapture(e.pointerId);
    const x = e.clientX - el.offsetLeft, y = e.clientY - el.offsetTop;
    const move = m => { el.style.left = Math.max(0, Math.min(innerWidth - 80, m.clientX - x)) + 'px'; el.style.top = Math.max(0, Math.min(innerHeight - 40, m.clientY - y)) + 'px'; };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', () => bar.removeEventListener('pointermove', move), { once: true });
  });
  document.body.appendChild(el); wins.push(w);
  return w;
}

async function open(node, label) {
  const old = () => { const w = wins.find(q => q.node === node); if (w) front(w); return !!w; };
  if (old()) return;
  if (!info || !info.consent) {                                 // beim ersten Mal die Sicherheitsabfrage, vorher startet der Dienst nichts
    if (!await consent()) return;
    await session();
    if (old()) return;
  }
  while (wins.length >= MAX) close(wins[0]);
  const w = build(node, label); front(w);
  try {
    const d = await call('open', { node });
    if (!wins.includes(w)) { call('close', { id: d.id }).catch(() => { }); return; }
    w.id = d.id; flush(w); watch(w);
  } catch (e) { w.pre.textContent = 'Hier lässt sich keine Shell öffnen (' + e.message + ').'; }
}

const local = location.hostname === '127.0.0.1' && !document.querySelector('meta[name=lk-guest]');
window.LKSH = { has: node => !!(info && (info.nodes || []).includes(node)), open };
if (local) session().then(() => { if (info && S.sel && S.sel.type === 'node') renderPanel(); });
