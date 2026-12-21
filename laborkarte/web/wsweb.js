/* Die dritte Reihe im 3D-Arbeitsplatz: Browser-Fenster. Die Seiten laufen im Leinwand-Browser des Dienstes (lk/canvas.py, eigenes Profil,
   dort einmal anmelden); hier kommen nur Bilder an, Maus und Tasten gehen zurueck. Nur auf diesem Rechner.
   Kopfzeile des Fensters: Zurueck, Neu laden, Adresse (anklicken oder Strg+L). */
const PW = 1024, PH = 640, SCALE = 1.5, LEFT = 32;          // Seitenbild im 1600x960-Feld des Fensters: links und rechts ein schmaler Rand
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let token = null, polling = 0, ctx = null;                   // ctx: { desks, front(), open() } vom Arbeitsplatz

export const bind = c => { ctx = c; };

async function session() {
  try {
    const r = await fetch('/api/canvas/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const d = r.ok ? await r.json() : null; token = d && d.available ? d.token : null;
  } catch (e) { token = null; }
  return token;
}
async function call(op, body, retry = true) {
  if (!token && !await session()) throw new Error('kein Browser verfügbar');
  const r = await fetch('/api/canvas/' + op, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-LK-Canvas': token }, body: JSON.stringify(body) });
  if (r.status === 401 && retry) { token = null; return call(op, body, false); }
  if (!r.ok) { let m = r.status; try { m = (await r.json()).error || m; } catch (e) { } throw new Error(m); }
  return op === 'frames' ? r.arrayBuffer() : r.json();
}

const saved = () => { try { return JSON.parse(localStorage.getItem('lk.ws.web') || '{}') || {}; } catch (e) { return {}; } };
const remember = d => { const s = saved(); if (d.url) s[d.slot] = { id: d.web, url: d.url }; else delete s[d.slot]; localStorage.setItem('lk.ws.web', JSON.stringify(s)); };     // die Adresse bleibt, auch wenn die Seite zu ist

export function setup(d) {
  d.url = ''; d.web = null; d.got = 0; d.addr = null;
  const keep = saved()[d.slot]; if (keep) { d.web = keep.id || null; d.url = keep.url || ''; }
  const nav = el('div', 'ws-nav');
  d.backBtn = el('button', null, '‹'); d.backBtn.title = 'Zurück';
  d.reloadBtn = el('button', null, '⟳'); d.reloadBtn.title = 'Neu laden';
  d.addrBox = el('span', 'ws-url');
  nav.append(d.backBtn, d.reloadBtn, d.addrBox);
  d.check.parentElement.replaceWith(nav);                    // Browser-Fenster werden nicht verfolgt
  d.el.querySelector('.ws-bar b').after(nav);
  showAddr(d);
}
function showAddr(d) {
  d.addrBox.classList.toggle('edit', d.addr != null);
  d.addrBox.textContent = d.addr != null ? d.addr + '▏' : d.url ? d.url.replace(/^https?:\/\//, '') : 'Adresse eingeben';
}
export function idle(d) {
  const g = d.g; g.fillStyle = '#0a101c'; g.fillRect(0, 0, 1600, 960);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.strokeStyle = '#c9a7ff'; g.lineWidth = 7;                 // ein Globus, ohne Emoji-Schrift
  for (const [rx, ry] of [[76, 76], [34, 76], [76, 28]]) { g.beginPath(); g.ellipse(800, 360, rx, ry, 0, 0, 7); g.stroke(); }
  g.fillStyle = '#e8eefc'; g.font = 'bold 56px system-ui, sans-serif'; g.fillText(d.title, 800, 510);
  g.fillStyle = '#8ea0c4'; g.font = '36px system-ui, sans-serif';
  g.fillText(d.url ? 'Klick: ' + d.url.replace(/^https?:\/\//, '').replace(/\/$/, '') + ' öffnen' : 'Klick: Adresse eingeben', 800, 590);
  g.textAlign = 'left';
}
function message(d, text) { idle(d); const g = d.g; g.textAlign = 'center'; g.fillStyle = '#ffb4b4'; g.font = '34px system-ui, sans-serif'; g.fillText(text, 800, 690); g.textAlign = 'left'; }

export async function start(d) {
  if (d.web || d.busy) return;
  if (!d.url) { if (d.addr == null) { d.addr = ''; showAddr(d); } return; }
  d.busy = true; d.state.textContent = 'lädt …';
  try { d.web = (await call('open', { url: d.url })).id; d.got = 0; remember(d); pump(); }
  catch (e) { message(d, e.message); }
  d.busy = false; d.state.textContent = d.web ? 'offen' : '';
}
function lost(d) { d.web = null; d.got = 0; remember(d); idle(d); }

/* eine Adresse aus der Kopfzeile: ohne Schema wird https davor gesetzt */
async function go(d, text) {
  let url = text.trim(); if (!url) return;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  while (d.busy) await new Promise(r => setTimeout(r, 200));      // die gemerkte Seite laedt noch
  d.url = url; showAddr(d);
  try {
    if (d.web) await call('nav', { id: d.web, action: 'goto', url }); else await start(d);
    remember(d); pump();
  } catch (e) { message(d, e.message); if (d.web) { call('close', { id: d.web }).catch(() => { }); d.web = null; remember(d); } }
}

/* eine Abholschleife: das Fenster vorn bekommt Bilder, die Nachbarn ab und zu eines, alle anderen werden nur am Leben gehalten */
export function pump() { const no = ++polling; loop(no); }
async function loop(no) {
  const td = new TextDecoder(); let round = 0;
  while (no === polling && ctx) {
    const desks = ctx.desks().filter(d => d.web); if (!desks.length) return;
    const open = ctx.open(), front = ctx.front(), want = {}, keep = [];
    for (const d of desks) {
      const near = open && front.kind === 'web' && !document.hidden && (d === front || !d.got || round % 12 === 0);
      if (near) want[d.web] = d.got; else keep.push(d.web);
    }
    const idleRound = !Object.keys(want).length; round++;
    try {
      const buf = await call('frames', { want, keep, wait: idleRound ? 0 : .4 });
      const n = new DataView(buf).getUint32(0), head = JSON.parse(td.decode(new Uint8Array(buf, 4, n)));
      let off = 4 + n;
      for (const f of head.frames) {
        const d = desks.find(q => q.web === f.id), bytes = new Uint8Array(buf, off, f.len); off += f.len;
        if (!d) continue;
        d.got = f.seq;
        createImageBitmap(new Blob([bytes], { type: 'image/jpeg' })).then(bmp => {
          if (d.web) { d.g.fillStyle = '#0a101c'; d.g.fillRect(0, 0, 1600, 960); d.g.drawImage(bmp, LEFT, 0, PW * SCALE, PH * SCALE); }
          bmp.close();
        }, () => { });
      }
      for (const id of head.gone) { const d = desks.find(q => q.web === id); if (d) lost(d); }
      for (const d of desks) { const i = head.info[d.web]; if (i && /^https?:/.test(i.url) && i.url !== d.url && d.addr == null) { d.url = i.url; showAddr(d); remember(d); } }
    } catch (e) { await new Promise(r => setTimeout(r, 900)); }
    await new Promise(r => setTimeout(r, idleRound ? (open ? 900 : 20000) : 30));
  }
}

/* ------------------------------------------------------------ Eingaben (nur das Fenster vorn, nur beim Tippen) */
let queue = [], sending = false, moveAt = 0, held = false;
function send(d, ev) {
  if (!d.web) return;
  const last = queue[queue.length - 1];
  if (ev.t === 'move' && last && last.d === d && last.ev.t === 'move') last.ev = ev; else queue.push({ d, ev });
  flush();
}
async function flush() {
  if (sending) return;
  sending = true;
  while (queue.length) {
    const d = queue[0].d, events = []; while (queue.length && queue[0].d === d && events.length < 64) events.push(queue.shift().ev);
    if (d.web) try { await call('input', { id: d.web, events }); } catch (e) { queue = []; }
  }
  sending = false;
}
const point = (d, e) => {
  const r = d.cv.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width * 1600 - LEFT) / SCALE, y = (e.clientY - r.top) / r.height * 960 / SCALE;
  return x < 0 || y < 0 || x >= PW || y >= PH ? null : { x, y };
};
const inside = (q, e) => { const r = q.getBoundingClientRect(); return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };

export function mouse(d, e, type) {                          // type: down | up | move
  const p = point(d, e);
  if (type === 'move') { const now = performance.now(); if (!p || now - moveAt < 40) return; moveAt = now; send(d, { t: 'move', ...p, held }); return; }
  if (type === 'down') { if (!p) return; held = true; send(d, { t: 'move', ...p }); send(d, { t: 'down', ...p, n: Math.min(3, e.detail || 1) }); return; }
  if (held) { held = false; send(d, { t: 'up', ...(p || { x: 0, y: 0 }), n: Math.min(3, e.detail || 1) }); }
}
export function wheel(d, e) { const p = point(d, e); if (p) send(d, { t: 'wheel', ...p, dx: e.deltaX, dy: e.deltaY }); }

/* Klick auf die Kopfzeile: Zurueck, Neu laden, Adresse. -> true, wenn der Klick dort war */
export function bar(d, e) {
  if (inside(d.backBtn, e)) { if (d.web) call('nav', { id: d.web, action: 'back' }).catch(() => { }); return true; }
  if (inside(d.reloadBtn, e)) { if (d.web) call('nav', { id: d.web, action: 'reload' }).catch(() => { }); return true; }
  if (inside(d.addrBox, e)) { d.addr = d.url || ''; d.fresh = true; showAddr(d); return true; }
  if (d.addr != null) { d.addr = null; showAddr(d); }
  return false;
}
export function text(d, t) {
  if (d.addr != null) { d.addr = (d.fresh ? '' : d.addr) + t.replace(/\s+/g, ' '); d.fresh = false; showAddr(d); return; }
  send(d, { t: 'text', text: t.slice(0, 20000) });
}
export function key(d, e, down) {
  if (d.addr != null) {                                      // die Adresszeile bekommt die Tasten
    if (!down) return;
    if (e.key === 'Enter') { const t = d.addr; d.addr = null; showAddr(d); go(d, t); }
    else if (e.key === 'Escape') { d.addr = null; showAddr(d); }
    else if (e.key === 'Backspace') { d.addr = d.fresh ? '' : d.addr.slice(0, -1); d.fresh = false; showAddr(d); }
    else if ([...e.key].length === 1 && !e.ctrlKey && !e.metaKey) text(d, e.key);
    else if ([...e.key].length === 1 && e.ctrlKey && e.altKey) text(d, e.key);
    else return;
    e.preventDefault(); return;
  }
  if (down && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') { e.preventDefault(); d.addr = d.url || ''; d.fresh = true; showAddr(d); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;       // Einfuegen kommt als "paste" an
  if (e.key === 'Dead' || e.key === 'Process') return;                        // Tottasten: die Zeichen kommen ueber "input"
  const altgr = e.getModifierState && e.getModifierState('AltGraph');
  const mods = altgr ? 0 : (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);
  e.preventDefault();
  send(d, { t: 'key', down, key: e.key, code: e.code, kc: e.keyCode & 255, mods });
}
